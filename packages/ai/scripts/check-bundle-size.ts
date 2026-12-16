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
// Built dist/index.js probes guard single-file tree-shaking (including 0 KiB Zod for zero-Zod exports).
// Lazy schema getters and pure IIFE wrappers add ~0.6 KiB to all exports while dropping ~104 KiB of Zod from unused dist exports.
const LIMIT = 696 * 1024;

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
        ? 8 * 1024
        : entry === 'generateText'
          ? 310 * 1024
          : LIMIT,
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
        ? 8 * 1024
        : entry === 'generateText'
          ? 298 * 1024
          : LIMIT,
  };
}

async function bundleDistForBrowser(
  entry: 'wrapLanguageModel' | 'createUIMessageStreamResponse' | 'generateText',
  limit: number,
  maxZodBytes?: number,
): Promise<BundleResult> {
  const label = `dist-browser-${entry}`;
  const outfile = join(process.cwd(), 'dist-bundle-check', `${label}.js`);
  const metafile = join(
    process.cwd(),
    'dist-bundle-check',
    `${label}-meta.json`,
  );

  const result = await build({
    stdin: {
      contents: `export { ${entry} } from './dist/index.js';`,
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
    if (file.includes('/zod/')) {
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
    `${status} ${result.condition.padEnd(36)} ${formatSize(result.size).padEnd(12)} (${percentage}% of ${formatSize(limit)} limit)${zodNote}`,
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
      bundleDistForBrowser('wrapLanguageModel', 20 * 1024, 0),
      bundleDistForBrowser('createUIMessageStreamResponse', 14 * 1024, 0),
      bundleDistForBrowser('generateText', 306 * 1024),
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
