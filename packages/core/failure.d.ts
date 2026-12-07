/**
 * Preserve classified failures across the three local forwarding protocols.
 *
 * The forwarded envelope travels through several architectures, so it carries only
 * what each of them can represent: a message, a machine-readable code, an HTTP
 * status and a retry-after. Anything else — a stack, a `cause`, an arbitrary
 * provider property — is dropped rather than forwarded, because a downstream
 * consumer has no field for it and an unmatched key is how a random object from
 * an upstream response ends up rendered as an error message.
 *
 * The code is *validated*, not merely passed through: a code that does not look
 * like the vocabulary's own `UPPER_SNAKE` is dropped, so an upstream's `type`
 * string (`rate_limit_error`) cannot masquerade as one of these codes.
 *
 * Ported from dsh's `src/failure.js`.
 *
 * @module pi-extension/failure.js
 */
export interface WireFailure {
    message: string;
    code?: string;
    status?: number;
    providerRetryAfterMs?: number;
}
/**
 * Shape one classified failure for the wire.
 *
 * @param failure - the classified failure, as `classify.ts` reports it
 * @param kind - `'aborted'` forces `ABORTED`; anything else keeps the source code
 */
export declare function carryFailure(failure: any, kind?: string): WireFailure;
/**
 * Wire error metadata for a finished turn; no arbitrary provider properties
 * are forwarded.
 *
 * This is dsh's `src/failure.js` `forwardFailure`, distinct from the same-named
 * export in `gateway/classify.ts` (which renders a *classified verdict* in a
 * dialect's envelope for the extension's gateway). This one answers the
 * forward listener's question: given a turn that ended in failure, what status
 * and error envelope does each protocol's client parse? The code-to-status
 * table is the product's own vocabulary — a named refusal keeps its meaning
 * across all three wires instead of collapsing to the status's default.
 *
 * Ported from dsh's `src/failure.js`.
 *
 * @module pi-extension/failure.js
 */
export declare function forwardFailureWire(outcome: any, anthropic?: boolean): {
    status: number;
    error: {
        message: string;
        type: string;
        code?: string;
    };
    retryAfterMs?: number;
    classified: boolean;
};
//# sourceMappingURL=failure.d.ts.map