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

# Turbo already built the packages (including the DevTools client). Mount them
# alongside node_modules so the test servers and Chromium can share localhost.
exec vercel-ci-docker-run --rm --init --ipc=host --user root \
  --volume "$repo:$repo" \
  --workdir "$PWD" \
  --env CI \
  --env PORT \
  "mcr.microsoft.com/playwright:v$version" \
  "$repo/node_modules/.bin/playwright" test "$@"
