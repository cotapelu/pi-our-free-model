#!/usr/bin/env node
/**
 * OFM Dịch vụ phản hồi —— Gửi vấn đề và đề xuất từ trong plugin.
 *
 * Tại sao là dịch vụ riêng không gộp vào gateway: Phản hồi và kênh thanh toán/billing không có trạng thái chung,
 * Tiến trình độc lập sập không ảnh hưởng suy luận, cũng không bị restart cùng khi gateway phát hành.
 *
 * Tại sao dùng GitHub device flow thay vì callback web:
 * Plugin chạy trên máy của user, không có địa chỉ callback có thể đăng ký; device flow chỉ cần user
 * nhập mã 6 chữ số trên một trang, không cần port localhost, cũng không cần đăng ký redirect_uri cho mỗi
 * môi trường user. Chi phí là GitHub OAuth App phải bật "Enable Device Flow" —— cài đặt thủ công duy nhất.
 *
 * Lưu trữ: Một file JSON, chia thư mục theo ngày UTC. Không dùng database —— lượng phản hồi không cần,
 * file thuần tuyết backup chỉ cần cp.
 */
 * Ported from dsh's `server/feedback/server.mjs`. Upstream runs the server at
 * module scope and reads every setting from the environment; this port keeps
 * that environment contract (same variable names, same defaults) and splits the
 * two halves the harness needs: `createFeedbackServer()` builds the handler
 * without binding a port, `startFeedbackServer()` binds and reports the address,
 * and `main()` is the process entry. Storage rules, rate limits, the device-flow
 * states and every response body are unchanged.
 *
 * The one deliberate rename: upstream's module-scope `CLIENT_ID`, `DATA_DIR` and
 * `ALLOWED_ORIGINS` constants become the `clientId`/`dataDir`/`allowedOrigins`
 * fields of the config `configFrom()` resolves per server, because a read at
 * import time freezes them for the life of the process — which upstream gets
 * away with (it only ever runs one server per process) and a test or a
 * second collector in the same process cannot.
 *
 * @module pi-extension/packages/standalone/feedback-server.js
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import http from "node:http";
import { pathToFileURL } from "node:url";

/** Tên biến môi trường và mặc định, tập trung một chỗ để dễ override trong test. */
export interface FeedbackServerConfig {
  port: number;
  host: string;
  dataDir: string;
  clientId: string;
  allowedOrigins: string[];
}

const DEFAULT_PORT = 4319;
const DEFAULT_HOST = "127.0.0.1";
/** Chỉ đọc danh tính, không chạm repo —— phản hồi không cần quyền ghi. */
const SCOPE = "read:user";
const DEVICE_CODE_URL = "https://github.com/login/device/code";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const USER_URL = "https://api.github.com/user";
const USER_AGENT = "ofm-feedback";
const SESSION_TTL = 20 * 60_000;
const MAX_BODY = 32 * 1024;
const KINDS = new Set(["bug", "wish"]);
const MAX_TITLE = 120;
const MAX_BODY_TEXT = 8000;

/**
 * Mỗi lần gọi `/api/auth/start` tiêu hao một lần quota device-code của GitHub, quota này
 * tính theo OAuth App (tức là client_id chung cho tất cả user): một vòng lặp ẩn danh đủ làm tất cả
 * mọi người không đăng nhập được. Vì vậy rate-limit theo IP cửa sổ cố định, và giới hạn số session sống.
 */
const START_PER_IP_PER_HOUR = 10;
const MAX_LIVE_SESSIONS = 200;
/** User đã đăng nhập submit cũng rate-limit, tránh một account ghi đầy thư mục ổ đĩa. */
const SUBMIT_PER_USER_PER_HOUR = 20;

/** 固定窗口计数：返回 true 表示这次放行。 */
interface Window {
  count: number;
  reset: number;
}

interface DeviceSession {
  deviceCode: string;
  exp: number;
  interval: number;
  nextAt: number;
}

interface Identity {
  exp: number;
  githubId: string;
  login: string;
}

export interface FeedbackServerOptions {
  port?: number;
  host?: string;
  dataDir?: string;
  clientId?: string;
  allowedOrigins?: string[];
  /** Injectable for tests; defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Injectable clock; defaults to `Date.now`. */
  now?: () => number;
  /** Injectable random source; defaults to `crypto.randomBytes`. */
  randomBytes?: (size: number) => Buffer;
}

export interface FeedbackServerHandle {
  server: http.Server;
  config: FeedbackServerConfig;
  /** Everything the in-memory maps hold, for tests and for `prune()` itself. */
  sessions: Map<string, DeviceSession>;
  issued: Map<string, Identity>;
  startHits: Map<string, Window>;
  submitHits: Map<string, Window>;
  store: (kind: string, entry: Record<string, any>) => string;
  close: () => Promise<void>;
}

function configFrom(
  options: FeedbackServerOptions,
  env: NodeJS.ProcessEnv = process.env,
): FeedbackServerConfig {
  const origins =
    options.allowedOrigins ??
    String(env.FEEDBACK_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  return {
    port:
      options.port ??
      Number(env.PORT ?? DEFAULT_PORT),
    host: options.host ?? env.HOST ?? DEFAULT_HOST,
    dataDir:
      options.dataDir ??
      env.FEEDBACK_DATA_DIR ??
      path.join(process.cwd(), "data"),
    clientId: String(options.clientId ?? env.GITHUB_CLIENT_ID ?? "").trim(),
    allowedOrigins: origins,
  };
}

/**
 * Build the feedback service's HTTP server without binding anything.
 *
 * The in-memory maps (device sessions, issued tokens, both rate-limit windows)
 * live on the returned handle rather than at module scope: one process still
 * runs one server, so the observable behaviour is upstream's, but a test can
 * build two servers without one's sessions leaking into the other's buckets.
 */
export function createFeedbackServer(
  options: FeedbackServerOptions = {},
): FeedbackServerHandle {
  const config = configFrom(options);
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? (() => Date.now());
  const randomBytes =
    options.randomBytes ?? ((size: number) => crypto.randomBytes(size));

  const sessions = new Map<string, DeviceSession>();
  const issued = new Map<string, Identity>();
  const startHits = new Map<string, Window>();
  const submitHits = new Map<string, Window>();

  const clientIpOf = (req: http.IncomingMessage) =>
    String(
      req.headers["cf-connecting-ip"] ??
        req.headers["x-forwarded-for"] ??
        req.socket.remoteAddress ??
        "",
    )
      .split(",")[0]
      .trim();

  const json = (
    res: http.ServerResponse,
    status: number,
    payload: unknown,
  ) => {
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    res.end(JSON.stringify(payload));
  };

  function readBody(req: http.IncomingMessage): Promise<any> {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY) {
          reject(new Error("too-large"));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => {
        try {
          resolve(
            chunks.length
              ? JSON.parse(Buffer.concat(chunks).toString("utf8"))
              : {},
          );
        } catch {
          reject(new Error("bad-json"));
        }
      });
      req.on("error", reject);
    });
  }

  /** Chỉ cho phép HTTPS interface của GitHub; device flow và lấy thông tin user không nên đi qua domain khác. */
  async function github(url: string, init: RequestInit = {}) {
    const response = await fetchImpl(url, {
      ...init,
      headers: {
        accept: "application/json",
        "user-agent": USER_AGENT,
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(15_000),
    } as RequestInit);
    const body = await response.json().catch(() => null);
    return { response, body };
  }

  function prune() {
    for (const [key, value] of sessions)
      if (value.exp < now()) sessions.delete(key);
    for (const [key, value] of issued)
      if (value.exp < now()) issued.delete(key);
  }

  /** One file per entry, under the UTC day's directory: backup is a `cp`. */
  function store(kind: string, entry: Record<string, any>): string {
    const day = new Date(now()).toISOString().slice(0, 10);
    const dir = path.join(config.dataDir, day);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const id = `${now().toString(36)}-${randomBytes(4).toString("hex")}`;
    const file = path.join(dir, `${id}.json`);
    fs.writeFileSync(
      file,
      JSON.stringify({ id, at: new Date(now()).toISOString(), kind, ...entry }, null, 2) +
        "\n",
      { mode: 0o600 },
    );
    return id;
  }

  const text = (value: unknown) =>
    typeof value === "string" ? value.trim() : "";

  /**
   * Kiểm tra cross-site request từ trình duyệt.
   *
   * Dịch vụ này không có CORS header, nên trang khác không đọc được response — nhưng một "simple POST" không cần preflight,
   * bất kỳ trang nào cũng có thể trigger. `/api/auth/start` mỗi lần tiêu hao quota chung, nên verify same-origin cho request có
   * Origin. Request không có Origin (curl, plugin server-side proxy) cho phép: đó không phải trình duyệt, không có "user trên trang nào".
   */
  function crossSite(req: http.IncomingMessage): boolean {
    const origin = String(req.headers.origin ?? "").trim();
    if (origin === "") return false;
    if (config.allowedOrigins.includes(origin)) return false;
    // 同源请求的 Origin 与 Host 一致；反代下 Host 是外部域名，故用 sec-fetch-site
    // 作为第二判据，避免因为反代改写 Host 而误拒合法页面。
    const site = String(req.headers["sec-fetch-site"] ?? "").trim();
    if (site === "same-origin" || site === "same-site" || site === "none")
      return false;
    let host: string;
    try {
      host = new URL(origin).host;
    } catch {
      return true;
    }
    return host !== String(req.headers.host ?? "");
  }

  const allow = (bucket: Map<string, Window>, key: string, limit: number, windowMs: number) => {
    const row = bucket.get(key);
    if (!row || row.reset <= now()) {
      bucket.set(key, { count: 1, reset: now() + windowMs });
      return true;
    }
    if (row.count >= limit) return false;
    row.count += 1;
    return true;
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const route = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (req.method === "GET" && route === "/api/health") {
        return json(res, 200, { ok: true, configured: config.clientId !== "" });
      }

      if (crossSite(req)) return json(res, 403, { error: "cross-site" });

      // 发起登录：向 GitHub 要一对 device/user code。
      if (req.method === "POST" && route === "/api/auth/start") {
        if (!config.clientId) return json(res, 503, { error: "unconfigured" });
        // 限速要在打 GitHub 之前：这个接口的成本全在外部配额上。
        if (
          !allow(startHits, clientIpOf(req), START_PER_IP_PER_HOUR, 3600_000)
        )
          return json(res, 429, { error: "rate-limited" });
        prune();
        if (sessions.size >= MAX_LIVE_SESSIONS)
          return json(res, 429, { error: "busy" });
        const { response, body } = await github(DEVICE_CODE_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: config.clientId,
            scope: SCOPE,
          }).toString(),
        });
        if (!response.ok || typeof body?.device_code !== "string") {
          // device flow chưa bật thì GitHub báo device_flow_disabled —— để lộ ra,
          // không thì ops chỉ thấy "đăng nhập thất bại".
          return json(res, 502, {
            error: typeof body?.error === "string" ? body.error : "github-unavailable",
          });
        }
        const session = randomBytes(24).toString("base64url");
        sessions.set(session, {
          deviceCode: body.device_code,
          exp: now() + SESSION_TTL,
          interval: Math.max(5, Number(body.interval) || 5),
          nextAt: 0,
        });
        prune();
        return json(res, 200, {
          session,
          userCode: body.user_code,
          verifyUrl:
            typeof body.verification_uri === "string"
              ? body.verification_uri
              : "https://github.com/login/device",
          expiresIn: Number(body.expires_in) || 900,
        });
      }

      // Polling: pending trả về pending, thành công thì cấp token dịch vụ.
      if (req.method === "POST" && route === "/api/auth/poll") {
        const body = await readBody(req);
        // JSON `null` parse ra null (không phải {}), truy cập .session sẽ ném
        // TypeError thành 500. Request body sai hình dạng là lỗi client, 400 chính xác hơn.
        if (body === null || typeof body !== "object")
          return json(res, 400, { error: "bad-json" });
        const session =
          typeof body.session === "string" ? sessions.get(body.session) : undefined;
        if (!session) return json(res, 200, { status: "expired" });
        if (session.exp < now()) {
          sessions.delete(body.session);
          return json(res, 200, { status: "expired" });
        }
        if (now() < session.nextAt)
          return json(res, 200, { status: "pending" });
        const { response, body: grant } = await github(TOKEN_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: config.clientId,
            device_code: session.deviceCode,
            grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          }).toString(),
        });
        if (grant?.error === "authorization_pending") {
          session.nextAt = now() + session.interval * 1000;
          return json(res, 200, { status: "pending" });
        }
        if (grant?.error === "slow_down") {
          session.interval += 5;
          session.nextAt = now() + session.interval * 1000;
          return json(res, 200, { status: "pending" });
        }
        if (grant?.error === "expired_token") {
          sessions.delete(body.session);
          return json(res, 200, { status: "expired" });
        }
        if (!response.ok || typeof grant?.access_token !== "string") {
          return json(res, 200, {
            status: "denied",
            error:
              typeof grant?.error === "string" ? grant.error : "github-error",
          });
        }
        const { body: user } = await github(USER_URL, {
          headers: { authorization: `Bearer ${grant.access_token}` },
        });
        if (!Number.isFinite(user?.id))
          return json(res, 200, { status: "denied", error: "profile" });
        sessions.delete(body.session);
        const token = randomBytes(32).toString("base64url");
        issued.set(token, {
          exp: now() + 7 * 24 * 3600_000,
          githubId: String(user.id),
          login: String(user.login ?? ""),
        });
        return json(res, 200, {
          status: "ok",
          token,
          login: String(user.login ?? ""),
        });
      }

      // Submit feedback: bắt buộc có token đăng nhập. Ẩn danh từ chối — không có danh tính không thể follow up.
      if (req.method === "POST" && route === "/api/feedback") {
        const body = await readBody(req);
        if (body === null || typeof body !== "object")
          return json(res, 400, { error: "bad-json" });
        const authorization = String(req.headers.authorization ?? "");
        const token = /^Bearer (.+)$/i.exec(authorization)?.[1];
        const identity = token ? issued.get(token) : undefined;
        if (!identity || identity.exp < now())
          return json(res, 401, { error: "unauthorized" });
        // Ghi disk cũng rate-limit: một account loop submit sẽ viết đầy ổ, noise này chìm feedback thật.
        if (
          !allow(submitHits, identity.githubId, SUBMIT_PER_USER_PER_HOUR, 3600_000)
        )
          return json(res, 429, { error: "rate-limited" });
        const kind = text(body.kind);
        const title = text(body.title);
        const detail = text(body.detail);
        if (!KINDS.has(kind)) return json(res, 400, { error: "kind" });
        if (!title || title.length > MAX_TITLE)
          return json(res, 400, { error: "title" });
        if (!detail || detail.length > MAX_BODY_TEXT)
          return json(res, 400, { error: "detail" });
        const id = store(kind, {
          github: { id: identity.githubId, login: identity.login },
          title,
          detail,
          version: text(body.version).slice(0, 64),
          platform: text(body.platform).slice(0, 64),
          page: text(body.page).slice(0, 64),
        });
        return json(res, 200, { id });
      }

      return json(res, 404, { error: "not-found" });
    } catch (error: any) {
      if (error?.message === "too-large")
        return json(res, 413, { error: "too-large" });
      if (error?.message === "bad-json")
        return json(res, 400, { error: "bad-json" });
      process.stderr.write(`feedback: ${error?.message ?? error}\n`);
      return json(res, 500, { error: "internal" });
    }
  });

  return {
    server,
    config,
    sessions,
    issued,
    startHits,
    submitHits,
    store,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

/** Bind the server and resolve once it is listening. */
export function startFeedbackServer(
  options: FeedbackServerOptions = {},
): Promise<FeedbackServerHandle> {
  const handle = createFeedbackServer(options);
  return new Promise((resolve, reject) => {
    handle.server.once("error", reject);
    handle.server.listen(
      { host: handle.config.host, port: handle.config.port },
      () => {
        handle.server.removeListener("error", reject);
        resolve(handle);
      },
    );
  });
}

/**
 * Process entry: `node dist/packages/standalone/feedback-server.js`.
 *
 * The 4319 default and the environment contract are upstream's; a port clash is
 * reported as a sentence an operator can act on rather than an unhandled
 * 'error' event stack.
 */
export async function main(): Promise<void> {
  const config = configFrom({});
  const handle = await startFeedbackServer().catch((error: any) => {
    const detail =
      error?.code === "EADDRINUSE"
        ? `cổng ${config.port} đã được sử dụng`
        : String(error?.message ?? error);
    process.stderr.write(
      `ofm-feedback không thể lắng nghe trên ${config.host}:${config.port}: ${detail}\n`,
    );
    process.exit(1);
  });
  process.stdout.write(
    `ofm-feedback đang lắng nghe trên ${handle.config.host}:${handle.config.port}${
      handle.config.clientId ? "" : " (GITHUB_CLIENT_ID chưa thiết lập: đăng nhập bị tắt)"
    }\n`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  void main();
}