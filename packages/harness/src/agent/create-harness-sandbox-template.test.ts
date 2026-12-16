import { describe, expect, it, vi } from 'vitest';
import type { HarnessV1, HarnessV1Bootstrap } from '../v1';
import { createMockSandbox, createMockWorkspace } from '../test/mock-sandbox';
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

function makeSandbox() {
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
  const workspace = createMockWorkspace({
    run,
    overrides: {
      readTextFile: vi.fn(
        async ({ path }: { path: string }) => files.get(path) ?? null,
      ),
      writeFiles: vi.fn(async ({ files: entries }) => {
        for (const entry of entries) {
          files.set(
            entry.path,
            typeof entry.content === 'string'
              ? entry.content
              : entry.content instanceof Uint8Array
                ? new TextDecoder().decode(entry.content)
                : '',
          );
        }
      }),
    },
  });
  const sandbox = {
    ...createMockSandbox({ id: 'test-sandbox', workspace }),
    id: 'test-sandbox',
  };
  return { sandbox, workspace, run, files };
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

    const { sandbox, run } = makeSandbox();
    await template?.prepare({ sandbox });
    await template?.prepare({ sandbox });
    expect(
      run.mock.calls
        .map(([args]) => args.command)
        .filter(command => command.startsWith('echo')),
    ).toEqual(['echo alpha', 'echo beta']);
    expect(settings.onBootstrap).toHaveBeenCalledTimes(1);
  });

  it('uses the last adapter for a repeated ID and resolves recipes only during creation', async () => {
    const first = harness('alpha', 'first');
    const last = harness('alpha', 'last');
    const template = await createHarnessSandboxTemplate({
      harnesses: [first, last],
    });
    const { sandbox, run } = makeSandbox();
    await template?.prepare({ sandbox });
    expect(first.getBootstrap).not.toHaveBeenCalled();
    expect(last.getBootstrap).toHaveBeenCalledOnce();
    expect(run.mock.calls.map(([args]) => args.command)).toContain('last');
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
    const { sandbox, workspace } = makeSandbox();

    await template?.prepare({ sandbox });

    expect(template?.identity).toBeDefined();
    expect(template?.identity).not.toBe(subdirectoryTemplate?.identity);
    expect(onBootstrap).toHaveBeenCalledWith({
      workspace,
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
