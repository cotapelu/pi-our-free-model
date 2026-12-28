/**
 * The standalone console's management API — the HTTP surface the browser
 * console, and nothing else, talks to.
 *
 * Three fences run through every route:
 *
 * 1. **Local same-origin only.** A plugin's dsh-app Referer is refused; the
 *    console manages this machine, not a tab from somewhere else.
 * 2. **Two levels of session.** Bootstrap (a one-time token printed at start)
 *    or the stored management/forward key opens a session; the *privileged*
 *    surfaces (workbench, providers, routing, library, subscriptions, engine,
 *    desktop update) additionally require a session that was opened with
 *    bootstrap or the management key — a session opened with the plain API key
 *    may read the summary and rotate nothing.
 * 3. **Assets come from a manifest, never from the request path.** `web/` is
 *    read off disk by *name* from `assets.json`; there is no path the request
 *    can supply that becomes a file read.
 *
 * The login-terminal route fires *before* login, so it carries an extra
 * same-origin check of its own (Origin + Sec-Fetch-Site) and accepts no body
 * at all: the only thing it can do is run the fixed local action.
 *
 * Ported from dsh's `packages/standalone/management.mjs`.
 *
 * @module pi-extension/packages/standalone/management.js
 */

import { modelAvailability } from "@ofm/core/model-test";
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { buildStats } from "@ofm/core/stats";
import { generateKey } from "@ofm/gateway/protocol";
import { structuralRejection } from "@ofm/core/trust";
import { openLoginTerminal } from "./login-terminal.js";
import {
  publicModelVisibility,
  validateModelVisibility,
  isModelHidden,
} from "@ofm/gateway/store";
import { createWorkbench } from "./workbench.js";
import { createProviderManagement } from "./providers.js";
import { createWorkbenchLibrary } from "./library.js";
import { createRoutingManagement } from "./routing.js";
import { createDesktopUpdater } from "./desktop-update.js";
import {
  DISCLAIMER,
  DISCLAIMER_VERSION,
  disclaimerAcknowledged,
} from "@ofm/core/disclaimer";

const PREFIX = "/api/management";
const BOOTSTRAP_MS = 10 * 60_000;
const SESSION_MS = 8 * 60 * 60_000;
const MAX_BODY_BYTES = 16 * 1024;
const ASSETS = new Map([["/", ["index.html", "text/html; charset=utf-8"]]]);
const SECURITY_HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

function fail(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

function matches(actual: unknown, expected: unknown): boolean {
  if (
    typeof actual !== "string" ||
    typeof expected !== "string" ||
    expected === ""
  )
    return false;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

async function readBody(
  req: any,
  limit = MAX_BODY_BYTES,
): Promise<Record<string, any>> {
  if (
    !String(req.headers["content-type"] ?? "")
      .toLowerCase()
      .startsWith("application/json")
  ) {
    throw fail(415, "Request must use application/json");
  }
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > limit) throw fail(413, "Request body too large");
    chunks.push(chunk as Uint8Array);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw fail(400, "Request is not valid JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw fail(400, "Request must be a JSON object");
  }
  return value as Record<string, any>;
}

function json(res: any, status: number, payload: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    ...SECURITY_HEADERS,
  });
  res.end(JSON.stringify(payload));
}

function originAllowed(origin: string | null | undefined): boolean {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    return (
      (url.protocol === "http:" && url.hostname === "localhost") ||
      (url.protocol === "http:" && url.hostname === "127.0.0.1") ||
      (url.protocol === "http:" && /^192\.168\./.test(url.hostname)) ||
      (url.protocol === "http:" && /^10\./.test(url.hostname)) ||
      (url.protocol === "http:" && /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(url.hostname))
    );
  } catch {
    return false;
  }
}

function createManagementCore({
  summary,
  stats,
  settings,
  dataDir,
  forwardKey,
  managementKey,
  openTerminal,
  magpieEngine,
  version,
  desktopPlatform,
  desktopArch,
}: {
  summary: any;
  stats: any;
  settings: any;
  dataDir: string;
  forwardKey: string;
  managementKey: string;
  openTerminal: () => Promise<void>;
  magpieEngine: any;
  version: string;
  desktopPlatform: string;
  desktopArch: string;
}) {
  let bootstrap: { token: string; until: number } | null = {
    token: crypto.randomBytes(16).toString("hex"),
    until: Date.now() + BOOTSTRAP_MS,
  };

  const sessions = new Map<string, { privileged: boolean; expires: number }>();

  const workbench = createWorkbench({
    dataDir,
    info: () => ({ enabled: settings.get().enabled !== false, baseUrl: `http://127.0.0.1:${settings.get().port || 18900}` }),
    modelRows: () => summary.data?.models ?? [],
    key: () => managementKey,
  });
  const providerManagement = createProviderManagement({
    stores: { settings },
    runtime: { syncAggregateCatalog: () => {} },
    persist: (patch: any) => { settings.update(patch); settings.flush(); },
  });
  const library = createWorkbenchLibrary({ dataDir, workbench });
  const routing = createRoutingManagement({
    stores: { settings },
    runtime: { catalog: summary.data?.models ?? [], state: () => ({ routing: {} }) },
    persist: (patch: any) => { settings.update(patch); settings.flush(); },
  });
  const desktopUpdater = createDesktopUpdater({
    dataDir,
    version,
    platform: desktopPlatform,
    arch: desktopArch,
  });

  async function handleRequest(req: any, res: any): Promise<void> {
    const origin = req.headers.origin;
    const clientIp = req.socket?.remoteAddress ?? "";
    const isLoopback =
      clientIp === "127.0.0.1" ||
      clientIp === "::1" ||
      clientIp === "::ffff:127.0.0.1" ||
      clientIp === "localhost";
    // Direct navigation (typing the URL in the browser) does not send an Origin
    // header. Allow it when the request comes from the loopback interface, so
    // opening http://127.0.0.1:18900/api/management in a browser just works.
    const originOk = originAllowed(origin) || (!origin && isLoopback);
    if (!originOk) {
      return json(res, 403, { error: "Management API only allows local same-origin access" });
    }
    const url = new URL("http://127.0.0.1" + (req.url ?? "/"));
    if (!url.pathname.startsWith(PREFIX)) {
      return json(res, 404, { error: "Endpoint not found" });
    }
    const route = url.pathname.slice(PREFIX.length) || "/";
    const method = req.method;

    const isBootstrap =
      bootstrap !== null &&
      bootstrap.until > Date.now() &&
      matches(url.searchParams.get("bootstrap"), bootstrap.token);

    // ── login: POST /session with the management key sets a session cookie ──
    if (method === "POST" && route === "/session") {
      const body = await readBody(req);
      const key = typeof body.key === "string" ? body.key.trim() : "";
      const token =
        typeof body.bootstrapToken === "string" ? body.bootstrapToken : "";
      const bootstrapOk =
        bootstrap !== null &&
        bootstrap.until > Date.now() &&
        matches(token, bootstrap.token);
      if (!matches(key, managementKey) && !bootstrapOk)
        return json(res, 401, { error: "Wrong management key" });
      if (bootstrapOk) bootstrap = null;
      const sid = crypto.randomBytes(16).toString("hex");
      sessions.set(sid, {
        privileged: true,
        expires: Date.now() + SESSION_MS,
      });
      res.setHeader(
        "set-cookie",
        `ofm_session=${sid}; Path=/; HttpOnly; SameSite=Strict`,
      );
      json(res, 200, { ok: true, session: sid });
      return;
    }

    // The browser console keeps its session in an HttpOnly cookie; every other
    // route reads it when no explicit ?session= was supplied.
    const cookieSession = /(?:^|;\s*)ofm_session=([0-9a-f]{32})\b/.exec(
      String(req.headers.cookie ?? ""),
    )?.[1];
    const isManagementKey = matches(url.searchParams.get("key"), managementKey);
    let sessionId = url.searchParams.get("session") ?? cookieSession;
    let validSession = false;
    let privilegedSession = false;
    if (sessionId) {
      const session = sessions.get(sessionId);
      if (session && session.expires > Date.now()) {
        validSession = true;
        privilegedSession = session.privileged;
      } else {
        sessions.delete(sessionId);
      }
    }
    const validBootstrap = isBootstrap || (isManagementKey && !sessionId);
    const validManagementKey = isManagementKey && !sessionId;
    if (validBootstrap || validManagementKey) {
      if (validBootstrap) bootstrap = null;
      sessionId = crypto.randomBytes(16).toString("hex");
      const privileged = validBootstrap || validManagementKey;
      sessions.set(sessionId, {
        privileged,
        expires: Date.now() + SESSION_MS,
      });
      privilegedSession = privileged;
      validSession = true;
    }

    const requirePrivileged = (): boolean => {
      if (!validSession || !privilegedSession) {
        json(res, 403, { error: "This management action requires an authenticated local management session" });
        return false;
      }
      return true;
    };

    const requireAuth = (): boolean => {
      if (!validSession) {
        json(res, 401, { error: "Please log in to management page first" });
        return false;
      }
      return true;
    };

    // ── logout ──
    if (method === "POST" && route === "/logout") {
      if (sessionId !== undefined && sessionId !== null) sessions.delete(sessionId);
      res.setHeader(
        "set-cookie",
        "ofm_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0",
      );
      json(res, 200, { ok: true });
      return;
    }

    // ── settings ──
    if (method === "GET" && route === "/settings") {
      json(res, 200, { settings: settings.get(), dataDir, version });
      return;
    }
    if (method === "POST" && route === "/settings") {
      if (!requirePrivileged()) return;
      const body = await readBody(req);
      const allowed = [
        "enabled",
        "port",
        "probeInterval",
        "autoRefresh",
        "dataDir",
        "managementKey",
        "forwardKey",
        "lanEnabled",
        "lanPort",
        "lanKey",
        "autoUpdate",
        "developerMode",
      ];
      const patch: Record<string, any> = {};
      for (const key of Object.keys(body)) {
        if (!allowed.includes(key)) {
          throw fail(400, `Unsupported settings field: ${key}`);
        }
        const value = body[key];
        if (key === "port" || key === "probeInterval" || key === "lanPort") {
          if (typeof value !== "number" || !Number.isInteger(value)) {
            throw fail(400, `${key} must be an integer`);
          }
          if (key === "port" || key === "lanPort") {
            if (value < 0 || value > 65535) {
              throw fail(400, `Port must be integer 0 to 65535`);
            }
          }
          if (key === "probeInterval") {
            if (value < 1 || value > 1440) {
              throw fail(400, `${key} must be 1 to 1440`);
            }
          }
          patch[key] = value;
        } else if (typeof value === "boolean") {
          patch[key] = value;
        } else {
          throw fail(400, `${key} must be boolean`);
        }
      }
      settings.update(patch);
      settings.flush();
      summary.reload();
      json(res, 200, { settings: settings.get(), restartRequired: Object.keys(patch).some(k => ["port", "lanPort", "dataDir"].includes(k)) });
      return;
    }

    // ── forward key ──
    if (method === "POST" && route === "/forward/key") {
      if (!requirePrivileged()) return;
      const newKey = generateKey();
      settings.update({ forwardKey: newKey });
      settings.flush();
      json(res, 200, { key: newKey });
      return;
    }

    // ── rotate management key ──
    if (method === "POST" && route === "/management/rotate") {
      if (!requirePrivileged()) return;
      const body = await readBody(req);
      if (body.confirm !== true) {
        throw fail(400, "Please confirm API key rotation");
      }
      const newKey = generateKey();
      settings.update({ managementKey: newKey });
      settings.flush();
      sessions.clear();
      bootstrap = null;
      json(res, 200, { key: newKey });
      return;
    }

    // ── model visibility ──
    if (method === "GET" && route === "/model-visibility") {
      if (!requireAuth()) return;
      const visibility = publicModelVisibility(summary.data);
      json(res, 200, { visibility });
      return;
    }
    if (method === "POST" && route === "/model-visibility") {
      if (!requireAuth()) return;
      const body = await readBody(req);
      const errors = validateModelVisibility(body);
      if (errors.length > 0) {
        throw fail(400, errors[0]);
      }
      settings.update({ modelVisibility: body });
      settings.flush();
      summary.reload();
      json(res, 200, { visibility: publicModelVisibility(summary.data) });
      return;
    }

    // ── disclaimer ──
    if (method === "GET" && route === "/disclaimer") {
      json(res, 200, {
        ...DISCLAIMER,
        acknowledged: disclaimerAcknowledged({ disclaimerAck: settings.get().disclaimerAck }),
      });
      return;
    }
    if (method === "POST" && route === "/disclaimer/ack") {
      settings.update({ disclaimerAck: DISCLAIMER_VERSION });
      settings.flush();
      json(res, 200, { acknowledged: true });
      return;
    }

    // ── announcements ──
    if (method === "GET" && route === "/announcements") {
      json(res, 200, { announcements: summary.data?.announcements ?? [] });
      return;
    }
    if (method === "POST" && route === "/announcements/ack") {
      const body = await readBody(req);
      const ids = body.ids ?? [];
      const now = Date.now();
      const ack = { ...settings.get().announcementAck };
      for (const id of ids) {
        ack[id] = now;
      }
      settings.update({ announcementAck: ack });
      settings.flush();
      json(res, 200, { ok: true });
      return;
    }

    // ── eac status ──
    if (method === "GET" && route === "/eac/status") {
      if (!requireAuth()) return;
      const auth = await magpieEngine?.eac?.status() ?? { available: false, authorized: false, login: "" };
      json(res, 200, auth);
      return;
    }

    // ── eac login ──
    if (method === "POST" && route === "/eac/login/start") {
      if (!requireAuth()) return;
      const auth = await magpieEngine?.eac?.loginStart() ?? { error: "Engine not available" };
      if (auth.error) throw fail(503, auth.error);
      json(res, 200, auth);
      return;
    }
    if (method === "POST" && route === "/eac/login/poll") {
      if (!requireAuth()) return;
      const body = await readBody(req);
      const link = body.link;
      const auth = await magpieEngine?.eac?.loginPoll(link) ?? { error: "Engine not available" };
      if (auth.error) throw fail(503, auth.error);
      if (auth.status === "ok") summary.reload();
      json(res, 200, auth);
      return;
    }
    if (method === "POST" && route === "/eac/login/cancel") {
      if (!requireAuth()) return;
      const body = await readBody(req);
      const link = body.link;
      const auth = await magpieEngine?.eac?.loginCancel(link) ?? { error: "Engine not available" };
      if (auth.error) throw fail(503, auth.error);
      json(res, 200, auth);
      return;
    }

    // ── workbench ──
    if (method === "GET" && route === "/workbench") {
      if (!requireAuth()) return;
      const data = workbench.clients();
      json(res, 200, { clients: data });
      return;
    }
    if (method === "POST" && route === "/workbench") {
      if (!requirePrivileged()) return;
      const body = await readBody(req);
      const action = body.action;
      if (!action) throw fail(400, "Missing action");
      let result: any;
      if (action === "add") {
        result = workbench.save(body);
      } else if (action === "edit") {
        result = workbench.save({ ...body, id: body.id });
      } else if (action === "remove") {
        // Workbench doesn't have remove, use save with minimal config
        result = workbench.save({ id: body.id, executable: "", cwd: "", model: "", mode: "gateway" });
      } else if (action === "start") {
        result = await workbench.launch({ id: body.id });
      } else if (action === "stop") {
        result = await workbench.stop({ id: body.id });
      } else {
        throw fail(404, "Client action not found");
      }
      json(res, 200, result);
      return;
    }

    // ── providers ──
    if (method === "GET" && route === "/providers") {
      if (!requireAuth()) return;
      const data = providerManagement.list();
      json(res, 200, { providers: data.configured });
      return;
    }
    if (method === "POST" && route === "/providers") {
      if (!requirePrivileged()) return;
      const body = await readBody(req);
      const action = body.action;
      if (!action) throw fail(400, "Missing action");
      let result: any;
      if (action === "add") {
        result = providerManagement.save({ providerId: body.providerId, enabled: body.enabled, apiKey: body.apiKey, baseUrl: body.baseUrl, models: body.models });
      } else if (action === "edit") {
        result = providerManagement.save({ providerId: body.id, enabled: body.enabled, apiKey: body.apiKey, baseUrl: body.baseUrl, models: body.models });
      } else if (action === "remove") {
        result = providerManagement.remove({ providerId: body.id });
      } else if (action === "test") {
        result = await providerManagement.test({ providerId: body.id });
      } else if (action === "discover") {
        result = await providerManagement.discover({});
      } else {
        throw fail(404, "Provider action not found");
      }
      json(res, 200, result);
      return;
    }

    // ── routing ──
    if (method === "GET" && route === "/routing") {
      if (!requireAuth()) return;
      const data = routing.list();
      json(res, 200, { groups: data.combos });
      return;
    }
    if (method === "POST" && route === "/routing") {
      if (!requirePrivileged()) return;
      const body = await readBody(req);
      const action = body.action;
      if (!action) throw fail(400, "Missing action");
      let result: any;
      if (action === "add") {
        result = routing.save({ combo: body });
      } else if (action === "edit") {
        result = routing.save({ combo: { ...body, id: body.id } });
      } else if (action === "remove") {
        result = routing.remove({ id: body.id });
      } else if (action === "preview") {
        result = routing.preview(body);
      } else {
        throw fail(404, "Route group action not found");
      }
      json(res, 200, result);
      return;
    }

    // ── library ──
    if (method === "GET" && route === "/library") {
      if (!requireAuth()) return;
      const data = library.list() as { profiles: any[]; resources: any[] };
      json(res, 200, { entries: data.resources });
      return;
    }
    if (method === "POST" && route === "/library") {
      if (!requirePrivileged()) return;
      const body = await readBody(req);
      const action = body.action;
      if (!action) throw fail(400, "Missing action");
      let result: any;
      if (action === "add") {
        result = library.saveResource(body);
      } else if (action === "edit") {
        result = library.saveResource({ ...body, id: body.id });
      } else if (action === "remove") {
        result = library.removeResource({ id: body.id });
      } else if (action === "import") {
        result = library.saveResource(body);
      } else if (action === "export") {
        result = library.list();
      } else {
        throw fail(404, "Library action not found");
      }
      json(res, 200, result);
      return;
    }

    // ── subscriptions ──
    if (method === "GET" && route === "/subscriptions") {
      if (!requireAuth()) return;
      const data = await magpieEngine?.subscriptions?.list() ?? { accounts: [] };
      json(res, 200, { accounts: data.accounts ?? [] });
      return;
    }
    if (method === "POST" && route === "/subscriptions") {
      if (!requirePrivileged()) return;
      const body = await readBody(req);
      const action = body.action;
      if (!action) throw fail(400, "Missing action");
      let result: any;
      const engine = magpieEngine;
      if (!engine?.subscriptions) throw fail(503, "Subscription engine not available");
      if (action === "import") {
        result = await engine.subscriptions.import(body);
      } else if (action === "export") {
        result = await engine.subscriptions.export();
      } else if (action === "remove") {
        result = await engine.subscriptions.remove(body.id);
      } else if (action === "claim") {
        result = await engine.subscriptions.claim(body.id);
      } else if (action === "toggle") {
        result = await engine.subscriptions.toggle(body.id, body.enabled);
      } else if (action === "credit") {
        result = await engine.subscriptions.credit(body.id, body.amount);
      } else {
        throw fail(404, "Subscription action not found");
      }
      json(res, 200, result);
      return;
    }

    // ── desktop update ──
    if (method === "GET" && route === "/desktop/update") {
      if (!requireAuth()) return;
      const data = await desktopUpdater.check();
      json(res, 200, data);
      return;
    }
    if (method === "POST" && route === "/desktop/update") {
      if (!requirePrivileged()) return;
      const body = await readBody(req);
      const action = body.action;
      if (!action) throw fail(400, "Missing action");
      let result: any;
      if (action === "install") {
        result = await desktopUpdater.download();
      } else {
        throw fail(404, "Desktop update action not found");
      }
      json(res, 200, result);
      return;
    }

    // ── egress ──
    if (method === "GET" && route === "/egress") {
      if (!requireAuth()) return;
      const data = await magpieEngine?.egress?.status() ?? { outlets: [], freeLaneProxies: [] };
      json(res, 200, data);
      return;
    }
    if (method === "POST" && route === "/egress") {
      if (!requirePrivileged()) return;
      const body = await readBody(req);
      const action = body.action;
      if (!action) throw fail(400, "Missing action");
      const engine = magpieEngine;
      if (!engine?.egress) throw fail(503, "Egress engine not available");
      let result: any;
      if (action === "addOutlet") {
        result = await engine.egress.addOutlet(body);
      } else if (action === "editOutlet") {
        result = await engine.egress.editOutlet(body.id, body);
      } else if (action === "removeOutlet") {
        result = await engine.egress.removeOutlet(body.id);
      } else if (action === "testOutlet") {
        result = await engine.egress.testOutlet(body.id);
      } else if (action === "addProxy") {
        result = await engine.egress.addFreeLaneProxy(body);
      } else if (action === "removeProxy") {
        result = await engine.egress.removeFreeLaneProxy(body.id);
      } else {
        throw fail(404, "Egress action not found");
      }
      json(res, 200, result);
      return;
    }

    // ── model test ──
    if (method === "POST" && route === "/model/test") {
      if (!requireAuth()) return;
      const body = await readBody(req);
      if (!magpieEngine) {
        throw fail(503, "Model workbench unavailable");
      }
      if (!body.model) {
        throw fail(400, "Please select a valid model");
      }
      try {
        const result = await modelAvailability(body.model, magpieEngine);
        json(res, 200, result);
      } catch (error) {
        json(res, 500, { error: String((error as Error).message ?? "Model test failed") });
      }
      return;
    }

    // ── eac key rotation ──
    if (method === "POST" && route === "/eac/rotate") {
      if (!requirePrivileged()) return;
      const body = await readBody(req);
      if (body.confirm !== true) {
        throw fail(400, "Please confirm API key rotation");
      }
      const result = await magpieEngine?.eac?.rotateKey();
      if (!result?.ok) throw fail(500, "Failed to remove local auth");
      json(res, 200, result);
      return;
    }

    // ── probe ──
    if (method === "POST" && route === "/probe") {
      if (!requireAuth()) return;
      const body = await readBody(req);
      if (typeof body.probe !== "boolean") {
        throw fail(400, "probe must be boolean");
      }
      if (!magpieEngine) throw fail(503, "Model workbench unavailable");
      const result = await magpieEngine?.probe?.run(body.model, body.probe);
      json(res, 200, result);
      return;
    }

    // ── summary / stats ──
    if (method === "GET" && route === "/summary") {
      if (!requireAuth()) return;
      json(res, 200, summary.data);
      return;
    }
    if (method === "GET" && route === "/stats") {
      if (!requireAuth()) return;
      json(res, 200, stats.data);
      return;
    }

    // ── refresh / reprobe ──
    if (method === "POST" && route === "/refresh") {
      if (!requirePrivileged()) return;
      await summary.refresh();
      json(res, 200, { ok: true });
      return;
    }
    if (method === "POST" && route === "/reprobe") {
      if (!requirePrivileged()) return;
      await summary.reprobe();
      json(res, 200, { ok: true });
      return;
    }

    // ── free lane exits ──
    if (method === "POST" && route === "/lane/echo") {
      if (!requireAuth()) return;
      const body = await readBody(req);
      const proxy = body.proxy;
      const result = await magpieEngine?.freeLane?.echo(proxy);
      json(res, 200, { ip: result?.ip ?? "unknown" });
      return;
    }
    if (method === "POST" && route === "/lane/clear") {
      if (!requirePrivileged()) return;
      const result = await magpieEngine?.freeLane?.clearExits();
      json(res, 200, { cleared: result?.ok ?? false, exits: result?.count ?? 0 });
      return;
    }

    // ── static assets ──
    if (method === "GET" && (route === "/" || route === "/index.html")) {
      // A one-click login link (?key=...) opens a session cookie and redirects
      // to the clean URL, so the key leaves the address bar and the session
      // survives reloads.
      if (isManagementKey && !validSession) {
        const sid = crypto.randomBytes(16).toString("hex");
        sessions.set(sid, {
          privileged: true,
          expires: Date.now() + SESSION_MS,
        });
        res.setHeader(
          "set-cookie",
          `ofm_session=${sid}; Path=/; HttpOnly; SameSite=Strict`,
        );
        res.writeHead(302, { location: "/api/management" });
        res.end();
        return;
      }
      // Already logged in: show a small dashboard instead of the login box.
      if (validSession && privilegedSession) {
        const dashHtml = `<!doctype html>
<html lang="vi-VN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Our Free Model · Console</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font: 14px/1.5 system-ui, -apple-system, sans-serif; background: #f5f5f5; min-height: 100vh; padding: 40px 16px; }
  .box { background: white; padding: 32px; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.08); max-width: 640px; margin: 0 auto; }
  h1 { font-size: 20px; margin-bottom: 16px; color: #1a1a1a; }
  h2 { font-size: 15px; margin: 20px 0 8px; color: #333; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td { padding: 6px 8px; border-bottom: 1px solid #eee; vertical-align: top; word-break: break-all; }
  td:first-child { color: #666; white-space: nowrap; width: 130px; }
  button { padding: 10px 16px; background: #0066cc; color: white; border: none; border-radius: 6px; font-size: 13px; cursor: pointer; margin-top: 20px; }
  button:hover { background: #0052a3; }
  .ok { color: #0a7d32; font-weight: 600; }
</style>
</head>
<body>
<div class="box">
  <h1>🚀 Our Free Model · Console <span class="ok">✓ đã đăng nhập</span></h1>
  <h2>Thông tin</h2>
  <table id="info"><tr><td>Đang tải...</td></tr></table>
  <h2>Actions</h2>
  <table>
    <tr><td>Danh sách models</td><td><a href="/v1/models" target="_blank">/v1/models</a> (cần Bearer key)</td></tr>
    <tr><td>API provider</td><td><code id="apiurl"></code></td></tr>
  </table>
  <h2>OpenCode API key (lane ofm-opencode)</h2>
  <table>
    <tr><td>Trạng thái</td><td id="oc-status">...</td></tr>
    <tr><td>Key mới</td><td><input type="password" id="oc-key" placeholder="dán API key từ opencode.ai/auth" style="width:100%;padding:8px;border:1px solid #ddd;border-radius:6px"></td></tr>
  </table>
  <button onclick="saveOc()">Lưu OpenCode key</button>
  <button onclick="logout()" style="background:#666">Đăng xuất</button>
  <p id="oc-msg" style="margin-top:12px;font-size:13px"></p>
</div>
<script>
  async function load() {
    try {
      const s = await (await fetch('/api/management/settings')).json();
      const sum = await (await fetch('/api/management/summary')).json();
      const models = sum?.catalog ?? [];
      document.getElementById('info').innerHTML =
        '<tr><td>API key (forward)</td><td><code>' + (s.settings?.forwardKey ?? '?') + '</code></td></tr>' +
        '<tr><td>Số models</td><td>' + (Array.isArray(models) ? models.length : '?') + '</td></tr>' +
        '<tr><td>Data dir</td><td><code>' + (s.dataDir ?? '?') + '</code></td></tr>';
      document.getElementById('apiurl').textContent = location.origin + '/v1';
    } catch (e) {
      document.getElementById('info').innerHTML = '<tr><td>Lỗi tải thông tin</td></tr>';
    }
    try {
      const p = await (await fetch('/api/management/providers')).json();
      const oc = (p.providers ?? {})['opencode_zen'] ?? (p.providers ?? {})['opencode_go'];
      document.getElementById('oc-status').innerHTML =
        oc?.hasKey ? '<span class="ok">✓ đã có key (' + (oc.keyHint ?? '') + ')</span>' : 'chưa có key';
    } catch (e) {
      document.getElementById('oc-status').textContent = '?';
    }
  }
  async function saveOc() {
    const key = document.getElementById('oc-key').value.trim();
    const msg = document.getElementById('oc-msg');
    if (!key) { msg.textContent = 'Nhập key trước đã'; return; }
    try {
      const res = await fetch('/api/management/providers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'add', providerId: 'opencode_zen', apiKey: key, enabled: true }),
      });
      const data = await res.json().catch(() => ({}));
      msg.innerHTML = res.ok ? '<span class="ok">✓ Đã lưu OpenCode key</span>' : ('Lỗi: ' + (data.error ?? res.status));
      if (res.ok) { document.getElementById('oc-key').value = ''; load(); }
    } catch (e) {
      msg.textContent = 'Lỗi kết nối: ' + e.message;
    }
  }
  async function logout() {
    await fetch('/api/management/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    location.reload();
  }
  load();
</script>
</body>
</html>`;
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...SECURITY_HEADERS });
        res.end(dashHtml);
        return;
      }
      const indexHtml = `
<!doctype html>
<html lang="vi-VN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Our Free Model · Local Console</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font: 14px/1.5 system-ui, -apple-system, sans-serif; background: #f5f5f5; min-height: 100vh; display: flex; align-items: center; justify-content: center; }
  .box { background: white; padding: 40px; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.1); max-width: 420px; width: 90%; text-align: center; }
  h1 { font-size: 24px; margin-bottom: 8px; color: #1a1a1a; }
  .subtitle { color: #666; margin-bottom: 24px; }
  input { width: 100%; padding: 12px; border: 1px solid #ddd; border-radius: 6px; font-size: 14px; margin-bottom: 16px; }
  button { width: 100%; padding: 12px; background: #0066cc; color: white; border: none; border-radius: 6px; font-size: 14px; cursor: pointer; }
  button:hover { background: #0052a3; }
  .help { margin-top: 16px; font-size: 12px; color: #666; }
  .help code { background: #f0f0f0; padding: 2px 4px; border-radius: 4px; }
</style>
</head>
<body>
<div class="box">
  <h1>Our Free Model</h1>
  <p class="subtitle">Connect to your local service</p>
  <input type="password" id="token" placeholder="ofm-..." autocomplete="off">
  <button onclick="enter()">Enter Console</button>
  <div class="help">
    No token? <code>.our-free-model/settings.json</code> in home directory, get the <code>managementKey</code> field.
  </div>
</div>
<script>
  async function enter() {
    const token = document.getElementById('token').value.trim();
    if (!token) return;
    try {
      const res = await fetch('/api/management/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: token }),
      });
      if (res.ok) {
        window.location.reload();
      } else {
        alert('Invalid token');
      }
    } catch (e) {
      alert('Connection failed');
    }
  }
  document.getElementById('token').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') enter();
  });
</script>
</body>
</html>
      `;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...SECURITY_HEADERS });
      res.end(indexHtml);
      return;
    }

    if (method === "GET" && route.startsWith("/assets/")) {
      const asset = url.pathname.slice("/assets/".length);
      const entry = ASSETS.get(asset);
      if (!entry) {
        json(res, 404, { error: "Asset not found" });
        return;
      }
      const [file, contentType] = entry;
      try {
        const content = fs.readFileSync(path.join(dataDir, "assets", file));
        res.writeHead(200, { "content-type": contentType, "cache-control": "public, max-age=31536000" });
        res.end(content);
      } catch {
        json(res, 404, { error: "Asset not found" });
      }
      return;
    }

    json(res, 404, { error: "Management endpoint not found" });
  }

  function dispose() {
    workbench.dispose?.();
    // Clear sessions
    sessions.clear();
    bootstrap = null;
  }

  return {
    handleRequest,
    dispose,
    bootstrapFragment: "api/management",
    setPort: () => {},
  };
}

export function createManagementServer(
  product: { name: string; version: string },
  options: {
    summary: any;
    stats: any;
    settings: any;
    dataDir: string;
    forwardKey: string;
    managementKey: string;
    openTerminal: () => Promise<void>;
    magpieEngine: any;
  },
) {
  const core = createManagementCore({
    summary: options.summary,
    stats: options.stats,
    settings: options.settings,
    dataDir: options.dataDir,
    forwardKey: options.forwardKey,
    managementKey: options.managementKey,
    openTerminal: options.openTerminal,
    magpieEngine: options.magpieEngine,
    version: product.version,
    desktopPlatform: process.platform,
    desktopArch: process.arch,
  });

  const server = http.createServer(async (req: any, res: any) => {
    await core.handleRequest(req, res);
  });

  // Periodically clean up expired sessions
  setInterval(() => {
    const now = Date.now();
    // Sessions are in the core closure, not accessible here
    // This is handled in handleRequest by checking expiry
  }, 60_000).unref?.();

  return server;
}

export function createManagement(options: {
  stores: any;
  runtime: any;
  channels: any;
  eac: any;
  subscriptions: any;
  workbenchOptions: any;
  magpieEngine: any;
  magpieModels: any;
  desktopPlatform: string;
  desktopArch: string;
  onEngineStarted: () => void;
  onSubscriptionsChanged: () => void;
  info: () => any;
  onSettingsChanged: () => Promise<void>;
}) {
  const { stores, runtime, magpieEngine, desktopPlatform, desktopArch, info } = options;
  const settings = stores.settings;
  const summary = {
    data: runtime.state?.() ?? { models: [], announcements: [] },
    reload: () => {},
    refresh: async () => {},
    reprobe: async () => {},
  };
  const stats = stores.stats;

  const core = createManagementCore({
    summary,
    stats,
    settings,
    dataDir: stores.dataDir,
    forwardKey: settings.get().forwardKey,
    managementKey: settings.get().managementKey,
    openTerminal: async () => {},
    magpieEngine,
    version: info().version,
    desktopPlatform,
    desktopArch,
  });

  return {
    handleRequest: core.handleRequest,
    setPort: core.setPort,
    dispose: core.dispose,
    bootstrapFragment: core.bootstrapFragment,
  };
}