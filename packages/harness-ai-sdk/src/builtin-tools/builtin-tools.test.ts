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
});
