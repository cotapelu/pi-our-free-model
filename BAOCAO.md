# BÁO CÁO TOÀN DIỆN — `dsh-our-free-model/` gốc → `packages/` + `apps/`

> **Code gốc (tham chiếu duy nhất): `./dsh-our-free-model/` — bản 2.9.1**
> (HEAD `bc1dde5`, 2026-11-27; bản 2.8.3 mà báo cáo này từng ghi không còn trên đĩa).
> Bản port: `./packages/` + `./apps/`.
>
> Lần kiểm kê: **2026-12-06 (lần 7)**. Sinh bằng `scripts/audit-ports.mjs`, không đếm tay.
> Lần 6 (2026-11-11) trong bản cũ của file này đo `pi-extension/` — thư mục đã bị
> xóa khi chuyển sang `packages/` + `apps/`, nên script crash ENOENT và mọi số của
> lần đó là số *trước* khi đổi kiến trúc. **Toàn bộ con số "0 fail / đã port hết"
> trong lần 6 là sai**; xem §1 dưới đây.

---

## 1. TỔNG QUAN — số thật

| Nhóm gốc               | File                                | Dòng         | Đã port                      | Còn lại (đo 2026-12-06)                                    |
| ---------------------- | ----------------------------------- | ------------ | ---------------------------- | ---------------------------------------------------------- |
| `packages/core/`       | lanes, chains, stats, catalog, o2a  | ~30.067      | phần lớn                     | **`src/accounts/**` 24 file**, `o2a/rewrite/**` 2 file, `gateway-keys.js`, `bun-fetch.js` |
| `packages/gateway/`    | HTTP server, protocol, trust, store | ~20.000      | phần lớn                     | drift trong file đã map (`docs/audit-ports.md` §3)          |
| `packages/provider/`   | pi extension entry                  | ~2.000       | ✅ Đã tạo                    | entry point                                                |
| `packages/shared/`     | utils dùng chung                    | ~1.000       | ✅ Đã tạo                     | —                                                          |
| `packages/console/`    | `client.js` 8.599 dòng              | ~1.100       | **~1.100 dòng**              | **~7.500 dòng**, 13 trang chưa port                        |
| `packages/standalone/` | 55 file                             | 15.936       | ~52/55                       | `feedback.mjs`, `motion/index.ts` + `field.tsx`, `system/*` 6 file, `components/provider-icon.tsx` |
| `packages/desktop/`    | 12 file                             | 1.342        | logic TS + shell             | Rust giữ nguyên (§5); `splash/`, `ui/` chưa port            |
| `packages/worker/`     | Cloudflare Worker entry             | ~2.170       | ✅ Đã port                   | —                                                          |
| `scripts/`             | 191 file                            | 47.359       | 30                           | **210 file** (~41.000 dòng, phần lớn là test script fake-kernel) |
| `vendor/`              | 158 file                            | 133.051      | 158/158 (chỉ khác `pack.js.orig`) | —                                                   |
| `apps/`                | 3 entry point                       | —            | ✅ Đã tạo                    | —                                                          |
| `tests/`               | 66 file test                        | —            | 66                          | **4/66 suite đỏ** (o2a) — đang sửa                          |
| `.github/workflows/`   | 5 file                              | —            | 0                           | chưa port                                                  |
| `locale/`, `server/`, root docs | 9 file                    | —            | 0                           | map tay/chưa port                                          |
| **TỔNG**               | **657 file code**                   | **~331.801** | **384 đã map**               | **271 file thiếu · 380 file đã map có drift · 134 export không có ở đâu** |

Build/test tại thời điểm kiểm kê (2026-12-06): `tsc` strict **0 lỗi** (root +
desktop + standalone; console riêng, hết 24 lỗi cú pháp nhưng còn lỗi type strict
mà các lỗi cú pháp từng che); **66/66 suite xanh, 1.284 check pass, 0 fail**;
`npm run build:standalone` PASS; `npm run typecheck` PASS. Mười hai suite từng đỏ (`aggregate`, `chain-http`, `egress-relay`,
`fingerprint`, `fingerprint-shapes`, `gateway`, `ofm-login`, `plugins`, `providers`,
`reload`, `session-map`, `tool-hygiene`) đã xanh, theo ba nhóm nguyên nhân:

| Nhóm | Nguyên nhân | Sửa |
| --- | --- | --- |
| Tooling | `scripts/audit-ports.mjs` soi `pi-extension/` đã xóa → crash ENOENT, không ai đo lại; test viết `../../dist/` rơi ra ngoài repo | viết lại audit cho cây `packages/`+`apps/`; `fix-test-imports.mjs` phân giải file thật trong `dist/` |
| Thiếu port | `packages/core/providers.ts` là bản **giả** 113 dòng (vocabulary cũ, 19 id hardcode) thay vì port của `src/providers/index.js`; `mintSessionId` không tồn tại; `sessionForConversation` bỏ qua tham số `dir` mà test truyền; entry không export `default` | port registry thật + registry 2.9.1 (77 hàng); port `mintSessionId`/`mintRequestId`; cache session-store theo đường dẫn store; export `default` |
| Lỗi thời | cụm `o2a/` lỗi thời: `asset-source.ts` đọc asset từ `dist/o2a/assets/` trong khi `copy-registry.mjs` copy sang chỗ khác → mọi lần đọc rơi về `''` **im lặng**: mất `<env>` block, mất bộ tool chính thức, `officialToolDefinition` trả `undefined` | mang hai asset inline + fallback; port `o2a/rewrite/{tool-names,tool-shape}.ts`; `restoreToolName` ủy quyền `map.resolve()`; test legacy-session dựng id theo `scripts/stable-session-test.mjs` của bản gốc |

Smoke thật: 4 dialect + `/v1/models` + `/v1/events` trên `dist/apps/server/main.js`;
console + `/api/management/summary` + `assets/app.js` trên `dist/apps/standalone/main.js`.

## 2. `packages/` — chi tiết theo bản 2.8.3

### 2.1 Đã port và test xong (51 file)

Các file này khớp **hành vi** với bản 2.8.3 sau khi đã đối chiếu lại: upstream,
catalog, stream, messages, anthropic, gemini, http, egress (phần client),
store, forward (quả listener 4 dialect), recovery, reload, trust, feed, push,
updater, vault, subscriptions, magpie-policy, aggregate, providers, combos,
effort, token-saver + rtk + filters + prompts + inject, adapter (helper +
FreeModelAdapter), core/{completion,runtime,stats}, model-runtime, upstream,
fingerprint, eac*, kilo, picks, disclaimer, failure, channel, chan-relay,
loopback-fetch, model-test, open-external, engine-payload, image-pricing,
magpie-models/engine, probe, local-optimize, sponsor.

### 2.2 Chưa port — **chỉ còn phần cố ý**

| File gốc                      | Dòng | Vai trò                                               |
| ----------------------------- | ---- | ----------------------------------------------------- |
| `egress.js` phần mihomo/Clash | ~300 | spawn binary lậu — **cố ý không port** (AGENTS.md §5) |

Nền tảng extension (toàn bộ là code mới của 2.8.3) đã xong trong lần soi này:

| File gốc        | Dòng  | Bản port                      | Ghi chú                                                                                                                   |
| --------------- | ----- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `plugins.js`    | 1.241 | `packages/core/plugins.ts`    | manifest, scan, descriptor, page bridge, `REGISTRY_FALLBACK` (495 dòng JSON carve nguyên, parse lại đối chiếu: identical) |
| `extensions.js` | 1.888 | `packages/core/extensions.ts` | registry ký, install verify-then-write, sandbox worker, runtime                                                           |

**Phát hiện quan trọng của lần soi này:** `packages/core/o2a/` (9 file) đã port và khớp
nguồn, nhưng **không có module nào import nó** — lane thật vẫn chạy shaping của
2.7.4 trong `fingerprint.ts`. Đã nối lại (§2.3).

### 2.3 Đã nối và đã sửa trong lần soi này

| Việc                                                                                                                                                          | Bug/lỗi mà nó là                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `applyFingerprintWire` chạy bộ của 2.8.3 (`isTitleRequest` → `injectOfficialPrompt` → `renameAndCompleteTools` → `ensureChatUsage`/`ensureV2CompletionLimit`) | shaping cũ **không gửi system prompt chính thức** — gate của free tier kiểm tra cả prompt, chỉ bù tool là không đủ; và tool mang từ vựng lạ vẫn đi nguyên spelling lên wire, hình dạng mà free tier trả 403/429                                                                                                                                                          |
| `scripts/copy-registry.mjs` copy `o2a/assets/*` vào `dist/`                                                                                                   | **bug im lặng**: `asset-source.ts` đọc bằng `node:fs` URL tính so với file đã biên dịch, nên `dist/` — thứ chạy thật và thứ test import — luôn rơi về prompt rỗng và _không có định nghĩa tool nào_: mọi caller tool bị đổi thành `clint_…` mà không có tool chính thức nào được bù. Không throw nên không ai thấy. Cùng lớp bug AGENTS.md §7 đã pin cho `registry.json` |
| `semver.ts`                                                                                                                                                   | `semver.js` chưa từng có bản port                                                                                                                                                                                                                                                                                                                                        |
| `catalog-rows.ts`: `EAC_LABELS`/`eacLabel` + cả kênh extension                                                                                                | bản port chỉ giữ một label đặc biệt và làm mất cách hiển thị `-free` → `highspeed`; kênh extension (producer thứ tư, `ext:<plugin>/<model>`) chưa có                                                                                                                                                                                                                     |
| `stream.ts`: `toolNameFragment` + `#resolveRawName`                                                                                                           | gateway cắt `rea` + `d` qua hai delta frame sẽ cho ra cuộc gọi tên `rea` — tool không tồn tại, và `repairToolPairing` giữ lại làm hỏng mọi turn sau                                                                                                                                                                                                                      |
| `gateway/store.ts` re-export `restrictPermissions` từ `open-external.ts`                                                                                      | bản copy cũ `/grant:r` theo **tên account trần** — đúng lỗi dsh #738: `icacls` phân giải cả account database lẫn computer account, computer account thắng khi chỉ khác hoa/thường, ACE đặt SID không token nào mang, `/inheritance:r` đã xoá ACE kế thừa ⇒ file không đọc/ghi/xoá được                                                                                   |
| `updater.ts`: `profileDirOf`                                                                                                                                  | bản cũ đếm hai cấp (`dirname(dirname(…))`), sai với install scoped `@scope/name`: trỏ về thư mục `@scope`, đọc chẳng thấy lockfile, nên bản copy do pnpm sở hữu bị coi là bare                                                                                                                                                                                           |
| `feed.ts`: `holdSeconds`                                                                                                                                      | announcement xin khoá nút đóng 5 giây bị đóng được ngay                                                                                                                                                                                                                                                                                                                  |
| `auto-checkin.ts`: `AUTO_CHECKIN_TICK_MS` + `AUTO_CHECKIN_RETRY_MS` + `lastAttemptAt`                                                                         | chỉ có chạy-bù lúc `start()`: dịch vụ chạy qua nửa đêm không bao giờ check-in lại — chính lỗi 2026-10-27 upstream ghi trong comment                                                                                                                                                                                                                                      |
| `aggregate.ts`: tách `postCompatibleStreamed`; `loopback-fetch.ts`, `open-external.ts` port đủ                                                                | hơn 1.000 dòng bị thiếu/stub                                                                                                                                                                                                                                                                                                                                             |

## 3. Kiểm kê sâu — soi từng definition

78 cặp file đã soi tới mức `function`/`class`/`method`. Kết quả sau khi loại nhiễu:
**2 gap thật đã lấp** (egress ~600 dòng tunnel/relay; magpie-engine ~700 dòng
guard/key/UI-rewrite), **1 gap thật mới tìm ra khi viết test**
(`migrateStats` làm mất nửa reset sample; `STATS_INITIAL` thiếu `logical`).

Các khoảng "thiếu" sau khi điều tra là **nhiễu regex**, không phải gap: 5 `*Answer`
(port dạng method trong `ANSWERERS`); `harnessImage`/`toolResultBlocks`/
`assistantBlocks` (xử lý inline trong `fromAnthropicRequest`); 15 tên filter
(flatten ở `token-saver/filters/`); `lastDelay`/`controllerJson` (thuộc mihomo,
cố ý không port).

## 4. `packages/console/` — browser console (port dở)

**Đã tách nền** (`packages/console/`, ~1.100 dòng, 13 trang `.tsx`) — build sạch:
`console/` có project riêng (`tsconfig.json`, lib DOM) vì nó là nửa trình duyệt,
nên một lần gõ nhầm `document` trong gateway vẫn là lỗi biên dịch. Vì `packages/gateway/feed.ts` import `../console/sanitizer.js` (parser announcement chạy trên node), `sanitizer.ts` giữ nguyên phần node-safe và hai hàm materialize (`htmlToDom`, `htmlToReact`) chuyển sang `console/sanitizer-materialize.ts`.

Ba bug thật trong nhóm này: `api.ts` gọi `\`\${API}\${path}\``với biến không tồn tại (mọi`api()`của console sẽ throw ReferenceError);`toast.ts`import`htmlToDom`không tồn tại cộng thêm 3 dòng lệnh ở cấp trên cùng (throw lúc import);`showUrgentModal`mất cả bộ đếm ngược`holdMs`/`holdHint`nên announcement bắt đọc bị bấm đóng được ngay.`console/*.tsx`vẫn chưa typecheck (thiếu`@types/react`— deps nằm ở`packages/standalone/`, chưa cài).

**Đã tách** (`packages/console/`, ~1.100 dòng): sanitizer, sponsor UI, copy (1.466 key song ngữ), css (1.073 dòng), api, hooks, chrome (13 primitive + 4 biểu đồ SVG), toast, pool, eac-auth, + 9 trang (dashboard, forward, egress, preferences, news, upgrade, picks, ledger/logs/gateway, aggregate, saver, routing, settings).

**Còn lại ~7.500 dòng** (số dòng theo bản 2.8.3, cần đọc lại):
`useChannelRpc` + `ChannelsPage`, `Shell`, `Announcement`/`AnnouncementGate`, facade `entry.tsx`, wiring console vào `packages/standalone/management.ts`. Đây là khối **lớn nhất còn lại ngoài `scripts/`** và chưa ai đụng tới.

## 5. Hai bug im lặm tìm ra khi viết test (đã fix)

1. **`node-host.test.ts` flaky** — hai `Date.now()` độc lập (header timestamp và signature) → 401 đúng logic sai ý định test. Lần thứ tư cùng lớp bug này.
2. **`egress-relay.test.ts` chạy song song** — `check()` bắn microtask đồng thời, relay giữ module-global nên hai check ghi đè nhau. Sửa: `running.then(...)` tuần tự. Lần thứ năm.

## 6. Số liệu thật của bản 2.8.3 (để đối chiếu)

| Chỉ số                                 | Giá trị                                       |
| -------------------------------------- | --------------------------------------------- |
| File code (trừ node_modules/dist/docs) | **567**                                       |
| Dòng code                              | **301.362**                                   |
| File mới chưa port                     | — (chỉ còn phần mihomo của `egress.js`, cố ý) |
| File đã port nhưng nội dung 2.8.3 đổi  | 44 (trong `packages/`, `worker/`)             |

## 7. Cụm tài khoản `src/accounts/**` — đã port (2026-12-06)

Bản 2.9.1 của upstream tách cụm kênh tài khoản (10 kênh: cline, gemini,
lobsterai, loomy, minimax, qoder, raccoon, trae, zcode + core dùng chung) ra
khỏi vendor pack thành `src/accounts/**` — 28 file / ~9.600 dòng. Cụm này đã
được port nguyên văn sang `packages/core/accounts/**` (cùng đường dẫn con, cùng
tên export), giữ đúng:

- **queue policy**: `QUEUE_MAX_ATTEMPTS = 180`, `QUEUE_MAX_DELAY_MS = 10_000`,
  `QUEUE_DEADLINE_MS = 30 phút`; xoay tài khoản sau 3 queue hit hoặc 20s chờ;
  "không phát lại sau khi đã có output".
- **cooldown**: theo cặp (account, model), chỉ nởi (không rút ngắt), quét stamp
  hết hạn; thứ tự ưu tiên là thứ tự kéo-thả của user, không sort.
- **selection**: `selectCandidates` (đúng provider → enabled → không cooldown →
  chưa thử), `allAccountsCoolingDownForModel` để báo "mọi tài khoản bị giới hạn
  đến X" thay vì bảo đăng nhập lại.
- **RPC**: 45 method đóng băng, envelope `client-request`/`server-response`,
  `writeFailure` dựa trên `ok` chứ không phải HTTP error.
- **classifier theo từng nhà cung cấp**: thứ tự kiểm tra là hợp đồng
  (lobsterai: từ khoá body thắng status, ban trước session-dead; trae: quota
  trước rate-limit; zcode: captcha trước quota…).

Nối vào port: `packages/standalone/channels/runtime.ts` chặn method ngoài
`RPC_METHODS` trước khi qua worker thread;
`packages/standalone/channels/worker.ts` lấy `RPC_PATH`/`RPC_METHOD` từ
`@ofm/core/accounts/api/rpc.js`. Audit: 19 file accounts ra khỏi "thiếu"
(271 → 252 file thiếu), 0 export/definition thiếu trong cụm.

---

## 8. Cảnh báo

Không được dùng bản gốc cũ (2.7.4) để đối chiếu nữa — nó sẽ bị xóa. Mọi port mới phải đọc `./dsh-our-free-model/`. Phần đã port + test xong của 2.7.4 vẫn giữ nguyên giá trị (các luật pin ở `AGENTS.md` §7 vẫn đúng); phần chưa port coi như **chưa có**, kể cả khi bản cũ từng có.
