import type {
  Experimental_Sandbox as Sandbox,
  Experimental_SandboxRunOptions as SandboxRunOptions,
  Experimental_SandboxWriteFilesOptions as SandboxWriteFilesOptions,
} from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import {
  createMockSandbox,
  createMockWorkspace,
} from '../../../test/mock-sandbox';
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
 * Creates a sandbox whose `run`/`spawn` answers `$HOME` and succeeds for any
 * other command, and whose bootstrap marker exists when `marker` is set.
 */
function createSandbox(options?: { marker?: boolean }) {
  const run = vi.fn(async ({ command }: SandboxRunOptions) => {
    if (command === 'printf "%s" "$HOME"') {
      return { exitCode: 0, stdout: '/home/user', stderr: '' };
    }
    if (command === 'test -e "$SANDBOX_PATH"') {
      return { exitCode: options?.marker ? 0 : 1, stdout: '', stderr: '' };
    }
    return { exitCode: 0, stdout: '', stderr: '' };
  });
  const writeFiles = vi.fn(async (_opts: SandboxWriteFilesOptions) => {});
  const sandbox: Sandbox = createMockSandbox({
    workspace: createMockWorkspace({
      run,
      overrides: { writeFiles },
    }),
  });
  return { sandbox, run, writeFiles };
}

function describeCalls(options: {
  run: ReturnType<typeof createSandbox>['run'];
  writeFiles: ReturnType<typeof createSandbox>['writeFiles'];
}) {
  const { run, writeFiles } = options;
  return {
    commands: run.mock.calls.map(([call]) =>
      call.workingDirectory == null
        ? call.command
        : `${call.command} (in ${call.workingDirectory})`,
    ),
    writtenFiles: writeFiles.mock.calls.flatMap(([call]) =>
      call.files.map(file => file.path),
    ),
  };
}

describe('bootstrapSandbox', () => {
  test('applies the bootstrap recipe', async () => {
    const { sandbox, run, writeFiles } = createSandbox();

    await bootstrapSandbox({
      sandbox,
      bootstrap: recipe,
      abortSignal: new AbortController().signal,
    });

    expect(describeCalls({ run, writeFiles })).toMatchInlineSnapshot(`
      {
        "commands": [
          "printf "%s" "$HOME"",
          "test -e "$SANDBOX_PATH"",
          "mkdir -p "$BOOTSTRAP_DIR"",
          "npm install (in /home/user/.ai-sdk-harness/.harness-bootstrap/mock-harness)",
        ],
        "writtenFiles": [
          "/home/user/.ai-sdk-harness/.harness-bootstrap/mock-harness/package.json",
          "/home/user/.ai-sdk-harness/.harness-bootstrap/mock-harness/.bootstrap-9ae408d86377dcd6.ok",
        ],
      }
    `);
  });

  test('skips a recipe whose marker already exists', async () => {
    const { sandbox, run, writeFiles } = createSandbox({ marker: true });

    await bootstrapSandbox({
      sandbox,
      bootstrap: recipe,
      abortSignal: new AbortController().signal,
    });

    expect(describeCalls({ run, writeFiles })).toMatchInlineSnapshot(`
      {
        "commands": [
          "printf "%s" "$HOME"",
          "test -e "$SANDBOX_PATH"",
        ],
        "writtenFiles": [],
      }
    `);
  });

  test('rejects on a failed command and runs the recipe again on the next call', async () => {
    const { sandbox, run, writeFiles } = createSandbox();
    const defaultRun = run.getMockImplementation()!;
    let failNextInstall = true;
    run.mockImplementation(async call => {
      if (call.command === 'npm install' && failNextInstall) {
        failNextInstall = false;
        return { exitCode: 1, stdout: '', stderr: 'network down' };
      }
      return defaultRun(call);
    });
    const bootstrap = () =>
      bootstrapSandbox({
        sandbox,
        bootstrap: recipe,
        abortSignal: new AbortController().signal,
      });
    const markerWrites = () =>
      writeFiles.mock.calls
        .flatMap(([call]) => call.files.map(file => file.path))
        .filter(path => path.endsWith('.ok'));

    await expect(bootstrap()).rejects.toThrow(
      "Bootstrap command failed for harness 'mock-harness' (exit 1): npm install\nnetwork down",
    );
    expect(markerWrites()).toHaveLength(0);

    await bootstrap();

    expect(markerWrites()).toHaveLength(1);
  });

  test('does not touch the sandbox without a recipe', async () => {
    const { sandbox, run, writeFiles } = createSandbox();

    await bootstrapSandbox({
      sandbox,
      bootstrap: undefined,
      abortSignal: new AbortController().signal,
    });

    expect(describeCalls({ run, writeFiles })).toMatchInlineSnapshot(`
      {
        "commands": [],
        "writtenFiles": [],
      }
    `);
  });
});
