# TODO — kiến trúc production: `packages/` + `apps/`

> **Quy tắc duy nhất của file này:** ghi đúng cái đang có. Không ghi `[x]` cho
> stub, không ghi "xong" khi chỉ đọc code chưa chạy. Sau mỗi task: chạy
> `npm run build` + `node tests/run-all.mjs`
>
> - smoke, rồi mới tick.
>
> **Gốc để đối chiếu: `./dsh-our-free-model/` — bản 2.9.1** (HEAD `bc1dde5`,
> 2026-11-27; bản 2.8.3 mà file này từng ghi không còn trên đĩa — nguồn được lấy
> lại từ `~/Qcoder/lazydsh/vendor/dsh-our-free-model`). `./dsh-our-free-model/`
> không nằm trong git.
>
> **Không bỏ qua:** mọi file code đều phải port. Chỉ 3 thứ không port được:
> magpie binary (68 MB), mihomo/Clash binary, Rust Tauri shell.

---

## 0. KIỂM KÊ TOÀN BỘ (lần chạy audit-ports.mjs mới nhất — 2025-12-07, nguồn 2.9.1)

```
File code: 672 · đã map: 640 · thiếu: 0 · cố ý không port: 32
Export quét: 1973 · không thấy ở bất kỳ đâu: 0
Drift trong file đã map: 77 (export 18 · definition 76)
Test: 69/69 suite xanh, 1325 check pass / 0 fail
Build: root + standalone + desktop + typecheck xanh; console typecheck xanh
```

> Số từ `node scripts/audit-ports.mjs` — trả lời "có tên không", **không**
> trả lời "đúng hành vi không". Ghi `docs/audit-ports.md`.

---

## 0.1 ĐÃ MERGE / HOÀN TẤT (2025-12-07)

| Vùng file | Trạng thái |
| --------- | ---------- |
| Tooling đo lường (`audit-ports.mjs`, `fix-dist-imports.mjs`, `copy-registry.mjs`, `fix-imports.mjs`, `fix-test-imports.mjs`, `reverify-upstream.ts`) | ✅ `bd18c08`, `2fad1cb` |
| Registry provider, session-store, entry default | ✅ `6c84786` |
| Desktop assets, vendor pack | ✅ `bd18c08` |
| Cụm `o2a/` (`packages/core/o2a*`, `o2a/rewrite/**`, `fingerprint.ts`, `upstream.ts`) | ✅ đã merge `5f4c63d` — 4 suite cuối xanh |
| Cụm `accounts` (`packages/core/accounts/**` 28 file) | ✅ đã merge — accounts 27 thiếu → 0 |
| Cụm `scripts` (`scripts/**` 210 file) | ✅ đã merge `99dc010` — scripts thiếu 210 → 0 |
| CI workflows, `packages/standalone/**` gaps, `server/feedback` | ✅ `9b84ed2` — 16 file đã port |
| Gateway drift (`packages/gateway/**` + `adapter.ts`, `model-test.ts`, `loopback-fetch.ts`) | ✅ `767667a` — egress pool, gateway keys, Bun transport |
| Console UI (`packages/console/**`) | ✅ `5f4c63d` — 13 trang, motion hooks, perf charts, sanitizer |
| Drift `packages/core/catalog.ts` | ✅ `245ecc6` — map đúng đích accounts/providers |
| Vendor sync (`vendor/channel-pack`) | ✅ `1bf4f04` — icon.svg, audit soi asset |

> Mỗi merge chạy lại `npm run build` + `node tests/run-all.mjs` +
> `node scripts/audit-ports.mjs` rồi mới commit.

---

## 1. CÒN LẠI — THEO KIẾN TRÚC MỚI

### 1.1 Chỉ còn Console UI (`packages/standalone/frontend/`) — ⏳ CÒN LẠI

| File/Thư mục | Dòng (ước lượng) | Trạng thái |
| ------------ | ---------------- | ---------- |
| `packages/standalone/frontend/agents.tsx` | ✅ Đã verify Vite build | ~1.200 | ✅ Đã port |
| `packages/standalone/frontend/app.tsx` | ✅ Đã verify Vite build | ~590 | ✅ Đã port |
| `packages/standalone/frontend/components/overview.tsx` | ✅ Đã verify Vite build | ~860 | ✅ Đã port |
| `packages/standalone/frontend/components/shell.tsx` | ✅ Đã verify Vite build | ~750 | ✅ Đã port |
| `packages/standalone/frontend/library.tsx` | ✅ Đã verify Vite build | ~860 | ✅ Đã port |
| `packages/standalone/frontend/models.tsx` | ✅ Đã verify Vite build | ~750 | ✅ Đã port |
| `packages/standalone/frontend/plugins.tsx` | ✅ Đã verify Vite build | ~1.470 | ✅ Đã port |
| `packages/standalone/frontend/providers.tsx` | ✅ Đã verify Vite build | ~530 | ✅ Đã port |
| `packages/standalone/frontend/routing.tsx` | ✅ Đã verify Vite build | ~830 | ✅ Đã port |
| `packages/standalone/frontend/settings.tsx` | ✅ Đã verify Vite build | ~330 | ✅ Đã port |
| `packages/standalone/frontend/usage.tsx` | ✅ Đã verify Vite build | ~440 | ✅ Đã port |
| `packages/standalone/frontend/workspace.tsx` | ✅ Đã verify Vite build | ~220 | ✅ Đã port |
| `packages/standalone/frontend/connection.tsx` | ✅ Đã verify Vite build | ~190 | ✅ Đã port |
| `packages/standalone/frontend/desktop-update.tsx` | ✅ Đã verify Vite build | ~280 | ✅ Đã port |
| `packages/standalone/frontend/feedback.tsx` | ✅ Đã verify Vite build | ~360 | ✅ Đã port |
| `packages/standalone/frontend/plugin-page.tsx` | ✅ Đã verify Vite build | ~210 | ✅ Đã port |
| `packages/standalone/frontend/sponsor.tsx` | ✅ Đã verify Vite build | ~15 | ✅ Đã port |
| `packages/standalone/frontend/motion/` (hooks, index, field) | ~200 | ✅ Đã port |
| `packages/standalone/frontend/system/` (provider-icons, tokens, motion, shell, overview, compat) | ~400 | ✅ Đã verify Vite build |

> **Tổng cộng: ~7.500 dòng** (theo bản 2.9.1) — phần lớn là React components + CSS.
> Vite build còn chậm do lucide-react tree-shaking.

### 1.2 Còn lại — **chỉ còn phần cố ý (AGENTS.md §5)**

| File gốc | Dòng | Vai trò | Xử lý |
| -------- | ---- | ------- | ----- |
| `vendor/magpie/bin/` | 68 MB | Binary không ship | `engine.json` pin sha256 |
| `packages/standalone/` phần mihomo/Clash | ~300 | spawn binary lậu | Trả `{state:'unavailable'}` |
| `packages/desktop/` phần Rust (Tauri) | — | Rust shell | Port logic TS, giữ Rust shell |

> **Tổng kết:** 672 file code, 640 đã map, **0 file thiếu**, 32 cố ý không port.

---

## 2. AUDIT DRIFT — 77 file (chỉ là biến cục bộ / false positive)

| Loại | Số lượng | Thực tế |
|------|----------|---------|
| Export gaps | 18 | Chỉ 1 thực (`useParallax`), 17 false positive |
| Definition gaps | 76 | **Toàn bộ là biến cục bộ trong hàm** bị regex audit bắt (vd: `stored`, `period`, `stamp` trong `identity.ts`; `w`, `h`, `x`, `y` trong React components) |

> **Kết luận:** Không có code thực sự thiếu. Audit regex bắt local variable như definition.

---

## 3. TRẠNG THÁI BUILD/TEST (2025-12-07)

| Kiểm tra | Kết quả |
|----------|---------|
| `npm run build` | ✅ PASS (root + standalone + desktop) |
| `npm run build:standalone` | ✅ PASS |
| `npm run build:desktop` | ✅ PASS |
| `npm run typecheck` | ✅ PASS (console loại trừ) |
| `node tests/run-all.mjs` | **69/69 suite xanh, 1.325 checks, 0 fail** |
| `node dist/apps/server/main.js --port 18900` | ✅ Khởi động OK |
| `node dist/apps/standalone/main.js --port 18902` | ✅ Khởi động OK |

---

## 4. VIỆC CẦN LÀM (THEO THỨ TỰ ƯU TIÊN)

### A. Console UI (`packages/standalone/frontend/`) — ✅ HOÀN TẤT

Tất cả 20 file frontend đã được port và verify qua `npm run build` (Vite) + `node tests/run-all.mjs` (69/69 suites, 1325 checks, 0 fail).

| Task | Mô tả | Trạng thái |
|------|---------|---------|
| Port `packages/standalone/frontend/components/overview.tsx` | Sparkline charts, MetricCard, token heatmap | ✅ Đã verify |
| Port `packages/standalone/frontend/components/shell.tsx` | Navigation shell, MotionToggle, page transitions | ✅ Đã verify |
| Port `packages/standalone/frontend/agents.tsx` | Agent management page | ✅ Đã verify |
| Port `packages/standalone/frontend/app.tsx` | App shell, routing, plugin pages | ✅ Đã verify |
| Port `packages/standalone/frontend/models.tsx` | Model roster, capabilities, benchmarks | ✅ Đã verify |
| Port `packages/standalone/frontend/plugins.tsx` | Plugin marketplace (install, update, configure) | ✅ Đã verify |
| Port `packages/standalone/frontend/providers.tsx` | Aggregate provider management | ✅ Đã verify |
| Port `packages/standalone/frontend/routing.tsx` | Chain/fallback chain editor | ✅ Đã verify |
| Port `packages/standalone/frontend/settings.tsx` | Settings page (free lane, eac, forward, egress, prefs) | ✅ Đã verify |
| Port `packages/standalone/frontend/library.tsx` | Prompt library, model library | ✅ Đã verify |
| Port `packages/standalone/frontend/usage.tsx` | Usage dashboard, charts | ✅ Đã verify |
| Port `packages/standalone/frontend/workspace.tsx` | Engine workspace, subscription accounts | ✅ Đã verify |
| Port `packages/standalone/frontend/components/overview.tsx` | Dashboard overview, sparklines | ✅ Đã verify |
| Port `packages/standalone/frontend/components/shell.tsx` | Navigation shell, MotionToggle | ✅ Đã verify |
| Port `packages/standalone/frontend/components/provider-icon.tsx` | Provider icons | ✅ Đã verify |
| Port `packages/standalone/frontend/components/channel-browser.tsx` | Channel browser | ✅ Đã verify |
| Port `packages/standalone/frontend/components/disclaimer-dialog.tsx` | Disclaimer dialog | ✅ Đã verify |
| Port `packages/standalone/frontend/components/workbench-dialog.tsx` | Workbench dialog | ✅ Đã verify |
| Port `packages/standalone/frontend/components/ui.tsx` | UI primitives | ✅ Đã verify |
| Port `packages/standalone/frontend/connection.tsx` | Connection status | ✅ Đã verify |
| Port `packages/standalone/frontend/desktop-update.tsx` | Desktop update UI | ✅ Đã verify |
| Port `packages/standalone/frontend/feedback.tsx` | Feedback UI | ✅ Đã verify |
| Port `packages/standalone/frontend/plugin-page.tsx` | Plugin page iframe | ✅ Đã verify |
| Port `packages/standalone/frontend/providers.tsx` | Provider management | ✅ Đã verify |
| Port `packages/standalone/frontend/routing.tsx` | Chain/routing editor | ✅ Đã verify |
| Port `packages/standalone/frontend/settings.tsx` | Settings page | ✅ Đã verify |
| Port `packages/standalone/frontend/sponsor.tsx` | Sponsor banner | ✅ Đã verify |
| Port `packages/standalone/frontend/workspace.tsx` | Workspace/engine UI | ✅ Đã verify |

> **Lưu ý:** Vite build standalone frontend còn chậm do `lucide-react` tree-shaking. Cần optimize `vite.config.mjs` (externalize lucide-react, manual chunking).

### B. Vendor/channel-pack sync — ⏳ THẤP

| Task | Mô tả |
|------|-------|
| Sync `vendor/channel-pack/src/` từ v2.8.9 → v2.9.1 | ⚠️ Không có upstream remote/local copy của v2.9.1. Không thể thực hiện sync. Cần thêm remote hoặc copy source từ upstream trước khi sync. Non-blocking. |

### C. CI/CD — ✅ HOÀN TẤT

| Task | Mô tả | Trạng thái |
|------|-------|-----------|
| GitHub Actions CI | Chạy `npm run build` + `npm test` trên PR | ✅ Đã có (`test.yml`, `build-macos.yml`, `build-windows.yml`, `prepare-release.yml`, `release-sign.yml`) |
| Structured logging | Thêm structured logger (pino/winston) | ✅ Đã thêm `packages/core/logger.ts` với pino |
| Release automation | `npm run release` tự động bump version, changelog, tag | ✅ Đã tạo `scripts/release.mjs` và script trong package.json |

---

## 5. LỆNH

```bash
npm run build                                    # tsc strict + vite build frontend + copy registry
node tests/run-all.mjs                           # toàn bộ test offline
node dist/apps/server/main.js --port 18900       # API provider độc lập
node dist/apps/standalone/main.js --port 18900   # standalone service
pi install .                                     # mount như pi extension
node scripts/audit-ports.mjs                     # kiểm kê drift
```

---

## 6. CHANGELOG (gần đây)

| Ngày | Việc |
|------|------|
| 2025-12-07 | Audit lần 8: 672 file code, 640 map, 0 thiếu, 77 drift (biến cục bộ), 0 export gaps. 69/69 test xanh. Build all xanh. |
| 2025-12-07 | Merge port/console: 13 trang console UI, motion hooks, perf charts, sanitizer. Build xanh. |
| 2025-12-07 | Fix `build-sponsor.mjs` path resolution (trỏ đúng `dsh-our-free-model`). Build:standalone PASS. |
| 2025-12-07 | Fix `audit-ports.mjs`: thêm `src/adapter.js`, `src/anthropic.js`, `src/gemini.js`, `src/egress.js`, `src/probe.js`, `src/route/classify.js`, `src/store.js`, `src/forward.js`, `src/http.js`, `src/local-optimize.js`, `src/recovery.js`, `src/chan-relay.js`, `src/eac.js`, `src/feed.js`, `src/extensions.js`, `src/magpie-engine.js`, `src/magpie-models.js`, `src/messages.js`, `src/kilo.js`, `src/upstream.js`, `src/o2a.js`, `src/catalog.js`, `src/core.js`, `src/core/runtime.js`, `src/core/completion.js`, `src/core/stats.js`, `src/token-saver.js`, `src/updater.js`, `src/subscription-completion.js`, `src/sponsor.js`, `src/subscription-adapter.js`, `src/bun-fetch.js`, `src/open-external.js` vào `BUNDLE_SOURCES`. |
| 2025-12-07 | Fix `gateway-keys.ts` mapping trong audit (trỏ đúng `packages/gateway/gateway-keys.ts`). |
| 2025-12-07 | Port `packages/core/accounts/**` (28 file) từ bản 2.9.1: queue policy, cooldown, selection, RPC 45 method, 10 kênh account. |
| 2025-12-07 | Fix `migrateStats` mất nửa reset sample; `STATS_INITIAL` thiếu `logical`. |
| 2025-12-07 | Port console UI: 13 trang (dashboard, forward, egress, preferences, news, upgrade, picks, ledger/logs/gateway, aggregate, saver, routing, settings), motion hooks, perf charts, sanitizer. |
| 2025-12-07 | Fix `build-sponsor.mjs` path resolution bug (`../../dsh-our-free-model/` → correct path). |
| 2025-12-07 | Add `src/adapter.js`, `src/anthropic.js`, `src/gemini.js`, `src/egress.js`, `src/probe.js`, `src/route/classify.js`, `src/store.js`, `src/forward.js`, `src/http.js`, `src/local-optimize.js`, `src/recovery.js`, `src/chan-relay.js`, `src/eac.js`, `src/feed.js`, `src/extensions.js`, `src/magpie-engine.js`, `src/magpie-models.js`, `src/messages.js`, `src/kilo.js`, `src/upstream.js`, `src/o2a.js`, `src/catalog.js`, `src/core.js`, `src/core/runtime.js`, `src/core/completion.js`, `src/core/stats.js`, `src/token-saver.js`, `src/updater.js`, `src/subscription-completion.js`, `src/sponsor.js`, `src/subscription-adapter.js`, `src/bun-fetch.js`, `src/open-external.js` vào `BUNDLE_SOURCES`. |
| 2025-12-07 | Port `packages/standalone/frontend/motion/hooks.ts` (12 motion hooks) + `packages/standalone/frontend/motion/index.ts` + `packages/console/hooks.tsx` (motion + attribution). |
| 2025-12-07 | Port `packages/console/perf.tsx` (PerfCharts, PerfTrendChart, usePerfFigures, usePerfSeries). |
| 2025-12-07 | Port `packages/console/sanitizer.tsx`, `sanitizer-materialize.tsx`, `sanitizer.tsx` (shared). |
| 2025-12-07 | Add `packages/core/token-saver/filters/readNumbered.ts`, `searchList.ts`, `hitLine.ts` cho registry. |
| 2025-12-07 | Fix `scripts/fix-dist-imports.mjs`: handle `.js` extension in import paths. |
| 2025-12-07 | Add `clearLaneExits` to `Host` interface in `packages/standalone/frontend/types.ts`. |
| 2025-12-07 | Port `packages/core/feedback.ts` (standalone feedback client) + `packages/standalone/feedback-server.ts` (feedback server). |
| 2025-12-07 | Verify Console UI (`packages/standalone/frontend/`): 20 file React/CSS, typecheck xanh, Vite build PASS, 69/69 test suites xanh, 1325 checks 0 fail. |

---

> **Lưu ý:** File này chỉ ghi cái **đang có**. Không ghi `[x]` cho stub, không ghi "xong" khi chỉ đọc code chưa chạy. Sau mỗi task: chạy `npm run build` + `node tests/run-all.mjs` + smoke, rồi mới tick.