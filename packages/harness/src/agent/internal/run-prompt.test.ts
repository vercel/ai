import {
  tool,
  type Experimental_SandboxSession,
  type ToolApprovalResponse,
  type ToolResultOutput,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import {
  hasToolCall,
  isStepCount,
  type CallWarning,
  type Telemetry,
  type TextStreamPart,
} from 'ai';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod/v4';
import type {
  HarnessV1,
  HarnessV1CallWarning,
  HarnessV1PendingToolApproval,
  HarnessV1PendingToolResult,
  HarnessV1PromptControl,
  HarnessV1PromptTurnOptions,
  HarnessV1Session,
  HarnessV1StreamPart,
} from '../../v1';
import { runPrompt } from './run-prompt';
import type { HarnessAgentToolApprovalStatuses } from '../harness-agent-settings';

const WORK_DIR = '/vercel/sandbox/claude-code-abc123';
const sandboxSession = {} as Experimental_SandboxSession;

function fakeSession(
  script: HarnessV1StreamPart[],
  onSubmitToolResult?: (input: {
    toolCallId: string;
    output: unknown;
    isError?: boolean;
    toolResult?: Parameters<
      HarnessV1PromptControl['submitToolResult']
    >[0]['toolResult'];
  }) => void,
): HarnessV1Session {
  const emitScript = (emit: (event: HarnessV1StreamPart) => void) => {
    const control: HarnessV1PromptControl = {
      submitToolResult: async input => {
        onSubmitToolResult?.(input);
      },
      done: Promise.resolve(),
    };
    queueMicrotask(() => {
      for (const event of script) emit(event);
    });
    return control;
  };
  return {
    sessionId: 'fake-session',
    isResume: false,
    doPromptTurn: async (opts: HarnessV1PromptTurnOptions) =>
      emitScript(opts.emit),
    doContinueTurn: async opts => emitScript(opts.emit),
    doCompact: async () => {},
    doDetach: async () => ({
      type: 'resume-session',
      harnessId: 'fake',
      specificationVersion: 'harness-v1',
      data: {},
    }),
    doStop: async () => ({
      type: 'resume-session',
      harnessId: 'fake',
      specificationVersion: 'harness-v1',
      data: {},
    }),
    doDestroy: async () => {},
    doSuspendTurn: async () => ({
      type: 'continue-turn',
      harnessId: 'fake',
      specificationVersion: 'harness-v1',
      data: {},
    }),
  };
}

const harness: HarnessV1 = {
  specificationVersion: 'harness-v1',
  harnessId: 'fake',
  builtinTools: {},
  doStart: async () => fakeSession([]),
};

test.each([
  {
    toolName: 'bash',
    nativeName: 'Bash',
    input: { command: 'echo hello', description: 'Print hello' },
    builtinTool: tool({
      inputSchema: z.object({
        command: z.string(),
        description: z.string().optional(),
      }),
    }),
  },
  {
    toolName: 'write',
    nativeName: 'Write',
    input: { file_path: 'hello.txt', content: 'hello' },
    builtinTool: tool({
      inputSchema: z.object({ file_path: z.string(), content: z.string() }),
    }),
  },
  {
    toolName: 'edit',
    nativeName: 'Edit',
    input: { file_path: 'hello.txt', old_string: 'hello', new_string: 'hi' },
    builtinTool: tool({
      inputSchema: z.object({
        file_path: z.string(),
        old_string: z.string(),
        new_string: z.string(),
      }),
    }),
  },
])(
  'preserves $nativeName in built-in tool approval metadata',
  async ({ toolName, nativeName, input, builtinTool }) => {
    const events: HarnessV1StreamPart[] = [
      { type: 'stream-start' },
      { type: 'tool-input-start', id: 'c1', toolName, providerExecuted: true },
      { type: 'tool-input-delta', id: 'c1', delta: JSON.stringify(input) },
      {
        type: 'tool-call',
        toolCallId: 'c1',
        toolName,
        input: JSON.stringify(input),
        providerExecuted: true,
        nativeName,
      },
      { type: 'tool-input-end', id: 'c1' },
      { type: 'tool-approval-request', approvalId: 'a1', toolCallId: 'c1' },
    ];
    const { result, done } = runPrompt({
      harness: { ...harness, harnessId: 'claude-code' },
      session: fakeSession(events),
      prompt: 'Run the shell command `echo hello`',
      instructions: undefined,
      tools: { [toolName]: builtinTool },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });
    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) {
      if (part.type === 'error') throw part.error;
      parts.push(part);
    }
    await done;
    const expectedToolCall = {
      type: 'tool-call',
      toolCallId: 'c1',
      toolName,
      input,
      providerExecuted: true,
      providerMetadata: { 'claude-code': { nativeToolName: nativeName } },
    };
    expect(parts.find(part => part.type === 'tool-call')).toEqual(
      expectedToolCall,
    );
    expect(parts.filter(part => part.type === 'tool-approval-request')).toEqual(
      [
        {
          type: 'tool-approval-request',
          approvalId: 'a1',
          toolCall: expectedToolCall,
        },
      ],
    );
    const steps = await result.steps;
    expect(steps[0]?.toolCalls).toEqual([expectedToolCall]);
  },
);

const questionsHarness: HarnessV1 = {
  ...harness,
  builtinTools: {
    askUserQuestions: tool({
      inputSchema: z.object({
        questions: z.array(z.object({ id: z.string(), question: z.string() })),
      }),
    }),
  },
};

const finishEvents: HarnessV1StreamPart[] = [
  {
    type: 'finish-step',
    finishReason: { unified: 'stop', raw: 'end_turn' },
    usage: {
      inputTokens: {
        total: undefined,
        noCache: undefined,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: undefined, text: undefined, reasoning: undefined },
    },
  },
  {
    type: 'finish',
    finishReason: { unified: 'stop', raw: 'end_turn' },
    totalUsage: {
      inputTokens: {
        total: undefined,
        noCache: undefined,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: undefined, text: undefined, reasoning: undefined },
    },
  },
];

const resumableFinishStep: HarnessV1StreamPart = {
  ...(finishEvents[0] as Extract<HarnessV1StreamPart, { type: 'finish-step' }>),
  finishReason: { unified: 'tool-calls', raw: 'tool_use' },
};

describe('runPrompt dynamic calls with filtered builtin names', () => {
  const builtinRead = tool({
    inputSchema: z.object({ file_path: z.string() }),
  });
  const readHarness: HarnessV1 = {
    ...harness,
    builtinTools: { read: builtinRead },
  };

  test.each([
    { mode: 'deny' as const, toolNames: ['read'] },
    { mode: 'allow' as const, toolNames: [] },
  ])(
    'accepts a provider-executed dynamic read with $mode filtering',
    async filtering => {
      const pendingResults: unknown[] = [];
      const { result, done } = runPrompt({
        harness: readHarness,
        session: fakeSession([
          {
            type: 'tool-input-start',
            id: 'replacement-call',
            toolName: 'read',
            dynamic: true,
            providerExecuted: true,
          },
          {
            type: 'tool-call',
            toolCallId: 'replacement-call',
            toolName: 'read',
            input: '{"query":"hello"}',
            dynamic: true,
            providerExecuted: true,
          },
          {
            type: 'tool-result',
            toolCallId: 'replacement-call',
            toolName: 'read',
            result: 'MCP result',
            dynamic: true,
          },
          ...finishEvents,
        ]),
        prompt: 'go',
        instructions: undefined,
        tools: readHarness.builtinTools,
        activeTools: {},
        builtinToolFiltering: filtering,
        toolSpecs: [],
        sandboxSession,
        sessionWorkDir: WORK_DIR,
        runtimeContext: {} as never,
        abortSignal: undefined,
        onPendingToolResult: pendingResult =>
          pendingResults.push(pendingResult),
      });

      const parts: TextStreamPart<ToolSet>[] = [];
      for await (const part of result.fullStream) parts.push(part);
      await done;

      expect(parts).toContainEqual(
        expect.objectContaining({
          type: 'tool-input-start',
          id: 'replacement-call',
          toolName: 'read',
          dynamic: true,
          providerExecuted: true,
        }),
      );
      const parsedCall = parts.find(
        part =>
          part.type === 'tool-call' && part.toolCallId === 'replacement-call',
      );
      expect(parsedCall).toMatchObject({
        toolName: 'read',
        input: { query: 'hello' },
        dynamic: true,
        providerExecuted: true,
      });
      expect(parsedCall).not.toHaveProperty('invalid');
      expect(parts).toContainEqual(
        expect.objectContaining({
          type: 'tool-result',
          toolCallId: 'replacement-call',
          output: 'MCP result',
          dynamic: true,
        }),
      );
      expect((await result.steps)[0]?.toolResults).toHaveLength(1);
      expect(pendingResults).toEqual([]);
    },
  );

  test('continues validating a tool with an active builtin schema', async () => {
    const { result, done } = runPrompt({
      harness: readHarness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'builtin-call',
          toolName: 'read',
          input: '{"query":"hello"}',
          providerExecuted: true,
          dynamic: true,
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: readHarness.builtinTools,
      activeTools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-call',
        toolCallId: 'builtin-call',
        invalid: true,
      }),
    );
  });

  test('keeps an active host tool schema when its name matches a filtered builtin', async () => {
    const hostRead = tool({ inputSchema: z.object({ query: z.string() }) });
    const { result, done } = runPrompt({
      harness: readHarness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'host-name-call',
          toolName: 'read',
          input: '{"file_path":"example.txt"}',
          providerExecuted: true,
          dynamic: true,
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { read: hostRead },
      activeTools: { read: hostRead },
      builtinToolFiltering: { mode: 'deny', toolNames: ['read'] },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-call',
        toolCallId: 'host-name-call',
        invalid: true,
      }),
    );
  });
});

describe('runPrompt client-side built-in tools', () => {
  test('pauses for askUserQuestions and persists adapter metadata as provider options', async () => {
    const submitted: Parameters<
      HarnessV1PromptControl['submitToolResult']
    >[0][] = [];
    const providerMetadata = {
      fake: {
        nativeRequest: {
          questions: [{ prompt: 'Which framework?' }],
        },
      },
    };
    const pendingResults: unknown[] = [];
    const { result, done } = runPrompt({
      harness: questionsHarness,
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'question-call',
            toolName: 'askUserQuestions',
            input: JSON.stringify({
              allowPartialAnswers: true,
              questions: [{ id: 'question-1', question: 'Which framework?' }],
            }),
            providerExecuted: false,
            providerMetadata,
          },
        ],
        input => submitted.push(input),
      ),
      prompt: 'go',
      instructions: undefined,
      tools: questionsHarness.builtinTools,
      activeTools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      onPendingToolResult: pendingResult => {
        pendingResults.push(pendingResult);
      },
    });

    await result.consumeStream();
    await done;

    expect(submitted).toEqual([]);
    expect(pendingResults).toEqual([
      {
        toolCallId: 'question-call',
        toolName: 'askUserQuestions',
        input: JSON.stringify({
          allowPartialAnswers: true,
          questions: [{ id: 'question-1', question: 'Which framework?' }],
        }),
        providerOptions: providerMetadata,
      },
    ]);
  });
});

describe('runPrompt workDir stripping', () => {
  test('strips the workDir for consumers but executes host tools with the absolute path', async () => {
    const executedArgs: unknown[] = [];
    const readFile = tool({
      description: 'Read a file',
      inputSchema: z.object({ path: z.string() }),
      execute: async (args: { path: string }) => {
        executedArgs.push(args);
        return { ok: true };
      },
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-input-start',
          id: 'c1',
          toolName: 'readFile',
          providerExecuted: false,
        },
        {
          type: 'tool-input-delta',
          id: 'c1',
          delta: '{"path":"/vercel/sandbox/claude',
        },
        {
          type: 'tool-input-delta',
          id: 'c1',
          delta: '-code-abc123/src/foo.ts"}',
        },
        { type: 'tool-input-end', id: 'c1' },
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'readFile',
          input: JSON.stringify({ path: `${WORK_DIR}/src/foo.ts` }),
        },
        {
          type: 'tool-result',
          toolCallId: 'b1',
          toolName: 'bash',
          result: `${WORK_DIR}/src/foo.ts\n${WORK_DIR}/src/bar.ts\n`,
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { readFile },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts.filter(part => part.type.startsWith('tool-input-'))).toEqual([
      {
        type: 'tool-input-start',
        id: 'c1',
        toolName: 'readFile',
        providerExecuted: false,
      },
      {
        type: 'tool-input-delta',
        id: 'c1',
        delta: '{"path":"',
      },
      {
        type: 'tool-input-delta',
        id: 'c1',
        delta: 'src/foo.ts"}',
      },
      { type: 'tool-input-end', id: 'c1' },
    ]);

    // Host tool executes with the original absolute path so it resolves
    // against the sandbox root.
    expect(executedArgs).toEqual([{ path: `${WORK_DIR}/src/foo.ts` }]);

    // The consumer-facing tool-call has a workspace-relative path.
    const toolCall = parts.find(p => p.type === 'tool-call') as Extract<
      TextStreamPart<ToolSet>,
      { type: 'tool-call' }
    >;
    expect(toolCall.input).toEqual({ path: 'src/foo.ts' });

    // The consumer-facing tool-result is stripped too.
    const toolResult = parts.find(p => p.type === 'tool-result') as Extract<
      TextStreamPart<ToolSet>,
      { type: 'tool-result' }
    >;
    expect(toolResult.output).toBe('src/foo.ts\nsrc/bar.ts\n');
  });
});

describe('runPrompt usage', () => {
  test('uses final total usage when it differs from received step usage', async () => {
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'finish-step',
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: {
            inputTokens: {
              total: 2,
              noCache: 2,
              cacheRead: 0,
              cacheWrite: 0,
            },
            outputTokens: {
              total: 5,
              text: 5,
              reasoning: 0,
            },
          },
        },
        {
          type: 'finish',
          finishReason: { unified: 'stop', raw: 'stop' },
          totalUsage: {
            inputTokens: {
              total: 10,
              noCache: 4,
              cacheRead: 6,
              cacheWrite: 0,
            },
            outputTokens: {
              total: 40,
              text: 30,
              reasoning: 10,
            },
          },
        },
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    await done;
    await result.consumeStream();

    await expect(result.usage).resolves.toEqual({
      inputTokens: 10,
      inputTokenDetails: {
        noCacheTokens: 4,
        cacheReadTokens: 6,
        cacheWriteTokens: 0,
      },
      outputTokens: 40,
      outputTokenDetails: {
        textTokens: 30,
        reasoningTokens: 10,
      },
      totalTokens: 50,
      raw: undefined,
    });
  });
});

describe('runPrompt telemetry lifecycle', () => {
  test('publishes concurrent host tool lifecycle events and results as each tool runs', async () => {
    const events: string[] = [];
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>(resolve => {
      releaseSlow = resolve;
    });
    const completedToolCalls = new Set<string>();
    const session: HarnessV1Session = {
      sessionId: 'concurrent-tools',
      isResume: false,
      async doPromptTurn(options) {
        let resolveDone!: () => void;
        const done = new Promise<void>(resolve => {
          resolveDone = resolve;
        });
        queueMicrotask(() => {
          options.emit({ type: 'stream-start', modelId: 'fake-model' });
          options.emit({
            type: 'tool-call',
            toolCallId: 'fast-call',
            toolName: 'work',
            input: JSON.stringify({ label: 'fast' }),
          });
          options.emit({
            type: 'tool-call',
            toolCallId: 'slow-call',
            toolName: 'work',
            input: JSON.stringify({ label: 'slow' }),
          });
        });
        return {
          async submitToolResult(submission) {
            const label =
              submission.toolCallId === 'fast-call' ? 'fast' : 'slow';
            options.emit({
              type: 'tool-result',
              toolCallId: submission.toolCallId,
              toolName: 'work',
              result: submission.output as { label: string },
            });
            completedToolCalls.add(submission.toolCallId);
            if (completedToolCalls.size === 2) {
              for (const event of finishEvents) options.emit(event);
              resolveDone();
            }
            events.push(`runtime-result:${label}`);
          },
          done,
        };
      },
      async doContinueTurn() {
        throw new Error('not used');
      },
      async doCompact() {},
      async doDetach() {
        return {
          type: 'resume-session',
          harnessId: 'fake',
          specificationVersion: 'harness-v1',
          data: {},
        };
      },
      async doStop() {
        return {
          type: 'resume-session',
          harnessId: 'fake',
          specificationVersion: 'harness-v1',
          data: {},
        };
      },
      async doDestroy() {},
      async doSuspendTurn() {
        return {
          type: 'continue-turn',
          harnessId: 'fake',
          specificationVersion: 'harness-v1',
          data: {},
        };
      },
    };
    const work = tool({
      inputSchema: z.object({ label: z.enum(['fast', 'slow']) }),
      execute: async ({ label }) => {
        events.push(`execute-start:${label}`);
        if (label === 'slow') await slowGate;
        events.push(`execute-end:${label}`);
        return { label };
      },
    });
    const { result, done } = runPrompt({
      harness,
      session,
      prompt: 'go',
      instructions: undefined,
      tools: { work },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      callbacks: {
        onToolExecutionStart({ toolCall }) {
          events.push(
            `callback-start:${(toolCall.input as { label: string }).label}`,
          );
        },
        onToolExecutionEnd({ toolCall }) {
          events.push(
            `callback-end:${(toolCall.input as { label: string }).label}`,
          );
        },
      },
    });

    for await (const part of result.fullStream) {
      if (part.type !== 'tool-result') continue;
      const label = (part.output as { label: string }).label;
      events.push(`stream-result:${label}`);
      if (label === 'fast') releaseSlow();
    }
    await done;

    const eventIndex = (event: string) => {
      const index = events.indexOf(event);
      expect(index, `missing event: ${event}`).toBeGreaterThanOrEqual(0);
      return index;
    };
    for (const label of ['fast', 'slow']) {
      expect(eventIndex(`callback-start:${label}`)).toBeLessThan(
        eventIndex(`execute-start:${label}`),
      );
      expect(eventIndex(`execute-end:${label}`)).toBeLessThan(
        eventIndex(`callback-end:${label}`),
      );
      expect(eventIndex(`callback-end:${label}`)).toBeLessThan(
        eventIndex(`stream-result:${label}`),
      );
    }
    expect(eventIndex('stream-result:fast')).toBeLessThan(
      eventIndex('execute-end:slow'),
    );
  });

  test('does not settle until async end callbacks complete in order', async () => {
    const events: string[] = [];
    let resolveLanguageModelEnd!: () => void;
    let resolveStepEnd!: () => void;
    let resolveEnd!: () => void;
    const languageModelEnd = new Promise<void>(resolve => {
      resolveLanguageModelEnd = resolve;
    });
    const stepEnd = new Promise<void>(resolve => {
      resolveStepEnd = resolve;
    });
    const end = new Promise<void>(resolve => {
      resolveEnd = resolve;
    });
    const integration = {
      async onLanguageModelCallEnd() {
        events.push('language-model-end:start');
        await languageModelEnd;
        events.push('language-model-end:done');
      },
      async onStepEnd() {
        events.push('step-end:start');
        await stepEnd;
        events.push('step-end:done');
      },
      async onEnd() {
        events.push('end:start');
        await end;
        events.push('end:done');
      },
    } satisfies Telemetry;

    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'stream-start' },
        { type: 'text-delta', id: 'text-1', delta: 'done' },
        finishEvents[0],
        { type: 'text-delta', id: 'text-2', delta: 'ignored' },
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      stopConditions: [({ steps }) => steps.length === 1],
      telemetry: { integrations: [integration] },
    });

    let settled = false;
    void done.finally(() => {
      settled = true;
    });
    const consumeStream = (async () => {
      for await (const _part of result.fullStream) {
        // Drain the stream while lifecycle callbacks are gated.
      }
    })();

    await vi.waitFor(() => {
      expect(events).toEqual(['language-model-end:start']);
    });
    expect(settled).toBe(false);

    resolveLanguageModelEnd();
    await vi.waitFor(() => {
      expect(events).toEqual([
        'language-model-end:start',
        'language-model-end:done',
        'step-end:start',
      ]);
    });
    expect(settled).toBe(false);

    resolveStepEnd();
    await vi.waitFor(() => {
      expect(events).toEqual([
        'language-model-end:start',
        'language-model-end:done',
        'step-end:start',
        'step-end:done',
        'end:start',
      ]);
    });
    expect(settled).toBe(false);

    resolveEnd();
    await Promise.all([done, consumeStream]);
    expect(settled).toBe(true);
    expect(events).toEqual([
      'language-model-end:start',
      'language-model-end:done',
      'step-end:start',
      'step-end:done',
      'end:start',
      'end:done',
    ]);
  });
});

describe('runPrompt stop-condition telemetry', () => {
  test('reports the usage of every step as the turn total when a stop condition ends the turn', async () => {
    const stepUsage = (input: number, output: number) => ({
      inputTokens: {
        total: input,
        noCache: input,
        cacheRead: 0,
        cacheWrite: 0,
      },
      outputTokens: { total: output, text: output, reasoning: 0 },
    });
    const finishStep = (
      input: number,
      output: number,
    ): HarnessV1StreamPart => ({
      type: 'finish-step',
      finishReason: { unified: 'stop', raw: 'end_turn' },
      usage: stepUsage(input, output),
    });
    const endEvents: Array<{ totalUsage: { inputTokens?: number } }> = [];
    const integration = {
      async onEnd(event: { totalUsage: { inputTokens?: number } }) {
        endEvents.push(event);
      },
    } as Telemetry;

    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'stream-start' },
        finishStep(10, 1),
        finishStep(25, 4),
        // Evaluated when the next part arrives; this step must not count.
        { type: 'text-delta', id: 'text-1', delta: 'ignored' },
        finishStep(7, 2),
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      stopConditions: [({ steps }) => steps.length === 2],
      telemetry: { integrations: [integration] },
    });
    for await (const _part of result.fullStream) {
      // drain
    }
    await done;

    expect(endEvents).toHaveLength(1);
    expect(endEvents[0].totalUsage.inputTokens).toBe(35);
  });
});

describe('runPrompt raw parts', () => {
  test('passes raw parts through without opening a step or adding to one', async () => {
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'stream-start' },
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', delta: 'one' },
        { type: 'text-end', id: 't1' },
        finishEvents[0],
        // Arrives between two steps; must not open a phantom step.
        { type: 'raw', rawValue: { marker: 'between-steps' } },
        { type: 'text-start', id: 't2' },
        { type: 'text-delta', id: 't2', delta: 'two' },
        { type: 'text-end', id: 't2' },
        finishEvents[0],
        finishEvents[1],
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const types: string[] = [];
    for await (const part of result.fullStream) types.push(part.type);
    await done;

    const raw = types.indexOf('raw');
    expect(raw).toBeGreaterThan(-1);
    // The part before `raw` closes the first step; the next step opens after it.
    expect(types[raw - 1]).toBe('finish-step');
    expect(types[raw + 1]).toBe('start-step');
    expect(await result.steps).toHaveLength(2);
  });
});

describe('runPrompt raw parts at a stop boundary', () => {
  test('forwards a raw part that arrives right after the step a stop condition ends on', async () => {
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'stream-start' },
        finishEvents[0],
        // The next part is evaluated against the stop condition; sideband data
        // must neither trigger that check nor be swallowed by it.
        { type: 'raw', rawValue: { marker: 'usage-after-step' } },
        { type: 'text-delta', id: 't', delta: 'ignored' },
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      stopConditions: [({ steps }) => steps.length === 1],
    });

    const raws: unknown[] = [];
    for await (const part of result.fullStream) {
      if (part.type === 'raw') raws.push(part.rawValue);
    }
    await done;

    expect(raws).toEqual([{ marker: 'usage-after-step' }]);
  });
});

describe('runPrompt step accounting', () => {
  test('preserves adapter warnings on the step and aggregate result', async () => {
    const warnings: HarnessV1CallWarning[] = [
      {
        type: 'unsupported-setting',
        setting: 'temperature',
        details: 'The adapter does not support temperature.',
      },
      {
        type: 'unsupported-tool',
        tool: 'web_search',
        details: 'The adapter does not support web search.',
      },
      {
        type: 'other',
        message: 'The adapter used a fallback.',
      },
    ];
    const expectedWarnings: CallWarning[] = warnings;
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'stream-start', warnings },
        { type: 'text-delta', id: 't1', delta: 'done' },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts.find(part => part.type === 'start-step')).toMatchObject({
      warnings: expectedWarnings,
    });
    await expect(result.steps).resolves.toMatchObject([
      { warnings: expectedWarnings },
    ]);
    await expect(result.warnings).resolves.toEqual(expectedWarnings);
  });

  test('records one step per finish-step without counting terminal finish', async () => {
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'text-delta', id: 't1', delta: 'first' },
        resumableFinishStep,
        { type: 'text-delta', id: 't2', delta: 'second' },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    await done;
    await result.consumeStream();

    const steps = await result.steps;
    expect(steps).toHaveLength(2);
    expect(steps.map(step => step.stepNumber)).toEqual([0, 1]);
    expect(steps.map(step => step.text)).toEqual(['first', 'second']);
    expect(await isStepCount(2)({ steps })).toBe(true);
  });

  test('records later steps after the runtime settles a host tool call before the host result arrives', async () => {
    let finishExecution!: () => void;
    const execution = new Promise<void>(resolve => {
      finishExecution = resolve;
    });
    const weather = tool({
      inputSchema: z.object({ city: z.string() }),
      execute: async () => {
        await execution;
        return { temperature: 72 };
      },
    });
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
        },
        // The runtime settles the call itself while the host tool still runs.
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'weather',
          result: 'Input validation error',
          isError: true,
        },
        resumableFinishStep,
        { type: 'text-delta', id: 't2', delta: 'second' },
        resumableFinishStep,
        { type: 'text-delta', id: 't3', delta: 'third' },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    for await (const part of result.fullStream) {
      // Submit the host result only after the runtime's own result.
      if (part.type === 'tool-error') finishExecution();
    }
    await done;

    const steps = await result.steps;
    expect(steps.map(step => step.text)).toEqual(['', 'second', 'third']);
  });

  test('keeps tool calls and results in one predicate-compatible step', async () => {
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
      execute: async () => ({ temperature: 72 }),
    });
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
        },
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'weather',
          result: { temperature: 72 },
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    await done;
    await result.consumeStream();

    const steps = await result.steps;
    expect(steps).toHaveLength(1);
    expect(steps[0].content.map(part => part.type)).toEqual([
      'tool-call',
      'tool-result',
    ]);
    expect(steps[0].toolCalls).toHaveLength(1);
    expect(steps[0].toolResults).toHaveLength(1);
    expect(await hasToolCall('weather')({ steps })).toBe(true);
  });

  test('preserves input and execution origin on interleaved tool results', async () => {
    const hostLookup = tool({
      inputSchema: z.object({ query: z.string() }),
      execute: async () => 'host found',
    });
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'native-success',
          toolName: 'nativeLookup',
          input: JSON.stringify({ query: 'native success' }),
          providerExecuted: true,
          dynamic: true,
        },
        {
          type: 'tool-call',
          toolCallId: 'host-success',
          toolName: 'hostLookup',
          input: JSON.stringify({ query: 'host success' }),
          providerExecuted: false,
        },
        {
          type: 'tool-call',
          toolCallId: 'native-failure',
          toolName: 'nativeLookup',
          input: JSON.stringify({ query: 'native failure' }),
          providerExecuted: true,
          dynamic: true,
        },
        {
          type: 'tool-result',
          toolCallId: 'host-success',
          toolName: 'hostLookup',
          result: 'host found',
        },
        {
          type: 'tool-result',
          toolCallId: 'native-failure',
          toolName: 'nativeLookup',
          result: 'native failed',
          isError: true,
          dynamic: true,
        },
        {
          type: 'tool-result',
          toolCallId: 'native-success',
          toolName: 'nativeLookup',
          result: 'native found',
          dynamic: true,
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { hostLookup },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-result',
        toolCallId: 'native-success',
        input: { query: 'native success' },
        output: 'native found',
        providerExecuted: true,
      }),
    );
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-result',
        toolCallId: 'host-success',
        input: { query: 'host success' },
        output: 'host found',
        providerExecuted: false,
      }),
    );
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-error',
        toolCallId: 'native-failure',
        input: { query: 'native failure' },
        error: 'native failed',
        providerExecuted: true,
      }),
    );

    await expect(result.toolResults).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          toolCallId: 'native-success',
          input: { query: 'native success' },
          providerExecuted: true,
        }),
        expect.objectContaining({
          toolCallId: 'host-success',
          input: { query: 'host success' },
          providerExecuted: false,
        }),
      ]),
    );

    const responseMessages = await result.responseMessages;
    const assistantMessage = responseMessages.find(
      message => message.role === 'assistant',
    );
    const toolMessage = responseMessages.find(
      message => message.role === 'tool',
    );
    expect(assistantMessage?.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'tool-result',
          toolCallId: 'native-success',
        }),
      ]),
    );
    expect(toolMessage?.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'tool-result',
          toolCallId: 'host-success',
        }),
      ]),
    );
    expect(toolMessage?.content).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'tool-result',
          toolCallId: 'native-success',
        }),
      ]),
    );
  });

  test('surfaces a failed provider-executed tool result as a tool-error carrying the runtime message', async () => {
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
    });
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
          providerExecuted: true,
        },
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'weather',
          result: 'weather service unreachable',
          isError: true,
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-error',
        toolCallId: 'c1',
        toolName: 'weather',
        error: 'weather service unreachable',
        providerExecuted: true,
      }),
    );
    expect(parts).not.toContainEqual(
      expect.objectContaining({ type: 'tool-result', toolCallId: 'c1' }),
    );

    const steps = await result.steps;
    expect(steps[0].content.map(part => part.type)).toEqual([
      'tool-call',
      'tool-error',
    ]);
  });

  /*
   * A host tool's failure is echoed back on the same wire event as a
   * provider-executed one; only the originating `tool-call` tells them apart.
   */
  const streamFailedHostTool = async (toolCall: {
    providerExecuted?: boolean;
  }): Promise<TextStreamPart<ToolSet>[]> => {
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
      execute: async (): Promise<{ temperature: number }> => {
        throw new Error('weather unavailable');
      },
    });
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
          ...toolCall,
        },
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'weather',
          result: { error: 'Error: weather unavailable' },
          isError: true,
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;
    return parts;
  };

  const toolOutcomes = (
    parts: TextStreamPart<ToolSet>[],
  ): TextStreamPart<ToolSet>[] =>
    parts.filter(
      part =>
        (part.type === 'tool-result' || part.type === 'tool-error') &&
        part.toolCallId === 'c1',
    );

  const expectHostToolFailure = (parts: TextStreamPart<ToolSet>[]): void => {
    const outcomes = toolOutcomes(parts);
    expect(outcomes).toEqual([
      expect.objectContaining({
        type: 'tool-error',
        toolCallId: 'c1',
        error: { error: 'Error: weather unavailable' },
      }),
    ]);
    // Marking this provider-executed would bypass the consumer's `onError`.
    expect(outcomes[0]).not.toHaveProperty('providerExecuted', true);
  };

  test('does not mark a failed host tool result as provider-executed', async () => {
    expectHostToolFailure(
      await streamFailedHostTool({ providerExecuted: false }),
    );
  });

  test('treats a failed host tool result as host-executed when providerExecuted is omitted', async () => {
    expectHostToolFailure(await streamFailedHostTool({}));
  });

  /*
   * Like a runtime bridge, the session echoes a host result back onto the
   * stream once it has been submitted, or inside `submitToolResult` with
   * `echoInsideSubmit`. `echoIsError` sets the echo's error flag; it defaults
   * to the submission's own.
   */
  const streamEchoedHostToolResult = async (options: {
    toolName: string;
    tools: ToolSet;
    toolsContext?: Record<string, unknown>;
    toolApproval?: HarnessAgentToolApprovalStatuses;
    echoIsError?: (submission: SubmittedResult) => boolean;
    echoInsideSubmit?: boolean;
    onError?: (error: unknown) => string;
  }) => {
    let finishTurn!: () => void;
    const turnDone = new Promise<void>(resolve => {
      finishTurn = resolve;
    });
    const session = fakeSession([]);
    session.doPromptTurn = async ({ emit }) => {
      queueMicrotask(() =>
        emit({
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: options.toolName,
          input: '{}',
          providerExecuted: false,
        }),
      );
      return {
        submitToolResult: async submission => {
          const echo = () => {
            emit({
              type: 'tool-result',
              toolCallId: submission.toolCallId,
              toolName: options.toolName,
              result: submission.output as Extract<
                HarnessV1StreamPart,
                { type: 'tool-result' }
              >['result'],
              isError: options.echoIsError?.(submission) ?? submission.isError,
            });
            for (const event of finishEvents) emit(event);
            finishTurn();
          };
          if (options.echoInsideSubmit) {
            echo();
          } else {
            setTimeout(echo);
          }
        },
        done: turnDone,
      };
    };
    const endErrors: unknown[] = [];
    const { result, done } = runPrompt({
      harness,
      session,
      prompt: 'go',
      instructions: undefined,
      tools: options.tools,
      toolsContext: options.toolsContext,
      toolApproval: options.toolApproval,
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      callbacks: {
        onToolExecutionEnd: event => {
          if (event.toolOutput.type === 'tool-error') {
            endErrors.push(event.toolOutput.error);
          }
        },
      },
    });
    const uiChunksPromise = (async () => {
      const chunks: Array<{ type: string }> = [];
      for await (const chunk of result.toUIMessageStream({
        onError: options.onError,
      })) {
        chunks.push(chunk);
      }
      return chunks;
    })();
    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    const uiChunks = await uiChunksPromise;
    await done;
    return { result, parts, uiChunks, endErrors };
  };

  test('streams a failed host tool result as the runtime received it', async () => {
    const weather = tool({
      inputSchema: z.object({}),
      execute: async (): Promise<{ temperature: number }> => {
        throw Object.assign(
          new Error(`no forecast in ${WORK_DIR}/forecast.json`),
          { apiKey: 'host-secret' },
        );
      },
    });
    const { result, parts, uiChunks, endErrors } =
      await streamEchoedHostToolResult({
        toolName: 'weather',
        tools: { weather },
      });

    // Host callbacks keep the thrown error.
    expect(endErrors).toEqual([
      expect.objectContaining({ apiKey: 'host-secret' }),
    ]);
    // The stream carries what the runtime received, with the working
    // directory stripped like in every other part.
    const outcomes = toolOutcomes(parts);
    expect(outcomes).toEqual([
      expect.objectContaining({
        type: 'tool-error',
        toolCallId: 'c1',
        error: { error: 'Error: no forecast in forecast.json' },
      }),
    ]);
    expect(outcomes[0]).not.toHaveProperty('providerExecuted', true);
    expect(JSON.stringify(parts)).not.toContain('host-secret');
    expect(await result.toolResults).toEqual([]);
    expect(
      uiChunks.filter(chunk => chunk.type.startsWith('tool-output-')),
    ).toEqual([
      expect.objectContaining({
        type: 'tool-output-error',
        toolCallId: 'c1',
        errorText: '{"error":"Error: no forecast in forecast.json"}',
      }),
    ]);
    expect(JSON.stringify(uiChunks)).not.toContain('host-secret');
  });

  test('keeps host tool context out of an echoed context validation failure', async () => {
    const execute = vi.fn(async () => 'not reached');
    const lookupAccount = tool({
      inputSchema: z.object({}),
      contextSchema: z.object({ userId: z.string() }),
      execute,
    });
    const { parts, uiChunks, endErrors } = await streamEchoedHostToolResult({
      toolName: 'lookupAccount',
      tools: { lookupAccount },
      toolsContext: { lookupAccount: { userId: 123, apiKey: 'host-secret' } },
    });

    expect(execute).not.toHaveBeenCalled();
    // The callback is host-only and keeps the detailed validation error.
    expect(String(endErrors[0])).toContain('host-secret');
    expect(toolOutcomes(parts)).toEqual([
      expect.objectContaining({
        type: 'tool-error',
        toolCallId: 'c1',
        error: { error: 'Tool context validation failed.' },
      }),
    ]);
    expect(JSON.stringify(parts)).not.toContain('host-secret');
    expect(JSON.stringify(uiChunks)).not.toContain('host-secret');
  });

  const lookupWithErrorOutput = tool({
    inputSchema: z.object({}),
    execute: async () => ({ found: false }),
    toModelOutput: () => ({ type: 'error-text', value: 'Not found.' }),
  });

  test.each<{
    reason: string;
    tools: ToolSet;
    toolApproval?: HarnessAgentToolApprovalStatuses;
    echoIsError: boolean;
    echoInsideSubmit?: boolean;
    outcome: Record<string, unknown>;
  }>([
    {
      reason: 'flags a result whose model output is an error',
      tools: { lookup: lookupWithErrorOutput },
      echoIsError: true,
      outcome: { type: 'tool-result', output: { found: false } },
    },
    {
      reason: 'flags that result inside submitToolResult',
      tools: { lookup: lookupWithErrorOutput },
      echoIsError: true,
      echoInsideSubmit: true,
      outcome: { type: 'tool-result', output: { found: false } },
    },
    {
      reason: 'flags a denied call',
      tools: {
        lookup: tool({
          inputSchema: z.object({}),
          execute: async () => ({ found: true }),
        }),
      },
      toolApproval: { lookup: { type: 'denied', reason: 'lookups disabled' } },
      echoIsError: true,
      outcome: {
        type: 'tool-result',
        output: { type: 'execution-denied', reason: 'lookups disabled' },
      },
    },
    {
      reason: 'drops the flag of a failed call',
      tools: {
        lookup: tool({
          inputSchema: z.object({}),
          execute: async (): Promise<string> => {
            throw new Error('lookup failed');
          },
        }),
      },
      echoIsError: false,
      outcome: { type: 'tool-error', error: { error: 'Error: lookup failed' } },
    },
  ])(
    'follows the result the host submitted when the runtime $reason',
    async ({ tools, toolApproval, echoIsError, echoInsideSubmit, outcome }) => {
      const { parts } = await streamEchoedHostToolResult({
        toolName: 'lookup',
        tools,
        toolApproval,
        echoIsError: () => echoIsError,
        echoInsideSubmit,
      });

      expect(toolOutcomes(parts)).toEqual([
        expect.objectContaining({ toolCallId: 'c1', ...outcome }),
      ]);
    },
  );

  test('streams one tool-error and closes the stream when a host tool toModelOutput fails', async () => {
    const toModelOutput = vi.fn((): ToolResultOutput => {
      throw new Error('conversion failed');
    });
    const { parts } = await streamEchoedHostToolResult({
      toolName: 'visualize',
      tools: {
        visualize: tool({
          inputSchema: z.object({}),
          execute: async () => ({ ok: true }),
          toModelOutput,
        }),
      },
    });

    expect(toModelOutput).toHaveBeenCalledTimes(1);
    expect(toolOutcomes(parts)).toEqual([
      expect.objectContaining({
        type: 'tool-error',
        toolCallId: 'c1',
        error: { error: 'Error: conversion failed' },
      }),
    ]);
  });

  test('formats a failed host tool result with onError when tool errors are redacted', async () => {
    const { uiChunks } = await streamEchoedHostToolResult({
      toolName: 'weather',
      tools: {
        weather: tool({
          inputSchema: z.object({}),
          execute: async (): Promise<string> => {
            throw new Error('weather unavailable');
          },
        }),
      },
      onError: () => 'Tool failed',
    });

    expect(
      uiChunks.filter(chunk => chunk.type.startsWith('tool-output-')),
    ).toEqual([
      expect.objectContaining({
        type: 'tool-output-error',
        toolCallId: 'c1',
        errorText: 'Tool failed',
      }),
    ]);
  });

  test('falls back to provider-executed when the originating tool call is not in this slice', async () => {
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'bash',
          result: 'bash: command not found: pnpmm',
          isError: true,
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-error',
        toolCallId: 'c1',
        error: 'bash: command not found: pnpmm',
        providerExecuted: true,
      }),
    );
  });

  test('does not expose provider-executed tool calls as pending client results', async () => {
    const pending: unknown[] = [];
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
    });
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
          providerExecuted: true,
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      onPendingToolResult: pendingResult => pending.push(pendingResult),
    });

    await done;
    await result.consumeStream();

    expect(pending).toEqual([]);
    await expect(result.steps).resolves.toHaveLength(1);
  });

  test('closes a deliberately suspended mid-step stream without failing the turn', async () => {
    const onTurnFailed = vi.fn();
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', delta: 'partial' },
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      isTurnSuspending: () => true,
      onTurnFailed,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts.some(part => part.type === 'error')).toBe(false);
    expect(parts).toContainEqual(
      expect.objectContaining({ type: 'text-delta', text: 'partial' }),
    );
    expect(onTurnFailed).not.toHaveBeenCalled();
    await expect(result.steps).resolves.toEqual([]);
  });

  test('fails a mid-step stream that closes without an intentional suspension', async () => {
    const onTurnFailed = vi.fn();
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', delta: 'partial' },
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      onTurnFailed,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts).toContainEqual({
      type: 'error',
      error: expect.objectContaining({
        message: expect.stringContaining('unclosed step content'),
      }),
    });
    expect(onTurnFailed).toHaveBeenCalledTimes(1);
    await expect(result.steps).rejects.toThrow(/unclosed step content/);
  });

  test('fails when terminal finish receives unclosed step content', async () => {
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'text-delta', id: 't1', delta: 'unclosed' },
        finishEvents[1],
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts).toContainEqual({
      type: 'error',
      error: expect.objectContaining({
        message: expect.stringContaining('unclosed step content'),
      }),
    });
    await expect(result.steps).rejects.toThrow(/unclosed step content/);
  });

  test('allows an empty terminal turn without recording a step', async () => {
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([finishEvents[1]]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    await done;
    await result.consumeStream();

    await expect(result.steps).resolves.toEqual([]);
    await expect(result.text).resolves.toBe('');
  });

  test('evaluates stop conditions only after real finish-step events', async () => {
    const stepCounts: number[] = [];
    let stopBoundaryCount = 0;
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'text-delta', id: 't1', delta: 'first' },
        resumableFinishStep,
        { type: 'text-delta', id: 't2', delta: 'second' },
        resumableFinishStep,
        { type: 'text-delta', id: 't3', delta: 'third' },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      stopConditions: [
        async ({ steps }) => {
          stepCounts.push(steps.length);
          return steps.length === 2;
        },
      ],
      onStopConditionMet: async () => {
        stopBoundaryCount += 1;
      },
    });

    await done;
    await result.consumeStream();

    expect(stepCounts).toEqual([1, 2]);
    expect(stopBoundaryCount).toBe(1);
    expect((await result.steps).map(step => step.text)).toEqual([
      'first',
      'second',
    ]);
  });

  test('lets a terminal text-only step emit finish even when stopWhen matches its step count', async () => {
    let predicateCount = 0;
    let stopBoundaryCount = 0;
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'text-delta', id: 't1', delta: 'done' },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      stopConditions: [
        ({ steps }) => {
          predicateCount += 1;
          return steps.length === 1;
        },
      ],
      onStopConditionMet: async () => {
        stopBoundaryCount += 1;
      },
    });
    const partTypes: string[] = [];

    for await (const part of result.fullStream) partTypes.push(part.type);
    await done;

    expect(predicateCount).toBe(0);
    expect(stopBoundaryCount).toBe(0);
    expect(partTypes.slice(-2)).toEqual(['finish-step', 'finish']);
    await expect(result.finishReason).resolves.toBe('stop');
    await expect(result.text).resolves.toBe('done');
  });

  test('stops before a next-step tool call when the completed step has no tool calls', async () => {
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
    });
    let stopBoundaryCount = 0;
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'text-delta', id: 't1', delta: 'first' },
        finishEvents[0],
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'Lima' }),
          providerExecuted: true,
        },
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      stopConditions: [({ steps }) => steps.length === 1],
      onStopConditionMet: async () => {
        stopBoundaryCount += 1;
      },
    });
    const parts: TextStreamPart<ToolSet>[] = [];

    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(stopBoundaryCount).toBe(1);
    expect(parts.some(part => part.type === 'tool-call')).toBe(false);
    expect((await result.steps).map(step => step.text)).toEqual(['first']);
  });

  test('processes a lookahead event exactly once when stop conditions do not match', async () => {
    const stepCounts: number[] = [];
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'text-delta', id: 't1', delta: 'first' },
        finishEvents[0],
        { type: 'text-start', id: 't2' },
        { type: 'text-delta', id: 't2', delta: 'second' },
        { type: 'text-end', id: 't2' },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      stopConditions: [
        ({ steps }) => {
          stepCounts.push(steps.length);
          return false;
        },
      ],
    });
    const parts: TextStreamPart<ToolSet>[] = [];

    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(stepCounts).toEqual([1]);
    expect(
      parts.filter(
        part => part.type === 'text-delta' && part.text === 'second',
      ),
    ).toHaveLength(1);
    expect((await result.steps).map(step => step.text)).toEqual([
      'first',
      'second',
    ]);
  });
});

type SubmittedResult = {
  toolCallId: string;
  output: unknown;
  isError?: boolean;
  toolResult?: Parameters<
    HarnessV1PromptControl['submitToolResult']
  >[0]['toolResult'];
};

describe('runPrompt tool model output', () => {
  const unsupportedParts: Extract<
    ToolResultOutput,
    { type: 'content' }
  >['value'] = [
    {
      type: 'file',
      mediaType: 'image/png',
      data: { type: 'url', url: new URL('https://example.com/image.png') },
    },
    { type: 'image-url', url: 'https://example.com/image.png' },
    {
      type: 'file-url',
      url: 'https://example.com/file.pdf',
      mediaType: 'application/pdf',
    },
    {
      type: 'file',
      mediaType: 'image/png',
      data: { type: 'reference', reference: { test: 'image-id' } },
    },
    {
      type: 'file',
      mediaType: 'application/pdf',
      data: { type: 'data', data: 'cGRm' },
    },
  ];

  test.each(unsupportedParts)(
    'serializes an unsupported client continuation without failing: %j',
    async part => {
      const output: ToolResultOutput = {
        type: 'content',
        value: [{ type: 'text', text: 'keep the whole output' }, part],
      };
      const execute = vi.fn(async () => 'not reached');
      const callback = vi.fn(
        (): ToolResultOutput => ({ type: 'text', value: 'not reached' }),
      );
      const submitted: SubmittedResult[] = [];
      const { result, done } = runPrompt({
        harness,
        session: fakeSession(finishEvents, submission =>
          submitted.push(submission),
        ),
        mode: 'continue',
        instructions: undefined,
        tools: {
          visualize: tool({
            inputSchema: z.object({}),
            execute,
            toModelOutput: callback,
          }),
        },
        toolSpecs: [],
        sandboxSession,
        sessionWorkDir: WORK_DIR,
        runtimeContext: {} as never,
        abortSignal: undefined,
        pendingToolResults: [
          { toolCallId: 'c1', toolName: 'visualize', input: '{}' },
        ],
        toolResultContinuations: [
          {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'visualize',
            output,
            providerOptions: { test: { marker: 'preserved' } },
          },
        ],
      });
      const parts: TextStreamPart<ToolSet>[] = [];
      for await (const part of result.fullStream) parts.push(part);
      await done;
      expect(submitted).toEqual([
        {
          toolCallId: 'c1',
          output,
          isError: undefined,
          toolResult: {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'visualize',
            providerOptions: { test: { marker: 'preserved' } },
            output: { type: 'text', value: JSON.stringify(output) },
          },
        },
      ]);
      expect(execute).not.toHaveBeenCalled();
      expect(callback).not.toHaveBeenCalled();
      expect(parts.some(part => part.type === 'error')).toBe(false);
      await expect(result.steps).resolves.toEqual([]);
    },
  );

  test.each([
    {
      output: { type: 'content', value: [unsupportedParts[0]] },
      normalized: undefined,
    },
    {
      output: {
        type: 'content',
        value: [
          { type: 'image-data', mediaType: 'image/png', data: 'iVBORw==' },
        ],
      },
      normalized: {
        type: 'content',
        value: [
          {
            type: 'file',
            mediaType: 'image/png',
            data: { type: 'data', data: 'iVBORw==' },
          },
        ],
      },
    },
  ] satisfies {
    output: ToolResultOutput;
    normalized: ToolResultOutput | undefined;
  }[])(
    'persists normalized client output on suspension and submits it exactly once on resume (%#)',
    async ({ output, normalized }) => {
      const pending: HarnessV1PendingToolResult[] = [];
      const submitted: SubmittedResult[] = [];
      const expected = normalized ?? {
        type: 'text',
        value: JSON.stringify(output),
      };
      const options = {
        harness,
        session: fakeSession(finishEvents, (submission: SubmittedResult) =>
          submitted.push(submission),
        ),
        mode: 'continue' as const,
        instructions: undefined,
        tools: {},
        toolSpecs: [],
        sandboxSession,
        sessionWorkDir: WORK_DIR,
        runtimeContext: {} as never,
        abortSignal: undefined,
      };
      const suspended = runPrompt({
        ...options,
        pendingToolResults: [
          { toolCallId: 'c1', toolName: 'visualize', input: '{}' },
        ],
        toolResultContinuations: [
          {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'visualize',
            output,
          },
        ],
        isTurnSuspending: () => true,
        onPendingToolResult: part => pending.push(part),
      });
      await suspended.result.consumeStream();
      await suspended.done;
      expect(submitted).toEqual([]);
      expect(pending).toHaveLength(1);
      expect(pending[0]?.completedResult?.toolResult?.output).toEqual(expected);
      const resumed = runPrompt({ ...options, pendingToolResults: pending });
      await resumed.result.consumeStream();
      await resumed.done;
      expect(submitted).toHaveLength(1);
      expect(submitted[0]?.output).toEqual(output);
      expect(submitted[0]?.toolResult?.output).toEqual(expected);
    },
  );

  test('does not swallow fallback serialization errors', async () => {
    const output: ToolResultOutput = {
      type: 'content',
      value: [unsupportedParts[0]],
    };
    output.value.push({
      type: 'custom',
      providerOptions: { test: { circular: output as never } },
    });
    const submitted = vi.fn();
    const onTurnFailed = vi.fn();
    const { result, done } = runPrompt({
      harness,
      session: fakeSession(finishEvents, submitted),
      mode: 'continue',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      pendingToolResults: [
        { toolCallId: 'c1', toolName: 'visualize', input: '{}' },
      ],
      toolResultContinuations: [
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'visualize',
          output,
        },
      ],
      onTurnFailed,
    });
    await result.consumeStream();
    await done;
    expect(submitted).not.toHaveBeenCalled();
    expect(onTurnFailed).toHaveBeenCalledOnce();
    await expect(result.steps).rejects.toThrow(/circular/i);
  });

  test('keeps unsupported host callback output strict', async () => {
    const { submitted } = await runHostToolScript({
      events: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'visualize',
          input: '{}',
        },
        ...finishEvents,
      ],
      tools: {
        visualize: tool({
          inputSchema: z.object({}),
          execute: async () => ({ ok: true }),
          toModelOutput: () => ({
            type: 'content',
            value: [unsupportedParts[0]],
          }),
        }),
      },
    });
    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        isError: true,
        output: {
          error: expect.stringContaining(
            'Harnesses support only text and inline images',
          ),
        },
      },
    ]);
  });

  test.each([false, true])(
    'converts once and preserves raw results (generator: %s)',
    async generator => {
      const raw = { status: 'ready' };
      const callback = vi.fn(async function (
        this: unknown,
        options: { toolCallId: string; input: unknown; output: unknown },
      ): Promise<ToolResultOutput> {
        expect(this).toBe(visualize);
        expect(options).toEqual({
          toolCallId: 'visual',
          input: {},
          output: raw,
        });
        return {
          type: 'content',
          value: [
            { type: 'text', text: 'model-only' },
            {
              type: 'file',
              mediaType: 'image',
              data: { type: 'data', data: new Uint8Array([137, 80, 78, 71]) },
            },
          ],
        };
      });
      const execute = vi.fn(async () => raw);
      const visualize = tool({
        inputSchema: z.object({}),
        execute: generator
          ? async function* () {
              yield { status: 'loading' };
              yield await execute();
            }
          : execute,
        toModelOutput: callback,
      });
      const submitted: SubmittedResult[] = [];
      const { result, done } = runPrompt({
        harness,
        session: fakeSession(
          [
            {
              type: 'tool-call',
              toolCallId: 'visual',
              toolName: 'visualize',
              input: '{}',
            },
            {
              type: 'tool-result',
              toolCallId: 'visual',
              toolName: 'visualize',
              result: raw,
            },
            ...finishEvents,
          ],
          submission => submitted.push(submission),
        ),
        prompt: 'go',
        instructions: undefined,
        tools: { visualize },
        toolSpecs: [],
        sandboxSession,
        sessionWorkDir: WORK_DIR,
        runtimeContext: {} as never,
        abortSignal: undefined,
      });
      await result.consumeStream();
      await done;
      expect(execute).toHaveBeenCalledTimes(1);
      expect(callback).toHaveBeenCalledTimes(1);
      expect(submitted[0]?.output).toEqual(raw);
      expect(submitted[0]?.toolResult?.output).toEqual({
        type: 'content',
        value: [
          { type: 'text', text: 'model-only' },
          {
            type: 'file',
            mediaType: 'image/png',
            data: { type: 'data', data: 'iVBORw==' },
          },
        ],
      });
      expect(
        (await result.toolResults).filter(part => !part.preliminary)[0]?.output,
      ).toEqual(raw);
      expect(
        (await result.responseMessages).flatMap(message =>
          typeof message.content === 'string'
            ? []
            : (message.content as unknown[]),
        ),
      ).toContainEqual(
        expect.objectContaining({
          type: 'tool-result',
          output: submitted[0]?.toolResult?.output,
        }),
      );
      expect(callback).toHaveBeenCalledTimes(1);
    },
  );

  test('submits a callback failure as a tool error without re-execution', async () => {
    const execute = vi.fn(async () => ({ ok: true }));
    const callback = vi.fn(async () => {
      throw new Error('conversion failed');
    });
    const { submitted } = await runHostToolScript({
      events: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'visualize',
          input: '{}',
        },
        ...finishEvents,
      ],
      tools: {
        visualize: tool({
          inputSchema: z.object({}),
          execute,
          toModelOutput: callback,
        }),
      },
    });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        output: { error: 'Error: conversion failed' },
        isError: true,
      },
    ]);
  });
});

async function runHostToolScript(options: {
  events: HarnessV1StreamPart[];
  tools: ToolSet;
  mode?: 'prompt' | 'continue';
  toolApproval?: HarnessAgentToolApprovalStatuses;
  pendingToolApprovals?: readonly HarnessV1PendingToolApproval[];
  toolApprovalContinuations?: readonly ToolApprovalResponse[];
}): Promise<{
  parts: TextStreamPart<ToolSet>[];
  submitted: SubmittedResult[];
}> {
  const submitted: SubmittedResult[] = [];
  const session = fakeSession(options.events);
  const wrapControl = (control: HarnessV1PromptControl) => ({
    ...control,
    submitToolResult: async (submission: SubmittedResult) => {
      submitted.push(submission);
      await control.submitToolResult(submission);
    },
  });
  const doPromptTurn = session.doPromptTurn;
  const doContinueTurn = session.doContinueTurn;
  session.doPromptTurn = async settings =>
    wrapControl(await doPromptTurn(settings));
  session.doContinueTurn = async settings =>
    wrapControl(await doContinueTurn(settings));

  const { result, done } = runPrompt({
    harness,
    session,
    mode: options.mode,
    prompt: options.mode === 'continue' ? undefined : 'go',
    instructions: undefined,
    tools: options.tools,
    toolSpecs: [],
    sandboxSession,
    sessionWorkDir: WORK_DIR,
    runtimeContext: {} as never,
    abortSignal: undefined,
    toolApproval: options.toolApproval,
    pendingToolApprovals: options.pendingToolApprovals,
    toolApprovalContinuations: options.toolApprovalContinuations,
  });
  const parts: TextStreamPart<ToolSet>[] = [];
  for await (const part of result.fullStream) parts.push(part);
  await done;
  return { parts, submitted };
}

function toolResultParts(
  parts: TextStreamPart<ToolSet>[],
): Extract<TextStreamPart<ToolSet>, { type: 'tool-result' }>[] {
  return parts.filter(p => p.type === 'tool-result') as Extract<
    TextStreamPart<ToolSet>,
    { type: 'tool-result' }
  >[];
}

describe('runPrompt host tool input validation', () => {
  const inputSchema = z.object({
    city: z.string().min(3),
    mode: z.enum(['read']),
    values: z.array(z.number()).max(2),
  });

  test.each([
    ['wrong primitive type', '{"city":1,"mode":"read","values":[1]}'],
    ['rejected enum', '{"city":"Paris","mode":"write","values":[1]}'],
    ['short string', '{"city":"X","mode":"read","values":[1]}'],
    ['long array', '{"city":"Paris","mode":"read","values":[1,2,3]}'],
    ['malformed JSON', '{"city":'],
  ])('rejects %s before executing or requesting approval', async (_, input) => {
    const execute = vi.fn(async () => 'not reached');
    const restricted = tool({ inputSchema, execute });
    const { parts, submitted } = await runHostToolScript({
      events: [
        { type: 'tool-call', toolCallId: 'c1', toolName: 'restricted', input },
        { type: 'tool-approval-request', approvalId: 'a1', toolCallId: 'c1' },
        ...finishEvents,
      ],
      tools: { restricted },
      toolApproval: { restricted: 'user-approval' },
    });

    expect(execute).not.toHaveBeenCalled();
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-call',
        toolCallId: 'c1',
        invalid: true,
      }),
    );
    expect(parts.filter(part => part.type === 'tool-error')).toEqual([
      expect.objectContaining({
        toolCallId: 'c1',
        error: expect.objectContaining({
          message: 'Tool input validation failed.',
        }),
      }),
    ]);
    expect(parts.some(part => part.type === 'tool-result')).toBe(false);
    expect(parts.some(part => part.type === 'tool-approval-request')).toBe(
      false,
    );
    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        output: { error: 'Tool input validation failed.' },
        isError: true,
      },
    ]);
  });

  test('keeps host tool context out of the stream when context validation fails', async () => {
    const execute = vi.fn(async () => 'not reached');
    const lookupAccount = tool({
      inputSchema: z.object({}),
      contextSchema: z.object({ userId: z.string() }),
      execute,
    });
    const askUser = tool({ inputSchema: z.object({}) });
    const submitted: SubmittedResult[] = [];
    let hostFacingError: unknown;
    const { result, done } = runPrompt({
      harness,
      // The turn pauses for the client-side tool before the runtime echoes
      // the result of the host tool, so the harness reports the host tool
      // outcome itself.
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'lookupAccount',
            input: '{}',
          },
          {
            type: 'tool-call',
            toolCallId: 'c2',
            toolName: 'askUser',
            input: '{}',
          },
          ...finishEvents,
        ],
        input => submitted.push(input),
      ),
      prompt: 'go',
      instructions: undefined,
      tools: { lookupAccount, askUser },
      toolsContext: {
        lookupAccount: { userId: 123, apiKey: 'host-secret' },
      } as never,
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      callbacks: {
        onToolExecutionEnd: event => {
          if (event.toolOutput.type === 'tool-error') {
            hostFacingError = event.toolOutput.error;
          }
        },
      },
    });
    const uiChunksPromise = (async () => {
      const chunks: Array<{ type: string }> = [];
      for await (const chunk of result.toUIMessageStream()) chunks.push(chunk);
      return chunks;
    })();
    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    const uiChunks = await uiChunksPromise;
    await done;

    expect(execute).not.toHaveBeenCalled();
    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        output: { error: 'Tool context validation failed.' },
        isError: true,
      },
    ]);

    // The callback is host-only and keeps the detailed validation error.
    expect(String(hostFacingError)).toContain('host-secret');

    // Stream parts can reach the client. They carry the error that the
    // runtime received.
    expect(parts.filter(part => part.type === 'tool-error')).toEqual([
      expect.objectContaining({
        toolCallId: 'c1',
        error: expect.objectContaining({
          message: 'Tool context validation failed.',
        }),
      }),
    ]);
    expect(
      uiChunks.filter(chunk => chunk.type === 'tool-output-error'),
    ).toEqual([
      expect.objectContaining({
        toolCallId: 'c1',
        errorText: 'Error: Tool context validation failed.',
      }),
    ]);
    expect(JSON.stringify(uiChunks)).not.toContain('host-secret');
    expect(JSON.stringify((await result.steps)[0].content)).not.toContain(
      'host-secret',
    );
  });

  test('keeps host tool context out of the stream when an approved host tool fails context validation', async () => {
    const execute = vi.fn(async () => 'not reached');
    const lookupAccount = tool({
      inputSchema: z.object({}),
      contextSchema: z.object({ userId: z.string() }),
      execute,
    });
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([]),
      mode: 'continue',
      prompt: undefined,
      instructions: undefined,
      tools: { lookupAccount },
      toolsContext: {
        lookupAccount: { userId: 123, apiKey: 'host-secret' },
      } as never,
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      pendingToolApprovals: [
        {
          approvalId: 'a1',
          toolCallId: 'c1',
          toolName: 'lookupAccount',
          input: '{}',
          kind: 'custom',
          providerExecuted: false,
        },
      ],
      toolApprovalContinuations: [
        { type: 'tool-approval-response', approvalId: 'a1', approved: true },
      ],
    });
    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(execute).not.toHaveBeenCalled();
    expect(parts.filter(part => part.type === 'tool-error')).toEqual([
      expect.objectContaining({
        toolCallId: 'c1',
        error: expect.objectContaining({
          message: 'Tool context validation failed.',
        }),
      }),
    ]);
    expect(JSON.stringify(parts)).not.toContain('host-secret');
  });

  test('sends the text that the runtime received when a host tool throws an object', async () => {
    const failing = tool({
      inputSchema: z.object({}),
      execute: async (): Promise<string> => {
        throw { status: 500, body: 'host-secret' };
      },
    });
    const askUser = tool({ inputSchema: z.object({}) });
    const submitted: SubmittedResult[] = [];
    let hostFacingError: unknown;
    const { result, done } = runPrompt({
      harness,
      // The turn pauses for the client-side tool, so the harness reports
      // the host tool outcome itself.
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'failing',
            input: '{}',
          },
          {
            type: 'tool-call',
            toolCallId: 'c2',
            toolName: 'askUser',
            input: '{}',
          },
          ...finishEvents,
        ],
        input => submitted.push(input),
      ),
      prompt: 'go',
      instructions: undefined,
      tools: { failing, askUser },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      callbacks: {
        onToolExecutionEnd: event => {
          if (event.toolOutput.type === 'tool-error') {
            hostFacingError = event.toolOutput.error;
          }
        },
      },
    });
    const uiChunksPromise = (async () => {
      const chunks: Array<{ type: string }> = [];
      for await (const chunk of result.toUIMessageStream()) chunks.push(chunk);
      return chunks;
    })();
    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    const uiChunks = await uiChunksPromise;
    await done;

    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        output: { error: '[object Object]' },
        isError: true,
      },
    ]);
    expect(hostFacingError).toEqual({ status: 500, body: 'host-secret' });
    expect(
      uiChunks.filter(chunk => chunk.type === 'tool-output-error'),
    ).toEqual([
      expect.objectContaining({
        toolCallId: 'c1',
        errorText: '[object Object]',
      }),
    ]);
    expect(JSON.stringify(parts)).not.toContain('host-secret');
    expect(JSON.stringify(uiChunks)).not.toContain('host-secret');
  });

  test.each(['toUIMessageStream', 'toUIMessageStreamResponse'] as const)(
    'redacts a host tool error in %s when redactToolErrors is true',
    async method => {
      const failing = tool({
        inputSchema: z.object({}),
        execute: async (): Promise<string> => {
          throw new Error('host tool failed');
        },
      });
      const askUser = tool({ inputSchema: z.object({}) });
      const { result, done } = runPrompt({
        harness,
        // The turn pauses for the client-side tool, so the harness reports
        // the host tool outcome itself.
        session: fakeSession([
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'failing',
            input: '{}',
          },
          {
            type: 'tool-call',
            toolCallId: 'c2',
            toolName: 'askUser',
            input: '{}',
          },
          ...finishEvents,
        ]),
        prompt: 'go',
        instructions: undefined,
        tools: { failing, askUser },
        toolSpecs: [],
        sandboxSession,
        sessionWorkDir: WORK_DIR,
        runtimeContext: {} as never,
        abortSignal: undefined,
      });
      const bodyPromise = (async () => {
        if (method === 'toUIMessageStreamResponse') {
          return await result
            .toUIMessageStreamResponse({ redactToolErrors: true })
            .text();
        }
        const chunks: unknown[] = [];
        for await (const chunk of result.toUIMessageStream({
          redactToolErrors: true,
        })) {
          chunks.push(chunk);
        }
        return JSON.stringify(chunks);
      })();
      const parts: TextStreamPart<ToolSet>[] = [];
      for await (const part of result.fullStream) parts.push(part);
      const body = await bodyPromise;
      await done;

      expect(parts.filter(part => part.type === 'tool-error')).toEqual([
        expect.objectContaining({
          toolCallId: 'c1',
          error: expect.objectContaining({ message: 'host tool failed' }),
        }),
      ]);
      expect(body).toContain('"errorText":"An error occurred."');
      expect(body).not.toContain('host tool failed');
    },
  );

  test('reports a rejected host call without an adapter echo in the step and UI stream', async () => {
    const execute = vi.fn(async () => 'not reached');
    const restricted = tool({
      inputSchema: z.object({ city: z.string() }),
      execute,
    });
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'restricted',
          input: '{"city":42}',
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { restricted },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });
    const uiChunksPromise = (async () => {
      const chunks: Array<{ type: string }> = [];
      for await (const chunk of result.toUIMessageStream({
        onError: () => 'Tool failed',
      })) {
        chunks.push(chunk);
      }
      return chunks;
    })();
    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    const uiChunks = await uiChunksPromise;
    await done;

    expect(execute).not.toHaveBeenCalled();
    expect(parts.filter(part => part.type === 'tool-error')).toEqual([
      expect.objectContaining({
        toolCallId: 'c1',
        error: expect.objectContaining({
          message: 'Tool input validation failed.',
        }),
      }),
    ]);
    expect(parts.some(part => part.type === 'tool-result')).toBe(false);
    expect((await result.steps)[0].content).toContainEqual(
      expect.objectContaining({ type: 'tool-error', toolCallId: 'c1' }),
    );
    expect(await result.toolResults).toEqual([]);
    expect(uiChunks.filter(chunk => chunk.type === 'tool-input-error')).toEqual(
      [
        expect.objectContaining({
          toolCallId: 'c1',
          errorText: 'Tool failed',
        }),
      ],
    );
    expect(uiChunks.some(chunk => chunk.type === 'tool-output-error')).toBe(
      false,
    );
    expect(uiChunks.some(chunk => chunk.type === 'tool-output-available')).toBe(
      false,
    );
  });

  test.each([true, false])(
    'surfaces an echoed rejected host result as a tool error when isError is %s',
    async isError => {
      const execute = vi.fn(async () => 'not reached');
      const restricted = tool({
        inputSchema: z.object({ city: z.string() }),
        execute,
      });
      const submitted: SubmittedResult[] = [];
      let finishTurn!: () => void;
      const turnDone = new Promise<void>(resolve => {
        finishTurn = resolve;
      });
      const session = fakeSession([]);
      session.doPromptTurn = async ({ emit }) => {
        queueMicrotask(() =>
          emit({
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'restricted',
            input: '{"city":42}',
          }),
        );
        return {
          submitToolResult: async submission => {
            submitted.push(submission);
            const echoedResult: HarnessV1StreamPart = {
              type: 'tool-result',
              toolCallId: submission.toolCallId,
              toolName: 'restricted',
              result: submission.output as Extract<
                HarnessV1StreamPart,
                { type: 'tool-result' }
              >['result'],
              isError,
            };
            emit(echoedResult);
            emit(echoedResult);
            for (const event of finishEvents) emit(event);
            finishTurn();
          },
          done: turnDone,
        };
      };

      const { result, done } = runPrompt({
        harness,
        session,
        prompt: 'go',
        instructions: undefined,
        tools: { restricted },
        toolSpecs: [],
        sandboxSession,
        sessionWorkDir: WORK_DIR,
        runtimeContext: {} as never,
        abortSignal: undefined,
      });
      const uiChunksPromise = (async () => {
        const chunks: Array<{ type: string }> = [];
        for await (const chunk of result.toUIMessageStream({
          onError: () => 'Tool failed',
        })) {
          chunks.push(chunk);
        }
        return chunks;
      })();
      const parts: TextStreamPart<ToolSet>[] = [];
      for await (const part of result.fullStream) parts.push(part);
      const uiChunks = await uiChunksPromise;
      await done;

      expect(execute).not.toHaveBeenCalled();
      expect(submitted).toEqual([
        {
          toolCallId: 'c1',
          output: { error: 'Tool input validation failed.' },
          isError: true,
        },
      ]);
      expect(parts).toContainEqual(
        expect.objectContaining({
          type: 'tool-call',
          toolCallId: 'c1',
          invalid: true,
        }),
      );
      expect(parts.filter(part => part.type === 'tool-error')).toEqual([
        expect.objectContaining({
          type: 'tool-error',
          toolCallId: 'c1',
          error: expect.objectContaining({
            message: 'Tool input validation failed.',
          }),
        }),
      ]);
      expect(
        (await result.steps)[0].content.filter(
          part => part.type === 'tool-error',
        ),
      ).toHaveLength(1);
      expect(parts.some(part => part.type === 'tool-result')).toBe(false);
      expect(
        uiChunks.filter(chunk => chunk.type === 'tool-input-error'),
      ).toEqual([
        expect.objectContaining({
          type: 'tool-input-error',
          toolCallId: 'c1',
          errorText: 'Tool failed',
        }),
      ]);
      expect(uiChunks.some(chunk => chunk.type === 'tool-output-error')).toBe(
        false,
      );
      expect(
        uiChunks.some(chunk => chunk.type === 'tool-output-available'),
      ).toBe(false);
    },
  );

  test('reports a rejected host call once when the turn is suspending', async () => {
    const execute = vi.fn(async () => 'not reached');
    const restricted = tool({
      inputSchema: z.object({ city: z.string() }),
      execute,
    });
    const pending: HarnessV1PendingToolResult[] = [];
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'restricted',
          input: '{"city":42}',
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { restricted },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      isTurnSuspending: () => true,
      onPendingToolResult: pendingResult => pending.push(pendingResult),
    });
    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(execute).not.toHaveBeenCalled();
    expect(pending).toEqual([
      expect.objectContaining({
        toolCallId: 'c1',
        completedResult: {
          output: { error: 'Tool input validation failed.' },
          isError: true,
        },
      }),
    ]);
    expect(parts.filter(part => part.type === 'tool-error')).toEqual([
      expect.objectContaining({ toolCallId: 'c1' }),
    ]);
    expect((await result.steps)[0].content).toContainEqual(
      expect.objectContaining({ type: 'tool-error', toolCallId: 'c1' }),
    );
  });

  test('executes with defaults and transformations from the schema', async () => {
    const execute = vi.fn(
      async (input: { city: string; unit: string }) => input,
    );
    const weather = tool({
      inputSchema: z.object({
        city: z
          .string()
          .trim()
          .transform(city => city.toUpperCase()),
        unit: z.enum(['metric', 'imperial']).default('metric'),
      }),
      execute,
    });
    const { parts, submitted } = await runHostToolScript({
      events: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: '{"city":" Paris "}',
        },
        ...finishEvents,
      ],
      tools: { weather },
    });

    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][0]).toEqual({
      city: 'PARIS',
      unit: 'metric',
    });
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-call',
        toolCallId: 'c1',
        input: { city: 'PARIS', unit: 'metric' },
      }),
    );
    expect(submitted).toEqual([
      { toolCallId: 'c1', output: { city: 'PARIS', unit: 'metric' } },
    ]);
  });

  test('validates empty input as an object', async () => {
    const execute = vi.fn(async (input: object) => input);
    const empty = tool({ inputSchema: z.object({}), execute });
    const { submitted } = await runHostToolScript({
      events: [
        { type: 'tool-call', toolCallId: 'c1', toolName: 'empty', input: '' },
        ...finishEvents,
      ],
      tools: { empty },
    });

    expect(execute.mock.calls[0][0]).toEqual({});
    expect(submitted).toEqual([{ toolCallId: 'c1', output: {} }]);
  });

  test('awaits asynchronous validation for accepted and rejected inputs', async () => {
    const execute = vi.fn(async (input: { city: string }) => input);
    const weather = tool({
      inputSchema: z.object({
        city: z.string().refine(async city => {
          await Promise.resolve();
          return city !== 'rejected';
        }),
      }),
      execute,
    });
    const { submitted } = await runHostToolScript({
      events: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: '{"city":"rejected"}',
        },
        {
          type: 'tool-call',
          toolCallId: 'c2',
          toolName: 'weather',
          input: '{"city":"accepted"}',
        },
        ...finishEvents,
      ],
      tools: { weather },
    });

    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][0]).toEqual({ city: 'accepted' });
    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        output: { error: 'Tool input validation failed.' },
        isError: true,
      },
      { toolCallId: 'c2', output: { city: 'accepted' } },
    ]);
  });

  test('validates raw paths while keeping the stream input relative', async () => {
    const execute = vi.fn(async (input: { path: string }) => input);
    const readFile = tool({
      inputSchema: z.object({ path: z.string().startsWith(WORK_DIR) }),
      execute,
    });
    const { parts } = await runHostToolScript({
      events: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'readFile',
          input: JSON.stringify({ path: `${WORK_DIR}/src/foo.ts` }),
        },
        ...finishEvents,
      ],
      tools: { readFile },
    });

    expect(execute.mock.calls[0][0]).toEqual({
      path: `${WORK_DIR}/src/foo.ts`,
    });
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-call',
        input: { path: 'src/foo.ts' },
      }),
    );
  });

  test('executes deeply nested validated input without recursively projecting it', async () => {
    const depth = 12_000;
    const execute = vi.fn(async (_input: unknown) => 'done');
    const inspect = tool({ inputSchema: z.unknown(), execute });
    const { parts, submitted } = await runHostToolScript({
      events: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'inspect',
          input:
            '{"next":'.repeat(depth) +
            JSON.stringify({ path: `${WORK_DIR}/deep.ts` }) +
            '}'.repeat(depth),
        },
        ...finishEvents,
      ],
      tools: { inspect },
    });

    expect(execute).toHaveBeenCalledOnce();
    const call = parts.find(part => part.type === 'tool-call');
    expect(call?.type).toBe('tool-call');
    let original = execute.mock.calls[0][0];
    let displayed = call?.type === 'tool-call' ? call.input : undefined;
    for (let index = 0; index < depth; index++) {
      original = (original as { next: unknown }).next;
      displayed = (displayed as { next: unknown }).next;
    }
    expect(original).toEqual({ path: `${WORK_DIR}/deep.ts` });
    expect(displayed).toEqual({ path: 'deep.ts' });
    expect(submitted).toEqual([{ toolCallId: 'c1', output: 'done' }]);
    expect(parts.at(-1)?.type).toBe('finish');
  });

  test('executes cyclic schema output while projecting a separate cyclic display input', async () => {
    const execute = vi.fn(async (_input: unknown) => 'done');
    const inspect = tool({
      inputSchema: z.object({ path: z.string() }).transform(({ path }) => {
        const value: { path: string; self?: unknown } = { path };
        value.self = value;
        return value;
      }),
      execute,
    });
    const { parts, submitted } = await runHostToolScript({
      events: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'inspect',
          input: JSON.stringify({ path: `${WORK_DIR}/cyclic.ts` }),
        },
        ...finishEvents,
      ],
      tools: { inspect },
    });

    expect(execute).toHaveBeenCalledOnce();
    const executed = execute.mock.calls[0][0] as {
      path: string;
      self: unknown;
    };
    const call = parts.find(part => part.type === 'tool-call');
    expect(call?.type).toBe('tool-call');
    const displayed =
      call?.type === 'tool-call'
        ? (call.input as { path: string; self: unknown })
        : undefined;
    expect(executed.path).toBe(`${WORK_DIR}/cyclic.ts`);
    expect(executed.self).toBe(executed);
    expect(displayed?.path).toBe('cyclic.ts');
    expect(displayed?.self).toBe(displayed);
    expect(displayed).not.toBe(executed);
    expect(submitted).toEqual([{ toolCallId: 'c1', output: 'done' }]);
    expect(parts.at(-1)?.type).toBe('finish');
  });

  test('rejects raw paths that only satisfy the schema after display stripping', async () => {
    const execute = vi.fn(async () => 'not reached');
    const readFile = tool({
      inputSchema: z.object({ path: z.string().startsWith('src/') }),
      execute,
    });
    const { parts, submitted } = await runHostToolScript({
      events: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'readFile',
          input: JSON.stringify({ path: `${WORK_DIR}/src/foo.ts` }),
        },
        ...finishEvents,
      ],
      tools: { readFile },
    });

    expect(execute).not.toHaveBeenCalled();
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-call',
        toolCallId: 'c1',
        input: { path: 'src/foo.ts' },
        invalid: true,
        error: expect.objectContaining({
          message: 'Tool input validation failed.',
        }),
      }),
    );
    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        output: { error: 'Tool input validation failed.' },
        isError: true,
      },
    ]);
  });

  test('keeps concurrent calls with identical input isolated by toolCallId', async () => {
    const upperExecute = vi.fn(async (input: { city: string }) => input);
    const lowerExecute = vi.fn(async (input: { city: string }) => input);
    const invalidExecute = vi.fn(async () => 'not reached');
    const upper = tool({
      inputSchema: z.object({
        city: z.string().transform(city => city.toUpperCase()),
      }),
      execute: upperExecute,
    });
    const lower = tool({
      inputSchema: z.object({
        city: z.string().transform(city => city.toLowerCase()),
      }),
      execute: lowerExecute,
    });
    const invalid = tool({
      inputSchema: z.object({ city: z.number() }),
      execute: invalidExecute,
    });
    const { submitted } = await runHostToolScript({
      events: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'upper',
          input: '{"city":"Paris"}',
        },
        {
          type: 'tool-call',
          toolCallId: 'c2',
          toolName: 'lower',
          input: '{"city":"Paris"}',
        },
        {
          type: 'tool-call',
          toolCallId: 'c3',
          toolName: 'invalid',
          input: '{"city":"Paris"}',
        },
        ...finishEvents,
      ],
      tools: { upper, lower, invalid },
    });

    expect(upperExecute.mock.calls[0][0]).toEqual({ city: 'PARIS' });
    expect(lowerExecute.mock.calls[0][0]).toEqual({ city: 'paris' });
    expect(invalidExecute).not.toHaveBeenCalled();
    expect(submitted).toContainEqual({
      toolCallId: 'c3',
      output: { error: 'Tool input validation failed.' },
      isError: true,
    });
  });

  test('preserves generator results with transformed input', async () => {
    const weather = tool({
      inputSchema: z.object({
        city: z.string().transform(city => city.toUpperCase()),
      }),
      async *execute(input: { city: string }) {
        yield { city: input.city, state: 'loading' };
        yield { city: input.city, state: 'done' };
      },
    });
    const { parts, submitted } = await runHostToolScript({
      events: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: '{"city":"Paris"}',
        },
        ...finishEvents,
      ],
      tools: { weather },
    });

    expect(toolResultParts(parts).map(part => part.output)).toEqual([
      { city: 'PARIS', state: 'loading' },
      { city: 'PARIS', state: 'done' },
    ]);
    expect(toolResultParts(parts).every(part => part.preliminary)).toBe(true);
    expect(submitted).toEqual([
      { toolCallId: 'c1', output: { city: 'PARIS', state: 'done' } },
    ]);
  });

  test.each([
    ['valid', '{"city":" Paris "}', true],
    ['invalid', '{"city":42}', false],
  ])('revalidates %s approved continuation input', async (_, input, valid) => {
    const execute = vi.fn(async (args: { city: string }) => args);
    const weather = tool({
      inputSchema: z.object({
        city: z
          .string()
          .trim()
          .transform(city => city.toUpperCase()),
      }),
      execute,
    });
    const { parts, submitted } = await runHostToolScript({
      events: [],
      tools: { weather },
      mode: 'continue',
      pendingToolApprovals: [
        {
          approvalId: 'a1',
          toolCallId: 'c1',
          toolName: 'weather',
          input,
          kind: 'custom',
          providerExecuted: false,
        },
      ],
      toolApprovalContinuations: [
        { type: 'tool-approval-response', approvalId: 'a1', approved: true },
      ],
    });

    expect(execute).toHaveBeenCalledTimes(valid ? 1 : 0);
    expect(submitted).toEqual([
      valid
        ? { toolCallId: 'c1', output: { city: 'PARIS' } }
        : {
            toolCallId: 'c1',
            output: { error: 'Tool input validation failed.' },
            isError: true,
          },
    ]);
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: valid ? 'tool-result' : 'tool-error',
        toolCallId: 'c1',
      }),
    );
  });
});

describe('runPrompt host tool generator results', () => {
  test('suppresses replayed tool input for settled host calls', async () => {
    const submitted: SubmittedResult[] = [];
    const { result, done } = runPrompt({
      harness,
      session: fakeSession(
        [
          {
            type: 'tool-input-start',
            id: 'c1',
            toolName: 'weather',
            providerExecuted: false,
          },
          {
            type: 'tool-input-delta',
            id: 'c1',
            delta: '{"city":"SF"}',
          },
          { type: 'tool-input-end', id: 'c1' },
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'weather',
            input: '{"city":"SF"}',
          },
          ...finishEvents,
        ],
        input => submitted.push(input),
      ),
      mode: 'continue',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      pendingToolResults: [
        {
          toolCallId: 'c1',
          toolName: 'weather',
          input: '{"city":"SF"}',
        },
      ],
      toolResultContinuations: [
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'weather',
          output: {
            type: 'json',
            value: { city: 'SF', temperature: 72 },
          },
        },
      ],
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        output: { city: 'SF', temperature: 72 },
        isError: undefined,
        toolResult: {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'weather',
          output: {
            type: 'json',
            value: { city: 'SF', temperature: 72 },
          },
        },
      },
    ]);
    expect(
      parts.some(
        part =>
          part.type === 'tool-input-start' ||
          part.type === 'tool-input-delta' ||
          part.type === 'tool-input-end' ||
          part.type === 'tool-call',
      ),
    ).toBe(false);
  });

  test('executes independent host tool calls concurrently', async () => {
    const submitted: SubmittedResult[] = [];
    let activeTools = 0;
    let maxActiveTools = 0;
    let firstObservedSecondStart = false;
    let resolveSecondStarted!: () => void;
    const secondStarted = new Promise<void>(resolve => {
      resolveSecondStarted = resolve;
    });
    const startTool = () => {
      activeTools += 1;
      maxActiveTools = Math.max(maxActiveTools, activeTools);
    };
    const finishTool = () => {
      activeTools -= 1;
    };
    const first = tool({
      description: 'First independent tool',
      inputSchema: z.object({}),
      execute: async () => {
        startTool();
        let timer: ReturnType<typeof setTimeout> | undefined;
        firstObservedSecondStart = await Promise.race([
          secondStarted.then(() => true),
          new Promise<boolean>(resolve => {
            timer = setTimeout(() => resolve(false), 100);
          }),
        ]);
        if (timer != null) clearTimeout(timer);
        finishTool();
        return { tool: 'first' };
      },
    });
    const second = tool({
      description: 'Second independent tool',
      inputSchema: z.object({}),
      execute: async () => {
        startTool();
        resolveSecondStarted();
        finishTool();
        return { tool: 'second' };
      },
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'first',
            input: '{}',
          },
          {
            type: 'tool-call',
            toolCallId: 'c2',
            toolName: 'second',
            input: '{}',
          },
          ...finishEvents,
        ],
        input => submitted.push(input),
      ),
      prompt: 'go',
      instructions: undefined,
      tools: { first, second },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    for await (const _part of result.fullStream) {
      // Drain the stream so both executions and the step boundary settle.
    }
    await done;

    expect(firstObservedSecondStart).toBe(true);
    expect(maxActiveTools).toBe(2);
    expect(submitted.map(result => result.toolCallId).sort()).toEqual([
      'c1',
      'c2',
    ]);
  });

  test('waits for every concurrent host tool when result submission fails', async () => {
    const submittedToolCallIds: string[] = [];
    let resolveSlowTool!: () => void;
    const slowToolCanFinish = new Promise<void>(resolve => {
      resolveSlowTool = resolve;
    });
    let slowToolFinished = false;
    let resolveFailedSubmission!: () => void;
    const failedSubmission = new Promise<void>(resolve => {
      resolveFailedSubmission = resolve;
    });
    let failedSubmissionAttempts = 0;
    const fast = tool({
      description: 'Fast independent tool',
      inputSchema: z.object({}),
      execute: async () => ({ tool: 'fast' }),
    });
    const slow = tool({
      description: 'Slow independent tool',
      inputSchema: z.object({}),
      execute: async () => {
        await slowToolCanFinish;
        slowToolFinished = true;
        return { tool: 'slow' };
      },
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'fast-call',
            toolName: 'fast',
            input: '{}',
          },
          {
            type: 'tool-call',
            toolCallId: 'slow-call',
            toolName: 'slow',
            input: '{}',
          },
          ...finishEvents,
        ],
        input => {
          submittedToolCallIds.push(input.toolCallId);
          if (input.toolCallId === 'fast-call') {
            failedSubmissionAttempts += 1;
            if (failedSubmissionAttempts === 2) {
              resolveFailedSubmission();
            }
            throw new Error('result submission failed');
          }
        },
      ),
      prompt: 'go',
      instructions: undefined,
      tools: { fast, slow },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    let turnSettled = false;
    void done.then(() => {
      turnSettled = true;
    });
    const consumeStream = result.consumeStream();

    try {
      await failedSubmission;
      await new Promise(resolve => setTimeout(resolve, 10));

      expect(slowToolFinished).toBe(false);
      expect(turnSettled).toBe(false);
    } finally {
      resolveSlowTool();
      await Promise.all([done, consumeStream]);
    }

    expect(slowToolFinished).toBe(true);
    expect(turnSettled).toBe(true);
    expect(submittedToolCallIds).toEqual([
      'fast-call',
      'fast-call',
      'slow-call',
    ]);
    await expect(result.finishReason).rejects.toThrow(
      'result submission failed',
    );
  });

  test('pauses custom tool execution when approval is required', async () => {
    const submitted: SubmittedResult[] = [];
    const pending: unknown[] = [];
    let stopConditionCalls = 0;
    let stopBoundaryCalls = 0;
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
      execute: async () => ({ temperature: 72 }),
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'weather',
            input: JSON.stringify({ city: 'SF' }),
          },
        ],
        input => submitted.push(input),
      ),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      toolApproval: { weather: 'user-approval' },
      stopConditions: [
        () => {
          stopConditionCalls += 1;
          return true;
        },
      ],
      onStopConditionMet: async () => {
        stopBoundaryCalls += 1;
      },
      onPendingToolApproval: approval => pending.push(approval),
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(submitted).toEqual([]);
    expect(await result.finishReason).toBe('tool-calls');
    expect(pending).toEqual([
      {
        approvalId: expect.any(String),
        toolCallId: 'c1',
        toolName: 'weather',
        input: JSON.stringify({ city: 'SF' }),
        kind: 'custom',
        providerExecuted: false,
      },
    ]);
    expect(parts.map(part => part.type)).toContain('tool-approval-request');
    const approvalRequest = parts.find(
      part => part.type === 'tool-approval-request',
    ) as Extract<TextStreamPart<ToolSet>, { type: 'tool-approval-request' }>;
    expect(approvalRequest.toolCall.toolName).toBe('weather');
    expect(approvalRequest.toolCall.input).toEqual({ city: 'SF' });
    const steps = await result.steps;
    expect(steps).toHaveLength(1);
    expect(steps[0].finishReason).toBe('tool-calls');
    expect(steps[0].content.map(part => part.type)).toEqual([
      'tool-call',
      'tool-approval-request',
    ]);
    expect(stopConditionCalls).toBe(0);
    expect(stopBoundaryCalls).toBe(0);
  });

  test('surfaces every approval request of a step before pausing', async () => {
    const pending: unknown[] = [];
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
      execute: async () => ({ temperature: 72 }),
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
        },
        {
          type: 'tool-call',
          toolCallId: 'c2',
          toolName: 'weather',
          input: JSON.stringify({ city: 'NYC' }),
        },
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      toolApproval: { weather: 'user-approval' },
      onPendingToolApproval: approval => pending.push(approval),
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(pending).toEqual([
      expect.objectContaining({ toolCallId: 'c1' }),
      expect.objectContaining({ toolCallId: 'c2' }),
    ]);
    expect(
      parts
        .filter(part => part.type === 'tool-approval-request')
        .map(part => part.toolCall.toolCallId),
    ).toEqual(['c1', 'c2']);
    expect((await result.steps)[0].content.map(part => part.type)).toEqual([
      'tool-call',
      'tool-approval-request',
      'tool-call',
      'tool-approval-request',
    ]);
  });

  test('denies custom tools configured with denied approval status', async () => {
    const submitted: SubmittedResult[] = [];
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
      execute: async () => ({ temperature: 72 }),
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'weather',
            input: JSON.stringify({ city: 'SF' }),
          },
          ...finishEvents,
        ],
        input => submitted.push(input),
      ),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      toolApproval: {
        weather: { type: 'denied', reason: 'weather disabled' },
      },
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        output: {
          type: 'execution-denied',
          reason: 'weather disabled',
        },
        toolResult: {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'weather',
          output: {
            type: 'execution-denied',
            reason: 'weather disabled',
          },
        },
      },
    ]);
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-approval-request',
        isAutomatic: true,
      }),
    );
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-approval-response',
        approved: false,
        reason: 'weather disabled',
        providerExecuted: false,
      }),
    );
    const steps = await result.steps;
    expect(steps).toHaveLength(1);
    expect(steps[0].content.map(part => part.type)).toEqual([
      'tool-call',
      'tool-approval-request',
      'tool-approval-response',
    ]);
  });

  test('emits one final result after approved pending custom tool execution', async () => {
    const submitted: SubmittedResult[] = [];
    const settled: string[] = [];
    const telemetryEvents: string[] = [];
    const integration = {
      onToolExecutionStart() {
        telemetryEvents.push('tool-start');
      },
      async executeTool({ execute }) {
        telemetryEvents.push('wrapper-start');
        const output = await execute();
        telemetryEvents.push('wrapper-end');
        return output;
      },
      onToolExecutionEnd() {
        telemetryEvents.push('tool-end');
      },
    } satisfies Telemetry;
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
      execute: async (args: { city: string }) => ({
        city: args.city,
        temperature: 72,
      }),
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession(
        [
          {
            type: 'tool-input-start',
            id: 'c1',
            toolName: 'weather',
            providerExecuted: false,
          },
          {
            type: 'tool-input-delta',
            id: 'c1',
            delta: '{"city":"SF"}',
          },
          { type: 'tool-input-end', id: 'c1' },
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'weather',
            input: '{"city":"SF"}',
          },
          {
            type: 'tool-approval-request',
            approvalId: 'approval-1',
            toolCallId: 'c1',
          },
          {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'weather',
            result: { city: 'SF', temperature: 72 },
          },
        ],
        input => submitted.push(input),
      ),
      mode: 'continue',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      pendingToolApprovals: [
        {
          approvalId: 'approval-1',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
          kind: 'custom',
          providerExecuted: false,
        },
      ],
      toolApprovalContinuations: [
        {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: true,
        },
      ],
      onToolApprovalSettled: approvalId => settled.push(approvalId),
      telemetry: { integrations: [integration] },
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(settled).toEqual(['approval-1']);
    expect(submitted).toEqual([
      { toolCallId: 'c1', output: { city: 'SF', temperature: 72 } },
    ]);
    expect(telemetryEvents).toEqual([
      'tool-start',
      'wrapper-start',
      'wrapper-end',
      'tool-end',
    ]);
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-approval-response',
        approvalId: 'approval-1',
        approved: true,
      }),
    );
    expect(toolResultParts(parts)).toEqual([
      expect.objectContaining({
        toolCallId: 'c1',
        toolName: 'weather',
        output: { city: 'SF', temperature: 72 },
      }),
    ]);
    expect(
      parts.some(
        part =>
          part.type === 'tool-input-start' ||
          part.type === 'tool-input-delta' ||
          part.type === 'tool-input-end' ||
          part.type === 'tool-call' ||
          part.type === 'tool-approval-request',
      ),
    ).toBe(false);
    expect(parts.map(part => part.type)).not.toContain('error');
    await expect(result.steps).resolves.toEqual([]);
  });

  test('emits the provider result after approved pending builtin tool execution', async () => {
    const submittedApprovals: Array<{
      approvalId: string;
      approved: boolean;
      reason?: string;
    }> = [];
    const session = fakeSession([
      {
        type: 'tool-input-start',
        id: 'c1',
        toolName: 'bash',
        providerExecuted: true,
      },
      {
        type: 'tool-input-delta',
        id: 'c1',
        delta: '{"command":"printf ok"}',
      },
      { type: 'tool-input-end', id: 'c1' },
      {
        type: 'tool-call',
        toolCallId: 'c1',
        toolName: 'bash',
        input: JSON.stringify({ command: 'printf ok' }),
        providerExecuted: true,
      },
      {
        type: 'tool-approval-request',
        approvalId: 'approval-1',
        toolCallId: 'c1',
      },
      {
        type: 'tool-result',
        toolCallId: 'c1',
        toolName: 'bash',
        result: 'ok',
      },
      ...finishEvents,
    ]);
    const doContinueTurn = session.doContinueTurn;
    session.doContinueTurn = async options => {
      const control = await doContinueTurn(options);
      return {
        ...control,
        submitToolApproval: async input => {
          submittedApprovals.push(input);
        },
      };
    };

    const { result, done } = runPrompt({
      harness,
      session,
      mode: 'continue',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      pendingToolApprovals: [
        {
          approvalId: 'approval-1',
          toolCallId: 'c1',
          toolName: 'bash',
          input: JSON.stringify({ command: 'printf ok' }),
          kind: 'builtin',
          providerExecuted: true,
        },
      ],
      toolApprovalContinuations: [
        {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: true,
        },
      ],
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(submittedApprovals).toEqual([
      { approvalId: 'approval-1', approved: true, reason: undefined },
    ]);
    expect(
      parts.filter(
        part =>
          part.type === 'tool-input-start' ||
          part.type === 'tool-input-delta' ||
          part.type === 'tool-input-end' ||
          part.type === 'tool-call' ||
          part.type === 'tool-approval-request',
      ),
    ).toEqual([]);
    expect(toolResultParts(parts)).toEqual([
      expect.objectContaining({
        toolCallId: 'c1',
        toolName: 'bash',
        output: 'ok',
      }),
    ]);
  });

  test('emits an error after approved pending custom tool execution fails', async () => {
    const submitted: SubmittedResult[] = [];
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
      execute: async (): Promise<{ temperature: number }> => {
        throw new Error('weather unavailable');
      },
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession([], input => submitted.push(input)),
      mode: 'continue',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      pendingToolApprovals: [
        {
          approvalId: 'approval-1',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
          kind: 'custom',
          providerExecuted: false,
        },
      ],
      toolApprovalContinuations: [
        {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: true,
        },
      ],
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        output: { error: 'Error: weather unavailable' },
        isError: true,
      },
    ]);
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-error',
        toolCallId: 'c1',
        toolName: 'weather',
        error: expect.objectContaining({ message: 'weather unavailable' }),
      }),
    );
  });

  test('emits one error when the runtime echoes a failed approved custom tool result', async () => {
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
      execute: async (): Promise<{ temperature: number }> => {
        throw new Error('weather unavailable');
      },
    });
    let finishTurn!: () => void;
    const turnDone = new Promise<void>(resolve => {
      finishTurn = resolve;
    });
    const session = fakeSession([]);
    // Like a runtime bridge, the session echoes the submitted result back.
    session.doContinueTurn = async ({ emit }) => ({
      submitToolResult: async submission => {
        setTimeout(() => {
          emit({
            type: 'tool-result',
            toolCallId: submission.toolCallId,
            toolName: 'weather',
            result: submission.output as Extract<
              HarnessV1StreamPart,
              { type: 'tool-result' }
            >['result'],
            isError: submission.isError,
          });
          for (const event of finishEvents) emit(event);
          finishTurn();
        });
      },
      done: turnDone,
    });

    const { result, done } = runPrompt({
      harness,
      session,
      mode: 'continue',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      pendingToolApprovals: [
        {
          approvalId: 'approval-1',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
          kind: 'custom',
          providerExecuted: false,
        },
      ],
      toolApprovalContinuations: [
        {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: true,
        },
      ],
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(
      parts.filter(
        part => part.type === 'tool-result' || part.type === 'tool-error',
      ),
    ).toEqual([
      expect.objectContaining({
        type: 'tool-error',
        toolCallId: 'c1',
        error: expect.objectContaining({ message: 'weather unavailable' }),
      }),
    ]);
  });

  test('does not reuse a consumed approval for replayed custom tool calls', async () => {
    const submitted: SubmittedResult[] = [];
    const pending: unknown[] = [];
    const settled: string[] = [];
    const weather = tool({
      description: 'Get weather',
      inputSchema: z.object({ city: z.string() }),
      execute: async (args: { city: string }) => ({
        city: args.city,
        temperature: 72,
      }),
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'weather',
            input: JSON.stringify({ city: 'SF' }),
          },
          {
            type: 'tool-call',
            toolCallId: 'c2',
            toolName: 'weather',
            input: JSON.stringify({ city: 'Austin' }),
          },
        ],
        input => submitted.push(input),
      ),
      mode: 'continue',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      toolApproval: { weather: 'user-approval' },
      pendingToolApprovals: [
        {
          approvalId: 'approval-1',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
          kind: 'custom',
          providerExecuted: false,
        },
      ],
      toolApprovalContinuations: [
        {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: true,
        },
      ],
      onPendingToolApproval: approval => pending.push(approval),
      onToolApprovalSettled: approvalId => settled.push(approvalId),
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(settled).toEqual(['approval-1']);
    expect(submitted).toEqual([
      { toolCallId: 'c1', output: { city: 'SF', temperature: 72 } },
    ]);
    expect(pending).toEqual([
      {
        approvalId: expect.any(String),
        toolCallId: 'c2',
        toolName: 'weather',
        input: JSON.stringify({ city: 'Austin' }),
        kind: 'custom',
        providerExecuted: false,
      },
    ]);
    expect(
      parts.filter(part => part.type === 'tool-approval-request'),
    ).toContainEqual(
      expect.objectContaining({
        type: 'tool-approval-request',
        toolCall: expect.objectContaining({ toolCallId: 'c2' }),
      }),
    );
  });

  test('surfaces each generator yield as a preliminary result and submits the last yield', async () => {
    const submitted: SubmittedResult[] = [];
    const weather = tool({
      description: 'Get the weather',
      inputSchema: z.object({ city: z.string() }),
      async *execute() {
        yield { state: 'loading' as const };
        yield { state: 'ready' as const, temperature: 72 };
      },
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'weather',
            input: JSON.stringify({ city: 'SF' }),
          },
          ...finishEvents,
        ],
        input => submitted.push(input),
      ),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    // Every `yield` is surfaced as a preliminary result — including the last,
    // which `executeTool` re-emits as the final value. The non-preliminary
    // final result reaches consumers only when the adapter echoes the
    // submitted result back, which the fake session does not model.
    const results = toolResultParts(parts);
    expect(results).toHaveLength(2);
    expect(results.every(r => r.preliminary === true)).toBe(true);
    expect(results[0].output).toEqual({ state: 'loading' });
    expect(results[1].output).toEqual({ state: 'ready', temperature: 72 });

    // Only the final value is submitted back to the runtime.
    expect(submitted).toEqual([
      { toolCallId: 'c1', output: { state: 'ready', temperature: 72 } },
    ]);
  });

  test('submits a plain execute return value with no preliminary results', async () => {
    const submitted: SubmittedResult[] = [];
    const echo = tool({
      description: 'Echo the input',
      inputSchema: z.object({ text: z.string() }),
      execute: async (args: { text: string }) => ({ echoed: args.text }),
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'echo',
            input: JSON.stringify({ text: 'hi' }),
          },
          ...finishEvents,
        ],
        input => submitted.push(input),
      ),
      prompt: 'go',
      instructions: undefined,
      tools: { echo },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(toolResultParts(parts)).toHaveLength(0);
    expect(submitted).toEqual([{ toolCallId: 'c1', output: { echoed: 'hi' } }]);
  });

  test('executes host tools through telemetry context wrappers', async () => {
    const events: string[] = [];
    const callIds: string[] = [];
    const echo = tool({
      description: 'Echo the input',
      inputSchema: z.object({ text: z.string() }),
      execute: async (args: { text: string }) => {
        events.push('execute');
        return { echoed: args.text };
      },
    });
    const integration = {
      async onToolExecutionStart(event) {
        await Promise.resolve();
        callIds.push(event.callId);
        events.push('tool-start');
      },
      async executeTool({ callId, toolCallId, execute }) {
        callIds.push(callId);
        expect(toolCallId).toBe('c1');
        events.push('wrapper-start');
        const output = await execute();
        events.push('wrapper-end');
        return output;
      },
    } satisfies Telemetry;

    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'echo',
          input: JSON.stringify({ text: 'hi' }),
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { echo },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      telemetry: { integrations: [integration] },
    });

    for await (const _part of result.fullStream) {
      // Drain the stream so the turn and host tool execution complete.
    }
    await done;

    expect(events).toEqual([
      'tool-start',
      'wrapper-start',
      'execute',
      'wrapper-end',
    ]);
    expect(new Set(callIds).size).toBe(1);
  });

  test('reports telemetry wrapper failures as tool errors', async () => {
    const submitted: SubmittedResult[] = [];
    const execute = vi.fn();
    const echo = tool({
      description: 'Echo the input',
      inputSchema: z.object({ text: z.string() }),
      execute,
    });
    const integration = {
      async executeTool() {
        throw new Error('telemetry wrapper failed');
      },
    } satisfies Telemetry;

    const { result, done } = runPrompt({
      harness,
      session: fakeSession(
        [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'echo',
            input: JSON.stringify({ text: 'hi' }),
          },
          ...finishEvents,
        ],
        input => submitted.push(input),
      ),
      prompt: 'go',
      instructions: undefined,
      tools: { echo },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      telemetry: { integrations: [integration] },
    });

    for await (const _part of result.fullStream) {
      // Drain the stream so host tool error handling completes.
    }
    await done;

    expect(execute).not.toHaveBeenCalled();
    expect(submitted).toEqual([
      {
        toolCallId: 'c1',
        output: { error: 'Error: telemetry wrapper failed' },
        isError: true,
      },
    ]);
  });

  test('strips the workDir from preliminary results before they reach consumers', async () => {
    const find = tool({
      description: 'Find a file',
      inputSchema: z.object({ name: z.string() }),
      async *execute() {
        yield { path: `${WORK_DIR}/src/foo.ts` };
      },
    });

    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'find',
          input: JSON.stringify({ name: 'foo.ts' }),
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { find },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    const results = toolResultParts(parts);
    expect(results).toHaveLength(1);
    expect(results[0].preliminary).toBe(true);
    expect(results[0].output).toEqual({ path: 'src/foo.ts' });
  });
});

describe('runPrompt suspension lifecycle', () => {
  function suspendingRun(options: {
    script: HarnessV1StreamPart[];
    abortSignal?: AbortSignal;
  }) {
    const onTurnFinished = vi.fn();
    const onTurnFailed = vi.fn();
    return {
      ...runPrompt({
        harness,
        session: fakeSession(options.script),
        prompt: 'go',
        instructions: undefined,
        tools: {},
        toolSpecs: [],
        sandboxSession,
        sessionWorkDir: WORK_DIR,
        runtimeContext: {} as never,
        abortSignal: options.abortSignal,
        onTurnFinished,
        onTurnFailed,
        isTurnSuspending: () => true,
      }),
      onTurnFinished,
      onTurnFailed,
    };
  }

  test('settles a result with a terminal finish without finishing the suspended turn', async () => {
    const { result, done, onTurnFinished, onTurnFailed } = suspendingRun({
      script: finishEvents,
    });

    await result.consumeStream();
    await done;

    await expect(result.finishReason).resolves.toBe('stop');
    expect(onTurnFinished).not.toHaveBeenCalled();
    expect(onTurnFailed).not.toHaveBeenCalled();
  });

  test('settles a cleanly closed result without failing the suspended turn', async () => {
    const { result, done, onTurnFinished, onTurnFailed } = suspendingRun({
      script: [],
    });

    await result.consumeStream();
    await done;

    expect(onTurnFinished).not.toHaveBeenCalled();
    expect(onTurnFailed).not.toHaveBeenCalled();
  });

  test('preserves error result semantics without failing the suspended turn', async () => {
    const { result, done, onTurnFinished, onTurnFailed } = suspendingRun({
      script: [{ type: 'error', error: 'boom' }],
    });

    await result.consumeStream();
    await done;

    await expect(result.finishReason).rejects.toBeDefined();
    expect(onTurnFinished).not.toHaveBeenCalled();
    expect(onTurnFailed).not.toHaveBeenCalled();
  });

  test('preserves abort result semantics without failing the suspended turn', async () => {
    const controller = new AbortController();
    controller.abort();
    const { result, done, onTurnFinished, onTurnFailed } = suspendingRun({
      script: [
        { type: 'error', error: 'AbortError: This operation was aborted' },
      ],
      abortSignal: controller.signal,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts.filter(part => part.type === 'error')).toHaveLength(0);
    expect(parts[parts.length - 1].type).toBe('abort');
    await expect(result.finishReason).rejects.toBeDefined();
    expect(onTurnFinished).not.toHaveBeenCalled();
    expect(onTurnFailed).not.toHaveBeenCalled();
  });
});

describe('runPrompt abort semantics', () => {
  test('dispatches abort telemetry when the caller stops an active turn', async () => {
    const controller = new AbortController();
    const reason = new Error('user stopped');
    const onAbort = vi.fn();
    const onError = vi.fn();
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        { type: 'stream-start', modelId: 'mock-model' },
        { type: 'text-start', id: 't1' },
        { type: 'error', error: new Error('adapter stopped') },
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: controller.signal,
      telemetry: {
        integrations: [
          {
            onLanguageModelCallStart() {
              expect(controller.signal.aborted).toBe(false);
              controller.abort(reason);
            },
            onAbort,
            onError,
          },
        ],
      },
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(onAbort).toHaveBeenCalledExactlyOnceWith({
      aiVersion: expect.any(String),
      callId: expect.any(String),
      steps: [],
      reason,
    });
    expect(onError).not.toHaveBeenCalled();
    expect(parts.at(-1)!.type).toBe('abort');
  });

  const abortedRun = (
    script: HarnessV1StreamPart[],
    options?: {
      onTurnFailed?: () => void;
      telemetry?: Parameters<typeof runPrompt>[0]['telemetry'];
    },
  ) => {
    const controller = new AbortController();
    controller.abort();
    return runPrompt({
      harness,
      session: fakeSession(script),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: controller.signal,
      onTurnFailed: options?.onTurnFailed,
      telemetry: options?.telemetry,
    });
  };

  test('settles with an abort part instead of an error part when the abort signal has fired', async () => {
    const { result, done } = abortedRun([
      { type: 'text-start', id: 't1' },
      { type: 'text-delta', id: 't1', delta: 'partial ' },
      { type: 'error', error: 'AbortError: This operation was aborted' },
    ]);

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts.filter(p => p.type === 'error')).toHaveLength(0);
    const last = parts[parts.length - 1];
    expect(last.type).toBe('abort');
    expect((last as { reason?: string }).reason).toContain('aborted');
    // Awaiting consumers still settle (rejected with the underlying error).
    await expect(result.finishReason).rejects.toBeDefined();
  });

  test('keeps a real error part when the abort signal has not fired', async () => {
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([{ type: 'error', error: 'boom' }]),
      prompt: 'go',
      instructions: undefined,
      tools: {},
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(parts.filter(p => p.type === 'abort')).toHaveLength(0);
    expect(parts[parts.length - 1].type).toBe('error');
    await expect(result.finishReason).rejects.toBeDefined();
  });

  test('notifies onTurnFailed when an aborted turn settles, so session turn tracking returns to idle', async () => {
    const onTurnFailed = vi.fn();
    const { result, done } = abortedRun(
      [{ type: 'error', error: 'AbortError: This operation was aborted' }],
      { onTurnFailed },
    );

    await result.consumeStream();
    await done;

    expect(onTurnFailed).toHaveBeenCalledTimes(1);
  });

  test('dispatches abort telemetry instead of error telemetry', async () => {
    const onAbort = vi.fn();
    const onError = vi.fn();
    const { result, done } = abortedRun(
      [{ type: 'error', error: 'AbortError: This operation was aborted' }],
      { telemetry: { integrations: [{ onAbort, onError }] } },
    );

    await result.consumeStream();
    await done;

    expect(onAbort).toHaveBeenCalledExactlyOnceWith({
      aiVersion: expect.any(String),
      callId: expect.any(String),
      steps: [],
      reason: expect.anything(),
    });
    expect(onError).not.toHaveBeenCalled();
  });

  test('toUIMessageStream emits an abort chunk, skips onError, and reports isAborted to onEnd for an aborted turn', async () => {
    const { result, done } = abortedRun([
      { type: 'error', error: 'AbortError: This operation was aborted' },
    ]);

    const onErrorCalls: unknown[] = [];
    const onEndCalls: { isAborted: boolean }[] = [];
    const chunkTypes: string[] = [];
    for await (const chunk of result.toUIMessageStream({
      onError: error => {
        onErrorCalls.push(error);
        return 'error';
      },
      onEnd: ({ isAborted }) => {
        onEndCalls.push({ isAborted });
      },
    })) {
      chunkTypes.push((chunk as { type: string }).type);
    }
    await done;

    expect(onErrorCalls).toHaveLength(0);
    expect(chunkTypes).toContain('abort');
    expect(chunkTypes).not.toContain('error');
    expect(onEndCalls).toEqual([{ isAborted: true }]);
  });
});

describe('runPrompt host input pauses', () => {
  const usage = (total: number) => ({
    inputTokens: {
      total,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: { total: undefined, text: undefined, reasoning: undefined },
  });
  const boundary = (total: number): HarnessV1StreamPart => ({
    type: 'finish-step',
    finishReason: { unified: 'tool-calls', raw: 'host-input' },
    usage: usage(total),
  });

  function scriptedSession(input: {
    start: (emit: (part: HarnessV1StreamPart) => void) => void;
    onSubmitToolResult?: (
      submission: Parameters<HarnessV1PromptControl['submitToolResult']>[0],
      emit: (part: HarnessV1StreamPart) => void,
    ) => void;
  }): HarnessV1Session {
    const session = fakeSession([]);
    return {
      ...session,
      doPromptTurn: async options => {
        let resolveDone!: () => void;
        const done = new Promise<void>(resolve => {
          resolveDone = resolve;
        });
        queueMicrotask(() => {
          input.start(part => {
            options.emit(part);
            if (part.type === 'finish') resolveDone();
          });
        });
        return {
          async submitToolResult(submission) {
            input.onSubmitToolResult?.(submission, part => {
              options.emit(part);
              if (part.type === 'finish') resolveDone();
            });
          },
          done,
        };
      },
    };
  }

  const weather = tool({
    description: 'Get weather',
    inputSchema: z.object({ city: z.string() }),
    execute: async ({ city }) => ({ city, temperature: 72 }),
  });

  test('surfaces the rest of the step and pauses at the next finish-step', async () => {
    const pending: HarnessV1PendingToolApproval[] = [];
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
        },
        {
          type: 'tool-call',
          toolCallId: 'native-1',
          toolName: 'read',
          input: JSON.stringify({ path: 'a.txt' }),
          providerExecuted: true,
          dynamic: true,
        },
        {
          type: 'tool-result',
          toolCallId: 'native-1',
          toolName: 'read',
          result: 'file contents',
        },
        {
          type: 'tool-call',
          toolCallId: 'c2',
          toolName: 'weather',
          input: JSON.stringify({ city: 'NYC' }),
        },
        boundary(7),
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', delta: 'must not appear' },
        { type: 'text-end', id: 't1' },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      toolApproval: { weather: 'user-approval' },
      onPendingToolApproval: approval => pending.push(approval),
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(pending.map(approval => approval.toolCallId)).toEqual(['c1', 'c2']);
    expect(parts.some(part => part.type === 'text-delta')).toBe(false);
    const steps = await result.steps;
    expect(steps).toHaveLength(1);
    expect(steps[0].finishReason).toBe('tool-calls');
    expect(steps[0].usage.inputTokens).toBe(7);
    expect(steps[0].content.map(part => part.type)).toEqual([
      'tool-call',
      'tool-approval-request',
      'tool-call',
      'tool-result',
      'tool-call',
      'tool-approval-request',
    ]);
  });

  test('ignores a finish-step while a host tool has not been echoed yet', async () => {
    const { result, done } = runPrompt({
      harness,
      session: scriptedSession({
        start: emit => {
          emit({ type: 'stream-start', modelId: 'fake-model' });
          emit({
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'weather',
            input: JSON.stringify({ city: 'SF' }),
          });
          emit(boundary(3));
        },
        onSubmitToolResult: (submission, emit) => {
          emit({
            type: 'tool-result',
            toolCallId: submission.toolCallId,
            toolName: 'weather',
            result: submission.output as { city: string },
          });
          emit(boundary(5));
          emit(finishEvents[1]);
        },
      }),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    await result.consumeStream();
    await done;

    const steps = await result.steps;
    expect(steps).toHaveLength(1);
    expect(steps[0].usage.inputTokens).toBe(5);
    expect(steps[0].content.map(part => part.type)).toEqual([
      'tool-call',
      'tool-result',
    ]);
  });

  test('waits for the echo of host tool results before pausing', async () => {
    const local = tool({
      inputSchema: z.object({ city: z.string() }),
      execute: async () => {
        await new Promise(resolve => setTimeout(resolve, 10));
        return { local: true };
      },
    });
    const { result, done } = runPrompt({
      harness,
      session: scriptedSession({
        start: emit => {
          emit({ type: 'stream-start', modelId: 'fake-model' });
          emit({
            type: 'tool-call',
            toolCallId: 'local-1',
            toolName: 'local',
            input: JSON.stringify({ city: 'SF' }),
          });
          emit({
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'weather',
            input: JSON.stringify({ city: 'SF' }),
          });
          emit(boundary(2));
        },
        onSubmitToolResult: (submission, emit) => {
          setTimeout(() => {
            emit({
              type: 'tool-result',
              toolCallId: submission.toolCallId,
              toolName: 'local',
              result: submission.output as { local: boolean },
            });
          }, 10);
        },
      }),
      prompt: 'go',
      instructions: undefined,
      tools: { weather, local },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      toolApproval: { weather: 'user-approval' },
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of result.fullStream) parts.push(part);
    await done;

    expect(
      parts
        .filter(part => part.type === 'tool-result')
        .map(part => part.toolCallId),
    ).toEqual(['local-1']);
    const steps = await result.steps;
    expect(steps).toHaveLength(1);
    expect(steps[0].usage.inputTokens).toBe(2);
    expect(steps[0].content.map(part => part.type)).toEqual([
      'tool-call',
      'tool-call',
      'tool-approval-request',
      'tool-result',
    ]);
  });

  test('pauses for a host approval before waiting for another host result echo', async () => {
    const gatedExecute = vi.fn(async ({ value }: { value: string }) => ({
      value,
    }));
    const allowedExecute = vi.fn(async ({ value }: { value: string }) => ({
      value,
    }));
    const gatedWrite = tool({
      inputSchema: z.object({ value: z.string() }),
      execute: gatedExecute,
    });
    const allowedWrite = tool({
      inputSchema: z.object({ value: z.string() }),
      execute: allowedExecute,
    });
    const pendingApprovals: HarnessV1PendingToolApproval[] = [];
    const pendingResults: HarnessV1PendingToolResult[] = [];
    const submittedResults: Array<
      Parameters<HarnessV1PromptControl['submitToolResult']>[0]
    > = [];
    let resultEchoReceived = false;
    let pendingResultBeforeEcho = false;
    let echoTimer: ReturnType<typeof setTimeout> | undefined;
    const { result, done } = runPrompt({
      harness,
      session: scriptedSession({
        start: emit => {
          emit({ type: 'stream-start', modelId: 'fake-model' });
          emit({
            type: 'tool-call',
            toolCallId: 'gated-1',
            toolName: 'gated_write',
            input: JSON.stringify({ value: 'gated' }),
          });
          emit({
            type: 'tool-call',
            toolCallId: 'allowed-1',
            toolName: 'allowed_write',
            input: JSON.stringify({ value: 'allowed' }),
          });
          emit(boundary(6));
        },
        onSubmitToolResult: (submission, emit) => {
          submittedResults.push(submission);
          echoTimer = setTimeout(() => {
            resultEchoReceived = true;
            emit({
              type: 'tool-result',
              toolCallId: submission.toolCallId,
              toolName: 'allowed_write',
              result: submission.output as { value: string },
            });
          }, 100);
        },
      }),
      prompt: 'go',
      instructions: undefined,
      tools: { gated_write: gatedWrite, allowed_write: allowedWrite },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      toolApproval: {
        gated_write: 'user-approval',
        allowed_write: 'approved',
      },
      onPendingToolApproval: approval => pendingApprovals.push(approval),
      onPendingToolResult: pendingResult => {
        pendingResults.push(pendingResult);
        pendingResultBeforeEcho ||= !resultEchoReceived;
      },
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    try {
      for await (const part of result.fullStream) parts.push(part);
      await done;
    } finally {
      if (echoTimer != null) clearTimeout(echoTimer);
    }

    expect(gatedExecute).not.toHaveBeenCalled();
    expect(allowedExecute).toHaveBeenCalledOnce();
    expect(submittedResults).toEqual([
      expect.objectContaining({
        toolCallId: 'allowed-1',
        output: { value: 'allowed' },
      }),
    ]);
    expect(pendingApprovals).toEqual([
      expect.objectContaining({
        toolCallId: 'gated-1',
        toolName: 'gated_write',
        kind: 'custom',
      }),
    ]);
    expect(pendingResults).toEqual([
      expect.objectContaining({
        toolCallId: 'allowed-1',
        toolName: 'allowed_write',
        input: JSON.stringify({ value: 'allowed' }),
        completedResult: expect.objectContaining({
          output: { value: 'allowed' },
        }),
      }),
    ]);
    expect(pendingResultBeforeEcho).toBe(true);
    expect(resultEchoReceived).toBe(false);
    expect(
      parts.filter(part => part.type === 'tool-approval-request'),
    ).toHaveLength(1);
    expect(
      parts
        .filter(part => part.type === 'tool-result')
        .map(part => part.toolCallId),
    ).toEqual(['allowed-1']);
  });

  test.each([
    { approved: true, fails: false, replay: false },
    { approved: false, fails: false, replay: false },
    { approved: true, fails: true, replay: false },
    { approved: false, fails: true, replay: false },
    { approved: true, fails: false, replay: true },
    { approved: false, fails: false, replay: true },
    { approved: true, fails: true, replay: true },
    { approved: false, fails: true, replay: true },
  ])(
    'pauses for repeated built-in approvals without a host result echo (approved: $approved, fails: $fails, replay: $replay)',
    async ({ approved, fails, replay }) => {
      const pendingApprovals: HarnessV1PendingToolApproval[] = [];
      const pendingResults: HarnessV1PendingToolResult[] = [];
      const submitted: SubmittedResult[] = [];
      const execute = vi.fn(async () => {
        await new Promise(resolve => setTimeout(resolve, 10));
        if (fails) throw new Error('Ticket lookup failed');
        return [{ id: 'AI-23503' }];
      });
      const bash = tool({
        inputSchema: z.object({ command: z.string() }),
      });
      const listProjectTickets = tool({
        inputSchema: z.object({}),
        execute,
        toModelOutput: ({ output }) => ({
          type: 'json',
          value: { tickets: output },
        }),
      });
      const approvalHarness: HarnessV1 = {
        ...harness,
        builtinTools: { bash },
        supportsBuiltinToolApprovals: true,
      };
      const bashCall: HarnessV1StreamPart = {
        type: 'tool-call',
        toolCallId: 'bash-1',
        toolName: 'bash',
        nativeName: 'Bash',
        input: '{"command":"pwd"}',
        providerExecuted: true,
      };
      const hostCall: HarnessV1StreamPart = {
        type: 'tool-call',
        toolCallId: 'host-1',
        toolName: 'listProjectTickets',
        input: '{}',
        providerExecuted: false,
        providerMetadata: { test: { source: 'original-call' } },
      };
      const approvalRequest: HarnessV1StreamPart = {
        type: 'tool-approval-request',
        approvalId: 'bash-1',
        toolCallId: 'bash-1',
      };
      const session = scriptedSession({
        start: emit => {
          emit({ type: 'stream-start', modelId: 'fake-model' });
          emit(bashCall);
          emit(hostCall);
          emit(approvalRequest);
          emit(boundary(7));
        },
        onSubmitToolResult: submission => submitted.push(submission),
      });
      const options = {
        harness: approvalHarness,
        session,
        instructions: undefined,
        tools: { bash, listProjectTickets } as ToolSet,
        toolSpecs: [],
        sandboxSession,
        sessionWorkDir: WORK_DIR,
        runtimeContext: {} as never,
        abortSignal: undefined,
      };
      const paused = runPrompt({
        ...options,
        prompt: 'Run Bash and list the project tickets.',
        toolApproval: { listProjectTickets: 'approved' },
        onPendingToolApproval: approval => pendingApprovals.push(approval),
        onPendingToolResult: pendingResult =>
          pendingResults.push(pendingResult),
      });

      const parts: TextStreamPart<ToolSet>[] = [];
      for await (const part of paused.result.fullStream) parts.push(part);
      await paused.done;

      expect(execute).toHaveBeenCalledTimes(1);
      expect(submitted).toHaveLength(1);
      expect(pendingApprovals).toEqual([
        expect.objectContaining({
          approvalId: 'bash-1',
          toolCallId: 'bash-1',
          kind: 'builtin',
        }),
      ]);
      expect(pendingResults).toEqual([
        expect.objectContaining({
          toolCallId: 'host-1',
          providerOptions: { test: { source: 'original-call' } },
          completedResult: expect.objectContaining({
            output: submitted[0].output,
          }),
        }),
      ]);
      expect(
        parts.filter(part => part.type === 'tool-approval-request'),
      ).toHaveLength(1);
      expect(
        parts.filter(
          part => part.type === (fails ? 'tool-error' : 'tool-result'),
        ),
      ).toEqual([expect.objectContaining({ toolCallId: 'host-1' })]);
      const steps = await paused.result.steps;
      expect(steps).toHaveLength(1);
      expect(steps[0].usage.inputTokens).toBe(7);
      expect(steps[0].finishReason).toBe('tool-calls');
      expect(steps[0].content.map(part => part.type)).toEqual([
        'tool-call',
        'tool-call',
        'tool-approval-request',
        fails ? 'tool-error' : 'tool-result',
      ]);

      const settledResults: string[] = [];
      const nextApprovals: HarnessV1PendingToolApproval[] = [];
      const nextResults: HarnessV1PendingToolResult[] = [];
      const submitToolApproval = vi.fn(async () => {});
      session.doContinueTurn = async continuationOptions => ({
        ...(await fakeSession(
          [
            ...(replay ? [hostCall] : []),
            { ...bashCall, toolCallId: 'bash-2' },
            { ...approvalRequest, approvalId: 'bash-2', toolCallId: 'bash-2' },
            boundary(3),
          ],
          submission => submitted.push(submission),
        ).doContinueTurn(continuationOptions)),
        submitToolApproval,
      });
      const pausedAgain = runPrompt({
        ...options,
        mode: 'continue',
        pendingToolApprovals: pendingApprovals,
        pendingToolResults: pendingResults,
        toolApprovalContinuations: [
          { type: 'tool-approval-response', approvalId: 'bash-1', approved },
        ],
        onPendingToolApproval: approval => nextApprovals.push(approval),
        onPendingToolResult: pendingResult => nextResults.push(pendingResult),
        onToolResultSettled: toolCallId => settledResults.push(toolCallId),
      });
      const pausedAgainParts: TextStreamPart<ToolSet>[] = [];
      for await (const part of pausedAgain.result.fullStream)
        pausedAgainParts.push(part);
      await pausedAgain.done;

      expect(nextResults).toEqual(pendingResults);
      expect(nextApprovals).toEqual([
        expect.objectContaining({ approvalId: 'bash-2', kind: 'builtin' }),
      ]);
      expect(
        pausedAgainParts.filter(
          part => 'toolCallId' in part && part.toolCallId === 'host-1',
        ),
      ).toEqual([]);
      expect(execute).toHaveBeenCalledTimes(1);
      expect(submitted).toHaveLength(2);

      session.doContinueTurn = async continuationOptions => {
        const continued = fakeSession(
          [
            { ...bashCall, toolCallId: 'bash-2' },
            hostCall,
            { ...approvalRequest, approvalId: 'bash-2', toolCallId: 'bash-2' },
            {
              type: 'tool-result',
              toolCallId: 'bash-2',
              toolName: 'bash',
              result: approved ? WORK_DIR : 'Denied',
            },
            {
              type: 'tool-result',
              toolCallId: 'host-1',
              toolName: 'listProjectTickets',
              result: submitted[0].output as string,
              ...(fails ? { isError: true } : {}),
            },
            {
              type: 'tool-result',
              toolCallId: 'host-1',
              toolName: 'listProjectTickets',
              result: submitted[0].output as string,
              ...(fails ? { isError: true } : {}),
            },
            hostCall,
            boundary(0),
            { type: 'text-start', id: 't1' },
            { type: 'text-delta', id: 't1', delta: 'Done' },
            { type: 'text-end', id: 't1' },
            ...finishEvents,
          ],
          submission => submitted.push(submission),
        );
        return {
          ...(await continued.doContinueTurn(continuationOptions)),
          submitToolApproval,
        };
      };
      const resumed = runPrompt({
        ...options,
        mode: 'continue',
        pendingToolApprovals: nextApprovals,
        pendingToolResults: nextResults,
        toolApprovalContinuations: [
          { type: 'tool-approval-response', approvalId: 'bash-2', approved },
        ],
        onToolResultSettled: toolCallId => settledResults.push(toolCallId),
      });
      const resumedParts: TextStreamPart<ToolSet>[] = [];
      for await (const part of resumed.result.fullStream)
        resumedParts.push(part);
      await resumed.done;

      expect(submitToolApproval).toHaveBeenCalledWith({
        approvalId: 'bash-1',
        approved,
        reason: undefined,
      });
      expect(execute).toHaveBeenCalledTimes(1);
      expect(submitToolApproval).toHaveBeenCalledWith({
        approvalId: 'bash-2',
        approved,
        reason: undefined,
      });
      expect(settledResults).toEqual(['host-1', 'host-1']);
      expect(submitted).toEqual([submitted[0], submitted[0], submitted[0]]);
      if (!fails) {
        expect(pendingResults[0].completedResult!.toolResult!.output).toEqual({
          type: 'json',
          value: { tickets: [{ id: 'AI-23503' }] },
        });
      }
      expect(
        resumedParts.filter(
          part =>
            part.type === 'tool-call' || part.type === 'tool-approval-request',
        ),
      ).toEqual([]);
      expect(
        resumedParts.filter(
          part =>
            (part.type === 'tool-result' || part.type === 'tool-error') &&
            part.toolCallId === 'host-1',
        ),
      ).toEqual([]);
      expect(await resumed.result.text).toBe('Done');
      expect(await resumed.result.finishReason).toBe('stop');
    },
  );

  test('closes a step whose finish-step was ignored when the turn finishes', async () => {
    const { result, done } = runPrompt({
      harness,
      session: fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: JSON.stringify({ city: 'SF' }),
        },
        ...finishEvents,
      ]),
      prompt: 'go',
      instructions: undefined,
      tools: { weather },
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
    });

    await result.consumeStream();
    await done;

    const steps = await result.steps;
    expect(steps).toHaveLength(1);
    expect(steps[0].content.map(part => part.type)).toEqual(['tool-call']);
    expect(await result.finishReason).toBe('stop');
  });

  test('pauses for host tool approval when accompanied by another host tool whose echo has not arrived', async () => {
    const pendingApprovals: HarnessV1PendingToolApproval[] = [];
    const pendingResults: HarnessV1PendingToolResult[] = [];
    const submitted: SubmittedResult[] = [];
    const executeAllowed = vi.fn(async () => ({ ok: true }));
    const executeGated = vi.fn(async () => ({ gated: true }));

    const gated = tool({
      inputSchema: z.object({ target: z.string() }),
      execute: executeGated,
    });
    const allowed = tool({
      inputSchema: z.object({ count: z.number() }),
      execute: executeAllowed,
    });

    const session = scriptedSession({
      start: emit => {
        emit({ type: 'stream-start', modelId: 'fake-model' });
        emit({
          type: 'tool-call',
          toolCallId: 'gated-1',
          toolName: 'gated',
          input: JSON.stringify({ target: 'file.txt' }),
        });
        emit({
          type: 'tool-call',
          toolCallId: 'allowed-1',
          toolName: 'allowed',
          input: JSON.stringify({ count: 42 }),
        });
        // Runtime emits finish-step while waiting for host approval on gated-1.
        // allowed-1 has executed and its result was submitted, but its echo has not arrived.
        emit(boundary(5));
      },
      onSubmitToolResult: submission => submitted.push(submission),
    });

    const paused = runPrompt({
      harness,
      session,
      prompt: 'do work',
      instructions: undefined,
      tools: { gated, allowed } as ToolSet,
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      toolApproval: { gated: 'user-approval', allowed: 'approved' },
      onPendingToolApproval: approval => pendingApprovals.push(approval),
      onPendingToolResult: pendingResult => pendingResults.push(pendingResult),
    });

    const parts: TextStreamPart<ToolSet>[] = [];
    for await (const part of paused.result.fullStream) parts.push(part);
    await paused.done;

    expect(executeAllowed).toHaveBeenCalledTimes(1);
    expect(executeGated).not.toHaveBeenCalled();
    expect(submitted).toHaveLength(1);
    expect(submitted[0]!.toolCallId).toBe('allowed-1');
    expect(pendingApprovals).toEqual([
      expect.objectContaining({
        approvalId: expect.any(String),
        toolCallId: 'gated-1',
        toolName: 'gated',
        kind: 'custom',
      }),
    ]);
    expect(pendingResults).toEqual([
      expect.objectContaining({
        toolCallId: 'allowed-1',
        toolName: 'allowed',
      }),
    ]);
    const steps = await paused.result.steps;
    expect(steps).toHaveLength(1);
    expect(steps[0]!.finishReason).toBe('tool-calls');
  });

  test('retains rawToolCall when host tool approval is answered in continuation', async () => {
    const pendingApprovals: HarnessV1PendingToolApproval[] = [];
    const pendingResults: HarnessV1PendingToolResult[] = [];
    const executeGated = vi.fn(async () => ({ gatedDone: true }));

    const gated = tool({
      inputSchema: z.object({ value: z.string() }),
      execute: executeGated,
    });

    const session = fakeSession([
      {
        type: 'tool-call',
        toolCallId: 'gated-1',
        toolName: 'gated',
        input: JSON.stringify({ value: 'hello' }),
      },
      boundary(3),
    ]);

    const paused = runPrompt({
      harness,
      session,
      prompt: 'run gated',
      instructions: undefined,
      tools: { gated } as ToolSet,
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      toolApproval: { gated: 'user-approval' },
      onPendingToolApproval: approval => pendingApprovals.push(approval),
    });

    await paused.result.consumeStream();
    await paused.done;

    expect(pendingApprovals).toHaveLength(1);
    const approvalId = pendingApprovals[0]!.approvalId;

    const anotherGated = tool({
      inputSchema: z.object({ val: z.string() }),
      execute: async () => ({ another: true }),
    });

    session.doContinueTurn = async continuationOptions =>
      fakeSession([
        {
          type: 'tool-call',
          toolCallId: 'gated-2',
          toolName: 'anotherGated',
          input: JSON.stringify({ val: 'world' }),
        },
        boundary(4),
      ]).doContinueTurn(continuationOptions);

    const nextApprovals: HarnessV1PendingToolApproval[] = [];
    const continued = runPrompt({
      harness,
      session,
      mode: 'continue',
      prompt: 'run gated',
      instructions: undefined,
      tools: { gated, anotherGated } as ToolSet,
      toolSpecs: [],
      sandboxSession,
      sessionWorkDir: WORK_DIR,
      runtimeContext: {} as never,
      abortSignal: undefined,
      toolApproval: { gated: 'user-approval', anotherGated: 'user-approval' },
      pendingToolApprovals: pendingApprovals,
      toolApprovalContinuations: [
        { type: 'tool-approval-response', approvalId, approved: true },
      ],
      onPendingToolApproval: approval => nextApprovals.push(approval),
      onPendingToolResult: res => pendingResults.push(res),
    });

    await continued.result.consumeStream();
    await continued.done;

    expect(executeGated).toHaveBeenCalledTimes(1);
    expect(nextApprovals).toHaveLength(1);
    expect(nextApprovals[0]!.toolCallId).toBe('gated-2');
    expect(pendingResults).toEqual([
      expect.objectContaining({
        toolCallId: 'gated-1',
        toolName: 'gated',
        completedResult: expect.objectContaining({
          output: { gatedDone: true },
        }),
      }),
    ]);
  });
});
