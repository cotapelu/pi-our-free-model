/**
 * The console's HTTP helper: one base, one timeout, one body reader.
 *
 * Ported from dsh's `client.js`.
 *
 * @module pi-extension/client/api.js
 */

import type { Result } from "@ofm/core/result";

/** The console's mount prefix; the entry sets it before the first call. */
export let apiBase = "/api/management";
export function setApiBase(value: string) {
  apiBase = value;
}

/** Classified API failure carried as a Result error instead of thrown. */
export interface ApiError {
  message: string;
  status?: number;
}

/** Fetch with timeout, returning a Result instead of throwing on HTTP failure. */
export async function api(
  path: string,
  options: Record<string, unknown> = {},
): Promise<Result<unknown, ApiError>> {
  const timeoutMs = typeof options.timeout === "number" ? options.timeout : 8000;
  const { timeout: _timeout, ...fetchOptions } = options ?? {};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const response = await fetch(`${apiBase}${path}`, {
      ...fetchOptions,
      redirect: "error",
      signal: ctrl.signal,
    });
    const text = await response.text();
    let payload: unknown;
    try {
      payload = text === "" ? {} : JSON.parse(text);
    } catch {
      payload = { error: text.slice(0, 200) };
    }
    if (!response.ok) {
      const errMessage =
        typeof payload === "object" && payload !== null &&
        "error" in payload && typeof (payload as { error: unknown }).error === "string"
          ? (payload as { error: string }).error
          : `HTTP ${response.status}`;
      return { ok: false, error: { message: errMessage, status: response.status } };
    }
    return { ok: true, value: payload };
  } finally {
    clearTimeout(timer);
  }
}

/** 1.2K / 3.4M, and nothing else: a count the console shows is rounded once. */
export function kilo(value: unknown): string {
  const n = Math.round(Number(String(value)) || 0);
  if (n >= 1_000_000)
    return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
}

/** "3 分钟前" / "3m ago", from the shell's own locale tag. */
export function ago(ts: unknown, locale?: string): string {
  if (!ts || (typeof ts !== "number" && typeof ts !== "string")) return "—";
  const num = typeof ts === "string" ? Number(ts) : ts;
  const seconds = Math.max(
    1,
    Math.round((Date.now() - num) / 1000),
  );
  const zh = String(locale ?? "")
    .toLowerCase()
    .startsWith("zh");
  if (seconds < 60) return zh ? `${seconds} 秒前` : `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return zh ? `${minutes} 分钟前` : `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return zh ? `${hours} 小时前` : `${hours}h ago`;
  return zh
    ? `${Math.round(hours / 24)} 天前`
    : `${Math.round(hours / 24)}d ago`;
}

/** POST helper with the same timeout semantics. */
export async function post(
  path: string,
  body: unknown,
  timeoutMs = 30_000,
): Promise<Result<unknown, ApiError>> {
  return api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    timeout: timeoutMs,
  });
}
