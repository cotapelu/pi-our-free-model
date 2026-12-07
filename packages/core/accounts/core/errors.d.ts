/**
 * Error vocabulary shared by the account core.
 *
 * The channel pack reports failures to the harness through a small set of stable
 * codes, and the harness's retry policy keys off those codes. Getting a code wrong
 * is not cosmetic: a quota exhaustion reported as a retryable server error burns
 * the user's remaining attempts on an account that cannot possibly succeed, and a
 * queue condition reported as a hard failure surfaces a temporary wait as a
 * permanent defect.
 *
 * So this module owns the codes as frozen data, not as scattered string literals.
 *
 * Ported from dsh's `src/accounts/core/errors.js`.
 *
 * @module pi-extension/accounts/core/errors.js
 */
/** Codes the account core itself raises. Adapters add their own on top. */
export declare const ACCOUNT_ERROR_CODES: Readonly<{
    /** Nothing usable is configured or every candidate is unusable. */
    readonly MISSING_CREDENTIAL: "MISSING_CREDENTIAL";
    /** The provider refused the credential and a refresh did not help. */
    readonly AUTH: "AUTH";
    /** The provider put this request in a queue; waiting and retrying is correct. */
    readonly QUEUE: "QUEUE";
    /** The account's allowance for this model is spent; waiting will not help today. */
    readonly QUOTA_EXCEEDED: "QUOTA_EXCEEDED";
    /** Too many requests in a window; a short wait may help. */
    readonly RATE_LIMIT: "RATE_LIMIT";
    /** The connection failed or stalled; retrying may help. */
    readonly TRANSPORT: "TRANSPORT";
    /** The upstream failed on its own side; retrying elsewhere may help. */
    readonly SERVER: "SERVER";
    /** The request itself is malformed; retrying will not help. */
    readonly INVALID_REQUEST: "INVALID_REQUEST";
    /** The caller aborted while waiting for a slot. */
    readonly ABORTED: "ABORTED";
}>;
/** One of {@link ACCOUNT_ERROR_CODES}, or a provider-specific code. */
export type AccountErrorCode = (typeof ACCOUNT_ERROR_CODES)[keyof typeof ACCOUNT_ERROR_CODES] | string;
/** Optional details every core error carries. */
export interface AccountErrorDetails {
    status?: number;
    retryAfterMs?: number;
    cause?: unknown;
}
/**
 * An account-core failure carrying a stable `code`.
 *
 * The shape is deliberately minimal — `code`, optional `status`, optional
 * `retryAfterMs` — because that is all any caller reads. `cause` is preserved for
 * diagnostics but never inspected by control flow, so a wrapped error can never
 * change how a failure is classified.
 */
export declare class AccountError extends Error {
    code: string;
    status?: number;
    retryAfterMs?: number;
    /**
     * @param message - human-readable, already provider-prefixed by the caller
     * @param code - one of {@link ACCOUNT_ERROR_CODES} or a provider code
     */
    constructor(message: string, code: AccountErrorCode, details?: AccountErrorDetails);
}
/** Raised when a provider declares the request queued; carries the suggested wait. */
export declare class ModelQueuedError extends AccountError {
    queueInfo: Readonly<Record<string, unknown>>;
    constructor(message: string, details?: {
        queueInfo?: Record<string, unknown>;
        retryAfterMs?: number;
    });
}
/** Raised when a waiting caller aborts before its slot opens. */
export declare class SlotAbortedError extends AccountError {
    constructor(message?: string);
}
/**
 * True when a thrown value is one of this module's errors with the given code.
 *
 * Accepts any object with `code`, so an adapter that raises its own
 * `code`-bearing error is treated identically to one from here.
 */
export declare function hasCode(error: unknown, code: string): boolean;
//# sourceMappingURL=errors.d.ts.map