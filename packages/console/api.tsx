/**
 * The console's HTTP helper: one base, one timeout, one body reader.
 *
 * The base is the standalone console's mount (`/api/management`), set by the
 * entry before the first call. The 8s timeout is the part that keeps a hung
 * route from taking the whole console with it: every `api()` call used to wait
 * forever, so one unresponsive endpoint blocked onboarding and held the
 * connection pool. Slow routes widen it through `options.timeout` — a bench that
 * waits for a real generation, an upgrade that downloads a whole package.
 *
 * Ported from dsh's `client.js`.
 *
 * @module pi-extension/client/api.js
 */

import { i18n } from './i18n'

/** The console's mount prefix; the entry sets it before the first call. */
export let apiBase = "/api/management";
export function setApiBase(value: string) {
  apiBase = value;
}

export async function api(path: string, options: Record<string, any> = {}) {
  // 8s timeout fallback: prevents a hung route from blocking the whole console.
  const { timeout = 8000, ...fetchOptions } = options ?? {};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const response = await fetch(`${apiBase}${path}`, {
      ...fetchOptions,
      redirect: "error",
      signal: ctrl.signal,
    });
    const text = await response.text();
    let payload;
    try {
      payload = text === "" ? {} : JSON.parse(text);
    } catch {
      payload = { error: text.slice(0, 200) };
    }
    if (!response.ok)
      throw new Error(payload?.error ?? `HTTP ${response.status}`);
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

/** 1.2K / 3.4M, and nothing else: a count the console shows is rounded once. */
export function kilo(value: unknown): string {
  const n = Math.round(Number(value) || 0);
  if (n >= 1_000_000)
    return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
}

/** "3 minutes ago" / "3m ago", from i18n locale. */
export function ago(ts: unknown): string {
  if (!ts) return "—";
  const seconds = Math.max(
    1,
    Math.round((Date.now() - Number(ts || 0)) / 1000),
  );
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/** POST helper with the same timeout semantics. */
export async function post(
  path: string,
  body: any,
  timeoutMs = 30_000,
): Promise<any> {
  return api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    timeout: timeoutMs,
  });
}

/** Clipboard, with the execCommand fallback a non-secure context still needs. */
export function copy(text: string, done: (ok: boolean) => void): void {
  const finish = (ok: boolean) => done(ok);
  if (navigator?.clipboard?.writeText !== undefined) {
    navigator.clipboard.writeText(text).then(
      () => finish(true),
      () => finish(legacy(text)),
    );
    return;
  }
  finish(legacy(text));
}
function legacy(text: string): boolean {
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}