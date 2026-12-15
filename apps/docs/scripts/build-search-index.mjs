#!/usr/bin/env node
/**
 * Builds the search index data for /api/search into apps/docs/.search-index/.
 *
 * The search route only needs each page's frontmatter and search sections.
 * Importing them from the compiled MDX would load every rendered page on the
 * first search of each function instance, so this script extracts the same
 * data ahead of the build, into one small module.
 *
 * Run it after `fumadocs-mdx`: collections, schemas, and MDX options are read
 * from the config that command compiles to `.source/source.config.mjs`, so the
 * index is built from the same definitions as the site.
 *
 * `build:site` always runs it, so every deployment searches the index. That
 * includes the deployment that serves the archive: it is a branch deployment,
 * which Vercel builds as a preview. `next dev` searches the compiled pages
 * instead (see lib/geistdocs/search-sources.ts).
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  isMainThread,
  parentPort,
  Worker,
  workerData,
} from 'node:worker_threads';
import { applyMdxPreset, remarkInclude } from 'fumadocs-mdx/config';
import {
  collectSearchFiles,
  createStructureExtractor,
  renderSearchIndexModule,
} from './search-index-utils.mjs';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(appDir, '.search-index');
const log = message => console.log(`[search-index] ${message}`);

const { default: globalConfig = {}, ...collections } = await import(
  pathToFileURL(join(appDir, '.source/source.config.mjs')).href
);

/** Reads one collection. Runs in a worker: parsing MDX is CPU-bound. */
const collectCollection = async name => {
  const collection = collections[name];

  // Mirrors how fumadocs-mdx resolves the MDX options of a page in the bundler.
  const presetOptions =
    typeof globalConfig.mdxOptions === 'function'
      ? await globalConfig.mdxOptions()
      : globalConfig.mdxOptions;
  const mdxOptions = await applyMdxPreset({
    ...presetOptions,
    // Image dimensions are not search data, and resolving them for remote
    // images would make this script depend on the network.
    remarkImageOptions: false,
  })('bundler');

  return collectSearchFiles({
    cwd: appDir,
    dir: collection.dir,
    docsSchema: collection.docs.schema,
    metaSchema: collection.meta.schema,
    extractStructure: createStructureExtractor({
      ...mdxOptions,
      remarkPlugins: [remarkInclude, ...(mdxOptions.remarkPlugins ?? [])],
    }),
  });
};

const collectInWorker = name =>
  new Promise((resolvePromise, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: name });
    worker.once('message', resolvePromise);
    worker.once('error', reject);
    worker.once('exit', code => {
      if (code !== 0) {
        reject(new Error(`Search index worker for "${name}" exited (${code}).`));
      }
    });
  });

/** `content/docs` -> `docs` */
const parseCollectionDir = (name, dir) => {
  const match = /^content\/([a-z]+)$/.exec(dir);
  if (!match) {
    throw new Error(
      `Collection "${name}" has an unexpected directory "${dir}"; expected content/<family>.`,
    );
  }
  return match[1];
};

if (isMainThread) {
  const start = performance.now();

  for (const [name, collection] of Object.entries(collections)) {
    if (collection?.type !== 'docs') {
      throw new Error(`Collection "${name}" is not a docs collection.`);
    }
    if (collection.docs.mdxOptions) {
      // Every collection is read with the global MDX options.
      throw new Error(
        `Collection "${name}" overrides mdxOptions, which the search index does not support.`,
      );
    }
  }

  const pending = Object.keys(collections);
  const filesByCollection = new Map();
  await Promise.all(
    Array.from(
      { length: Math.min(pending.length, availableParallelism()) },
      async () => {
        for (let name = pending.shift(); name; name = pending.shift()) {
          filesByCollection.set(name, await collectInWorker(name));
        }
      },
    ),
  );

  // Assemble in the config's order so the output is deterministic.
  const index = {};
  for (const [name, collection] of Object.entries(collections)) {
    index[parseCollectionDir(name, collection.dir)] =
      filesByCollection.get(name);
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const module = renderSearchIndexModule(index);
  writeFileSync(join(outDir, 'index.ts'), module);
  const pages = Object.values(index)
    .flat()
    .filter(file => file.type === 'page').length;
  log(`${pages} pages, ${(module.length / 1e6).toFixed(1)} MB`);

  log(`done in ${((performance.now() - start) / 1000).toFixed(1)}s`);
} else {
  parentPort.postMessage(await collectCollection(workerData));
}
