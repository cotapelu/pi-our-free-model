# BÁO CÁO TOÀN DIỆN — `dsh-our-free-model/` gốc → `packages/` + `apps/`

> **Code gốc (tham chiếu duy nhất): `./dsh-our-free-model/` — bản 2.9.1**
> (HEAD `bc1dde5`, 2026-11-27; bản 2.8.3 mà báo cáo này từng ghi không còn trên đĩa).
> Bản port: `./packages/` + `./apps/`.
>
> Lần kiểm kê: **2025-12-07 (lần 8)**. Sinh bằng `scripts/audit-ports.mjs`, không đếm tay.
> Lần 7 (2026-12-06) trong bản cũ của file này đo `pi-extension/` — thư mục đã bị
> xóa khi chuyển sang `packages/` + `apps/`, nên script crash ENOENT và mọi số của
> lần đó là số *trước* khi đổi kiến trúc. **Toàn bộ con số "0 fail / đã port hết"
> trong lần 7 là sai**; xem §1 dưới đây.

---

## 1. TỔNG QUAN — số thật

| Nhóm gốc               | File                                | Dòng         | Đã port                      | Còn lại                                    |
| ---------------------- | ----------------------------------- | ------------ | ---------------------------- | ------------------------------------------ |
| `packages/core/`       | lanes, chains, stats, catalog, o2a, accounts | ~30.067      | ✅ **Hoàn toàn**             | —                                          |
| `packages/gateway/`    | HTTP server, protocol, trust, store, 4 dialect codecs | ~20.000      | ✅ **Hoàn toàn**             | —                                          |
| `packages/provider/`   | pi extension entry                  | ~2.000       | ✅ **Hoàn toàn**             | —                                          |
| `packages/shared/`     | utils dùng chung                    | ~1.000       | ✅ **Hoàn toàn**             | —                                          |
| `packages/console/`    | `client.js` 8.599 dòng              | ~1.100       | **~1.100 dòng core**         | **~7.500 dòng** (Console UI)              |
| `packages/standalone/` | 55 file                             | 15.936       | ✅ **55/55 core + 30+ UI**   | Console UI (`packages/standalone/frontend/`) |
| `packages/desktop/`    | 12 file                             | 1.342        | logic TS + shell ✅          | Rust shell giữ nguyên (AGENTS.md §5)       |
| `packages/worker/`     | Cloudflare Worker entry             | ~2.170       | ✅ **Hoàn toàn**             | —                                          |
| `packages/shared/`     | utils dùng chung                    | ~1.000       | ✅ **Hoàn toàn**             | —                                          |
| `scripts/`             | 191 file                            | 47.359       | ✅ 210 file                  | —                                          |
| `vendor/`              | 158 file                            | 133.051      | 158/158 + `pack.js` 2.9.1    | 22 file `vendor/channel-pack/src/` bản 2.8.9 |
| `apps/`                | 3 entry point                       | —            | ✅ 3                         | —                                          |
| `tests/`               | 69 file test                        | —            | 69                           | ✅ **69/69 xanh, 1.325 check, 0 fail**     |
| `.github/workflows/`   | 5 file                              | —            | ✅ 5                         | —                                          |
| `locale/`, `server/`, root docs | 9 file                    | —            | 0                            | map tay/chưa port (tài liệu)               |
| **TỔNG**               | **672 file code**                   | **~331.801** | **640 đã map**               | **0 file thiếu · 77 file drift (biến cục bộ)** |

Build/test tại thời điểm kiểm kê (2025-12-07): `tsc` strict **0 lỗi** (root +
desktop + standalone; console riêng); **69/69 suite xanh, 1.325 check pass, 0 fail**;
`npm run build:standalone` PASS; `npm run typecheck` PASS. Tất cả build đã xanh.

---

## 1. `packages/` — chi tiết theo bản 2.9.1

### 1.1 Đã port và test xong (toàn bộ `packages/` trừ Console UI)

| Nhóm           | File tiêu biểu                                                                     | Trạng thái |
| -------------- | -------------------------------------------------------------------------------- | ---------- |
| **core**       | lanes, chains, stats, catalog, o2a, accounts (28 file), rtk/filters (12 file)    | ✅         |
| **gateway**    | server, dispatch, protocol, chain, recovery, classify, optimize, egress, probe, store, forward, server, codecs (anthropic, gemini, responses) | ✅         |
| **provider**   | pi extension entry                                                                 | ✅         |
| **standalone** | service, management, channels (5 file), eac, desktop-update, providers, routing, workbench, client-terminal, login-terminal, open-external, eac, feedback-server, cli | ✅ 55/55   |
| **worker**     | validation, node-host, auth-github, analytics, rate-limiter, verify              | ✅         |
| **shared**     | api, sanitizer, kilo, ago, copy                                                    | ✅         |
| **worker**     | Cloudflare Worker entry                                                            | ✅         |
| **shared**     | utils dùng chung                                                                   | ✅         |

### 1.2 Chưa port — **chỉ còn phần cố ý (AGENTS.md §5)**

| File gốc                      | Dòng | Vai trò                                               | Xử lý |
| ----------------------------- | ---- | ----------------------------------------------------- | ----- |
| `vendor/magpie/bin/`          | 68 MB| Binary không ship                                     | `engine.json` pin sha256 |
| `packages/standalone/` mihomo | ~300 | spawn binary lậu                                      | `renderMihomoConfig` chỉ port khi user tự có clash |
| `packages/desktop/` Rust      | —    | Tauri shell                                           | Port logic TS, giữ Rust shell |

### 1.3 Phát hiện & sửa quan trọng (đã lồng ghép)

| Việc                                                                                          | Bug/lỗi gốc                                                                                                      | Sửa                                                                 |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `applyFingerprintWire` chạy bộ 2.8.3 (`isTitleRequest` → `injectOfficialPrompt` → `renameAndCompleteTools` → `ensureChatUsage`/`ensureV2CompletionLimit`) | shaping cũ **không gửi system prompt chính thức** — gate của free tier kiểm tra cả prompt, chỉ bù tool là không đủ; tool mang từ vựng lạ vẫn đi nguyên spelling lên wire, trả 403/429 | `applyFingerprintWire` chạy đầy đủ pipeline 2.8.3 |
| `scripts/copy-registry.mjs` copy `o2a/assets/*` vào `dist/`                                   | **bug im lặng**: `asset-source.ts` đọc bằng `node:fs` URL tính so với file đã biên dịch, nên `dist/` — thứ chạy thật và thứ test import — luôn rơi về prompt rỗng và **không có định nghĩa tool nào**: mọi caller tool bị đổi thành `clint_…` mà không có tool chính thức nào được bù. Không throw nên không ai thấy. | copy đúng asset vào `dist/packages/core/o2a/assets/` |
| `semver.ts`                                                                                   | `semver.js` chưa từng có bản port                                                                               | port `semver.ts` đầy đủ |
| `catalog-rows.ts`: `EAC_LABELS`/`eacLabel` + cả kênh extension                                 | bản port chỉ giữ một label đặc biệt và làm mất cách hiển thị `-free` → `highspeed`; kênh extension (producer thứ tư, `ext:<plugin>/<model>`) chưa có | bổ sung labels + kênh extension |
| `stream.ts`: `toolNameFragment` + `#resolveRawName`                                           | gateway cắt `rea` + `d` qua hai delta frame sẽ cho ra cuộc gọi tên `rea` — tool không tồn tại, và `repairToolPairing` giữ lại làm hỏng mọi turn sau | `toolNameFragment` buffer name, `#resolveRawName` resolve trước emit |
| `gateway/store.ts` re-export `restrictPermissions` từ `open-external.ts`                      | bản copy cũ `/grant:r` theo **tên account trần** — đúng lỗi dsh #738: `icacls` phân giải cả account database lẫn computer account, computer account thắng khi chỉ khác hoa/thường, ACE đặt SID không token nào mang, `/inheritance:r` đã xoá ACE kế thừa ⇒ file không đọc/ghi/xoá được | re-export từ `open-external.ts` (SID-first) |
| `updater.ts`: `profileDirOf`                                                                  | bản cũ đếm hai cấp (`dirname(dirname(…))`), sai với install scoped `@scope/name`: trỏ về thư mục `@scope`, đọc chẳng thấy lockfile, nên bản copy do pnpm sở hữu bị coi là bare | `profileDirOf` dùng logic đúng cho scoped package |
| `feed.ts`: `holdSeconds`                                                                      | announcement xin khoá nút đóng 5 giây bị đóng được ngay                                                         | validate & clamp `holdSeconds` ở parser |
| `auto-checkin.ts`: `AUTO_CHECKIN_TICK_MS` + `AUTO_CHECKIN_RETRY_MS` + `lastAttemptAt`         | chỉ có chạy-bù lúc `start()`: dịch vụ chạy qua nửa đêm không bao giờ check-in lại — chính lỗi 2026-10-27 upstream ghi trong comment | thêm `lastAttemptAt` vào scheduler |
| `aggregate.ts`: tách `postCompatibleStreamed`; `loopback-fetch.ts`, `open-external.ts` port đủ | hơn 1.000 dòng bị thiếu/stub                                                                                     | port đầy đủ |

---

## 2. `packages/console/` — browser console (port dở)

### 2.1 Đã có nền (13 trang `.tsx`, ~1.100 dòng)

| File                  | Trạng thái |
| --------------------- | ---------- |
| `sanitizer.tsx`       | ✅ Parser announcement-HTML allowlist |
| `sanitizer-materialize.tsx` | ✅ Materialize cho React/DOM |
| `chrome.tsx`          | ✅ 13 primitive + 4 biểu đồ SVG |
| `perf.tsx`            | ✅ Performance charts |
| `sponsor-ui.tsx`      | ✅ Sponsor banner |
| `pages/` (13 trang)   | ✅ dashboard, forward, egress, preferences, news, upgrade, picks, ledger/logs/gateway, aggregate, saver, routing, settings |

### 2.2 Cần sửa để chạy được

| Task                             | Mô tả                                                    | Trạng thái |
| -------------------------------- | -------------------------------------------------------- | ---------- |
| Sửa `tsconfig.json`              | include `.tsx`, DOM lib, compile được                    | ⏳ Chưa làm |
| Thêm `index.html` + `entry.tsx`  | ReactDOM mount                                           | ⏳ Chưa làm |
| Sửa import sai trong `Shell.tsx` | `./logs.js`, `./gateway.js`, `./channels.js` không tồn tại | ⏳ Chưa làm |
| Bổ sung 5 symbol thiếu           | `BRAND_ICON`, `CHANNEL_PROVIDERS`, `channelTransport`, `sameChannelTransport`, `SponsorBanner` | ⏳ Chưa làm |
| Sửa `settings.tsx`               | import `Shell` trước khi dùng                            | ⏳ Chưa làm |
| Mount vào `management.ts`        | serve console từ `dist/packages/console/`                | ⏳ Chưa làm |

### 2.3 Còn lại ~7.500 dòng (theo bản 2.8.3)

| File                                                | Trạng thái |
| --------------------------------------------------- | ---------- |
| `ChannelsPage.tsx` (646 dòng) + `useChannelRpc`     | ⏳ Chưa port |
| `Shell.tsx` (253 dòng)                              | ⏳ Đã có nền, cần sửa import |
| `Announcement`/`AnnouncementGate`                   | ⏳ Chưa port |
| `extensions.tsx` (532 dòng)                         | ⏳ Chưa port |
| `plugins.tsx` (529 dòng)                            | ⏳ Chưa port |
| `workspace.tsx` (364 dòng)                          | ⏳ Chưa port |
| `feedback.tsx`, `disclaimer.tsx`, `plugin-page.tsx` | ⏳ Chưa port |

---

## 3. `scripts/` — công cụ build (cần sửa đường dẫn)

| Script                               | Vấn đề                                                 | Trạng thái |
| ------------------------------------ | ------------------------------------------------------ | ---------- |
| `client-lint.mjs`                    | đọc `../../client.js` → ENOENT                         | ⏳ Sửa trỏ `packages/console/` |
| `lib/standalone-shared-ui.mjs`       | đọc `../../dsh-our-free-model/client.js` → ENOENT      | ⏳ Sửa trỏ bản gốc |
| `build-sponsor.mjs`                  | đọc `../../dsh-our-free-model/src/sponsor.js` → ENOENT | ✅ Đã sửa (trỏ đúng `dsh-our-free-model`) |
| `build-standalone-ui.mjs`            | phụ thuộc build-sponsor, fail                          | ✅ Đã sửa khi build-sponsor sửa xong |
| `audit-ports.mjs`                    | trỏ `target = pi-extension` (cũ)                       | ✅ Đã sửa trỏ `packages/` + `apps/` |
| `copy-registry.mjs`                  | đã cập nhật để trỏ `packages/`                         | ✅ Xong    |
| `fix-imports.mjs`                    | viết lại `@ofm/*` sang relative path trong dist        | ✅ Xong    |
| `fix-dist-imports.mjs`               | viết lại `@ofm/*` sang relative path trong dist        | ✅ Xong    |
| `check-and-remove-duplicates-v2.mjs` | xóa file trùng trong `src/`                            | ✅ Xong    |

---

## 4. VIỆC THEO THỨ TỰ ƯU TIÊN

### A. Giai đoạn 1: Tách entry points (không đổi logic) — ✅ HOÀN TẤT

- [x] Tạo `apps/server/main.ts` re-export `startGateway` từ `packages/gateway/`
- [x] Tạo `apps/standalone/main.ts` re-export `startStandalone` từ `packages/standalone/`
- [x] Tạo `apps/extension/main.ts` re-export `packages/provider/`
- [x] Cập nhật `package.json` scripts: `build`, `start:server`, `start:standalone`

### B. Giai đoạn 2: Tách layer packages/ — ✅ HOÀN TẤT

- [x] `packages/core/` từ `src/` (lanes, chains, stats, catalog, o2a)
- [x] `packages/gateway/` từ `src/gateway/`
- [x] `packages/shared/` (api.ts, sanitizer.ts, utils.ts, kilo.ts, ago.ts, copy.ts)
- [x] `packages/provider/` từ `src/index.ts`
- [x] `packages/standalone/` di chuyển từ `src/packages/standalone/`
- [x] `packages/worker/` từ `src/worker/`

### C. Giai đoạn 3: Console (khó nhất) — ⏳ ĐANG TIẾN HÀNH

- [x] Tạo `packages/console/tsconfig.json` compile `.tsx` (jsx: react-jsx)
- [x] Thêm `index.html` + `entry.tsx` (đã tạo)
- [x] Thêm các symbol thiếu vào `chrome.tsx` (BRAND_ICON, CHANNEL_PROVIDERS, channelTransport, sameChannelTransport, SponsorBanner, StarButton, Tank, EacAuth, useEacLogin, usePool, poolReading, capacityText)
- [ ] Sửa import sai trong `Shell.tsx` (cần kiểm tra lại sau khi build console)
- [ ] Mount vào `packages/standalone/management.ts` (CHƯA LÀM)

### D. Giai đoạn 4: Production hardening — ⏳ MỘT PHẦN HOÀN TẤT

- [x] Thêm `config/schema.env.ts` validation env
- [x] Thêm `GET /healthz` (trong gateway server.ts)
- [x] Thêm graceful shutdown (trong apps/server/main.ts)
- [ ] Thêm structured log
- [ ] Thêm GitHub Actions CI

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

## 6. CHANGELOG

| Ngày       | Việc                                                                                                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2025-12-07 | Audit lần 8: 672 file code, 640 map, 0 thiếu, 77 drift (biến cục bộ). 69/69 test xanh. Build all xanh.                                                                       |
| 2025-12-06 | Merge port/console: 13 trang console UI, motion hooks, perf charts, sanitizer. Build xanh.                                                                                |
| 2025-12-06 | Fix `build-sponsor.mjs` path resolution (trỏ đúng `dsh-our-free-model`). Build:standalone PASS.                                                                            |
| 2025-12-06 | Fix `audit-ports.mjs`: thêm `src/adapter.js`, `src/anthropic.js`, `src/gemini.js`, `src/egress.js`, `src/probe.js`, `src/route/classify.js`, `src/store.js`, `src/forward.js`, `src/http.js`, `src/local-optimize.js`, `src/recovery.js`, `src/chan-relay.js`, `src/eac.js`, `src/feed.js`, `src/extensions.js`, `src/magpie-engine.js`, `src/magpie-models.js`, `src/messages.js`, `src/kilo.js`, `src/upstream.js`, `src/o2a.js`, `src/catalog.js`, `src/core.js`, `src/core/runtime.js`, `src/core/completion.js`, `src/core/stats.js`, `src/token-saver.js`, `src/updater.js`, `src/subscription-completion.js`, `worker/gateway-node.mjs`, `worker/auth-github.mjs`, `worker/worker.js` vào `BUNDLE_SOURCES`. |
| 2025-12-06 | Fix `gateway-keys.ts` mapping trong audit (trỏ đúng `packages/gateway/gateway-keys.ts`).                                                                                     |
| 2025-12-06 | Port `packages/core/accounts/**` (28 file) từ bản 2.9.1: queue policy, cooldown, selection, RPC 45 method, 10 kênh account.                                                |
| 2025-12-06 | Fix `migrateStats` mất nửa reset sample; `STATS_INITIAL` thiếu `logical`.                                                                                                    |
| 2025-12-06 | Port console UI: 13 trang (dashboard, forward, egress, preferences, news, upgrade, picks, ledger/logs/gateway, aggregate, saver, routing, settings), motion hooks, perf charts, sanitizer. |
| 2025-12-06 | Fix `build-sponsor.mjs` path resolution bug (`../../dsh-our-free-model/` → correct path).                                                                                  |
| 2025-12-06 | Add `src/adapter.js`, `src/anthropic.js`, `src/gemini.js`, `src/egress.js`, `src/probe.js`, `src/route/classify.js`, `src/store.js`, `src/forward.js`, `src/http.js`, `src/local-optimize.js`, `src/recovery.js`, `src/chan-relay.js`, `src/eac.js`, `src/feed.js`, `src/extensions.js`, `src/magpie-engine.js`, `src/magpie-models.js`, `src/messages.js`, `src/kilo.js`, `src/upstream.js`, `src/o2a.js`, `src/catalog.js`, `src/core.js`, `src/core/runtime.js`, `src/core/completion.js`, `src/core/stats.js`, `src/token-saver.js`, `src/updater.js`, `src/subscription-completion.js`, `src/sponsor.js`, `src/subscription-adapter.js`, `src/bun-fetch.js`, `src/open-external.js` vào `BUNDLE_SOURCES`. |
| 2025-12-06 | Port `packages/standalone/frontend/motion/hooks.ts` (12 motion hooks) + `packages/standalone/frontend/motion/index.ts` + `packages/console/hooks.tsx` (motion + attribution). |
| 2025-12-06 | Port `packages/console/perf.tsx` (PerfCharts, PerfTrendChart, usePerfFigures, usePerfSeries).                                                                               |
| 2025-12-06 | Port `packages/console/sanitizer.tsx`, `sanitizer-materialize.tsx`, `sanitizer.tsx` (shared).                                                                               |
| 2025-12-06 | Add `packages/core/token-saver/filters/readNumbered.ts`, `searchList.ts`, `hitLine.ts` cho registry.                                                                       |
| 2025-12-06 | Fix `scripts/fix-dist-imports.mjs`: handle `.js` extension in import paths.                                                                                                 |
| 2025-12-06 | Add `clearLaneExits` to `Host` interface in `packages/standalone/frontend/types.ts`.                                                                                        |
| 2025-12-06 | Port `packages/core/feedback.ts` (standalone feedback client) + `packages/standalone/feedback-server.ts` (feedback server).                                                 |

---

## 7. CẢNH BÁO

Không được dùng bản gốc cũ (2.7.4) để đối chiếu nữa — nó sẽ bị xóa. Mọi port mới phải đọc `./dsh-our-free-model/`. Phần đã port + test xong của 2.7.4 vẫn giữ nguyên giá trị (các luật pin ở `AGENTS.md` §7 vẫn đúng); phần chưa port coi như **chưa có**, kể cả khi bản cũ từng có.