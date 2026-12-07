/**
 * The provider adapter — the DSH harness-facing half, ported.
 *
 * In DSH this file was 1.002 lines because it owned *the whole turn loop*: chain
 * walking, recovery, usage accounting, block tracking, dispatch. The pi-extension
 * port already has each of those in its own module — `gateway/dispatch.ts` drives
 * a turn and recovers it, `gateway/chain.ts` walks a chain, `gateway/recovery.ts`
 * owns the policy, `messages.ts` owns the three wire codecs. Copying 500 lines of
 * turn loop into a second file would be two turn loops to keep correct, not a
 * port.
 *
 * So this module carries **exactly the behaviour the port did not already have**,
 * and names where the rest went. Nothing is dropped silently: the table at the
 * bottom of this docblock is the reconciliation.
 *
 * ### What lives here, and why it is not elsewhere
 *
 * 1. **The chain silence watchdog** — `CHAIN_SILENCE_MS` / `nextOrSilence`. A
 *    candidate whose upstream accepts the request and then sends nothing but
 *    keepalive comments never settles `reader.next()`, so the fallback that
 *    exists for exactly that case never reaches its next link. The gateway's
 *    `commitBody` had the buffer-until-commit rule but no deadline; the
 *    deadline lives here and is wired in from `gateway/chain.ts`.
 * 2. **`commitsAnswer`** — the chunk-level commit rule. Reasoning deltas are
 *    *not* a commit: "thought for a minute, then hit a quota wall" is the most
 *    valuable case to fail over. The gateway has the byte-level sibling
 *    (`frameCarriesAnswer`); this is the chunk-level one the adapter used.
 * 3. **`buildPayload`** — the three wire shapes, composed from `messages.ts`
 *    rather than re-implemented.
 * 4. **`savingsFields`** — the usage-record fields the saver measured.
 * 5. **`toFailure`** — the whitelisted failure shape the durable session log
 *    accepts; a malformed one aborts the whole turn.
 * 6. **`describe`** — the `/model` popup's detail line, where the capacities that
 *    matter for *choosing* a model have to fit.
 * 7. **`applySealedPacingHint`** — the one-line pacing ask on every sealed build.
 * 8. **`subscriptionToolChoice`** — validation before account resolution.
 * 9. **`ROUTE_MAIN`/`ROUTE_REGION`/`ROUTE_LABELS`** — two groups from one
 *    adapter, because the picker groups strictly by route and has no other
 *    grouping field.
 *
 * ### Reconciliation — every export of `src/adapter.js` and where it went
 *
 * | DSH export | Home in pi-extension |
 *|---|---|
 * `ROUTE_MAIN`, `ROUTE_REGION`, `ROUTE_LABELS` | here |
 * `FreeModelAdapter` | `core/model-adapter.ts` (the harness turn loop), `gateway/dispatch.ts` (a gateway-side turn), `gateway/chain.ts` (the walk) |
 * `providerRetryPolicy` — retryable set, no RATE_LIMIT/REGION | `gateway/classify.ts` (`retryableCodes`, `shouldAdvance`) |
 * `imageRequestPricing` | `image-pricing.ts` (`FALLBACK_IMAGE_PRICING`) |
 * `listModels`/`resolveModel`/`prepareCall` | `catalog.ts` + `gateway/dispatch.ts` (`resolveModel`, `modelRows`) |
 * `runStream`/`runCombo`/`runSingle`/`runSubscription` | `core/model-adapter.ts` + `gateway/dispatch.ts` + `gateway/chain.ts` + `subscription-adapter.ts` |
 * `nextOrSilence`, `CHAIN_SILENCE_MS`, `SILENT_CANDIDATE` | here |
 * `commitsAnswer` | here (chunk-level); `gateway/chain.ts` has the byte-level sibling |
 * `buildPayload` | here (composed from `messages.ts`) |
 * `savingsFields` | here |
 * `toFailure` | here |
 * `describe` | here |
 * `applySealedPacingHint`, `SEALED_PACING_HINT` | here |
 * `subscriptionToolChoice` | here |
 * `postSealedTurn` | `eac.ts` (`postSealedStreamed`) + `eac-lane.ts` |
 * `wireOf`, `STYLE_FOR_WIRE` | here |
 *
 * Ported from dsh's `src/adapter.js`.
 *
 * @module pi-extension/adapter.js
 */
import { FALLBACK_IMAGE_PRICING } from "./image-pricing.js";
/**
 * How long a chain candidate may stay silent before the try counts as failed.
 *
 * `runCombo` commits to a candidate only once an answer-bearing chunk arrives,
 * and a candidate whose upstream accepts the request and then sends nothing —
 * keepalive comments only, no deltas — never settles the read. With no deadline
 * that single await blocks the whole chain, so the fallback that exists for
 * exactly this case never reaches its next link. Availability probes do not
 * cover the shape either: the gateway answers 200, so the probe reads it as up.
 *
 * Only the pre-commit window is bounded. Once an answer delta has been handed
 * over, the answer belongs to the caller and the original unbounded await stays,
 * so a slow-but-alive model is never cut off mid-stream — a reasoning model that
 * thinks for a minute while streaming its thoughts keeps resetting the clock.
 */
export declare const CHAIN_SILENCE_MS = 25000;
/** Distinguishes "the watchdog fired" from a row the reader really produced. */
export declare const SILENT_CANDIDATE: unique symbol;
/** A candidate abandoned for silence reports itself as an advanceable end-of-try. */
export declare const SILENCE_RESULT: Readonly<{
    done: true;
    value: {
        advance: boolean;
        verdict: null;
    };
}>;
/**
 * Await one reader step, giving up when the candidate stays silent for `ms`.
 *
 * A timeout is reported as an advanceable end-of-try, so the chain walks on
 * exactly as it would after a classified failure. The reader cannot be
 * interrupted, but the generator's own `finally` block aborts its transport once
 * it settles — so `return()` is best-effort and its failure is not an error.
 */
export declare function nextOrSilence<T>(iterator: {
    next(): Promise<IteratorResult<T>>;
    return?(value?: any): Promise<IteratorResult<T>>;
}, ms?: number): Promise<IteratorResult<T>>;
export declare const ROUTE_MAIN = "our-free-model";
export declare const ROUTE_REGION = "our-free-model-region";
/** Group headings — the only strings the picker shows as a section title. */
export declare const ROUTE_LABELS: Readonly<Record<string, string>>;
/** The style the fingerprint pass uses for one wire (`chat`, `flat`, `claude`). */
export declare function styleForWire(wire: string): string;
/**
 * Which wire serves one catalog row.
 *
 * The absorbed channels speak the Chat wire regardless of what their ids resemble;
 * an aggregate row carries the wire its provider actually serves; the free lane
 * splits its endpoints per model id.
 */
export declare function wireOf(entry: any): string;
/**
 * Does this chunk carry an answer the caller would have to un-see?
 *
 * A chain may only abandon a candidate while the answer is still entirely inside
 * its own buffer. Reasoning deltas are excluded on purpose: thinking is not the
 * answer, and "thought for a minute, then hit a quota wall" is the most valuable
 * failure to fail over — the held thinking is dropped with the rest of the
 * discarded attempt, so the caller never learns it happened. A `block-end` for a
 * reasoning block is the tail of that same reasoning stream, so it does not
 * commit either; letting it commit would pin the chain one chunk before the
 * failure it exists to survive. Text commits only when it carries visible
 * content, the same bar the turn loop's `sawAnswer` uses, so whitespace noise
 * cannot pin a chain either.
 */
export declare function commitsAnswer(chunk: any): boolean;
/** One wire body for one catalog row, built from the shared codecs. */
export declare function buildPayload(wire: string, modelId: string, messages: any[], options: any, budget: number, resolveImage?: (attachment: any) => string | undefined, warnings?: string[]): Record<string, any>;
/**
 * Shape one thrown error into the failure vocabulary.
 *
 * The durable session log writes this object straight into an event, and that log
 * rejects anything that does not survive a lossless JSON round trip — an Error
 * instance, a `NaN`, an explicit `undefined` field. A rejected append aborts the
 * whole turn, so a malformed failure is strictly worse than a sparse one: only
 * the whitelisted fields are carried, each validated, and each dropped rather
 * than emitted in a degraded form.
 */
export declare function toFailure(error: any): {
    message: string;
    code: string;
    status?: number;
    providerRetryAfterMs?: number;
};
/** What the token savers measured for one dispatched body, as usage-record fields. */
export declare function savingsFields(report: any): Record<string, any>;
/**
 * The `/model` popup's detail line. The composer renders only the model name, so
 * the capacities that matter for *choosing* a model — modality, window, whether
 * an effort menu exists — have to fit here.
 *
 * A model that cannot switch its thinking off names the shared ceiling outright:
 * on that lane the rung is not only the answer's budget, and a picker that
 * implied otherwise is how "why is it cut off at 8K when my ceiling is 32K" gets
 * asked.
 */
export declare function describe(entry: any, settings?: any, budgetFor?: (effort: string, entry: any, max?: number, ceiling?: number) => number): string;
/**
 * The co-paid reasoning models can burn minutes in the thinking channel on turns
 * that need seconds (observed: an entire small token budget spent on reasoning
 * for a one-line answer, first visible byte minutes late). The effort menu owns
 * the hard depth; this one-line prompt asks for pacing so a turn does not sit
 * silent while the model over-explores. Applied on every sealed build, so the
 * continuation and recovery payloads carry it too.
 */
export declare const SEALED_PACING_HINT = "Avoid overthinking: keep your reasoning brief and proportionate to the task.";
/** Append the pacing hint to whichever field carries a sealed build's system text. */
export declare function applySealedPacingHint(payload: Record<string, any>): void;
/**
 * Validate a subscription-only tool choice before account resolution or dispatch.
 *
 * A `required`/`any` choice with no declared tool is a request nothing can honour,
 * and a function name that does not exist would be rejected by the upstream after
 * the account was already spent — so both are refused here, where the caller can
 * still see the reason.
 */
export declare function subscriptionToolChoice(value: any, tools: any[]): any;
/**
 * The retry policy this adapter reports, in full.
 *
 * Both DSH kernels store this object verbatim instead of running it through a
 * resolver, and the backoff scheduler reads the delay fields off the **top
 * level** — reporting them nested under `backoff` makes every scheduled delay
 * `NaN`, which the durable session log then rejects, turning a recoverable
 * transient failure into an aborted turn.
 *
 * A regional refusal is deliberately absent: it is a property of the egress, not
 * a transient fault, so retrying only spends quota. So is RATE_LIMIT — this
 * lane's 429 carries a *growing* retry-after, and two automatic retries turned
 * every quota wall into three walls: the same turn, paid thrice, arriving later.
 */
export declare const PROVIDER_RETRY_POLICY: Readonly<{
    mode: "normal";
    maxRetries: 2;
    retryableCodes: readonly string[];
    initialDelayMs: 700;
    maxDelayMs: 8000;
    jitterRatio: 0.2;
}>;
/** Both routes published from one adapter, plus the model each group carries. */
export interface AdapterRoute {
    route: string;
    label: string;
}
/** The groups this adapter publishes, in picker order. */
export declare function adapterRoutes(): readonly AdapterRoute[];
/** The synchronous vision-token estimate every route reports. */
export declare function imageRequestPricing(): typeof FALLBACK_IMAGE_PRICING;
/** `providerInfo` for one route: the heading the picker shows. */
export declare function providerInfo(provider: string): {
    id: string;
    name: string;
};
/**
 * The keyless anonymous lane — the only one the quota breaker and the passive
 * availability learner describe. Every other lane carries its own channel tag
 * and its own accounting, so a verdict about *this* lane's exit says nothing
 * about them and must never be recorded against them.
 *
 * The predicate is deliberately about what the entry *is not*: sealed, kilo,
 * aggregate, extension, chain and subscription rows each own a credential, a
 * budget or an account, and the free lane is what remains.
 */
export declare function isFreeLaneEntry(entry: any): boolean;
/** What the lane's local quota gate is holding shut, as a classified failure. */
export declare function freeLaneGateRefusal(gate: any): {
    message: string;
    code: string;
    providerRetryAfterMs?: number;
    laneQuota: true;
    laneState: string;
};
/**
 * The upstream session a turn rides on.
 *
 * A turn without a conversation id lands on the reserved "global" session,
 * shared by every such turn on this machine. Minting a fresh session per
 * id-less turn is not an option: the free lane accounts quota per session, so a
 * new id per request would burn the allowance into 429s. The stable shared
 * session is the price of that quota model — {@link warnGlobalSessionOnce}
 * makes it visible once instead of letting concurrent id-less conversations
 * silently share state.
 *
 * A `purpose` (a title generation, a summary) is folded into the seed so two
 * different purposes from one conversation do not collide on the same session.
 */
export declare function sessionSeed(options: {
    purpose?: string;
    sessionId?: string;
}): string | undefined;
export declare function warnGlobalSessionOnce(options: {
    sessionId?: string;
}, warn?: (message: string) => void): boolean;
//# sourceMappingURL=adapter.d.ts.map