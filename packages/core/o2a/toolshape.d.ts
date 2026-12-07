/**
 * Port of opencode2api `internal/gateway/toolshape.go` —
 * `renameAndCompleteTools` and `rewriteToolReferences`: make the tool list read
 * as an official CLI session.
 *
 * The walk, per shaped request:
 *
 * 1. Legacy `functions` arrays (the pre-tools OpenAI shape) are converted to
 *    the wire's tool shape and renamed like any other client tool.
 * 2. Every named client tool is renamed to an opaque `clint_` wire name (see
 *    tool-renames.js — the free tier refuses bodies that still carry another
 *    client's vocabulary). Responses built-ins and Anthropic server tools have
 *    no client name and are left untouched.
 * 3. The full official tool set for the lane is appended (official-tools.js).
 * 4. Every outbound reference to a client tool is renamed with it — named
 *    `tool_choice` (including the Responses `allowed_tools` form), legacy
 *    `function_call`, and the tool-call history each wire keeps — so the body
 *    stays self-consistent. String choices pass through untouched.
 *
 * Documented deviations from the Go original, all plugin-side necessities:
 *
 * - **Clone, don't mutate.** Go owns the payload it parsed, so `setToolName`
 *   edits entries in place; the plugin's caller tool objects are shared with
 *   the host harness, so a renamed entry is replaced with a shallow copy and
 *   the caller's object is left untouched.
 * - **Idempotence.** Go shapes a fresh body once per request. The plugin can
 *   shape an already-shaped body (retried turns), so (a) a name whose
 *   definition is verbatim-official is treated as the official declaration and
 *   not renamed or re-appended (`options.keep`), and (b) a name already
 *   carrying the `clint_` prefix is a wire name from a previous pass and is
 *   left alone.
 *
 * @module src/o2a/toolshape.js
 */
import { ToolRenameMap } from "./tool-renames.js";
/**
 * Shape the tool list of `payload` in place (`renameAndCompleteTools`).
 *
 * @param {object} payload - request body, mutated in place
 * @param {'chat'|'flat'|'claude'} shape - the wire shape the body speaks
 * @param {object} [options]
 * @param {Set<string>} [options.keep] - official tool names already declared
 *   verbatim; left untouched and not appended again
 * @returns {{ renames: ToolRenameMap, injected: string[], known: Set<string> }}
 *   the rename set, the official names this pass appended, and every wire tool
 *   name the shaped body considers valid (bound and appended officials plus
 *   the `clint_` renames) — the history sanitizer's whitelist
 */
export declare function renameAndCompleteTools(payload: any, shape: any, { keep }?: {
    keep?: Set<string>;
}): {
    renames: ToolRenameMap;
    injected: string[];
    known: Set<unknown>;
};
//# sourceMappingURL=toolshape.d.ts.map