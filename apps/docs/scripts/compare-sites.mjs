#!/usr/bin/env node
/**
 * Compares two deployments of the AI SDK 4 documentation, URL by URL: the
 * site the domain serves now (the baseline) and a deployment of this app
 * (the candidate). Run it before moving v4.ai-sdk.dev to a new deployment:
 *
 *   node scripts/compare-sites.mjs https://v4.ai-sdk.dev http://localhost:3000
 *   node scripts/compare-sites.mjs https://v4.ai-sdk.dev https://<deployment-url> \
 *     --header 'x-vercel-protection-bypass: <secret>'
 *
 * For every content page and every redirect of the previous site it compares
 * the status and the redirect destination, and for pages also the title,
 * description, and canonical URL. It exits with 1 when something differs
 * that `expectedDifferences` below does not list.
 *
 * It does not compare page bodies: the two sites render the same content
 * with different markup.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const contentDir = resolve(appDir, "../../content");

const args = process.argv.slice(2);
const origins = args.filter((arg, index) => !arg.startsWith("--") && args[index - 1] !== "--header");
const headers = Object.fromEntries(
  args.flatMap((arg, index) => {
    if (arg !== "--header") return [];
    const [name, ...value] = (args[index + 1] ?? "").split(":");
    return [[name.trim(), value.join(":").trim()]];
  })
);

if (origins.length !== 2) {
  console.error(
    "Usage: node scripts/compare-sites.mjs <baseline-origin> <candidate-origin> [--header 'name: value']"
  );
  process.exit(2);
}
const [baseline, candidate] = origins.map((origin) => origin.replace(/\/$/, ""));

/**
 * Where this app intentionally differs from the previous v4 site, as
 * `[path, baseline, candidate]`. The README explains each.
 */
const expectedDifferences = [
  ["/", "200", "307 /docs/introduction"],
  ["/getting-started", "200", "307 /docs/getting-started"],
  ["/showcase", "200", "307 https://ai-sdk.dev/showcase"],
  ["/docs/foundations", "200", "308 /docs/foundations/overview"],
  ["/docs/ai-sdk-core", "200", "308 /docs/ai-sdk-core/overview"],
  ["/docs/ai-sdk-ui", "200", "308 /docs/ai-sdk-ui/overview"],
  ["/docs/ai-sdk-rsc", "200", "308 /docs/ai-sdk-rsc/overview"],
  // Only when the candidate runs with `next start`, which drops the trailing
  // slash. A deployment on Vercel returns the same destination as the
  // previous site.
  ["/playground", "308 https://ai-sdk.dev/playground/", "308 https://ai-sdk.dev/playground"],
];

/**
 * Files whose bodies differ because this branch's `content/` has changes
 * the previous site never deployed (three OpenAI model rows).
 */
const expectedBodyDifferences = ["/llms.txt"];

const stripPrefix = (segment) => segment.replace(/^\d+-/, "");

/** The URL of every content file: `NN-` prefixes stripped, `index` is the folder. */
const contentPaths = (dir, segments = []) =>
  readdirSync(dir)
    .filter((name) => !name.startsWith("."))
    .flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        return contentPaths(path, [...segments, stripPrefix(name)]);
      }
      if (!name.endsWith(".mdx")) return [];
      const slug = name === "index.mdx" ? [] : [stripPrefix(name.replace(/\.mdx$/, ""))];
      return [`/${[...segments, ...slug].join("/")}`];
    });

const { archivedRedirects } = await import(
  `data:text/javascript;base64,${Buffer.from(
    stripTypeScriptTypes(readFileSync(join(appDir, "lib/redirects.ts"), "utf8"))
  ).toString("base64")}`
);

const paths = [
  ...new Set([
    "/",
    "/docs",
    "/providers",
    "/cookbook",
    "/getting-started",
    "/showcase",
    "/robots.txt",
    "/llms.txt",
    "/this-page-does-not-exist",
    ...contentPaths(contentDir),
    // Sources with parameters or spaces cannot be requested as written.
    ...archivedRedirects.map((redirect) => redirect.source).filter((source) => !/[:(* ]/.test(source)),
  ]),
];

const metaOf = (html, pattern) =>
  html
    .match(pattern)?.[1]
    ?.replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

const fetchPath = async (origin, path, extraHeaders) => {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(origin + path, { redirect: "manual", headers: extraHeaders });
      const body = await response.text();
      const location = response.headers.get("location");
      const destination = location ? new URL(location, origin).toString().replace(origin, "") : "";
      const result = { outcome: `${response.status} ${destination}`.trim() };
      if (response.status === 200 && /html/.test(response.headers.get("content-type") ?? "")) {
        result.title = metaOf(body, /<title>(.*?)<\/title>/);
        result.description = metaOf(body, /<meta name="description" content="([^"]*)"/);
        result.canonical = metaOf(body, /<link rel="canonical" href="([^"]*)"/);
      } else if (response.status === 200) {
        result.body = body;
      }
      return result;
    } catch (error) {
      if (attempt === 2) return { outcome: `error: ${error.message}` };
      await new Promise((done) => setTimeout(done, 1000));
    }
  }
};

const results = [];
const queue = [...paths];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
      const [before, after] = await Promise.all([
        fetchPath(baseline, path, {}),
        fetchPath(candidate, path, headers),
      ]);
      results.push({ path, before, after });
    }
  })
);

const expected = [];
const unexpected = [];
let identical = 0;

for (const { path, before, after } of results.sort((a, b) => a.path.localeCompare(b.path))) {
  const differences = [];
  if (before.outcome !== after.outcome) {
    differences.push(`status: ${before.outcome} -> ${after.outcome}`);
  } else {
    for (const field of ["title", "description", "canonical", "body"]) {
      if (before[field] !== after[field]) {
        differences.push(
          field === "body"
            ? `body: ${before.body.length} -> ${after.body.length} bytes`
            : `${field}: ${before[field]} -> ${after[field]}`
        );
      }
    }
  }

  if (differences.length === 0) {
    identical++;
  } else if (
    expectedDifferences.some(
      ([expectedPath, from, to]) =>
        expectedPath === path && from === before.outcome && to === after.outcome
    ) ||
    (expectedBodyDifferences.includes(path) &&
      differences.every((difference) => difference.startsWith("body:")))
  ) {
    expected.push({ path, differences });
  } else {
    unexpected.push({ path, differences });
  }
}

const print = (title, entries) => {
  console.log(`\n${title}: ${entries.length}`);
  for (const { path, differences } of entries) {
    console.log(`  ${path}`);
    for (const difference of differences) console.log(`    ${difference}`);
  }
};

console.log(`Compared ${results.length} URLs: ${baseline} -> ${candidate}`);
console.log(`Identical: ${identical}`);
print("Expected differences", expected);
print("Unexpected differences", unexpected);

process.exit(unexpected.length === 0 ? 0 : 1);
