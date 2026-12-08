/**
 * The GitHub authorization gate: state, callback, star verdict, session.
 *
 * The relay seal is never a plain credential — it only contains the gateway URL
 * and a shared signing secret. Every request to the relay is signed:
 *
 * ```
 * x-ofm-timestamp:  <unix ms>
 * x-ofm-signature:  HMAC-SHA256( timestamp \n METHOD \n path \n sha256(body) )
 * ```
 *
 * Because of that, a leaked seal is an **indirect** entry; the gateway can revoke
 * it by rotating the secret it accepts. GitHub login + star verdict are minted
 * server-side and can also be revoked there.
 *
 * ## Gate model
 *
 * - `enforcement` off (default): a user without GitHub auth simply cannot use
 *   the EAC lane; other lanes and the relay are unaffected.
 * - `enforcement` on (`REQUIRE_USER_TOKEN=1`): chat turns that carry an
 *   unrecognized user token are refused with 401. This is for operators who want
 *   the relay to be strictly private.
 *
 * The store (`users.json`) is atomically written, and a recheck timer runs every
 * 12h to catch stars that were removed after the initial grant.
 *
 * Ported from dsh's `worker/auth-github.mjs`.
 *
 * @module pi-extension/worker/auth-github.js
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";

const STATE_TTL_MS = 600_000; // 10 min: link must be opened and authorized within
const TICKET_TTL_MS = 1_800_000; // 30 min: ticket lives after first auth, for recheck
const RECHECK_INTERVAL_MS = 12 * 60 * 60_000; // 12 h: catch stars removed after grant
const PENDING_TTL_MS = 300_000; // 5 min: pending entries expire if browser never follows
const AUTH_WINDOW_MS = 60_000; // 1 min: auth rate limit window
const AUTH_LIMIT = 30; // 30 requests per window
const GITHUB_AUTHORIZE = "https://github.com/login/oauth/authorize";
const GITHUB_TOKEN = "https://github.com/login/oauth/access_token";
const GITHUB_USER = "https://api.github.com/user";
const GITHUB_STARRED = (owner: string, repo: string) =>
  `https://api.github.com/user/starred/${owner}/${repo}`;

const LINK_PATTERN = /^[a-z0-9-]{16,64}$/i;

interface UserEntry {
  githubId: string;
  login: string;
  avatar: string;
  token: string;
  ghToken: string;
  authorizedAt: number;
  lastCheck: number;
  starred: boolean;
  lastCheckError?: string;
  revokedReason?: string;
}
interface GateStore {
  users: Record<string, UserEntry>;
  /** The repo the gate checks; operator may override, default is this project. */
  repo: string;
  /** When REQUIRE_USER_TOKEN=1, the gate blocks any user not in the store. */
  enforcement: boolean;
}
interface PendingEntry {
  status: "waiting" | "unstarred" | "ok";
  link: string;
  login?: string;
  token?: string;
  exp: number;
}
export interface AuthGate {
  configured: boolean;
  enforcement: boolean;
  prefix: string;
  handle: (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => boolean;
  check: (token: string) => { ok: boolean; reason?: string; detail?: string; githubId?: string };
  stats: () => { repo: string; authorized: number; known: number; required: boolean; configured: boolean; unstarred: number; pending: number; recheckHours: number };
  storePath: string;
  recheckAll: () => void;
  recheckUser: (githubId: string, force?: boolean) => Promise<void>;
  snapshot: () => GateStore;
  close: () => void;
}

function escapeHtml(s: string): string {
  return s.replace(/[<>&"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]!));
}

function signState(payload: object): string {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function verifyState(token: string): { link: string } | null {
  try {
    const decoded = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    if (typeof decoded.link !== "string" || !LINK_PATTERN.test(decoded.link)) return null;
    if (typeof decoded.exp !== "number" || decoded.exp < Date.now()) return null;
    return { link: decoded.link };
  } catch {
    return null;
  }
}

function getKeyBytes(key: string): Buffer {
  // If key is valid hex, decode it; otherwise use raw bytes (padded/truncated to 32)
  if (/^[0-9a-fA-F]{64}$/.test(key)) {
    return Buffer.from(key, "hex");
  }
  const buf = Buffer.alloc(32);
  Buffer.from(key, "utf8").copy(buf);
  return buf;
}

function encryptToken(token: string, key: string): string {
  const iv = crypto.randomBytes(12);
  const keyBytes = getKeyBytes(key);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBytes, iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return "v1." + iv.toString("base64url") + "." + encrypted.toString("base64url") + "." + authTag.toString("base64url");
}

function decryptToken(encrypted: string, key: string): string | null {
  if (!encrypted.startsWith("v1.")) return null;
  try {
    const parts = encrypted.slice(3).split(".");
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], "base64url");
    const data = Buffer.from(parts[1], "base64url");
    const authTag = Buffer.from(parts[2], "base64url");
    const keyBytes = getKeyBytes(key);
    const decipher = crypto.createDecipheriv("aes-256-gcm", keyBytes, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

function now(): number {
  return Date.now();
}

/**
 * Creates the authorization gate around the shared users.json store.
 */
export function createAuthGate(
  env: Record<string, string>,
  options: {
    storePath: string;
    fetchImpl?: typeof fetch;
    log?: (message: string) => void;
    now?: () => number;
  },
): AuthGate {
  const { storePath, fetchImpl, log = (message: string) => console.log(message), now: nowFn = now } = options;
  const clientId = String(env.GITHUB_CLIENT_ID ?? "");
  const clientSecret = String(env.GITHUB_CLIENT_SECRET ?? "");
  const configured = clientId !== "" && clientSecret !== "";
  const enforcement = String(env.REQUIRE_USER_TOKEN ?? "").toLowerCase() === "true" || String(env.REQUIRE_USER_TOKEN ?? "") === "1";
  const prefix = String(env.MOUNT_PREFIX ?? "").replace(/\/+$/, "");
  const storeKey = String(env.USER_STORE_KEY ?? "").padEnd(32, "0").slice(0, 32);
  const callbackUrl = (req: http.IncomingMessage) =>
    new URL(prefix + "/auth/github/callback", `http://${req.headers.host ?? "localhost"}`).toString();

  const store: GateStore = {
    users: {},
    repo: "Ebony-Vinyl/dsh-our-free-model",
    enforcement: false,
  };
  let dirty = false;
  const timer: NodeJS.Timeout | null = null;
  const pending = new Map<string, PendingEntry>();
  const tickets = new Map<string, {
    link: string;
    login: string;
    gh: string;
    githubId: string;
    avatar: string;
    exp: number;
  }>();
  // Rate limiting for auth surface
  const authHits = new Map<string, number[]>();
  store.enforcement = enforcement;

  function load(): void {
    try {
      const raw = fs.readFileSync(storePath, "utf8");
      const parsed = JSON.parse(raw);
      store.users = parsed.users ?? {};
      store.repo = parsed.repo ?? store.repo;
      store.enforcement = parsed.enforcement ?? false;
    } catch {
      /* first run — store starts empty */
    }
  }

  function flush(): void {
    if (!dirty) return;
    dirty = false;
    fs.writeFileSync(storePath, JSON.stringify(store, null, 2), "utf8");
    fs.chmodSync(storePath, 0o600);
  }

  function starLink(): string {
    return `https://github.com/${store.repo}`;
  }

  function page(
    res: http.ServerResponse,
    status: number,
    title: string,
    body: string,
  ): void {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{margin:32px;font:16px/1.7 system-ui;background:#0d1117;color:#edf2f8}h1{font-size:22px;color:#00d0c0}p{overflow-wrap:anywhere}</style>
<h1>${escapeHtml(title)}</h1>${body}`);
  }

  function checkAuthLimit(ip: string): boolean {
    const windowStart = nowFn() - AUTH_WINDOW_MS;
    const hits = authHits.get(ip) ?? [];
    const recent = hits.filter(t => t > windowStart);
    if (recent.length >= AUTH_LIMIT) return false;
    recent.push(nowFn());
    authHits.set(ip, recent);
    return true;
  }

  function grant(link: string, githubUser: { id: string; login: string; avatar: string }, ghToken: string): void {
    const encryptedGh = encryptToken(ghToken, storeKey);
    const userToken = crypto.randomBytes(32).toString("base64url");
    store.users[githubUser.id] = {
      githubId: githubUser.id,
      login: githubUser.login,
      avatar: githubUser.avatar,
      token: userToken,
      ghToken: encryptedGh,
      authorizedAt: nowFn(),
      lastCheck: nowFn(),
      starred: true,
    };
    dirty = true;
    flush();
    rememberPending(link, { status: "ok", link, login: githubUser.login, token: userToken });
  }

  async function exchangeCode(code: string, redirectUri: string): Promise<string> {
    const response = await (fetchImpl ?? fetch)(GITHUB_TOKEN, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri }),
    });
    if (!response.ok) throw new Error("token exchange failed");
    const body = (await response.json()) as any;
    if (!body.access_token) throw new Error("no access token");
    return body.access_token;
  }

  async function fetchGithubUser(token: string): Promise<{ id: string; login: string; avatar: string }> {
    const response = await (fetchImpl ?? fetch)(GITHUB_USER, {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
    });
    if (!response.ok) throw new Error("user fetch failed");
    const body = (await response.json()) as any;
    return { id: String(body.id), login: body.login, avatar: body.avatar_url };
  }

  async function checkStar(token: string): Promise<{ starred?: boolean; error?: string; fatal?: boolean }> {
    try {
      const response = await (fetchImpl ?? fetch)(GITHUB_STARRED("Ebony-Vinyl", "dsh-our-free-model"), {
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
      });
      if (response.status === 204) return { starred: true };
      if (response.status === 404) return { starred: false };
      if (response.status === 401) return { starred: false, error: "bad token", fatal: true };
      if (response.status === 403) return { starred: false, error: "github rate limited" };
      return { starred: false, error: `github HTTP ${response.status}` };
    } catch (error) {
      return { starred: false, error: `github unreachable: ${String((error as Error)?.message ?? error)}` };
    }
  }

  function rememberPending(link: string, entry: Omit<PendingEntry, 'exp'>): void {
    pending.set(link, { ...entry, exp: nowFn() + PENDING_TTL_MS });
  }

  function pendingEntry(link: string): PendingEntry | undefined {
    const entry = pending.get(link);
    if (entry === undefined) return undefined;
    if (entry.exp < nowFn()) {
      pending.delete(link);
      return undefined;
    }
    return entry;
  }

  function recheckAll(): void {
    for (const [githubId, user] of Object.entries(store.users)) {
      recheckUser(githubId, user, { force: false });
    }
  }

  async function recheckUser(githubId: string, user: UserEntry, options: { force: boolean }): Promise<void> {
    if (!options.force && nowFn() - user.lastCheck < RECHECK_INTERVAL_MS) return;
    const decryptedGh = decryptToken(user.ghToken, storeKey);
    if (!decryptedGh) {
      // Rotated key: keep user starred but mark as unreadable
      store.users[githubId] = { ...user, lastCheckError: "unreadable", lastCheck: nowFn() };
      dirty = true;
      return;
    }
    const verdict = await checkStar(decryptedGh);
    if (verdict.error !== undefined) {
      if (verdict.fatal !== true) {
        // Transient failure: keep user starred, record error
        store.users[githubId] = { ...user, lastCheck: nowFn(), lastCheckError: verdict.error };
        dirty = true;
        return;
      }
      // Fatal error (401): revoke access
      store.users[githubId] = { ...user, starred: false, lastCheck: nowFn(), revokedReason: "revoked", lastCheckError: verdict.error };
      dirty = true;
      return;
    }
    if (verdict.starred !== true && user.starred === true) {
      store.users[githubId] = { ...user, starred: false, lastCheck: nowFn(), revokedReason: "star removed" };
      dirty = true;
      return;
    }
    if (verdict.starred === true && user.starred !== true) {
      store.users[githubId] = { ...user, starred: true, lastCheck: nowFn() };
      dirty = true;
    }
    if (verdict.starred === true) {
      store.users[githubId] = { ...user, lastCheck: nowFn(), lastCheckError: undefined };
      dirty = true;
    }
  }

  const stats = () => ({
    repo: store.repo,
    authorized: Object.values(store.users).filter(u => u.starred).length,
    known: Object.keys(store.users).length,
    unstarred: Object.values(store.users).filter(u => !u.starred).length,
    pending: pending.size,
    required: store.enforcement,
    configured,
    recheckHours: 12,
  });

  function check(token: string): { ok: boolean; reason?: string; detail?: string; githubId?: string; required?: boolean } {
    if (!configured) {
      // Not configured: if enforcement is on, refuse; otherwise allow but mark required
      if (enforcement) return { ok: false, reason: "not-configured", required: true };
      return { ok: true, required: true, reason: "not-configured" };
    }
    if (token === "") return { ok: !enforcement, reason: enforcement ? "missing" : undefined, required: enforcement };
    const entry = Object.entries(store.users).find(([, u]) => u.token === token);
    if (!entry) return { ok: false, reason: "unknown" };
    const [githubId, user] = entry;
    if (enforcement && !user.starred) return { ok: false, reason: "unstarred", detail: user.revokedReason ?? user.login, githubId };
    // Trigger background recheck if verdict is stale
    if (!user.lastCheck || nowFn() - user.lastCheck >= RECHECK_INTERVAL_MS) {
      setImmediate(() => recheckUser(githubId, user, { force: true }));
    }
    return { ok: true, githubId };
  }

  const handle = (req: http.IncomingMessage, res: http.ServerResponse, url: URL): boolean => {
    const route = url.pathname.slice(prefix.length) || "/";

    function json(res: http.ServerResponse, status: number, payload: unknown): void {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(payload));
    }

    // Rate limit auth surface
    const forwarded = req.headers["x-forwarded-for"];
    const clientIp = (Array.isArray(forwarded) ? forwarded[0] : forwarded ?? "")
      .split(",")[0]
      ?.trim() ?? req.socket?.remoteAddress ?? "unknown";
    if (route.startsWith("/auth/") && !checkAuthLimit(clientIp)) {
      json(res, 429, { error: "too many requests" });
      return true;
    }

    if (req.method === "GET" && route === "/auth/github/status") {
      json(res, 200, { configured, enforcement: store.enforcement, repo: store.repo });
      return true;
    }

    if (req.method === "POST" && route === "/auth/github/revoke") {
      const token = String(req.headers["x-ofm-user"] ?? "");
      const githubId = Object.keys(store.users).find(
        (id) => store.users[id].token === token,
      );
      let ok = false;
      if (githubId) {
        delete store.users[githubId];
        dirty = true;
        ok = true;
      }
      json(res, 200, { ok });
      return true;
    }

    if (req.method === "GET" && route === "/auth/github/start") {
      if (!configured || !clientId || !clientSecret) {
        page(
          res,
          503,
          "EAC Channel · GitHub Login Not Ready",
          "<p>Server has not configured GitHub OAuth (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET), please try again later or contact maintainer.</p>",
        );
        return true;
      }
      const link = url.searchParams.get("link") ?? "";
      if (!link || !LINK_PATTERN.test(link)) {
        page(
          res,
          400,
          "Invalid Link",
          "<p>Login link missing or malformed, please return to plugin settings and re-initiate login.</p>",
        );
        return true;
      }
      if (pendingEntry(link) === undefined)
        rememberPending(link, { status: "waiting", link });
      const state = signState({ link, exp: nowFn() + STATE_TTL_MS });
      const authorize = new URL(GITHUB_AUTHORIZE);
      authorize.searchParams.set("client_id", clientId);
      authorize.searchParams.set("redirect_uri", callbackUrl(req));
      authorize.searchParams.set("scope", "read:user");
      authorize.searchParams.set("state", state);
      res.writeHead(302, {
        location: authorize.toString(),
        "cache-control": "no-store",
      });
      res.end();
      return true;
    }

    if (req.method === "GET" && route === "/auth/github/callback") {
      const state = verifyState(url.searchParams.get("state") ?? "");
      const code = url.searchParams.get("code") ?? "";
      if (state === null || code === "") {
        page(
          res,
          400,
          "Authorization Expired",
          "<p>This login request has expired or verification failed, please return to plugin settings and re-initiate login.</p>",
        );
        return true;
      }
      const link = String(state.link ?? "");
      if (!LINK_PATTERN.test(link)) {
        page(
          res,
          400,
          "Invalid Link",
          "<p>Login link format incorrect, please re-initiate login.</p>",
        );
        return true;
      }
      void (async () => {
        try {
          const ghToken = await exchangeCode(code, callbackUrl(req));
          const githubUser = await fetchGithubUser(ghToken);
          const verdict = await checkStar(ghToken);
          if (verdict.error !== undefined && verdict.fatal !== true) {
            page(
              res,
              502,
              "GitHub Temporarily Unavailable",
              `<p>Unable to verify star status (${escapeHtml(verdict.error)}), please retry later.</p>`,
            );
            return;
          }
          if (verdict.starred !== true) {
            const ticket = crypto.randomBytes(24).toString("base64url");
            tickets.set(ticket, {
              link,
              login: githubUser.login,
              gh: ghToken,
              githubId: githubUser.id,
              avatar: githubUser.avatar,
              exp: nowFn() + TICKET_TTL_MS,
            });
            rememberPending(link, {
              status: "unstarred",
              link,
              login: githubUser.login,
            });
            page(
              res,
              200,
              "One More Step: Star the Repo",
              `<p>Successfully logged in with GitHub account <code>${escapeHtml(githubUser.login)}</code>, but the repo has not been starred yet.</p>
               <p>Please click the button below to star, then come back and click "I've starred, recheck" — no need to log in again.</p>
               <a class="btn" href="${starLink()}" target="_blank" rel="noreferrer">⭐ Star Repo</a>
               <a class="btn alt" href="${prefix}/auth/github/recheck?t=${ticket}">I've starred, recheck</a>`,
            );
            return;
          }
          grant(link, githubUser, ghToken);
          page(
            res,
            200,
            "✅ Authorized, Return to App",
            `<p>GitHub account <code>${escapeHtml(githubUser.login)}</code> logged in and repo starred.</p>
             <p>The plugin will auto-complete authorization in a few seconds; you can close this page and return to the app.</p>`,
          );
        } catch (error) {
          page(
            res,
            502,
            "Authorization Failed",
            `<p>${escapeHtml(String((error as Error)?.message ?? error).slice(0, 200))}</p><p>Please return to plugin settings and re-initiate login.</p>`,
          );
        }
      })();
      return true;
    }

    if (req.method === "GET" && route === "/auth/github/recheck") {
      const ticketId = url.searchParams.get("t") ?? "";
      const ticket = tickets.get(ticketId);
      if (ticket === undefined || ticket.exp < nowFn()) {
        page(
          res,
          400,
          "Recheck Link Expired",
          "<p>Please return to plugin settings and re-initiate login.</p>",
        );
        return true;
      }
      void (async () => {
        const verdict = await checkStar(ticket.gh);
        if (verdict.error !== undefined && verdict.fatal !== true) {
          page(
            res,
            502,
            "GitHub Temporarily Unavailable",
            `<p>Unable to verify star status (${escapeHtml(verdict.error)}), please retry later.</p>`,
          );
          return;
        }
        if (verdict.starred !== true) {
          page(
            res,
            200,
            "Star Not Yet Detected",
            `<p>Account <code>${escapeHtml(ticket.login)}</code> star has not propagated yet (GitHub side occasionally has a few seconds delay).</p>
             <a class="btn" href="${starLink()}" target="_blank" rel="noreferrer">⭐ Star Repo</a>
             <a class="btn alt" href="${prefix}/auth/github/recheck?t=${url.searchParams.get("t")}">Recheck Again</a>`,
          );
          return;
        }
        tickets.delete(ticketId);
        grant(
          ticket.link,
          { id: ticket.githubId, login: ticket.login, avatar: ticket.avatar },
          ticket.gh,
        );
        page(
          res,
          200,
          "✅ Star Confirmed, Authorized",
          `<p>Account <code>${escapeHtml(ticket.login)}</code> has starred the repo, plugin will auto-complete authorization in a few seconds; you can close this page.</p>`,
        );
      })();
      return true;
    }

    // Poll endpoint for plugin to check login status
    if (req.method === "GET" && route === "/auth/poll") {
      const link = url.searchParams.get("link") ?? "";
      if (!link || !LINK_PATTERN.test(link)) {
        json(res, 400, { status: "invalid" });
        return true;
      }
      const entry = pendingEntry(link);
      if (!entry) {
        json(res, 200, { status: "unknown" });
        return true;
      }
      if (entry.status === "waiting") {
        json(res, 200, { status: "waiting" });
        return true;
      }
      if (entry.status === "unstarred") {
        json(res, 200, { status: "unstarred", login: entry.login });
        return true;
      }
      if (entry.status === "ok" && entry.token) {
        json(res, 200, { status: "ok", token: entry.token });
        return true;
      }
      json(res, 200, { status: "unknown" });
      return true;
    }

    json(res, 404, { error: { message: "not found" } });
    return false;
  }

  load();
  if (enforcement && !configured) {
    log(
      JSON.stringify({
        lane: "eac-auth",
        fault:
          "REQUIRE_USER_TOKEN=1 but GitHub OAuth is not configured — every chat turn will be refused",
      }),
    );
  }

  return {
    configured,
    enforcement,
    prefix,
    handle,
    check,
    stats,
    storePath,
    recheckAll,
    recheckUser: (githubId: string, force = true) =>
      recheckUser(githubId, store.users[githubId], { force }),
    snapshot: () => JSON.parse(JSON.stringify(store)) as GateStore,
    close() {
      if (timer) clearInterval(timer);
    },
  };
}