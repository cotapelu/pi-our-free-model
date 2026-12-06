// Port shim (scripts/lib): upstream imported a single module that the port
// split across several compiled files. Every symbol the port still keeps in the
// primary module is re-exported with `export *`; only the names the split moved
// elsewhere are re-exported explicitly, so a ported suite can import exactly what
// the upstream module used to export. Added while porting scripts/ (audit: 0
// missing under scripts/); see commit "harness test suites".
export * from "../../dist/packages/core/catalog.js";
// buildCatalog moved to catalog-rows.js in the port. capabilityTagsOf is still
// un-ported port-wide, so a suite needing it (catalog-test) stays blocked.
export { buildCatalog } from "../../dist/packages/core/catalog-rows.js";
