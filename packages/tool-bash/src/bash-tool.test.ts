import { createJustBashSandbox } from '@ai-sdk/sandbox-just-bash';
import { execFileSync } from 'node:child_process';
import {
  experimental_createSandbox,
  generateText,
  InvalidArgumentError,
  isStepCount,
  ToolLoopAgent,
  type Experimental_Sandbox as Sandbox,
  type Experimental_SandboxProcess as SandboxProcess,
  type Experimental_SandboxWorkspace as SandboxWorkspace,
} from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBashTool } from './bash-tool';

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

function mockProcess({
  stdout = '',
  stderr = '',
  exitCode = 0,
}: {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
}): SandboxProcess {
  return {
    stdout: textStream(stdout),
    stderr: textStream(stderr),
    exited: Promise.resolve({ exitCode }),
    kill: async () => {},
  };
}

async function execute(
  bash: ReturnType<typeof createBashTool>,
  workspace: SandboxWorkspace,
  command: string,
) {
  return bash.execute(
    { command },
    {
      toolCallId: 'test-call',
      messages: [],
      context: {},
      experimental_sandboxWorkspace: workspace,
    },
  );
}

const sandboxes: Sandbox[] = [];

async function createSandbox(cwd = '/home/test') {
  const sandbox = await experimental_createSandbox({
    provider: createJustBashSandbox({ cwd }),
  });
  sandboxes.push(sandbox);
  return sandbox;
}

afterEach(async () => {
  await Promise.all(sandboxes.splice(0).map(sandbox => sandbox.delete()));
});

describe('createBashTool', () => {
  it('requires a sandbox at execution time', async () => {
    const bash = createBashTool();

    await expect(
      bash.execute(
        { command: 'pwd' },
        { toolCallId: 'test-call', messages: [], context: {} },
      ),
    ).rejects.toThrow('Pass experimental_sandbox');
  });

  it('creates the working directory in each execution sandbox', async () => {
    const bash = createBashTool({ workingDirectory: '/workspace/' });
    const firstSandbox = await createSandbox();
    const secondSandbox = await createSandbox();

    expect(
      (await firstSandbox.workspace.run({ command: 'test -e /workspace' }))
        .exitCode,
    ).toBe(1);
    expect(
      (await secondSandbox.workspace.run({ command: 'test -e /workspace' }))
        .exitCode,
    ).toBe(1);

    await execute(bash, firstSandbox.workspace, 'echo first > marker.txt');
    expect(
      await execute(bash, secondSandbox.workspace, 'pwd; test -e marker.txt'),
    ).toEqual({
      stdout: '/workspace/\n',
      stderr: '',
      exitCode: 1,
    });
    expect(
      await execute(bash, firstSandbox.workspace, 'cat marker.txt'),
    ).toEqual({
      stdout: 'first\n',
      stderr: '',
      exitCode: 0,
    });
  });

  it('uses the sandbox default without setup commands', async () => {
    const sandbox = await createSandbox();
    const spawn = vi.spyOn(sandbox.workspace, 'spawn');
    const write = vi.spyOn(sandbox.workspace, 'writeFiles');
    const bash = createBashTool();

    expect(spawn).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(bash.description).toContain("sandbox's default working directory");
    expect(await execute(bash, sandbox.workspace, 'pwd')).toEqual({
      stdout: '/home/test\n',
      stderr: '',
      exitCode: 0,
    });
    expect(spawn).toHaveBeenCalledWith({
      command: 'pwd',
      abortSignal: undefined,
      stdin: 'ignore',
    });
  });

  it('uses a custom sandbox workspace and forwards cancellation', async () => {
    const workspace: SandboxWorkspace = {
      spawn: vi
        .fn()
        .mockImplementation(async () =>
          mockProcess({ stdout: 'custom', stderr: '', exitCode: 0 }),
        ),
      run: vi.fn(),
      readFiles: vi.fn(),
      readFile: vi.fn(),
      readBinaryFile: vi.fn(),
      readTextFile: vi.fn(),
      writeFiles: vi.fn(),
    };
    const bash = createBashTool({
      workingDirectory: '/app',
    });
    expect(workspace.writeFiles).not.toHaveBeenCalled();
    const abortSignal = new AbortController().signal;
    expect(
      await bash.execute(
        { command: 'python script.py' },
        {
          toolCallId: 'test-call',
          messages: [],
          context: {},
          experimental_sandboxWorkspace: workspace,
          abortSignal,
        },
      ),
    ).toEqual({ stdout: 'custom', stderr: '', exitCode: 0 });
    expect(workspace.spawn).toHaveBeenLastCalledWith({
      command: 'python script.py',
      workingDirectory: '/app',
      abortSignal,
      stdin: 'ignore',
    });
  });

  it('shares files across tools using the same sandbox without resetting them', async () => {
    const sandbox = await createSandbox();
    await sandbox.workspace.writeFiles({
      files: [{ path: '/home/test/input.txt', content: 'hello' }],
    });
    const first = createBashTool();
    await execute(first, sandbox.workspace, 'cp input.txt report.txt');
    const second = createBashTool();
    expect(await execute(second, sandbox.workspace, 'cat report.txt')).toEqual({
      stdout: 'hello',
      stderr: '',
      exitCode: 0,
    });
    expect(
      await sandbox.workspace.readTextFile({ path: '/home/test/report.txt' }),
    ).toBe('hello');
  });

  it.each(['/custom/work/', "/tmp/it's $(echo literal)", '/'])(
    'initializes and executes in a custom working directory: %s',
    async workingDirectory => {
      const sandbox = await createSandbox();
      const bash = createBashTool({ workingDirectory });
      await sandbox.workspace.writeFiles({
        files: [{ path: `${workingDirectory}/input.txt`, content: 'hello' }],
      });
      expect(await execute(bash, sandbox.workspace, 'cat input.txt')).toEqual({
        stdout: 'hello',
        stderr: '',
        exitCode: 0,
      });
    },
  );

  it('rejects relative working directories before changing the sandbox', async () => {
    const sandbox = await createSandbox();
    const spawn = vi.spyOn(sandbox.workspace, 'spawn');
    expect(() => createBashTool({ workingDirectory: 'relative' })).toThrow(
      InvalidArgumentError,
    );
    expect(spawn).not.toHaveBeenCalled();
  });

  it('fails execution when the working directory cannot be created', async () => {
    const sandbox = await createSandbox();
    vi.spyOn(sandbox.workspace, 'spawn').mockResolvedValue(
      mockProcess({ exitCode: 1, stdout: '', stderr: 'Permission denied' }),
    );
    const write = vi.spyOn(sandbox.workspace, 'writeFiles');
    const bash = createBashTool({ workingDirectory: '/app' });
    expect(sandbox.workspace.spawn).not.toHaveBeenCalled();
    await expect(execute(bash, sandbox.workspace, 'pwd')).rejects.toThrow(
      'Permission denied',
    );
    expect(sandbox.workspace.spawn).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
  });

  it.each([
    { timeout: undefined, workingDirectory: undefined },
    { timeout: 1_000, workingDirectory: undefined },
    { timeout: 1_000, workingDirectory: '/workspace' },
  ])(
    'propagates cancellation with options %s',
    async ({ timeout, workingDirectory }) => {
      const sandbox = await createSandbox();
      const bash = createBashTool({ timeout, workingDirectory });
      const controller = new AbortController();
      controller.abort(new Error('Cancelled'));
      await expect(
        bash.execute(
          { command: 'echo hello' },
          {
            toolCallId: 'test-call',
            messages: [],
            context: {},
            experimental_sandboxWorkspace: sandbox.workspace,
            abortSignal: controller.signal,
          },
        ),
      ).rejects.toThrow('Cancelled');
    },
  );

  it.each([false, true])(
    'times out commands with a caller signal: %s',
    async withCallerSignal => {
      const sandbox = await createSandbox();
      const bash = createBashTool({ timeout: 50 });
      const controller = new AbortController();

      const result = await bash.execute(
        { command: 'sleep 1; echo finished > marker.txt' },
        {
          toolCallId: 'test-call',
          messages: [],
          context: {},
          experimental_sandboxWorkspace: sandbox.workspace,
          abortSignal: withCallerSignal ? controller.signal : undefined,
        },
      );

      expect(result).toEqual({
        stdout: '',
        stderr: '',
        exitCode: expect.any(Number),
      });
      expect((result as { exitCode: number }).exitCode).not.toBe(0);
      expect(
        await sandbox.workspace.readTextFile({ path: 'marker.txt' }),
      ).toBeNull();
      expect(controller.signal.aborted).toBe(false);

      // Each execution gets a fresh timeout, even after a previous one expires.
      expect(await execute(bash, sandbox.workspace, 'echo hello')).toEqual({
        stdout: 'hello\n',
        stderr: '',
        exitCode: 0,
      });
    },
  );

  it('preserves caller cancellation before the timeout expires', async () => {
    const sandbox = await createSandbox();
    const controller = new AbortController();
    const reason = new Error('Cancelled by caller');
    vi.spyOn(sandbox.workspace, 'spawn').mockImplementation(
      async ({ abortSignal }) => {
        const aborted = new Promise<never>((_, reject) => {
          abortSignal!.addEventListener(
            'abort',
            () => reject(abortSignal!.reason),
            { once: true },
          );
        });
        controller.abort(reason);
        return aborted;
      },
    );
    const bash = createBashTool({ timeout: 1_000 });

    await expect(
      bash.execute(
        { command: 'sleep 1' },
        {
          toolCallId: 'test-call',
          messages: [],
          context: {},
          experimental_sandboxWorkspace: sandbox.workspace,
          abortSignal: controller.signal,
        },
      ),
    ).rejects.toBe(reason);
  });

  it.each([0, -1, 1.5, NaN, Infinity, 2_147_483_648])(
    'rejects an invalid timeout before changing the sandbox: %s',
    async timeout => {
      const sandbox = await createSandbox();
      const spawn = vi.spyOn(sandbox.workspace, 'spawn');
      expect(() =>
        createBashTool({ workingDirectory: '/app', timeout }),
      ).toThrowError(
        expect.objectContaining({
          name: 'AI_InvalidArgumentError',
          parameter: 'timeout',
        }),
      );
      expect(spawn).not.toHaveBeenCalled();
    },
  );

  it('executes pipelines against existing files and exposes generated files', async () => {
    const sandbox = await createSandbox();
    await sandbox.workspace.writeFiles({
      files: [
        { path: '/home/test/data/words.txt', content: 'pear\napple\npear\n' },
      ],
    });
    const bash = createBashTool();

    expect(
      await execute(
        bash,
        sandbox.workspace,
        'cat data/words.txt | sort | uniq > report.txt',
      ),
    ).toEqual({ stdout: '', stderr: '', exitCode: 0 });
    expect(
      await sandbox.workspace.readTextFile({ path: '/home/test/report.txt' }),
    ).toBe('apple\npear\n');
    expect(await execute(bash, sandbox.workspace, 'cat report.txt')).toEqual({
      stdout: 'apple\npear\n',
      stderr: '',
      exitCode: 0,
    });
  });

  it('keeps separate sandboxes independent', async () => {
    const firstSandbox = await createSandbox();
    const secondSandbox = await createSandbox();
    const bash = createBashTool();

    await execute(bash, firstSandbox.workspace, 'echo private > private.txt');

    expect(
      await execute(bash, secondSandbox.workspace, 'test -e private.txt'),
    ).toEqual({
      stdout: '',
      stderr: '',
      exitCode: 1,
    });
  });

  it('resets shell state between calls while preserving files', async () => {
    const sandbox = await createSandbox();
    const bash = createBashTool();

    await execute(
      bash,
      sandbox.workspace,
      'mkdir subdir; cd subdir; export NAME=value; touch saved',
    );

    expect(
      await execute(
        bash,
        sandbox.workspace,
        'pwd; printf "name=%s\\n" "$NAME"; test -f subdir/saved',
      ),
    ).toEqual({ stdout: '/home/test\nname=\n', stderr: '', exitCode: 0 });
  });

  it('preserves stderr and nonzero exit codes for model recovery', async () => {
    const sandbox = await createSandbox();
    const bash = createBashTool();

    expect(
      await execute(
        bash,
        sandbox.workspace,
        'echo partial; echo failure >&2; exit 7',
      ),
    ).toEqual({ stdout: 'partial\n', stderr: 'failure\n', exitCode: 7 });
  });

  it('applies the configured output limit to both streams', async () => {
    const sandbox = await createSandbox();
    const bash = createBashTool({ maxOutputLength: 4 });

    expect(
      await execute(
        bash,
        sandbox.workspace,
        'printf 123456789; printf abcdefghi >&2',
      ),
    ).toEqual({
      stdout: '1234\n[Output truncated: 5 characters omitted.]',
      stderr: 'abcd\n[Output truncated: 5 characters omitted.]',
      exitCode: 0,
    });
  });

  it('uses the default output limit', async () => {
    const sandbox = await createSandbox();
    await sandbox.workspace.writeFiles({
      files: [{ path: '/home/test/large.txt', content: 'x'.repeat(30_001) }],
    });
    const bash = createBashTool();

    expect(await execute(bash, sandbox.workspace, 'cat large.txt')).toEqual({
      stdout: `${'x'.repeat(30_000)}\n[Output truncated: 1 characters omitted.]`,
      stderr: '',
      exitCode: 0,
    });
  });

  it('does not retain large streamed output behind the truncated prefix', () => {
    const source = new URL('./bash-tool.ts', import.meta.url);
    const growth = execFileSync(
      process.execPath,
      ['--experimental-strip-types', '--expose-gc', '--input-type=module'],
      {
        encoding: 'utf8',
        input: `
          import { createBashTool } from ${JSON.stringify(source.href)};
          const tool = createBashTool();
          const chunk = new Uint8Array(64 * 1024).fill(120);
          const workspace = {
            async spawn() {
              let remaining = 512;
              return {
                stdout: new ReadableStream({
                  pull(controller) {
                    if (remaining-- <= 0) {
                      controller.close();
                      return;
                    }
                    controller.enqueue(chunk);
                  },
                }),
                stderr: new ReadableStream({ start(c) { c.close(); } }),
                exited: Promise.resolve({ exitCode: 0 }),
                kill: async () => {},
              };
            },
          };
          globalThis.gc();
          const baseline = process.memoryUsage().heapUsed;
          const result = await tool.execute({ command: 'large output' }, { experimental_sandboxWorkspace: workspace });
          await new Promise(resolve => setImmediate(resolve));
          globalThis.gc();
          console.log(process.memoryUsage().heapUsed - baseline);
          if (!result.stdout.includes('[Output truncated:')) process.exit(1);
        `,
      },
    );
    expect(Number(growth.trim())).toBeLessThan(4 * 1024 * 1024);
  });

  it('leaves output at the limit unchanged', async () => {
    const sandbox = await createSandbox();
    const bash = createBashTool({ maxOutputLength: 4 });

    expect(await execute(bash, sandbox.workspace, 'printf 1234')).toEqual({
      stdout: '1234',
      stderr: '',
      exitCode: 0,
    });
  });

  it.each([0, -1, 1.5, NaN, Infinity])(
    'rejects an invalid output limit: %s',
    async maxOutputLength => {
      expect(() => createBashTool({ maxOutputLength })).toThrow(
        InvalidArgumentError,
      );
    },
  );

  it.each(['generateText', 'ToolLoopAgent'] as const)(
    'executes in the sandbox passed to %s',
    async api => {
      const sandbox = await createSandbox();
      await sandbox.workspace.writeFiles({
        files: [{ path: '/home/test/message.txt', content: 'hello from bash' }],
      });
      const bash = createBashTool();
      const usage = {
        inputTokens: {
          total: 1,
          noCache: 1,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      };
      const model = new MockLanguageModelV4({
        doGenerate: [
          {
            content: [
              {
                type: 'tool-call',
                toolCallId: 'read-message',
                toolName: 'bash',
                input: JSON.stringify({ command: 'cat message.txt' }),
              },
            ],
            finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
            usage,
            warnings: [],
          },
          {
            content: [{ type: 'text', text: 'The file says hello from bash.' }],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage,
            warnings: [],
          },
        ],
      });

      const settings = {
        model,
        tools: { bash },
        stopWhen: isStepCount(2),
      };
      const call = {
        experimental_sandbox: sandbox,
        prompt: 'Read message.txt.',
      };
      const result =
        api === 'generateText'
          ? await generateText({ ...settings, ...call })
          : await new ToolLoopAgent(settings).generate(call);

      expect(result.text).toBe('The file says hello from bash.');
      expect(result.steps[0].toolResults[0].output).toEqual({
        stdout: 'hello from bash',
        stderr: '',
        exitCode: 0,
      });
      expect(model.doGenerateCalls[0].tools).toEqual([
        expect.objectContaining({
          type: 'function',
          name: 'bash',
          description: bash.description,
        }),
      ]);
      expect(model.doGenerateCalls[1].prompt).toContainEqual({
        role: 'tool',
        content: [
          expect.objectContaining({
            type: 'tool-result',
            toolCallId: 'read-message',
            toolName: 'bash',
            output: {
              type: 'json',
              value: { stdout: 'hello from bash', stderr: '', exitCode: 0 },
            },
          }),
        ],
      });
    },
  );
});
