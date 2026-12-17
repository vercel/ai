import { build, type BuildOptions, type Metafile } from 'esbuild';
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
const LIMIT = 695 * 1024;

// Single-file builds inline @vercel/oidc 6, including CLI refresh on Node.
// Allow its measured growth only there; keep the original startup budgets.
const NODE_OIDC_GROWTH = 157 * 1024;
const BROWSER_OIDC_GROWTH = 8 * 1024;

interface BundleResult {
  size: number;
  condition: string;
  limit: number;
}

function initialSize({ outputs }: Metafile, entry: string): number {
  // Follow static imports transitively, counting shared chunks only once.
  const paths = new Set([entry]);
  let size = 0;
  for (const path of paths) {
    const output = outputs[path];
    size += output.bytes;
    for (const dependency of output.imports) {
      if (!dependency.external && dependency.kind !== 'dynamic-import') {
        paths.add(dependency.path);
      }
    }
  }
  return size;
}

async function bundle(
  platform: 'node' | 'browser',
  entry: 'all' | 'generateText' | 'tool',
  limit: number,
  singleFileGrowth = 0,
): Promise<BundleResult[]> {
  const label = entry === 'all' ? platform : `${platform}-${entry}`;
  const outdir = 'dist-bundle-check';
  const outfile = `${outdir}/${label}.js`;
  const options = {
    ...(entry === 'all'
      ? { entryPoints: [join(process.cwd(), 'src', 'index.ts')] }
      : {
          stdin: {
            contents: `export { ${entry} } from './src/index';`,
            resolveDir: process.cwd(),
            loader: 'ts' as const,
          },
        }),
    bundle: true,
    platform,
    target: 'es2022',
    format: 'esm',
    metafile: true,
    minify: true,
    treeShaking: true,
    conditions: platform === 'browser' ? ['browser'] : undefined,
    external: ['arktype', 'effect', '@valibot/to-json-schema'],
  } satisfies BuildOptions;

  const { metafile } = await build({ ...options, outfile });
  writeFileSync(
    `${outdir}/${label}-meta.json`,
    JSON.stringify(metafile, null, 2),
  );
  const results = [
    {
      size: statSync(outfile).size,
      condition: label,
      limit: limit + singleFileGrowth,
    },
  ];

  if (singleFileGrowth > 0) {
    const { metafile: split } = await build({
      ...options,
      outdir,
      entryNames: label,
      splitting: true,
      write: false,
    });
    writeFileSync(
      `${outdir}/${label}-initial-meta.json`,
      JSON.stringify(split, null, 2),
    );
    results.push({
      size: initialSize(split, outfile),
      condition: `${label}-initial`,
      limit,
    });
  }
  return results;
}

function formatSize(bytes: number): string {
  return `${(bytes / 1024).toFixed(2)} KiB`;
}

function checkSize({ size, condition, limit }: BundleResult): boolean {
  const passed = size <= limit;
  const status = passed ? '✅' : '❌';
  const percentage = ((size / limit) * 100).toFixed(1);

  console.log(
    `${status} ${condition.padEnd(28)} ${formatSize(size).padEnd(12)} (${percentage}% of ${formatSize(limit)} limit)`,
  );

  return passed;
}

async function main() {
  console.log('📦 Checking bundle sizes...\n');

  try {
    const results = await Promise.all([
      bundle('node', 'all', LIMIT, NODE_OIDC_GROWTH),
      bundle('browser', 'all', LIMIT),
      bundle('node', 'generateText', 310 * 1024, NODE_OIDC_GROWTH),
      bundle('browser', 'generateText', 298 * 1024, BROWSER_OIDC_GROWTH),
      bundle('node', 'tool', 8 * 1024),
      bundle('browser', 'tool', 8 * 1024),
    ]);

    console.log('Bundle sizes:');
    const checks = results.flat().map(checkSize);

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
