import type {
  Experimental_SandboxSession as SandboxSession,
  Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import {
  createSandboxSpawn,
  getSandboxEnvironment,
  type ClaudeCodeProcess,
  type RunningClaudeCodeProcess,
} from './claude-code-process';
import { createReconnectableSandbox } from './__fixtures__/reconnectable-sandbox';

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
    wait: vi.fn(
      () =>
        new Promise<{ exitCode: number }>(resolve => (resolveExit = resolve)),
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

function createSandboxSession(process: WritableSandboxProcess) {
  // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox session for a test.
  return {
    spawn: vi.fn(async () => process),
  } as unknown as SandboxSession & { spawn: ReturnType<typeof vi.fn> };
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
    const sandboxSession = createSandboxSession(sandboxProcess.process);
    const spawn = createSandboxSpawn({
      sandboxSession,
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
    await vi.waitFor(() => expect(sandboxSession.spawn).toHaveBeenCalled());

    expect(sandboxSession.spawn.mock.calls[0][0]).toMatchInlineSnapshot(`
      {
        "command": "'/home/user/.ai-sdk-harness/claude' '--output-format' 'stream-json' '--append-system-prompt' 'it'\\''s'",
        "env": {
          "ANTHROPIC_API_KEY": "aisdkhc_placeholder",
        },
        "stdin": true,
        "workingDirectory": "/vercel/sandbox/claude-code-session-1",
      }
    `);
  });

  test('pumps stdin and stdout and reports the exit', async () => {
    const sandboxProcess = createSandboxProcess();
    const spawn = createSandboxSpawn({
      sandboxSession: createSandboxSession(sandboxProcess.process),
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
    const spawn = createSandboxSpawn({
      sandboxSession: createSandboxSession(sandboxProcess.process),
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
    await vi.waitFor(() =>
      expect(sandboxProcess.process.wait).toHaveBeenCalled(),
    );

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
      sandboxSession: createSandboxSession(sandboxProcess.process),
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
      // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox session for a test.
      sandboxSession: {
        spawn: vi.fn(async () => {
          throw new Error('sandbox gone');
        }),
      } as unknown as SandboxSession,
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
    const spawn = createSandboxSpawn({
      sandboxSession: createSandboxSession(sandboxProcess.process),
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
    await vi.waitFor(() =>
      expect(sandboxProcess.process.wait).toHaveBeenCalled(),
    );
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
    const spawn = createSandboxSpawn({
      sandboxSession: createSandboxSession(sandboxProcess.process),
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
    await vi.waitFor(() =>
      expect(sandboxProcess.process.wait).toHaveBeenCalled(),
    );

    sandboxProcess.writeStdout('12345678901234567890');

    expect((await error).message).toContain(
      'Claude Code stdout line exceeded the maximum size of 16 bytes',
    );
    expect(await exit).toBe(1);
    expect(sandboxProcess.process.kill).toHaveBeenCalledTimes(1);
  });
});

describe('a Claude Code process that outlives a drive', () => {
  /**
   * Starts or reconnects to the process like the SDK does, and collects what
   * the SDK reads.
   */
  function connect(options: {
    sandboxSession: SandboxSession;
    running?: RunningClaudeCodeProcess;
  }) {
    let claudeProcess!: ClaudeCodeProcess;
    createSandboxSpawn({
      ...options,
      executablePath: '/claude',
      workDir: '/work',
      environment: {},
      onSpawn: spawned => {
        claudeProcess = spawned;
      },
    })({
      command: '/claude',
      args: [],
      env: {},
      signal: new AbortController().signal,
    });
    let stdout = '';
    claudeProcess.stdout.on('data', chunk => {
      stdout += String(chunk);
    });
    const exit = new Promise<number | null>(resolve =>
      claudeProcess.once('exit', code => resolve(code)),
    );
    const error = new Promise<Error>(resolve =>
      claudeProcess.once('error', resolve),
    );
    return { claudeProcess, exit, error, getStdout: () => stdout };
  }

  /**
   * Starts a process, reads `read` from it, and leaves it running.
   */
  async function leaveRunning(options: {
    sandbox: ReturnType<typeof createReconnectableSandbox>;
    read: string;
  }): Promise<RunningClaudeCodeProcess> {
    const { sandbox, read } = options;
    const first = connect({ sandboxSession: sandbox.session });
    sandbox.write(read);
    await vi.waitFor(() => expect(first.getStdout()).toBe(read));
    expect(first.claudeProcess.release()).toBe(true);
    await first.exit;
    const running = first.claudeProcess.getRunningProcess();
    await first.claudeProcess.leaveRunning();
    return running;
  }

  test('goes on without the SDK, which sees it end and cannot stop it', async () => {
    const sandbox = createReconnectableSandbox();
    const { claudeProcess, exit, getStdout } = connect({
      sandboxSession: sandbox.session,
    });
    sandbox.write('{"n":1}\n{"n":2}\n{"n":');
    await vi.waitFor(() => expect(getStdout()).toBe('{"n":1}\n{"n":2}\n'));

    expect(claudeProcess.released).toBe(false);
    expect(claudeProcess.release()).toBe(true);
    expect(claudeProcess.release()).toBe(false);
    sandbox.write('3}\n');
    claudeProcess.stdin.write('last answer');
    expect(await exit).toBe(0);
    claudeProcess.kill('SIGTERM');
    claudeProcess.stdin.end();
    await claudeProcess.leaveRunning();

    expect(getStdout()).toBe('{"n":1}\n{"n":2}\n');
    expect(claudeProcess.getRunningProcess()).toEqual({
      processId: 'process-1',
      stdoutLines: 2,
      stdoutDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(sandbox.getStdin()).toBe('last answer');
    expect(sandbox.kill).not.toHaveBeenCalled();
  });

  test('gives the next drive only the lines that were not read before', async () => {
    const sandbox = createReconnectableSandbox();
    const running = await leaveRunning({
      sandbox,
      read: '{"n":1}\n{"n":2}\n',
    });
    sandbox.write('{"n":3}\n');

    const second = connect({ sandboxSession: sandbox.session, running });
    await vi.waitFor(() => expect(second.getStdout()).toBe('{"n":3}\n'));
    second.claudeProcess.stdin.write('hello');
    sandbox.write('{"n":4}\n');
    sandbox.exit(0);

    expect(await second.exit).toBe(0);
    expect(second.getStdout()).toBe('{"n":3}\n{"n":4}\n');
    expect(sandbox.attach).toHaveBeenCalledExactlyOnceWith({
      processId: 'process-1',
    });
    expect(sandbox.getStdin()).toBe('hello');
  });

  test('can be left running more than once', async () => {
    const sandbox = createReconnectableSandbox();
    const running = await leaveRunning({ sandbox, read: '{"n":1}\n' });

    const second = connect({ sandboxSession: sandbox.session, running });
    sandbox.write('{"n":2}\n{"n":3}\n');
    await vi.waitFor(() =>
      expect(second.getStdout()).toBe('{"n":2}\n{"n":3}\n'),
    );
    second.claudeProcess.release();
    await second.exit;

    expect(second.claudeProcess.getRunningProcess().stdoutLines).toBe(3);
  });

  test('can only be released once the stdout that was read before was replayed', async () => {
    const sandbox = createReconnectableSandbox();
    const running = await leaveRunning({ sandbox, read: '{"n":1}\n' });
    const resume = sandbox.holdStdout();

    const { claudeProcess, exit } = connect({
      sandboxSession: sandbox.session,
      running,
    });
    claudeProcess.stdin.write('hello');
    await vi.waitFor(() => expect(sandbox.getStdin()).toBe('hello'));
    expect(claudeProcess.release()).toBe(false);
    resume();
    await vi.waitFor(() => expect(claudeProcess.release()).toBe(true));

    await exit;
    expect(claudeProcess.getRunningProcess()).toEqual(running);
  });

  test('is left running if the sandbox fails to detach from it', async () => {
    const sandbox = createReconnectableSandbox();
    sandbox.detach.mockRejectedValueOnce(new Error('unreachable'));

    await leaveRunning({ sandbox, read: '{"n":1}\n' });

    expect(sandbox.detach).toHaveBeenCalledTimes(1);
    expect(sandbox.kill).not.toHaveBeenCalled();
  });

  test('fails if the sandbox replays another stdout than the one that was read', async () => {
    const other = createReconnectableSandbox();
    const running = await leaveRunning({
      sandbox: other,
      read: '{"n":1}\n{"n":2}\n',
    });

    const sandbox = createReconnectableSandbox();
    sandbox.write('{"n":0}\n{"n":2}\n');
    const second = connect({ sandboxSession: sandbox.session, running });

    expect((await second.error).message).toBe(
      'The replayed stdout of the Claude Code process does not match what was read before.',
    );
    expect(await second.exit).toBe(1);
    expect(second.getStdout()).toBe('');
    expect(sandbox.kill).toHaveBeenCalledTimes(1);
  });

  test('fails if the sandbox does not replay the stdout', async () => {
    const sandbox = createReconnectableSandbox();
    const running = await leaveRunning({ sandbox, read: '{"n":1}\n' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const second = connect({
        sandboxSession: sandbox.session,
        running: { ...running, stdoutLines: 5 },
      });
      await vi.waitFor(() => expect(sandbox.attach).toHaveBeenCalled());
      await new Promise(resolve => setImmediate(resolve));
      await vi.advanceTimersByTimeAsync(30_000);

      expect((await second.error).message).toBe(
        'The sandbox did not replay the stdout of the Claude Code process.',
      );
      expect(sandbox.kill).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test('fails if the process no longer exists', async () => {
    const sandbox = createReconnectableSandbox();
    const running = await leaveRunning({ sandbox, read: '{"n":1}\n' });
    sandbox.attach.mockResolvedValueOnce(null);

    const second = connect({ sandboxSession: sandbox.session, running });

    expect((await second.error).message).toBe(
      'The Claude Code process no longer exists.',
    );
    expect(await second.exit).toBe(1);
  });

  test('can still be killed by the drive after its release', async () => {
    const sandbox = createReconnectableSandbox();
    const { claudeProcess, exit, getStdout } = connect({
      sandboxSession: sandbox.session,
    });
    sandbox.write('{"n":1}\n');
    await vi.waitFor(() => expect(getStdout()).toBe('{"n":1}\n'));
    claudeProcess.release();
    await exit;

    claudeProcess.terminate();
    claudeProcess.terminate();
    await new Promise(resolve => setImmediate(resolve));

    expect(sandbox.kill).toHaveBeenCalledTimes(1);
  });

  test('cannot be released if the sandbox cannot reconnect to it', async () => {
    const sandboxProcess = createSandboxProcess();
    const { claudeProcess, getStdout } = connect({
      sandboxSession: createSandboxSession(sandboxProcess.process),
    });
    await vi.waitFor(() =>
      expect(sandboxProcess.process.wait).toHaveBeenCalled(),
    );
    sandboxProcess.writeStdout('{"n":1}\n');
    await vi.waitFor(() => expect(getStdout()).toBe('{"n":1}\n'));

    expect(claudeProcess.release()).toBe(false);
    claudeProcess.terminate();
    await vi.waitFor(() =>
      expect(sandboxProcess.process.kill).toHaveBeenCalledTimes(1),
    );
  });
});
