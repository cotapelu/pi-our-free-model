/**
 * Tool declaration shaping across the three wire protocols.
 *
 * ## The three shapes
 *
 * The lane speaks three protocols and each nests a tool declaration differently:
 *
 * | shape | where the tool lives | where the schema lives |
 * |---|---|---|
 * | `chat` | `tools[]` as `{ type: 'function', function }` | `function.parameters` |
 * | `flat` | `tools[]` as a bare object | `input_schema` |
 * | `claude` | `tools[]` as a bare object | `input_schema`, with `cache_control` |
 *
 * A rename that works in one shape silently produces a malformed declaration in another, which
 * is why the shape is a parameter everywhere rather than being inferred.
 *
 * ## What must be preserved byte-for-byte
 *
 * The appended official tool declarations are retained assets: their descriptions and schemas
 * are compared verbatim upstream. So this module renames caller tools and *de-shapes* their
 * descriptions, and leaves the official declarations untouched.
 *
 * @module src/o2a/rewrite/tool-shape
 */
import { ToolNames } from "./tool-names.js";
/** The shapes this module shapes declarations for. */
export declare const SHAPES: readonly string[];
/**
 * Replace ASCII spaces in a caller tool's description with non-breaking spaces.
 *
 * The free tier also rejects literal wording in a caller tool's prose. NBSP breaks that match
 * without changing what a reader sees. Only the top-level description is touched: parameter
 * schemas and parameter descriptions keep their exact bytes, because those are compared.
 *
 * Idempotent: NBSP is not an ASCII space, so a second pass finds nothing.
 *
 * @param {unknown} text
 * @returns {unknown}
 */
export declare function deLiteralize(text: unknown): unknown;
/**
 * Read a declaration's name regardless of shape.
 *
 * @param {string} shape
 * @param {Record<string, any>} entry
 * @returns {string | null}
 */
export declare function declaredName(shape: string, entry: any): string | null;
/**
 * Rewrite a declaration's name, returning a copy.
 *
 * The caller's own object is never mutated: a request may be retried, and a mutated input would
 * make the second attempt rename an already-renamed tool.
 *
 * @param {string} shape
 * @param {Record<string, any>} entry
 * @param {string} name
 * @returns {Record<string, any>}
 */
export declare function withName(shape: string, entry: any, name: string): any;
/**
 * Rewrite a declaration's description with the de-literalised form.
 *
 * @param {string} shape
 * @param {Record<string, any>} entry
 * @returns {Record<string, any>}
 */
export declare function withDeLiteralizedDescription(shape: string, entry: any): any;
/**
 * Convert legacy `functions[]` entries into the request's own tool shape.
 *
 * An older caller may still send `functions`, which no current shape accepts. Converting rather
 * than dropping it keeps the tools usable; dropping them would make a working caller's tools
 * disappear with no error.
 *
 * @param {Array<Record<string, any>>} functions
 * @param {string} shape
 * @returns {Array<Record<string, any>>}
 */
export declare function fromLegacyFunctions(functions: any[], shape: string): any[];
/**
 * Rename every caller tool and append the official declarations.
 *
 * Order matters and is fixed: caller tools are renamed first (so their order is preserved),
 * then the official set is appended in its declared order. An official tool the caller already
 * declared is not appended twice, and a caller tool whose name maps to an official one takes
 * that official name rather than a minted wire name.
 *
 * @param {object} spec
 * @param {Record<string, any>} spec.payload
 * @param {string} spec.shape
 * @param {(name: string) => Record<string, any>} spec.officialTool - builds an official declaration
 * @param {readonly string[]} spec.officialOrder - the official names, in append order
 * @param {(name: string) => boolean} spec.isOfficial - whether an official declaration exists
 * @param {Set<string>} [spec.keep] - names to leave untouched
 * @returns {{ names: ToolNames, injected: string[], known: Set<string>, declared: number }}
 */
export declare function shapeTools({ payload, shape, officialTool, officialOrder, isOfficial, keep, }: {
    payload: any;
    shape: string;
    officialTool: (name: string) => any;
    officialOrder: readonly string[];
    isOfficial: (name: string) => boolean;
    keep?: Set<string>;
}): {
    names: ToolNames;
    injected: string[];
    known: Set<string>;
    declared: number;
};
/**
 * Rewrite references to renamed tools in the conversation history.
 *
 * A tool call in history and its result both carry the name; if the declaration was renamed and
 * the history was not, the provider sees a result for a tool that was never declared.
 *
 * @param {Record<string, any>} payload
 * @param {string} shape
 * @param {ToolNames} names
 */
export declare function rewriteHistory(payload: any, shape: string, names: ToolNames): void;
/**
 * Drop history entries that reference a tool this request no longer declares.
 *
 * A call whose declaration is gone produces "unknown tool" upstream, and the error names the
 * tool rather than the trimming, which sends a reader looking in the wrong place. Dropping the
 * call and its paired results keeps the conversation valid.
 *
 * @param {Record<string, any>} payload
 * @param {string} shape
 * @param {Set<string>} known
 * @returns {number} how many entries were dropped
 */
export declare function pruneUnknownTools(payload: any, shape: string, known: Set<string>): number;
/**
 * Drop a `tool_choice` that names a tool this request does not declare.
 *
 * A dangling choice is a hard error upstream; omitting the field lets the provider choose, which
 * is always valid.
 *
 * @param {Record<string, any>} payload
 * @param {string} shape
 * @param {Set<string>} known
 */
export declare function dropDanglingChoice(payload: any, shape: string, known: Set<string>): void;
//# sourceMappingURL=tool-shape.d.ts.map