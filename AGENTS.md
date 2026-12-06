# AGENTS.md — kiến trúc production: `packages/` + `apps/`

> **Thứ tự đọc:** file này → `GOAL.md` → `docs/TODO.md` → `BAOCAO.md`.
> File này là **luật làm việc**. Ba file sau là báo cáo trạng thái.

## 1. Mục tiêu

Kho code này là **API provider LLM độc lập** và **console quản lý**, không phải plugin của một host duy nhất. Nó phải:

1. **Chạy như HTTP server** (`node dist/apps/server/main.js`) — mọi coding agent trỏ `base-url` vào là dùng: pi, Claude Code, Codex, Continue, Cline, Cursor, `curl`.
2. **Chạy như standalone service** (`node dist/apps/standalone/main.js`) — console quản lý + 4 dialect + LAN relay, cài đặt riêng trên máy.
3. **Chạy như pi extension** (`pi install .`) — cùng một bộ code domain, hai cách mount (server riêng biệt hoặc extension trong pi).
4. **Là bản port đầy đủ của DSH** — mọi file code trong repo gốc đều có bản port tương ứng, **không có ngoại lệ**, kể cả UI, desktop, test script.

Nói cách khác: đích đến là _một API provider + console cho mọi agent và mọi provider_, không phải _một plugin của một host_.

## 2. Đường dẫn — ba vùng

| Gì                                  | Ở đâu                                   | Mô tả                                                                                |
| ----------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------ |
| **Code gốc (tham chiếu duy nhất)**  | `./dsh-our-free-model/` — bản **2.9.1** | Không nằm trong git (`.gitignore`), không bao giờ commit nhầm                        |
| **Thư viện (không chạy trực tiếp)** | `./packages/`                           | `core/`, `gateway/`, `provider/`, `standalone/`, `console/`, `shared/`               |
| **Entry point (chạy được)**         | `./apps/`                               | `server/`, `standalone/`, `extension/`                                               |
| **Công cụ build**                   | `./scripts/`                            | `build-standalone-ui.mjs`, `copy-registry.mjs`, `audit-ports.mjs`, `client-lint.mjs` |
| **Cấu hình**                        | `./config/`                             | `schema.env.ts`, `defaults.ts`                                                       |
| **Test**                            | `./tests/`                              | `core/`, `gateway/`, `standalone/`                                                   |

## 3. Trạng thái thật (2026-12-06, đo bằng `node scripts/audit-ports.mjs`)

Bản gốc **2.9.1** nằm tại `./dsh-our-free-model/` (không trong git): **672 file code /
331.801 dòng** (657 file code tay + 15 asset ảnh/font mà audit chỉ bắt đầu soi sau
khi thêm `.svg/.png/.jpg/.woff` vào `CODE_EXT`). Toàn bộ source TypeScript đã được
tái cấu trúc từ `src/` sang `packages/` + `apps/`; `src/` đã bị xóa sau khi chuyển
hết code.

> Số cũ trong file này ghi "2.8.3, 567 file, đã port hết" — **sai**. Bản 2.8.3
> không còn trên đĩa; bản đối chiếu được là 2.9.1 (khác ~5.000 dòng nữa), và con
> số "đã map" cũ là của lần audit **trước** khi đổi kiến trúc: script lúc đó soi
> thư mục `pi-extension/` đã bị xóa nên crash ENOENT (xem §8).

| Nhóm                   | Gốc                                 | Đã port                       | Còn lại (đo ngày 2026-12-06)                    |
| ---------------------- | ----------------------------------- | ----------------------------- | ----------------------------------------------- |
| `packages/core/`       | lanes, chains, stats, catalog, o2a  | ✅ `accounts/**` (28 file), `o2a/rewrite/**`, registry thật | drift: `o2a/toolshape.ts` (34), `catalog.ts` (7) |
| `packages/gateway/`    | HTTP server, protocol, trust, store | phần lớn                      | `gateway-keys.ts` chưa có; `egress.ts` thiếu ~74 def exit-pool; `anthropic.ts` 42; `gemini.ts` 45; `store.ts` 12 |
| `packages/provider/`   | pi extension entry                  | ✅ Đã tạo                     | entry point                                     |
| `packages/standalone/` | 55 file                             | ✅ 55/55                       | `packages/standalone/**` (Rust ngoại lệ)          |
| `packages/console/`    | `client.js` 8.599 dòng              | ~1.100 dòng                   | **~7.500 dòng** (+ lỗi type strict sau khi hết lỗi cú pháp) |
| `packages/shared/`     | utils dùng chung                    | ✅ Đã tạo                     | —                                                |
| `packages/worker/`     | Cloudflare Worker entry             | ✅ Đã port                     | `node-host.ts` thiếu 27 def (stats/analytics)    |
| `apps/`                | 3 entry point                       | ✅ Đã tạo                     | —                                                |
| `tests/`               | 66 file test                        | 66                            | ✅ **66/66 xanh, 1.284 check, 0 fail**           |
| `scripts/`             | 191 file                            | ✅ 210 file                    | —                                                |
| `vendor/`              | 158 file                            | 158 + `pack.js` 2.9.1         | **22 file `vendor/channel-pack/src/` là bản 2.8.9** (đang đồng bộ) |
| `.github/workflows/`   | 5 file                              | ✅ 5                          | —                                                |
| `server/feedback/`     | 1 file                              | ✅ `feedback-server.ts`       | —                                                |
| `packages/desktop/`    | Rust shell (Tauri)                  | logic TS + shell ✅           | Rust giữ nguyên (§5)                             |

**Chưa port (đo): 0 file** — lượt "mỗi file của bản gốc có bản port trên đĩa" đã
đóng (672 file code, 640 đã map, 32 cố ý không port kèm lý do: Rust Tauri 24 +
bundle vite đã hash 6 + `cordis.patch.yml` + `package-lock.json`). Còn lại:
**93 file đã map có drift** (definition 92, export 21) và **1 export không xuất
hiện ở bất kỳ đâu** (`upstreamCapabilities` của `src/catalog.js`).

> `CODE_EXT` của audit **phải** chứa `.svg/.png/.jpg/.woff`: lượt "file có bản
> port" không hỏi asset thì `icon.svg` thiếu suốt bốn tháng mà không ai thấy —
> `npm run build:standalone` fail `Could not resolve "../../../../icon.svg?inline"`
> đúng kiểu "build xanh, UI không chạy".

**Bằng chứng test (không phải trang trí):** `node tests/run-all.mjs` — **66/66 suite
xanh, 1.284 check pass, 0 fail** (2026-12-06, sau khi port cụm `o2a/`). Lộ trình
từ 12 suite đỏ → 4 → 0:

| Giai đoạn | Suite đỏ | Nguyên nhân đã sửa |
| --------- | -------- | ------------------- |
| Đo lần đầu | 12/66 | — |
| Sau khi sửa tooling đo + import `dist/` + port registry + `mintSessionId` | 8/66 | `../../dist/` rơi ra ngoài repo; `providers.ts` là bản giả; `sessionForConversation` bỏ qua tham số `dir`; entry không export `default` |
| Sau khi port cụm `o2a/` | 4→0/66 | `o2a/asset-source.ts` đọc asset từ `dist/o2a/assets/` trong khi `copy-registry.mjs` copy sang chỗ khác → mọi lần đọc rơi về `''` im lặng: mất `<env>` block, mất bộ tool chính thức |

**Chưa xanh**: `npm run build:console` (nhánh `port/console` đang sửa: 24 lỗi cú
pháp đã hết, còn ~534 lỗi type strict mà chúng che, đang port nốt helper từ
`client.js`). Console là phần còn thiếu lớn nhất (~7.500 dòng).

**Các build khác đã xanh**: `npm run build`, `npm run build:standalone`,
`npm run build:desktop`, `npm run typecheck` — `build:standalone` từng fail vì
`scripts/build-sponsor.mjs` trỏ `../../dsh-our-free-model/` (rơi ra ngoài repo) và
vì thiếu `icon.svg`.

## 4. Quy tắc làm việc

1. **Không ghi `[x]` cho việc chưa xong.** Stub 10 dòng không phải port. "Đã đọc code" không phải "đã port". Muốn tick thì phải có: file tồn tại trên đĩa, build sạch, test chạy, và smoke thật.
2. **Mỗi task xong thì commit**, message nói rõ port cái gì, phát hiện bug gì, kiểm chứng bằng gì.
3. **Cập nhật `docs/TODO.md` trước hoặc cùng lúc** với thay đổi code — TODO là bản đồ, không phải sổ log viết sau.
4. **Mọi file `.md` liên quan phải được cập nhật** khi trạng thái đổi: `AGENTS.md`, `BAOCAO.md`, `GOAL.md`, `docs/TODO.md`, `PACKAGING.md`, `README*.md`.
5. **Test là bằng chứng, không phải trang trí.** Số check tăng phải tương ứng số hành vi được pin.
6. **Không tự quyết "ngoài scope".** Chỉ có 3 thứ thật sự không port được: binary không ship (magpie 68 MB), binary lậu (mihomo), và code Rust của Tauri shell. Mọi thứ khác đều port.

## 5. Thứ KHÔNG port — và lý do duy nhất

| Thứ                                      | Lý do                           | Cách xử lý                                                                               |
| ---------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------- |
| `vendor/magpie/bin/` (68 MB)             | Binary không ship trong package | `engine.json` pin sha256; `magpie-engine.ts` báo `unavailable` kèm cách khắc phục        |
| `packages/standalone/` phần mihomo/Clash | Cần binary lậu                  | `renderMihomoConfig`/`outletLabel` chỉ port khi user tự có clash                         |
| `packages/desktop/` phần Rust            | Rust không chạy trong Node      | Port **logic** sang TS, giữ Rust shell; ranh giới pin trong `packages/desktop/README.md` |

Ngoài ba thứ đó, **không có gì được coi là ngoài phạm vi**.

## 6. Lệnh dùng lại

```bash
# build tất cả packages + apps (tsc strict, rồi vite build frontend, copy assets)
npm run build

# kiểm kê drift giữa bản gốc và bản port (file + export + definition)
node scripts/audit-ports.mjs        # ghi docs/audit-ports.md

# toàn bộ test offline (spawn mỗi suite, không dùng && chain)
node tests/run-all.mjs

# API provider độc lập
node dist/apps/server/main.js --port 18900
OFM_DATA_DIR=/tmp/ofm node dist/apps/server/main.js --port 18900 --key ofm-xxx

# standalone service (console + 4 dialect + LAN relay)
node dist/apps/standalone/main.js --port 18900

# cài như pi extension
pi install .
```

## 7. Ranh giới đã pin (sai là hỏng)

- **Chain chỉ fold khi được yêu cầu** — truyền cả `fold` lẫn `toResult` vào `runChain` làm mọi turn stream bị fold thành JSON với `headers: {}` (mất content-type).
- **`registry.json` phải được copy vào `dist/`** — `providers/index.ts` đọc nó bằng `node:fs`, `tsc` chỉ phát `.js`/`.d.ts` → ENOENT lúc import nếu thiếu. `scripts/copy-registry.mjs` chạy trong `build` + `prepare`.
- **`JsonStore` unref flush timer** — nếu không flush ngay, CLI exit sẽ rơi write.
- **400 vs 404**: địa chỉ `provider/model` sai hình (không có slash) = 400; provider/model không tồn tại = 404.
- **`updater.ts`**: publisher ký **hình đã parse** (`parseManifest(...)`), verifier recompute chữ ký trên reconstruction đó. Ký document thô → release không apply được. `minSupported` có chữ ký; chỉ field không ký (vd `distributor`) mới thêm sau được.
- **`reload.ts`**: `canSafelyHotReload` phải xét cả đường restore (`set`). Cache purge được mà không ghi lại được = đổi install đang chạy lấy install chết.
- **`trust.ts`**: Host service _có_ mà nói "không từ chối" thì authoritative; service _không có_ thì rơi xuống replica fence; service **throw** ra thì 503, không bao giờ bypass browser auth.
- **`feed.ts`**: `timestamp()` nhận cả ISO string (publisher viết) lẫn epoch ms (cache tự ghi) — chỉ nhận một kiểu làm mọi `expiresAt` bị xoá sau restart.
- **`push.ts`**: `attach()` ghi comment đầu cũng phải qua guard — client rớt giữa lúc race là THƯỜNG, không phải ngoại lệ.
- **Standalone service tự chứa**: đồ thị import của `apps/standalone/` không được chạm `@earendil-works/*` — nếu chạm, bản stage cho desktop phải kéo `node_modules`.
- **`JsonStore` nhận options object**, không phải 3 tham số định vị của DSH.
- **`packages/console/` phải compile `.tsx`** — `tsconfig.json` của console phải có `include: ["**/*.tsx"]` và DOM lib, nếu không giao diện sẽ không build ra.

## 8. Kiểm kê — soi cả bên trong file đã port

Kiểm kê file-level không đủ: một file được tick nhưng mất nửa thân hàm vẫn đọc là "đã port". Ba lượt, mỗi lượt sâu hơn:

1. **File + export**: mọi file gốc có bản port trên đĩa; mọi export symbol có tên xuất hiện ở `packages/`.
2. **Đích đến**: mỗi file gốc có đích đã biết (bảng trong `docs/TODO.md` §1).
3. **Từng definition**: mọi `function`/`class`/`method` của DSH có mặt trong bản port. Lượt 3 tìm ra: egress thiếu ~600 dòng SOCKS5/tunnel, magpie-engine thiếu ~700 dòng host HTTP, `migrateStats` làm mất nửa reset.

Sau khi port xong một nhóm: chạy lại cả ba lượt, cập nhật số vào `BAOCAO.md`.

## 9. Cảnh báo upstream drift

`./dsh-our-free-model/` là bản **2.9.1** (HEAD `bc1dde5`, 2026-11-27; bản 2.8.3
mà file này từng nhắc không còn trên đĩa — nguồn được lấy lại từ
`~/Qcoder/lazydsh/vendor/dsh-our-free-model`, một bản sao đầy đủ có cả lịch sử
git). Bản port này dựa trên **2.7.4**, nên chênh lệch thực nhiều hơn mức file này
từng ghi: ngoài ~5.000 dòng đã kiểm kê (`extensions.js`, `plugins.js`, `core.js`,
`o2a.js`, `o2a/`, `semver.js`) còn có cả cụm **`src/accounts/**`** (26 file, 10 kênh
account: cline, gemini, lobsterai, loomy, minimax, qoder, raccoon, trae, zcode),
**`src/o2a/rewrite/**`**, **`src/token-saver/compact/**`**, `gateway-keys.js`,
`engine-payload.js`, và `registry.json` đã lên 77 hàng với vocabulary
`openai-chat`/`openai-responses`/`anthropic-messages`.

Bất kỳ port nào của nhóm đó phải đọc **bản 2.9.1**, không đọc lại bản cũ đã xóa.
Chỉ những gì đã port và test xong mới được coi là xong; phần còn lại coi như
**chưa port**, kể cả khi bản cũ từng có.

## 10. Cách port khi làm việc song song

Fan-out nhiều nhóm port cùng lúc thì dùng worktree **trong** repo (`.worktrees/<tên>`,
đã gitignore) thay vì thư mục ngoài: sandbox chỉ cho ghi trong workspace. Mỗi
worktree cần hai symlink về repo chính để chạy được:

```bash
git worktree add .worktrees/<tên> -b port/<tên> HEAD
ln -sfn "$PWD/node_modules"        .worktrees/<tên>/node_modules
ln -sfn "$PWD/dsh-our-free-model"  .worktrees/<tên>/dsh-our-free-model
# … port + build + test trong worktree, rồi merge nhánh về main
```

Mỗi nhóm giữ một vùng file riêng; ai cũa build/test được vì mỗi worktree có
`dist/` của mình.
