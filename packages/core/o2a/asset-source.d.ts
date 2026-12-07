/**
 * The two captured official assets the shaping layer loads.
 *
 * The free lane fingerprints two captured assets — the official CLI system
 * prompt and the 13-tool contract — byte for byte, so these two functions are
 * the only place their bytes enter the process.
 *
 * Authoring form: read from `assets/` beside this module in the source tree, so a
 * maintainer can re-capture the assets in place. Both are also carried inline
 * below (base64, byte-faithful), and the inline form is what the *compiled*
 * module falls back to when the file is not sitting beside it.
 *
 * The fallback is not defensive padding — it is the fix for a real, silent
 * failure. `tsc` emits only `.js`/`.d.ts`, so the asset files must be copied
 * into `dist/` alongside the compiled module for a reader to find them; when
 * they are not, every read used to degrade to '' — no official prompt, no
 * official tool definitions, and every caller tool renamed to an opaque
 * `clint_` name with nothing official appended, and nothing throws (the worst
 * shape of the same hazard AGENTS.md §7 pins for `registry.json`). Carrying the
 * gate's bytes inline makes the shaping self-contained whether or not the build
 * step that copies them landed — which is exactly how the upstream bundle ships
 * (`src/o2a.js` inlines the same two constants as `OFFICIAL_PROMPT_V2` /
 * `OFFICIAL_TOOLS_V2`).
 *
 * @module src/o2a/asset-source.js
 */
/** The official CLI base prompt, verbatim; inlined bytes when the file is unreadable. */
export declare function officialPromptText(): string;
/** The captured official tool definitions as raw JSON text; inlined bytes when unreadable. */
export declare function officialToolsText(): string;
//# sourceMappingURL=asset-source.d.ts.map