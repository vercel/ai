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
# their servers with pnpm, so mount the pnpm executable and store too.
store=$(pnpm store path)

exec vercel-ci-docker-run --rm --init --ipc=host --user root \
  --volume "$repo:$repo" \
  --volume "$store:$store:ro" \
  --volume "$npm_execpath:/usr/local/bin/pnpm:ro" \
  --workdir "$PWD" \
  --env CI \
  --env PORT \
  --env "PNPM_CONFIG_STORE_DIR=$store" \
  "mcr.microsoft.com/playwright:v$version" \
  "$repo/node_modules/.bin/playwright" test "$@"
