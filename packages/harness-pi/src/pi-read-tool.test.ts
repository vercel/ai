import {
  createReadTool,
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  type ReadOperations,
} from '@earendil-works/pi-coding-agent';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { createPiReadTool } from './pi-read-tool';
import { createPiSandboxOperations } from './pi-sandbox-operations';
import { createTestSandbox } from './test-helpers';

// 1x1 transparent PNG
const ONE_BY_ONE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function setup() {
  const { workspace, defaultWorkingDirectory } = await createTestSandbox();
  const workDir = `${defaultWorkingDirectory}/project`;
  await workspace.writeFiles({
    files: [
      {
        path: `${workDir}/notes.txt`,
        content: 'line1\nline2\nline3\nline4\nline5',
      },
    ],
  });
  const operations = createPiSandboxOperations({ workspace });
  const tool = createPiReadTool({ operations, workDir });
  return { workspace, workDir, operations, tool };
}

function text(result: { content: Array<{ type: string; text?: string }> }) {
  return result.content
    .filter(part => part.type === 'text')
    .map(part => part.text ?? '')
    .join('');
}

describe('createPiReadTool', () => {
  test('preserves Pi read tool metadata and parameter schema', async () => {
    const { workDir, tool } = await setup();
    const original = createReadTool(workDir);

    expect(tool.name).toBe(original.name);
    expect(tool.label).toBe(original.label);
    expect(tool.description).toBe(original.description);
    expect(tool.parameters).toEqual(original.parameters);
  });

  test('never probes the host filesystem or rewrites sandbox paths to host variants', async () => {
    const hostDir = await mkdtemp(join(tmpdir(), 'pi-read-host-probe-'));
    try {
      const curlyHostFile = join(hostDir, 'Capture d\u2019ecran.txt');
      const amPmHostFile = join(hostDir, 'Screen 10\u202FAM.txt');
      await writeFile(curlyHostFile, 'host-curly');
      await writeFile(amPmHostFile, 'host-ampm');

      const { workspace } = await createTestSandbox();
      /*
       * Place variant files in the sandbox at the exact same paths as the host
       * temp directory. If the read tool probed the host filesystem via
       * `resolveReadPathAsync()`, it would rewrite straight-apostrophe and
       * ASCII-space inputs to these variant paths and read them from the
       * sandbox.
       */
      await workspace.writeFiles({
        files: [
          {
            path: `${hostDir}/Capture d\u2019ecran.txt`,
            content: 'sandbox-secret-curly',
          },
          {
            path: `${hostDir}/Screen 10\u202FAM.txt`,
            content: 'sandbox-secret-ampm',
          },
        ],
      });

      const accessedPaths: string[] = [];
      const baseOps = createPiSandboxOperations({ workspace });
      const trackedOps: ReadOperations = {
        ...baseOps,
        async access(filePath) {
          accessedPaths.push(filePath);
          return baseOps.access(filePath);
        },
      };

      const tool = createPiReadTool({
        operations: trackedOps,
        workDir: hostDir,
      });

      await expect(
        tool.execute(
          'call-1',
          { path: "Capture d'ecran.txt" },
          new AbortController().signal,
        ),
      ).rejects.toThrow('ENOENT');

      await expect(
        tool.execute(
          'call-2',
          { path: 'Screen 10 AM.txt' },
          new AbortController().signal,
        ),
      ).rejects.toThrow('ENOENT');

      expect(accessedPaths).toEqual([
        `${hostDir}/Capture d'ecran.txt`,
        `${hostDir}/Screen 10 AM.txt`,
      ]);
    } finally {
      await rm(hostDir, { recursive: true, force: true });
    }
  });

  test('reads text files with offset and limit', async () => {
    const { tool } = await setup();

    const full = await tool.execute(
      'call-1',
      { path: 'notes.txt' },
      new AbortController().signal,
    );
    expect(text(full)).toBe('line1\nline2\nline3\nline4\nline5');
    expect(full.details).toBeUndefined();
    expect(full.structuredContent).toBe('line1\nline2\nline3\nline4\nline5');

    const sliced = await tool.execute(
      'call-2',
      { path: 'notes.txt', offset: 2, limit: 2 },
      new AbortController().signal,
    );
    expect(text(sliced)).toBe(
      'line2\nline3\n\n[2 more lines in file. Use offset=4 to continue.]',
    );
    expect(sliced.details).toBeUndefined();

    await expect(
      tool.execute(
        'call-3',
        { path: 'notes.txt', offset: 10 },
        new AbortController().signal,
      ),
    ).rejects.toThrow('Offset 10 is beyond end of file (5 lines total)');
  });

  test('truncates text files exceeding line or byte limits', async () => {
    const { workspace, workDir, tool } = await setup();
    const manyLines = Array.from(
      { length: DEFAULT_MAX_LINES + 5 },
      (_, index) => `row-${index + 1}`,
    ).join('\n');
    await workspace.writeFiles({
      files: [{ path: `${workDir}/many-lines.txt`, content: manyLines }],
    });

    const lineTruncated = await tool.execute(
      'call-1',
      { path: 'many-lines.txt' },
      new AbortController().signal,
    );
    expect(text(lineTruncated)).toContain(
      `[Showing lines 1-${DEFAULT_MAX_LINES} of ${DEFAULT_MAX_LINES + 5}. Use offset=${DEFAULT_MAX_LINES + 1} to continue.]`,
    );
    expect(lineTruncated.details?.truncation?.truncatedBy).toBe('lines');

    const hugeFirstLine = 'x'.repeat(DEFAULT_MAX_BYTES + 100);
    await workspace.writeFiles({
      files: [{ path: `${workDir}/huge-line.txt`, content: hugeFirstLine }],
    });

    const firstLineExceeded = await tool.execute(
      'call-2',
      { path: 'huge-line.txt' },
      new AbortController().signal,
    );
    expect(text(firstLineExceeded)).toContain('exceeds');
    expect(text(firstLineExceeded)).toContain('sed -n');
    expect(firstLineExceeded.details?.truncation?.firstLineExceedsLimit).toBe(
      true,
    );
  });

  test('reads images and returns image content block', async () => {
    const { workspace, workDir, tool } = await setup();
    await workspace.writeFiles({
      files: [{ path: `${workDir}/pixel.png`, content: ONE_BY_ONE_PNG }],
    });

    const result = await tool.execute(
      'call-1',
      { path: 'pixel.png' },
      new AbortController().signal,
    );
    expect(result.content).toHaveLength(2);
    expect(result.content[0]).toEqual({
      type: 'text',
      text: expect.stringContaining('Read image file [image/png]'),
    });
    expect(result.content[1]).toEqual({
      type: 'image',
      data: expect.any(String),
      mimeType: 'image/png',
    });
    expect(result.structuredContent).toEqual({
      type: 'image',
      data: expect.any(String),
      mimeType: 'image/png',
      note: expect.stringContaining('Read image file [image/png]'),
    });
  });

  test('rejects with Operation aborted when abort signal is aborted', async () => {
    const { tool } = await setup();
    const controller = new AbortController();
    controller.abort();

    await expect(
      tool.execute('call-1', { path: 'notes.txt' }, controller.signal),
    ).rejects.toThrow('Operation aborted');
  });

  test('omits images whose declared header dimensions exceed host decoding limits', async () => {
    const { workspace, workDir, tool } = await setup();

    const hugePng = Buffer.from(ONE_BY_ONE_PNG);
    hugePng.writeUInt32BE(20_000, 16);
    hugePng.writeUInt32BE(20_000, 20);
    await workspace.writeFiles({
      files: [{ path: `${workDir}/bomb.png`, content: hugePng }],
    });

    const pngResult = await tool.execute(
      'call-png',
      { path: 'bomb.png' },
      new AbortController().signal,
    );
    expect(pngResult.content).toHaveLength(1);
    expect(text(pngResult)).toContain('20000x20000');
    expect(text(pngResult)).toContain('exceed the host decoding limit');

    const hugeGif = Buffer.alloc(10);
    hugeGif.write('GIF89a', 0, 'ascii');
    hugeGif.writeUInt16LE(10_000, 6);
    hugeGif.writeUInt16LE(10_000, 8);
    await workspace.writeFiles({
      files: [{ path: `${workDir}/bomb.gif`, content: hugeGif }],
    });

    const gifResult = await tool.execute(
      'call-gif',
      { path: 'bomb.gif' },
      new AbortController().signal,
    );
    expect(gifResult.content).toHaveLength(1);
    expect(text(gifResult)).toContain('10000x10000');
    expect(text(gifResult)).toContain('exceed the host decoding limit');
  });
});
