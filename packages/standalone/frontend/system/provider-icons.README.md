# Provider Icons

`provider-icons.ts` is a generated artifact, do not edit manually. It stores SVG geometry
and brand colors for 69 providers/clients, rendered by `components/provider-icon.tsx`.

## Icon Sources

All icons come from the pinned revision of the magpie engine binary in this repo
(`vendor/magpie/bin/magpie-win32-x64.exe`, revision in `vendor/magpie/engine.json`).
magpie bundles icons as static assets with the engine, served locally via
`/api/icons/{name}` — **no network favicon fetches at runtime**. We follow the same
pattern: icons live in the source tree, bundled with the frontend, rendering even
when offline, air-gapped, or on custom domains.

Engine's MIT license and attribution in `vendor/magpie/LICENSE` and `NOTICE.md`.

## Why Keep Brand Colors

The UI itself is monochrome (background, text, borders, buttons all grayscale),
but icons keep their original brand colors for three reasons:

1. This is how magpie does it, and it's standard practice for "provider catalogs";
2. Brand marks are third-party assets, recoloring is inappropriate;
3. **Engineering impossibility**: HuggingFace, Tencent Cloud, Kiro icons rely entirely
   on color for layer distinction (each shape overlaps the next). Flattening to
   monochrome collapses the whole image to a solid block. Tried grayscale ladders
   (opacity by luminance) — just turned solid blocks into gray noise, worse.

Icons live in neutral containers (`.wb-app-icon` / `.provider-logo` have gray
background and border), only that small block is colored, so the list doesn't
become a paint palette.

## Regeneration

The generation script is one-off, not in repo (avoid making engine binary parsing
a long-term maintenance burden). To rebuild:

1. Extract all inline SVGs with `<title>` from the engine binary, emit JSON
   `{ "DeepSeek": "<svg…>", … }`;
2. Map `provider id` to magpie icon titles using the two tables below;
3. Strip `<title>`, `<filter>`, `<mask>` and their references, prefix gradient
   ids with `ofm-icon-<providerId>-` (else multiple icons on one page clobber
   each other's gradient definitions), minify whitespace;
4. Write `provider-icons.ts`.

Mapping tables (`provider id` → magpie icon title, `null` = magpie lacks it,
falls back to initials):

- **Aggregate channels** (ids from `src/providers/registry.json`): see script's `MAP`.
  Currently 61 have icons, 15 don't (Agnes AI, Cheaper Inference, Experiential,
  FleetRelay, Lightning, NaraRoute, Opper, OrcaRouter, Poolside, Scaleway,
  TokenRouter, Wafer, BazaarLink, Kimchi, LLaMA.cpp).
- **EAC channels** (from `client.js`'s `CHANNEL_PROVIDERS`): Qoder, Qoder CN,
  TRAE, Cline, MiniMax Code, Gemini have icons; LobsterAI, Loomy, Raccoon,
  ZCode don't.
- **Clients** (from `src/plugins.js`'s `WORKBENCH_CLIENTS`): Codex CLI,
  Codex Desktop, Claude Code, Gemini CLI have icons; CC Switch, Codex++ don't.

Adding a provider without an icon requires no change here — `ProviderIcon` falls
back to the first two letters of the name, never an empty box.