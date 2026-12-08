/**
 * Raccoon channel: product constants, quota detection and the two-state thinking switch.
 *
 * ## Thinking is a switch here, not a level menu
 *
 * Every other channel on this wire exposes a set of effort levels. This one exposes on/off,
 * carried in `extra_body.thinking`. Offering levels would be inventing a menu the provider
 * never published, and a caller picking "medium" would silently get on.
 *
 * ## The 402 shape arrives two ways
 *
 * As an HTTP status and as a `code: "402"` inside a success-status body. Only checking the
 * status leaves the in-band form classified as a server error, which the harness then
 * retries against an account that is out of credit.
 *
 * Ported from dsh's `src/accounts/providers/raccoon/product.js`.
 *
 * @module pi-extension/accounts/providers/raccoon/product.js
 */

import { ACCOUNT_ERROR_CODES } from "../../core/errors.js";

export const PROVIDER_ID = "raccoon";

export const HOSTS = Object.freeze({
  api: "https://xiaohuanxiong.com",
});

export const PREFIXES = Object.freeze({
  auth: "/api/web/auth/v1",
  llm: "/api/web/llm/v2",
  points: "/api/web/points/v1",
});

export const PATHS = Object.freeze({
  chat: `${PREFIXES.llm}/chat/completions`,
  modelCatalog: `${PREFIXES.llm}/model_catalog`,
  refresh: `${PREFIXES.auth}/refresh`,
  userInfo: `${PREFIXES.auth}/user_info`,
  balance: `${PREFIXES.points}/balance`,
});

export const DEFAULT_CREDENTIAL_REF = "RACCOON_ACCESS_TOKEN";

/** The two thinking states. There is no level menu. */
export const THINKING_ON = "on";
export const THINKING_OFF = "off";
export const THINKING_STATES: readonly string[] = Object.freeze([THINKING_ON, THINKING_OFF]);
export const DEFAULT_THINKING = THINKING_ON;

/** How long before expiry a refresh is attempted. */
export const REFRESH_WINDOW_MS = 300_000;

/** One row of the static catalog. */
export interface RaccoonModelRow {
  id: string;
  name: string;
  contextWindow?: number;
  maxTokens?: number;
  supportsImage?: boolean;
}

/**
 * The static catalog.
 *
 * All six rows declare image support: this provider's own catalog does, and the adapter's
 * image overrides add the two that the tag scan would otherwise miss.
 */
export const FALLBACK_MODELS: readonly RaccoonModelRow[] = Object.freeze([
  { id: "sn-sensenova-6-8-flash", name: "SenseNova-6.8-Flash · Free", contextWindow: 256_000, maxTokens: 63_999, supportsImage: true },
  { id: "sn-sensenova-6-8-flash-lite", name: "SenseNova-6.8-Flash-Lite · Free", contextWindow: 256_000, maxTokens: 63_999, supportsImage: true },
  { id: "sn-glm-5-3", name: "GLM-5-3 · x0.75", contextWindow: 1_000_000, maxTokens: 100_000, supportsImage: true },
  { id: "sn-kimi-k3", name: "Kimi-K3 · x1", contextWindow: 1_000_000, maxTokens: 100_000, supportsImage: true },
  { id: "sn-glm-5-3-flash", name: "GLM-5-3-Flash · x0.2→x0.1", contextWindow: 1_000_000, maxTokens: 100_000, supportsImage: true },
  { id: "sn-deepseek-v4-1-flash", name: "DeepSeek-V4.1-Flash · x0.25", contextWindow: 1_000_000, maxTokens: 100_000, supportsImage: true },
]);

/**
 * Models whose image support the tag scan would miss.
 *
 * The catalog tags are the primary signal, but these two are known to accept images while
 * their tags do not say so. Adding them here is a fact about the provider, not a guess.
 */
export const IMAGE_CAPABILITY_OVERRIDES: readonly string[] = Object.freeze([
  "sn-deepseek-v4-1-flash",
  "sn-glm-5-3-flash",
]);

/**
 * Does this model accept image input?
 *
 * @param id - the model id
 * @param tags - the catalog tags, when the remote supplied them
 */
export function supportsImage(id: string, tags?: readonly string[]): boolean {
  if (IMAGE_CAPABILITY_OVERRIDES.includes(id)) return true;
  if (!Array.isArray(tags))
    return FALLBACK_MODELS.some((row) => row.id === id && row.supportsImage === true);
  return tags.some((tag) => ["vision", "image", "image-understanding"].includes(tag));
}

/**
 * Does this payload say the balance is spent?
 *
 * The `402` code is checked as a string and as a number because the provider sends both
 * forms in different endpoints.
 *
 * @param value - a parsed body or an error frame
 */
export function isQuotaError(value: unknown): boolean {
  if (value === null || typeof value !== "object") return false;
  const record = (value as Record<string, any>).error ?? value;
  if (record === null || typeof record !== "object") return false;
  const code = (record as Record<string, unknown>).code;
  if (String(code) === "402") return true;
  const message =
    (record as Record<string, unknown>).message ?? (record as Record<string, unknown>).msg;
  if (typeof message !== "string") return false;
  return /积分不足|余额不足|insufficient[_\s]+(?:points|balance|credits)/i.test(message);
}

/**
 * Map a thinking request onto the wire value.
 *
 * @param requested - the requested thinking state
 */
export function thinkingType(requested: string | undefined): "enabled" | "disabled" {
  return requested === THINKING_OFF ? "disabled" : "enabled";
}

/** Classify an HTTP response. */
export function classifyHttp(status: number, body: string): string {
  if (status === 402) return "quota-exceeded";
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "soft-rate";
  if (status >= 500) return "server";
  if (status >= 400) {
    let parsed: any;
    try {
      parsed = JSON.parse(body);
    } catch {
      return "client";
    }
    if (isQuotaError(parsed)) return "quota-exceeded";
    return "client";
  }
  return "none";
}

/** The quota predicate is supplied to the shared consumer, so only the residue is here. */
export function classifyInBand(message: string): string {
  if (/积分不足|余额不足|insufficient[_\s]+(?:points|balance|credits)/i.test(message))
    return "quota-exceeded";
  return "server";
}

/** Only a spent balance rotates: a 429 is a window, not an exhaustion. */
export function shouldRotate(kind: string): boolean {
  return kind === "quota-exceeded";
}

/** Likewise, only a spent balance records a cooldown. */
export function recordsCooldown(kind: string): boolean {
  return kind === "quota-exceeded";
}

/** Map a classification to a harness code. */
export function mapErrorCode(status: number, body: string, kind: string): string {
  if (kind === "quota-exceeded") return ACCOUNT_ERROR_CODES.QUOTA_EXCEEDED;
  if (kind === "auth") return ACCOUNT_ERROR_CODES.AUTH;
  if (kind === "soft-rate" || status === 429) return ACCOUNT_ERROR_CODES.RATE_LIMIT;
  if (kind === "server" || status >= 500) return ACCOUNT_ERROR_CODES.SERVER;
  return ACCOUNT_ERROR_CODES.INVALID_REQUEST;
}

/**
 * Is this credential refreshable?
 *
 * True only when a non-empty refresh token is present. Reporting a credential refreshable
 * without one puts a retry path in place that cannot succeed and hides the real remedy,
 * which is a fresh login.
 *
 * @param credential - the stored credential object
 */
export function isRefreshable(credential: unknown): boolean {
  return (
    typeof (credential as any)?.refresh_token === "string" &&
    (credential as any).refresh_token.length > 0
  );
}

/**
 * Resolve the image flag for a remote catalog row.
 *
 * @param row - the remote row's id and tags
 */
export function resolveImageCapability(row: { id: string; tags?: string[] }): boolean {
  return supportsImage(row.id, row.tags);
}