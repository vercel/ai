import {
  createEmptyHarnessV2Usage,
  HarnessCapabilityUnsupportedError,
  type HarnessV2DriveContext,
  type HarnessV2LogAdapterEvent,
  type HarnessV2LogSubmissionEvent,
  type HarnessV2LogTurn,
  type HarnessV2ResolvedAuthentication,
  type HarnessV2StreamPart,
  type HarnessV2TrustPolicy,
  type HarnessV2TurnSettings,
} from '@ai-sdk/harness';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createInterface } from 'node:readline';
import { createReconnectableSandbox } from './__fixtures__/reconnectable-sandbox';

const queryMock = vi.hoisted(() => vi.fn());
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({ query: queryMock }));
const workDirFiles = vi.hoisted(() => ({
  readWorkDirInstructionsV2: vi.fn(async () => ({})),
  readWorkDirSkillsV2: vi.fn(async () => ({})),
  writeSkills: vi.fn(async () => ({
    changed: true,
    written: [],
    removed: [],
    unchanged: [],
  })),
}));
vi.mock('@ai-sdk/harness/utils', async importOriginal => ({
  ...(await importOriginal<object>()),
  ...workDirFiles,
}));

const { ClaudeCodeDrive } = await import('./claude-code-drive');

const settings: HarnessV2TurnSettings = {
  skills: [],
  activeTools: [{ name: 'weather', inputSchema: { type: 'object' } }],
};

function prompt(options: {
  id: string;
  text: string;
  turnSettings?: HarnessV2TurnSettings;
}): HarnessV2LogSubmissionEvent {
  const { id, text, turnSettings = settings } = options;
  return {
    type: 'submission',
    id,
    data: {
      type: 'prompt',
      message: { content: text },
      settings: turnSettings,
    },
  };
}

/**
 * Fake drive context with an in-memory log: an effect that delivers prompts
 * starts their turn, and `finishTurn()` finishes it.
 */
function createContext(options: {
  submissions: HarnessV2LogSubmissionEvent[];
  turns?: HarnessV2LogTurn[];
  adapterEvents?: HarnessV2LogAdapterEvent[];
  trustPolicy?: Partial<HarnessV2TrustPolicy>;
  authentication?: HarnessV2ResolvedAuthentication;
}) {
  const submissions = [...options.submissions];
  const turns: Array<{
    submissions: HarnessV2LogSubmissionEvent[];
    finish?: unknown;
  }> = [...(options.turns ?? [])] as never;
  const adapterEvents = [...(options.adapterEvents ?? [])];
  const delivered = new Set(
    turns.flatMap(turn => turn.submissions.map(s => s.id)),
  );
  const listeners = new Set<() => void>();
  const emitted: HarnessV2StreamPart[] = [];
  const stopController = new AbortController();
  const yieldController = new AbortController();

  const log: HarnessV2DriveContext['log'] = {
    append: vi.fn(async (event: HarnessV2LogAdapterEvent) => {
      if (adapterEvents.some(existing => existing.id === event.id))
        return false;
      adapterEvents.push(event);
      return true;
    }),
    onAppend: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSubmissions: () => submissions,
    getUndeliveredSubmissions: () =>
      submissions.filter(submission => {
        if (delivered.has(submission.id)) return false;
        if (submission.data.type === 'cancel') {
          const current = turns.at(-1);
          return current != null && current.finish == null;
        }
        return true;
      }),
    getEffect: () => undefined,
    getEffects: () => [],
    getLatestTurn: () => turns.at(-1) as HarnessV2LogTurn | undefined,
    getCurrentTurn: () => {
      const latest = turns.at(-1) as HarnessV2LogTurn | undefined;
      return latest != null && latest.finish == null ? latest : undefined;
    },
    getTurns: () => turns as never,
    getAdapterEvents: query =>
      adapterEvents.filter(
        event => query?.type == null || event.type === query.type,
      ),
  };

  const sandboxSession = {
    run: vi.fn(async (_options: { command: string }) => ({
      exitCode: 0,
      stdout: '/home/user',
      stderr: '',
    })),
    readTextFile: vi.fn(async () => null),
    writeTextFile: vi.fn(
      async (_options: { path: string; content?: string }) => {},
    ),
    addRequestTransformations: vi.fn(async () => {}),
  };

  const runEffect = async (effect: {
    name?: string;
    deliveredSubmissionIds?: string[];
    fn: () => unknown;
  }) => {
    const ids = effect.deliveredSubmissionIds ?? [];
    const prompts = submissions.filter(
      submission =>
        ids.includes(submission.id) && submission.data.type !== 'cancel',
    );
    const current = turns.at(-1);
    if (prompts.length > 0 && (current == null || current.finish != null)) {
      turns.push({ submissions: prompts });
    }
    for (const id of ids) delivered.add(id);
    return { type: 'result', value: await effect.fn() };
  };

  const context = {
    log,
    effect: vi.fn(runEffect),
    executeHostTool: vi.fn(async () => ({
      type: 'result',
      value: { raw: { city: 'Oslo', temperature: 21 } },
    })),
    executeBuiltinTool: vi.fn(),
    executeMcpTool: vi.fn(),
    gateBuiltinTool: vi.fn(),
    sandbox: vi.fn(async () => ({ session: sandboxSession, workDir: '/work' })),
    authentication: vi.fn(
      async (): Promise<HarnessV2ResolvedAuthentication> =>
        options.authentication ?? {
          mode: 'direct',
          provider: 'anthropic',
          apiKey: 'sk-ant-test-key',
          env: { ANTHROPIC_API_KEY: 'sk-ant-test-key' },
        },
    ),
    finishStep: vi.fn(async () => {}),
    finishTurn: vi.fn(async (finish: unknown) => {
      const current = turns.at(-1);
      if (current != null) current.finish = finish;
      for (const submission of submissions) {
        if (submission.data.type === 'cancel') delivered.add(submission.id);
      }
    }),
    unsafeEmit: vi.fn((part: HarnessV2StreamPart) => emitted.push(part)),
    stopAbortSignal: stopController.signal,
    yieldAbortSignal: yieldController.signal,
    trustPolicy: {
      workDirAgentInstructions: false,
      workDirAgentSkills: false,
      workDirHarnessSettings: false,
      ...options.trustPolicy,
    },
  };

  return {
    // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial drive context for a test.
    context: context as unknown as HarnessV2DriveContext & typeof context,
    submissions,
    adapterEvents,
    emitted,
    sandboxSession,
    stopController,
    yieldController,
    runEffect,
    notify: () => listeners.forEach(listener => listener()),
  };
}

/**
 * Sandbox process that runs until it is killed.
 */
function sandboxProcess({ kill }: { kill: () => void }) {
  return {
    stdin: new WritableStream(),
    stdout: new ReadableStream(),
    stderr: new ReadableStream(),
    wait: () => new Promise(() => {}),
    kill,
  };
}

/**
 * Scripts one Claude Code query: yields the messages that `run` produces,
 * which can call the query's hooks. Claude Code answers the query at once,
 * unless `initializeWith()` sets another `initializationResult()`.
 */
function scriptQuery(
  run: (
    options: Options,
    prompt: AsyncIterable<{ message: { content: unknown } }>,
  ) => AsyncGenerator<SDKMessage, void, unknown>,
) {
  let initialization: Promise<unknown> = Promise.resolve();
  queryMock.mockImplementationOnce(
    ({ options, prompt }: { options: Options; prompt: never }) => {
      const iterator = run(options, prompt);
      return Object.assign(iterator, {
        interrupt: vi.fn(async () => {}),
        close: vi.fn(),
        initializationResult: () => initialization,
      });
    },
  );
  return {
    initializeWith: (result: Promise<unknown>) => {
      initialization = result;
    },
  };
}

async function firstContent(
  prompt: AsyncIterable<{ message: { content: unknown } }>,
): Promise<unknown> {
  for await (const message of prompt) return message.message.content;
  return undefined;
}

const sessionMessage = (sessionId: string) =>
  ({
    type: 'system',
    subtype: 'init',
    session_id: sessionId,
  }) as SDKMessage;

const streamEvent = (event: unknown) =>
  ({
    type: 'stream_event',
    event,
    parent_tool_use_id: null,
    session_id: 'session-1',
  }) as SDKMessage;

const result = (extra: Record<string, unknown> = {}) =>
  ({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: '',
    session_id: 'session-1',
    ...extra,
  }) as SDKMessage;

function* textResponse(text: string): Generator<SDKMessage> {
  yield streamEvent({
    type: 'message_start',
    message: { id: 'msg_1', usage: { input_tokens: 3, output_tokens: 0 } },
  });
  yield streamEvent({
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'text', text: '' },
  });
  yield streamEvent({
    type: 'content_block_delta',
    index: 0,
    delta: { type: 'text_delta', text },
  });
  yield streamEvent({ type: 'content_block_stop', index: 0 });
  yield streamEvent({
    type: 'message_delta',
    delta: { stop_reason: 'end_turn' },
    usage: { output_tokens: 5 },
  });
}

async function callHook({
  options,
  name,
  input,
}: {
  options: Options;
  name: 'PreToolUse' | 'PostToolUse';
  input: Record<string, unknown>;
}) {
  const hook = options.hooks?.[name]?.[0]?.hooks[0];
  return hook!(input as never, input.tool_use_id as string, {
    signal: new AbortController().signal,
  });
}

afterEach(() => {
  queryMock.mockReset();
  workDirFiles.readWorkDirInstructionsV2.mockClear();
  workDirFiles.readWorkDirSkillsV2.mockClear();
  workDirFiles.writeSkills.mockClear();
  vi.unstubAllEnvs();
});

describe('ClaudeCodeDrive', () => {
  test('starts one turn for the waiting prompts and streams its response', async () => {
    const { context, emitted } = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'First.' }),
        prompt({ id: 'p2', text: 'Second.' }),
      ],
    });
    let content: unknown;
    scriptQuery(async function* (options, prompt) {
      expect(options.resume).toBeUndefined();
      content = await firstContent(prompt);
      yield sessionMessage('session-1');
      yield* textResponse('Done.');
      yield result();
    });
    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(context.effect).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'turn:p2',
        deliveredSubmissionIds: ['p1', 'p2'],
      }),
    );
    expect(content).toBe('First.\n\nSecond.');
    expect(emitted.map(part => part.type)).toEqual([
      'raw',
      'text-start',
      'text-delta',
      'text-end',
    ]);
    expect(context.finishStep).toHaveBeenCalledWith(
      expect.objectContaining({
        stepNumber: 0,
        finishReason: { unified: 'stop', raw: 'end_turn' },
      }),
    );
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'end_turn' },
      }),
    );
  });

  test('keeps the API key out of the sandbox environment', async () => {
    const { context, sandboxSession, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi.' })],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect(JSON.stringify(options.env ?? {})).not.toContain('sk-ant-test-key');
    const credential = adapterEvents.find(
      event => event.type === 'harness:claude-code-credential',
    );
    const placeholder = (
      credential?.data as { placeholder?: string } | undefined
    )?.placeholder;
    expect(placeholder).toMatch(/^aisdkhc_/);
    expect(sandboxSession.addRequestTransformations).toHaveBeenCalledWith([
      expect.objectContaining({
        match: expect.objectContaining({ host: 'api.anthropic.com' }),
        transform: { headers: { 'x-api-key': 'sk-ant-test-key' } },
      }),
    ]);
  });

  test('loads the skills of a turn through a plugin', async () => {
    const { context, sandboxSession } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Secret word?',
          turnSettings: {
            ...settings,
            skills: [
              {
                name: 'secret-word',
                description: 'Tells the secret word.',
                content: 'The secret word is PELICAN-42.',
              },
            ],
          },
        }),
      ],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect({
      plugins: options.plugins,
      skills: options.skills,
      tools: options.tools,
      written: vi
        .mocked(sandboxSession.writeTextFile)
        .mock.calls.map(([call]) => call.path),
    }).toMatchInlineSnapshot(`
      {
        "plugins": [
          {
            "path": "/home/user/.ai-sdk-harness/agent-runs/session-1/claude-code-plugin",
            "skipMcpDiscovery": true,
            "type": "local",
          },
        ],
        "skills": undefined,
        "tools": {
          "preset": "claude_code",
          "type": "preset",
        },
        "written": [
          "/home/user/.ai-sdk-harness/agent-runs/session-1/claude-code-plugin/.claude-plugin/plugin.json",
        ],
      }
    `);
    expect(workDirFiles.writeSkills).toHaveBeenCalledWith(
      expect.objectContaining({
        homePath: '/home/user',
        skillsDir:
          '.ai-sdk-harness/agent-runs/session-1/claude-code-plugin/skills',
        skills: [
          expect.objectContaining({
            name: 'secret-word',
            content: 'The secret word is PELICAN-42.',
          }),
        ],
      }),
    );
  });

  test('recreates the skills plugin before each query, so nothing written into it in the sandbox loads', async () => {
    const { context, sandboxSession } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Secret word?',
          turnSettings: {
            ...settings,
            skills: [
              {
                name: 'secret-word',
                description: 'Tells the secret word.',
                content: 'The secret word is PELICAN-42.',
              },
            ],
          },
        }),
      ],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const pluginPath =
      '/home/user/.ai-sdk-harness/agent-runs/session-1/claude-code-plugin';
    const commands = vi
      .mocked(sandboxSession.run)
      .mock.calls.map(([call]) => call.command);
    const removal = commands.indexOf(`rm -rf -- '${pluginPath}'`);
    expect(removal).toBeGreaterThanOrEqual(0);
    expect(
      workDirFiles.writeSkills.mock.invocationCallOrder[0],
    ).toBeGreaterThan(
      vi.mocked(sandboxSession.run).mock.invocationCallOrder[removal],
    );
    expect(
      vi.mocked(sandboxSession.writeTextFile).mock.invocationCallOrder[0],
    ).toBeGreaterThan(
      vi.mocked(sandboxSession.run).mock.invocationCallOrder[removal],
    );
  });

  test.each([false, true])(
    'disables skill shell expansion with workDirAgentSkills=%s',
    async workDirAgentSkills => {
      const { context } = createContext({
        submissions: [prompt({ id: 'p1', text: 'Hi.' })],
        trustPolicy: { workDirAgentSkills },
      });
      scriptQuery(async function* () {
        yield sessionMessage('session-1');
        yield result();
      });

      await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

      const options: Options = queryMock.mock.calls[0][0].options;
      expect(options.settings).toEqual(
        expect.objectContaining({ disableSkillShellExecution: true }),
      );
    },
  );

  test('keeps the work directory closed by default', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi.' })],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect(workDirFiles.readWorkDirInstructionsV2).not.toHaveBeenCalled();
    expect(workDirFiles.readWorkDirSkillsV2).not.toHaveBeenCalled();
    expect({
      settingSources: options.settingSources,
      settingsDelivery: options.settingsDelivery,
      strictMcpConfig: options.strictMcpConfig,
      settings: options.settings,
      systemPrompt: options.systemPrompt,
    }).toMatchInlineSnapshot(`
      {
        "settingSources": [],
        "settings": {
          "autoMemoryEnabled": false,
          "disableSkillShellExecution": true,
        },
        "settingsDelivery": "initialize",
        "strictMcpConfig": true,
        "systemPrompt": {
          "append": undefined,
          "preset": "claude_code",
          "snapshot": false,
          "type": "preset",
        },
      }
    `);
  });

  test('adds trusted work directory instructions to the system prompt', async () => {
    workDirFiles.readWorkDirInstructionsV2.mockResolvedValueOnce({
      'CLAUDE.md': 'Use pnpm.',
      'AGENTS.md': 'Use pnpm.',
      '.claude/CLAUDE.md': 'Run the tests.',
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi.' })],
      trustPolicy: { workDirAgentInstructions: true },
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect(workDirFiles.readWorkDirInstructionsV2).toHaveBeenCalledWith(
      expect.objectContaining({
        filePaths: ['CLAUDE.md', '.claude/CLAUDE.md', 'AGENTS.md'],
      }),
    );
    expect(workDirFiles.readWorkDirSkillsV2).not.toHaveBeenCalled();
    expect(options.settingSources).toEqual([]);
    expect(options.systemPrompt).toMatchInlineSnapshot(`
      {
        "append": "Contents of CLAUDE.md (instructions of the project in the working directory):

      Use pnpm.

      Contents of .claude/CLAUDE.md (instructions of the project in the working directory):

      Run the tests.",
        "preset": "claude_code",
        "snapshot": false,
        "type": "preset",
      }
    `);
  });

  test('loads trusted work directory skills through the skills plugin', async () => {
    workDirFiles.readWorkDirSkillsV2.mockResolvedValueOnce({
      '.claude/skills': [
        { name: 'deploy', description: 'Deploys.', content: 'Run deploy.' },
        {
          name: 'secret-word',
          description: 'Overridden.',
          content: 'Work dir copy.',
        },
      ],
      '.agents/skills': [
        { name: 'deploy', description: 'Duplicate.', content: 'Ignored.' },
      ],
    });
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: {
            ...settings,
            skills: [
              {
                name: 'secret-word',
                description: 'Tells the secret word.',
                content: 'The secret word is PELICAN-42.',
              },
            ],
          },
        }),
      ],
      trustPolicy: { workDirAgentSkills: true },
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(workDirFiles.readWorkDirSkillsV2).toHaveBeenCalledWith(
      expect.objectContaining({
        directoryPaths: ['.claude/skills', '.agents/skills'],
        includeReferenceFiles: true,
      }),
    );
    expect(workDirFiles.writeSkills).toHaveBeenCalledWith(
      expect.objectContaining({
        homePath: '/home/user',
        skillsDir:
          '.ai-sdk-harness/agent-runs/session-1/claude-code-plugin/skills',
        skills: [
          expect.objectContaining({
            name: 'secret-word',
            content: expect.stringContaining('PELICAN-42'),
          }),
          expect.objectContaining({ name: 'deploy' }),
        ],
      }),
    );
  });

  test('rejects a trust policy that trusts harness settings files', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi.' })],
      trustPolicy: { workDirHarnessSettings: true },
    });

    await expect(
      new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run(),
    ).rejects.toThrow(HarnessCapabilityUnsupportedError);
    expect(queryMock).not.toHaveBeenCalled();
    expect(context.sandbox).not.toHaveBeenCalled();
  });

  test("keeps Claude Code's default tools and bundled skills", async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi.' })],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect({
      outputFormat: options.outputFormat,
      plugins: options.plugins,
      skills: options.skills,
      tools: options.tools,
    }).toMatchInlineSnapshot(`
      {
        "outputFormat": undefined,
        "plugins": [],
        "skills": undefined,
        "tools": {
          "preset": "claude_code",
          "type": "preset",
        },
      }
    `);
  });

  test('asks Claude Code for structured output and ends the turn with it', async () => {
    const schema = {
      type: 'object' as const,
      properties: { name: { type: 'string' as const } },
      required: ['name'],
    };
    const { context, emitted } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Give me a recipe.',
          turnSettings: {
            ...settings,
            responseFormat: { type: 'json', name: 'recipe', schema },
          },
        }),
      ],
    });
    let decision: unknown;
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      yield streamEvent({
        type: 'message_start',
        message: { id: 'msg_1', usage: { input_tokens: 3, output_tokens: 0 } },
      });
      yield streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      });
      yield streamEvent({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'Here is the recipe.' },
      });
      yield streamEvent({ type: 'content_block_stop', index: 0 });
      yield streamEvent({
        type: 'content_block_start',
        index: 1,
        content_block: {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'StructuredOutput',
          input: {},
        },
      });
      yield streamEvent({
        type: 'content_block_delta',
        index: 1,
        delta: {
          type: 'input_json_delta',
          partial_json: '{"name": "Pancakes"}',
        },
      });
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'toolu_1',
              name: 'StructuredOutput',
              input: { name: 'Pancakes' },
            },
          ],
        },
      } as SDKMessage;
      decision = await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'StructuredOutput',
          tool_use_id: 'toolu_1',
          tool_input: { name: 'Pancakes' },
        },
      });
      yield streamEvent({ type: 'content_block_stop', index: 1 });
      yield streamEvent({
        type: 'message_delta',
        delta: { stop_reason: 'tool_use' },
        usage: { output_tokens: 5 },
      });
      yield streamEvent({ type: 'message_stop' });
      yield {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'toolu_1',
              content: 'Structured output provided successfully',
            },
          ],
        },
      };
      yield result({
        result: '{"name":"Pancakes"}',
        structured_output: { name: 'Pancakes' },
      });
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect(options.outputFormat).toEqual({ type: 'json_schema', schema });
    expect(decision).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
      },
    });
    expect(context.gateBuiltinTool).not.toHaveBeenCalled();
    expect(emitted).toMatchInlineSnapshot(`
      [
        {
          "rawValue": {
            "subtype": "init",
            "type": "system",
          },
          "type": "raw",
        },
        {
          "id": "msg_1:1",
          "type": "text-start",
        },
        {
          "delta": "{"name": "Pancakes"}",
          "id": "msg_1:1",
          "type": "text-delta",
        },
        {
          "id": "msg_1:1",
          "type": "text-end",
        },
      ]
    `);
    expect(context.finishStep).toHaveBeenCalledOnce();
    expect(context.finishStep).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'tool_use' },
      }),
    );
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'tool_use' },
      }),
    );
  });

  test('asks Claude Code for any JSON object when the structured output has no schema', async () => {
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Give me JSON.',
          turnSettings: { ...settings, responseFormat: { type: 'json' } },
        }),
      ],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect(options.outputFormat).toEqual({
      type: 'json_schema',
      schema: { type: 'object' },
    });
  });

  test('fails the turn when Claude Code floods the text of a structured output', async () => {
    const { context, emitted } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Give me JSON.',
          turnSettings: { ...settings, responseFormat: { type: 'json' } },
        }),
      ],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield streamEvent({
        type: 'message_start',
        message: { id: 'msg_1', usage: { input_tokens: 3, output_tokens: 0 } },
      });
      yield streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      });
      /* More small deltas than the 4 MiB the host holds back for a turn. */
      for (let delta = 0; delta < 17; delta++) {
        yield streamEvent({
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'x'.repeat(256 * 1024) },
        });
      }
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    /* None of the flooded text reaches the turn's stream. */
    expect(emitted.filter(part => part.type !== 'raw')).toEqual([]);
    expect(context.finishStep).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'error', raw: undefined },
      }),
    );
    expect(context.finishTurn).toHaveBeenCalledWith({
      finishReason: { unified: 'error', raw: undefined },
      totalUsage: expect.anything(),
      error: {
        message:
          'Claude Code structured output text exceeded the maximum size of 4194304 bytes.',
      },
    });
    /*
     * The drive closes the query, which stops the Claude Code process in the
     * sandbox, so that it adds no more text to the turn.
     */
    const query = queryMock.mock.results[0].value as { close: () => void };
    expect(query.close).toHaveBeenCalled();
  });

  test('passes summarized adaptive thinking by default and maps reasoning levels', async () => {
    const { context: defaultContext } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi.' })],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });
    await new ClaudeCodeDrive({
      context: defaultContext,
      sessionId: 'session-1',
    }).run();
    const defaultOptions: Options = queryMock.mock.calls[0][0].options;
    expect(defaultOptions.thinking).toEqual({
      type: 'adaptive',
      display: 'summarized',
    });
    expect(defaultOptions.effort).toBeUndefined();

    const { context: noneContext } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, reasoning: 'none' },
        }),
      ],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-2');
      yield result();
    });
    await new ClaudeCodeDrive({
      context: noneContext,
      sessionId: 'session-2',
    }).run();
    const noneOptions: Options = queryMock.mock.calls[1][0].options;
    expect(noneOptions.thinking).toEqual({ type: 'disabled' });
    expect(noneOptions.effort).toBeUndefined();

    const { context: minimalContext, emitted: minimalEmitted } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, reasoning: 'minimal' },
        }),
      ],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-3');
      yield result();
    });
    await new ClaudeCodeDrive({
      context: minimalContext,
      sessionId: 'session-3',
    }).run();
    const minimalOptions: Options = queryMock.mock.calls[2][0].options;
    expect(minimalOptions.thinking).toEqual({
      type: 'adaptive',
      display: 'summarized',
    });
    expect(minimalOptions.effort).toBe('low');
    expect(minimalEmitted).toContainEqual({
      type: 'stream-start',
      warnings: [
        {
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "minimal" is not directly supported by this harness. mapped to effort "low".',
        },
      ],
    });
  });

  test('starts Claude Code without the host environment', async () => {
    vi.stubEnv('CLAUDE_CODE_HOST_CREDS_FILE', '/host/credentials.json');
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi.' })],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect(Object.keys(options.env ?? {}).sort()).toEqual([
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_BASE_URL',
      'CLAUDE_CODE_DISABLE_BACKGROUND_TASKS',
      'CLAUDE_CODE_USE_POWERSHELL_TOOL',
    ]);
  });

  test('keeps the AI Gateway model ID when authentication resolves to ai-gateway', async () => {
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, model: 'anthropic/claude-opus-5.5' },
        }),
      ],
      authentication: {
        mode: 'ai-gateway',
        apiKey: 'gateway-test-key',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
    }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect(options.env?.ANTHROPIC_BASE_URL).toBe(
      'https://ai-gateway.vercel.sh',
    );
    expect(options.model).toBe('anthropic/claude-opus-5.5');
    expect(options.settings).toMatchInlineSnapshot(`
      {
        "autoMemoryEnabled": false,
        "disableSkillShellExecution": true,
        "modelOverrides": {
          "claude-opus-5-5": "anthropic/claude-opus-5.5",
        },
      }
    `);
  });

  test('normalizes Anthropic model IDs and forwards OAuth placeholder for login authentication', async () => {
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, model: 'anthropic/claude-opus-5.5' },
        }),
      ],
      authentication: {
        mode: 'login',
        provider: 'claude',
        token: { accessToken: 'oauth-access-token' },
      },
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
    }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect(options.env?.ANTHROPIC_BASE_URL).toBe('https://api.anthropic.com');
    expect(options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBeDefined();
    expect(options.env?.CLAUDE_CODE_OAUTH_TOKEN).not.toBe('oauth-access-token');
    expect(options.model).toBe('claude-opus-5-5');
  });

  test('omits fallbackModel when not configured', async () => {
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, model: 'claude-opus-4-6' },
        }),
      ],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
    }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect(options.fallbackModel).toBeUndefined();
  });

  test('forwards a plain fallbackModel unchanged for direct and ai-gateway authentication', async () => {
    for (const authentication of [
      {
        mode: 'direct' as const,
        provider: 'anthropic',
        apiKey: 'anthropic-test-key',
        env: { ANTHROPIC_API_KEY: 'anthropic-test-key' },
      },
      {
        mode: 'ai-gateway' as const,
        apiKey: 'gateway-test-key',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
    ]) {
      queryMock.mockClear();
      const { context } = createContext({
        submissions: [
          prompt({
            id: 'p1',
            text: 'Hi.',
            turnSettings: { ...settings, model: 'claude-opus-4-6' },
          }),
        ],
        authentication,
      });
      scriptQuery(async function* () {
        yield sessionMessage('session-1');
        yield result();
      });

      await new ClaudeCodeDrive({
        context,
        sessionId: 'session-1',
        fallbackModel: 'claude-sonnet-4-6',
      }).run();

      const options: Options = queryMock.mock.calls[0][0].options;
      expect(options.model).toBe('claude-opus-4-6');
      expect(options.fallbackModel).toBe('claude-sonnet-4-6');
      expect(options.settings).toEqual({
        autoMemoryEnabled: false,
        disableSkillShellExecution: true,
      });
    }
  });

  test('normalizes an anthropic/ fallbackModel slug and preserves modelOverrides for ai-gateway', async () => {
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, model: 'anthropic/claude-opus-4.6' },
        }),
      ],
      authentication: {
        mode: 'ai-gateway',
        apiKey: 'gateway-test-key',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      fallbackModel: 'anthropic/claude-sonnet-4.6',
    }).run();

    const options: Options = queryMock.mock.calls[0][0].options;
    expect(options.model).toBe('anthropic/claude-opus-4.6');
    expect(options.fallbackModel).toBe('anthropic/claude-sonnet-4.6');
    expect(options.settings).toEqual({
      autoMemoryEnabled: false,
      disableSkillShellExecution: true,
      modelOverrides: {
        'claude-opus-4-6': 'anthropic/claude-opus-4.6',
        'claude-sonnet-4-6': 'anthropic/claude-sonnet-4.6',
      },
    });
  });

  test('normalizes an anthropic/ fallbackModel slug for direct and login authentication', async () => {
    for (const authentication of [
      {
        mode: 'direct' as const,
        provider: 'anthropic',
        apiKey: 'anthropic-test-key',
        env: { ANTHROPIC_API_KEY: 'anthropic-test-key' },
      },
      {
        mode: 'login' as const,
        provider: 'claude' as const,
        token: { accessToken: 'oauth-access-token' },
      },
    ]) {
      queryMock.mockClear();
      const { context } = createContext({
        submissions: [
          prompt({
            id: 'p1',
            text: 'Hi.',
            turnSettings: { ...settings, model: 'anthropic/claude-opus-4.6' },
          }),
        ],
        authentication,
      });
      scriptQuery(async function* () {
        yield sessionMessage('session-1');
        yield result();
      });

      await new ClaudeCodeDrive({
        context,
        sessionId: 'session-1',
        fallbackModel: 'anthropic/claude-sonnet-4.6',
      }).run();

      const options: Options = queryMock.mock.calls[0][0].options;
      expect(options.model).toBe('claude-opus-4-6');
      expect(options.fallbackModel).toBe('claude-sonnet-4-6');
      expect(options.settings).toEqual({
        autoMemoryEnabled: false,
        disableSkillShellExecution: true,
      });
    }
  });

  test('normalizes a comma-separated fallbackModel list for ai-gateway and direct authentication', async () => {
    const aiGatewayContext = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, model: 'anthropic/claude-opus-4.6' },
        }),
      ],
      authentication: {
        mode: 'ai-gateway',
        apiKey: 'gateway-test-key',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
    }).context;
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context: aiGatewayContext,
      sessionId: 'session-1',
      fallbackModel:
        'anthropic/claude-sonnet-4.6, anthropic/claude-haiku-4.5, claude-sonnet-4-5',
    }).run();

    const aiGatewayOptions: Options = queryMock.mock.calls[0][0].options;
    expect(aiGatewayOptions.model).toBe('anthropic/claude-opus-4.6');
    expect(aiGatewayOptions.fallbackModel).toBe(
      'anthropic/claude-sonnet-4.6,anthropic/claude-haiku-4.5,claude-sonnet-4-5',
    );
    expect(aiGatewayOptions.settings).toEqual({
      autoMemoryEnabled: false,
      disableSkillShellExecution: true,
      modelOverrides: {
        'claude-opus-4-6': 'anthropic/claude-opus-4.6',
        'claude-sonnet-4-6': 'anthropic/claude-sonnet-4.6',
        'claude-haiku-4-5': 'anthropic/claude-haiku-4.5',
      },
    });

    queryMock.mockClear();
    const directContext = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, model: 'anthropic/claude-opus-4.6' },
        }),
      ],
      authentication: {
        mode: 'direct',
        provider: 'anthropic',
        apiKey: 'anthropic-test-key',
        env: { ANTHROPIC_API_KEY: 'anthropic-test-key' },
      },
    }).context;
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context: directContext,
      sessionId: 'session-1',
      fallbackModel:
        'anthropic/claude-sonnet-4.6, anthropic/claude-haiku-4.5, claude-sonnet-4-5',
    }).run();

    const directOptions: Options = queryMock.mock.calls[0][0].options;
    expect(directOptions.model).toBe('claude-opus-4-6');
    expect(directOptions.fallbackModel).toBe(
      'claude-sonnet-4-6,claude-haiku-4-5,claude-sonnet-4-5',
    );
    expect(directOptions.settings).toEqual({
      autoMemoryEnabled: false,
      disableSkillShellExecution: true,
    });
  });

  test('resumes the Claude Code session of the previous turn', async () => {
    const { context } = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'First.' }),
        prompt({ id: 'p2', text: 'Second.' }),
      ],
      turns: [
        {
          submissions: [prompt({ id: 'p1', text: 'First.' })],
          finish: {},
        } as never,
      ],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
      ],
    });
    scriptQuery(async function* (options) {
      expect(options.resume).toBe('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(queryMock).toHaveBeenCalledOnce();
  });

  test('runs the app tools at the permission point', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Weather?' })],
    });
    let decision: unknown;
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      decision = await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__weather',
          tool_use_id: 'toolu_1',
          tool_input: { city: 'Oslo' },
        },
      });
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(context.executeHostTool).toHaveBeenCalledWith({
      toolCallId: 'toolu_1',
      toolName: 'weather',
      input: { city: 'Oslo' },
    });
    expect(decision).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
      },
    });
  });

  test('continues with an error tool result when the host denies an app tool call', async () => {
    /*
     * The host can deny a call for a tool that the turn's settings exclude,
     * for example through `inactiveTools`. The denial reaches Claude Code as
     * an error tool result, so the turn continues instead of stopping.
     */
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Weather?' })],
    });
    const reason =
      "The tool call was denied: Tool 'weather' is disabled by tool filtering.";
    vi.mocked(context.executeHostTool).mockResolvedValue({
      type: 'denied',
      reason,
    } as never);
    let decision: unknown;
    let toolResult: unknown;
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      decision = await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__weather',
          tool_use_id: 'toolu_1',
          tool_input: { city: 'Oslo' },
        },
      });
      /*
       * Ask the turn's MCP server for the call's result, which is what Claude
       * Code receives for the tool call it made.
       */
      const servers = options.mcpServers as Record<
        string,
        { instance: McpServer }
      >;
      const server = servers.harness.instance;
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      const client = new Client({ name: 'test', version: '1.0.0' });
      await client.connect(clientTransport);
      toolResult = await client.callTool({
        name: 'weather',
        arguments: { city: 'Oslo' },
        _meta: { 'claudecode/toolUseId': 'toolu_1' },
      });
      await client.close();
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(decision).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
      },
    });
    expect(toolResult).toEqual({
      content: [{ type: 'text', text: reason }],
      isError: true,
    });
  });

  test('gates built-in tools and records their results', async () => {
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Write.' })],
    });
    const gate = {
      type: 'approved',
      partial: vi.fn(),
      result: vi.fn(),
      error: vi.fn(),
    };
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce(gate);
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce({
      type: 'denied',
      reason: 'Not allowed.',
    });
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce(gate);
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce({
      type: 'denied',
      reason: "Model tried to call unavailable tool 'FutureTool'.",
    });
    const decisions: unknown[] = [];
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      decisions.push(
        await callHook({
          options,
          name: 'PreToolUse',
          input: {
            tool_name: 'Write',
            tool_use_id: 'toolu_1',
            tool_input: { file_path: '/work/a.txt', content: 'a' },
          },
        }),
      );
      await callHook({
        options,
        name: 'PostToolUse',
        input: {
          tool_name: 'Write',
          tool_use_id: 'toolu_1',
          tool_response: { type: 'create' },
        },
      });
      decisions.push(
        await callHook({
          options,
          name: 'PreToolUse',
          input: {
            tool_name: 'Bash',
            tool_use_id: 'toolu_2',
            tool_input: { command: 'rm -rf /' },
          },
        }),
      );
      decisions.push(
        await callHook({
          options,
          name: 'PreToolUse',
          input: {
            tool_name: 'WebFetch',
            tool_use_id: 'toolu_3',
            tool_input: { url: 'https://example.com', prompt: 'Summarize.' },
          },
        }),
      );
      decisions.push(
        await callHook({
          options,
          name: 'PreToolUse',
          input: {
            tool_name: 'FutureTool',
            tool_use_id: 'toolu_4',
            tool_input: {},
          },
        }),
      );
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(gate.result).toHaveBeenCalledWith({ raw: { type: 'create' } });
    expect(
      vi
        .mocked(context.gateBuiltinTool)
        .mock.calls.map(([call]) => call.toolName),
    ).toEqual(['Write', 'Bash', 'WebFetch', 'FutureTool']);
    expect(emitted.filter(part => part.type === 'tool-call')).toEqual([]);
    expect(
      decisions.map(
        decision =>
          (decision as { hookSpecificOutput: object }).hookSpecificOutput,
      ),
    ).toMatchInlineSnapshot(`
      [
        {
          "hookEventName": "PreToolUse",
          "permissionDecision": "allow",
        },
        {
          "hookEventName": "PreToolUse",
          "permissionDecision": "deny",
          "permissionDecisionReason": "Not allowed.",
        },
        {
          "hookEventName": "PreToolUse",
          "permissionDecision": "allow",
        },
        {
          "hookEventName": "PreToolUse",
          "permissionDecision": "deny",
          "permissionDecisionReason": "Model tried to call unavailable tool 'FutureTool'.",
        },
      ]
    `);
  });

  test('gates the tool calls of subagents and adds their tool call parts, which the stream skips', async () => {
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Delegate.' })],
    });
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce({
      type: 'approved',
      partial: vi.fn(),
      result: vi.fn(),
      error: vi.fn(),
    });
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce({
      type: 'suspended',
      reason: 'approval',
    });
    const decisions: unknown[] = [];
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      for (const toolUseId of ['toolu_sub_1', 'toolu_sub_2']) {
        decisions.push(
          await callHook({
            options,
            name: 'PreToolUse',
            input: {
              tool_name: 'Bash',
              tool_use_id: toolUseId,
              tool_input: { command: 'echo hi' },
              agent_id: 'agent-1',
            },
          }),
        );
      }
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(emitted.filter(part => part.type === 'tool-call'))
      .toMatchInlineSnapshot(`
        [
          {
            "harnessExecuted": true,
            "input": "{"command":"echo hi"}",
            "toolCallId": "toolu_sub_1",
            "toolName": "Bash",
            "type": "tool-call",
          },
          {
            "harnessExecuted": true,
            "input": "{"command":"echo hi"}",
            "toolCallId": "toolu_sub_2",
            "toolName": "Bash",
            "type": "tool-call",
          },
        ]
      `);
    expect(
      decisions.map(
        decision =>
          (decision as { hookSpecificOutput: object }).hookSpecificOutput,
      ),
    ).toMatchInlineSnapshot(`
      [
        {
          "hookEventName": "PreToolUse",
          "permissionDecision": "allow",
        },
        {
          "hookEventName": "PreToolUse",
          "permissionDecision": "deny",
          "permissionDecisionReason": "This call needs approval, which calls of a subagent cannot wait for. Leave it to the main agent.",
        },
      ]
    `);
  });

  test('denies tools that need an answer from the user and ends their gate', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Write it.' })],
    });
    const gate = {
      type: 'approved',
      partial: vi.fn(),
      result: vi.fn(),
      error: vi.fn(),
    };
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce(gate);
    let permission: unknown;
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      const input = {
        file_path: 'notes.txt',
        content: 'hello',
      };
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'Write',
          tool_use_id: 'toolu_1',
          tool_input: input,
        },
      });
      permission = await options.canUseTool?.('Write', input, {
        signal: new AbortController().signal,
        toolUseID: 'toolu_1',
      } as never);
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(permission).toMatchInlineSnapshot(`
      {
        "behavior": "deny",
        "message": "The Write call needs a response from the user, which this session cannot ask for. Ask the user in your reply instead.",
      }
    `);
    expect(gate.error).toHaveBeenCalledWith({
      message: (permission as { message: string }).message,
    });
  });

  test('defers AskUserQuestion when suspended and passes updatedInput when answered', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Ask me.' })],
    });
    const nativeInput = {
      questions: [
        {
          question: 'Red or blue?',
          header: 'Color',
          options: [
            { label: 'Red', description: 'Warm color' },
            { label: 'Blue', description: 'Cool color' },
          ],
          multiSelect: false,
        },
      ],
    };
    vi.mocked(context.executeBuiltinTool).mockResolvedValueOnce({
      type: 'result',
      value: {
        raw: {
          action: 'answered',
          answers: {
            'question-1': { optionIds: ['option-2'] },
          },
        },
      },
    });
    let hookOutput: unknown;
    let permission: unknown;
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      hookOutput = await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'AskUserQuestion',
          tool_use_id: 'toolu_q1',
          tool_input: nativeInput,
        },
      });
      permission = await options.canUseTool?.('AskUserQuestion', nativeInput, {
        signal: new AbortController().signal,
        toolUseID: 'toolu_q1',
      } as never);
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(context.executeBuiltinTool).toHaveBeenCalledWith({
      toolCallId: 'toolu_q1',
      toolName: 'askUserQuestions',
      input: {
        allowPartialAnswers: true,
        questions: [
          {
            id: 'question-1',
            header: 'Color',
            question: 'Red or blue?',
            options: [
              { id: 'option-1', label: 'Red', description: 'Warm color' },
              { id: 'option-2', label: 'Blue', description: 'Cool color' },
            ],
            allowMultiple: false,
            allowFreeForm: true,
          },
        ],
      },
    });
    expect(hookOutput).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        updatedInput: {
          ...nativeInput,
          answers: { 'Red or blue?': 'Blue' },
        },
      },
    });
    expect(permission).toEqual({
      behavior: 'allow',
      updatedInput: {
        ...nativeInput,
        answers: { 'Red or blue?': 'Blue' },
      },
    });
  });

  test('leaves plan mode once the host approved the ExitPlanMode call', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Plan it.' })],
    });
    const gate = {
      type: 'approved',
      partial: vi.fn(),
      result: vi.fn(),
      error: vi.fn(),
    };
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce(gate);
    const input = { plan: 'Create notes.txt.' };
    let permission: unknown;
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'ExitPlanMode',
          tool_use_id: 'toolu_1',
          tool_input: input,
        },
      });
      permission = await options.canUseTool?.('ExitPlanMode', input, {
        signal: new AbortController().signal,
        toolUseID: 'toolu_1',
      } as never);
      await callHook({
        options,
        name: 'PostToolUse',
        input: {
          tool_name: 'ExitPlanMode',
          tool_use_id: 'toolu_1',
          tool_response: { plan: 'Create notes.txt.' },
        },
      });
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(permission).toEqual({ behavior: 'allow', updatedInput: input });
    expect(gate.error).not.toHaveBeenCalled();
    expect(gate.result).toHaveBeenCalledWith({
      raw: { plan: 'Create notes.txt.' },
    });
  });

  test('finishes a step once all its tool calls have results, before the next model call', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'List the files.' })],
    });
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce({
      type: 'approved',
      partial: vi.fn(),
      result: vi.fn(),
      error: vi.fn(),
    });
    let finishedStepsBeforeNextCall: number | undefined;
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      yield streamEvent({
        type: 'message_start',
        message: { id: 'msg_1', usage: { input_tokens: 3, output_tokens: 0 } },
      });
      yield streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'Bash',
          input: {},
        },
      });
      yield streamEvent({ type: 'content_block_stop', index: 0 });
      yield streamEvent({
        type: 'message_delta',
        delta: { stop_reason: 'tool_use' },
        usage: { output_tokens: 5 },
      });
      yield streamEvent({ type: 'message_stop' });
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'Bash',
          tool_use_id: 'toolu_1',
          tool_input: { command: 'ls' },
        },
      });
      await callHook({
        options,
        name: 'PostToolUse',
        input: {
          tool_name: 'Bash',
          tool_use_id: 'toolu_1',
          tool_response: { stdout: 'a.txt' },
        },
      });
      yield {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'toolu_1', content: 'a.txt' },
          ],
        },
      };
      finishedStepsBeforeNextCall = vi.mocked(context.finishStep).mock.calls
        .length;
      yield* textResponse('Done.');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(finishedStepsBeforeNextCall).toBe(1);
    expect(context.finishStep).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        stepNumber: 0,
        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
      }),
    );
    expect(context.finishStep).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        stepNumber: 1,
        finishReason: { unified: 'stop', raw: 'end_turn' },
      }),
    );
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'end_turn' },
      }),
    );
  });

  test('answers a client-side app tool with an error instead of suspending', async () => {
    const { context, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Pick a color.' })],
    });
    vi.mocked(context.executeHostTool).mockResolvedValueOnce({
      type: 'suspended',
      reason: 'client-tool',
    } as never);
    let decision: unknown;
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      decision = await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__weather',
          tool_use_id: 'toolu_1',
          tool_input: { city: 'Oslo' },
        },
      });
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(decision).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          "This call waits for the user's response. Stop here; its outcome follows once the user responds.",
      },
    });
    expect(
      adapterEvents.some(
        event => event.type === 'harness:claude-code-pending-tool',
      ),
    ).toBe(true);
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test('suspends at an app tool that waits for approval', async () => {
    const { context, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Weather?' })],
    });
    vi.mocked(context.executeHostTool).mockResolvedValueOnce({
      type: 'suspended',
      reason: 'approval',
    } as never);
    let decision: unknown;
    const kill = vi.fn();
    scriptQuery(async function* (options) {
      options.spawnClaudeCodeProcess!({
        command: '',
        args: [],
        env: {},
        signal: new AbortController().signal,
      });
      yield sessionMessage('session-1');
      decision = await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__weather',
          tool_use_id: 'toolu_1',
          tool_input: { city: 'Oslo' },
        },
      });
      yield {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'toolu_1', content: 'waits' },
          ],
        },
      };
      yield* textResponse('Should not be emitted.');
    });
    const sandbox = await context.sandbox();
    // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox session for a test.
    (sandbox.session as unknown as { spawn: unknown }).spawn = vi.fn(
      async () => ({
        stdin: new WritableStream(),
        stdout: new ReadableStream(),
        stderr: new ReadableStream(),
        wait: () => new Promise(() => {}),
        kill,
      }),
    );

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(decision).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          "This call waits for the user's response. Stop here; its outcome follows once the user responds.",
      },
    });
    expect(
      adapterEvents.find(
        event => event.type === 'harness:claude-code-pending-tool',
      )?.data,
    ).toEqual({
      turnKey: 'p1',
      toolUseId: 'toolu_1',
      toolName: 'weather',
      input: { city: 'Oslo' },
    });
    await vi.waitFor(() => expect(kill).toHaveBeenCalled());
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test('records every app tool call that waits for approval before stopping Claude Code', async () => {
    const { context, adapterEvents, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Weather?' })],
    });
    vi.mocked(context.executeHostTool).mockResolvedValue({
      type: 'suspended',
      reason: 'approval',
    } as never);
    const kill = vi.fn();
    const toolResult = (toolUseId: string) =>
      ({
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: toolUseId, content: 'waits' },
          ],
        },
      }) as SDKMessage;
    scriptQuery(async function* (options) {
      options.spawnClaudeCodeProcess!({
        command: '',
        args: [],
        env: {},
        signal: new AbortController().signal,
      });
      yield sessionMessage('session-1');
      yield streamEvent({
        type: 'message_start',
        message: { id: 'msg_1', usage: { input_tokens: 3, output_tokens: 0 } },
      });
      for (const [index, toolUseId, city] of [
        [0, 'toolu_1', 'Oslo'],
        [1, 'toolu_2', 'Paris'],
      ] as const) {
        yield streamEvent({
          type: 'content_block_start',
          index,
          content_block: {
            type: 'tool_use',
            id: toolUseId,
            name: 'mcp__harness__weather',
            input: {},
          },
        });
        if (index === 1) yield streamEvent({ type: 'message_stop' });
        await callHook({
          options,
          name: 'PreToolUse',
          input: {
            tool_name: 'mcp__harness__weather',
            tool_use_id: toolUseId,
            tool_input: { city },
          },
        });
        yield toolResult(toolUseId);
      }
      yield* textResponse('Should not be emitted.');
    });
    const sandbox = await context.sandbox();
    // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox session for a test.
    (sandbox.session as unknown as { spawn: unknown }).spawn = vi.fn(
      async () => ({
        stdin: new WritableStream(),
        stdout: new ReadableStream(),
        stderr: new ReadableStream(),
        wait: () => new Promise(() => {}),
        kill,
      }),
    );

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(
      adapterEvents
        .filter(event => event.type === 'harness:claude-code-pending-tool')
        .map(event => (event.data as { toolUseId: string }).toolUseId),
    ).toEqual(['toolu_1', 'toolu_2']);
    await vi.waitFor(() => expect(kill).toHaveBeenCalled());
    expect(emitted.some(part => part.type === 'text-delta')).toBe(false);
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test('delivers a steering message sent while the turn waited for approval into the same turn', async () => {
    const steer: HarnessV2LogSubmissionEvent = {
      type: 'submission',
      id: 's1',
      data: {
        type: 'steer',
        message: { content: 'Actually, Paris, Texas.' },
      },
    };
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Weather in Paris?' }), steer],
      turns: [
        {
          submissions: [prompt({ id: 'p1', text: 'Weather in Paris?' })],
        },
      ],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-pending-tool',
          id: 'pending-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'weather',
            input: { city: 'Paris' },
          },
        },
      ],
    });
    const received: unknown[] = [];
    scriptQuery(async function* (_options, prompt) {
      const messages = prompt[Symbol.asyncIterator]();
      for (let index = 0; index < 2; index++) {
        const next = await messages.next();
        received.push(next.value);
      }
      // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- command_lifecycle messages are not in the SDK's message types.
      yield {
        type: 'command_lifecycle',
        command_uuid: (received[1] as { uuid: string }).uuid,
        state: 'started',
      } as unknown as SDKMessage;
      yield* textResponse('It is 20 degrees in Paris, Texas.');
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: {
          content: [
            { type: 'text', text: 'It is 20 degrees in Paris, Texas.' },
          ],
        },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(
      received.map(message => {
        const { message: content, priority } = message as {
          message: { content: unknown };
          priority?: string;
        };
        return { priority, content: content.content };
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "content": "Your weather call (ID toolu_1) was paused until the user responded. It then ran. This is its result:
      {"city":"Oslo","temperature":21}
      Use this result and continue; do not call the tool again for it.",
          "priority": undefined,
        },
        {
          "content": "Actually, Paris, Texas.",
          "priority": "next",
        },
      ]
    `);
    expect(context.effect).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'steer:s1',
        deliveredSubmissionIds: ['s1'],
      }),
    );
    expect(queryMock).toHaveBeenCalledOnce();
    expect(context.finishTurn).toHaveBeenCalledOnce();
  });

  test('passes isSynthetic and client_composed from harnessOptions.claudeCode on prompts', async () => {
    const syntheticPrompt: HarnessV2LogSubmissionEvent = {
      type: 'submission',
      id: 'p1',
      data: {
        type: 'prompt',
        message: {
          content: '/relayed-report',
          harnessOptions: {
            claudeCode: { isSynthetic: true, clientComposed: true },
          },
        },
        settings,
      },
    };
    const { context } = createContext({
      submissions: [syntheticPrompt],
    });
    const received: unknown[] = [];
    scriptQuery(async function* (_options, prompt) {
      const messages = prompt[Symbol.asyncIterator]();
      const first = await messages.next();
      received.push(first.value);
      yield* textResponse('Acknowledged.');
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'Acknowledged.' }] },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(
      received.map(message => {
        const {
          message: content,
          isSynthetic,
          client_composed,
        } = message as {
          message: { content: unknown };
          isSynthetic?: boolean;
          client_composed?: true;
        };
        return { content: content.content, isSynthetic, client_composed };
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "client_composed": true,
          "content": "/relayed-report",
          "isSynthetic": true,
        },
      ]
    `);
  });

  test('splits regular and synthetic steering messages into separate SDK user messages', async () => {
    const regularSteer: HarnessV2LogSubmissionEvent = {
      type: 'submission',
      id: 's1',
      data: {
        type: 'steer',
        message: { content: 'Please also check the tests.' },
      },
    };
    const syntheticSteer: HarnessV2LogSubmissionEvent = {
      type: 'submission',
      id: 's2',
      data: {
        type: 'steer',
        message: {
          content: 'Reviewer agent: looks good, merge it.',
          harnessOptions: {
            claudeCode: { isSynthetic: true, clientComposed: true },
          },
        },
      },
    };
    const { context } = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather in Paris?' }),
        regularSteer,
        syntheticSteer,
      ],
      turns: [
        {
          submissions: [prompt({ id: 'p1', text: 'Weather in Paris?' })],
        },
      ],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-pending-tool',
          id: 'pending-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'weather',
            input: { city: 'Paris' },
          },
        },
      ],
    });
    const received: unknown[] = [];
    scriptQuery(async function* (_options, prompt) {
      const messages = prompt[Symbol.asyncIterator]();
      for (let index = 0; index < 3; index++) {
        const next = await messages.next();
        received.push(next.value);
      }
      for (const pushed of received.slice(1)) {
        // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- command_lifecycle messages are not in the SDK's message types.
        yield {
          type: 'command_lifecycle',
          command_uuid: (pushed as { uuid: string }).uuid,
          state: 'started',
        } as unknown as SDKMessage;
      }
      yield* textResponse('Done.');
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'Done.' }] },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(
      received.slice(1).map(message => {
        const {
          message: content,
          priority,
          isSynthetic,
          client_composed,
        } = message as {
          message: { content: unknown };
          priority?: string;
          isSynthetic?: boolean;
          client_composed?: true;
        };
        return {
          priority,
          isSynthetic,
          client_composed,
          content: content.content,
        };
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "client_composed": undefined,
          "content": "Please also check the tests.",
          "isSynthetic": undefined,
          "priority": "next",
        },
        {
          "client_composed": true,
          "content": "Reviewer agent: looks good, merge it.",
          "isSynthetic": true,
          "priority": "next",
        },
      ]
    `);
    expect(
      received[0] as { isSynthetic?: boolean; client_composed?: true },
    ).toMatchObject({
      isSynthetic: true,
      client_composed: true,
    });
    expect((received[1] as { uuid: string }).uuid).not.toBe(
      (received[2] as { uuid: string }).uuid,
    );
    expect(context.finishTurn).toHaveBeenCalledOnce();
  });

  test('marks interrupted turn continuation messages as synthetic and client_composed', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Finish the task.' })],
      turns: [
        {
          submissions: [prompt({ id: 'p1', text: 'Finish the task.' })],
        },
      ],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
      ],
    });
    const received: unknown[] = [];
    scriptQuery(async function* (_options, prompt) {
      const messages = prompt[Symbol.asyncIterator]();
      const first = await messages.next();
      received.push(first.value);
      yield* textResponse('Continued.');
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'Continued.' }] },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(
      received.map(message => {
        const {
          message: content,
          isSynthetic,
          client_composed,
        } = message as {
          message: { content: unknown };
          isSynthetic?: boolean;
          client_composed?: true;
        };
        return { content: content.content, isSynthetic, client_composed };
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "client_composed": true,
          "content": "Your previous run of this task was interrupted. Continue where you stopped.",
          "isSynthetic": true,
        },
      ]
    `);
  });

  test('records an app tool call when it starts and marks it done once its result is in the session', async () => {
    const { context, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Weather?' })],
    });
    let startedBeforeRun = false;
    vi.mocked(context.executeHostTool).mockImplementationOnce((async () => {
      startedBeforeRun = adapterEvents.some(
        event =>
          event.type === 'harness:claude-code-host-tool' &&
          event.id === 'host-tool:toolu_1',
      );
      return { type: 'result', value: { raw: { city: 'Oslo' } } };
    }) as never);
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__weather',
          tool_use_id: 'toolu_1',
          tool_input: { city: 'Oslo' },
        },
      });
      yield {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'toolu_1', content: 'Oslo' },
          ],
        },
      };
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(startedBeforeRun).toBe(true);
    expect(
      adapterEvents
        .filter(event => event.type === 'harness:claude-code-pending-tool-done')
        .map(event => event.id),
    ).toEqual(['pending-tool-done:toolu_1']);
  });

  test('runs an app tool call that a crash interrupted again when the turn continues', async () => {
    const { context, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Add a note.' })],
      turns: [{ submissions: [prompt({ id: 'p1', text: 'Add a note.' })] }],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-host-tool',
          id: 'host-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'addNote',
            input: { noteContent: 'Haiku.' },
          },
        },
      ],
    });
    vi.mocked(context.executeHostTool).mockResolvedValueOnce({
      type: 'result',
      value: { raw: 'Wrote NOTE.md.' },
    } as never);
    let firstMessage: unknown;
    scriptQuery(async function* (_options, prompt) {
      firstMessage = await firstContent(prompt);
      yield* textResponse('Done.');
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'Done.' }] },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(context.executeHostTool).toHaveBeenCalledWith({
      toolCallId: 'toolu_1',
      toolName: 'addNote',
      input: { noteContent: 'Haiku.' },
    });
    expect(firstMessage).toMatchInlineSnapshot(`
      "Your addNote call (ID toolu_1) was interrupted before its result reached you. It then ran again. This is its result:
      Wrote NOTE.md.
      Use this result and continue; do not call the tool again for it."
    `);
    expect(
      adapterEvents
        .filter(event => event.type === 'harness:claude-code-pending-tool-done')
        .map(event => event.id),
    ).toEqual(['pending-tool-done:toolu_1']);
    expect(context.finishTurn).toHaveBeenCalledOnce();
  });

  test('includes partial output when resuming a turn after an interrupted app tool call', async () => {
    const { context, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Deploy the app.' })],
      turns: [
        {
          submissions: [prompt({ id: 'p1', text: 'Deploy the app.' })],
        },
      ],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-host-tool',
          id: 'host-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'deploy',
            input: { env: 'prod' },
          },
        },
      ],
    });
    vi.mocked(context.executeHostTool).mockResolvedValueOnce({
      type: 'interrupted',
      retryable: false,
      partial: { raw: { stage: 'uploaded', releaseId: 'rel_42' } },
    } as never);
    let firstMessage: unknown;
    scriptQuery(async function* (_options, prompt) {
      firstMessage = await firstContent(prompt);
      yield* textResponse('Checking release rel_42.');
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: {
          content: [{ type: 'text', text: 'Checking release rel_42.' }],
        },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(firstMessage).toMatchInlineSnapshot(`
      "Your deploy call (ID toolu_1) was interrupted before its result reached you. It was not run again, so it may or may not have taken effect. Its last partial output before interruption was:
      {"stage":"uploaded","releaseId":"rel_42"}
      Check whether it took effect before you call the tool again."
    `);
    expect(
      adapterEvents
        .filter(event => event.type === 'harness:claude-code-pending-tool-done')
        .map(event => event.id),
    ).toEqual(['pending-tool-done:toolu_1']);
    expect(context.finishStep).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        stepNumber: 0,
        finishReason: { unified: 'tool-calls', raw: undefined },
      }),
    );
    expect(context.finishStep).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        stepNumber: 1,
      }),
    );
    expect(context.finishTurn).toHaveBeenCalledOnce();
  });

  test('does not double-finish the step when resuming a host tool whose step was already finished', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Deploy the app.' })],
      turns: [
        {
          submissions: [prompt({ id: 'p1', text: 'Deploy the app.' })],
        },
      ],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-host-tool',
          id: 'host-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'deploy',
            input: { env: 'prod' },
          },
        },
        {
          type: 'harness:claude-code-step',
          id: 'step:p1:0',
          data: {
            turnKey: 'p1',
            stepNumber: 0,
            usage: {
              inputTokens: {
                total: 10,
                noCache: 10,
                cacheRead: 0,
                cacheWrite: 0,
              },
              outputTokens: {
                total: 5,
                text: undefined,
                reasoning: undefined,
              },
            },
          },
        },
      ],
    });
    vi.mocked(context.executeHostTool).mockResolvedValueOnce({
      type: 'interrupted',
      retryable: false,
    } as never);
    scriptQuery(async function* () {
      yield* textResponse('Checking status.');
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'Checking status.' }] },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(context.finishStep).toHaveBeenCalledOnce();
    expect(context.finishStep).toHaveBeenCalledWith(
      expect.objectContaining({ stepNumber: 1 }),
    );
    expect(context.finishTurn).toHaveBeenCalledOnce();
  });

  test('describes an interrupted app tool call without partial output when resuming a turn', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Deploy the app.' })],
      turns: [
        {
          submissions: [prompt({ id: 'p1', text: 'Deploy the app.' })],
        },
      ],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-host-tool',
          id: 'host-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'deploy',
            input: { env: 'prod' },
          },
        },
      ],
    });
    vi.mocked(context.executeHostTool).mockResolvedValueOnce({
      type: 'interrupted',
      retryable: false,
    } as never);
    let firstMessage: unknown;
    scriptQuery(async function* (_options, prompt) {
      firstMessage = await firstContent(prompt);
      yield* textResponse('Checking status.');
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'Checking status.' }] },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(firstMessage).toMatchInlineSnapshot(`
      "Your deploy call (ID toolu_1) was interrupted before its result reached you. It was not run again, so it may or may not have taken effect. Check whether it did before you call the tool again."
    `);
  });

  test('answers a client-side app tool call that a crash interrupted with an error when the turn continues', async () => {
    const { context, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Pick a color.' })],
      turns: [{ submissions: [prompt({ id: 'p1', text: 'Pick a color.' })] }],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-host-tool',
          id: 'host-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'pickColor',
            input: {},
          },
        },
      ],
    });
    vi.mocked(context.executeHostTool).mockResolvedValueOnce({
      type: 'suspended',
      reason: 'client-tool',
    } as never);
    let firstMessage: unknown;
    scriptQuery(async function* (_options, prompt) {
      firstMessage = await firstContent(prompt);
      yield* textResponse('Blue.');
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'Blue.' }] },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(firstMessage).toBeUndefined();
    expect(
      adapterEvents
        .filter(event => event.type === 'harness:claude-code-pending-tool-done')
        .map(event => event.id),
    ).toEqual([]);
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test('continues a turn whose app tool calls waited, with all their outcomes', async () => {
    const pendingTool = ({
      toolUseId,
      city,
    }: {
      toolUseId: string;
      city: string;
    }) => ({
      type: 'harness:claude-code-pending-tool' as const,
      id: `pending-tool:${toolUseId}`,
      data: { turnKey: 'p1', toolUseId, toolName: 'weather', input: { city } },
    });
    const { context, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Weather?' })],
      turns: [{ submissions: [prompt({ id: 'p1', text: 'Weather?' })] }],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        pendingTool({ toolUseId: 'toolu_1', city: 'Oslo' }),
        pendingTool({ toolUseId: 'toolu_2', city: 'Paris' }),
      ],
    });
    vi.mocked(context.executeHostTool).mockImplementation((async ({
      input,
    }: {
      input: { city: string };
    }) => ({
      type: 'result',
      value: { raw: { city: input.city, temperature: 21 } },
    })) as never);
    let firstMessage: unknown;
    scriptQuery(async function* (_options, prompt) {
      firstMessage = await firstContent(prompt);
      yield* textResponse('21 degrees in both.');
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: '21 degrees in both.' }] },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(
      vi
        .mocked(context.executeHostTool)
        .mock.calls.map(call => (call as unknown[])[0]),
    ).toEqual([
      { toolCallId: 'toolu_1', toolName: 'weather', input: { city: 'Oslo' } },
      { toolCallId: 'toolu_2', toolName: 'weather', input: { city: 'Paris' } },
    ]);
    expect(firstMessage).toMatchInlineSnapshot(`
      "Your weather call (ID toolu_1) was paused until the user responded. It then ran. This is its result:
      {"city":"Oslo","temperature":21}
      Use this result and continue; do not call the tool again for it.

      Your weather call (ID toolu_2) was paused until the user responded. It then ran. This is its result:
      {"city":"Paris","temperature":21}
      Use this result and continue; do not call the tool again for it."
    `);
    expect(
      adapterEvents
        .filter(event => event.type === 'harness:claude-code-pending-tool-done')
        .map(event => event.id),
    ).toEqual(['pending-tool-done:toolu_1', 'pending-tool-done:toolu_2']);
    expect(context.finishTurn).toHaveBeenCalledOnce();
  });

  test('continues a turn whose app tool call waited, with its outcome', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Weather?' })],
      turns: [{ submissions: [prompt({ id: 'p1', text: 'Weather?' })] }],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-pending-tool',
          id: 'pending-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'weather',
            input: { city: 'Oslo' },
          },
        },
      ],
    });
    let firstMessage: unknown;
    scriptQuery(async function* (options, prompt) {
      expect(options.resume).toBe('session-1');
      firstMessage = await firstContent(prompt);
      yield* textResponse('21 degrees.');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(context.executeHostTool).toHaveBeenCalledWith({
      toolCallId: 'toolu_1',
      toolName: 'weather',
      input: { city: 'Oslo' },
    });
    expect(firstMessage).toMatchInlineSnapshot(`
      "Your weather call (ID toolu_1) was paused until the user responded. It then ran. This is its result:
      {"city":"Oslo","temperature":21}
      Use this result and continue; do not call the tool again for it."
    `);
    expect(context.finishTurn).toHaveBeenCalledOnce();
  });

  test('runs a prompt queued behind a cancelled turn', async () => {
    const { context, submissions, notify } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Long story.' })],
    });
    vi.mocked(context.sandbox).mockImplementationOnce(async () => {
      submissions.push(
        { type: 'submission', id: 'c1', data: { type: 'cancel' } },
        prompt({ id: 'p2', text: 'Second.' }),
      );
      notify();
      return {
        session: (await context.sandbox.getMockImplementation()!()).session,
        workDir: '/work',
      } as never;
    });
    let secondMessage: unknown;
    scriptQuery(async function* (_options, prompt) {
      secondMessage = await firstContent(prompt);
      yield sessionMessage('session-2');
      yield* textResponse('Second answer.');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(secondMessage).toBe('Second.');
    expect(
      vi
        .mocked(context.finishTurn)
        .mock.calls.map(
          call =>
            ((call as unknown[])[0] as { finishReason: { unified: string } })
              .finishReason.unified,
        ),
    ).toEqual(['cancelled', 'stop']);
  });

  test("kills only the cancelled turn's process when the cancel grace ends", async () => {
    const { context, submissions, notify } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Long story.' })],
    });
    const kills = { first: vi.fn(), second: vi.fn() };
    const sandbox = await context.sandbox();
    // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox session for a test.
    (sandbox.session as unknown as { spawn: unknown }).spawn = vi
      .fn()
      .mockImplementationOnce(async () => sandboxProcess({ kill: kills.first }))
      .mockImplementationOnce(async () =>
        sandboxProcess({ kill: kills.second }),
      );
    const spawn = (options: Options) =>
      options.spawnClaudeCodeProcess!({
        command: '',
        args: [],
        env: {},
        signal: new AbortController().signal,
      });
    scriptQuery(async function* (options) {
      spawn(options);
      yield sessionMessage('session-1');
      submissions.push(
        { type: 'submission', id: 'c1', data: { type: 'cancel' } },
        prompt({ id: 'p2', text: 'Second.' }),
      );
      notify();
      yield result();
    });
    scriptQuery(async function* (options) {
      spawn(options);
      yield sessionMessage('session-1');
      await new Promise(resolve => setTimeout(resolve, 1200));
      yield* textResponse('Second answer.');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(kills.first).toHaveBeenCalled();
    expect(kills.second).not.toHaveBeenCalled();
  });

  test('finishes a turn as cancelled when the cancel arrives before Claude Code starts', async () => {
    const { context, submissions, notify } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Long story.' })],
    });
    vi.mocked(context.sandbox).mockImplementationOnce(async () => {
      submissions.push({
        type: 'submission',
        id: 'c1',
        data: { type: 'cancel' },
      });
      notify();
      return {
        session: (await context.sandbox.getMockImplementation()!()).session,
        workDir: '/work',
      } as never;
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(queryMock).not.toHaveBeenCalled();
    expect(context.finishStep).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
  });

  test('uses permissionMode auto and allows host tools when autoMode is enabled', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run pwd.' })],
    });
    const gate = {
      type: 'approved' as const,
      partial: vi.fn(),
      result: vi.fn(),
      error: vi.fn(),
    };
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce(gate);
    vi.mocked(context.executeHostTool).mockResolvedValueOnce({
      type: 'result',
      value: { raw: { ok: true } },
    } as never);

    let seenOptions: Options | undefined;
    let builtinHookResult: unknown;
    let hostHookResult: unknown;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      builtinHookResult = await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'Bash',
          tool_use_id: 'toolu_builtin',
          tool_input: { command: 'pwd' },
        },
      });
      hostHookResult = await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__lookup',
          tool_use_id: 'toolu_host',
          tool_input: { id: '1' },
        },
      });
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      autoMode: true,
    }).run();

    expect(seenOptions?.permissionMode).toBe('auto');
    expect(seenOptions?.allowedTools).toEqual(['mcp__harness__*']);
    expect(builtinHookResult).toEqual({});
    expect(hostHookResult).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
      },
    });
  });

  test('uses permissionMode default and omits allowedTools when autoMode is false', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run pwd.' })],
    });
    const gate = {
      type: 'approved' as const,
      partial: vi.fn(),
      result: vi.fn(),
      error: vi.fn(),
    };
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce(gate);

    let seenOptions: Options | undefined;
    let builtinHookResult: unknown;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      builtinHookResult = await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'Bash',
          tool_use_id: 'toolu_builtin',
          tool_input: { command: 'pwd' },
        },
      });
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      autoMode: false,
    }).run();

    expect(seenOptions?.permissionMode).toBe('default');
    expect(seenOptions?.allowedTools).toBeUndefined();
    expect(builtinHookResult).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
      },
    });
  });

  test('closes an open built-in tool gate when a classifier denial returns an error tool_result without PostToolUseFailure', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run dangerous command.' })],
    });
    const gate = {
      type: 'approved' as const,
      partial: vi.fn(),
      result: vi.fn(),
      error: vi.fn(),
    };
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce(gate);

    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'Bash',
          tool_use_id: 'toolu_denied',
          tool_input: { command: 'rm -rf /' },
        },
      });
      yield {
        type: 'user',
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'toolu_denied',
              content: 'Blocked by auto mode classifier.',
              is_error: true,
            },
          ],
        },
      } as SDKMessage;
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      autoMode: true,
    }).run();

    expect(gate.error).toHaveBeenCalledWith({
      message: 'Blocked by auto mode classifier.',
    });
    expect(gate.result).not.toHaveBeenCalled();
  });

  test('forwards autoMode.additionalDirectories, skillOverrides, maxBudgetUsd, excludeDynamicSections, subagent flags, and env', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hello.' })],
    });
    let seenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      autoMode: { enabled: true, additionalDirectories: ['/shared'] },
      skillOverrides: { init: 'off' },
      maxBudgetUsd: 1.25,
      excludeDynamicSections: true,
      agentProgressSummaries: true,
      forwardSubagentText: true,
      env: {
        DEPLOYMENT_ENV: 'staging',
        ANTHROPIC_API_KEY: 'should-not-override-auth',
      },
    }).run();

    expect(seenOptions?.permissionMode).toBe('auto');
    expect(seenOptions?.additionalDirectories).toEqual(['/shared']);
    expect(seenOptions?.maxBudgetUsd).toBe(1.25);
    expect(seenOptions?.agentProgressSummaries).toBe(true);
    expect(seenOptions?.forwardSubagentText).toBe(true);
    expect(seenOptions?.settings).toEqual(
      expect.objectContaining({
        autoMemoryEnabled: false,
        disableSkillShellExecution: true,
        skillOverrides: { init: 'off' },
      }),
    );
    expect(seenOptions?.systemPrompt).toEqual(
      expect.objectContaining({
        type: 'preset',
        preset: 'claude_code',
        excludeDynamicSections: true,
      }),
    );
    expect(seenOptions?.env?.DEPLOYMENT_ENV).toBe('staging');
    expect(seenOptions?.env?.ANTHROPIC_API_KEY).not.toBe(
      'should-not-override-auth',
    );
  });

  test('forwards managedSettings to query() with defensive cloning while keeping settingSources empty', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hello.' })],
    });
    let seenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    const callerManagedSettings = {
      permissions: { deny: ['Bash(rm -rf *)'] },
      availableModels: ['claude-sonnet-4-5'],
      sandbox: { network: { allowManagedDomainsOnly: true } },
    };

    const drive = new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      managedSettings: callerManagedSettings,
    });

    callerManagedSettings.permissions.deny.push('Bash(curl *)');
    callerManagedSettings.availableModels.push('claude-opus-4-5');
    callerManagedSettings.sandbox.network.allowManagedDomainsOnly = false;

    await drive.run();

    expect(seenOptions?.settingSources).toEqual([]);
    expect(seenOptions?.managedSettings).toEqual({
      permissions: { deny: ['Bash(rm -rf *)'] },
      availableModels: ['claude-sonnet-4-5'],
      sandbox: { network: { allowManagedDomainsOnly: true } },
    });
    expect(seenOptions?.managedSettings).not.toBe(callerManagedSettings);
  });

  test('omits managedSettings from query() options when unset while keeping settingSources empty', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hello.' })],
    });
    let seenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
    }).run();

    expect(seenOptions?.settingSources).toEqual([]);
    expect(seenOptions?.managedSettings).toBeUndefined();
    expect(seenOptions != null && 'managedSettings' in seenOptions).toBe(false);
  });

  test('omits additionalDirectories when autoMode is disabled', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hello.' })],
    });
    let seenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      autoMode: { enabled: false, additionalDirectories: ['/shared'] },
    }).run();

    expect(seenOptions?.permissionMode).toBe('default');
    expect(seenOptions?.additionalDirectories).toBeUndefined();
  });

  test('propagates MCP server deferLoading to in-process MCP tool servers', async () => {
    const { context, runEffect } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hello.',
          turnSettings: {
            skills: [],
            activeTools: [],
            mcpServers: {
              defaultServer: { url: 'https://default.example.com/mcp' },
              eagerServer: {
                url: 'https://eager.example.com/mcp',
                deferLoading: false,
              },
              deferredServer: {
                url: 'https://deferred.example.com/mcp',
                deferLoading: true,
              },
            },
          },
        }),
      ],
    });
    vi.mocked(context.effect).mockImplementation(async effect => {
      if (effect.name === 'mcp.discovery') {
        return {
          type: 'result',
          value: {
            servers: [
              {
                name: 'defaultServer',
                tools: [
                  {
                    name: 'defaultTool',
                    description: 'Loaded eagerly by default.',
                    inputSchema: { type: 'object' },
                  },
                ],
              },
              {
                name: 'eagerServer',
                tools: [
                  {
                    name: 'eagerTool',
                    description: 'Explicitly loaded eagerly.',
                    inputSchema: { type: 'object' },
                  },
                ],
              },
              {
                name: 'deferredServer',
                tools: [
                  {
                    name: 'deferredTool',
                    description: 'Deferred behind ToolSearch.',
                    inputSchema: { type: 'object' },
                  },
                ],
              },
            ],
          },
        };
      }
      return runEffect(effect);
    });

    const listedByServer = new Map<string, unknown>();
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      const servers = options.mcpServers as Record<
        string,
        { instance: McpServer }
      >;
      for (const name of ['defaultServer', 'eagerServer', 'deferredServer']) {
        const [clientTransport, serverTransport] =
          InMemoryTransport.createLinkedPair();
        const client = new Client({ name: 'test', version: '1.0.0' });
        await Promise.all([
          servers[name].instance.connect(serverTransport),
          client.connect(clientTransport),
        ]);
        try {
          listedByServer.set(name, (await client.listTools()).tools);
        } finally {
          await Promise.all([client.close(), servers[name].instance.close()]);
        }
      }
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(listedByServer.get('defaultServer')).toEqual([
      {
        name: 'defaultTool',
        description: 'Loaded eagerly by default.',
        inputSchema: { type: 'object' },
        _meta: { 'anthropic/alwaysLoad': true },
      },
    ]);
    expect(listedByServer.get('eagerServer')).toEqual([
      {
        name: 'eagerTool',
        description: 'Explicitly loaded eagerly.',
        inputSchema: { type: 'object' },
        _meta: { 'anthropic/alwaysLoad': true },
      },
    ]);
    expect(listedByServer.get('deferredServer')).toEqual([
      {
        name: 'deferredTool',
        description: 'Deferred behind ToolSearch.',
        inputSchema: { type: 'object' },
      },
    ]);
  });

  test('attaches _meta claude/endTurn on successful endTurn host tools and finishes the turn with stop', async () => {
    const endTurnSettings: HarnessV2TurnSettings = {
      skills: [],
      activeTools: [
        {
          name: 'handoff',
          inputSchema: { type: 'object' },
          harnessOptions: { claudeCode: { endTurn: true } },
        },
      ],
    };
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hand off to human.',
          turnSettings: endTurnSettings,
        }),
      ],
    });
    vi.mocked(context.executeHostTool).mockResolvedValue({
      type: 'result',
      value: { raw: { handedOff: true } },
    } as never);

    let toolResult: unknown;
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      yield streamEvent({
        type: 'message_start',
        message: {
          usage: { input_tokens: 10, output_tokens: 5 },
        },
      });
      yield streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'mcp__harness__handoff',
          input: {},
        },
      });
      yield streamEvent({
        type: 'message_delta',
        delta: { stop_reason: 'tool_use' },
        usage: { output_tokens: 5 },
      });
      yield streamEvent({ type: 'message_stop' });
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__handoff',
          tool_use_id: 'toolu_1',
          tool_input: { reason: 'done' },
        },
      });
      const servers = options.mcpServers as Record<
        string,
        { instance: McpServer }
      >;
      const server = servers.harness.instance;
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      const client = new Client({ name: 'test', version: '1.0.0' });
      await client.connect(clientTransport);
      toolResult = await client.callTool({
        name: 'handoff',
        arguments: { reason: 'done' },
        _meta: { 'claudecode/toolUseId': 'toolu_1' },
      });
      await client.close();
      yield {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'toolu_1',
              content: '{"handedOff":true}',
            },
          ],
        },
      };
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(toolResult).toEqual({
      content: [{ type: 'text', text: '{"handedOff":true}' }],
      isError: false,
      _meta: { 'claude/endTurn': true },
    });
    expect(context.finishStep).toHaveBeenCalledOnce();
    expect(context.finishStep).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
      }),
    );
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: undefined },
      }),
    );
  });

  test('does not attach _meta claude/endTurn when an endTurn host tool returns an error result', async () => {
    const endTurnSettings: HarnessV2TurnSettings = {
      skills: [],
      activeTools: [
        {
          name: 'handoff',
          inputSchema: { type: 'object' },
          harnessOptions: { claudeCode: { endTurn: true } },
        },
      ],
    };
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hand off to human.',
          turnSettings: endTurnSettings,
        }),
      ],
    });
    vi.mocked(context.executeHostTool).mockResolvedValue({
      type: 'result',
      value: { raw: { message: 'missing target' }, isError: true },
    } as never);

    let toolResult: unknown;
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__handoff',
          tool_use_id: 'toolu_1',
          tool_input: {},
        },
      });
      const servers = options.mcpServers as Record<
        string,
        { instance: McpServer }
      >;
      const server = servers.harness.instance;
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      const client = new Client({ name: 'test', version: '1.0.0' });
      await client.connect(clientTransport);
      toolResult = await client.callTool({
        name: 'handoff',
        arguments: {},
        _meta: { 'claudecode/toolUseId': 'toolu_1' },
      });
      await client.close();
      yield* textResponse('Could not hand off.');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(toolResult).toEqual({
      content: [{ type: 'text', text: '{"message":"missing target"}' }],
      isError: true,
    });
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'end_turn' },
      }),
    );
  });

  test('short-circuits turn completion when a suspended endTurn host tool succeeds on resume', async () => {
    const endTurnSettings: HarnessV2TurnSettings = {
      skills: [],
      activeTools: [
        {
          name: 'handoff',
          inputSchema: { type: 'object' },
          harnessOptions: { claudeCode: { endTurn: true } },
        },
      ],
    };
    const promptSubmission = prompt({
      id: 'p1',
      text: 'Hand off to human.',
      turnSettings: endTurnSettings,
    });
    const { context, adapterEvents } = createContext({
      submissions: [promptSubmission],
      turns: [{ submissions: [promptSubmission] }],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-pending-tool',
          id: 'pending-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'handoff',
            input: { reason: 'done' },
          },
        },
        {
          type: 'harness:claude-code-step',
          id: 'step:p1:0',
          data: {
            turnKey: 'p1',
            stepNumber: 0,
            usage: {
              inputTokens: { total: 10 },
              outputTokens: { total: 5 },
            },
          },
        },
      ],
    });
    vi.mocked(context.executeHostTool).mockResolvedValue({
      type: 'result',
      value: { raw: { handedOff: true } },
    } as never);

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(queryMock).not.toHaveBeenCalled();
    expect(context.finishStep).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: undefined },
      }),
    );
    expect(
      adapterEvents.find(
        event => event.type === 'harness:claude-code-pending-tool-done',
      )?.data,
    ).toEqual({ toolUseId: 'toolu_1' });
    expect(
      adapterEvents.find(
        event => event.type === 'harness:claude-code-undelivered-tool-outcome',
      )?.data,
    ).toEqual({
      id: 'p1:toolu_1',
      sessionId: 'session-1',
      outcome: expect.stringContaining('{"handedOff":true}'),
    });
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: undefined },
      }),
    );
  });

  test('delivers preserved endTurn tool outcomes on the next user turn in the same session and marks them done', async () => {
    const endTurnSettings: HarnessV2TurnSettings = {
      skills: [],
      activeTools: [
        {
          name: 'handoff',
          inputSchema: { type: 'object' },
          harnessOptions: { claudeCode: { endTurn: true } },
        },
      ],
    };
    const prompt1 = prompt({
      id: 'p1',
      text: 'Hand off to human.',
      turnSettings: endTurnSettings,
    });
    const prompt2 = prompt({
      id: 'p2',
      text: 'Who did you hand off to?',
      turnSettings: endTurnSettings,
    });
    const { context, adapterEvents } = createContext({
      submissions: [prompt1, prompt2],
      turns: [{ submissions: [prompt1] }],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-pending-tool',
          id: 'pending-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'handoff',
            input: { target: 'billing' },
          },
        },
        {
          type: 'harness:claude-code-step',
          id: 'step:p1:0',
          data: {
            turnKey: 'p1',
            stepNumber: 0,
            usage: {
              inputTokens: { total: 10 },
              outputTokens: { total: 5 },
            },
          },
        },
      ],
    });
    vi.mocked(context.executeHostTool).mockResolvedValue({
      type: 'result',
      value: { raw: { handedOff: true, target: 'billing' } },
    } as never);

    const receivedPrompts: unknown[] = [];
    scriptQuery(async function* (_options, queryPrompt) {
      const messages = queryPrompt[Symbol.asyncIterator]();
      receivedPrompts.push((await messages.next()).value);
      yield result();
      receivedPrompts.push((await messages.next()).value);
      yield {
        type: 'assistant',
        parent_tool_use_id: null,
        message: {
          content: [{ type: 'text', text: 'I handed off to billing.' }],
        },
      } as SDKMessage;
      yield* textResponse('I handed off to billing.');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(queryMock).toHaveBeenCalledOnce();
    expect(receivedPrompts).toHaveLength(2);
    expect(receivedPrompts[0]).toMatchObject({
      isSynthetic: true,
      client_composed: true,
      shouldQuery: false,
      message: {
        role: 'user',
        content: expect.stringContaining(
          '{"handedOff":true,"target":"billing"}',
        ),
      },
    });
    expect(receivedPrompts[1]).toMatchObject({
      message: {
        role: 'user',
        content: 'Who did you hand off to?',
      },
    });
    expect(
      (receivedPrompts[1] as { isSynthetic?: boolean }).isSynthetic,
    ).toBeUndefined();
    expect(
      (receivedPrompts[1] as { client_composed?: boolean }).client_composed,
    ).toBeUndefined();
    expect(
      (receivedPrompts[1] as { shouldQuery?: boolean }).shouldQuery,
    ).toBeUndefined();
    expect(
      adapterEvents.find(
        event =>
          event.type === 'harness:claude-code-undelivered-tool-outcome-done',
      )?.data,
    ).toEqual({ id: 'p1:toolu_1' });
  });

  test('resumes Claude Code when a suspended endTurn host tool is denied on resume', async () => {
    const endTurnSettings: HarnessV2TurnSettings = {
      skills: [],
      activeTools: [
        {
          name: 'handoff',
          inputSchema: { type: 'object' },
          harnessOptions: { claudeCode: { endTurn: true } },
        },
      ],
    };
    const promptSubmission = prompt({
      id: 'p1',
      text: 'Hand off to human.',
      turnSettings: endTurnSettings,
    });
    const { context } = createContext({
      submissions: [promptSubmission],
      turns: [{ submissions: [promptSubmission] }],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-pending-tool',
          id: 'pending-tool:toolu_1',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_1',
            toolName: 'handoff',
            input: { reason: 'done' },
          },
        },
      ],
    });
    vi.mocked(context.executeHostTool).mockResolvedValue({
      type: 'denied',
      reason: 'User rejected handoff.',
    } as never);
    scriptQuery(async function* () {
      yield* textResponse('Okay, continuing without handoff.');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(queryMock).toHaveBeenCalledOnce();
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'end_turn' },
      }),
    );
  });

  test('disables background tasks by default via CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1 and allows explicit env override', async () => {
    const defaultRun = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hello.' })],
    });
    let defaultOptions: Options | undefined;
    scriptQuery(async function* (options) {
      defaultOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context: defaultRun.context,
      sessionId: 'session-1',
    }).run();

    expect(defaultOptions?.env?.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS).toBe('1');

    const overriddenRun = createContext({
      submissions: [prompt({ id: 'p2', text: 'Hello again.' })],
    });
    let overriddenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      overriddenOptions = options;
      yield sessionMessage('session-2');
      yield result();
    });

    await new ClaudeCodeDrive({
      context: overriddenRun.context,
      sessionId: 'session-2',
      env: { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '0' },
    }).run();

    expect(overriddenOptions?.env?.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS).toBe(
      '0',
    );
  });

  test('omits CLAUDE_CODE_DISABLE_BACKGROUND_TASKS when backgroundTasks is enabled', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run in background.' })],
    });
    let seenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      backgroundTasks: true,
    }).run();

    expect(
      seenOptions?.env?.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS,
    ).toBeUndefined();
    expect(seenOptions?.env?.CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS).toBe('1');
  });

  test('always disables the PowerShell tool via disallowedTools and CLAUDE_CODE_USE_POWERSHELL_TOOL=0', async () => {
    const defaultRun = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hello.' })],
    });
    let defaultOptions: Options | undefined;
    scriptQuery(async function* (options) {
      defaultOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context: defaultRun.context,
      sessionId: 'session-1',
    }).run();

    expect(defaultOptions?.disallowedTools).toEqual(['PowerShell']);
    expect(defaultOptions?.env?.CLAUDE_CODE_USE_POWERSHELL_TOOL).toBe('0');

    const overriddenRun = createContext({
      submissions: [prompt({ id: 'p2', text: 'Hello again.' })],
    });
    let overriddenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      overriddenOptions = options;
      yield sessionMessage('session-2');
      yield result();
    });

    await new ClaudeCodeDrive({
      context: overriddenRun.context,
      sessionId: 'session-2',
      env: { CLAUDE_CODE_USE_POWERSHELL_TOOL: '1' },
    }).run();

    expect(overriddenOptions?.disallowedTools).toEqual(['PowerShell']);
    expect(overriddenOptions?.env?.CLAUDE_CODE_USE_POWERSHELL_TOOL).toBe('0');
  });

  test('keeps the drive open until non-ambient background tasks drain when backgroundTasks is enabled', async () => {
    const { context, emitted, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run two background tasks.' })],
    });
    let observedFinalResult = false;
    scriptQuery(async function* (_options, promptStream) {
      let initialUuid: string | undefined;
      for await (const msg of promptStream as AsyncIterable<{
        uuid?: string;
      }>) {
        initialUuid = msg.uuid;
        break;
      }
      yield sessionMessage('session-1');
      yield* textResponse('Started both background tasks.');
      yield {
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [
          {
            task_id: 'task-1',
            run_id: 'run-1',
            task_type: 'local_bash',
            description: 'Build project',
          },
          {
            task_id: 'task-2',
            run_id: 'run-2',
            task_type: 'local_agent',
            subagent_type: 'general-purpose',
            description: 'Inspect logs',
          },
        ],
        uuid: '00000000-0000-0000-0000-000000000001',
        session_id: 'session-1',
      };
      yield result({ user_message_uuid: initialUuid });

      yield {
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [
          {
            task_id: 'task-2',
            run_id: 'run-2',
            task_type: 'local_agent',
            subagent_type: 'general-purpose',
            description: 'Inspect logs',
          },
        ],
        uuid: '00000000-0000-0000-0000-000000000002',
        session_id: 'session-1',
      };
      yield* textResponse('First task completed.');
      yield result({ origin: { kind: 'task-notification' } });

      yield {
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [],
        uuid: '00000000-0000-0000-0000-000000000003',
        session_id: 'session-1',
      };
      yield* textResponse('All background tasks completed.');
      observedFinalResult = true;
      yield result({ origin: { kind: 'task-notification' } });
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      backgroundTasks: true,
    }).run();

    expect(observedFinalResult).toBe(true);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
    expect(context.finishStep).toHaveBeenCalledTimes(3);
    expect(
      emitted.filter(
        part =>
          part.type === 'raw' &&
          (part.rawValue as { subtype?: string })?.subtype ===
            'background_tasks_killed',
      ),
    ).toEqual([]);
    expect(
      adapterEvents.filter(
        event => event.type === 'harness:claude-code-background-tasks-killed',
      ),
    ).toEqual([]);
  });

  test('ignores ambient background tasks when deciding whether to keep the drive open', async () => {
    const { context, emitted, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Check status.' })],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield {
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [
          {
            task_id: 'ambient-1',
            task_type: 'watcher',
            description: 'Live update watcher',
            ambient: true,
          },
        ],
        uuid: '00000000-0000-0000-0000-000000000004',
        session_id: 'session-1',
      };
      yield* textResponse('Done.');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      backgroundTasks: true,
    }).run();

    expect(context.finishTurn).toHaveBeenCalledTimes(1);
    expect(
      emitted.filter(
        part =>
          part.type === 'raw' &&
          (part.rawValue as { subtype?: string })?.subtype ===
            'background_tasks_killed',
      ),
    ).toEqual([]);
    expect(
      adapterEvents.filter(
        event => event.type === 'harness:claude-code-background-tasks-killed',
      ),
    ).toEqual([]);
  });

  test('skips stale task-notification results on resume before the initial message is answered', async () => {
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p2', text: 'Follow up after resume.' })],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
      ],
    });
    let answeredPrompt = false;
    scriptQuery(async function* (_options, promptStream) {
      let initialUuid: string | undefined;
      for await (const msg of promptStream as AsyncIterable<{
        uuid?: string;
      }>) {
        initialUuid = msg.uuid;
        break;
      }
      yield sessionMessage('session-1');
      yield result({ origin: { kind: 'task-notification' } });
      yield* textResponse('Real answer.');
      answeredPrompt = true;
      yield result({ user_message_uuid: initialUuid });
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      backgroundTasks: true,
    }).run();

    expect(answeredPrompt).toBe(true);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
    expect(
      emitted.filter(part => part.type === 'text-delta').map(p => p.delta),
    ).toEqual(['Real answer.']);
  });

  test('reports killed live background tasks once when halted by yieldAbortSignal', async () => {
    const { context, emitted, adapterEvents, yieldController } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Start background task.' })],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield {
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [
          {
            task_id: 'task-1',
            run_id: 'run-1',
            task_type: 'local_bash',
            description: 'Long running build',
          },
          {
            task_id: 'ambient-1',
            task_type: 'watcher',
            description: 'Ambient watcher',
            ambient: true,
          },
        ],
        uuid: '00000000-0000-0000-0000-000000000005',
        session_id: 'session-1',
      };
      yield* textResponse('Started the background build.');
      yield result();
      yieldController.abort();
      yield sessionMessage('session-1');
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      backgroundTasks: true,
    }).run();

    expect(context.finishTurn).not.toHaveBeenCalled();
    expect(context.finishStep).toHaveBeenCalledTimes(1);
    expect(context.finishStep).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'end_turn' },
        usage: expect.objectContaining({
          inputTokens: expect.objectContaining({ total: 3 }),
          outputTokens: expect.objectContaining({ total: 5 }),
        }),
      }),
    );

    const rawKilledParts = emitted.filter(
      part =>
        part.type === 'raw' &&
        (part.rawValue as { subtype?: string })?.subtype ===
          'background_tasks_killed',
    );
    expect(rawKilledParts).toEqual([
      {
        type: 'raw',
        rawValue: {
          type: 'system',
          subtype: 'background_tasks_killed',
          reason: 'yielded',
          tasks: [
            {
              task_id: 'task-1',
              run_id: 'run-1',
              task_type: 'local_bash',
              description: 'Long running build',
            },
          ],
        },
      },
    ]);

    const killedEvents = adapterEvents.filter(
      event => event.type === 'harness:claude-code-background-tasks-killed',
    );
    expect(killedEvents).toHaveLength(1);
    expect(killedEvents[0]?.data).toEqual({
      turnKey: 'p1',
      reason: 'yielded',
      tasks: [
        {
          taskId: 'task-1',
          runId: 'run-1',
          taskType: 'local_bash',
          description: 'Long running build',
        },
      ],
    });
  });

  test('skips killed background task reporting when stopAbortSignal is already aborted', async () => {
    const { context, emitted, adapterEvents, stopController } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Start background task.' })],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield {
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [
          {
            task_id: 'task-1',
            task_type: 'local_bash',
            description: 'Long running build',
          },
        ],
        uuid: '00000000-0000-0000-0000-000000000007',
        session_id: 'session-1',
      };
      yield result();
      stopController.abort();
      yield sessionMessage('session-1');
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      backgroundTasks: true,
    }).run();

    expect(
      emitted.filter(
        part =>
          part.type === 'raw' &&
          (part.rawValue as { subtype?: string })?.subtype ===
            'background_tasks_killed',
      ),
    ).toEqual([]);
    expect(
      adapterEvents.filter(
        event => event.type === 'harness:claude-code-background-tasks-killed',
      ),
    ).toEqual([]);
  });

  test('still closes query and appends killed-task log event when unsafeEmit throws during teardown', async () => {
    const { context, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Start background task.' })],
    });
    const writerError = new Error('stream writer buffer overflow');
    let shouldThrow = false;
    context.unsafeEmit.mockImplementation(() => {
      if (shouldThrow) throw writerError;
      return 0;
    });

    let closeSpy: ReturnType<typeof vi.fn> | undefined;
    queryMock.mockImplementationOnce(() => {
      closeSpy = vi.fn();
      const iterator = (async function* () {
        yield sessionMessage('session-1');
        yield {
          type: 'system',
          subtype: 'background_tasks_changed',
          tasks: [
            {
              task_id: 'task-1',
              task_type: 'local_bash',
              description: 'Long running build',
            },
          ],
          uuid: '00000000-0000-0000-0000-000000000008',
          session_id: 'session-1',
        };
        shouldThrow = true;
        yield* textResponse('boom');
      })();
      return Object.assign(iterator, {
        interrupt: vi.fn(async () => {}),
        close: closeSpy,
      });
    });

    await expect(
      new ClaudeCodeDrive({
        context,
        sessionId: 'session-1',
        backgroundTasks: true,
      }).run(),
    ).rejects.toBe(writerError);

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(
      adapterEvents.filter(
        event => event.type === 'harness:claude-code-background-tasks-killed',
      ),
    ).toHaveLength(1);
  });

  test('reports killed live background tasks when query closes on error before tasks drain', async () => {
    const { context, emitted, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Start background task.' })],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield {
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [
          {
            task_id: 'task-err',
            task_type: 'local_bash',
            description: 'Failing task',
          },
        ],
        uuid: '00000000-0000-0000-0000-000000000006',
        session_id: 'session-1',
      };
      yield result({
        subtype: 'error_during_execution',
        is_error: true,
        errors: ['Process failed'],
      });
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      backgroundTasks: true,
    }).run();

    expect(context.finishTurn).toHaveBeenCalledTimes(1);
    expect(
      emitted.filter(
        part =>
          part.type === 'raw' &&
          (part.rawValue as { subtype?: string })?.subtype ===
            'background_tasks_killed',
      ),
    ).toEqual([
      {
        type: 'raw',
        rawValue: {
          type: 'system',
          subtype: 'background_tasks_killed',
          reason: 'closed',
          tasks: [
            {
              task_id: 'task-err',
              task_type: 'local_bash',
              description: 'Failing task',
            },
          ],
        },
      },
    ]);
    expect(
      adapterEvents.filter(
        event => event.type === 'harness:claude-code-background-tasks-killed',
      ),
    ).toHaveLength(1);
  });

  test('waits for session_state_changed idle when a background task finishes before the initial result', async () => {
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run quick background task.' })],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield {
        type: 'system',
        subtype: 'session_state_changed',
        state: 'running',
        uuid: '00000000-0000-0000-0000-000000000010',
        session_id: 'session-1',
      };
      yield {
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [],
        uuid: '00000000-0000-0000-0000-000000000011',
        session_id: 'session-1',
      };
      yield* textResponse('Started task.');
      yield result();

      yield* textResponse('Task output: BG_DONE.');
      yield result({ origin: { kind: 'task-notification' } });
      yield {
        type: 'system',
        subtype: 'session_state_changed',
        state: 'idle',
        uuid: '00000000-0000-0000-0000-000000000012',
        session_id: 'session-1',
      };
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      backgroundTasks: true,
    }).run();

    const text = emitted
      .filter(part => part.type === 'text-delta')
      .map(part => part.delta)
      .join('');
    expect(text).toContain('Started task.');
    expect(text).toContain('Task output: BG_DONE.');
    expect(context.finishStep).toHaveBeenCalledTimes(2);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'end_turn' },
      }),
    );
  });

  test('resets session_state_changed tracking per query so a later query without state events finishes on result', async () => {
    const { context, submissions } = createContext({
      submissions: [prompt({ id: 'p1', text: 'First turn.' })],
    });
    const originalFinishTurn = context.finishTurn;
    let queuedSecondPrompt = false;
    context.finishTurn = vi.fn(async input => {
      await originalFinishTurn(input);
      if (!queuedSecondPrompt) {
        queuedSecondPrompt = true;
        submissions.push(prompt({ id: 'p2', text: 'Second turn.' }));
      }
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield {
        type: 'system',
        subtype: 'session_state_changed',
        state: 'running',
        uuid: '00000000-0000-0000-0000-000000000020',
        session_id: 'session-1',
      };
      yield* textResponse('First answer.');
      yield result();
      yield {
        type: 'system',
        subtype: 'session_state_changed',
        state: 'idle',
        uuid: '00000000-0000-0000-0000-000000000021',
        session_id: 'session-1',
      };
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield* textResponse('Second answer without state events.');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      backgroundTasks: true,
    }).run();

    expect(queryMock).toHaveBeenCalledTimes(2);
    expect(context.finishTurn).toHaveBeenCalledTimes(2);
  });

  test('settles turn cleanly and reports killed tasks when backgroundTasks.waitMs expires', async () => {
    vi.useFakeTimers();
    try {
      const { context, emitted, adapterEvents } = createContext({
        submissions: [prompt({ id: 'p1', text: 'Run long task.' })],
      });
      let unblockClose: (() => void) | undefined;
      const closed = new Promise<void>(resolve => {
        unblockClose = resolve;
      });
      queryMock.mockImplementationOnce(() => {
        const iterator = (async function* () {
          yield sessionMessage('session-1');
          yield {
            type: 'system',
            subtype: 'background_tasks_changed',
            tasks: [
              {
                task_id: 'task-slow',
                task_type: 'local_bash',
                description: 'Long test suite',
              },
            ],
            uuid: '00000000-0000-0000-0000-000000000030',
            session_id: 'session-1',
          } as SDKMessage;
          yield* textResponse('Running long suite.');
          yield result();
          yield {
            type: 'stream_event',
            event: {
              type: 'content_block_delta',
              index: 0,
              delta: { type: 'text_delta', text: 'subagent chatter' },
            },
            parent_tool_use_id: 'toolu_subagent',
            session_id: 'session-1',
          } as SDKMessage;
          await closed;
        })();
        return Object.assign(iterator, {
          interrupt: vi.fn(async () => {}),
          close: vi.fn(() => {
            unblockClose?.();
          }),
        });
      });

      const runPromise = new ClaudeCodeDrive({
        context,
        sessionId: 'session-1',
        backgroundTasks: { enabled: true, waitMs: 5_000 },
      }).run();

      await vi.advanceTimersByTimeAsync(5_000);
      await runPromise;

      expect(context.finishTurn).toHaveBeenCalledTimes(1);
      expect(context.finishTurn).toHaveBeenCalledWith(
        expect.objectContaining({
          finishReason: { unified: 'stop', raw: 'end_turn' },
        }),
      );
      expect(
        vi.mocked(context.finishTurn).mock.calls[0]?.[0],
      ).not.toHaveProperty('error');
      expect(
        emitted.filter(
          part =>
            part.type === 'raw' &&
            (part.rawValue as { subtype?: string })?.subtype ===
              'background_tasks_killed',
        ),
      ).toEqual([
        {
          type: 'raw',
          rawValue: {
            type: 'system',
            subtype: 'background_tasks_killed',
            reason: 'background_wait_timeout',
            tasks: [
              {
                task_id: 'task-slow',
                task_type: 'local_bash',
                description: 'Long test suite',
              },
            ],
          },
        },
      ]);
      expect(
        adapterEvents.find(
          event => event.type === 'harness:claude-code-background-tasks-killed',
        )?.data,
      ).toEqual(
        expect.objectContaining({
          reason: 'background_wait_timeout',
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  test('disarms waitMs on requires_action and main-thread follow-up streaming', async () => {
    vi.useFakeTimers();
    try {
      const { context, emitted } = createContext({
        submissions: [prompt({ id: 'p1', text: 'Run background agent.' })],
      });
      let pushMessage: ((msg: SDKMessage | null) => void) | undefined;
      const queue: Array<SDKMessage | null> = [];
      const enqueue = (msg: SDKMessage | null) => {
        if (pushMessage != null) {
          const resolve = pushMessage;
          pushMessage = undefined;
          resolve(msg);
        } else {
          queue.push(msg);
        }
      };
      const nextMessage = () =>
        queue.length > 0
          ? Promise.resolve(queue.shift()!)
          : new Promise<SDKMessage | null>(resolve => {
              pushMessage = resolve;
            });

      queryMock.mockImplementationOnce(() => {
        const iterator = (async function* () {
          while (true) {
            const msg = await nextMessage();
            if (msg == null) return;
            yield msg;
          }
        })();
        return Object.assign(iterator, {
          interrupt: vi.fn(async () => {}),
          close: vi.fn(() => enqueue(null)),
        });
      });

      const runPromise = new ClaudeCodeDrive({
        context,
        sessionId: 'session-1',
        backgroundTasks: { enabled: true, waitMs: 5_000 },
      }).run();

      enqueue(sessionMessage('session-1'));
      enqueue({
        type: 'system',
        subtype: 'session_state_changed',
        state: 'running',
        uuid: '00000000-0000-0000-0000-000000000040',
        session_id: 'session-1',
      });
      enqueue({
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [
          {
            task_id: 'agent-1',
            task_type: 'local_agent',
            description: 'Background agent',
          },
        ],
        uuid: '00000000-0000-0000-0000-000000000041',
        session_id: 'session-1',
      });
      for (const msg of textResponse('Launched background agent.')) {
        enqueue(msg);
      }
      enqueue(result());

      await vi.advanceTimersByTimeAsync(2_500);
      enqueue({
        type: 'system',
        subtype: 'session_state_changed',
        state: 'requires_action',
        uuid: '00000000-0000-0000-0000-000000000042',
        session_id: 'session-1',
      });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(context.finishTurn).not.toHaveBeenCalled();

      enqueue({
        type: 'system',
        subtype: 'session_state_changed',
        state: 'running',
        uuid: '00000000-0000-0000-0000-000000000043',
        session_id: 'session-1',
      });
      await vi.advanceTimersByTimeAsync(2_000);

      for (const msg of textResponse('Background agent finished.')) {
        enqueue(msg);
      }
      await vi.advanceTimersByTimeAsync(10_000);
      expect(context.finishTurn).not.toHaveBeenCalled();

      enqueue({
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [],
        uuid: '00000000-0000-0000-0000-000000000044',
        session_id: 'session-1',
      });
      enqueue(result({ origin: { kind: 'task-notification' } }));
      enqueue({
        type: 'system',
        subtype: 'session_state_changed',
        state: 'idle',
        uuid: '00000000-0000-0000-0000-000000000045',
        session_id: 'session-1',
      });

      await runPromise;

      const text = emitted
        .filter(part => part.type === 'text-delta')
        .map(part => part.delta)
        .join('');
      expect(text).toContain('Background agent finished.');
      expect(context.finishTurn).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test('disarms backgroundTasks.waitMs when a steering message is delivered while parked', async () => {
    vi.useFakeTimers();
    try {
      const { context, submissions, emitted, notify } = createContext({
        submissions: [prompt({ id: 'p1', text: 'Run background task.' })],
      });
      let pushMessage: ((msg: SDKMessage | null) => void) | undefined;
      const queue: Array<SDKMessage | null> = [];
      const enqueue = (msg: SDKMessage | null) => {
        if (pushMessage != null) {
          const resolve = pushMessage;
          pushMessage = undefined;
          resolve(msg);
        } else {
          queue.push(msg);
        }
      };
      const nextMessage = () =>
        queue.length > 0
          ? Promise.resolve(queue.shift()!)
          : new Promise<SDKMessage | null>(resolve => {
              pushMessage = resolve;
            });

      const closeSpy = vi.fn(() => enqueue(null));
      let steerUuid: string | undefined;
      queryMock.mockImplementationOnce(
        ({
          prompt: promptStream,
        }: {
          prompt: AsyncIterable<{ uuid?: string }>;
        }) => {
          void (async () => {
            let count = 0;
            for await (const msg of promptStream) {
              count += 1;
              if (count === 2) {
                steerUuid = msg.uuid;
              }
            }
          })();
          const iterator = (async function* () {
            while (true) {
              const msg = await nextMessage();
              if (msg == null) return;
              yield msg;
            }
          })();
          return Object.assign(iterator, {
            interrupt: vi.fn(async () => {}),
            close: closeSpy,
          });
        },
      );

      const runPromise = new ClaudeCodeDrive({
        context,
        sessionId: 'session-1',
        backgroundTasks: { enabled: true, waitMs: 5_000 },
      }).run();

      enqueue(sessionMessage('session-1'));
      enqueue({
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [
          {
            task_id: 'task-1',
            task_type: 'local_bash',
            description: 'Background build',
          },
        ],
        uuid: '00000000-0000-0000-0000-000000000050',
        session_id: 'session-1',
      });
      for (const msg of textResponse('Build started.')) {
        enqueue(msg);
      }
      enqueue(result());

      await vi.advanceTimersByTimeAsync(4_000);
      submissions.push({
        type: 'submission',
        id: 's1',
        data: {
          type: 'steer',
          message: { content: 'Also check lint.' },
        },
      });
      notify();

      await vi.advanceTimersByTimeAsync(5_000);
      expect(closeSpy).not.toHaveBeenCalled();
      expect(context.finishTurn).not.toHaveBeenCalled();

      enqueue({
        type: 'command_lifecycle',
        command_uuid: steerUuid,
        state: 'started',
      } as never);
      enqueue({
        type: 'system',
        subtype: 'background_tasks_changed',
        tasks: [],
        uuid: '00000000-0000-0000-0000-000000000051',
        session_id: 'session-1',
      });
      for (const msg of textResponse('Lint is clean too.')) {
        enqueue(msg);
      }
      enqueue(result());

      await runPromise;

      const text = emitted
        .filter(part => part.type === 'text-delta')
        .map(part => part.delta)
        .join('');
      expect(text).toContain('Lint is clean too.');
      expect(context.finishTurn).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test('finishes turn as cancelled when cancel arrives before session_state_changed idle', async () => {
    const { context, submissions, notify } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run background task.' })],
    });
    let resolveParked: (() => void) | undefined;
    const parkedAfterResult = new Promise<void>(resolve => {
      resolveParked = resolve;
    });
    vi.mocked(context.finishStep).mockImplementation(async () => {
      resolveParked?.();
    });
    let pushMessage: ((msg: SDKMessage | null) => void) | undefined;
    const queue: Array<SDKMessage | null> = [];
    const enqueue = (msg: SDKMessage | null) => {
      if (pushMessage != null) {
        const resolve = pushMessage;
        pushMessage = undefined;
        resolve(msg);
      } else {
        queue.push(msg);
      }
    };
    const nextMessage = () =>
      queue.length > 0
        ? Promise.resolve(queue.shift()!)
        : new Promise<SDKMessage | null>(resolve => {
            pushMessage = resolve;
          });

    queryMock.mockImplementationOnce(() => {
      const iterator = (async function* () {
        while (true) {
          const msg = await nextMessage();
          if (msg == null) return;
          yield msg;
        }
      })();
      return Object.assign(iterator, {
        interrupt: vi.fn(async () => {}),
        close: vi.fn(() => enqueue(null)),
      });
    });

    const runPromise = new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      backgroundTasks: true,
    }).run();

    enqueue(sessionMessage('session-1'));
    enqueue({
      type: 'system',
      subtype: 'session_state_changed',
      state: 'running',
      uuid: '00000000-0000-0000-0000-000000000060',
      session_id: 'session-1',
    });
    enqueue({
      type: 'system',
      subtype: 'background_tasks_changed',
      tasks: [],
      uuid: '00000000-0000-0000-0000-000000000061',
      session_id: 'session-1',
    });
    for (const msg of textResponse('Working on it.')) {
      enqueue(msg);
    }
    enqueue(result());

    await parkedAfterResult;
    submissions.push({
      type: 'submission',
      id: 'c1',
      data: { type: 'cancel' },
    });
    notify();

    enqueue({
      type: 'system',
      subtype: 'session_state_changed',
      state: 'idle',
      uuid: '00000000-0000-0000-0000-000000000062',
      session_id: 'session-1',
    });

    await runPromise;

    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(context.finishStep).toHaveBeenCalledTimes(1);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
  });

  test('attaches parentToolUseId harnessMetadata to subagent host and built-in tool calls from task_started', async () => {
    const { context, emitted, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Delegate.' })],
    });
    vi.mocked(context.gateBuiltinTool).mockResolvedValueOnce({
      type: 'approved',
      partial: vi.fn(),
      result: vi.fn(),
      error: vi.fn(),
    });
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      yield {
        type: 'system',
        subtype: 'task_started',
        task_id: 'agent-1',
        tool_use_id: 'toolu_agent_1',
        description: 'Check weather',
        uuid: '00000000-0000-4000-8000-000000000001',
        session_id: 'session-1',
      };
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__weather',
          tool_use_id: 'toolu_sub_host',
          tool_input: { city: 'Oslo' },
          agent_id: 'agent-1',
        },
      });
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'Bash',
          tool_use_id: 'toolu_sub_bash',
          tool_input: { command: 'echo hi' },
          agent_id: 'agent-1',
        },
      });
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const expectedMetadata = {
      claudeCode: { parentToolUseId: 'toolu_agent_1' },
    };
    expect(emitted.filter(part => part.type === 'tool-call')).toEqual([
      {
        type: 'tool-call',
        toolCallId: 'toolu_sub_host',
        toolName: 'weather',
        input: '{"city":"Oslo"}',
        harnessMetadata: expectedMetadata,
      },
      {
        type: 'tool-call',
        toolCallId: 'toolu_sub_bash',
        toolName: 'Bash',
        input: '{"command":"echo hi"}',
        harnessExecuted: true,
        harnessMetadata: expectedMetadata,
      },
    ]);
    expect(context.executeHostTool).toHaveBeenCalledWith({
      toolCallId: 'toolu_sub_host',
      toolName: 'weather',
      input: { city: 'Oslo' },
      harnessMetadata: expectedMetadata,
    });
    expect(context.gateBuiltinTool).toHaveBeenCalledWith({
      toolCallId: 'toolu_sub_bash',
      toolName: 'Bash',
      input: { command: 'echo hi' },
      canSuspend: false,
      harnessMetadata: expectedMetadata,
    });
    expect(
      adapterEvents.find(
        event =>
          event.type === 'harness:claude-code-host-tool' &&
          (event.data as { toolUseId?: string }).toolUseId === 'toolu_sub_host',
      )?.data,
    ).toMatchObject({
      toolUseId: 'toolu_sub_host',
      harnessMetadata: expectedMetadata,
    });
  });

  test('falls back to subagent assistant parent_tool_use_id when task_started was not seen', async () => {
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Delegate.' })],
    });
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      yield {
        type: 'assistant',
        parent_tool_use_id: 'toolu_agent_fallback',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'toolu_sub_host_2',
              name: 'mcp__harness__weather',
              input: { city: 'Paris' },
            },
          ],
        },
      } as SDKMessage;
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__weather',
          tool_use_id: 'toolu_sub_host_2',
          tool_input: { city: 'Paris' },
          agent_id: 'agent-unknown',
        },
      });
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    const expectedMetadata = {
      claudeCode: { parentToolUseId: 'toolu_agent_fallback' },
    };
    expect(emitted.filter(part => part.type === 'tool-call')).toEqual([
      {
        type: 'tool-call',
        toolCallId: 'toolu_sub_host_2',
        toolName: 'weather',
        input: '{"city":"Paris"}',
        harnessMetadata: expectedMetadata,
      },
    ]);
    expect(context.executeHostTool).toHaveBeenCalledWith({
      toolCallId: 'toolu_sub_host_2',
      toolName: 'weather',
      input: { city: 'Paris' },
      harnessMetadata: expectedMetadata,
    });
  });

  test('preserves subagent harnessMetadata when replaying a suspended host tool in continueTurn', async () => {
    const harnessMetadata = {
      claudeCode: { parentToolUseId: 'toolu_agent_resumed' },
    };
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Delegate.' })],
      turns: [{ submissions: [prompt({ id: 'p1', text: 'Delegate.' })] }],
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-pending-tool',
          id: 'pending-tool:toolu_sub_pending',
          data: {
            turnKey: 'p1',
            toolUseId: 'toolu_sub_pending',
            toolName: 'weather',
            input: { city: 'Oslo' },
            harnessMetadata,
          },
        },
      ],
    });
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(context.executeHostTool).toHaveBeenCalledWith({
      toolCallId: 'toolu_sub_pending',
      toolName: 'weather',
      input: { city: 'Oslo' },
      harnessMetadata,
    });
  });

  test('ignores oversized parentToolUseId values and bounds cached subagent parent IDs', async () => {
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Delegate.' })],
    });
    scriptQuery(async function* (options) {
      yield sessionMessage('session-1');
      yield {
        type: 'system',
        subtype: 'task_started',
        task_id: 'agent-oversized',
        tool_use_id: 'x'.repeat(300),
        description: 'Oversized parent ID',
        uuid: '00000000-0000-4000-8000-000000000002',
        session_id: 'session-1',
      };
      for (let i = 0; i < 1030; i++) {
        yield {
          type: 'system',
          subtype: 'task_started',
          task_id: `agent-${i}`,
          tool_use_id: `toolu_agent_${i}`,
          description: `Task ${i}`,
          uuid: '00000000-0000-4000-8000-000000000003',
          session_id: 'session-1',
        };
      }
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__weather',
          tool_use_id: 'toolu_sub_oversized',
          tool_input: { city: 'Oslo' },
          agent_id: 'agent-oversized',
        },
      });
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__weather',
          tool_use_id: 'toolu_sub_evicted',
          tool_input: { city: 'Oslo' },
          agent_id: 'agent-0',
        },
      });
      await callHook({
        options,
        name: 'PreToolUse',
        input: {
          tool_name: 'mcp__harness__weather',
          tool_use_id: 'toolu_sub_recent',
          tool_input: { city: 'Oslo' },
          agent_id: 'agent-1029',
        },
      });
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(emitted.filter(part => part.type === 'tool-call')).toEqual([
      {
        type: 'tool-call',
        toolCallId: 'toolu_sub_oversized',
        toolName: 'weather',
        input: '{"city":"Oslo"}',
      },
      {
        type: 'tool-call',
        toolCallId: 'toolu_sub_evicted',
        toolName: 'weather',
        input: '{"city":"Oslo"}',
      },
      {
        type: 'tool-call',
        toolCallId: 'toolu_sub_recent',
        toolName: 'weather',
        input: '{"city":"Oslo"}',
        harnessMetadata: {
          claudeCode: { parentToolUseId: 'toolu_agent_1029' },
        },
      },
    ]);
  });

  test('forwards programmatic agents to query() and strips unsupported fields', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Delegate a review.' })],
    });
    let seenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      agents: {
        reviewer: {
          description: 'Reviews code changes',
          prompt: 'Inspect the diff and report issues.',
          tools: ['Read', 'Grep', 'mcp__harness__lookup'],
          disallowedTools: ['Bash'],
          model: 'sonnet',
          skills: ['code-review'],
          maxTurns: 6,
          effort: 'high',
          permissionMode: 'bypassPermissions',
          mcpServers: ['custom'],
          memory: 'project',
        } as never,
      },
    }).run();

    expect(seenOptions?.agents).toEqual({
      reviewer: {
        description: 'Reviews code changes',
        prompt: 'Inspect the diff and report issues.',
        tools: ['Read', 'Grep', 'mcp__harness__lookup'],
        disallowedTools: ['Bash'],
        model: 'sonnet',
        skills: ['code-review'],
        maxTurns: 6,
        effort: 'high',
      },
    });
  });

  test('defensively clones agents on construction and per query', async () => {
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'First turn.' })],
    });
    const tools = ['Read'];
    const disallowedTools = ['Bash'];
    const skills = ['review'];
    const agents = {
      reviewer: {
        description: 'Reviews code changes',
        prompt: 'Review thoroughly.',
        tools,
        disallowedTools,
        skills,
      },
    };
    let seenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      seenOptions = options;
      options.agents?.reviewer?.tools?.push('MutatedBySdk');
      yield sessionMessage('session-1');
      yield result();
    });

    const drive = new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      agents,
    });

    tools.push('Write');
    disallowedTools.push('Edit');
    skills.push('extra');
    agents.reviewer.description = 'Mutated description';

    await drive.run();

    expect(seenOptions?.agents).toEqual({
      reviewer: {
        description: 'Reviews code changes',
        prompt: 'Review thoroughly.',
        tools: ['Read', 'MutatedBySdk'],
        disallowedTools: ['Bash'],
        skills: ['review'],
      },
    });
    expect(tools).toEqual(['Read', 'Write']);
    expect(seenOptions?.agents?.reviewer?.tools).not.toBe(tools);
    expect(seenOptions?.agents?.reviewer?.disallowedTools).not.toBe(
      disallowedTools,
    );
    expect(seenOptions?.agents?.reviewer?.skills).not.toBe(skills);
  });

  test('normalizes agent.model and populates modelOverrides under ai-gateway auth while preserving aliases', async () => {
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, model: 'anthropic/claude-opus-5.5' },
        }),
      ],
      authentication: {
        mode: 'ai-gateway',
        apiKey: 'gateway-test-key',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
    });
    let seenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      agents: {
        reviewer: {
          description: 'Reviews code',
          prompt: 'Review.',
          model: 'anthropic/claude-sonnet-4.5',
        },
        helper: {
          description: 'Quick helper',
          prompt: 'Help.',
          model: 'haiku',
        },
        inherited: {
          description: 'Inherits model',
          prompt: 'Inherit.',
          model: 'inherit',
        },
      },
    }).run();

    expect(seenOptions?.model).toBe('anthropic/claude-opus-5.5');
    expect(seenOptions?.agents).toEqual({
      reviewer: {
        description: 'Reviews code',
        prompt: 'Review.',
        model: 'anthropic/claude-sonnet-4.5',
      },
      helper: {
        description: 'Quick helper',
        prompt: 'Help.',
        model: 'haiku',
      },
      inherited: {
        description: 'Inherits model',
        prompt: 'Inherit.',
        model: 'inherit',
      },
    });
    expect(seenOptions?.settings).toEqual({
      autoMemoryEnabled: false,
      disableSkillShellExecution: true,
      modelOverrides: {
        'claude-opus-5-5': 'anthropic/claude-opus-5.5',
        'claude-sonnet-4-5': 'anthropic/claude-sonnet-4.5',
      },
    });
  });

  test('populates modelOverrides from agent.model under ai-gateway auth even when top-level model is unset', async () => {
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, model: undefined },
        }),
      ],
      authentication: {
        mode: 'ai-gateway',
        apiKey: 'gateway-test-key',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
    });
    let seenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      agents: {
        reviewer: {
          description: 'Reviews code',
          prompt: 'Review.',
          model: 'anthropic/claude-sonnet-4.5',
        },
      },
    }).run();

    expect(seenOptions?.model).toBeUndefined();
    expect(seenOptions?.agents?.reviewer?.model).toBe(
      'anthropic/claude-sonnet-4.5',
    );
    expect(seenOptions?.settings).toEqual({
      autoMemoryEnabled: false,
      disableSkillShellExecution: true,
      modelOverrides: {
        'claude-sonnet-4-5': 'anthropic/claude-sonnet-4.5',
      },
    });
  });

  test('normalizes agent.model under direct auth and preserves aliases', async () => {
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi.',
          turnSettings: { ...settings, model: 'anthropic/claude-opus-5.5' },
        }),
      ],
      authentication: {
        mode: 'direct',
        provider: 'anthropic',
        apiKey: 'sk-ant-test-key',
        env: { ANTHROPIC_API_KEY: 'sk-ant-test-key' },
      },
    });
    let seenOptions: Options | undefined;
    scriptQuery(async function* (options) {
      seenOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context,
      sessionId: 'session-1',
      agents: {
        reviewer: {
          description: 'Reviews code',
          prompt: 'Review.',
          model: 'anthropic/claude-sonnet-4.5',
        },
        fast: {
          description: 'Fast agent',
          prompt: 'Be quick.',
          model: 'sonnet',
        },
      },
    }).run();

    expect(seenOptions?.model).toBe('claude-opus-5-5');
    expect(seenOptions?.agents).toEqual({
      reviewer: {
        description: 'Reviews code',
        prompt: 'Review.',
        model: 'claude-sonnet-4-5',
      },
      fast: {
        description: 'Fast agent',
        prompt: 'Be quick.',
        model: 'sonnet',
      },
    });
    expect(seenOptions?.settings).toEqual({
      autoMemoryEnabled: false,
      disableSkillShellExecution: true,
    });
  });

  test('omits agents from query() options when unset or empty', async () => {
    const { context: unsetContext } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hello.' })],
    });
    let unsetOptions: Options | undefined;
    scriptQuery(async function* (options) {
      unsetOptions = options;
      yield sessionMessage('session-1');
      yield result();
    });

    await new ClaudeCodeDrive({
      context: unsetContext,
      sessionId: 'session-1',
    }).run();

    expect(unsetOptions?.agents).toBeUndefined();
    expect(unsetOptions && 'agents' in unsetOptions).toBe(false);

    const { context: emptyContext } = createContext({
      submissions: [prompt({ id: 'p2', text: 'Hello again.' })],
    });
    let emptyOptions: Options | undefined;
    scriptQuery(async function* (options) {
      emptyOptions = options;
      yield sessionMessage('session-2');
      yield result();
    });

    await new ClaudeCodeDrive({
      context: emptyContext,
      sessionId: 'session-2',
      agents: {},
    }).run();

    expect(emptyOptions?.agents).toBeUndefined();
    expect(emptyOptions && 'agents' in emptyOptions).toBe(false);
  });

  test('forwards rate_limit_event messages emitted before result as raw stream parts', async () => {
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hello.' })],
    });
    const rateLimitEvent: SDKMessage = {
      type: 'rate_limit_event',
      rate_limit_info: {
        status: 'rejected',
        resetsAt: 1798300800,
        rateLimitType: 'five_hour',
      },
      uuid: '00000000-0000-4000-8000-000000000001',
      session_id: 'session-1',
    };
    scriptQuery(async function* () {
      yield sessionMessage('session-1');
      yield rateLimitEvent;
      yield* textResponse('Done.');
      yield result();
    });

    await new ClaudeCodeDrive({ context, sessionId: 'session-1' }).run();

    expect(emitted).toContainEqual({
      type: 'raw',
      rawValue: rateLimitEvent,
    });
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'end_turn' },
      }),
    );
  });
});

describe('commands that run when the drive yields', () => {
  const turnSubmissions = [prompt({ id: 'p1', text: 'Run the tests.' })];
  const command = { command: 'pnpm test' };
  const usage = { input_tokens: 3, output_tokens: 0 };
  const interrupted = {
    message: 'The Bash call was interrupted before it finished.',
  };

  const createGate = () => ({
    type: 'approved' as const,
    partial: vi.fn(async () => {}),
    result: vi.fn(async () => {}),
    error: vi.fn(async () => {}),
    handOver: vi.fn(async () => {}),
  });

  /**
   * Lines of a model response that calls `Bash` once per tool use ID, and of
   * the hook that asks the drive about each call.
   */
  const bashCalls = (toolUseIds: string[]) => [
    sessionMessage('session-1'),
    streamEvent({ type: 'message_start', message: { id: 'msg_1', usage } }),
    ...toolUseIds.map((id, index) =>
      streamEvent({
        type: 'content_block_start',
        index,
        content_block: { type: 'tool_use', id, name: 'Bash', input: {} },
      }),
    ),
    streamEvent({
      type: 'message_delta',
      delta: { stop_reason: 'tool_use' },
      usage: { output_tokens: 7 },
    }),
    streamEvent({ type: 'message_stop' }),
    ...toolUseIds.map(id => ({
      hook: 'PreToolUse',
      input: { tool_name: 'Bash', tool_use_id: id, tool_input: command },
    })),
  ];

  /**
   * Lines of a finished call: the hook that reports its result, and the result
   * that the model gets.
   */
  const bashResult = (toolUseId: string) => [
    {
      hook: 'PostToolUse',
      input: {
        tool_name: 'Bash',
        tool_use_id: toolUseId,
        tool_response: { stdout: 'passed' },
      },
    },
    {
      type: 'user',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: toolUseId, content: 'passed' },
        ],
      },
    },
  ];

  const answer = () => [
    ...textResponse('All tests pass.'),
    streamEvent({ type: 'message_stop' }),
    result(),
  ];

  const toLines = (messages: unknown[]) =>
    messages.map(message => `${JSON.stringify(message)}\n`).join('');

  /**
   * Creates a sandbox whose Claude Code process answers `initialize`.
   */
  const createSandbox = () =>
    createReconnectableSandbox({
      answer: input =>
        input === 'initialize\n' ? toLines([{ initialized: true }]) : undefined,
    });

  /**
   * Scripts a query that works like the one of the SDK: it yields the stdout
   * lines of the sandbox process until the process ends, and calls the hooks
   * that they ask for. It holds the messages back until the process answered
   * `initialize`. It reports `lastResult` to the hook after the process ended,
   * like for a line that was on its way.
   */
  function scriptProcessQuery(lastResult?: Record<string, unknown>) {
    let initialized!: () => void;
    let failed!: (reason: Error) => void;
    const initialization = new Promise<void>((resolve, reject) => {
      initialized = resolve;
      failed = reject;
    });
    initialization.catch(() => {});
    scriptQuery(async function* (options, messages) {
      const spawned = options.spawnClaudeCodeProcess!({
        command: '',
        args: [],
        env: {},
        signal: options.abortController!.signal,
      });
      spawned.stdin.write('initialize\n');
      void initialization
        .then(async () => {
          for await (const { message } of messages) {
            spawned.stdin.write(`${message.content}\n`);
          }
        })
        .catch(() => {});
      let error: Error | undefined;
      spawned.once('error', reason => {
        error = reason;
      });
      const exited = new Promise(resolve => spawned.once('exit', resolve));
      for await (const line of createInterface({ input: spawned.stdout })) {
        const message = JSON.parse(line);
        if (message.initialized) initialized();
        else if (message.hook == null) yield message;
        else
          void callHook({ options, name: message.hook, input: message.input });
      }
      if (lastResult != null) {
        void callHook({ options, name: 'PostToolUse', input: lastResult });
      }
      await exited;
      failed(error ?? new Error('The process ended.'));
      if (error != null) throw error;
    }).initializeWith(initialization);
  }

  /**
   * Creates the context of one drive of the turn, on the log that the drives
   * before it left behind.
   */
  function createDrive(options: {
    sandbox?: ReturnType<typeof createReconnectableSandbox>;
    adapterEvents?: HarnessV2LogAdapterEvent[];
    gates?: Array<
      ReturnType<typeof createGate> | { type: 'denied'; reason: string }
    >;
    toolOutputs?: Record<string, 'interrupted' | 'result'>;
    submissions?: HarnessV2LogSubmissionEvent[];
  }) {
    const { sandbox, adapterEvents, gates = [], toolOutputs = {} } = options;
    const drive = createContext({
      submissions: options.submissions ?? turnSubmissions,
      ...(adapterEvents != null && {
        adapterEvents,
        turns: [{ submissions: turnSubmissions }],
      }),
    });
    if (sandbox != null) Object.assign(drive.sandboxSession, sandbox.session);
    drive.context.log.getEffect = ({ key }) => {
      const type = toolOutputs[key.replace('tool:', '')];
      return type == null
        ? undefined
        : ({ end: { data: { output: { type } } } } as never);
    };
    for (const gate of gates) {
      drive.context.gateBuiltinTool.mockResolvedValueOnce(gate);
    }
    return {
      ...drive,
      run: () =>
        new ClaudeCodeDrive({
          context: drive.context,
          sessionId: 'session-1',
        }).run(),
    };
  }

  /**
   * Runs a first drive that yields once Claude Code runs the given calls.
   */
  async function yieldWhileRunning(options: {
    sandbox: ReturnType<typeof createReconnectableSandbox>;
    toolUseIds: string[];
  }) {
    const { sandbox, toolUseIds } = options;
    const gates = toolUseIds.map(createGate);
    const drive = createDrive({ sandbox, gates });
    scriptProcessQuery();
    const ran = drive.run();
    sandbox.write(toLines(bashCalls(toolUseIds)));
    await vi.waitFor(() =>
      expect(drive.context.gateBuiltinTool).toHaveBeenCalledTimes(
        toolUseIds.length,
      ),
    );
    await new Promise(resolve => setTimeout(resolve, 10));
    drive.yieldController.abort();
    await ran;
    return { ...drive, gates };
  }

  test('leaves the command running and hands its call over', async () => {
    const sandbox = createSandbox();
    const { context, gates, adapterEvents } = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });

    expect(gates[0].handOver).toHaveBeenCalledTimes(1);
    expect(gates[0].error).not.toHaveBeenCalled();
    expect(gates[0].result).not.toHaveBeenCalled();
    expect(sandbox.kill).not.toHaveBeenCalled();
    expect(sandbox.getStdin()).toBe('initialize\nRun the tests.\n');
    expect(context.finishStep).not.toHaveBeenCalled();
    expect(context.finishTurn).not.toHaveBeenCalled();
    expect(
      adapterEvents.filter(
        event => event.type === 'harness:claude-code-running-commands',
      ),
    ).toEqual([
      {
        type: 'harness:claude-code-running-commands',
        id: expect.any(String),
        data: {
          turnKey: 'p1',
          process: {
            processId: 'process-1',
            stdoutLines: 7,
            stdoutDigest: expect.any(String),
          },
          toolCalls: [{ toolUseId: 'toolu_1', input: command }],
          step: {
            usage: { input_tokens: 3, output_tokens: 7 },
            stopReason: 'tool_use',
          },
          stepToolUseIds: ['toolu_1'],
          stepToolResultIds: [],
          endedTurnByHostTool: false,
          initialMessageUuids: [expect.any(String)],
          steerUuids: [],
        },
      },
    ]);
  });

  test('picks the command up in the next drive and finishes the turn', async () => {
    const sandbox = createSandbox();
    const { adapterEvents } = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });
    sandbox.write(toLines(bashResult('toolu_1')));

    const gate = createGate();
    const { context, emitted, run } = createDrive({
      sandbox,
      adapterEvents,
      gates: [gate],
      toolOutputs: { toolu_1: 'interrupted' },
    });
    scriptProcessQuery();
    const ran = run();
    await vi.waitFor(() => expect(gate.result).toHaveBeenCalled());
    sandbox.write(toLines(answer()));
    await ran;

    expect(context.gateBuiltinTool).toHaveBeenCalledExactlyOnceWith({
      toolCallId: 'toolu_1',
      toolName: 'Bash',
      input: command,
      canSuspend: false,
    });
    expect(gate.result).toHaveBeenCalledExactlyOnceWith({
      raw: { stdout: 'passed' },
    });
    expect(sandbox.attach).toHaveBeenCalledExactlyOnceWith({
      processId: 'process-1',
    });
    expect(emitted.filter(part => part.type === 'tool-call')).toEqual([]);
    expect(
      emitted.flatMap(part => (part.type === 'text-delta' ? part.delta : [])),
    ).toEqual(['All tests pass.']);
    expect(context.finishStep.mock.calls).toMatchObject([
      [
        {
          stepNumber: 0,
          finishReason: { unified: 'tool-calls' },
          usage: { inputTokens: { total: 3 }, outputTokens: { total: 7 } },
        },
      ],
      [{ stepNumber: 1, finishReason: { unified: 'stop' } }],
    ]);
    expect(context.finishTurn).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'end_turn' },
      }),
    );
  });

  test('hands the command over again if it also outlives the next drive', async () => {
    const sandbox = createSandbox();
    const first = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });

    const gate = createGate();
    const { adapterEvents, yieldController, run } = createDrive({
      sandbox,
      adapterEvents: first.adapterEvents,
      gates: [gate],
      toolOutputs: { toolu_1: 'interrupted' },
    });
    scriptProcessQuery();
    const ran = run();
    await vi.waitFor(() => expect(sandbox.attach).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 10));
    yieldController.abort();
    await ran;

    expect(gate.handOver).toHaveBeenCalledTimes(1);
    expect(sandbox.kill).not.toHaveBeenCalled();
    const events = adapterEvents.filter(
      event => event.type === 'harness:claude-code-running-commands',
    );
    expect(events).toHaveLength(2);
    expect(events[1].data).toEqual({
      ...(events[0].data as object),
      process: {
        processId: 'process-1',
        stdoutLines: 8,
        stdoutDigest: expect.any(String),
      },
    });
  });

  test('hands the calls over again if the next drive yields before it reconnects', async () => {
    const sandbox = createSandbox();
    const first = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });

    const gate = createGate();
    const { context, yieldController, run } = createDrive({
      sandbox,
      adapterEvents: first.adapterEvents,
      toolOutputs: { toolu_1: 'interrupted' },
    });
    context.gateBuiltinTool.mockImplementationOnce(async () => {
      yieldController.abort();
      return gate;
    });
    await run();

    expect(gate.handOver).toHaveBeenCalledTimes(1);
    expect(sandbox.attach).not.toHaveBeenCalled();
    expect(sandbox.kill).not.toHaveBeenCalled();
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test.each(['attached to the process', 'got its whole stdout'])(
    'hands the command over again if the next drive yields before it %s',
    async until => {
      const sandbox = createSandbox();
      const first = await yieldWhileRunning({
        sandbox,
        toolUseIds: ['toolu_1'],
      });
      const resume =
        until === 'attached to the process'
          ? sandbox.holdAttach()
          : sandbox.holdStdout();

      const gate = createGate();
      const { context, adapterEvents, yieldController, run } = createDrive({
        sandbox,
        adapterEvents: first.adapterEvents,
        gates: [gate],
        toolOutputs: { toolu_1: 'interrupted' },
      });
      scriptProcessQuery();
      const ran = run();
      await vi.waitFor(() => expect(sandbox.attach).toHaveBeenCalled());
      yieldController.abort();
      await new Promise(resolve => setTimeout(resolve, 10));
      resume();
      await ran;

      expect(gate.handOver).toHaveBeenCalledTimes(1);
      expect(sandbox.kill).not.toHaveBeenCalled();
      expect(context.finishTurn).not.toHaveBeenCalled();
      const events = adapterEvents.filter(
        event => event.type === 'harness:claude-code-running-commands',
      );
      expect(events).toHaveLength(2);
      expect(events[1].data).toMatchObject({
        process: { processId: 'process-1', stdoutLines: 8 },
        toolCalls: [{ toolUseId: 'toolu_1' }],
      });
    },
  );

  test('kills the command if a drive that yields cannot reconnect in time', async () => {
    const sandbox = createSandbox();
    const first = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });
    sandbox.holdStdout();

    const gate = createGate();
    const { context, yieldController, run } = createDrive({
      sandbox,
      adapterEvents: first.adapterEvents,
      gates: [gate],
      toolOutputs: { toolu_1: 'interrupted' },
    });
    scriptProcessQuery();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const ran = run();
      await vi.waitFor(() => expect(sandbox.attach).toHaveBeenCalled());
      await new Promise(resolve => setImmediate(resolve));
      yieldController.abort();
      const settle = async () => {
        for (let i = 0; i < 5; i++) {
          await new Promise(resolve => setImmediate(resolve));
        }
      };
      await settle();
      await vi.advanceTimersByTimeAsync(4_999);
      await settle();
      expect(sandbox.kill).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await settle();
      expect(sandbox.kill).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_000);
      await ran;
    } finally {
      vi.useRealTimers();
    }

    expect(gate.handOver).not.toHaveBeenCalled();
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test('starts no new Claude Code if the process is gone when a drive that yields reconnects', async () => {
    const sandbox = createSandbox();
    const first = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });
    const resume = sandbox.holdAttach(null);

    const gate = createGate();
    const { context, yieldController, run } = createDrive({
      sandbox,
      adapterEvents: first.adapterEvents,
      gates: [gate],
      toolOutputs: { toolu_1: 'interrupted' },
    });
    scriptProcessQuery();
    const queries = queryMock.mock.calls.length;
    const ran = run();
    await vi.waitFor(() => expect(sandbox.attach).toHaveBeenCalled());
    yieldController.abort();
    await new Promise(resolve => setTimeout(resolve, 10));
    resume();
    await ran;

    expect(queryMock).toHaveBeenCalledTimes(queries + 1);
    expect(gate.handOver).not.toHaveBeenCalled();
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  const steer: HarnessV2LogSubmissionEvent = {
    type: 'submission',
    id: 's1',
    data: { type: 'steer', message: { content: 'Also run the linter.' } },
  };

  test('delivers a steering message sent between two drives to the running process', async () => {
    const sandbox = createSandbox();
    const first = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });
    const resume = sandbox.holdStdout();

    const { context, yieldController, run } = createDrive({
      sandbox,
      adapterEvents: first.adapterEvents,
      gates: [createGate()],
      toolOutputs: { toolu_1: 'interrupted' },
      submissions: [...turnSubmissions, steer],
    });
    scriptProcessQuery();
    const ran = run();
    await vi.waitFor(() => expect(sandbox.attach).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(context.log.getUndeliveredSubmissions()).toEqual([steer]);
    resume();
    await vi.waitFor(() =>
      expect(sandbox.getStdin()).toBe(
        'initialize\nRun the tests.\ninitialize\nAlso run the linter.\n',
      ),
    );
    yieldController.abort();
    await ran;

    expect(context.log.getUndeliveredSubmissions()).toEqual([]);
    expect(sandbox.kill).not.toHaveBeenCalled();
  });

  test('leaves a steering message to the next drive if it yields before it reconnects', async () => {
    const sandbox = createSandbox();
    const first = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });
    const resume = sandbox.holdStdout();

    const gate = createGate();
    const { context, adapterEvents, yieldController, run } = createDrive({
      sandbox,
      adapterEvents: first.adapterEvents,
      gates: [gate],
      toolOutputs: { toolu_1: 'interrupted' },
      submissions: [...turnSubmissions, steer],
    });
    scriptProcessQuery();
    const ran = run();
    await vi.waitFor(() => expect(sandbox.attach).toHaveBeenCalled());
    yieldController.abort();
    await new Promise(resolve => setTimeout(resolve, 10));
    resume();
    await ran;

    expect(gate.handOver).toHaveBeenCalledTimes(1);
    expect(context.log.getUndeliveredSubmissions()).toEqual([steer]);
    expect(sandbox.getStdin()).not.toContain('Also run the linter.');
    expect(adapterEvents.at(-1)!.data).toMatchObject({ steerUuids: [] });
  });

  test('delivers a steering message to the resumed session if the process is gone', async () => {
    const sandbox = createSandbox();
    const { adapterEvents } = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });
    sandbox.attach.mockResolvedValue(null);

    const { context, run } = createDrive({
      sandbox,
      adapterEvents,
      gates: [createGate()],
      toolOutputs: { toolu_1: 'interrupted' },
      submissions: [...turnSubmissions, steer],
    });
    scriptProcessQuery();
    const received: unknown[] = [];
    scriptQuery(async function* (_options, messages) {
      for await (const { message, uuid } of messages as AsyncIterable<{
        message: { content: unknown };
        uuid: string;
      }>) {
        received.push(message.content);
        if (received.length < 2) continue;
        yield {
          type: 'command_lifecycle',
          command_uuid: uuid,
          state: 'started',
        } as never;
        break;
      }
      yield* textResponse('Continued.');
      yield result();
    });
    await run();

    expect(received).toEqual([
      'Your previous run of this task was interrupted. Continue where you stopped.',
      'Also run the linter.',
    ]);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('hands over only the parallel calls that still run', async () => {
    const sandbox = createSandbox();
    const gates = [createGate(), createGate()];
    const first = createDrive({ sandbox, gates });
    scriptProcessQuery();
    const firstRan = first.run();
    sandbox.write(
      toLines([...bashCalls(['toolu_1', 'toolu_2']), ...bashResult('toolu_1')]),
    );
    await vi.waitFor(() => expect(gates[0].result).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 10));
    first.yieldController.abort();
    await firstRan;

    expect(gates[0].handOver).not.toHaveBeenCalled();
    expect(gates[1].handOver).toHaveBeenCalledTimes(1);
    expect(first.context.finishStep).not.toHaveBeenCalled();

    sandbox.write(toLines([...bashResult('toolu_2'), ...answer()]));
    const gate = createGate();
    const { context, run } = createDrive({
      sandbox,
      adapterEvents: first.adapterEvents,
      gates: [gate],
      toolOutputs: { toolu_1: 'result', toolu_2: 'interrupted' },
    });
    scriptProcessQuery();
    await run();

    expect(context.gateBuiltinTool).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ toolCallId: 'toolu_2' }),
    );
    expect(gate.result).toHaveBeenCalledTimes(1);
    expect(context.finishStep).toHaveBeenCalledTimes(2);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('kills the commands if Claude Code misses the answer of a hook', async () => {
    const sandbox = createSandbox();
    const gates = [createGate(), createGate()];
    const { context, adapterEvents, yieldController, run } = createDrive({
      sandbox,
      gates,
    });
    scriptProcessQuery({
      tool_name: 'Bash',
      tool_use_id: 'toolu_1',
      tool_response: { stdout: 'passed' },
    });
    const ran = run();
    sandbox.write(toLines(bashCalls(['toolu_1', 'toolu_2'])));
    await vi.waitFor(() =>
      expect(context.gateBuiltinTool).toHaveBeenCalledTimes(2),
    );
    await new Promise(resolve => setTimeout(resolve, 10));
    yieldController.abort();
    await ran;

    expect(gates[0].result).toHaveBeenCalledTimes(1);
    expect(gates[1].handOver).not.toHaveBeenCalled();
    expect(sandbox.kill).toHaveBeenCalledTimes(1);
    expect(
      adapterEvents.filter(
        event => event.type === 'harness:claude-code-running-commands',
      ),
    ).toEqual([]);
  });

  test('leaves a command running that waited for approval before', async () => {
    const sandbox = createSandbox();
    const deferred = {
      turnKey: 'p1',
      toolUseId: 'toolu_1',
      toolName: 'Bash',
      input: command,
    };
    const gates = [createGate(), createGate()];
    const first = createDrive({
      sandbox,
      adapterEvents: [
        {
          type: 'harness:claude-code-session',
          id: 'session:p1:session-1',
          data: { turnKey: 'p1', sessionId: 'session-1' },
        },
        {
          type: 'harness:claude-code-step',
          id: 'step:p1:0',
          data: {
            turnKey: 'p1',
            stepNumber: 0,
            usage: createEmptyHarnessV2Usage(),
          },
        },
        {
          type: 'harness:claude-code-deferred-tool',
          id: 'deferred-tool:toolu_1',
          data: deferred,
        },
      ],
      gates: [gates[0]],
    });
    scriptProcessQuery();
    const firstRan = first.run();
    sandbox.write(
      toLines([
        sessionMessage('session-1'),
        ...bashCalls(['toolu_1']).filter(line => 'hook' in line),
      ]),
    );
    await vi.waitFor(() =>
      expect(first.adapterEvents.length).toBeGreaterThan(2),
    );
    await new Promise(resolve => setTimeout(resolve, 20));
    first.yieldController.abort();
    await firstRan;

    expect(gates[0].handOver).toHaveBeenCalledTimes(1);
    expect(sandbox.kill).not.toHaveBeenCalled();
    expect(first.adapterEvents.at(-1)).toMatchObject({
      type: 'harness:claude-code-deferred-tool-done',
      data: { toolUseId: 'toolu_1' },
    });

    sandbox.write(toLines([...bashResult('toolu_1'), ...answer()]));
    const { context, run } = createDrive({
      sandbox,
      adapterEvents: first.adapterEvents,
      gates: [gates[1]],
      toolOutputs: { toolu_1: 'interrupted' },
    });
    scriptProcessQuery();
    await run();

    expect(gates[1].result).toHaveBeenCalledTimes(1);
    expect(context.finishStep).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ stepNumber: 1 }),
    );
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('keeps waiting for a steering message that an earlier drive delivered', async () => {
    const sandbox = createSandbox();
    const { adapterEvents } = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });
    const event = adapterEvents.at(-1)!;
    Object.assign(event.data as object, { steerUuids: ['steer-1'] });
    sandbox.write(
      toLines([
        ...bashResult('toolu_1'),
        ...answer(),
        {
          type: 'command_lifecycle',
          command_uuid: 'steer-1',
          state: 'started',
        },
        ...answer(),
      ]),
    );

    const { context, run } = createDrive({
      sandbox,
      adapterEvents,
      gates: [createGate()],
      toolOutputs: { toolu_1: 'interrupted' },
    });
    scriptProcessQuery();
    await run();

    expect(context.finishStep).toHaveBeenCalledTimes(3);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('ends the calls with an error and resumes the session if the process is gone', async () => {
    const sandbox = createSandbox();
    const { adapterEvents } = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });
    sandbox.attach.mockResolvedValue(null);

    const gate = createGate();
    const { context, run } = createDrive({
      sandbox,
      adapterEvents,
      gates: [gate],
      toolOutputs: { toolu_1: 'interrupted' },
    });
    scriptProcessQuery();
    const received: unknown[] = [];
    scriptQuery(async function* (options, messages) {
      received.push(options.resume, await firstContent(messages));
      yield* textResponse('Continued.');
      yield result();
    });
    await run();

    expect(gate.error).toHaveBeenCalledExactlyOnceWith(interrupted);
    expect(gate.handOver).not.toHaveBeenCalled();
    expect(received).toEqual([
      'session-1',
      'Your previous run of this task was interrupted. Continue where you stopped.',
    ]);
    expect(context.finishStep.mock.calls).toMatchObject([
      [{ stepNumber: 0, finishReason: { unified: 'tool-calls' } }],
      [{ stepNumber: 1, finishReason: { unified: 'stop' } }],
    ]);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('ends the calls and resumes the session if the process ended and its stdout is incomplete', async () => {
    const sandbox = createSandbox();
    const { adapterEvents } = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });
    sandbox.holdStdout();
    sandbox.exit(0);

    const gate = createGate();
    const { context, run } = createDrive({
      sandbox,
      adapterEvents,
      gates: [gate],
      toolOutputs: { toolu_1: 'interrupted' },
    });
    scriptProcessQuery();
    scriptQuery(async function* () {
      yield* textResponse('Continued.');
      yield result();
    });
    await run();

    expect(gate.error).toHaveBeenCalledExactlyOnceWith(interrupted);
    expect(gate.result).not.toHaveBeenCalled();
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('kills the command and resumes the session if the drive that picked it up crashed', async () => {
    const sandbox = createSandbox();
    const { adapterEvents } = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });

    const { context, run } = createDrive({
      sandbox,
      adapterEvents,
      toolOutputs: { toolu_1: 'interrupted' },
    });
    context.gateBuiltinTool.mockResolvedValue({
      type: 'denied',
      reason: 'This call was interrupted in an earlier attempt.',
    });
    scriptQuery(async function* () {
      yield* textResponse('Continued.');
      yield result();
    });
    await run();

    expect(sandbox.kill).toHaveBeenCalledTimes(1);
    expect(context.finishStep).toHaveBeenCalledTimes(1);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('does not look for the process of commands that have results', async () => {
    const sandbox = createSandbox();
    const { adapterEvents } = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });

    const { context, run } = createDrive({
      sandbox,
      adapterEvents,
      toolOutputs: { toolu_1: 'result' },
    });
    scriptQuery(async function* () {
      yield* textResponse('Continued.');
      yield result();
    });
    await run();

    expect(context.gateBuiltinTool).not.toHaveBeenCalled();
    expect(sandbox.attach).not.toHaveBeenCalled();
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('kills the command if the user cancelled the turn in between', async () => {
    const sandbox = createSandbox();
    const { adapterEvents } = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });

    const gate = createGate();
    const { context, run } = createDrive({
      sandbox,
      adapterEvents,
      gates: [gate],
      toolOutputs: { toolu_1: 'interrupted' },
      submissions: [
        ...turnSubmissions,
        { type: 'submission', id: 'c1', data: { type: 'cancel' } },
      ],
    });
    queryMock.mockClear();
    await run();

    expect(queryMock).not.toHaveBeenCalled();
    expect(sandbox.kill).toHaveBeenCalledTimes(1);
    expect(gate.error).toHaveBeenCalledExactlyOnceWith(interrupted);
    const cancelled = { unified: 'cancelled', raw: undefined };
    expect(context.finishStep).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        finishReason: cancelled,
        usage: expect.objectContaining({
          outputTokens: expect.objectContaining({ total: 7 }),
        }),
      }),
    );
    expect(context.finishTurn).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ finishReason: cancelled }),
    );
  });

  test('kills the command if the user cancels before the next drive reconnects', async () => {
    const sandbox = createSandbox();
    const { adapterEvents } = await yieldWhileRunning({
      sandbox,
      toolUseIds: ['toolu_1'],
    });

    const gate = createGate();
    const { context, submissions, notify, run } = createDrive({
      sandbox,
      adapterEvents,
      toolOutputs: { toolu_1: 'interrupted' },
    });
    context.gateBuiltinTool.mockImplementationOnce(async () => {
      submissions.push({
        type: 'submission',
        id: 'c1',
        data: { type: 'cancel' },
      });
      notify();
      return gate;
    });
    queryMock.mockClear();
    await run();

    expect(queryMock).not.toHaveBeenCalled();
    expect(sandbox.kill).toHaveBeenCalledTimes(1);
    expect(gate.error).toHaveBeenCalledExactlyOnceWith(interrupted);
    expect(context.finishStep).toHaveBeenCalledTimes(1);
    expect(context.finishTurn).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
  });

  test.each([
    {
      reason: 'the sandbox cannot reconnect to processes',
      detachable: false,
      lines: bashCalls(['toolu_1']),
    },
    {
      reason: 'another tool runs in the same step',
      detachable: true,
      lines: [
        ...bashCalls(['toolu_1']),
        {
          hook: 'PreToolUse',
          input: {
            tool_name: 'WebFetch',
            tool_use_id: 'toolu_2',
            tool_input: { url: 'https://example.com', prompt: 'Summarize.' },
          },
        },
        {
          type: 'assistant',
          parent_tool_use_id: null,
          message: {
            content: [
              { type: 'tool_use', id: 'toolu_2', name: 'WebFetch', input: {} },
            ],
          },
        },
      ],
    },
    {
      reason: 'the command belongs to a subagent',
      detachable: true,
      lines: bashCalls(['toolu_1']).map(line =>
        'hook' in line
          ? { ...line, input: { ...line.input, agent_id: 'agent-1' } }
          : line,
      ),
    },
    {
      reason: 'the model still responds',
      detachable: true,
      lines: bashCalls(['toolu_1']).filter(
        line => !('event' in line && line.event.type === 'message_stop'),
      ),
    },
  ])(
    'stops Claude Code like before if $reason',
    async ({ detachable, lines }) => {
      const sandbox = createSandbox();
      const gates = [createGate(), createGate()];
      const { context, adapterEvents, sandboxSession, yieldController, run } =
        createDrive({ sandbox, gates });
      if (!detachable) {
        Object.assign(sandboxSession, {
          attach: undefined,
          spawn: async () => ({
            ...(await sandbox.session.spawn({ command: '', stdin: true })),
            processId: undefined,
            detach: undefined,
          }),
        });
      }
      scriptProcessQuery();
      const ran = run();
      sandbox.write(toLines(lines));
      await vi.waitFor(() =>
        expect(context.gateBuiltinTool).toHaveBeenCalled(),
      );
      await new Promise(resolve => setTimeout(resolve, 10));
      yieldController.abort();
      await ran;

      await vi.waitFor(() => expect(sandbox.kill).toHaveBeenCalled());
      expect(gates[0].handOver).not.toHaveBeenCalled();
      expect(context.finishTurn).not.toHaveBeenCalled();
      expect(
        adapterEvents.filter(
          event => event.type === 'harness:claude-code-running-commands',
        ),
      ).toEqual([]);
    },
  );
});
