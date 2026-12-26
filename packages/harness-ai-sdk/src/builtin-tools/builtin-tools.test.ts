import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import { describe, expect, it } from 'vitest';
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

  it('supports tailLines to read the last N lines of a file', async () => {
    const tools = createAiSdkBuiltinTools();
    const sandbox = await createJustBashNetworkSandboxSession();
    try {
      const content = Array.from(
        { length: 100 },
        (_, i) => `step ${i + 1}`,
      ).join('\n');
      await sandbox.writeTextFile({ path: 'build.log', content });

      const tailResult = await tools.readFile.execute!(
        { path: 'build.log', tailLines: 20 },
        {
          toolCallId: 'tc-read-tail',
          messages: [],
          context: {},
          experimental_sandbox: sandbox,
        },
      );
      expect(tailResult).toEqual(
        expect.objectContaining({
          path: 'build.log',
          totalLines: 100,
          startLine: 81,
          endLine: 100,
          truncated: false,
          content: expect.stringMatching(/^81\tstep 81[\s\S]*\n100\tstep 100$/),
        }),
      );

      const shortTail = await tools.readFile.execute!(
        { path: 'build.log', tailLines: 500 },
        {
          toolCallId: 'tc-read-tail-short',
          messages: [],
          context: {},
          experimental_sandbox: sandbox,
        },
      );
      expect(shortTail).toEqual(
        expect.objectContaining({
          totalLines: 100,
          startLine: 1,
          endLine: 100,
          truncated: false,
        }),
      );

      await expect(
        tools.readFile.execute!(
          { path: 'build.log', tailLines: 10, startLine: 1 },
          {
            toolCallId: 'tc-read-tail-conflict-start',
            messages: [],
            context: {},
            experimental_sandbox: sandbox,
          },
        ),
      ).rejects.toThrow('Cannot combine tailLines with startLine or lineCount.');

      await expect(
        tools.readFile.execute!(
          { path: 'build.log', tailLines: 10, lineCount: 10 },
          {
            toolCallId: 'tc-read-tail-conflict-count',
            messages: [],
            context: {},
            experimental_sandbox: sandbox,
          },
        ),
      ).rejects.toThrow('Cannot combine tailLines with startLine or lineCount.');
    } finally {
      await sandbox.destroy();
    }
  });
});
