import { describe, expect, it, vi } from 'vitest';
import type { Experimental_SandboxWorkspace as SandboxWorkspace } from '@ai-sdk/provider-utils';
import { createFxRemoteOps } from './fx-remote-ops';

function textStream(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      if (bytes.byteLength > 0) {
        controller.enqueue(bytes);
      }
      controller.close();
    },
  });
}

describe('sandbox-only operations', () => {
  function setup(options: { canonical?: string; workDir?: string } = {}) {
    const run = vi.fn(async ({ command }: { command: string }) => ({
      exitCode: 0,
      stdout:
        command === 'pwd'
          ? '/workspace\n'
          : command.includes('realpath')
            ? Buffer.from(`${options.canonical ?? '/workspace'}\0`).toString(
                'base64',
              )
            : 'sandbox output',
      stderr: '',
    }));
    const sandbox = {
      run,
      spawn: vi.fn(async ({ command }: { command: string }) => {
        const result = await run({ command });
        return {
          stdout: textStream(result.stdout),
          stderr: textStream(result.stderr),
          exited: Promise.resolve({ exitCode: result.exitCode }),
          kill: async () => {},
        };
      }),
      readTextFile: vi.fn(async () => 'sandbox file'),
      writeFiles: vi.fn(async () => {}),
    };
    return {
      sandbox,
      remote: createFxRemoteOps({
        sandbox: sandbox as unknown as SandboxWorkspace,
        workDir: options.workDir ?? '/workspace',
      }),
    };
  }
  it('rejects paths outside the workspace before any sandbox operation', async () => {
    const { sandbox, remote } = setup();
    await expect(remote.read({ file_path: '/etc/passwd' })).rejects.toThrow(
      'escapes the workspace',
    );
    await expect(
      remote.write({ file_path: '../outside', content: 'no' }),
    ).rejects.toThrow('escapes the workspace');
    expect(sandbox.run).not.toHaveBeenCalled();
    expect(sandbox.readTextFile).not.toHaveBeenCalled();
    expect(sandbox.writeFiles).not.toHaveBeenCalled();
  });
  it('resolves relative workDir against the sandbox default working directory', async () => {
    const { sandbox, remote } = setup({
      workDir: 'fx-session-1',
      canonical: '/workspace/fx-session-1/hello.txt',
    });
    sandbox.run
      .mockResolvedValueOnce({
        exitCode: 0,
        stdout: '/workspace\n',
        stderr: '',
      })
      .mockResolvedValueOnce({
        exitCode: 0,
        stdout: Buffer.from('/workspace/fx-session-1\0').toString('base64'),
        stderr: '',
      })
      .mockResolvedValueOnce({
        exitCode: 0,
        stdout: Buffer.from('/workspace/fx-session-1/hello.txt\0').toString(
          'base64',
        ),
        stderr: '',
      });
    await remote.write({ file_path: 'hello.txt', content: 'hi' });
    expect(sandbox.writeFiles).toHaveBeenCalledWith({
      files: [{ path: '/workspace/fx-session-1/hello.txt', content: 'hi' }],
      abortSignal: undefined,
    });
  });
  it('rejects symlinks escaping the canonical workspace', async () => {
    const { sandbox, remote } = setup();
    sandbox.run.mockResolvedValueOnce({
      exitCode: 0,
      stdout: Buffer.from('/workspace\0').toString('base64'),
      stderr: '',
    });
    sandbox.run.mockResolvedValueOnce({
      exitCode: 0,
      stdout: Buffer.from('/outside/secret\0').toString('base64'),
      stderr: '',
    });
    await expect(remote.read({ file_path: 'link/secret' })).rejects.toThrow(
      'escapes the workspace',
    );
    expect(sandbox.readTextFile).not.toHaveBeenCalled();
  });
  it('runs shell commands only through the supplied sandbox and forwards cancellation', async () => {
    const { sandbox, remote } = setup();
    const signal = new AbortController().signal;
    await remote.bash({ command: 'printf sandbox', signal });
    expect(sandbox.run).toHaveBeenCalledWith({
      command: 'printf sandbox',
      workingDirectory: '/workspace',
      abortSignal: signal,
    });
  });
  it('does not mask canonicalization errors', async () => {
    const { sandbox, remote } = setup();
    sandbox.run.mockResolvedValue({
      exitCode: 1,
      stdout: '',
      stderr: 'failed',
    });
    await expect(remote.read({ file_path: 'file' })).rejects.toThrow(
      'Unable to resolve sandbox path',
    );
  });
});
