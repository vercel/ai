#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

pnpm --dir "$REPO_ROOT" exec turbo build --filter="harness-arena^..."
vc build --prod --standalone --cwd "$SCRIPT_DIR"

# `vc build --standalone` on macOS bundles `@libfx/libfx-darwin-*` instead of
# the Linux native addon, causing `libfx` to fall back to `fx-core.wasm` on
# Vercel Functions. Inject the matching Linux native addon for each built
# function's target architecture and strip the unused darwin binary.
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

node - "$SCRIPT_DIR/.vercel/output/functions" "$TMP_DIR" <<'EOF'
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const [functionsDir, tmpDir] = process.argv.slice(2);
const extractedCache = new Map();

function findFuncDirs(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.name.endsWith('.func')) {
      acc.push(full);
    } else {
      findFuncDirs(full, acc);
    }
  }
  return acc;
}

function getLinuxAddonDir(pkgName, version) {
  const key = `${pkgName}@${version}`;
  if (extractedCache.has(key)) return extractedCache.get(key);

  const packOut = execFileSync('npm', ['pack', '--silent', key], {
    cwd: tmpDir,
    encoding: 'utf8',
  }).trim();
  const tarball = path.join(tmpDir, packOut.split('\n').pop().trim());
  const dest = path.join(tmpDir, key.replace(/[/@]/g, '_'));
  fs.mkdirSync(dest, { recursive: true });
  execFileSync('tar', ['-xzf', tarball, '-C', dest, '--strip-components=1']);
  extractedCache.set(key, dest);
  return dest;
}

for (const funcDir of findFuncDirs(functionsDir)) {
  const configPath = path.join(funcDir, '.vc-config.json');
  const pnpmDir = path.join(funcDir, 'node_modules', '.pnpm');
  if (!fs.existsSync(configPath) || !fs.existsSync(pnpmDir)) continue;

  const vcConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const linuxPkg =
    vcConfig.architecture === 'x86_64'
      ? '@libfx/libfx-linux-x64-gnu'
      : '@libfx/libfx-linux-arm64-gnu';
  const linuxPkgShort = linuxPkg.slice('@libfx/'.length);

  for (const entry of fs.readdirSync(pnpmDir)) {
    if (entry.startsWith('@libfx+libfx-darwin-')) {
      fs.rmSync(path.join(pnpmDir, entry), { recursive: true, force: true });
      continue;
    }
    if (!entry.startsWith('libfx@')) continue;

    const libfxNodeModules = path.join(pnpmDir, entry, 'node_modules');
    const pkgJsonPath = path.join(libfxNodeModules, 'libfx', 'package.json');
    if (!fs.existsSync(pkgJsonPath)) continue;

    const { version } = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    const scopeDir = path.join(libfxNodeModules, '@libfx');
    fs.mkdirSync(scopeDir, { recursive: true });

    for (const existing of fs.readdirSync(scopeDir)) {
      if (existing.startsWith('libfx-darwin-')) {
        fs.rmSync(path.join(scopeDir, existing), {
          recursive: true,
          force: true,
        });
      }
    }

    const targetDir = path.join(scopeDir, linuxPkgShort);
    if (!fs.existsSync(targetDir)) {
      const sourceDir = getLinuxAddonDir(linuxPkg, version);
      fs.cpSync(sourceDir, targetDir, { recursive: true });
      console.log(
        `Injected ${linuxPkg}@${version} into ${path.relative(functionsDir, funcDir)}`,
      );
    }
  }
}
EOF

vc deploy --prebuilt --prod --archive=tgz --cwd "$SCRIPT_DIR" "$@"
