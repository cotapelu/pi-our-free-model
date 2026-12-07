# Architecture Document

**Project:** Our Free Model (OFM) — Independent LLM API Provider & Management Console  
**Version:** 0.2.x  
**Last Updated:** 2025  

---

## 1. High-Level Overview

Our Free Model (OFM) is a **standalone LLM API provider** that exposes four model lanes behind OpenAI/Anthropic/Gemini/Responses-compatible HTTP endpoints. It runs in three modes:

| Mode | Entry Point | Description |
|------|-------------|-------------|
| **HTTP Server** | `node dist/apps/server/main.js` | Standalone API provider — any coding agent (pi, Claude Code, Codex, Continue, Cline, Cursor, `curl`) points `base-url` here |
| **Standalone Service** | `node dist/apps/standalone/main.js` | Full local service — management console + 4 dialects + LAN relay, installs independently |
| **Pi Extension** | `pi install .` | Mounts inside the pi editor as an extension, same domain logic |

**Core Philosophy:** One codebase, three mounting strategies. No host dependency — the provider is self-contained.

---

## 2. Repository Layout

```
pi-our-free-model/
├── dsh-our-free-model/          # Original DSH 2.9.1 source (reference, not in git)
├── packages/                    # Libraries (278 TypeScript files, ~271K lines)
│   ├── core/                    # Domain logic: lanes, chains, catalog, token-saver, accounts, o2a
│   ├── gateway/                 # HTTP server, 4 dialect codecs, dispatch, chain, recovery
│   ├── provider/                # Pi extension entry point
│   ├── standalone/              # Console React app + service entry + channels
│   ├── console/                 # Browser console (React + TypeScript)
│   ├── shared/                  # Shared utilities (api, sanitizer, kilo, ago, copy)
│   ├── worker/                  # Cloudflare Worker (EAC gateway)
│   └── desktop/                 # Tauri shell (logic TS + Rust shell)
├── apps/                        # Entry points (runnable)
│   ├── server/                  # API provider entry point
│   ├── standalone/              # Standalone service CLI
│   └── extension/               # Pi extension entry
├── scripts/                     # 210 build/test/audit/probe scripts
├── tests/                       # 69 test suites, 1325 checks
├── vendor/                      # channel-pack (copy), magpie (pinned sha256)
├── config/                      # Configuration schemas
├── docs/                        # Documentation
└── dist/                        # Compiled output (what actually runs)
```

---

## 3. Four Model Lanes (Core Product)

| Lane | Upstream | Credential | Key Characteristics |
|------|----------|------------|---------------------|
| **`ofm-kilo`** | Kilo AI (`api.kilo.ai`) | **None** — free pool, no auth | No login, no key, no fingerprint |
| **`ofm-opencode`** | OpenCode free tier | Pooled public credential + **client fingerprint** | Request must match byte-for-byte CLI |
| **`ofm-eac`** | Co-paid lane | **AES-256-GCM seal** (3 shards) | Credential never in readable form |
| **`ofm-aggregate`** | **76 third-party providers** | User's own keys | User manages own quota |
| **`ofm-chain/<name>`** | Fallback chain | Virtual model | First link that answers wins |

> **The first two lanes are the product's raison d'être:** *No login, no sign-up, no API key, no config.*

---

## 4. Wire Protocols (All Implemented)

| Route | Protocol |
|-------|----------|
| `POST /v1/chat/completions` | OpenAI Chat Completions (streaming) |
| `POST /v1/messages`, `POST /v1/messages/count_tokens` | Anthropic Messages |
| `POST /v1/responses` | OpenAI Responses |
| `POST /v1beta/models/{model}:generateContent` | Gemini native |
| `GET /v1/models` | Model list (OpenAI + Gemini shapes) |
| `GET /health` | Liveness |
| `GET /v1/announcements`, `POST /v1/announcements/ack` | Announcement feed |
| `GET /v1/events` | SSE push (hello snapshot + heartbeat) |
| `GET /v1/picks` | Recommended projects star counts |
| `GET /v1/sponsor` | Sponsor copy as data |

All behind **key fence + CORS**, bind loopback with port retry/scan.

---

## 5. Package Architecture

### 5.1 `packages/core/` — Domain Logic

| Module | Responsibility |
|--------|----------------|
| `lane.ts` | Shared plumbing for keyless lanes: alias restoration, error translation, transport guards |
| `kilo.ts` | Kilo AI free pool provider (no credentials) |
| `opencode.ts` | OpenCode free tier with client fingerprint |
| `eac-lane.ts` | Co-paid lane (AES-256-GCM seal, 3 shards) |
| `aggregate-lane.ts` | 76 third-party providers with user keys |
| `chains.ts` / `chain-store.ts` | Fallback chains (combos) with intersection capabilities |
| `catalog.ts` | Live listing + offline snapshot + static roster |
| `fingerprint.ts` | OpenCode v2 client fingerprint (UA, session headers, tool declarations) |
| `o2a/` | Official prompt/tool restore, wire name mapping (ported from opencode2api) |
| `token-saver/` | 12 filters for tool-output compaction (git-diff, grep, find, etc.) |
| `accounts/` | 10 account channels with queue/cooldown/selection, RPC 45 methods |
| `catalog-rows.ts` | Model roster rendering |
| `stream.ts` | Provider SSE → harness StreamChunk projection (3 wire shapes) |
| `transport.ts` | Body-shape sniffing, idle watchdog, DSML scrubber, error copy |
| `upstream.ts` | Upstream wire: endpoints, headers, session management |
| `adapter.ts` | Provider adapter (chain silence watchdog, commit rule, payload building) |
| `messages.ts` | Three wire codecs (chat, claude, responses) |
| `feed.ts` / `feed-ack.ts` | Remote announcement feed with sanitization |
| `updater.ts` | In-app upgrade: Ed25519 manifest, per-file SHA-256, atomic swap |
| `reload.ts` | Self hot-reload against injected host |
| `trust.ts` | Request fence: composition connection service first, loopback replica second |
| `push.ts` | SSE push hub with heartbeat |
| `vault.ts` / `vault-anchor.ts` / `vault-data.ts` | Seal unlock (3 shards, AES-256-GCM) |
| `subscription-*.ts` | Private subscription sidecar |

### 5.2 `packages/gateway/` — HTTP Gateway

| Module | Responsibility |
|--------|----------------|
| `server.ts` | HTTP server, routing, key fence, CORS, port bind (loopback + LAN retry) |
| `dispatch.ts` | `performUpstream` for 4 dialects — payload building per lane |
| `protocol.ts` | Bearer auth, CORS, bodies, OpenAI error envelopes |
| `chain.ts` | Chain routing over dispatch |
| `classify.ts` | Failure vocabulary, `forwardFailure` for 3 dialects |
| `recovery.ts` | Silent-stop recovery, chain silence watchdog (25s) |
| `optimize.ts` | 5 local-only requests (quota probe, shell prefix, title, suggestion, filepath) |
| `egress.ts` | Switchable outlet (loopback only; mihomo/Clash intentionally not ported) |
| `store.ts` | JsonStore (0600), usage accounting, day keys, atomic writes |
| `forward-server.ts` | Forward listener for other local agents |
| `anthropic.ts` / `gemini.ts` / `responses.ts` | **Pure codecs, no I/O** — wire protocol translation |
| `chain.ts` | Chain routing over dispatch |
| `recovery.ts` | Silent-stop recovery |
| `classify.ts` | Failure vocabulary, `forwardFailure` |
| `probe.ts` | Availability probing + egress detection |
| `responses.ts` | OpenAI Responses codec |
| `chain.ts` | Chain routing over dispatch |
| `store.ts` | JsonStore (0600), usage accounting, day keys |

### 5.3 `packages/standalone/` — Console & Service

| Area | Description |
|------|-------------|
| `service.ts` | Standalone product entry: API provider + console host + LAN relay |
| `management.ts` | Management API (model, channel, config) |
| `channels/` | Worker-per-instance architecture for channel pack isolation |
| `frontend/` | **30+ React components** (TypeScript + Tailwind + Vite) |
| `eac.ts` | EAC lane for standalone |
| `desktop-update.ts` | Auto-update for desktop |

#### Frontend Pages (30+ components)

| Page | Purpose |
|------|---------|
| `models.tsx` | Model roster with live availability |
| `settings.tsx` | Free lane, EAC, forward, egress, preferences |
| `dashboard.tsx` | Usage heatmap, trends, per-model stats |
| `channels.tsx` | EAC router channels (10 providers) |
| `plugins.tsx` / `extensions.tsx` | Marketplace: discover, install, update |
| `routing.tsx` | Chain editor (fallback chains) |
| `saver.tsx` | Token saver switches & measurements |
| `workspace.tsx` | Engine tools + subscription accounts |
| `providers.tsx` | Aggregate provider management |
| `feedback.tsx` | GitHub-backed feedback with device code auth |
| `plugins.tsx` | OFM Extensions platform (registry, manifest verification) |

**Motion System:** 12 hooks (`useSpotlight`, `useTilt`, `useReveal`, `useCountUp`, `useMagnetic`, `useParallax`, `useMotionSetting`) with shared rAF loop.

**Charts:** Heatmap, TrendChart, Sparkline (hand-drawn SVG).

### 5.4 `packages/worker/` — Cloudflare Worker

| Module | Purpose |
|--------|---------|
| `validation.ts` | **Single module both hosts run** (Cloudflare + Node) — HMAC-SHA256 verification |
| `node-host.ts` | Node HTTP server → Web `fetch(request, env, ctx)` adapter |
| `auth-github.ts` | GitHub OAuth gate, state HMAC, star verdicts, 12h recheck |
| `analytics.ts` | Per-IP numbers, salted, pruned, atomic write |
| `rate-limiter.ts` | Fixed-window limit per key |
| `verify.ts` | Deployment self-check: signs routes, verifies relay |

### 5.5 `packages/console/` — Pi Extension Console

| File | Purpose |
|------|---------|
| `chrome.tsx` | 13 primitives + 4 SVG charts (Heatmap, TrendChart, Sparkline, Tank) |
| `perf.tsx` | Performance charts (PerfCharts, PerfTrendChart) |
| `sanitizer.tsx` / `sanitizer-materialize.tsx` | Announcement HTML allowlist parser |
| `sponsor-ui.tsx` | Sponsor banner + notice |
| `pages/` | 13 pages (dashboard, forward, egress, preferences, news, upgrade, picks, ledger, aggregate, saver, routing, settings) |

### 5.6 `packages/desktop/` — Tauri Shell

| Boundary | Handling |
|----------|----------|
| Rust shell (`src-tauri/`) | **Copy verbatim** — Rust doesn't run in Node |
| `service-host.ts` | Node logic ported to TS |
| `ui/titlebar.ts` | Custom titlebar logic |

---

## 6. Entry Points (`apps/`)

| Entry | Command | Purpose |
|-------|---------|---------|
| `apps/server/main.ts` | `node dist/apps/server/main.js` | API provider — any agent points `base-url` here |
| `apps/standalone/main.ts` | `node dist/apps/standalone/main.js` | Standalone service (console + 4 dialects + LAN relay) |
| `apps/extension/main.ts` | `pi install .` | Pi extension mount |

---

## 7. Four Model Lanes (Deep Dive)

### 7.1 `ofm-kilo` — Kilo AI Free Pool
- **Credential:** None
- **Endpoint:** `api.kilo.ai`
- **Adaptations:** No Authorization header, payload normalized to gateway vocab (`reasoning` not `reasoning_effort`), body-shape transport guard
- **Trade-off:** Upstream may log prompts for service improvement

### 7.2 `ofm-opencode` — OpenCode Free Tier
- **Credential:** Pooled public (`Bearer public`) + **client fingerprint**
- **Fingerprint:** v2 UA, 4 session headers, session id (`ses_` + descending timestamp), 2 tool declarations (`read`, `shell`)
- **Gate:** `403 FreeTierError` if fingerprint mismatches
- **Transport:** Body-shape sniffing, idle watchdog, DSML scrubber

### 7.3 `ofm-eac` — Co-Paid Lane
- **Credential:** AES-256-GCM seal split across 3 shards
- **Seal:** Never in readable form in package
- **Wire:** `laneFetch` uses `node:https` (not global fetch) to preserve signed bytes
- **Validation:** HMAC-SHA256 over `timestamp \n METHOD \n path \n sha256(body)`

### 7.4 `ofm-aggregate` — 76 Third-Party Providers
- **Config:** User pastes keys in settings page
- **Catalog:** `buildAggregateCatalog` from settings → roster rows
- **Resolver:** `resolveProvider` = single place for credential/baseURL/headers
- **Wire mapping:** `openai-chat`→`chat`, `openai-responses`→`responses`, `anthropic-messages`→`messages`

### 7.5 `ofm-chain/<name>` — Fallback Chains
- Virtual model = ordered list of physical models
- First link that answers wins
- Capability intersection (not union) — never advertise what weakest link can't do
- Strategies: `fallback`, `round-robin`, `smart`, `usage`, `pace`

---

## 8. Key Architectural Patterns

### 8.1 Transport Guards (Shared)
| Guard | Problem Solved |
|-------|----------------|
| **Body-shape sniffing** | Gateway answers 200 with JSON over SSE stream, or stream request with JSON document — sniff by head, not `Content-Type` |
| **Idle watchdog** | Keepalive comments don't reset deadline; only `data:` lines reset |
| **DSML scrubber** | DeepSeek v4 leaks `<｜DSML｜…>` markup — held until `>` or flush |
| **Head replay** | Read head (4KB) to sniff shape, then replay head + live reader as single stream |

### 8.2 Fingerprint System (OpenCode Lane)
| Component | Purpose |
|-----------|---------|
| `gatewayHeaders` | v2 UA, 4 session headers, `Bearer public` |
| `applyFingerprintWire` | Rename client tools → `clint_<hash>`, append official 13 tools, inject `<env>` block |
| `restoreAliases` | Response-side: map `clint_*` back to caller's tool names |
| `sessionForConversation` | Stable session per conversation (quota accounting) |

### 8.3 Chain Routing
- **Failover:** Quota walls (`FreeUsageLimitError`) are **non-retryable** — retrying spends quota 3x
- **State:** `index`, `lastPick`, `walks` (failures since success, capped at `links-1`), round-robin cursor
- **Strategies:** `fallback`, `round-robin`, `smart`, `usage`, `pace`
- **Capability intersection** (not union) — only what every link can honor

### 8.4 Token Saver Pipeline
| Saver | What It Does |
|-------|--------------|
| **RTK** | 12 filters (git-diff, git-log, grep, find, ls, tree, build-output, dedup-log, search-list, smart-truncate, read-numbered, search-list) |
| **Prompt families** | `caveman` (answer compression), `ponytail` (work compression) |
| **Injection** | Prepends to system prompt per wire (`chat`/`messages`/`responses`) |

### 8.5 Failure Classification (Pure)
- `classify.ts` — Single failure vocabulary, `forwardFailure` for 3 dialects
- **No message, no host code** — verdict only (`kind`, `retryable`, `cooldownMs`, `scope`)
- Lane maps verdict → lane code (`CODE.credential`, `CODE.transport`, etc.)

### 8.2 State Persistence (All JSON, Atomic, 0600)
| Store | File | Purpose |
|-------|------|---------|
| `chain-store.ts` | `chains.json` | User chains |
| `saver-store.ts` | `saver.json` | Token saver switches |
| `aggregate-store.ts` | `aggregate.json` | 76 provider keys |
| `chain-store.ts` | `chains.json` | User chains |
| `feed-ack.ts` | `feed-ack.json` | User acknowledgements |
| `saver-stats.ts` | In-memory | Per-lane last measurement |

---

## 9. Build & Test

| Command | Description |
|---------|-------------|
| `npm run build` | `tsc` + `copy-registry.mjs` + `fix-dist-imports.mjs` |
| `npm run build:standalone` | `tsc` ×2 + `copy-registry.mjs` + `build-standalone-ui.mjs` (Vite) |
| `npm run build:desktop` | `tsc` + Tauri build |
| `npm test` | `node tests/run-all.mjs` — 69 suites, 1325 checks, parallel spawn |
| `node scripts/audit-ports.mjs` | Drift audit: file/export/definition level |

**Test Architecture:** 69 suites, 1325 checks, all offline, parallel spawn (no `&&` chain).

---

## 10. Deployment Modes

| Mode | Command | Binds |
|------|---------|-------|
| **API Provider** | `node dist/apps/server/main.js --port 18900` | Loopback + key |
| **Standalone** | `node dist/apps/standalone/main.js --port 18900` | Console + 4 dialects + LAN relay |
| **Pi Extension** | `pi install .` | Mounts in pi, serves console via gateway |

---

## 11. Known Gaps (Per AGENTS.md §3)

| Component | Status |
|-----------|--------|
| Standalone frontend (`packages/standalone/frontend/`) | ⚠️ ~7,500 lines incomplete, Vite build slow |
| Console UI (`packages/console/`) | ⚠️ ~7,500 lines, 534 TS errors on `port/console` branch |
| Vendor/channel-pack | v2.8.9 vs upstream v2.9.1 (non-blocking) |

---

## 12. Things Never Ported (By Design)

| Item | Reason |
|------|--------|
| `vendor/magpie/bin/` (68 MB) | Binary not shipped; `engine.json` pins sha256 |
| `packages/standalone/` mihomo/Clash | Requires illicit binary; returns `unavailable` |
| `packages/desktop/` Rust (Tauri) | Rust doesn't run in Node; logic ported, shell kept |

---

## 13. Verification Checklist

| Check | Command | Expected |
|-------|---------|----------|
| Build | `npm run build` | ✅ Success |
| Tests | `npm test` | 69/69 suites, 1325 checks |
| Server | `node dist/apps/server/main.js` | ✅ Listens on 18900 |
| Standalone | `node dist/apps/standalone/main.js` | ✅ Starts on 18902 |
| Audit | `node scripts/audit-ports.mjs` | 672 files, 0 missing, 0 export gaps |

---

## 13. Key Files Quick Reference

| Area | Key Files |
|------|-----------|
| **Server entry** | `apps/server/main.ts` |
| **Standalone entry** | `apps/standalone/main.ts` |
| **Gateway server** | `packages/gateway/server.ts` |
| **Dispatch** | `packages/gateway/dispatch.ts` |
| **Kilo lane** | `packages/core/kilo.ts` |
| **OpenCode lane** | `packages/core/opencode.ts` + `packages/core/fingerprint.ts` |
| **EAC lane** | `packages/core/eac.ts` + `packages/core/eac-lane.ts` |
| **Aggregate lane** | `packages/core/aggregate.ts` + `packages/core/aggregate-lane.ts` |
| **Chains** | `packages/core/chains.ts` + `packages/core/chain-store.ts` |
| **Catalog** | `packages/core/catalog.ts` + `packages/core/catalog-rows.ts` |
| **Token saver** | `packages/core/token-saver/index.ts` + `packages/core/token-saver/filters/` |
| **Accounts** | `packages/core/accounts/` (10 providers) |
| **Standalone service** | `packages/standalone/service.ts` |
| **Console UI** | `packages/console/pages/*.tsx` + `packages/console/chrome.tsx` |
| **Worker** | `packages/worker/validation.ts` + `packages/worker/node-host.ts` |

---

*Generated from full codebase scan — 278 TypeScript files, 271K lines, 69 test suites passing.*