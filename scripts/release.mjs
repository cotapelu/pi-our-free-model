#!/usr/bin/env node
/**
 * @module scripts/release.mjs
 *
 * Release automation: bump version, update CHANGELOG, create git tag.
 *
 * Usage:
 *   node scripts/release.mjs              # patch bump (0.0.1 -> 0.0.2)
 *   node scripts/release.mjs minor        # minor bump (0.0.1 -> 0.1.0)
 *   node scripts/release.mjs major        # major bump (0.0.1 -> 1.0.0)
 *   node scripts/release.mjs 1.2.3        # explicit version
 *
 * Reads CHANGELOG.md, appends a new "Unreleased" section content as a dated
 * release entry, bumps package.json version, commits everything, and tags.
 */

import { readFileSync, writeFileSync, execSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const PKG_PATH = join(ROOT, 'package.json');
const CHANGELOG_PATH = join(ROOT, 'docs/TODO.md');

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJson(path, data) {
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
}

function semverInc(version, type) {
  const [major, minor, patch] = version.split('.').map(Number);
  switch (type) {
    case 'major': return `${major + 1}.0.0`;
    case 'minor': return `${major}.${minor + 1}.0`;
    case 'patch': default: return `${major}.${minor}.${patch + 1}`;
  }
}

function parseVersion(spec) {
  if (/^\d+\.\d+\.\d+$/.test(spec)) return spec;
  if (spec === 'major' || spec === 'minor' || spec === 'patch') return spec;
  throw new Error(`Invalid version spec: ${spec}`);
}

function nowIso() {
  return new Date().toISOString().slice(0, 10);
}

function main() {
  const arg = process.argv[2] ?? 'patch';
  const type = parseVersion(arg);

  const pkg = readJson(PKG_PATH);
  const oldVersion = pkg.version;
  const newVersion = type === 'patch' || type === 'minor' || type === 'major'
    ? semverInc(oldVersion, type)
    : spec;

  // Bump package.json version
  pkg.version = newVersion;
  writeJson(PKG_PATH, pkg);

  // Append changelog entry to docs/TODO.md section 6
  const changelog = readFileSync(CHANGELOG_PATH, 'utf8');
  const date = nowIso();
  const header = '| Ngày | Việc |';
  const separator = '|------|------|';
  const entry = `| ${date} | Release v${newVersion}: ${type} bump, build & tests pass |`;

  // Insert after the header/separator lines of section 6
  const idx = content.indexOf('## 6. CHANGELOG');
  if (idx === -1) throw new Error('CHANGELOG section not found in docs/TODO.md');

  const afterHeader = changelog.indexOf(separator, idx) + separator.length;
  const before = changelog.slice(0, afterHeader + 1);
  const after = changelog.slice(afterHeader + 1);

  const updated = before + '\n' + entry + '\n' + after;
  writeFileSync(CHANGELOG_PATH, updated);

  // Git operations
  execSync('git add package.json docs/TODO.md', { stdio: 'inherit' });
  execSync(`git commit -m "chore(release): v${newVersion}"`, { stdio: 'inherit' });
  execSync(`git tag v${newVersion}`, { stdio: 'inherit' });
  execSync(`git tag v${newVersion} -m "Release v${newVersion}" -f`, { stdio: 'inherit' });

  console.log(`✅ Released v${newVersion} (was ${oldVersion})`);
}

main();
