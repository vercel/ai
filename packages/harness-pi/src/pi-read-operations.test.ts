import { describe, expect, it, vi } from 'vitest';
import { createPiPathMapper } from './pi-paths';
import { executePiSandboxRead } from './pi-read-operations';
import { createPiRemoteOps, type PiRemoteOps } from './pi-remote-ops';
import { createJustBashTestSandbox } from './test-helpers';

describe('executePiSandboxRead with just-bash', () => {
  it("lets Pi's read tool return a sandbox image as an image block", async () => {
    const sandboxWorkDir = '/sandbox/workspace';
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;

    try {
      await sandbox.writeFiles({
        files: [
          {
            path: `${sandboxWorkDir}/pixel.png`,
            content: Buffer.from(
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
              'base64',
            ),
          },
        ],
      });
      const remoteOps = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir,
        }),
      });

      const result = await executePiSandboxRead(
        remoteOps,
        sandboxWorkDir,
        'tool-1',
        { path: `${sandboxWorkDir}/pixel.png` },
        undefined,
        undefined,
        undefined as never,
      );

      expect(result.content).toEqual([
        { type: 'text', text: 'Read image file [image/png]' },
        { type: 'image', mimeType: 'image/png', data: expect.any(String) },
      ]);
    } finally {
      await session.delete();
    }
  });

  it('reads a file that only starts like an image as text', async () => {
    const sandboxWorkDir = '/sandbox/workspace';
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;

    try {
      await sandbox.writeFiles({
        files: [
          {
            path: `${sandboxWorkDir}/notes.txt`,
            content: 'BM is a text file',
          },
        ],
      });
      const remoteOps = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir,
        }),
      });

      const result = await executePiSandboxRead(
        remoteOps,
        sandboxWorkDir,
        'tool-1',
        { path: `${sandboxWorkDir}/notes.txt` },
        undefined,
        undefined,
        undefined as never,
      );

      expect(result.content).toEqual([
        { type: 'text', text: 'BM is a text file' },
      ]);
    } finally {
      await session.delete();
    }
  });
  it('reads the mapped sandbox path, not the path Pi resolved on the host', async () => {
    const sandboxPath = '/sandbox/workspace/release\u00A0notes.txt';
    const readBuffer = vi.fn(async () => Buffer.from('shipped'));

    const result = await executePiSandboxRead(
      { readBuffer } as unknown as PiRemoteOps,
      '/sandbox/workspace',
      'tool-1',
      { path: sandboxPath },
      undefined,
      undefined,
      undefined as never,
    );

    expect(readBuffer.mock.calls).toEqual([[sandboxPath]]);
    expect(result.content).toEqual([{ type: 'text', text: 'shipped' }]);
  });
});
