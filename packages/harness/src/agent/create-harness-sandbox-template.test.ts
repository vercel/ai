import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import type { HarnessV1, HarnessV1Bootstrap } from '../v1';
import { createHarnessSandboxTemplate } from './create-harness-sandbox-template';

function harness(harnessId: string, command?: string): HarnessV1 {
  const recipe: HarnessV1Bootstrap = {
    harnessId,
    bootstrapDir: `.bootstrap/${harnessId}`,
    files: [],
    commands: command == null ? [] : [{ command }],
  };
  return {
    specificationVersion: 'harness-v1',
    harnessId,
    builtinTools: {},
    getBootstrap: vi.fn(async () => recipe),
    doStart: async () => {
      throw new Error('unused');
    },
  };
}

function sandbox() {
  const files = new Map<string, string>();
  const run = vi.fn(
    async (args: { command: string; env?: Record<string, string> }) => {
      if (args.command === 'test -e "$SANDBOX_PATH"') {
        return {
          exitCode: files.has(args.env?.SANDBOX_PATH ?? '') ? 0 : 1,
          stdout: '',
          stderr: '',
        };
      }
      return {
        exitCode: 0,
        stdout:
          args.command === 'printf "%s" "$HOME"'
            ? '/home/agent'
            : args.command === 'pwd'
              ? '/work\n'
              : '',
        stderr: '',
      };
    },
  );
  const session = {
    run,
    readTextFile: vi.fn(
      async ({ path }: { path: string }) => files.get(path) ?? null,
    ),
    stat: vi.fn(async ({ path }: { path: string }) =>
      files.has(path) ? { type: 'file', size: files.get(path)!.length } : null,
    ),
    writeTextFile: vi.fn(
      async ({ path, content }: { path: string; content: string }) => {
        files.set(path, content);
      },
    ),
  } as unknown as SandboxSession;
  return { session, run, files };
}

describe('createHarnessSandboxTemplate', () => {
  it('sorts harnesses deterministically and captures recipes', async () => {
    const alpha = harness('alpha', 'echo alpha');
    const beta = harness('beta', 'echo beta');
    const settings = {
      workDir: 'repo/../app',
      bootstrapHash: 'tools-v1',
      onBootstrap: vi.fn(async () => {}),
    };
    const template = await createHarnessSandboxTemplate({
      harnesses: [beta, alpha],
      sandboxConfig: settings,
    });
    const reversed = await createHarnessSandboxTemplate({
      harnesses: [alpha, beta],
      sandboxConfig: settings,
    });
    expect(template?.identity).toBeDefined();
    expect(reversed?.identity).toBe(template?.identity);

    const { session, run } = sandbox();
    await template?.prepare({ session });
    await template?.prepare({ session });
    expect(
      run.mock.calls
        .map(([args]) => args.command)
        .filter(command => command.includes('echo ')),
    ).toEqual([
      expect.stringContaining('echo alpha'),
      expect.stringContaining('echo beta'),
      expect.stringContaining('echo alpha'),
      expect.stringContaining('echo beta'),
    ]);
    expect(settings.onBootstrap).toHaveBeenCalledTimes(1);
  });

  it('uses the last adapter for a repeated ID and resolves recipes only during creation', async () => {
    const first = harness('alpha', 'first');
    const last = harness('alpha', 'last');
    const template = await createHarnessSandboxTemplate({
      harnesses: [first, last],
    });
    const { session, run } = sandbox();
    await template?.prepare({ session });
    expect(first.getBootstrap).not.toHaveBeenCalled();
    expect(last.getBootstrap).toHaveBeenCalledOnce();
    expect(
      run.mock.calls.some(([args]) => args.command.includes('(\n:\nlast\n)')),
    ).toBe(true);
  });

  it('uses the sandbox default working directory for dot and includes it in the template identity', async () => {
    const alpha = harness('alpha');
    const onBootstrap = vi.fn(async () => {});
    const template = await createHarnessSandboxTemplate({
      harnesses: [alpha],
      sandboxConfig: {
        workDir: '.',
        bootstrapHash: 'tools-v1',
        onBootstrap,
      },
    });
    const subdirectoryTemplate = await createHarnessSandboxTemplate({
      harnesses: [alpha],
      sandboxConfig: {
        workDir: 'repo',
        bootstrapHash: 'tools-v1',
        onBootstrap,
      },
    });
    const { session } = sandbox();

    await template?.prepare({ session });

    expect(template?.identity).toBeDefined();
    expect(template?.identity).not.toBe(subdirectoryTemplate?.identity);
    expect(onBootstrap).toHaveBeenCalledWith({
      session,
      workDir: '/work',
      abortSignal: undefined,
    });
  });

  it('rejects empty lists and unpaired hashes, and returns undefined without work', async () => {
    await expect(
      createHarnessSandboxTemplate({ harnesses: [] }),
    ).rejects.toThrow('at least one harness');
    await expect(
      createHarnessSandboxTemplate({
        harnesses: [harness('alpha')],
        sandboxConfig: { onBootstrap: async () => {} },
      }),
    ).rejects.toThrow('must be provided together');
    const empty = { ...harness('empty'), getBootstrap: undefined };
    expect(
      await createHarnessSandboxTemplate({
        harnesses: [empty],
        sandboxConfig: { workDir: 'repo' },
      }),
    ).toBeUndefined();
  });
});
