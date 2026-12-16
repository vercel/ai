import type {
  Experimental_SandboxWorkspace as SandboxWorkspace,
  Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import {
  createSandboxSpawn,
  getSandboxEnvironment,
} from './claude-code-process';

/**
 * Creates a sandbox process whose stdin is recorded and whose stdout and
 * exit are controlled by the test.
 */
function createSandboxProcess() {
  const written: string[] = [];
  let stdinClosed = false;
  let stdoutController!: ReadableStreamDefaultController<Uint8Array>;
  let resolveExit!: (value: { exitCode: number }) => void;
  const process: WritableSandboxProcess = {
    stdin: new WritableStream<Uint8Array>({
      write(chunk) {
        written.push(new TextDecoder().decode(chunk));
      },
      close() {
        stdinClosed = true;
      },
    }),
    stdout: new ReadableStream<Uint8Array>({
      start(controller) {
        stdoutController = controller;
      },
    }),
    stderr: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close();
      },
    }),
    exited: new Promise<{ exitCode: number }>(
      resolve => (resolveExit = resolve),
    ),
    kill: vi.fn(async () => {}),
  };
  return {
    process,
    written,
    isStdinClosed: () => stdinClosed,
    writeStdout: (text: string) =>
      stdoutController.enqueue(new TextEncoder().encode(text)),
    closeStdout: () => stdoutController.close(),
    resolveExit: (exitCode: number) => resolveExit({ exitCode }),
    exit: (exitCode: number) => {
      stdoutController.close();
      resolveExit({ exitCode });
    },
  };
}

function createWorkspace(process: WritableSandboxProcess) {
  // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox workspace for a test.
  return {
    spawn: vi.fn(async () => process),
  } as unknown as SandboxWorkspace & { spawn: ReturnType<typeof vi.fn> };
}

describe('getSandboxEnvironment', () => {
  test('forwards only the SDK protocol variables of the host environment', () => {
    expect(
      getSandboxEnvironment({
        sdkEnvironment: {
          PATH: '/usr/bin',
          HOME: '/Users/host',
          ANTHROPIC_API_KEY: 'sk-ant-host-secret',
          ANTHROPIC_AUTH_TOKEN: 'auth-token-host-secret',
          AWS_SECRET_ACCESS_KEY: 'aws-host-secret',
          CLAUDE_CODE_ENTRYPOINT: 'sdk-ts',
          CLAUDE_AGENT_SDK_VERSION: '0.3.319',
          CLAUDE_CODE_OAUTH_JSON: '{"accessToken":"oauth-json-host-secret"}',
          CLAUDE_CODE_OAUTH_TOKEN: 'oauth-host-secret',
          CLAUDE_CODE_SESSION_ACCESS_TOKEN: 'session-host-secret',
          CLAUDE_CODE_UNSET: undefined,
        },
        environment: {
          ANTHROPIC_API_KEY: 'aisdkhc_placeholder',
          ANTHROPIC_BASE_URL: 'https://ai-gateway.vercel.sh',
        },
      }),
    ).toMatchInlineSnapshot(`
      {
        "ANTHROPIC_API_KEY": "aisdkhc_placeholder",
        "ANTHROPIC_BASE_URL": "https://ai-gateway.vercel.sh",
        "CLAUDE_AGENT_SDK_VERSION": "0.3.319",
        "CLAUDE_CODE_ENTRYPOINT": "sdk-ts",
      }
    `);
  });

  test('lets the adapter environment override forwarded variables', () => {
    expect(
      getSandboxEnvironment({
        sdkEnvironment: { CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' },
        environment: { CLAUDE_CODE_ENTRYPOINT: 'adapter' },
      }),
    ).toEqual({ CLAUDE_CODE_ENTRYPOINT: 'adapter' });
  });

  test('forwards placeholder CLAUDE_CODE_OAUTH_TOKEN and ANTHROPIC_AUTH_TOKEN from adapter environment while blocking SDK values', () => {
    expect(
      getSandboxEnvironment({
        sdkEnvironment: {
          CLAUDE_CODE_OAUTH_TOKEN: 'real-oauth-secret',
          CLAUDE_CODE_OAUTH_JSON: '{"accessToken":"real-oauth-secret"}',
          ANTHROPIC_AUTH_TOKEN: 'real-auth-token-secret',
        },
        environment: {
          CLAUDE_CODE_OAUTH_TOKEN: 'aisdkhc_oauth_placeholder',
          ANTHROPIC_AUTH_TOKEN: 'aisdkhc_auth_placeholder',
          ANTHROPIC_BASE_URL: 'https://api.anthropic.com',
        },
      }),
    ).toEqual({
      CLAUDE_CODE_OAUTH_TOKEN: 'aisdkhc_oauth_placeholder',
      ANTHROPIC_AUTH_TOKEN: 'aisdkhc_auth_placeholder',
      ANTHROPIC_BASE_URL: 'https://api.anthropic.com',
    });
  });
});

describe('createSandboxSpawn', () => {
  test('runs the binary in the sandbox with quoted arguments', async () => {
    const sandboxProcess = createSandboxProcess();
    const workspace = createWorkspace(sandboxProcess.process);
    const spawn = createSandboxSpawn({
      workspace,
      executablePath: '/home/user/.ai-sdk-harness/claude',
      workDir: '/vercel/sandbox/claude-code-session-1',
      environment: { ANTHROPIC_API_KEY: 'aisdkhc_placeholder' },
    });

    spawn({
      command: '/host/path/to/claude',
      args: [
        '--output-format',
        'stream-json',
        '--append-system-prompt',
        "it's",
      ],
      env: { ANTHROPIC_API_KEY: 'sk-ant-host-secret' },
      signal: new AbortController().signal,
    });
    await vi.waitFor(() => expect(workspace.spawn).toHaveBeenCalled());

    expect(workspace.spawn.mock.calls[0][0]).toMatchInlineSnapshot(`
      {
        "command": "'/home/user/.ai-sdk-harness/claude' '--output-format' 'stream-json' '--append-system-prompt' 'it'\\''s'",
        "env": {
          "ANTHROPIC_API_KEY": "aisdkhc_placeholder",
        },
        "stdin": "pipe",
        "workingDirectory": "/vercel/sandbox/claude-code-session-1",
      }
    `);
  });

  test('pumps stdin and stdout and reports the exit', async () => {
    const sandboxProcess = createSandboxProcess();
    const spawn = createSandboxSpawn({
      workspace: createWorkspace(sandboxProcess.process),
      executablePath: '/claude',
      workDir: '/work',
      environment: {},
    });

    const spawned = spawn({
      command: '/claude',
      args: [],
      env: {},
      signal: new AbortController().signal,
    });
    const stdout: string[] = [];
    spawned.stdout.on('data', chunk => stdout.push(String(chunk)));
    const exit = new Promise(resolve =>
      spawned.once('exit', code => resolve(code)),
    );

    spawned.stdin.write('{"type":"user"}\n');
    spawned.stdin.end();
    await vi.waitFor(() =>
      expect(sandboxProcess.written).toEqual(['{"type":"user"}\n']),
    );
    await vi.waitFor(() => expect(sandboxProcess.isStdinClosed()).toBe(true));

    sandboxProcess.writeStdout('{"type":"result"}\n');
    sandboxProcess.exit(0);

    expect(await exit).toBe(0);
    expect(stdout.join('')).toBe('{"type":"result"}\n');
    expect(spawned.exitCode).toBe(0);
  });

  test('delivers stdout that arrives after the process exited', async () => {
    const sandboxProcess = createSandboxProcess();
    const workspace = createWorkspace(sandboxProcess.process);
    const spawn = createSandboxSpawn({
      workspace,
      executablePath: '/claude',
      workDir: '/work',
      environment: {},
    });

    const spawned = spawn({
      command: '/claude',
      args: [],
      env: {},
      signal: new AbortController().signal,
    });
    const stdout: string[] = [];
    spawned.stdout.on('data', chunk => stdout.push(String(chunk)));
    const exit = new Promise(resolve =>
      spawned.once('exit', () => resolve(stdout.join(''))),
    );
    await vi.waitFor(() => expect(workspace.spawn).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 10));

    sandboxProcess.resolveExit(0);
    await new Promise(resolve => setTimeout(resolve, 10));
    sandboxProcess.writeStdout('{"type":"result"}\n');
    sandboxProcess.closeStdout();

    expect(await exit).toBe('{"type":"result"}\n');
  });

  test('kills the sandbox process when the SDK aborts', async () => {
    const sandboxProcess = createSandboxProcess();
    const abortController = new AbortController();
    const spawn = createSandboxSpawn({
      workspace: createWorkspace(sandboxProcess.process),
      executablePath: '/claude',
      workDir: '/work',
      environment: {},
    });

    const spawned = spawn({
      command: '/claude',
      args: [],
      env: {},
      signal: abortController.signal,
    });
    await vi.waitFor(() => expect(spawned.stdout).toBeDefined());
    abortController.abort();

    await vi.waitFor(() =>
      expect(sandboxProcess.process.kill).toHaveBeenCalled(),
    );
    expect(spawned.killed).toBe(true);
  });

  test('reports a failed start as an error and an exit', async () => {
    const spawn = createSandboxSpawn({
      // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox workspace for a test.
      workspace: {
        spawn: vi.fn(async () => {
          throw new Error('sandbox gone');
        }),
      } as unknown as SandboxWorkspace,
      executablePath: '/claude',
      workDir: '/work',
      environment: {},
    });

    const spawned = spawn({
      command: '/claude',
      args: [],
      env: {},
      signal: new AbortController().signal,
    });
    const error = new Promise(resolve => spawned.once('error', resolve));
    const exit = new Promise(resolve =>
      spawned.once('exit', code => resolve(code)),
    );

    expect(await error).toEqual(new Error('sandbox gone'));
    expect(await exit).toBe(1);
  });
});

describe('createSandboxSpawn after the process exited', () => {
  test('does not kill a sandbox process that already exited', async () => {
    const sandboxProcess = createSandboxProcess();
    vi.mocked(sandboxProcess.process.kill).mockRejectedValue(
      new Error('Not found: command not found or has exited'),
    );
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const workspace = createWorkspace(sandboxProcess.process);
    const spawn = createSandboxSpawn({
      workspace,
      executablePath: '/claude',
      workDir: '/work',
      environment: {},
    });
    const spawned = spawn({
      command: '/claude',
      args: [],
      env: {},
      signal: new AbortController().signal,
    });
    spawned.stdout.resume();
    const exit = new Promise(resolve => spawned.once('exit', resolve));
    await vi.waitFor(() => expect(workspace.spawn).toHaveBeenCalled());
    sandboxProcess.exit(0);
    await exit;

    spawned.kill('SIGTERM');
    spawned.stdin.write('late');
    await new Promise(resolve => setTimeout(resolve, 20));

    process.off('unhandledRejection', unhandled);
    expect(sandboxProcess.process.kill).not.toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
  });

  test('kills the sandbox process and emits an error when a stdout line exceeds maxStdoutLineBytes', async () => {
    const sandboxProcess = createSandboxProcess();
    const workspace = createWorkspace(sandboxProcess.process);
    const spawn = createSandboxSpawn({
      workspace,
      executablePath: '/claude',
      workDir: '/work',
      environment: {},
      maxStdoutLineBytes: 16,
    });
    const spawned = spawn({
      command: '/claude',
      args: [],
      env: {},
      signal: new AbortController().signal,
    });
    const error = new Promise<Error>(resolve =>
      spawned.once('error', err => resolve(err)),
    );
    const exit = new Promise<number | null>(resolve =>
      spawned.once('exit', code => resolve(code)),
    );
    spawned.stdout.resume();
    await vi.waitFor(() => expect(workspace.spawn).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 10));

    sandboxProcess.writeStdout('12345678901234567890');

    expect((await error).message).toContain(
      'Claude Code stdout line exceeded the maximum size of 16 bytes',
    );
    expect(await exit).toBe(1);
    expect(sandboxProcess.process.kill).toHaveBeenCalledTimes(1);
  });
});
