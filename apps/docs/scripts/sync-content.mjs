#!/usr/bin/env node
/**
 * Syncs and transforms docs content into apps/docs/content/.
 *
 * The source is this branch's `content/` directory (`../../content`): the
 * archive serves the one AI SDK version whose release branch it lives on.
 *
 * Transforms (content authored with `NN-` ordering prefixes -> fumadocs):
 *   1. Strips `NN-` numeric prefixes from every path segment.
 *   2. Generates a meta.json per directory, ordered by the original numeric
 *      prefixes. Folders whose index.mdx frontmatter has `collapsed: true`
 *      get `defaultOpen: false`.
 *   3. Strips the first in-body `# H1` (geistdocs renders the frontmatter
 *      title as the page heading).
 *   4. Rewrites code-fence meta: `filename="x"` -> `title="x"` and
 *      `highlight="1,3-5"` -> `{1,3-5}` (transformerMetaHighlight).
 */

import { existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transformDir } from "./sync-content-utils.mjs";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = resolve(appDir, "../../content");
const outRoot = join(appDir, "content");

/** Content families to sync. */
const families = ["docs", "providers", "cookbook"];

const log = (msg) => console.log(`[sync-content] ${msg}`);

// Start clean: a page deleted upstream must not survive in the output.
rmSync(outRoot, { recursive: true, force: true });

for (const family of families) {
  const srcDir = join(sourceRoot, family);
  if (!existsSync(srcDir)) {
    throw new Error(`no content at ${srcDir}`);
  }
  transformDir(srcDir, join(outRoot, family));
  log(`transformed ${family}`);
}

log("done");
