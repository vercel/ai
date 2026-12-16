import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import { describe, expect, it, vi } from 'vitest';
import { createAiSdkBuiltinTools } from './index';

describe('createAiSdkBuiltinTools', () => {
  it('executes bash, writeFile, and readFile against experimental_sandbox', async () => {
    const tools = createAiSdkBuiltinTools();
    const sandbox = await createJustBashNetworkSandboxSession();

    try {
      const writeResult = await tools.writeFile.execute!(
        { path: 'nested/hello.txt', content: 'line 1\nline 2\nline 3' },
        {
          toolCallId: 'tc-write',
          messages: [],
          context: {},
          experimental_sandbox: sandbox,
        },
      );
      expect(writeResult).toEqual({
        path: 'nested/hello.txt',
        bytesWritten: 20,
      });

      const readResult = await tools.readFile.execute!(
        { path: 'nested/hello.txt', startLine: 2, lineCount: 1 },
        {
          toolCallId: 'tc-read',
          messages: [],
          context: {},
          experimental_sandbox: sandbox,
        },
      );
      expect(readResult).toEqual({
        path: 'nested/hello.txt',
        content: '2\tline 2',
        totalLines: 3,
        startLine: 2,
        endLine: 2,
        truncated: true,
      });

      const bashResult = await tools.bash.execute!(
        { command: 'cat nested/hello.txt' },
        {
          toolCallId: 'tc-bash',
          messages: [],
          context: {},
          experimental_sandbox: sandbox,
        },
      );
      expect(bashResult).toEqual({
        stdout: 'line 1\nline 2\nline 3',
        stderr: '',
        exitCode: 0,
      });
    } finally {
      await sandbox.destroy();
    }
  });

  it('rejects home-relative paths without touching the sandbox', async () => {
    const tools = createAiSdkBuiltinTools();
    const sandbox = await createJustBashNetworkSandboxSession();
    const readTextFile = vi.spyOn(sandbox, 'readTextFile');
    const writeTextFile = vi.spyOn(sandbox, 'writeTextFile');

    try {
      const executionOptions = {
        toolCallId: 'tc-path',
        messages: [],
        context: {},
        experimental_sandbox: sandbox,
      };

      for (const path of ['~', '~/', '~/x', '~/../protected.txt']) {
        await expect(
          tools.writeFile.execute!(
            { path, content: 'overwritten' },
            executionOptions,
          ),
        ).rejects.toThrow(/home-relative paths/);
        await expect(
          tools.readFile.execute!({ path }, executionOptions),
        ).rejects.toThrow(/home-relative paths/);
      }

      expect(writeTextFile).not.toHaveBeenCalled();
      expect(readTextFile).not.toHaveBeenCalled();
    } finally {
      await sandbox.destroy();
    }
  });

  it('clamps readFile lineCount to the maximum cap', async () => {
    const tools = createAiSdkBuiltinTools();
    const sandbox = await createJustBashNetworkSandboxSession();
    try {
      const content = Array.from(
        { length: 2100 },
        (_, i) => `line ${i + 1}`,
      ).join('\n');
      await sandbox.writeTextFile({ path: 'many.txt', content });
      const readResult = await tools.readFile.execute!(
        { path: 'many.txt', startLine: 1, lineCount: 5000 },
        {
          toolCallId: 'tc-read-cap',
          messages: [],
          context: {},
          experimental_sandbox: sandbox,
        },
      );
      expect(readResult).toEqual(
        expect.objectContaining({
          totalLines: 2100,
          startLine: 1,
          endLine: 2000,
          truncated: true,
        }),
      );
    } finally {
      await sandbox.destroy();
    }
  });
});
