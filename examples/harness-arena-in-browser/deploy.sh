#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

pnpm --dir "$REPO_ROOT" exec turbo build --filter="harness-arena-in-browser^..."
vc build --prod --standalone --cwd "$SCRIPT_DIR"
vc deploy --prebuilt --prod --archive=tgz --cwd "$SCRIPT_DIR" "$@"
