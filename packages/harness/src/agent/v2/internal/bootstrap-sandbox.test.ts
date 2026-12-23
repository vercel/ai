import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import type { HarnessV2Bootstrap } from '../../../v2/harness-v2-bootstrap';
import { bootstrapSandbox } from './bootstrap-sandbox';

const recipe: HarnessV2Bootstrap = {
  harnessId: 'mock-harness',
  bootstrapDir: '.harness-bootstrap/mock-harness',
  files: [
    {
      path: '.harness-bootstrap/mock-harness/package.json',
      content: '{}',
    },
  ],
  commands: [{ command: 'npm install' }],
};

/**
 * Creates a sandbox session whose `run` answers `$HOME` and succeeds for any
 * other command, and whose bootstrap marker exists when `marker` is set.
 */
function createSandboxSession(options?: { marker?: boolean }) {
  const run = vi.fn(async ({ command }: { command: string }) => {
    if (command === 'printf "%s" "$HOME"') {
      return { exitCode: 0, stdout: '/home/user', stderr: '' };
    }
    if (command === 'test -e "$SANDBOX_PATH"') {
      return { exitCode: options?.marker ? 0 : 1, stdout: '', stderr: '' };
    }
    return { exitCode: 0, stdout: '', stderr: '' };
  });
  const sandboxSession: SandboxSession = {
    description: 'mock sandbox',
    readFile: vi.fn(),
    readBinaryFile: vi.fn(),
    readTextFile: vi.fn(),
    writeFile: vi.fn(),
    writeBinaryFile: vi.fn(),
    writeTextFile: vi.fn(),
    stat: vi.fn(async () =>
      options?.marker ? { type: 'file' as const, size: 0 } : null,
    ),
    listDirectory: vi.fn(),
    deleteFile: vi.fn(),
    spawn: vi.fn(),
    run,
  };
  return { sandboxSession, run };
}

function describeCalls(sandboxSession: SandboxSession) {
  return {
    commands: vi
      .mocked(sandboxSession.run)
      .mock.calls.map(([call]) =>
        call.workingDirectory == null
          ? call.command
          : `${call.command} (in ${call.workingDirectory})`,
      ),
    writtenFiles: vi
      .mocked(sandboxSession.writeTextFile)
      .mock.calls.map(([call]) => call.path),
  };
}

describe('bootstrapSandbox', () => {
  test('applies the bootstrap recipe in a single shell command', async () => {
    const { sandboxSession, run } = createSandboxSession();

    await bootstrapSandbox({
      sandboxSession,
      bootstrap: recipe,
      abortSignal: new AbortController().signal,
    });

    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[0]?.[0].command).toBe('printf "%s" "$HOME"');
    expect(run.mock.calls[1]?.[0]).toMatchObject({
      env: {
        BOOTSTRAP_DIR:
          '/home/user/.ai-sdk-harness/.harness-bootstrap/mock-harness',
        BOOTSTRAP_MARKER:
          '/home/user/.ai-sdk-harness/.harness-bootstrap/mock-harness/.bootstrap-9ae408d86377dcd6.ok',
        BOOTSTRAP_FILE_PATH_0:
          '/home/user/.ai-sdk-harness/.harness-bootstrap/mock-harness/package.json',
      },
    });
    expect(run.mock.calls[1]?.[0].command).toContain('npm install');
    expect(sandboxSession.writeTextFile).not.toHaveBeenCalled();
  });

  test('rejects on a failed command and runs the recipe again on the next call', async () => {
    const { sandboxSession, run } = createSandboxSession();
    const defaultRun = run.getMockImplementation()!;
    let failNextInstall = true;
    run.mockImplementation(async call => {
      if (call.command.includes('npm install') && failNextInstall) {
        failNextInstall = false;
        return { exitCode: 1, stdout: '', stderr: 'network down' };
      }
      return defaultRun(call);
    });
    const bootstrap = () =>
      bootstrapSandbox({
        sandboxSession,
        bootstrap: recipe,
        abortSignal: new AbortController().signal,
      });

    await expect(bootstrap()).rejects.toThrow(
      "Bootstrap failed for harness 'mock-harness' (exit 1):\nnetwork down",
    );

    await bootstrap();
    expect(
      run.mock.calls.filter(([call]) => call.command.includes('npm install')),
    ).toHaveLength(2);
  });

  test('does not touch the sandbox without a recipe', async () => {
    const { sandboxSession } = createSandboxSession();

    await bootstrapSandbox({
      sandboxSession,
      bootstrap: undefined,
      abortSignal: new AbortController().signal,
    });

    expect(describeCalls(sandboxSession)).toMatchInlineSnapshot(`
      {
        "commands": [],
        "writtenFiles": [],
      }
    `);
  });

  test('skips repeated bootstrap checks in the same process once verified or applied', async () => {
    const { sandboxSession, run } = createSandboxSession({ marker: true });
    const sessionWithId = Object.assign(sandboxSession, {
      id: 'sbx-bootstrap-cache-1',
    });

    await bootstrapSandbox({
      sandboxSession: sessionWithId,
      bootstrap: recipe,
      abortSignal: new AbortController().signal,
    });
    const callsAfterFirst = run.mock.calls.length;

    await bootstrapSandbox({
      sandboxSession: sessionWithId,
      bootstrap: recipe,
      abortSignal: new AbortController().signal,
    });

    expect(run.mock.calls.length).toBe(callsAfterFirst);
  });
});
