#!/usr/bin/env node
/**
 * Sửa import trỏ vào `dist/` cho đúng layout hiện tại: `packages/` + `apps/`.
 *
 * Ba lỗi mà script này lo:
 *
 *   1. **Sai độ sâu.** Bản port cũ để test ở `pi-extension/` nên import viết
 *      `../../dist/…` (hai cấp lên). Test giờ ở `tests/`, chỉ cần một cấp:
 *      `../../dist/…` từ `tests/` rơi vào `/home/quangtynu/Qcoder/dist/` — ngoài
 *      repo — và module-not-found.
 *   2. **Sai đường dẫn sau `dist/`.** Bản gốc là repo phẳng (`dist/core/…`,
 *      `dist/index.js`); bản port dồn vào `dist/packages/core/…`, `dist/apps/…`.
 *   3. **Import động** (`await import("../../dist/…")`) dính cả hai lỗi trên và
 *      chỉ lộ ra lúc chạy đúng nhánh test.
 *
 * Cách làm: với mỗi import dạng `(../)+dist/<rest>`, phân giải ra đường dẫn tuyệt
 * đối. Nếu file **tồn tại** thì giữ nguyên. Nếu không, đi tìm ứng viên trong
 * `dist/` bằng tên file (và một vài đích đã biết), rồi ghi lại specifier với
 * đúng độ sâu tính từ thư mục đang chứa file import.
 *
 * Chạy:  node scripts/fix-test-imports.mjs [--check]
 *        --check: chỉ báo, không ghi (dùng cho CI).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
const DIST = path.join(ROOT, "dist");
const checkOnly = process.argv.includes("--check");

/** Đích đã biết khi tên file không đủ để suy ra (gốc phẳng → bản port dồn cụm). */
const KNOWN = {
  "index.js": "apps/extension/main.js",
  "adapter.js": "packages/core/adapter.js",
  "kilo.js": "packages/core/kilo.js",
  "opencode.js": "packages/core/opencode.js",
  "eac.js": "packages/core/eac.js",
  "catalog.js": "packages/core/catalog.js",
  "upstream.js": "packages/core/upstream.js",
  "providers/index.js": "packages/provider/index.js",
  "providers/registry.json": "packages/provider/registry.json",
};

/** Mọi file trong dist/, gom theo tên file. */
function distIndex() {
  const byName = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (!byName.has(entry.name)) byName.set(entry.name, full);
    }
  };
  if (fs.existsSync(DIST)) walk(DIST);
  return byName;
}
const DIST_BY_NAME = distIndex();

/** Mọi import trỏ vào dist trong một đoạn văn bản. */
function distImports(text) {
  const out = [];
  // from "…/dist/x.js"  |  import("…/dist/x.js")  |  new URL("…/dist/x.js", …)
  const re = /(["'`])((?:\.\.\/)+dist\/[^'"`\n]+)\1/g;
  for (const match of text.matchAll(re)) {
    const spec = match[2];
    // ví dụ trong comment (`../../dist/…`) không phải import thật
    if (spec.includes("…")) continue;
    out.push({ full: match[0], spec });
  }
  return out;
}

/**
 * Đường dẫn tương ứng trong dist/ cho `rest` (phần sau `dist/`), hoặc null.
 *
 * Thử lần lượt: đúng như cũ → đích đã biết → cùng cụm `packages/<area>/` →
 * cùng tên file duy nhất trong dist/.
 */
function resolveRest(rest) {
  if (fs.existsSync(path.join(DIST, rest))) return rest;
  if (rest in KNOWN) return KNOWN[rest];
  for (const area of ["core", "gateway", "worker", "provider", "shared", "standalone", "console"]) {
    const candidate = path.join("packages", area, rest);
    if (fs.existsSync(path.join(DIST, candidate))) return candidate;
  }
  const base = path.basename(rest);
  const hit = DIST_BY_NAME.get(base);
  if (hit) return path.relative(DIST, hit).split(path.sep).join("/");
  return null;
}

/** Specifier tương đối từ `fromDir` tới `dist/<rest>`. */
function specFrom(fromDir, rest) {
  let rel = path.relative(fromDir, path.join(DIST, rest)).split(path.sep).join("/");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return rel;
}

function fixFile(filePath) {
  const text = fs.readFileSync(filePath, "utf8");
  const fromDir = path.dirname(filePath);
  let out = text;
  const fixes = [];
  for (const { full, spec } of distImports(text)) {
    const rest = spec.replace(/^(?:\.\.\/)+dist\//, "");
    const resolved = resolveRest(rest);
    if (resolved === null) {
      fixes.push([full, null, `không tìm thấy dist/${rest}`]);
      continue;
    }
    const want = specFrom(fromDir, resolved);
    if (want === spec) continue;
    out = out.split(full).join(full.replace(spec, want));
    fixes.push([spec, want, ""]);
  }
  if (fixes.length === 0) return { changed: false, fixes };
  if (!checkOnly) fs.writeFileSync(filePath, out);
  return { changed: true, fixes };
}

function walkDir(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules") continue;
      walkDir(full, out);
    } else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const SCAN = ["tests", "scripts", "apps", "packages"].map((d) => path.join(ROOT, d));
let changed = 0;
const unresolved = [];
for (const dir of SCAN) {
  for (const file of walkDir(dir)) {
    const result = fixFile(file);
    if (result.changed) {
      changed += 1;
      console.log(`${checkOnly ? "CẦN SỬA" : "Fixed:"} ${path.relative(ROOT, file)}`);
      for (const [from, to, why] of result.fixes) {
        if (to === null) {
          console.log(`    ! ${from} — ${why}`);
          unresolved.push([path.relative(ROOT, file), from]);
        } else console.log(`    ${from}  →  ${to}`);
      }
    }
  }
}
console.log(`\n${changed} file cần sửa${unresolved.length ? `, ${unresolved.length} import không phân giải được` : ""}.`);
if (unresolved.length > 0) process.exitCode = 1;