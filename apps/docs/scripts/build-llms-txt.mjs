#!/usr/bin/env node
/**
 * Generates public/llms.txt the way the previous v4 site did: the raw MDX of
 * a fixed selection of pages, concatenated in path order.
 *
 * The selection is the previous site's, kept as is so the file stays the
 * same. It leaves out whole sections (for example the AI SDK Core
 * reference). Every page is available as Markdown at its own URL with `.md`
 * appended.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaultContentDir = resolve(appDir, "../../content");
const defaultOutFile = join(appDir, "public/llms.txt");

/** A file is left out when its content-relative path contains one of these. */
const excludedPaths = [
  "cookbook/01-next",
  "cookbook/05-node",
  "cookbook/15-api-servers/index",
  "cookbook/20-rsc",
  "docs/01-introduction",
  "docs/02-foundations",
  "docs/02-getting-started",
  "docs/02-guides",
  "docs/03-ai-sdk-core/index",
  "docs/04-ai-sdk-ui/index",
  "docs/04-ai-sdk-ui/50-stream-protocol",
  "docs/05-ai-sdk-rsc",
  "docs/06-advanced",
  "docs/07-reference/index",
  "docs/07-reference/01-ai-sdk-core",
  "docs/07-reference/02-ai-sdk-ui",
  "docs/07-reference/03-ai-sdk-rsc",
  "docs/07-reference/04-stream-helpers",
  "docs/07-reference/05-ai-sdk-errors/index",
  "docs/08-migration-guides",
  "docs/09-troubleshooting",
  "providers/01-ai-sdk-providers/index",
  "providers/02-openai-compatible-providers/01-custom-providers",
  "providers/02-openai-compatible-providers/40-baseten",
  "providers/03-community-providers",
  "providers/04-adapters",
  "providers/05-observability",
];

// Compare by code unit, not by locale, so the order does not depend on the
// machine that builds the site.
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** Every file below `dir`, depth-first, entries of a directory by name. */
const listFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith("."))
    .sort(byName)
    .flatMap((entry) =>
      entry.isDirectory()
        ? listFiles(join(dir, entry.name))
        : [join(dir, entry.name)]
    );

export const buildLlmsTxt = (contentDir) =>
  listFiles(contentDir)
    .filter((file) => {
      const path = relative(contentDir, file).split(sep).join("/");
      return !excludedPaths.some((excluded) => path.includes(excluded));
    })
    .map((file) => `${readFileSync(file, "utf8")}\n`)
    .join("");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const contentDir = resolve(process.argv[2] ?? defaultContentDir);
  const outFile = resolve(process.argv[3] ?? defaultOutFile);
  const llmsTxt = buildLlmsTxt(contentDir);
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, llmsTxt);
  console.log(
    `[llms-txt] wrote ${relative(appDir, outFile)} (${(llmsTxt.length / 1e3).toFixed(0)} kB)`
  );
}
