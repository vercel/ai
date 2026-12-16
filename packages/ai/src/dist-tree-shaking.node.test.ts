import { build } from 'esbuild';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(packageRoot, 'dist');

async function bundleDistExport(exportName: string) {
  const result = await build({
    stdin: {
      contents: `export { ${exportName} } from './dist/index.js';`,
      resolveDir: packageRoot,
      loader: 'js',
    },
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    format: 'esm',
    write: false,
    metafile: true,
    minify: true,
    treeShaking: true,
    conditions: ['browser'],
    external: ['arktype', 'effect', '@valibot/to-json-schema'],
  });

  const output = Object.values(result.metafile.outputs)[0];
  const zodInputs = Object.entries(output.inputs)
    .filter(([file, info]) => file.includes('/zod/') && info.bytesInOutput > 0)
    .map(([file, info]) => ({ file, bytes: info.bytesInOutput }));

  return {
    totalBytes: result.outputFiles[0].contents.length,
    zodInputs,
    zodBytes: zodInputs.reduce((sum, entry) => sum + entry.bytes, 0),
  };
}

describe('dist bundle Zod tree-shaking and declaration hygiene', () => {
  it.each([
    'wrapLanguageModel',
    'validateModelMessages',
    'createUIMessageStreamResponse',
  ])(
    'drops all Zod modules from built dist/index.js when bundling only %s',
    async exportName => {
      const { zodBytes, zodInputs } = await bundleDistExport(exportName);
      expect(zodInputs).toEqual([]);
      expect(zodBytes).toBe(0);
    },
  );

  it('does not retain classic Zod schema classes when bundling DefaultChatTransport', async () => {
    const { zodInputs } = await bundleDistExport('DefaultChatTransport');
    expect(
      zodInputs.some(entry => entry.file.includes('/v4/classic/schemas.js')),
    ).toBe(false);
  });

  it('does not leak unused Zod factory imports into bundled declaration files', () => {
    const dtsFiles = readdirSync(distDir).filter(file =>
      file.endsWith('.d.ts'),
    );
    expect(dtsFiles.length).toBeGreaterThan(0);

    for (const file of dtsFiles) {
      const content = readFileSync(join(distDir, file), 'utf8');
      const zodImports =
        content.match(/^import[^\n]*["']zod(?:\/[^"']*)?["'][^\n]*/gm) ?? [];

      for (const line of zodImports) {
        expect(line).not.toContain('zod/v4/mini');
        expect(line).not.toContain('zod/v4/core');
        expect(line).toBe('import { ZodType } from "zod/v4";');
      }
    }
  });
});
