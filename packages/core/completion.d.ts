/**
 * The shared turn entry, plus the projection between OpenAI bodies and this
 * provider's own shapes.
 *
 * In DSH this was the file that made one adapter serve two listeners: the
 * OpenAI/Responses listener hands over a raw body, and the Anthropic listener
 * hands over messages it already projected — because re-spelling them as OpenAI
 * blocks and back would lose thinking blocks and block ordering. Both shapes end
 * at the same adapter call, so there is **exactly one place** that decides which
 * model runs.
 *
 * The port keeps that property: `createForwardCompletion` takes the *streaming*
 * interface as a parameter rather than importing one, so the pi extension and the
 * HTTP gateway drive the same reasoning path without either importing the other.
 *
 * Ported from dsh's `src/core/completion.js`.
 *
 * @module pi-extension/core/completion.js
 */
import { ROUTE_MAIN, ROUTE_REGION } from "@ofm/core/adapter";
/** Harness usage as an OpenAI `usage` envelope. */
export declare function toOpenAiUsage(usage: any): any;
/** The routes this lane publishes; the region one is opt-out per installation. */
export interface LaneMembership {
    [ROUTE_MAIN]?: string[];
    [ROUTE_REGION]?: string[];
}
/** Every model id a caller may address: the main route, plus the region route unless it is hidden. */
export declare function routableModelIds(snapshot: any): Set<string>;
/** The `/v1/models` rows, with the effort menu a model actually declares. */
export declare function publicModelRows(snapshot: any, effortsFor: (model: any, requested: any, fallback: any) => any, defaultEffortFor: (model: any) => string): any[];
/** What one turn produced, folded from its chunks. */
export interface ForwardOutcome {
    text: string;
    toolCalls: Array<{
        slot: number;
        id: string;
        name: string;
        arguments: string;
    }>;
    usage: any;
    truncated: boolean;
    error?: string;
    failure?: any;
}
/** A streaming turn, as `createForwardCompletion` drives it. */
export type StreamFn = (options: any, entry: any, snapshot: any) => AsyncIterable<any>;
/**
 * Freeze this request's model and config snapshot, so the two listeners share one
 * reasoning path.
 *
 * `signal` is a *lifetime* signal — a process stopping reason — and is combined
 * with the request's own rather than replacing it, so an aborted request still
 * aborts while the runtime still lives.
 */
export declare function createForwardCompletion({ adapter, state, signal, onStopped, notFound, }: {
    /** Anything with a `.stream(options, entry, snapshot)` method. */
    adapter: {
        stream: StreamFn;
    };
    /** The current catalog + membership + settings, read per request. */
    state: () => any;
    /** The runtime's lifetime signal; aborted means "stopped", not "this request". */
    signal?: AbortSignal;
    onStopped?: () => Error & {
        statusCode: number;
    };
    notFound?: (model: string) => Error & {
        statusCode: number;
    };
}): (request: any, onChunk?: (chunk: any) => void) => Promise<ForwardOutcome>;
/** An OpenAI (or Responses) body, as this provider's own message vocabulary. */
export declare function fromOpenAiMessages(body: any, isResponses: boolean, modelId: string): any[];
/** Fold one streamed chunk into the outcome the caller reads at the end. */
export declare function foldForwardOutcome(outcome: ForwardOutcome, chunk: any): ForwardOutcome;
//# sourceMappingURL=completion.d.ts.map