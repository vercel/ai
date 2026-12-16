import { describe, expect, test } from 'vitest';
import { executeOpenCodeShellTool } from './opencode-shell-tool';
import { createTestJustBashSandbox } from './test-helpers';

async function setup() {
  const { sandbox: session, defaultWorkingDirectory: workDir } =
    await createTestJustBashSandbox();
  await session.workspace.writeFiles({
    files: [
      {
        path: `${workDir}/project/notes.txt`,
        content: 'notes',
      },
    ],
  });
  const turn = new AbortController();
  const run = (options: { input: unknown; abortSignal?: AbortSignal }) =>
    executeOpenCodeShellTool({
      accessor: {
        getSandbox: async () => ({ session, workDir }),
        getAbortSignal: () => turn.signal,
      },
      workspaceDir: '/workspace',
      sessionId: 'ses_test',
      input: options.input,
      abortSignal: options.abortSignal ?? new AbortController().signal,
    });
  return { run, turn };
}

describe('executeOpenCodeShellTool', () => {
  test('runs the command in the sandbox and combines stdout and stderr', async () => {
    const { run } = await setup();
    const result = await run({
      input: { command: 'printf out; printf err >&2' },
    });
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "out
      err",
          "type": "text",
        },
      ]
    `);
    expect(result.output.output).toBe('out\nerr');
    expect(result.output.exitCode).toBe(0);
  });

  test('reports empty output as (no output)', async () => {
    const { run } = await setup();
    const result = await run({ input: { command: 'true' } });
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "(no output)",
          "type": "text",
        },
      ]
    `);
  });

  test('resolves workdir against the virtual workspace directory', async () => {
    const { run } = await setup();
    const result = await run({
      input: { command: 'cat notes.txt', workdir: '/workspace/project' },
    });
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "notes",
          "type": "text",
        },
      ]
    `);
  });

  test('passes the OpenCode session ID to the command', async () => {
    const { run } = await setup();
    const result = await run({
      input: { command: 'printf "$OPENCODE_SESSION_ID"' },
    });
    expect(result.output.output).toBe('ses_test');
  });

  test('stops a command that runs past its timeout', async () => {
    const { run } = await setup();
    const result = await run({ input: { command: 'sleep 5', timeout: 50 } });
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "(no output)",
          "type": "text",
        },
        {
          "text": "Command timed out after 0.05 seconds. If it needs longer and isn't waiting for input, rerun with a larger timeout.",
          "type": "text",
        },
      ]
    `);
    expect(result.output.exitCode).toBeNull();
  });

  test('throws when the tool call is aborted', async () => {
    const { run } = await setup();
    const controller = new AbortController();
    const pending = run({
      input: { command: 'sleep 5' },
      abortSignal: controller.signal,
    });
    controller.abort(new Error('aborted'));
    await expect(pending).rejects.toThrow('aborted');
  });

  test('throws when the turn is aborted', async () => {
    const { run, turn } = await setup();
    const pending = run({ input: { command: 'sleep 5', timeout: 50 } });
    turn.abort(new Error('turn aborted'));
    await expect(pending).rejects.toThrow('turn aborted');
  });

  test('rejects invalid input', async () => {
    const { run } = await setup();
    await expect(run({ input: { command: 1 } })).rejects.toThrow(
      'Shell tool input `command` must be a string.',
    );
    await expect(
      run({ input: { command: 'true', workdir: 1 } }),
    ).rejects.toThrow('Shell tool input `workdir` must be a string.');
    await expect(
      run({ input: { command: 'true', timeout: -1 } }),
    ).rejects.toThrow(
      'Shell tool input `timeout` must be a non-negative integer.',
    );
  });
});
