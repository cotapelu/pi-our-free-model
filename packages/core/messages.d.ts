/**
 * Harness message vocabulary <-> upstream wire shapes, plus the SSE readers that
 * turn provider events back into harness `StreamChunk`s.
 *
 * Three provider shapes are in play because the free lane is not one API:
 * `chat` (OpenAI Chat Completions), `responses` (OpenAI Responses) and
 * `messages` (Anthropic Messages). Which one a model answers on is fixed by
 * `wireFor` in upstream.ts.
 *
 * Ported from dsh's `src/messages.js`.
 *
 * @module pi-extension/messages.js
 */
import { baseModelId, restoreToolName, toToolDefs, needsVision } from "./upstream.js";
/**
 * Drop tool calls that were never answered, and answers with no call.
 */
export declare function repairToolPairing(messages: any[] | undefined): any[];
/**
 * Project harness messages onto OpenAI Chat Completions.
 */
export declare function toChatMessages(messages: any[] | undefined, resolveImage?: (attachment: any) => string | undefined, warnings?: string[]): any[];
/** Project harness messages onto the Anthropic Messages shape. */
export declare function toClaudeMessages(messages: any[] | undefined, resolveImage?: (attachment: any) => string | undefined, warnings?: string[]): {
    system: string | undefined;
    messages: any[];
};
/** Project harness messages onto the OpenAI Responses input item list. */
export declare function toResponseInput(messages: any[] | undefined, resolveImage?: (attachment: any) => string | undefined, warnings?: string[]): any[];
export { baseModelId, restoreToolName, toToolDefs, needsVision };
//# sourceMappingURL=messages.d.ts.map