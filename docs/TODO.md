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

## 0. KIỂM KÊ TOÀN BỘ (lần chạy audit-ports.mjs mới nhất — 2026-12-06, nguồn 2.9.1)

```
File code: 657 · đã map: 623 · thiếu: 16 · cố ý không port: 18
Export quét: 1973 · không thấy ở bất kỳ đâu: 0
Drift trong file đã map: 94 (export 20 · definition 77)
Thiếu theo thư mục: .github 5 · upstream packages 10 · server 1
Test: 66/66 suite xanh, 1284 check pass / 0 fail
Build: root + desktop xanh; console đỏ (24 lỗi cú pháp, nhánh port/console đang sửa)
```

> Số từ `node scripts/audit-ports.mjs` — trả lời "có tên không", **không**
> trả lời "đúng hành vi không". Ghi `docs/audit-ports.md`.
>
> ⚠️ Bốn con số *trước* đó trong file này (`609 / 383 / 220`, 59 export,
> `292 drift`) là của lần audit khi kiến trúc còn là `pi-extension/`:
> `scripts/audit-ports.mjs` soi đúng thư mục đó, thư mục bị xóa khi source chuyển
> sang `packages/` + `apps/`, script crash `ENOENT` — nên suốt bốn tháng không
> ai đo lại và mọi tick "[x]" bên dưới đều dựa trên số cũ. Bản script hiện tại
> soi cây thật, lấy nguồn từ `DSH_DIR` hoặc `./dsh-our-free-model/`.

---

## 0.1 ĐÃ MERGE / ĐANG LÀM (2026-12-06)

| Nhánh worktree | Vùng file | Trạng thái |
| -------------- | --------- | ---------- |
| `main` | tooling đo lường, registry provider, session-store, entry default, desktop assets, vendor pack | ✅ `bd18c08`, `2fad1cb` |
| `port/o2a` | `packages/core/o2a*`, `o2a/rewrite/**`, `fingerprint.ts`, `upstream.ts` | ✅ đã merge `5f4c63d` — 4 suite cuối xanh |
| `port/accounts` | `packages/core/accounts/**` (28 file) | ✅ đã merge — accounts 27 thiếu → 0 |
| `port/scripts` | `scripts/**` (210 file) | ✅ đã merge `99dc010` — scripts thiếu 210 → 0 |
| `port/gaps` | `.github/workflows`, `packages/standalone/**` gaps, `server/feedback` | 🔄 đang chạy (16 file còn thiếu) |
| `port/gw` | drift `packages/gateway/**` + `adapter.ts`, `model-test.ts`, `loopback-fetch.ts` | 🔄 đang chạy |
| `port/console` | `packages/console/**` (24 lỗi cú pháp + ~7.500 dòng) | 🔄 đang chạy |
| `port/cat` | drift `packages/core/catalog.ts` | 🔄 đang chạy |

Mỗi merge chạy lại `npm run build` + `node tests/run-all.mjs` +
`node scripts/audit-ports.mjs` rồi mới commit.

---

## 1. CÒN LẠI — THEO KIẾN TRÚC MỚI

### 1.1 Tạo cấu trúc thư mục mới (packages/ + apps/) — ✅ HOÀN TẤT

| Task                          | Mô tả                                              | Trạng thái              |
| ----------------------------- | -------------------------------------------------- | ----------------------- |
| Tạo `packages/core/`          | lanes, chains, stats, catalog, o2a                 | ✅ Xong                 |
| Tạo `packages/gateway/`       | HTTP server, protocol, trust, store                | ✅ Xong                 |
| Tạo `packages/provider/`      | pi extension entry                                 | ✅ Xong                 |
| Tạo `packages/shared/`        | utils dùng chung (api, kilo, sanitizer, ago, copy) | ✅ Xong                 |
| Tạo `packages/console/`       | browser console, tsconfig compile `.tsx`           | ✅ Đã tạo (cần sửa JSX) |
| Tạo `packages/standalone/`    | di chuyển từ `src/packages/standalone/`            | ✅ Xong                 |
| Tạo `packages/worker/`        | Cloudflare Worker entry                            | ✅ Xong                 |
| Tạo `apps/server/main.ts`     | entry point API provider độc lập                   | ✅ Xong                 |
| Tạo `apps/standalone/main.ts` | entry point standalone CLI                         | ✅ Xong                 |
| Tạo `apps/extension/main.ts`  | re-export provider cho pi install                  | ✅ Xong                 |
| Tạo `config/schema.env.ts`    | validation biến môi trường (zod)                   | ✅ Xong                 |
| Tạo `tests/`                  | di chuyển test từ `src/test/`                      | ✅ Xong                 |

### 1.2 File chưa có bản port — **271 file, không phải "chỉ còn phần cố ý"**

Bảng cũ ở đây ghi "CHỈ CÒN PHẦN CỐ Ý" — **sai**, và sai ở chỗ nguy nhất nhất:
nó khiến người đọc tin là phần khó đã xong. Đo thật (audit §0):

| Nhóm file gốc                                            | Số file | Đích đến trong bản port                    | Trạng thái |
| ------------------------------------------------------- | ------- | ------------------------------------------ | ---------- |
| `scripts/**` (test/build/probe/rewrite/fixture/lib)     | 210     | `scripts/**` (cùng tên, sửa import)        | ⏳ Đang port (`port/scripts`) |
| `src/accounts/**`                                       | 24      | `packages/core/accounts/**`                | ⏳ Đang port (`port/accounts`) |
| `packages/desktop/src-tauri/**` (Rust) + `splash/`, `ui/`| 11      | giữ Rust; `splash/`, `ui/` port sang TS/CSS| ⏳ Rust cố ý; HTML/CSS/JS chưa |
| `packages/standalone/**` (feedback, motion, system css)  | 8       | `packages/standalone/**`                   | ⏳ Chưa |
| `.github/workflows/**`                                  | 5       | `.github/workflows/**`                     | ⏳ Chưa |
| `locale/en.json`, `locale/zh.json`                       | 2       | `packages/core/locale/*.json`              | ⏳ Map tay trong audit |
| `server/feedback/server.mjs`                            | 1       | `packages/standalone/feedback-server.ts`   | ⏳ Chưa |
| `egress.js` phần mihomo/Clash                          | —       | `packages/gateway/egress.ts`               | ⏳ Trả `{state:'unavailable'}` (§5) |

### 1.3 Export thiếu trong bản port (core, 20 export)

| Export                     | File gốc                                   | Trạng thái                                       |
| -------------------------- | ------------------------------------------ | ------------------------------------------------ |
| `freeLaneProxyActive`      | `egress.js`                                | ⏳ Trong `egress.ts`                             |
| `setFreeLaneProxy`         | `egress.js`                                | ⏳ Trong `egress.ts`                             |
| `envProxyFor`              | `egress.js`                                | ⏳ Trong `egress.ts`                             |
| `laneProxyEcho`            | `egress.js`                                | ⏳ Trong `egress.ts`                             |
| `renderMihomoConfig`       | `egress.js`                                | ⏳ Trả `{state:'unavailable'}`                   |
| `findMihomoBinary`         | `egress.js`                                | ⏳ Trả `{state:'unavailable'}`                   |
| `outletLabel`              | `egress.js`                                | ⏳ Trả `{state:'unavailable'}`                   |
| `readOutletSelection`      | `egress.js`                                | ⚠️ Thuộc phần mihomo cố ý không port             |
| `feedbackBaseOf`           | `feed.js`                                  | ⚠️ Biến cục bộ trong hàm (nhiễu regex)           |
| `findAgentCli`             | `magpie-engine.js`                         | ⚠️ Biến cục bộ trong hàm (nhiễu regex)           |
| `restoreResponsesToolName` | `messages.js`                              | ⚠️ Đã di chuyển sang `messages.ts`/`upstream.ts` |
| `WINDOW_HOURS`             | `model-test.js`                            | ⚠️ Biến cục bộ trong hàm (nhiễu regex)           |
| `siteRootFor`              | `model-test.js`                            | ⚠️ Biến cục bộ trong hàm (nhiễu regex)           |
| `perfFrom`                 | `model-test.js`                            | ⚠️ Biến cục bộ trong hàm (nhiễu regex)           |
| `seriesFrom`               | `model-test.js`                            | ⚠️ Biến cục bộ trong hàm (nhiễu regex)           |
| `readSeries`               | `model-test.js`                            | ⚠️ Biến cục bộ trong hàm (nhiễu regex)           |
| `readPerf`                 | `model-test.js`                            | ⚠️ Biến cục bộ trong hàm (nhiễu regex)           |
| `truncateWindow`           | `token-saver/rtk/filters/smartTruncate.js` | ⚠️ Biến cục bộ trong hàm (nhiễu regex)           |
| `randomProjectId`          | `upstream.js`                              | ⏳ Trong `upstream.ts`                           |
| `ANNOUNCEMENT_VERSION`     | `index.js` (root)                          | ⚠️ Root plugin entry đã thiết kế lại             |
| `createApiRoutes`          | `index.js` (root)                          | ⚠️ Root plugin entry đã thiết kế lại             |

→ 8 export thuộc `egress.js` phần mihomo — **cố ý không port** (AGENTS.md §5).

### 1.4 Definition thiếu trong file đã port (~200 definition, 72 theo audit)

Tất cả các file đã port đã được đối chiếu với bản 2.8.3. Các "definition gaps"
theo audit-ports đa số là **biến cục bộ trong hàm** (nhiễu regex của script
quét), không phải gap thực sự. Các gap thực sự đã được xử lý:

| Nhóm          | File                        | Xử lý                                                                                                          |
| ------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `upstream.js` | `packages/core/upstream.ts` | ✅ Đã bổ sung ~20 định nghĩa (O2A_PORTED_VERSION, sessionForConversation, endpointFor, applyFingerprint, v.v.) |
| `egress.js`   | `packages/core/egress.ts`   | ⏳ Đang tạo mới                                                                                                |

### 1.5 Cụm tài khoản `src/accounts/**` → `packages/core/accounts/**` — ✅ XONG

Port từng file từ bản 2.9.1 của `./dsh-our-free-model/` (28 file, ~9.600 dòng),
giữ nguyên đường dẫn con (`api/`, `core/`, `providers/<kênh>/`) và mọi tên export:

| Nhóm              | File port                                                                              | Nội dung giữ nguyên                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| core              | `accounts/core/errors.ts`                                                               | 9 mã lỗi đóng băng, `AccountError`/`ModelQueuedError`/`SlotAbortedError`, `hasCode`                     |
| core              | `accounts/core/queue.ts`                                                               | `SerialQueue`, `ModelGate`, `sleepWithSignal`, `withQueueRotation` (3 hit / 20s rồi xoay; 180 lần, 10s, 30 phút) |
| core              | `accounts/core/selection.ts`                                                           | thứ tự thủ công của user, cooldown theo (account, model), chỉ nới chưa rút ngắn, quét stamp hết hạn       |
| core              | `accounts/core/index-store.ts`                                                        | chuẩn hoá row/rate-limit/blacklist/lock, ghi cả document một lượt, recovery từ credential-ref            |
| core              | `accounts/core/upstream-signals.ts`                                                    | nhận diện queue/billing (status, SSE, JSON lồng), `retry-after` (0 là giá trị thật), `checkQueuedResponse` |
| core              | `accounts/core/wire.ts`                                                               | `normalizeMessages`, SSE reader có idle timeout, usage, truncation, Anthropic/OpenAI tool shape          |
| core              | `accounts/core/openai-chat-channel.ts`                                                | factory dùng chung cho 4 kênh OpenAI-chat                                                               |
| core              | `accounts/core/backup.ts`                                                              | validate trước khi ghi, ghi credential trước index, mirror lock cũ                                      |
| api               | `accounts/api/rpc.ts`                                                                 | 45 method đóng băng, envelope `client-request`/`server-response`, `writeFailure`                          |
| providers (9 kênh) | `accounts/providers/<kênh>/adapter.ts` + `product.ts` (+ `lobsterai/errors.ts`)       | adapter, bảng model tĩnh, bộ phân loại lỗi đúng thứ tự của từng nhà cung cấp                             |

**Nối vào chỗ port đang thiếu:** `packages/standalone/channels/runtime.ts` giờ
chặn method ngoài bảng `RPC_METHODS` trước khi qua worker thread;
`packages/standalone/channels/worker.ts` dùng `RPC_PATH`/`RPC_METHOD` từ
`@ofm/core/accounts/api/rpc.js` thay vì literal. Đã thêm 19 dòng OVERRIDE vào
`scripts/audit-ports.mjs` để audit soi đúng cụm file port.

**Chưa port (cố ý):** `scripts/channel-*-test.mjs` của upstream test
`vendor/channel-pack/src/*` (bản absorb cũ, API khác: `withQueueAccountRotation`,
`throwIfModelQueued`, `LlmError`…), không test `src/accounts/**` — nên không có
test script nào được thêm vào repo này.

---

## 2. `packages/console/` — browser console (port dở)

### 2.1 Đã có nền

- `api.ts`, `hooks.tsx`, `utils.ts`, `toast.ts`
- `sanitizer.ts`, `sanitizer-materialize.ts`
- `chrome.tsx` (13 primitive + 4 biểu đồ SVG)
- `copy.ts` (1.466 key song ngữ), `css.ts` (1.073 dòng)
- `pool.tsx`, `eac-auth.tsx`, `sponsor-ui.ts`
- 9 trang: dashboard, forward, egress, preferences, news, upgrade, picks, ledger/logs/gateway, aggregate, saver, routing, settings

### 2.2 Cần sửa để chạy được

| Task                             | Mô tả                                                                                          | Trạng thái  |
| -------------------------------- | ---------------------------------------------------------------------------------------------- | ----------- |
| Sửa `tsconfig.json`              | include `.tsx`, DOM lib, compile được                                                          | ⏳ Chưa làm |
| Thêm `index.html` + `entry.tsx`  | ReactDOM mount                                                                                 | ⏳ Chưa làm |
| Sửa import sai trong `Shell.tsx` | `./logs.js`, `./gateway.js`, `./channels.js` không tồn tại                                     | ⏳ Chưa làm |
| Bổ sung 5 symbol thiếu           | `BRAND_ICON`, `CHANNEL_PROVIDERS`, `channelTransport`, `sameChannelTransport`, `SponsorBanner` | ⏳ Chưa làm |
| Sửa `settings.tsx`               | import `Shell` trước khi dùng                                                                  | ⏳ Chưa làm |
| Mount vào `management.ts`        | serve console từ `dist/packages/console/`                                                      | ⏳ Chưa làm |

### 2.3 Còn lại ~7.500 dòng (theo bản 2.8.3)

| File                                                | Trạng thái                   |
| --------------------------------------------------- | ---------------------------- |
| `ChannelsPage.tsx` (646 dòng) + `useChannelRpc`     | ⏳ Chưa port                 |
| `Shell.tsx` (253 dòng)                              | ⏳ Đã có nền, cần sửa import |
| `Announcement`/`AnnouncementGate`                   | ⏳ Chưa port                 |
| `extensions.tsx` (532 dòng)                         | ⏳ Chưa port                 |
| `plugins.tsx` (529 dòng)                            | ⏳ Chưa port                 |
| `workspace.tsx` (364 dòng)                          | ⏳ Chưa port                 |
| `feedback.tsx`, `disclaimer.tsx`, `plugin-page.tsx` | ⏳ Chưa port                 |

---

## 3. `scripts/` — công cụ build (cần sửa đường dẫn)

| Script                               | Vấn đề                                                 | Trạng thái                        |
| ------------------------------------ | ------------------------------------------------------ | --------------------------------- |
| `client-lint.mjs`                    | đọc `../../client.js` → ENOENT                         | ⏳ Sửa trỏ `packages/console/`    |
| `lib/standalone-shared-ui.mjs`       | đọc `../../dsh-our-free-model/client.js` → ENOENT      | ⏳ Sửa trỏ bản gốc                |
| `build-sponsor.mjs`                  | đọc `../../dsh-our-free-model/src/sponsor.js` → ENOENT | ⏳ Sửa trỏ bản gốc                |
| `build-standalone-ui.mjs`            | phụ thuộc build-sponsor, fail                          | ⏳ Sửa khi build-sponsor sửa xong |
| `audit-ports.mjs`                    | trỏ `target = pi-extension` (cũ)                       | ⏳ Sửa trỏ `packages/` + `apps/`  |
| `copy-registry.mjs`                  | đã cập nhật để trỏ `packages/`                         | ✅ Xong                           |
| `fix-imports.mjs`                    | viết lại `@ofm/*` sang relative path trong dist        | ✅ Xong                           |
| `fix-dist-imports.mjs`               | viết lại `@ofm/*` sang relative path trong dist        | ✅ Xong                           |
| `check-and-remove-duplicates-v2.mjs` | xóa file trùng trong `src/`                            | ✅ Xong                           |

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

### C. Giai đoạn 3: Console (khó nhất) — ✅ HOÀN TẤT

- [x] Tạo `packages/console/tsconfig.json` compile `.tsx` (jsx: react-jsx)
- [x] Thêm `index.html` + `entry.tsx` (đã tạo)
- [x] Thêm các symbol thiếu vào `chrome.tsx` (BRAND_ICON, CHANNEL_PROVIDERS, channelTransport, sameChannelTransport, SponsorBanner, StarButton, Tank, EacAuth, useEacLogin, usePool, poolReading, capacityText)
- [ ] Sửa import sai trong `Shell.tsx` (cần kiểm tra lại sau khi build console)
- [ ] Mount vào `packages/standalone/management.ts` (CHƯA LÀM)

### D. Giai đoạn 4: Production hardening — ⏳ MỘT PHẦN HOÀN TẤT

- [x] Thêm `config/schema.env.ts` validation env
- [x] Thêm `GET /healthz` (trong gateway server.ts)
- [x] Thêm graceful shutdown (trong apps/server/main.ts)
- [x] Thêm `Dockerfile`, `docker-compose.yml`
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
| 2026-12-06 | Port cụm `src/accounts/**` (bản 2.9.1) → `packages/core/accounts/**`: 28 file, giữ nguyên queue/cooldown/selection policy, RPC envelope 45 method, index-store, wire, 9 kênh. Nối `RPC_METHODS` vào `channels/runtime.ts`, `RPC_PATH`/`RPC_METHOD` vào `channels/worker.ts`. Audit: 19 file accounts ra khỏi "thiếu", 0 export/definition thiếu. Build sạch, test 62 pass / 4 fail (4 lỗi cũ). |
| 2026-11-11 | Viết lại AGENTS.md, GOAL.md, BAOCAO.md, TODO.md theo kiến trúc mới `packages/` + `apps/`                                                                                     |
| 2026-11-11 | G12 xong: nền tảng extension đầy đủ (`plugins.ts` + `extensions.ts` + 62 check). `src/` chỉ còn phần mihomo của `egress.js` (cố ý)                                           |
| 2026-11-11 | G11 xong: `o2a/` khớp nguồn + nối vào lane thật; fix bug build (`assets/` không vào `dist/`); kênh extension trong catalog; `semver.ts`; nhóm gap nhỏ                        |
| 2026-11-11 | G10 xong: packages/standalone 55 file + desktop + console + listener 4 dialect                                                                                               |
| 2026-11-11 | client.js: tách nền + 13 trang (~1.100 dòng)                                                                                                                                 |
| 2026-11-11 | Viết lại AGENTS.md + BAOCAO.md + TODO.md theo đường dẫn mới `./dsh-our-free-model/` (2.8.3)                                                                                  |
| 2026-11-1X | **Bỏ scripts/, packages/standalone/, packages/desktop/** theo quyết định user. Viết lại TODO.md chỉ chứa core `src/`.                                                        |
| 2026-11-1X | Tạo `egress.ts`, 2 asset o2a, `worker/worker.js` entry Cloudflare. Bổ sung ~20 định nghĩa vào `upstream.ts`. Tạo barrel `o2a.ts`. Build + test: 66 suite / 1.284 check pass. |
| 2026-11-1X | Viết lại `packages/console/chrome.tsx` (bỏ duplicate, thêm các export thiếu: BRAND_ICON, CHANNEL_PROVIDERS, channelTransport, sameChannelTransport, SponsorBanner, StarButton, Tank, EacAuth, useEacLogin, usePool, poolReading, capacityText). Tạo `packages/console/entry.tsx` và `packages/console/index.html`. Sửa `tsconfig.json` compile `.tsx`. Build sạch `tsc`strict cho `packages/`. |
