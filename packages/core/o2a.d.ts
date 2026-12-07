/**
 * O2A barrel export - re-exports all O2A modules.
 *
 * This is the single entry point for all O2A functionality. The `rewrite/` pair is the
 * shape-agnostic decomposition of the free lane's tool renaming (`tool-names`) and per-wire
 * declaration shaping (`tool-shape`); it is the reference the top-level `tool-renames` /
 * `official-tools` / `toolshape` modules were built from.
 */
export * from "./o2a/version.js";
export * from "./o2a/headers.js";
export * from "./o2a/identity.js";
export * from "./o2a/tool-renames.js";
export * from "./o2a/rewrite/tool-names.js";
export * from "./o2a/rewrite/tool-shape.js";
export * from "./o2a/official-prompt.js";
export * from "./o2a/toolshape.js";
export * from "./o2a/official-tools.js";
export * from "./o2a/gateway-body.js";
//# sourceMappingURL=o2a.d.ts.map