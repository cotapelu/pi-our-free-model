#!/usr/bin/env node
/**
 * Kiểm kê drift giữa bản gốc và bản port — file, export, và từng definition.
 *
 * AGENTS.md §8 yêu cầu ba lượt soi; script này là lượt 1 được tự động hoá:
 *
 *   1. **File**      — mỗi file code của `./dsh-our-free-model/` có bản port trên đĩa.
 *   2. **Export**    — mỗi export symbol của bản gốc có tên xuất hiện ở đâu đó
 *                      trong bản port (`packages/` + `apps/` + `tests/` + `scripts/`).
 *   3. **Definition** — mỗi `function` / `class` / `method` của bản gốc có mặt
 *                      trong **cụm file port tương ứng** (không chỉ ở đâu đó).
 *
 * So sánh "đã được xử lý" ở đâu: script này chỉ trả lời "có tên đó không", nên
 * một hàm bị đổi hành vi vẫn qua được. Nó tồn tại để loại trừ lớp nhiễu lớn nhất
 * (file chưa có / symbol chưa có / định nghĩa bị xoá) để người review đọc đúng
 * chỗ còn nghi.
 *
 * Chạy:  node scripts/audit-ports.mjs [--verbose] [--json <path>]
 *        DSH_DIR=/đường/dẫn/tới/bản-gốc để đọc nguồn từ chỗ khác.
 *
 * Lịch sử: bản đầu của script soi `pi-extension/` — thư mục đó đã bị xóa khi
 * source chuyển sang `packages/` + `apps/`, nên script crash `ENOENT` và số
 * liệu trong `docs/TODO.md` §0 là số của lần chạy *trước* khi đổi kiến trúc.
 * Bản này soi đúng cây hiện tại.
 *
 * @module scripts/audit-ports.js
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const source = process.env.DSH_DIR ?? path.join(root, "vendor/dsh-our-free-model");
const verbose = process.argv.includes("--verbose");
const jsonOut = process.argv.includes("--json")
  ? process.argv[process.argv.indexOf("--json") + 1]
  : null;

/** Directories the upstream keeps that are not code (docs, build outputs). */
const SOURCE_SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "docs",
  "target",
  ".git",
  "out",
  "build",
  ".turbo",
  "coverage",
]);
/** Directories in the port that are build outputs or a copy of the upstream. */
const TARGET_SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".git",
  "web",
  "dsh-our-free-model",
  ".worktrees",
  ".trae-html-share-packages",
  "_audit",
  ".verify",
  ".aoci",
]);

/**
 * Where a source file's port lives, when the convention does not hold.
 *
 * Value là **mảng** vì một file nguồn có thể được dồn vào một cụm module của
 * bản port (lượt 3 phải soi cả cụm). `null` (giá trị, không phải mảng rỗng) nghĩa
 * là "cố ý không port" — lý do nằm trong comment cạnh đó.
 */
const NOT_PORTED = null;

const OVERRIDE = {
  // ── gốc của bản gốc ──
  "client.js": ["packages/console"],
  "index.js": ["packages/provider/index.ts"],
  "package.json": ["package.json"],
  "tsconfig.json": ["tsconfig.json"],
  "icon.svg": ["icon.svg"],
  // docs/license: bản port viết lại bằng tài liệu riêng (README.vi.md, LICENSE,
  // docs/TODO.md…) — không copy nguyên, nhưng cũng không được coi là "xong".
  "README.md": NOT_PORTED,
  "README_EN.md": NOT_PORTED,
  "PACKAGING.md": NOT_PORTED,
  LICENSE: NOT_PORTED,
  "package-lock.json": NOT_PORTED,
  "cordis.patch.yml": NOT_PORTED, // bản vá cho host cordis; bản port không có host

  // ── seam vào host ──
  "adapter/kernel.js": ["packages/core/attribution.ts"],
  "adapter/dsh-llm.d.ts": ["packages/standalone/frontend/types.ts"],

  // ── dữ liệu đã dồn vào cụm của bản port ──
  "locale/en.json": ["packages/core/locale/en.json"],
  "locale/zh.json": ["packages/core/locale/zh.json"],

  // ── src/ dồn vào packages/ ──
  "src/adapter.js": ["packages/core/adapter.ts"],
  "src/http.js": ["packages/gateway/server.ts"],
  "src/forward.js": ["packages/gateway/forward-server.ts"],
  "src/core.js": ["packages/core/runtime.ts"],
  "src/stream.js": ["packages/core/stream.ts"],
  "src/messages.js": ["packages/core/messages.ts"],
  "src/kilo.js": ["packages/core/kilo.ts"],
  "src/upstream.js": ["packages/core/upstream.ts"],
  "src/sponsor.js": ["packages/core/sponsor.ts"],
  "src/subscriptions.js": ["packages/core/subscriptions.ts"],
  "src/subscription-adapter.js": ["packages/core/subscription-adapter.ts"],
  "src/subscription-completion.js": ["packages/core/subscription-completion.ts"],
  "src/catalog.js": ["packages/core/catalog.ts"],
  "src/aggregate.js": ["packages/core/aggregate.ts"],
  "src/channel.js": ["packages/core/channel.ts"],
  "src/chan-relay.js": ["packages/core/chan-relay.ts"],
  "src/combos.js": ["packages/core/combos.ts"],
  "src/eac.js": ["packages/core/eac.ts"],
  "src/eac-login.js": ["packages/core/eac-login.ts"],
  "src/eac-user.js": ["packages/core/eac-user.ts"],
  "src/effort.js": ["packages/core/effort.ts"],
  "src/egress.js": ["packages/gateway/egress.ts", "packages/core/egress-probe.ts"],
  "src/magpie-engine.js": ["packages/core/magpie-engine.ts"],
  "src/magpie-models.js": ["packages/core/magpie-models.ts"],
  "src/magpie-policy.js": ["packages/core/magpie-policy.ts"],
  "src/engine-payload.js": ["packages/core/engine-payload.ts"],
  "src/open-external.js": ["packages/core/open-external.ts"],
  "src/picks.js": ["packages/core/picks.ts"],
  "src/plugins.js": ["packages/core/plugins.ts"],
  "src/extensions.js": ["packages/core/extensions.ts"],
  "src/disclaimer.js": ["packages/core/disclaimer.ts"],
  "src/probe.js": ["packages/gateway/probe.ts"],
  "src/recovery.js": ["packages/gateway/recovery.ts"],
  "src/local-optimize.js": ["packages/gateway/optimize.ts"],
  "src/store.js": ["packages/gateway/store.ts"],
  "src/anthropic.js": ["packages/gateway/anthropic.ts"],
  "src/gemini.js": ["packages/gateway/gemini.ts"],
  "src/feed.js": ["packages/core/feed.ts"],
  "src/reload.js": ["packages/core/reload.ts"],
  "src/route/classify.js": ["packages/gateway/classify.ts"],
  "src/semver.js": ["packages/core/semver.ts"],
  "src/trust.js": ["packages/core/trust.ts"],
  "src/updater.js": ["packages/core/updater.ts"],
  "src/vault.js": ["packages/core/vault.ts"],
  "src/vault-data.js": ["packages/core/vault-data.ts"],
  "src/vault-anchor.js": ["packages/core/vault-anchor.ts"],
  "src/model-test.js": ["packages/core/model-test.ts"],
  "src/loopback-fetch.js": ["packages/core/loopback-fetch.ts"],
  "src/bun-fetch.js": ["packages/core/loopback-fetch.ts"],
  "src/gateway-keys.js": ["packages/gateway/store.ts"],
  "src/image-pricing.d.ts": ["packages/core/image-pricing.ts"],
  "src/sponsor.css": ["packages/console/sponsor.css"],

  // ── bundle sinh bằng esbuild: soi trên cả cụm ──
  "src/o2a.js": ["packages/core/o2a.ts"],
  "src/o2a/asset-source.js": ["packages/core/o2a/asset-source.ts"],
  "src/o2a/gateway-body.js": ["packages/core/o2a/gateway-body.ts"],
  "src/o2a/headers.js": ["packages/core/o2a/headers.ts"],
  "src/o2a/identity.js": ["packages/core/o2a/identity.ts"],
  "src/o2a/official-prompt.js": ["packages/core/o2a/official-prompt.ts"],
  "src/o2a/official-tools.js": ["packages/core/o2a/official-tools.ts"],
  "src/o2a/tool-renames.js": ["packages/core/o2a/tool-renames.ts"],
  "src/o2a/toolshape.js": ["packages/core/o2a/toolshape.ts"],
  "src/o2a/version.js": ["packages/core/o2a/version.ts"],
  "src/token-saver.js": ["packages/core/token-saver"],
  "src/core/runtime.js": ["packages/core/runtime.ts"],
  "src/core/stats.js": ["packages/core/stats.ts"],
  "src/core/completion.js": ["packages/core/completion.ts"],

  // ── worker/ ──
  "worker/worker.js": ["packages/worker/worker.js"],
  "worker/entry.js": ["packages/worker/entry.js"],
  "worker/dashboard.html": ["packages/worker/dashboard.html"],
  "worker/wrangler.toml": ["packages/worker/wrangler.toml"],
  "worker/gateway-node.mjs": ["packages/worker/node-host.ts"],
  "worker/verify-deployment.mjs": ["packages/worker/verify.ts"],
  "worker/auth-github.mjs": ["packages/worker/auth-github.ts"],

  // ── server/ ──
  "server/feedback/server.mjs": ["packages/standalone/feedback-server.ts"],

  // ── dữ liệu nhị phân của engine: không ship, engine.json pin sha256 ──
  "src/engine-parts/win32-x64.000.part": ["packages/core/magpie-engine.ts"],
  "src/engine-parts/win32-x64.001.part": ["packages/core/magpie-engine.ts"],
  "src/engine-parts/win32-x64.002.part": ["packages/core/magpie-engine.ts"],
  "src/engine-parts/win32-x64.003.part": ["packages/core/magpie-engine.ts"],
  "src/engine-parts/win32-x64.004.part": ["packages/core/magpie-engine.ts"],
  "src/engine-parts/win32-x64.005.part": ["packages/core/magpie-engine.ts"],
  "src/engine-parts/win32-x64.006.part": ["packages/core/magpie-engine.ts"],
  "src/engine-parts/win32-x64.007.part": ["packages/core/magpie-engine.ts"],
  "src/engine-parts/win32-x64.008.part": ["packages/core/magpie-engine.ts"],
  "src/engine-parts/win32-x64.009.part": ["packages/core/magpie-engine.ts"],
  "src/engine-parts/win32-x64.010.part": ["packages/core/magpie-engine.ts"],

  // ── cụm accounts: đích đến đã biết trong docs/TODO.md §1 ──
  "src/providers/index.js": ["packages/core/providers.ts"],
  "src/token-saver/compact/index.js": ["packages/core/token-saver/index.ts"],
  "src/o2a/rewrite/tool-names.js": ["packages/core/o2a/rewrite/tool-names.ts"],
  "src/o2a/rewrite/tool-shape.js": ["packages/core/o2a/rewrite/tool-shape.ts"],
  "src/accounts/api/rpc.js": ["packages/core/accounts/api/rpc.ts"],
  "src/accounts/core/backup.js": ["packages/core/accounts/core/backup.ts"],
  "src/accounts/core/errors.js": ["packages/core/accounts/core/errors.ts"],
  "src/accounts/core/index-store.js": ["packages/core/accounts/core/index-store.ts"],
  "src/accounts/core/openai-chat-channel.js": ["packages/core/accounts/core/openai-chat-channel.ts"],
  "src/accounts/core/queue.js": ["packages/core/accounts/core/queue.ts"],
  "src/accounts/core/selection.js": ["packages/core/accounts/core/selection.ts"],
  "src/accounts/core/upstream-signals.js": ["packages/core/accounts/core/upstream-signals.ts"],
  "src/accounts/core/wire.js": ["packages/core/accounts/core/wire.ts"],
  // Mười kênh tài khoản bên dưới `src/accounts/providers/`: mỗi kênh có
  // `adapter.js` + `product.js`, lobsterai có thêm `errors.js`. Cùng hình dạng
  // với cụm core ở trên — một file nguồn ↔ một file port.
  "src/accounts/providers/cline/adapter.js": ["packages/core/accounts/providers/cline/adapter.ts"],
  "src/accounts/providers/cline/product.js": ["packages/core/accounts/providers/cline/product.ts"],
  "src/accounts/providers/gemini/adapter.js": ["packages/core/accounts/providers/gemini/adapter.ts"],
  "src/accounts/providers/gemini/product.js": ["packages/core/accounts/providers/gemini/product.ts"],
  "src/accounts/providers/lobsterai/adapter.js": ["packages/core/accounts/providers/lobsterai/adapter.ts"],
  "src/accounts/providers/lobsterai/errors.js": ["packages/core/accounts/providers/lobsterai/errors.ts"],
  "src/accounts/providers/lobsterai/product.js": ["packages/core/accounts/providers/lobsterai/product.ts"],
  "src/accounts/providers/loomy/adapter.js": ["packages/core/accounts/providers/loomy/adapter.ts"],
  "src/accounts/providers/loomy/product.js": ["packages/core/accounts/providers/loomy/product.ts"],
  "src/accounts/providers/minimax/adapter.js": ["packages/core/accounts/providers/minimax/adapter.ts"],
  "src/accounts/providers/minimax/product.js": ["packages/core/accounts/providers/minimax/product.ts"],
  "src/accounts/providers/qoder/adapter.js": ["packages/core/accounts/providers/qoder/adapter.ts"],
  "src/accounts/providers/qoder/product.js": ["packages/core/accounts/providers/qoder/product.ts"],
  "src/accounts/providers/raccoon/adapter.js": ["packages/core/accounts/providers/raccoon/adapter.ts"],
  "src/accounts/providers/raccoon/product.js": ["packages/core/accounts/providers/raccoon/product.ts"],
  "src/accounts/providers/trae/adapter.js": ["packages/core/accounts/providers/trae/adapter.ts"],
  "src/accounts/providers/trae/product.js": ["packages/core/accounts/providers/trae/product.ts"],
  "src/accounts/providers/zcode/adapter.js": ["packages/core/accounts/providers/zcode/adapter.ts"],
  "src/accounts/providers/zcode/product.js": ["packages/core/accounts/providers/zcode/product.ts"],
};

/** Tên file của từng kênh account — dựng override cho `providers/<name>/*`. */
const ACCOUNT_PROVIDER_DIRS = [
  "cline",
  "gemini",
  "lobsterai",
  "loomy",
  "minimax",
  "qoder",
  "raccoon",
  "trae",
  "zcode",
];
for (const name of ACCOUNT_PROVIDER_DIRS) {
  for (const file of ["adapter.js", "product.js", "errors.js"]) {
    OVERRIDE[`src/accounts/providers/${name}/${file}`] = [
      `packages/core/accounts/providers/${name}/${file.replace(/\.js$/, ".ts")}`,
    ];
  }
}

/**
 * Extensions the port keeps as `.ts`/`.mjs` rather than translating wholesale.
 *
 * Image/font assets are in the list on purpose: the audit's job is "does a port
 * of this file exist on disk", and a missing `icon.svg` is exactly the bug this
 * caught (the standalone vite build failed on `../../../../icon.svg?inline` for
 * four months because the audit's extension list had no `.svg` and so never
 * asked the question).
 */
const CODE_EXT = new Set([
  ".js",
  ".mjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".json",
  ".css",
  ".html",
  ".yml",
  ".toml",
  ".part",
  ".wasm",
  ".rs",
  ".txt",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".woff",
  ".woff2",
]);

/** Nối file code của bản gốc theo thứ tự ổn định. */
function sourceFiles(dir, out = []) {
  for (const entry of fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      if (SOURCE_SKIP_DIRS.has(entry.name)) continue;
      sourceFiles(path.join(dir, entry.name), out);
      continue;
    }
    out.push(path.join(dir, entry.name));
  }
  return out;
}

/** Toàn bộ file của bản port, dùng cho lượt 2 (symbol xuất hiện ở đâu). */
function targetFiles(dir, out = []) {
  for (const entry of fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      if (TARGET_SKIP_DIRS.has(entry.name)) continue;
      targetFiles(path.join(dir, entry.name), out);
      continue;
    }
    out.push(path.join(dir, entry.name));
  }
  return out;
}

/** Chỉ số tên file của bản port, dùng cho tự động đoán. */
function targetStems() {
  const map = new Map();
  for (const full of targetFiles(root)) {
    const stem = path
      .basename(full)
      .replace(/\.(tsx|ts|jsx|js|mjs|d\.ts)$/, "");
    if (!map.has(stem)) map.set(stem, []);
    map.get(stem).push(path.relative(root, full));
  }
  return map;
}

const STEMS = targetStems();

/** Lý do cho từng file cố ý không port (AGENTS.md §5 + tài liệu viết lại). */
const REASON = {
  "vendor/magpie/bin": "binary 68 MB không ship trong package (AGENTS.md §5)",
  "README.md": "bản port viết lại bằng README.md / README.vi.md",
  "README_EN.md": "bản port viết lại bằng README.md / README.vi.md",
  "PACKAGING.md": "bản port viết lại bằng docs/TODO.md + README",
  LICENSE: "bản port có LICENSE riêng",
  "package-lock.json": "bản port có package-lock riêng",
  "cordis.patch.yml": "bản vá cho host cordis; bản port không có host cordis",
};

/** Lý do cố ý không port, khớp theo tiền tố (dùng khi portPathOf trả NOT_PORTED). */
function reasonFor(rel) {
  if (rel in REASON) return REASON[rel];
  if (rel.startsWith("packages/desktop/src-tauri/"))
    return "Rust shell của Tauri — chỉ port logic (AGENTS.md §5)";
  if (rel.startsWith("packages/standalone/web/"))
    return "bundle vite đã hash — đầu ra build, tái sinh bởi build:standalone";
  return null;
}

/** Đường dẫn tương ứng trong bản port, `null` chỉ khi cố ý không port. */
function portPathOf(rel) {
  if (rel in OVERRIDE) return OVERRIDE[rel];
  if (rel.startsWith("vendor/") && rel.includes("/bin/")) return NOT_PORTED;
  // Rust shell của Tauri: giữ nguyên, chỉ port logic (AGENTS.md §5)
  if (rel.startsWith("packages/desktop/src-tauri/")) return NOT_PORTED;
  // Bundle vite đã hash: đầu ra build, `npm run build:standalone` tái sinh
  if (/^packages\/standalone\/web\/[^/]*-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(rel))
    return NOT_PORTED;
  // 1:1 — cùng đường dẫn, .js/.mjs → .ts nếu bản port giữ dạng TS
  const asTs = rel.replace(/\.js$/, ".ts").replace(/\.mjs$/, ".ts");
  const direct = [rel, asTs].find(
    (cand) =>
      fs.existsSync(path.join(root, cand)) &&
      fs.statSync(path.join(root, cand)).isFile(),
  );
  if (direct) return [direct];
  // đoán theo tên file: chỉ nhận khi duy nhất — nhiều hơn phải khai tay
  const stem = path.basename(rel).replace(/\.(tsx|ts|jsx|js|mjs)$/, "");
  const hits = (STEMS.get(stem) ?? []).filter(
    (cand) => !cand.startsWith("dsh-our-free-model"),
  );
  if (hits.length === 1) return [hits[0]];
  // không đoán được: trả về đường dẫn dự kiến, để hiện là "THIẾU FILE"
  return [rel.startsWith("scripts/") || rel.startsWith(".github/") ? rel : asTs];
}

/**
 * Source files that are **esbuild bundles** of a whole cluster, not modules.
 *
 * The port deliberately keeps those clusters as separate files, so scanning
 * "the file this maps to" reports every name that lives in a *sibling* module
 * as missing — hundreds of lines of noise that buries the real gaps (egress,
 * catalog, contracts). For these, pass 3 scans the whole port tree instead,
 * exactly as the old script's `BUNDLES` set did.
 */
const BUNDLE_SOURCES = new Set([
  "index.js",
  "client.js",
  "src/adapter.js",
  "src/anthropic.js",
  "src/gemini.js",
  "src/egress.js",
  "src/probe.js",
  "src/route/classify.js",
  "src/store.js",
  "src/forward.js",
  "src/http.js",
  "src/local-optimize.js",
  "src/recovery.js",
  "src/chan-relay.js",
  "src/eac.js",
  "src/feed.js",
  "src/extensions.js",
  "src/magpie-engine.js",
  "src/magpie-models.js",
  "src/messages.js",
  "src/kilo.js",
  "src/upstream.js",
  "src/o2a.js",
  "src/catalog.js",
  "src/core.js",
  "src/core/runtime.js",
  "src/core/completion.js",
  "src/core/stats.js",
  "src/token-saver.js",
  "src/token-saver/index.js",
  "src/updater.js",
  "src/subscription-completion.js",
  "src/sponsor.js",
  "src/subscription-adapter.js",
  "src/bun-fetch.js",
  "src/open-external.js",
  "packages/standalone/service.mjs",
  "packages/standalone/management.mjs",
  "packages/standalone/channels/business.mjs",
  "vendor/channel-pack/pack.js",
  "worker/gateway-node.mjs",
  "worker/auth-github.mjs",
  "worker/worker.js",
]);

/** Mọi export tên của một file JS/TS, theo cả hai cách viết. */
function exportNames(text) {
  const names = new Set();
  for (const match of text.matchAll(
    /^export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm,
  ))
    names.add(match[1]);
  for (const match of text.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of match[1].split(",")) {
      const piece = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.trim();
      if (piece) names.add(piece);
    }
  }
  for (const match of text.matchAll(
    /^export\s+default\s+(?:async\s+)?(?:function|class)\s+([A-Za-z_$][\w$]*)/gm,
  ))
    names.add(match[1]);
  for (const match of text.matchAll(/^module\.exports\s*=\s*\{([^}]*)\}/gm)) {
    for (const part of match[1].split(",")) {
      const piece = part.trim().split(":").pop()?.trim();
      if (piece) names.add(piece);
    }
  }
  return names;
}

/**
 * Mọi định nghĩa khai báo được: function, class, method, hằng cấp trên cùng.
 *
 * Chỉ lấy method shorthand **trong thân class**: regex `^  foo(` ở cấp trên cùng
 * bắt cả biến cục bộ (`b`, `last`, `seen`…) và tạo ra hàng trăm dòng nhiễu,
 * ngược lại mục đích của lượt 3.
 */
function definitionNames(text) {
  const names = new Set();
  for (const match of text.matchAll(
    /^\s*(?:export\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/gm,
  ))
    names.add(match[1]);
  for (const match of text.matchAll(
    /^\s*(?:export\s+)?(?:default\s+)?class\s+([A-Za-z_$][\w$]*)/gm,
  ))
    names.add(match[1]);
  for (const match of text.matchAll(
    /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/gm,
  ))
    names.add(match[1]);
  // method shorthand, chỉ trong thân class
  let depth = 0;
  let inClass = false;
  for (const line of text.split("\n")) {
    const open = (line.match(/\{/g) ?? []).length;
    const close = (line.match(/\}/g) ?? []).length;
    if (
      !inClass &&
      /^\s*(?:export\s+)?(?:default\s+)?class\s+[A-Za-z_$]/.test(line)
    )
      inClass = true;
    else if (inClass && depth <= 1 && close > open) inClass = false;
    if (inClass) {
      const method =
        /^\s{2,}(?:async\s+)?(?:get\s+|set\s+)?\*?\s*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/.exec(
          line,
        );
      if (method !== null) names.add(method[1]);
    }
    depth += open - close;
    if (depth < 0) depth = 0;
  }
  return names;
}

/** Tên nào xuất hiện (dạng từ nguyên) trong một đoạn văn bản. */
function mentions(name, text) {
  return new RegExp(`\\b${name.replace(/[$]/g, "\\$")}\\b`).test(text);
}

/** Đọc cụm file port đã map (một file hoặc cả thư mục). */
function portCorpus(portPaths) {
  const chunks = [];
  for (const rel of portPaths) {
    if (typeof rel !== "string") continue;
    const full = path.join(root, rel);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      chunks.push(fs.readFileSync(full, "utf8"));
    } else if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
      for (const file of targetFiles(full)) {
        chunks.push(fs.readFileSync(file, "utf8"));
      }
    }
  }
  return chunks.join("\n");
}

if (!fs.existsSync(source)) {
  console.error(
    `Không thấy bản gốc ở ${source}.\n` +
      `Chạy với DSH_DIR=/đường/tới/dsh-our-free-model hoặc đặt bản gốc vào ./dsh-our-free-model/.`,
  );
  process.exit(2);
}

/** Toàn bộ văn bản của bản port — dùng cho lượt 2 và cho các file bundle. */
const allPortText = targetFiles(root)
  .map((file) => {
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      return "";
    }
  })
  .join("\n");

const files = sourceFiles(source);
let ported = 0;
const missing = [];
const exportGaps = [];
const definitionGaps = [];
const deliberate = [];
const rows = [];

for (const full of files) {
  const rel = path.relative(source, full).split(path.sep).join("/");
  const ext = path.extname(rel);
  if (!CODE_EXT.has(ext)) continue;
  const portRel = portPathOf(rel);
  if (portRel === NOT_PORTED) {
    deliberate.push([rel, reasonFor(rel) ?? "chưa khai tay trong OVERRIDE"]);
    continue;
  }
  const text = fs.readFileSync(full, "utf8");
  const corpus = BUNDLE_SOURCES.has(rel)
    ? allPortText
    : portCorpus(portRel);
  if (corpus === "") {
    missing.push([rel, portRel]);
    rows.push({
      rel,
      portRel,
      state: "THIẾU FILE",
      exports: [...exportNames(text)],
      definitions: [...definitionNames(text)],
    });
    continue;
  }
  ported += 1;
  const missingExports = [...exportNames(text)].filter(
    (name) => !mentions(name, corpus),
  );
  const missingDefinitions = [...definitionNames(text)].filter(
    (name) => !mentions(name, corpus),
  );
  if (missingExports.length > 0)
    exportGaps.push([rel, portRel, missingExports]);
  if (missingDefinitions.length > 0)
    definitionGaps.push([rel, portRel, missingDefinitions]);
  if (missingExports.length > 0 || missingDefinitions.length > 0) {
    rows.push({
      rel,
      portRel,
      state: "DRIFT",
      exports: missingExports,
      definitions: missingDefinitions,
    });
  }
}

// ── lượt 2: toàn bộ export của bản gốc, soi trên toàn bộ bản port ────────────
const projectGaps = [];
const seenProject = new Set();
for (const full of files) {
  const rel = path.relative(source, full).split(path.sep).join("/");
  if (!CODE_EXT.has(path.extname(rel))) continue;
  if (portPathOf(rel) === NOT_PORTED) continue;
  const text = fs.readFileSync(full, "utf8");
  for (const name of exportNames(text)) {
    if (seenProject.has(name)) continue;
    seenProject.add(name);
    if (!mentions(name, allPortText)) projectGaps.push([rel, name]);
  }
}

const codeFiles = files.filter((f) => CODE_EXT.has(path.extname(f)));
console.log(`# Kiểm kê port — ${path.basename(source)} → packages/ + apps/`);
console.log(
  `File code: ${codeFiles.length} · đã map: ${ported} · thiếu: ${missing.length} · cố ý không port: ${deliberate.length}`,
);
console.log(
  `Export quét: ${seenProject.size} · không thấy ở bất kỳ đâu: ${projectGaps.length}`,
);
console.log(
  `Drift trong file đã map: ${rows.length} (export ${exportGaps.length} · definition ${definitionGaps.length})`,
);

if (missing.length > 0) {
  console.log(`\n## 1. FILE CHƯA CÓ (${missing.length})`);
  for (const [rel, portRel] of missing)
    console.log(`  - ${rel}  →  ${Array.isArray(portRel) ? portRel.join(", ") : portRel}`);
}
if (projectGaps.length > 0) {
  console.log(
    `\n## 2. EXPORT KHÔNG XUẤT HIỆN TRONG TOÀN BỘ BẢN PORT (${projectGaps.length})`,
  );
  for (const [rel, name] of projectGaps) console.log(`  - ${name}   (${rel})`);
}
if (definitionGaps.length > 0) {
  console.log(
    `\n## 3. DEFINITION THIẾU TRONG ĐÚNG CỤM FILE PORT (${definitionGaps.length})`,
  );
  for (const [rel, portRel, names] of definitionGaps) {
    console.log(`  - ${rel} → ${Array.isArray(portRel) ? portRel.join(", ") : portRel}`);
    console.log(`      thiếu: ${names.join(", ")}`);
  }
}
if (exportGaps.length > 0 && verbose) {
  console.log(
    `\n## 4. EXPORT THIẾU TRONG ĐÚNG CỤM FILE PORT (${exportGaps.length}, chỉ hiện với --verbose)`,
  );
  for (const [rel, portRel, names] of exportGaps)
    console.log(`  - ${rel} → ${Array.isArray(portRel) ? portRel.join(", ") : portRel}\n      thiếu: ${names.join(", ")}`);
}
if (deliberate.length > 0) {
  console.log(`\n## CHƯA MAP TAY (${deliberate.length})`);
  for (const [rel, why] of deliberate) console.log(`  - ${rel} — ${why}`);
}

// gom theo thư mục để thấy khối công việc
const byTop = new Map();
for (const [rel] of missing) {
  const top = rel.split("/")[0];
  byTop.set(top, (byTop.get(top) ?? 0) + 1);
}
if (byTop.size > 0) {
  console.log(`\n## THIẾU THEO THƯ MỤC`);
  for (const [top, n] of [...byTop].sort((a, b) => b[1] - a[1]))
    console.log(`  - ${top}: ${n}`);
}

fs.writeFileSync(
  path.join(root, "docs", "audit-ports.md"),
  [
    `# Kiểm kê port — sinh tự động bởi \`scripts/audit-ports.mjs\``,
    "",
    `> Nguồn: \`${source}\`. Chạy \`node scripts/audit-ports.mjs [--verbose]\` để tạo lại.`,
    `> Con số này trả lời "có tên không", không trả lời "đúng hành vi không".`,
    "",
    `- File code: **${codeFiles.length}**`,
    `- Đã map: **${ported}** · thiếu: **${missing.length}**`,
    `- Export quét: **${seenProject.size}** · không thấy ở đâu: **${projectGaps.length}**`,
    `- File đã map nhưng có drift: **${rows.length}**`,
    "",
    "## 1. File chưa có",
    ...(missing.length === 0
      ? ["(không)"]
      : missing.map(([rel, portRel]) => `- \`${rel}\` → \`${Array.isArray(portRel) ? portRel.join(", ") : portRel}\``)),
    "",
    "## 2. Export không xuất hiện trong toàn bộ bản port",
    ...(projectGaps.length === 0
      ? ["(không)"]
      : projectGaps.map(([rel, name]) => `- \`${name}\` — ${rel}`)),
    "",
    "## 3. Definition thiếu trong đúng cụm file port",
    ...(definitionGaps.length === 0
      ? ["(không)"]
      : definitionGaps.flatMap(([rel, portRel, names]) => [
          `- \`${rel}\` → \`${Array.isArray(portRel) ? portRel.join(", ") : portRel}\`: ${names.join(", ")}`,
        ])),
    "",
  ].join("\n") + "\n",
);
console.log(`\nĐã ghi docs/audit-ports.md`);
if (jsonOut) {
  fs.writeFileSync(
    jsonOut,
    JSON.stringify(
      {
        source,
        codeFiles: codeFiles.length,
        ported,
        missing,
        exportGaps,
        definitionGaps,
        projectGaps,
        deliberate,
      },
      null,
      2,
    ),
  );
  console.log(`Đã ghi ${jsonOut}`);
}