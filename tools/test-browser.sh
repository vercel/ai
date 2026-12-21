#!/bin/sh
set -eu

if ! command -v vercel-ci-docker-run >/dev/null 2>&1; then
  playwright install ${CI:+--with-deps} chromium
  exec pnpm test:e2e "$@"
fi

# Match the image's browsers to the Playwright version installed in the workspace.
version=$(node --input-type=module -e '
  import pkg from "@playwright/test/package.json" with { type: "json" };
  console.log(pkg.version);
')
repo=$(git rev-parse --show-toplevel)

# Reuse Turbo's build outputs and node_modules. Both Playwright configs start
# their servers with pnpm, so mount the pnpm executable running this script too.
# With pnpm's global virtual store, node_modules symlinks target a directory
# outside the repository, so mount it at the same path inside the container.
virtual_store_dir=$(node --input-type=module -e '
  import { readFileSync } from "node:fs";
  import { isAbsolute, join, relative, resolve } from "node:path";
  const repo = process.argv[1];
  const modules = JSON.parse(
    readFileSync(join(repo, "node_modules/.modules.yaml"), "utf8"),
  );
  if (modules.virtualStoreDir) {
    const dir = resolve(repo, "node_modules", modules.virtualStoreDir);
    const rel = relative(repo, dir);
    if (rel.startsWith("..") || isAbsolute(rel)) {
      console.log(dir);
    }
  }
' "$repo")

if [ -n "$virtual_store_dir" ]; then
  exec vercel-ci-docker-run --rm --init --ipc=host --user root \
    --volume "$repo:$repo" \
    --volume "$virtual_store_dir:$virtual_store_dir:ro" \
    --volume "$npm_execpath:/usr/local/bin/pnpm:ro" \
    --workdir "$PWD" \
    --env CI \
    --env PORT \
    --env pnpm_config_verify_deps_before_run=false \
    "mcr.microsoft.com/playwright:v$version" \
    "$repo/node_modules/.bin/playwright" test "$@"
fi

exec vercel-ci-docker-run --rm --init --ipc=host --user root \
  --volume "$repo:$repo" \
  --volume "$npm_execpath:/usr/local/bin/pnpm:ro" \
  --workdir "$PWD" \
  --env CI \
  --env PORT \
  "mcr.microsoft.com/playwright:v$version" \
  "$repo/node_modules/.bin/playwright" test "$@"
