/**
 * Upstream wire for the免密 free lane.
 *
 * Every fact encoded here was verified against the live gateway: the public pooled
 * credential, the client fingerprint headers, the per-model endpoint split, the
 * free-tier tool-fingerprint gate, the per-session quota accounting, and the regional gate.
 *
 * Ported from dsh's `src/upstream.js`.
 *
 * @module pi-extension/upstream.js
 */
import { CLIENT_UA, ToolRenameMap } from "./o2a.js";
export declare const UPSTREAM_BASE: string;
export { CLIENT_UA };
/** Historical reference version retained for callers; see src/o2a/SYNC.md. */
export declare const O2A_PORTED_VERSION = "1.4.7";
/** The names the v2 gate validates verbatim. */
export declare const FINGERPRINT_TOOLS: string[];
export declare const SESSION_RE: RegExp;
export declare const SESSION_DESCENDING_RE: RegExp;
/** Whether `id` is a session the upstream free tier will accept as-is. */
export declare function isCanonicalSession(id: string): boolean;
/**
 * Map one downstream conversation onto one stable upstream session.
 *
 * Mint once and persist the result. Never rotate IDs on retries or model
 * errors. `dir` names the store to use instead of the package's own data dir —
 * the caller that isolates (tests, a workspace-scoped run) passes one; every
 * production caller leaves it out and gets upstream's single default store.
 *
 * Since the o2a port, a minted id carries a slow-clock date inside the window
 * the upstream accepts, and a remembered id whose date has left that window —
 * an id carried over from the pre-port era, whose hash-derived timestamp
 * landed outside it and answered 429 (live A/B, 2026-10-28) — is re-minted
 * instead of replayed.
 */
export declare function sessionForConversation(sessionId: string, dir?: string): string;
/** Strip a trailing "(level)" thinking suffix so lookups hit the base id. */
export declare function baseModelId(model: string | undefined): string;
export declare function isResponsesModel(modelId: string): boolean;
export declare function isMessagesModel(modelId: string): boolean;
/** Which upstream path serves this model. */
export declare function endpointFor(modelId: string): string;
/** The wire shape one endpoint speaks; drives request encoding and response parsing. */
export declare function wireFor(modelId: string): string;
/**
 * The headers the gateway fingerprints a genuine client by — the v2 set
 * (`o2a/headers.js`), with the pooled keyless credential `Bearer public`.
 *
 * Re-exported as `src/upstream.js` does: the lane builds its transport metadata through the o2a
 * header constructor, so a single authoritative set exists. The `user-agent` (and the v2 UA
 * generally) the pi-extension lane actually sends is pinned separately in `fingerprint.js`.
 *
 * @param {object} [options]
 * @param {string} options.session - canonical session (all four session headers)
 * @param {boolean} [options.stream] - drives the default `accept`
 * @param {string} [options.accept] - explicit `accept` override
 * @param {string} [options.project] - caller project signal
 * @param {string} [options.childSession] - child session for `x-opencode-session-id`
 * @param {boolean} [options.anthropic] - add the Messages-lane beta header
 */
export declare function gatewayHeaders(options?: any): Record<string, string>;
export declare function isTitleRequest(body: any, style: boolean | "claude"): boolean;
/** The Anthropic API version the Messages lane sends. */
export declare const ANTHROPIC_API_VERSION = "2023-06-01";
/** A fresh per-request project id, exposed for callers that want to pin the same id across a retried turn. */
export declare function randomProjectId(): string;
/**
 * Restore the caller's tool spelling in a streaming delta or a final payload.
 *
 * A {@link ToolRenameMap} carries the full recovery contract — exact handle first, then the
 * folded/case fallbacks and the legacy-namespace strip — so a map that knows how to `resolve`
 * is deferred to (dsh's `src/upstream.js`); a plain alias map is restored by exact handle only.
 */
export declare function restoreToolName(name: string | undefined, map?: Map<string, string> | ToolRenameMap): string;
/** Session-scoped identity used to pick a decoy out of a real tool call. */
export declare function declaredToolNames(body: any): Set<string>;
export declare function canonicalizeSession(seed: string): string;
/** Adapt a request to the free-lane wire contract using OFM-authored prompts and tool schemas. */
export declare function applyFingerprint(body: any, style: boolean | "claude"): ToolRenameMap;
/** Ensure free-lane environment context is present in the request body. */
export declare function ensureFreeLaneEnvironment(body: any, style: boolean | "claude", environment?: Record<string, any>): void;
/** Error codes used by the upstream wire. */
export declare const CODE: {
    readonly server: "SERVER_ERROR";
    readonly client: "CLIENT_ERROR";
    readonly region: "REGION_BLOCKED";
    readonly aborted: "ABORTED";
    readonly empty: "EMPTY_RESPONSE";
    readonly transport: "TRANSPORT_ERROR";
    readonly timeout: "TIMEOUT";
    readonly quota: "QUOTA_EXCEEDED";
    readonly laneLocked: "LANE_LOCKED";
    readonly credential: "CREDENTIAL_REFUSED";
};
/** Custom error for upstream failures with a machine-readable code. */
export declare class UpstreamError extends Error {
    readonly code: string;
    readonly extra?: {
        status?: number;
    } | undefined;
    constructor(message: string, code: string, extra?: {
        status?: number;
    } | undefined);
}
/** Generate a unique request ID for streaming. */
export declare function mintRequestId(timestamp?: number): string;
/**
 * Mint a gateway-shaped canonical session id (time-prefixed, monotonic counter).
 *
 * Ported from dsh's `src/upstream.js`. Kept for bookkeeping and tests: the free
 * lane mints through `canonicalizeSession` now. The encoding is the gate's:
 * `~(ts_ms * 0x1000 + counter)`, whose low 12 bits land at `0xfff - counter`.
 */
export declare function mintSessionId(timestamp?: number): string;
/**
 * Post a streamed request to the upstream free lane.
 * Accepts either (url, body, options) or a single options object with path/body/session/etc.
 */
export declare function postStreamed(urlOrOptions: string | {
    path: string;
    body: any;
    session?: string;
    attributionUserAgent?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    onData?: (payload: string) => void;
}, body?: any, options?: RequestInit): Promise<Response>;
/** Fetch JSON from a URL with timeout. */
export declare function getJson(url: string, options?: RequestInit & {
    timeout?: number;
    session?: string;
    attributionUserAgent?: string;
}): Promise<any>;
/** Harness tool schemas -> the shape each provider expects. */
export declare function toToolDefs(tools: any[], style?: "chat" | "claude" | "flat"): any[];
/** Does this content list need an image-capable model? */
export declare function needsVision(messages: any[] | undefined): boolean;
//# sourceMappingURL=upstream.d.ts.map