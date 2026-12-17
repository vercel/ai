import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import next from 'next';
import ts from 'typescript';
import webpack from 'webpack';

// This file is copied into the isolated consumer so dependencies resolve there.
const consumer = dirname(fileURLToPath(import.meta.url));
const schemas = { schemas: ['zod3', 'zod4'], messages: 1, rejected: true };

test('the packed Gateway entry isolates the optional model catalog', async () => {
  const entry = new URL(import.meta.resolve('@ai-sdk/gateway'));
  const source = ts.createSourceFile(
    entry.pathname,
    await readFile(entry, 'utf8'),
    ts.ScriptTarget.Latest,
  );
  for (const statement of source.statements) {
    assert(
      ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement),
      'Keep runtime code out of the Gateway entry so Turbopack can follow individual re-exports.',
    );
  }
  const { metafile } = await build({
    entryPoints: ['gateway-provider.js', 'gateway-realtime-auth.js'].map(file =>
      fileURLToPath(new URL(file, entry)),
    ),
    bundle: true,
    packages: 'external',
    metafile: true,
    outdir: 'out',
    write: false,
  });
  for (const input of Object.keys(metafile.inputs)) {
    assert.doesNotMatch(input, /gateway-model-catalog/);
  }

  const { gatewayModelCapabilities } = await import('@ai-sdk/gateway');
  assert.equal(typeof gatewayModelCapabilities, 'function');
});

test('the packed ai entry is a pure barrel and drops Zod for zero-Zod exports', async () => {
  const entry = new URL(import.meta.resolve('ai'));
  const source = ts.createSourceFile(
    entry.pathname,
    await readFile(entry, 'utf8'),
    ts.ScriptTarget.Latest,
  );
  for (const statement of source.statements) {
    assert(
      ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement),
      'Keep runtime code out of the ai root entry so Turbopack and other bundlers can tree-shake unused chunks.',
    );
    if (ts.isImportDeclaration(statement)) {
      assert(
        statement.importClause != null,
        'Avoid bare side-effect imports in the ai root entry.',
      );
    }
  }

  for (const exportName of [
    'wrapLanguageModel',
    'validateModelMessages',
    'createUIMessageStreamResponse',
    'tool',
  ]) {
    const result = await build({
      absWorkingDir: consumer,
      stdin: {
        contents: `export { ${exportName} } from 'ai';`,
        resolveDir: consumer,
        loader: 'js',
      },
      bundle: true,
      platform: 'browser',
      format: 'esm',
      target: 'es2022',
      minify: true,
      treeShaking: true,
      metafile: true,
      write: false,
      conditions: ['browser'],
      external: ['arktype', 'effect', '@valibot/to-json-schema'],
    });
    const output = Object.values(result.metafile.outputs)[0];
    const zodInputs = Object.entries(output.inputs).filter(
      ([file, info]) =>
        file.replace(/\\/g, '/').includes('/zod/') && info.bytesInOutput > 0,
    );
    assert.deepEqual(
      zodInputs,
      [],
      `Expected ${exportName} from packed 'ai' to bundle 0 bytes of Zod.`,
    );
  }

  // DefaultChatTransport must not retain classic Zod schema classes.
  const chatResult = await build({
    absWorkingDir: consumer,
    stdin: {
      contents: `export { DefaultChatTransport } from 'ai';`,
      resolveDir: consumer,
      loader: 'js',
    },
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    minify: true,
    treeShaking: true,
    metafile: true,
    write: false,
    conditions: ['browser'],
    external: ['arktype', 'effect', '@valibot/to-json-schema'],
  });
  // DefaultChatTransport must not retain classic Zod schema classes or
  // JSON Schema converters (to-json-schema / json-schema-processors).
  const chatOutput = Object.values(chatResult.metafile.outputs)[0];
  const disallowedChatInputs = Object.entries(chatOutput.inputs).filter(
    ([file, info]) => {
      if (info.bytesInOutput <= 0) return false;
      const normalized = file.replace(/\\/g, '/');
      return (
        normalized.includes('/v4/classic/schemas.js') ||
        normalized.includes('/v4/core/to-json-schema.js') ||
        normalized.includes('/v4/core/json-schema-processors.js')
      );
    },
  );
  assert.deepEqual(
    disallowedChatInputs,
    [],
    `Expected DefaultChatTransport from packed 'ai' to exclude classic Zod schemas and JSON Schema converters.`,
  );

  // Verify the packed ai/ui subpath is a pure barrel and excludes gateway,
  // oidc, core, classic Zod schemas, and JSON Schema converters.
  const uiEntry = new URL(import.meta.resolve('ai/ui'));
  const uiSource = ts.createSourceFile(
    uiEntry.pathname,
    await readFile(uiEntry, 'utf8'),
    ts.ScriptTarget.Latest,
  );
  for (const statement of uiSource.statements) {
    assert(
      ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement),
      'Keep runtime code out of the ai/ui entry so bundlers can tree-shake unused chunks.',
    );
    if (ts.isImportDeclaration(statement)) {
      assert(
        statement.importClause != null,
        'Avoid bare side-effect imports in the ai/ui entry.',
      );
    }
  }

  const uiGuardResult = await build({
    absWorkingDir: consumer,
    stdin: {
      contents: `export { isToolUIPart, getToolName } from 'ai/ui';`,
      resolveDir: consumer,
      loader: 'js',
    },
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    minify: true,
    treeShaking: true,
    metafile: true,
    write: false,
    conditions: ['browser'],
    external: ['arktype', 'effect', '@valibot/to-json-schema'],
  });
  const uiGuardOutput = Object.values(uiGuardResult.metafile.outputs)[0];
  const uiGuardZodInputs = Object.entries(uiGuardOutput.inputs).filter(
    ([file, info]) =>
      file.replace(/\\/g, '/').includes('/zod/') && info.bytesInOutput > 0,
  );
  assert.deepEqual(
    uiGuardZodInputs,
    [],
    `Expected UI message guards from packed 'ai/ui' to bundle 0 bytes of Zod.`,
  );

  const uiAllResult = await build({
    absWorkingDir: consumer,
    stdin: {
      contents: `export * from 'ai/ui';`,
      resolveDir: consumer,
      loader: 'js',
    },
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    minify: true,
    treeShaking: true,
    metafile: true,
    write: false,
    conditions: ['browser'],
    external: ['arktype', 'effect', '@valibot/to-json-schema'],
  });
  const uiAllOutput = Object.values(uiAllResult.metafile.outputs)[0];
  const disallowedUiInputs = Object.entries(uiAllOutput.inputs).filter(
    ([file, info]) => {
      if (info.bytesInOutput <= 0) return false;
      const normalized = file.replace(/\\/g, '/');
      return (
        normalized.includes('/@ai-sdk/gateway/') ||
        normalized.includes('/@vercel/oidc/') ||
        /\/ai\/dist\/(core|realtime|classic-schemas)-/.test(normalized) ||
        normalized.includes('/v4/classic/schemas.js') ||
        normalized.includes('/v4/core/to-json-schema.js') ||
        normalized.includes('/v4/core/json-schema-processors.js')
      );
    },
  );
  assert.deepEqual(
    disallowedUiInputs,
    [],
    `Expected packed 'ai/ui' to exclude gateway, oidc, core/realtime chunks, classic Zod schemas, and JSON Schema converters.`,
  );

  // Recursively verify packed ai .d.ts files do not leak zod/v4/mini,
  // zod/v4/core, or unused classic Zod factory imports.
  const distDir = dirname(fileURLToPath(entry));
  async function collectDts(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    const files = [];
    for (const e of entries) {
      const fullPath = join(dir, e.name);
      if (e.isDirectory()) {
        files.push(...(await collectDts(fullPath)));
      } else if (e.name.endsWith('.d.ts')) {
        files.push(fullPath);
      }
    }
    return files;
  }
  const dtsFiles = await collectDts(distDir);
  assert(dtsFiles.length > 0);
  for (const file of dtsFiles) {
    const content = await readFile(file, 'utf8');
    const zodImports =
      content.match(/^import[^\n]*["']zod(?:\/[^"']*)?["'][^\n]*/gm) ?? [];
    for (const line of zodImports) {
      assert(!line.includes('zod/v4/mini'), `Leaked zod/v4/mini in ${file}`);
      assert(!line.includes('zod/v4/core'), `Leaked zod/v4/core in ${file}`);
      assert.match(
        line,
        /^import\s+(?:type\s+)?\{\s*ZodType\s*\}\s+from\s+["']zod\/v4["'];?$/,
        `Unexpected zod import in ${file}: ${line}`,
      );
    }
  }
});

test('DefaultChatTransport initializes in a webpack development bundle', async () => {
  // Import just this transport: other imports can mask chunk evaluation cycles.
  const filename = 'chat-transport.cjs';
  const stats = await promisify(webpack)({
    context: consumer,
    mode: 'development',
    target: 'node',
    entry: './lib/check-chat-transport.mjs',
    output: { path: consumer, filename, library: { type: 'commonjs2' } },
  });
  assert(!stats.hasErrors(), stats.toString({ all: false, errors: true }));

  const { default: bundle } = await import(
    pathToFileURL(join(consumer, filename)).href
  );
  assert.equal(typeof bundle.transport.sendMessages, 'function');
});

test(
  'Next.js production server validates schemas and generates and streams through a provider',
  {
    timeout: 30_000,
  },
  async t => {
    const app = next({ dev: false, dir: consumer });
    const server = createServer(app.getRequestHandler());
    t.after(async () => {
      try {
        server.closeAllConnections();
        if (server.listening) {
          await new Promise((resolve, reject) => {
            server.close(error => (error ? reject(error) : resolve()));
          });
        }
      } finally {
        await app.close();
      }
    });

    await app.prepare();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/check`,
      {
        signal: t.signal,
      },
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      schemas,
      generated: 'generated',
      streamed: 'streamed',
    });
  },
);

test(
  'browser-targeted production bundle initializes and validates schemas in Node',
  {
    timeout: 30_000,
  },
  async () => {
    const outfile = join(consumer, 'browser-check.mjs');
    const result = await build({
      absWorkingDir: consumer,
      entryPoints: ['lib/check-schemas.ts'],
      outfile,
      bundle: true,
      platform: 'browser',
      format: 'esm',
      target: 'es2022',
      minify: true,
      treeShaking: true,
      metafile: true,
    });
    // The smoke test must execute the bundled SDK, with no runtime fallback to
    // node_modules or Node built-ins. These schema checks do not need DOM APIs.
    assert.deepEqual(
      Object.values(result.metafile.outputs).flatMap(output => output.imports),
      [],
    );
    const { checkSchemas } = await import(pathToFileURL(outfile).href);
    assert.deepEqual(await checkSchemas(), schemas);
  },
);
