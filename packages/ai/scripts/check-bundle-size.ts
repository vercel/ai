import { build } from 'esbuild';
import { writeFileSync, statSync } from 'fs';
import { join } from 'path';

// Both realtime transports add ~32 KiB to all exports; named probes guard tree shaking.
// experimental_streamSpeech and the bundled gateway speech client add ~6 KiB.
// Streaming image decoding also ships through the bundled Gateway image client.
// Shared provider credential redaction adds ~1.6 KiB to telemetry-enabled exports.
// Patched Zod adds ~36 KiB; public message schemas retain the classic API.
// Internal schemas use Mini, preserving the existing named-export budgets.
// The opt-in useChat message queue adds ~3 KiB.
// Bounded validation of malformed UI messages adds ~1.5 KiB.
// The experimental extract API adds ~5 KiB.
// The bundled Gateway extraction client adds ~4 KiB.
// Steering interrupts add ~3 KiB.
// Extraction telemetry adds ~2.5 KiB.
// The bundled Gateway Live model and continuous client-secret sessions add ~6 KiB.
// Per-call warning callbacks and prompt warnings in step warnings add ~1 KiB.
// The Gateway Tako Contents tool adds ~4 KiB.
// tokenUsage adds ~1 KiB to all exports (0 KiB to generateText/tool).
// Summary message compaction helpers add ~0.7 KiB to all exports (0 KiB to generateText/tool).
// Exchange grouping and splitMessages add ~2.3 KiB to all exports (0 KiB to generateText/tool).
// mapToolResults adds ~0.7 KiB to all exports (0 KiB to generateText/tool).
// validateModelMessages adds ~8.5 KiB to all exports (0 KiB to generateText/tool).
// Built dist/index.js probes guard pure-barrel chunk splitting (including 0 KiB Zod for zero-Zod exports).
// Splitting runtime validation from JSON Schema conversion adds ~0.85 KiB
// to all exports while removing ~38 KiB from DefaultChatTransport.
// Frozen global/sticky URL pattern handling in provider-utils pushed browser to ~696.01 KiB;
// bumped to the next 5 KiB step.
// Async client tool execution adds ~4 KiB to all exports.
const BROWSER_LIMIT = 705 * 1024;
const TOOL_LIMIT = 8 * 1024;

/*
 * Stopgap limit bump to accommodate the remaining `@vercel/oidc` v6.0.4 bundle
 * size overhead (~63 KiB in Node single-file bundles after dropping its bundled
 * `zod` copy of ~92 KiB, ~10.5 KiB in browser bundles). Monitor upstream
 * `@vercel/oidc` releases for further bundle size reductions and lower these
 * limits again when possible.
 */
// verifyGatewayWebhook and GatewayWebhookVerificationError add ~3 KiB to all exports (0 KiB to generateText/tool).
const NODE_LIMIT = 773 * 1024;
// Async execution retains concurrency slots across steps and handles cancellation.
// Gateway Live model and catalog entries pushed node generateText to ~380.13 KiB.
// Per-model-type Gateway fallbacks remove ~80 KiB from generateText.
const NODE_GENERATE_TEXT_LIMIT = 305 * 1024;
const BROWSER_GENERATE_TEXT_LIMIT = 235 * 1024;

interface BundleResult {
  size: number;
  path: string;
  condition: string;
  limit: number;
  zodBytes?: number;
  maxZodBytes?: number;
}

async function bundleForNode(
  entry?: 'generateText' | 'tool',
): Promise<BundleResult> {
  const label = entry == null ? 'node' : `node-${entry}`;
  const outfile = join(process.cwd(), 'dist-bundle-check', `${label}.js`);
  const metafile = join(
    process.cwd(),
    'dist-bundle-check',
    `${label}-meta.json`,
  );

  const result = await build({
    ...(entry == null
      ? { entryPoints: [join(process.cwd(), 'src', 'index.ts')] }
      : {
          stdin: {
            contents: `export { ${entry} } from './src/index';`,
            resolveDir: process.cwd(),
            loader: 'ts' as const,
          },
        }),
    bundle: true,
    platform: 'node',
    target: 'es2022',
    format: 'esm',
    outfile,
    metafile: true,
    minify: true,
    treeShaking: true,
    external: ['arktype', 'effect', '@valibot/to-json-schema'],
  });
  writeFileSync(metafile, JSON.stringify(result.metafile, null, 2));

  const size = statSync(outfile).size;
  return {
    size,
    path: outfile,
    condition: label,
    limit:
      entry === 'tool'
        ? TOOL_LIMIT
        : entry === 'generateText'
          ? NODE_GENERATE_TEXT_LIMIT
          : NODE_LIMIT,
  };
}

async function bundleForBrowser(
  entry?: 'generateText' | 'tool',
): Promise<BundleResult> {
  const label = entry == null ? 'browser' : `browser-${entry}`;
  const outfile = join(process.cwd(), 'dist-bundle-check', `${label}.js`);
  const metafile = join(
    process.cwd(),
    'dist-bundle-check',
    `${label}-meta.json`,
  );

  const result = await build({
    ...(entry == null
      ? { entryPoints: [join(process.cwd(), 'src', 'index.ts')] }
      : {
          stdin: {
            contents: `export { ${entry} } from './src/index';`,
            resolveDir: process.cwd(),
            loader: 'ts' as const,
          },
        }),
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    format: 'esm',
    outfile,
    metafile: true,
    minify: true,
    treeShaking: true,
    conditions: ['browser'],
    external: ['arktype', 'effect', '@valibot/to-json-schema'],
  });
  writeFileSync(metafile, JSON.stringify(result.metafile, null, 2));

  const size = statSync(outfile).size;
  return {
    size,
    path: outfile,
    condition: label,
    limit:
      entry === 'tool'
        ? TOOL_LIMIT
        : entry === 'generateText'
          ? BROWSER_GENERATE_TEXT_LIMIT
          : BROWSER_LIMIT,
  };
}

async function bundleDistForBrowser(
  entry:
    | 'wrapLanguageModel'
    | 'validateModelMessages'
    | 'createUIMessageStreamResponse'
    | 'DefaultChatTransport'
    | 'tool'
    | 'generateText'
    | 'embed'
    | 'ui:isToolUIPart'
    | 'ui:DefaultChatTransport'
    | 'ui:*',
  limit: number,
  maxZodBytes?: number,
): Promise<BundleResult> {
  const label = `dist-browser-${entry.replace(/[:*]/g, m => (m === '*' ? 'all' : '-'))}`;
  const outfile = join(process.cwd(), 'dist-bundle-check', `${label}.js`);
  const metafile = join(
    process.cwd(),
    'dist-bundle-check',
    `${label}-meta.json`,
  );

  const contents = entry.startsWith('ui:')
    ? entry === 'ui:*'
      ? `export * from './dist/ui/index.js';`
      : `export { ${entry.slice(3)} } from './dist/ui/index.js';`
    : `export { ${entry} } from './dist/index.js';`;

  const result = await build({
    stdin: {
      contents,
      resolveDir: process.cwd(),
      loader: 'js' as const,
    },
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    format: 'esm',
    outfile,
    metafile: true,
    minify: true,
    treeShaking: true,
    conditions: ['browser'],
    external: ['arktype', 'effect', '@valibot/to-json-schema'],
  });
  writeFileSync(metafile, JSON.stringify(result.metafile, null, 2));

  const output = Object.values(result.metafile.outputs)[0];
  let zodBytes = 0;
  for (const [file, info] of Object.entries(output.inputs)) {
    if (file.replace(/\\/g, '/').includes('/zod/')) {
      zodBytes += info.bytesInOutput;
    }
  }

  const size = statSync(outfile).size;
  return {
    size,
    path: outfile,
    condition: label,
    limit,
    zodBytes,
    maxZodBytes,
  };
}

function formatSize(bytes: number): string {
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function checkSize(result: BundleResult, limit: number): boolean {
  const sizePassed = result.size <= limit;
  const zodPassed =
    result.maxZodBytes == null || (result.zodBytes ?? 0) <= result.maxZodBytes;
  const passed = sizePassed && zodPassed;
  const status = passed ? '✅' : '❌';
  const percentage = ((result.size / limit) * 100).toFixed(1);
  const zodNote =
    result.maxZodBytes != null
      ? ` [zod: ${formatSize(result.zodBytes ?? 0)} / ${formatSize(result.maxZodBytes)}]`
      : '';

  console.log(
    `${status} ${result.condition.padEnd(44)} ${formatSize(result.size).padEnd(12)} (${percentage}% of ${formatSize(limit)} limit)${zodNote}`,
  );

  return passed;
}

async function main() {
  console.log('📦 Checking bundle sizes...\n');

  try {
    const results = await Promise.all([
      bundleForNode(),
      bundleForBrowser(),
      bundleForNode('generateText'),
      bundleForBrowser('generateText'),
      bundleForNode('tool'),
      bundleForBrowser('tool'),
      bundleDistForBrowser('wrapLanguageModel', 16 * 1024, 0),
      bundleDistForBrowser('validateModelMessages', 16 * 1024, 0),
      bundleDistForBrowser('createUIMessageStreamResponse', 8 * 1024, 0),
      bundleDistForBrowser('DefaultChatTransport', 60 * 1024, 36 * 1024),
      bundleDistForBrowser('ui:isToolUIPart', 4 * 1024, 0),
      bundleDistForBrowser('ui:DefaultChatTransport', 60 * 1024, 36 * 1024),
      bundleDistForBrowser('ui:*', 135 * 1024, 40 * 1024),
      bundleDistForBrowser('tool', TOOL_LIMIT, 0),
      bundleDistForBrowser('generateText', BROWSER_GENERATE_TEXT_LIMIT),
      bundleDistForBrowser('embed', 160 * 1024),
    ]);

    console.log('Bundle sizes:');
    const checks = results.map(result => checkSize(result, result.limit));

    console.log('\n---');

    console.log('📦 Bundle size check complete.');
    console.log(
      'Upload dist-bundle-check/*.json files to https://esbuild.github.io/analyze/ for detailed analysis.',
    );

    console.log('\n---');

    if (checks.every(Boolean)) {
      console.log('✅ All bundle size checks passed!');
      process.exit(0);
    } else {
      console.log('❌ Bundle size check failed!');
      console.log('\nTo fix this, either:');
      console.log('1. Reduce the bundle size by optimizing code');
      console.log(
        '2. Update the limit in packages/ai/scripts/check-bundle-size.ts',
      );
      process.exit(1);
    }
  } catch (error) {
    console.error('Error during bundle size check:', error);
    process.exit(1);
  }
}

main();
