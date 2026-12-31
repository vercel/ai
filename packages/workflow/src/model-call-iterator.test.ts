/**
 * Tests for modelCallIterator
 *
 * These tests verify that providerMetadata from tool calls is correctly
 * mapped to providerOptions in the conversation prompt, which is critical
 * for providers like Gemini that require thoughtSignature to be preserved
 * across multi-turn tool calls.
 */
import type {
  LanguageModelV4Prompt,
  LanguageModelV4ToolCall,
  LanguageModelV4ToolResultPart,
} from '@ai-sdk/provider';
import {
  tool,
  type Experimental_LanguageModelStreamPart,
  type ModelMessage,
  type ToolSet,
} from 'ai';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { z } from 'zod/v4';
import type {
  DoStreamStepRawResult,
  ParsedToolCall,
} from './do-stream-step.js';
import type { ModelCallIteratorYieldValue } from './model-call-iterator.js';

// Mock doStreamStep
vi.mock('./do-stream-step.js', () => ({
  doStreamStep: vi.fn(),
}));

// Import after mocking
const { modelCallIterator } = await import('./model-call-iterator.js');
const { createWorkflowAgentTelemetryRecorder } =
  await import('./workflow-agent-telemetry.js');
const { doStreamStep } = await import('./do-stream-step.js');

/**
 * Helper to create a mock writable stream
 */
function createMockWritable(): WritableStream<Experimental_LanguageModelStreamPart> {
  return new WritableStream({
    write: vi.fn(),
    close: vi.fn(),
  });
}

const mockUsage = {
  inputTokens: 10,
  inputTokenDetails: {
    noCacheTokens: undefined,
    cacheReadTokens: undefined,
    cacheWriteTokens: undefined,
  },
  outputTokens: 5,
  outputTokenDetails: {
    textTokens: undefined,
    reasoningTokens: undefined,
  },
  totalTokens: 15,
};

function createMockFinish(
  finishReason: 'stop' | 'tool-calls' = 'stop',
  rawFinishReason: string = 'stop',
  providerMetadata?: Record<string, Record<string, unknown>>,
) {
  return {
    finishReason,
    rawFinishReason,
    usage: mockUsage,
    providerMetadata,
  };
}

function createMockDoStreamStepResult({
  toolCalls = [] as ParsedToolCall[],
  toolInputLifecycleEvents = [],
  finishReason = 'stop',
  finishRaw = 'stop',
  providerMetadata,
  rawOverrides = {},
  repairedToolCallIds,
}: {
  repairedToolCallIds?: string[];
  toolCalls?: ParsedToolCall[];
  toolInputLifecycleEvents?: Array<
    | ['start', toolCallId: string, toolName: string]
    | ['delta', toolCallId: string, inputTextDelta: string]
    | ['available', toolCallId: string]
  >;
  finishReason?: 'stop' | 'tool-calls';
  finishRaw?: string;
  providerMetadata?: Record<string, Record<string, unknown>>;
  rawOverrides?: Partial<DoStreamStepRawResult>;
} = {}) {
  return {
    toolCalls,
    finish: createMockFinish(finishReason, finishRaw, providerMetadata),
    // doStreamStep now returns minimal raw aggregates; the iterator
    // reconstructs the StepResult via buildStepResult.
    raw: {
      content: [],
      reasoning: [],
      responseMetadata: undefined,
      warnings: [],
      ...rawOverrides,
    } as DoStreamStepRawResult,
    providerExecutedToolResults: new Map(),
    toolInputLifecycleEvents,
    ...(repairedToolCallIds != null ? { repairedToolCallIds } : {}),
  };
}

describe('modelCallIterator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('replays tool input callbacks in order before advancing the agent step', async () => {
    const callbacks: string[] = [];
    vi.mocked(doStreamStep).mockImplementation(async () => {
      callbacks.push('model-step-finished');
      return createMockDoStreamStepResult({
        finishReason: 'tool-calls',
        toolCalls: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'search',
            input: { query: 'docs' },
          },
        ],
        toolInputLifecycleEvents: [
          ['start', 'call-1', 'search'],
          ['delta', 'call-1', '{"query":"docs"}'],
          ['available', 'call-1'],
        ],
      });
    });

    const iterator = modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'search' }] }],
      tools: {
        search: {
          inputSchema: jsonSchema({
            type: 'object',
            properties: { query: { type: 'string' } },
          }),
          onInputStart: ({ context }) => {
            callbacks.push(`start:${String(context.requestId)}`);
          },
          onInputDelta: ({ inputTextDelta }) => {
            callbacks.push(`delta:${inputTextDelta}`);
          },
          onInputAvailable: ({ input }: { input: unknown }) => {
            callbacks.push(`available:${JSON.stringify(input)}`);
          },
        },
      },
      toolsContext: { search: { requestId: 'request-1' } },
      model: vi.fn() as any,
    });

    await iterator.next();

    expect(callbacks).toEqual([
      'model-step-finished',
      'start:request-1',
      'delta:{"query":"docs"}',
      'available:{"query":"docs"}',
    ]);
  });

  it('validates and normalizes tool input with the original schema', async () => {
    const onInputAvailable = vi.fn();
    vi.mocked(doStreamStep).mockResolvedValue(
      createMockDoStreamStepResult({
        finishReason: 'tool-calls',
        toolCalls: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'search',
            input: { query: 'docs', limit: '5', extra: true },
          },
        ],
        toolInputLifecycleEvents: [
          ['start', 'call-1', 'search'],
          ['available', 'call-1'],
        ],
      }),
    );

    const iterator = modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'search' }] }],
      tools: {
        search: tool({
          inputSchema: z.object({
            query: z.string().transform(value => value.toUpperCase()),
            limit: z.coerce.number().default(10),
          }),
          onInputAvailable,
        }),
      },
      model: vi.fn() as any,
    });

    const result = await iterator.next();

    expect(result).toMatchObject({
      done: false,
      value: {
        toolCalls: [
          {
            input: { query: 'DOCS', limit: 5 },
            inputSchemaInput: {
              query: 'docs',
              limit: '5',
              extra: true,
            },
          },
        ],
        step: {
          toolCalls: [{ input: { query: 'DOCS', limit: 5 } }],
        },
      },
    });
    expect(onInputAvailable).toHaveBeenCalledWith(
      expect.objectContaining({
        input: { query: 'DOCS', limit: 5 },
      }),
    );
  });

  it('marks tool input rejected by the original schema as invalid', async () => {
    vi.mocked(doStreamStep).mockResolvedValue(
      createMockDoStreamStepResult({
        finishReason: 'tool-calls',
        toolCalls: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'readFile',
            input: { path: 'etc/hosts' },
          },
        ],
      }),
    );

    const iterator = modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'read' }] }],
      tools: {
        readFile: tool({
          inputSchema: z.object({
            path: z
              .string()
              .refine(value => value.startsWith('/'), 'path must be absolute'),
          }),
        }),
      },
      model: vi.fn() as any,
    });

    const result = await iterator.next();

    expect(result).toMatchObject({
      done: false,
      value: {
        toolCalls: [
          {
            invalid: true,
            error: { name: 'AI_InvalidToolInputError' },
          },
        ],
        step: {
          toolCalls: [{ invalid: true, toolName: 'readFile' }],
        },
      },
    });
  });

  it('repairs tool input rejected by the original schema', async () => {
    const repairToolCall = vi.fn(async ({ toolCall }) => ({
      ...toolCall,
      input: JSON.stringify({ path: '/etc/hosts' }),
    }));
    vi.mocked(doStreamStep).mockResolvedValue(
      createMockDoStreamStepResult({
        finishReason: 'tool-calls',
        toolCalls: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'readFile',
            input: { path: 'etc/hosts' },
          },
        ],
      }),
    );

    const iterator = modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'read' }] }],
      tools: {
        readFile: tool({
          inputSchema: z.object({
            path: z
              .string()
              .refine(value => value.startsWith('/'), 'path must be absolute'),
          }),
        }),
      },
      model: vi.fn() as any,
      repairToolCall,
    });

    const result = await iterator.next();

    expect(repairToolCall).toHaveBeenCalledOnce();
    expect(repairToolCall).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          name: 'AI_InvalidToolInputError',
        }),
      }),
    );
    expect(result).toMatchObject({
      done: false,
      value: {
        toolCalls: [
          {
            input: { path: '/etc/hosts' },
          },
        ],
        step: {
          toolCalls: [{ input: { path: '/etc/hosts' } }],
        },
      },
    });
  });

  it('calls repairToolCall with step-safe tools for original-schema failures', async () => {
    const readFile = tool({
      inputSchema: z.object({
        path: z.string().refine(value => value.startsWith('/')),
      }),
    });
    const repairToolCall = vi.fn(async ({ toolCall }) => ({
      ...toolCall,
      input: JSON.stringify({ path: '/etc/hosts' }),
    }));
    vi.mocked(doStreamStep).mockResolvedValue(
      createMockDoStreamStepResult({
        finishReason: 'tool-calls',
        toolCalls: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'readFile',
            input: { path: 'etc/hosts' },
          },
        ],
      }),
    );

    await modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'read' }] }],
      tools: { readFile },
      model: vi.fn() as any,
      repairToolCall,
    }).next();

    const options = repairToolCall.mock.calls[0][0];
    // tools are rebuilt inside the step, not passed through from the workflow
    expect(options.tools.readFile).not.toBe(readFile);
    expect(await options.inputSchema({ toolName: 'readFile' })).toMatchObject({
      type: 'object',
    });
    expect(options.error.toolInput).toBe('{"path":"etc/hosts"}');
  });

  it('does not repair a tool call a second time after the model step repaired it', async () => {
    const repairToolCall = vi.fn(async ({ toolCall }) => toolCall);
    vi.mocked(doStreamStep).mockResolvedValue(
      createMockDoStreamStepResult({
        finishReason: 'tool-calls',
        repairedToolCallIds: ['call-1'],
        toolCalls: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'readFile',
            input: { path: 'etc/hosts' },
          },
        ],
      }),
    );

    const result = await modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'read' }] }],
      tools: {
        readFile: tool({
          inputSchema: z.object({
            path: z.string().refine(value => value.startsWith('/')),
          }),
        }),
      },
      model: vi.fn() as any,
      repairToolCall,
    }).next();

    expect(repairToolCall).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      value: { toolCalls: [{ invalid: true }] },
    });
  });

  it('does not make rejected tool input available to lifecycle callbacks', async () => {
    const onInputAvailable = vi.fn();
    vi.mocked(doStreamStep).mockResolvedValue(
      createMockDoStreamStepResult({
        finishReason: 'tool-calls',
        toolCalls: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'readFile',
            input: { path: 'etc/hosts' },
          },
        ],
        toolInputLifecycleEvents: [
          ['start', 'call-1', 'readFile'],
          ['available', 'call-1'],
        ],
      }),
    );

    const iterator = modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'read' }] }],
      tools: {
        readFile: tool({
          inputSchema: z.object({
            path: z
              .string()
              .refine(value => value.startsWith('/'), 'path must be absolute'),
          }),
          onInputAvailable,
        }),
      },
      model: vi.fn() as any,
    });

    await iterator.next();

    expect(onInputAvailable).not.toHaveBeenCalled();
  });

  it('validates and normalizes tool context before input callbacks', async () => {
    const callback = vi.fn();
    vi.mocked(doStreamStep).mockResolvedValue(
      createMockDoStreamStepResult({
        finishReason: 'tool-calls',
        toolCalls: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'search',
            input: { query: 'docs' },
          },
        ],
        toolInputLifecycleEvents: [['start', 'call-1', 'search']],
      }),
    );

    const iterator = modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'search' }] }],
      tools: {
        search: tool({
          inputSchema: z.object({ query: z.string() }),
          contextSchema: z.object({
            requestId: z.string().default('generated-request'),
          }),
          onInputStart: callback,
        }),
      },
      toolsContext: { search: {} },
      model: vi.fn() as any,
    });

    await iterator.next();

    expect(callback).toHaveBeenCalledWith(
      expect.objectContaining({
        context: { requestId: 'generated-request' },
      }),
    );
  });

  it('rejects invalid tool context before input callbacks run', async () => {
    const callback = vi.fn();
    vi.mocked(doStreamStep).mockResolvedValue(
      createMockDoStreamStepResult({
        finishReason: 'tool-calls',
        toolCalls: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'search',
            input: { query: 'docs' },
          },
        ],
        toolInputLifecycleEvents: [['start', 'call-1', 'search']],
      }),
    );

    const iterator = modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'search' }] }],
      tools: {
        search: tool({
          inputSchema: z.object({ query: z.string() }),
          contextSchema: z.object({ requestId: z.string() }),
          onInputStart: callback,
        }),
      },
      toolsContext: { search: { requestId: 123 } },
      model: vi.fn() as any,
    });

    await expect(iterator.next()).rejects.toThrow();
    expect(callback).not.toHaveBeenCalled();
  });

  it('accepts persisted model-step results without callback replay data', async () => {
    const persistedResult = createMockDoStreamStepResult();
    delete (persistedResult as { toolInputLifecycleEvents?: unknown })
      .toolInputLifecycleEvents;
    vi.mocked(doStreamStep).mockResolvedValue(persistedResult);

    const iterator = modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
      tools: {},
      model: vi.fn() as any,
    });

    await expect(iterator.next()).resolves.toMatchObject({ done: false });
  });

  it('reports measured stream performance in step results and callbacks', async () => {
    const modelCallPerformance = {
      responseTimeMs: 600,
      effectiveOutputTokensPerSecond: 100 / 3,
      outputTokensPerSecond: 200 / 3,
      inputTokensPerSecond: 100 / 3,
      effectiveTotalTokensPerSecond: 50,
      timeToFirstOutputMs: 300,
      timeBetweenOutputChunksMs: {
        min: 50,
        p10: 75,
        median: 100,
        avg: 125,
        p90: 175,
        max: 200,
      },
    };
    vi.mocked(doStreamStep).mockResolvedValue(
      createMockDoStreamStepResult({
        rawOverrides: { performance: modelCallPerformance },
      }),
    );
    const onStepEnd = vi.fn();
    const iterator = modelCallIterator({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
      tools: {},
      model: vi.fn() as any,
      onStepEnd,
    });

    const result = await iterator.next();
    const expectedPerformance = {
      ...modelCallPerformance,
      stepTimeMs: modelCallPerformance.responseTimeMs,
      toolExecutionMs: {},
    };

    expect(result).toMatchObject({
      done: false,
      value: {
        step: {
          performance: expectedPerformance,
        },
      },
    });
    expect(onStepEnd).toHaveBeenCalledWith(
      expect.objectContaining({
        performance: expectedPerformance,
      }),
    );
  });

  describe('generation settings', () => {
    it('merges defined prepareStep overrides', async () => {
      vi.mocked(doStreamStep).mockResolvedValue(createMockDoStreamStepResult());

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {},
        model: vi.fn() as any,
        generationSettings: {
          temperature: 0.2,
          topP: 0.5,
        },
        prepareStep: () => ({
          temperature: undefined,
          topP: 0.9,
          maxOutputTokens: 256,
        }),
      });

      await iterator.next();

      expect(vi.mocked(doStreamStep).mock.calls[0]?.[4]).toMatchObject({
        temperature: 0.2,
        topP: 0.9,
        maxOutputTokens: 256,
      });
    });

    it('passes the absolute timeout deadline across the step boundary', async () => {
      vi.mocked(doStreamStep).mockResolvedValue(createMockDoStreamStepResult());
      const timeoutAt = Date.now() + 5000;

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {},
        model: vi.fn() as any,
        timeoutAt,
      });

      await iterator.next();

      expect(vi.mocked(doStreamStep).mock.calls[0]?.[4]).toMatchObject({
        timeoutAt,
      });
    });

    it('returns an aborted result without reporting an error', async () => {
      vi.mocked(doStreamStep).mockResolvedValue({ aborted: true });
      const onError = vi.fn();
      const prompt: LanguageModelV4Prompt = [
        { role: 'user', content: [{ type: 'text', text: 'test' }] },
      ];

      const iterator = modelCallIterator({
        prompt,
        tools: {},
        model: vi.fn() as any,
        onError,
      });

      await expect(iterator.next()).resolves.toEqual({
        done: true,
        value: { aborted: true, messages: prompt },
      });
      expect(onError).not.toHaveBeenCalled();
    });
  });

  describe('activeTools', () => {
    it('passes no tools to the model when prepareStep returns an empty list', async () => {
      vi.mocked(doStreamStep).mockResolvedValue(createMockDoStreamStepResult());

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          hidden: tool({
            inputSchema: z.object({}),
          }),
        },
        model: vi.fn() as any,
        prepareStep: () => ({ activeTools: [] }),
      });

      await iterator.next();

      expect(doStreamStep).toHaveBeenCalledWith(
        expect.any(Array),
        expect.any(Function),
        undefined,
        {},
        expect.any(Object),
      );
    });
  });

  describe('tool set passed to model steps', () => {
    it('follows the active tools and tools context of each step', async () => {
      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'weather',
                input: { city: 'Berlin' },
              },
            ],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
            rawOverrides: {
              content: [{ type: 'tool-call', toolCallIndex: 0 }],
            },
          }),
        )
        .mockResolvedValue(createMockDoStreamStepResult());

      const weatherInput = z.object({ city: z.string() });
      const searchInput = z.object({ query: z.string() });
      const weatherResult: LanguageModelV4ToolResultPart = {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'weather',
        output: { type: 'text', value: 'sunny' },
      };

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          weather: tool({
            description: ({ context }) => `Weather, unit ${context.unit}`,
            inputSchema: weatherInput,
            contextSchema: z.object({ unit: z.string() }),
            execute: async () => 'sunny',
          }),
          search: tool({ description: 'Search', inputSchema: searchInput }),
        },
        model: vi.fn() as any,
        stopConditions: ({ steps }) => steps.length === 3,
        prepareStep: ({ stepNumber }) =>
          stepNumber === 0
            ? {
                activeTools: ['weather'],
                toolsContext: { weather: { unit: 'celsius' } },
              }
            : stepNumber === 1
              ? { toolsContext: { weather: { unit: 'fahrenheit' } } }
              : { activeTools: ['search'] },
      });

      await iterator.next();
      await iterator.next([weatherResult]);

      const serializedTools = vi
        .mocked(doStreamStep)
        .mock.calls.map(call => call[3]);
      expect(serializedTools).toHaveLength(2);
      expect(Object.keys(serializedTools[0]!)).toEqual(['weather']);
      expect(serializedTools[0]!.weather.description).toBe(
        'Weather, unit celsius',
      );
      expect(Object.keys(serializedTools[1]!)).toEqual(['weather', 'search']);
      expect(serializedTools[1]!.weather.description).toBe(
        'Weather, unit fahrenheit',
      );
      // The input schema is the same in every step, the rest is not reused.
      expect(serializedTools[1]!.weather.inputSchema).toEqual(
        serializedTools[0]!.weather.inputSchema,
      );
      expect(serializedTools[1]!.weather.inputSchema).toMatchObject({
        type: 'object',
        properties: { city: { type: 'string' } },
        required: ['city'],
      });
      expect(serializedTools[1]!.search.inputSchema).toMatchObject({
        properties: { query: { type: 'string' } },
      });
    });
  });

  describe('telemetry', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it.each([undefined, false, true])(
      'filters runtime context before passing it to the model step (include=%s)',
      async includeRequestId => {
        vi.stubGlobal('AI_SDK_TELEMETRY_INTEGRATIONS', undefined);
        vi.mocked(doStreamStep).mockResolvedValue(
          createMockDoStreamStepResult(),
        );
        const runtimeContext = { requestId: 'request-1', secret: 'private' };
        const iterator = modelCallIterator({
          prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
          tools: {},
          model: vi.fn() as any,
          runtimeContext,
          telemetry: {
            includeRuntimeContext:
              includeRequestId == null
                ? undefined
                : { requestId: includeRequestId, secret: false },
          },
        });

        await iterator.next();

        expect(
          vi.mocked(doStreamStep).mock.calls[0][4]?.telemetry?.runtimeContext,
        ).toEqual(includeRequestId ? { requestId: 'request-1' } : {});
        expect(runtimeContext).toEqual({
          requestId: 'request-1',
          secret: 'private',
        });
      },
    );

    it('uses runtime context updated by prepareStep for model-step telemetry', async () => {
      vi.stubGlobal('AI_SDK_TELEMETRY_INTEGRATIONS', undefined);
      vi.mocked(doStreamStep).mockResolvedValue(createMockDoStreamStepResult());
      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {},
        model: vi.fn() as any,
        runtimeContext: { requestId: 'initial' },
        prepareStep: () => ({
          runtimeContext: { requestId: 'updated', secret: 'private' },
        }),
        telemetry: { includeRuntimeContext: { requestId: true } },
      });

      await iterator.next();

      expect(
        vi.mocked(doStreamStep).mock.calls[0][4]?.telemetry?.runtimeContext,
      ).toEqual({ requestId: 'updated' });
    });

    it('should expose provider metadata on model-call end', async () => {
      vi.mocked(doStreamStep).mockResolvedValue(
        createMockDoStreamStepResult({
          providerMetadata: {
            gateway: { generationId: 'generation-id' },
          },
        }),
      );
      const onLanguageModelCallEnd = vi.fn();

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {},
        model: vi.fn() as any,
        telemetry: {
          integrations: {
            onLanguageModelCallEnd,
          },
        },
      });

      await iterator.next();

      expect(onLanguageModelCallEnd).toHaveBeenCalledWith(
        expect.objectContaining({
          providerMetadata: {
            gateway: { generationId: 'generation-id' },
          },
        }),
      );
    });

    it('records the model-call start when the model step fails', async () => {
      vi.useFakeTimers({ now: 5_000 });
      vi.stubGlobal('AI_SDK_TELEMETRY_INTEGRATIONS', undefined);
      vi.mocked(doStreamStep).mockRejectedValue(new Error('rejected'));
      const recorder = createWorkflowAgentTelemetryRecorder();
      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {},
        model: vi.fn() as any,
        telemetryRecorder: recorder.integration,
      });

      await expect(iterator.next()).rejects.toThrow('rejected');

      expect(
        recorder.events.map(({ type, timestamp }) => [type, timestamp]),
      ).toEqual([
        ['onStepStart', 5_000],
        ['onLanguageModelCallStart', 5_000],
      ]);
      vi.useRealTimers();
    });

    describe('durable contexts', () => {
      const context = {
        traceId: '1'.repeat(32),
        rootSpanId: '2'.repeat(16),
        traceFlags: 1,
        samplingDecision: 2 as const,
      };
      const toolCall: ParsedToolCall = {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'testTool',
        input: {},
      };
      const tools = {
        testTool: { description: 'A test tool', inputSchema: z.object({}) },
      } as unknown as ToolSet;

      function createRun() {
        const recorder = createWorkflowAgentTelemetryRecorder();
        recorder.integration.onStart!({
          operationId: 'ai.workflowAgent.stream',
          messages: [{ role: 'user', content: 'test' }],
        } as never);
        return recorder;
      }

      function modelStepTelemetry(call: number) {
        return vi.mocked(doStreamStep).mock.calls[call][4]?.telemetry;
      }

      const toolResult = {
        type: 'tool-result' as const,
        toolCallId: 'call-1',
        toolName: 'testTool',
        output: { type: 'text' as const, value: 'done' },
      };

      function createIterator(
        recorder: ReturnType<typeof createRun>,
        iteratorTools: ToolSet = tools,
      ) {
        return modelCallIterator({
          prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
          tools: iteratorTools,
          model: vi.fn() as any,
          telemetryRecorder: recorder.integration,
          telemetryRun: recorder,
        });
      }

      it('runs the model step again with a durable context that the first step returned', async () => {
        vi.stubGlobal('AI_SDK_TELEMETRY_INTEGRATIONS', undefined);
        vi.mocked(doStreamStep)
          .mockResolvedValueOnce({
            aborted: true,
            deferred: true,
            telemetryContexts: [context],
          })
          .mockResolvedValueOnce(
            createMockDoStreamStepResult({
              toolCalls: [toolCall],
              finishReason: 'tool-calls',
            }),
          )
          .mockResolvedValueOnce(createMockDoStreamStepResult());
        const recorder = createRun();
        const iterator = createIterator(recorder);

        const first = await iterator.next();
        // The deferred step is not a step of the run.
        expect(first.done).toBe(false);
        expect(
          recorder.events.filter(({ type }) => type === 'onStepStart'),
        ).toHaveLength(1);
        expect(modelStepTelemetry(0)).toMatchObject({
          callId: recorder.callId,
          startEvent: recorder.events[0].event,
          stepNumber: 0,
        });
        expect(modelStepTelemetry(0)).not.toHaveProperty('contexts');
        expect(modelStepTelemetry(1)).toMatchObject({
          callId: recorder.callId,
          contexts: [context],
          stepNumber: 0,
        });
        expect(modelStepTelemetry(1)).not.toHaveProperty('startEvent');
        // Apart from the telemetry settings, both dispatches are the same.
        const [firstCall, secondCall] = vi.mocked(doStreamStep).mock.calls;
        expect({ ...secondCall[4], telemetry: undefined }).toEqual({
          ...firstCall[4],
          telemetry: undefined,
        });
        expect(secondCall.slice(0, 4)).toEqual(firstCall.slice(0, 4));
        expect(recorder.contexts).toEqual([context]);

        await iterator.next([toolResult]);
        expect(vi.mocked(doStreamStep)).toHaveBeenCalledTimes(3);
        expect(modelStepTelemetry(2)).toMatchObject({
          callId: recorder.callId,
          contexts: [context],
          stepNumber: 1,
        });
        expect(modelStepTelemetry(2)).not.toHaveProperty('startEvent');
      });

      it.each([
        ['no integration is registered', []],
        ['no integration has a durable context', [undefined]],
      ])(
        'sends the start event to the first model step only when %s',
        async (_name, contexts) => {
          vi.stubGlobal('AI_SDK_TELEMETRY_INTEGRATIONS', undefined);
          vi.mocked(doStreamStep)
            .mockResolvedValueOnce({
              ...createMockDoStreamStepResult({
                toolCalls: [toolCall],
                finishReason: 'tool-calls',
              }),
              telemetryContexts: contexts,
            })
            .mockResolvedValueOnce(createMockDoStreamStepResult());
          const recorder = createRun();
          const iterator = createIterator(recorder);

          await iterator.next();
          expect(modelStepTelemetry(0)).toMatchObject({
            startEvent: recorder.events[0].event,
          });
          await iterator.next([toolResult]);
          expect(vi.mocked(doStreamStep)).toHaveBeenCalledTimes(2);
          expect(modelStepTelemetry(1)).toMatchObject({ contexts });
          expect(modelStepTelemetry(1)).not.toHaveProperty('startEvent');
          expect(recorder.contexts).toEqual(contexts);
        },
      );

      it('marks the run when its first model step fails', async () => {
        vi.stubGlobal('AI_SDK_TELEMETRY_INTEGRATIONS', undefined);
        vi.mocked(doStreamStep).mockRejectedValue(new Error('rejected'));
        const recorder = createRun();
        expect(recorder.hasModelStepStarted).toBeUndefined();
        const iterator = createIterator(recorder, {});

        await expect(iterator.next()).rejects.toThrow('rejected');
        // The failed step called the model without a durable context, so the
        // report must not capture one.
        expect(recorder.contexts).toBeUndefined();
        expect(recorder.hasModelStepStarted).toBe(true);
      });

      it('accepts a model step result without contexts', async () => {
        vi.stubGlobal('AI_SDK_TELEMETRY_INTEGRATIONS', undefined);
        // A result persisted by a version that did not capture in the step.
        vi.mocked(doStreamStep).mockResolvedValue(
          createMockDoStreamStepResult(),
        );
        const recorder = createRun();
        const iterator = createIterator(recorder, {});

        await iterator.next();
        expect(recorder.contexts).toBeUndefined();
        expect(recorder.hasModelStepStarted).toBe(true);
      });
    });
  });

  describe('conversation prompt', () => {
    it('passes initial instructions and messages to prepareStep', async () => {
      vi.mocked(doStreamStep).mockResolvedValueOnce(
        createMockDoStreamStepResult(),
      );
      const initialMessages: ModelMessage[] = [
        { role: 'user', content: 'initial message' },
      ];
      const prepareStep = vi.fn(() => ({}));

      const iterator = modelCallIterator({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'initial message' }],
          },
        ],
        initialInstructions: 'initial instructions',
        initialMessages,
        tools: {},
        model: vi.fn() as any,
        prepareStep,
      });

      await iterator.next();

      expect(prepareStep).toHaveBeenCalledWith(
        expect.objectContaining({
          initialInstructions: 'initial instructions',
          initialMessages,
        }),
      );
    });

    it('preserves assistant text alongside tool calls for the next step', async () => {
      let capturedPrompt: LanguageModelV4Prompt | undefined;

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'testTool',
                input: { query: 'test' },
              },
            ],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
            rawOverrides: {
              content: [
                {
                  type: 'text',
                  text: 'I found the answer before calling the tool.',
                },
                { type: 'tool-call', toolCallIndex: 0 },
              ],
            },
          }),
        )
        .mockImplementationOnce(async prompt => {
          capturedPrompt = prompt;
          return createMockDoStreamStepResult();
        });

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          testTool: {
            description: 'A test tool',
            execute: async () => ({ result: 'success' }),
          },
        } as unknown as ToolSet,
        writable: createMockWritable(),
        model: vi.fn() as any,
      });

      await iterator.next();
      await iterator.next([
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'testTool',
          output: { type: 'text', value: '{"result":"success"}' },
        },
      ]);

      expect(capturedPrompt).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "test",
                "type": "text",
              },
            ],
            "role": "user",
          },
          {
            "content": [
              {
                "text": "I found the answer before calling the tool.",
                "type": "text",
              },
              {
                "input": {
                  "query": "test",
                },
                "toolCallId": "call-1",
                "toolName": "testTool",
                "type": "tool-call",
              },
            ],
            "role": "assistant",
          },
          {
            "content": [
              {
                "output": {
                  "type": "text",
                  "value": "{"result":"success"}",
                },
                "toolCallId": "call-1",
                "toolName": "testTool",
                "type": "tool-result",
              },
            ],
            "role": "tool",
          },
        ]
      `);
    });

    it('interleaves provider-executed results while keeping client results in a tool message', async () => {
      let capturedPrompt: LanguageModelV4Prompt | undefined;

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [
              {
                type: 'tool-call',
                toolCallId: 'provider-call',
                toolName: 'providerTool',
                input: { query: 'docs' },
                providerExecuted: true,
              },
              {
                type: 'tool-call',
                toolCallId: 'client-call',
                toolName: 'clientTool',
                input: { id: 1 },
              },
            ],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
            rawOverrides: {
              content: [
                { type: 'tool-call', toolCallIndex: 0 },
                { type: 'tool-call', toolCallIndex: 1 },
              ],
            },
          }),
        )
        .mockImplementationOnce(async prompt => {
          capturedPrompt = prompt;
          return createMockDoStreamStepResult();
        });

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {},
        model: vi.fn() as any,
      });

      await iterator.next();
      await iterator.next([
        {
          type: 'tool-result',
          toolCallId: 'provider-call',
          toolName: 'providerTool',
          output: {
            type: 'json',
            value: [{ toolName: 'clientTool' }],
          },
        },
        {
          type: 'tool-result',
          toolCallId: 'client-call',
          toolName: 'clientTool',
          output: { type: 'json', value: { result: 'success' } },
        },
      ]);

      expect(capturedPrompt).toEqual([
        {
          role: 'user',
          content: [{ type: 'text', text: 'test' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'provider-call',
              toolName: 'providerTool',
              input: { query: 'docs' },
              providerExecuted: true,
            },
            {
              type: 'tool-result',
              toolCallId: 'provider-call',
              toolName: 'providerTool',
              output: {
                type: 'json',
                value: [{ toolName: 'clientTool' }],
              },
            },
            {
              type: 'tool-call',
              toolCallId: 'client-call',
              toolName: 'clientTool',
              input: { id: 1 },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'client-call',
              toolName: 'clientTool',
              output: { type: 'json', value: { result: 'success' } },
            },
          ],
        },
      ]);
    });

    it('preserves generated files in the assistant message history', async () => {
      vi.mocked(doStreamStep).mockResolvedValueOnce(
        createMockDoStreamStepResult({
          rawOverrides: {
            content: [
              { type: 'text', text: 'Download the generated file.' },
              {
                type: 'file',
                data: 'ZmlsZS1jb250ZW50',
                mediaType: 'text/plain',
              },
            ],
          },
        }),
      );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {},
        model: vi.fn() as any,
      });

      const result = await iterator.next();
      const yielded = result.value as ModelCallIteratorYieldValue;

      expect(yielded.step?.files).toHaveLength(1);
      expect(yielded.step?.files[0]?.base64).toBe('ZmlsZS1jb250ZW50');
      expect(yielded.messages.at(-1)).toEqual({
        role: 'assistant',
        content: [
          { type: 'text', text: 'Download the generated file.' },
          {
            type: 'file',
            data: { type: 'data', data: 'ZmlsZS1jb250ZW50' },
            mediaType: 'text/plain',
          },
        ],
      });
    });

    it('preserves sources in step results without adding them to message history', async () => {
      const source = {
        type: 'source' as const,
        sourceType: 'url' as const,
        id: 'source-1',
        url: 'https://example.com/source',
        title: 'Example source',
      };
      vi.mocked(doStreamStep).mockResolvedValueOnce(
        createMockDoStreamStepResult({
          rawOverrides: {
            content: [{ type: 'text', text: 'Answer with a source.' }, source],
          },
        }),
      );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {},
        model: vi.fn() as any,
      });

      const result = await iterator.next();
      const yielded = result.value as ModelCallIteratorYieldValue;

      expect(yielded.step?.content).toContainEqual(source);
      expect(yielded.step?.sources).toEqual([source]);
      expect(yielded.messages.at(-1)).toEqual({
        role: 'assistant',
        content: [{ type: 'text', text: 'Answer with a source.' }],
      });
    });

    it('preserves file and text order in a subsequent tool-call turn', async () => {
      let capturedPrompt: LanguageModelV4Prompt | undefined;
      const toolCall: ParsedToolCall = {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'testTool',
        input: { query: 'test' },
      };

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [toolCall],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
            rawOverrides: {
              content: [
                {
                  type: 'file',
                  data: 'ZmlsZS1iZWZvcmUtdGV4dA==',
                  mediaType: 'text/plain',
                },
                { type: 'text', text: 'Use this file.' },
                { type: 'tool-call', toolCallIndex: 0 },
              ],
            },
          }),
        )
        .mockImplementationOnce(async prompt => {
          capturedPrompt = prompt;
          return createMockDoStreamStepResult();
        });

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          testTool: {
            description: 'A test tool',
            execute: async () => ({ result: 'success' }),
          },
        } as unknown as ToolSet,
        model: vi.fn() as any,
      });

      await iterator.next();
      await iterator.next([
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'testTool',
          output: { type: 'text', value: '{"result":"success"}' },
        },
      ]);

      expect(
        capturedPrompt?.find(message => message.role === 'assistant'),
      ).toEqual({
        role: 'assistant',
        content: [
          {
            type: 'file',
            data: { type: 'data', data: 'ZmlsZS1iZWZvcmUtdGV4dA==' },
            mediaType: 'text/plain',
          },
          { type: 'text', text: 'Use this file.' },
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'testTool',
            input: { query: 'test' },
          },
        ],
      });
    });

    it('omits empty text from file-bearing tool-call message history', async () => {
      let capturedPrompt: LanguageModelV4Prompt | undefined;
      const toolCall: ParsedToolCall = {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'testTool',
        input: { query: 'test' },
      };

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [toolCall],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
            rawOverrides: {
              content: [
                {
                  type: 'file',
                  data: 'ZmlsZS1jb250ZW50',
                  mediaType: 'text/plain',
                },
                { type: 'text', text: '' },
                { type: 'tool-call', toolCallIndex: 0 },
              ],
            },
          }),
        )
        .mockImplementationOnce(async prompt => {
          capturedPrompt = prompt;
          return createMockDoStreamStepResult();
        });

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          testTool: {
            description: 'A test tool',
            execute: async () => ({ result: 'success' }),
          },
        } as unknown as ToolSet,
        model: vi.fn() as any,
      });

      const firstResult = await iterator.next();
      const yielded = firstResult.value as ModelCallIteratorYieldValue;
      const expectedAssistantMessage: LanguageModelV4Prompt[number] = {
        role: 'assistant',
        content: [
          {
            type: 'file',
            data: { type: 'data', data: 'ZmlsZS1jb250ZW50' },
            mediaType: 'text/plain',
          },
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'testTool',
            input: { query: 'test' },
          },
        ],
      };

      expect(yielded.step?.content).toEqual([
        expect.objectContaining({ type: 'file' }),
        { type: 'text', text: '' },
        expect.objectContaining({
          type: 'tool-call',
          toolCallId: 'call-1',
        }),
      ]);
      expect(
        yielded.messages.find(message => message.role === 'assistant'),
      ).toEqual(expectedAssistantMessage);

      await iterator.next([
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'testTool',
          output: { type: 'text', value: '{"result":"success"}' },
        },
      ]);

      expect(
        capturedPrompt?.find(message => message.role === 'assistant'),
      ).toEqual(expectedAssistantMessage);
    });
  });

  describe('providerMetadata to providerOptions mapping', () => {
    it('preserves text provider metadata in assistant continuation messages', async () => {
      const providerMetadata = {
        openai: { itemId: 'message-1', phase: 'final_answer' },
      };

      vi.mocked(doStreamStep).mockResolvedValue(
        createMockDoStreamStepResult({
          rawOverrides: {
            content: [
              {
                type: 'text',
                text: 'An answer.',
                providerMetadata,
              },
            ],
          },
        }),
      );

      const prompt = [
        { role: 'user', content: [{ type: 'text', text: 'test' }] },
      ] satisfies LanguageModelV4Prompt;
      const iterator = modelCallIterator({
        prompt,
        tools: {},
        model: vi.fn() as any,
      });

      const stepResult = await iterator.next();
      expect(stepResult.done).toBe(false);
      expect(
        (stepResult.value as ModelCallIteratorYieldValue).step?.content,
      ).toEqual([
        {
          type: 'text',
          text: 'An answer.',
          providerMetadata,
        },
      ]);

      const finalResult = await iterator.next();
      expect(finalResult.done).toBe(true);
      expect(finalResult.value).toEqual([
        ...prompt,
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'An answer.',
              providerOptions: providerMetadata,
            },
          ],
        },
      ]);
    });

    it('replays reasoning and provider metadata with tool calls in emission order', async () => {
      const providerMetadata = {
        anthropic: { signature: 'reasoning-signature' },
        openai: { reasoningEncryptedContent: 'encrypted-reasoning' },
      };
      let capturedPrompt: LanguageModelV4Prompt | undefined;
      const toolCall: LanguageModelV4ToolCall = {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'testTool',
        input: '{"query":"test"}',
        providerMetadata: {
          openai: {
            itemId: 'function-call-item',
            reasoningEncryptedContent: 'encrypted-reasoning',
          },
        },
      };

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [toolCall],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
            rawOverrides: {
              content: [
                { type: 'reasoning', reasoningIndex: 0 },
                { type: 'text', text: 'I will inspect the configuration.' },
                { type: 'tool-call', toolCallIndex: 0 },
              ],
              reasoning: [
                {
                  text: 'Inspect the configuration first.',
                  providerMetadata,
                },
              ],
            },
          }),
        )
        .mockImplementationOnce(
          async (prompt, _modelInit, _writable, _tools, _options) => {
            capturedPrompt = prompt;
            return createMockDoStreamStepResult();
          },
        );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          testTool: {
            description: 'A test tool',
            execute: async () => ({ result: 'success' }),
          },
        } as unknown as ToolSet,
        writable: createMockWritable(),
        model: vi.fn() as any,
      });

      const firstResult = await iterator.next();
      const firstValue = firstResult.value as ModelCallIteratorYieldValue;

      expect(firstValue.step?.reasoning).toEqual([
        {
          type: 'reasoning',
          text: 'Inspect the configuration first.',
          providerMetadata,
        },
      ]);

      await iterator.next([
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'testTool',
          output: { type: 'text', value: '{"result":"success"}' },
        },
      ]);

      expect(
        capturedPrompt?.find(message => message.role === 'assistant'),
      ).toEqual({
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'Inspect the configuration first.',
            providerOptions: providerMetadata,
          },
          { type: 'text', text: 'I will inspect the configuration.' },
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'testTool',
            input: '{"query":"test"}',
            providerOptions: {
              openai: {
                itemId: 'function-call-item',
                reasoningEncryptedContent: 'encrypted-reasoning',
              },
            },
          },
        ],
      });
    });

    it('should preserve providerMetadata as providerOptions in tool-call messages', async () => {
      const mockWritable = createMockWritable();
      const mockModel = vi.fn();

      // Capture the conversation prompt passed to subsequent doStreamStep calls
      let capturedPrompt: LanguageModelV4Prompt | undefined;

      const toolCallWithMetadata: LanguageModelV4ToolCall = {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'testTool',
        input: '{"query":"test"}',
        providerMetadata: {
          google: {
            thoughtSignature: 'sig_abc123_test_signature',
          },
        },
      };

      // First call returns tool-calls with providerMetadata
      // Second call (after tool results) should receive the updated prompt
      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [toolCallWithMetadata],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
          }),
        )
        .mockImplementationOnce(
          async (prompt, _modelInit, _writable, _tools, _options) => {
            // Capture the prompt on the second call to verify providerOptions
            capturedPrompt = prompt;
            return createMockDoStreamStepResult();
          },
        );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          testTool: {
            description: 'A test tool',
            execute: async () => ({ result: 'success' }),
          },
        } as unknown as ToolSet,
        writable: mockWritable,
        model: mockModel as any,
      });

      // First iteration - get tool calls
      const firstResult = await iterator.next();
      expect(firstResult.done).toBe(false);
      const firstValue = firstResult.value as ModelCallIteratorYieldValue;
      expect(firstValue.toolCalls).toHaveLength(1);

      // Provide tool results and continue
      const toolResults: LanguageModelV4ToolResultPart[] = [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'testTool',
          output: { type: 'text', value: '{"result":"success"}' },
        },
      ];

      // Second iteration - should trigger second doStreamStep call
      await iterator.next(toolResults);

      // Verify the captured prompt contains providerOptions
      expect(capturedPrompt).toBeDefined();

      // Find the assistant message with tool calls
      const assistantMessage = capturedPrompt?.find(
        msg => msg.role === 'assistant',
      );
      expect(assistantMessage).toBeDefined();

      // Verify the tool-call part has providerOptions mapped from providerMetadata
      const toolCallPart = (assistantMessage?.content as any[])?.find(
        part => part.type === 'tool-call',
      );
      expect(toolCallPart).toBeDefined();
      expect(toolCallPart.providerOptions).toEqual({
        google: {
          thoughtSignature: 'sig_abc123_test_signature',
        },
      });
    });

    it('should not add providerOptions when providerMetadata is undefined', async () => {
      const mockWritable = createMockWritable();
      const mockModel = vi.fn();

      let capturedPrompt: LanguageModelV4Prompt | undefined;

      const toolCallWithoutMetadata: LanguageModelV4ToolCall = {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'testTool',
        input: '{"query":"test"}',
        // No providerMetadata
      };

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [toolCallWithoutMetadata],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
          }),
        )
        .mockImplementationOnce(
          async (prompt, _modelInit, _writable, _tools, _options) => {
            capturedPrompt = prompt;
            return createMockDoStreamStepResult();
          },
        );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          testTool: {
            description: 'A test tool',
            execute: async () => ({ result: 'success' }),
          },
        } as unknown as ToolSet,
        writable: mockWritable,
        model: mockModel as any,
      });

      const firstResult = await iterator.next();
      expect(firstResult.done).toBe(false);

      const toolResults: LanguageModelV4ToolResultPart[] = [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'testTool',
          output: { type: 'text', value: '{"result":"success"}' },
        },
      ];

      await iterator.next(toolResults);

      const assistantMessage = capturedPrompt?.find(
        msg => msg.role === 'assistant',
      );
      const toolCallPart = (assistantMessage?.content as any[])?.find(
        part => part.type === 'tool-call',
      );

      expect(toolCallPart).toBeDefined();
      expect(toolCallPart.providerOptions).toBeUndefined();
    });

    it('should preserve providerMetadata for multiple parallel tool calls', async () => {
      const mockWritable = createMockWritable();
      const mockModel = vi.fn();

      let capturedPrompt: LanguageModelV4Prompt | undefined;

      const toolCalls: LanguageModelV4ToolCall[] = [
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'weatherTool',
          input: '{"city":"NYC"}',
          providerMetadata: {
            google: { thoughtSignature: 'sig_weather_123' },
          },
        },
        {
          type: 'tool-call',
          toolCallId: 'call-2',
          toolName: 'newsTool',
          input: '{"topic":"tech"}',
          providerMetadata: {
            google: { thoughtSignature: 'sig_news_456' },
          },
        },
      ];

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls,
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
          }),
        )
        .mockImplementationOnce(
          async (prompt, _modelInit, _writable, _tools, _options) => {
            capturedPrompt = prompt;
            return createMockDoStreamStepResult();
          },
        );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          weatherTool: {
            description: 'Weather tool',
            execute: async () => ({ temp: 72 }),
          },
          newsTool: {
            description: 'News tool',
            execute: async () => ({ headlines: [] }),
          },
        } as unknown as ToolSet,
        writable: mockWritable,
        model: mockModel as any,
      });

      const firstResult = await iterator.next();
      expect(firstResult.done).toBe(false);
      const firstValue = firstResult.value as ModelCallIteratorYieldValue;
      expect(firstValue.toolCalls).toHaveLength(2);

      const toolResults: LanguageModelV4ToolResultPart[] = [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'weatherTool',
          output: { type: 'text', value: '{"temp":72}' },
        },
        {
          type: 'tool-result',
          toolCallId: 'call-2',
          toolName: 'newsTool',
          output: { type: 'text', value: '{"headlines":[]}' },
        },
      ];

      await iterator.next(toolResults);

      const assistantMessage = capturedPrompt?.find(
        msg => msg.role === 'assistant',
      );
      const toolCallParts = (assistantMessage?.content as any[])?.filter(
        part => part.type === 'tool-call',
      );

      expect(toolCallParts).toHaveLength(2);

      // Verify each tool call has its own providerOptions
      const weatherToolCall = toolCallParts?.find(
        part => part.toolName === 'weatherTool',
      );
      expect(weatherToolCall?.providerOptions).toEqual({
        google: { thoughtSignature: 'sig_weather_123' },
      });

      const newsToolCall = toolCallParts?.find(
        part => part.toolName === 'newsTool',
      );
      expect(newsToolCall?.providerOptions).toEqual({
        google: { thoughtSignature: 'sig_news_456' },
      });
    });

    it('should handle mixed tool calls with and without providerMetadata', async () => {
      const mockWritable = createMockWritable();
      const mockModel = vi.fn();

      let capturedPrompt: LanguageModelV4Prompt | undefined;

      const toolCalls: LanguageModelV4ToolCall[] = [
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'toolWithMeta',
          input: '{}',
          providerMetadata: {
            vertex: { thoughtSignature: 'sig_vertex_789' },
          },
        },
        {
          type: 'tool-call',
          toolCallId: 'call-2',
          toolName: 'toolWithoutMeta',
          input: '{}',
          // No providerMetadata
        },
      ];

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls,
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
          }),
        )
        .mockImplementationOnce(
          async (prompt, _modelInit, _writable, _tools, _options) => {
            capturedPrompt = prompt;
            return createMockDoStreamStepResult();
          },
        );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          toolWithMeta: {
            description: 'Tool with metadata',
            execute: async () => ({ ok: true }),
          },
          toolWithoutMeta: {
            description: 'Tool without metadata',
            execute: async () => ({ ok: true }),
          },
        } as unknown as ToolSet,
        writable: mockWritable,
        model: mockModel as any,
      });

      await iterator.next();

      const toolResults: LanguageModelV4ToolResultPart[] = [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'toolWithMeta',
          output: { type: 'text', value: '{"ok":true}' },
        },
        {
          type: 'tool-result',
          toolCallId: 'call-2',
          toolName: 'toolWithoutMeta',
          output: { type: 'text', value: '{"ok":true}' },
        },
      ];

      await iterator.next(toolResults);

      const assistantMessage = capturedPrompt?.find(
        msg => msg.role === 'assistant',
      );
      const toolCallParts = (assistantMessage?.content as any[])?.filter(
        part => part.type === 'tool-call',
      );

      const toolWithMeta = toolCallParts?.find(
        part => part.toolName === 'toolWithMeta',
      );
      expect(toolWithMeta?.providerOptions).toEqual({
        vertex: { thoughtSignature: 'sig_vertex_789' },
      });

      const toolWithoutMeta = toolCallParts?.find(
        part => part.toolName === 'toolWithoutMeta',
      );
      expect(toolWithoutMeta?.providerOptions).toBeUndefined();
    });

    it('preserves OpenAI itemId in tool-call provider metadata', async () => {
      const mockWritable = createMockWritable();
      const mockModel = vi.fn();

      let capturedPrompt: LanguageModelV4Prompt | undefined;

      const toolCallWithOpenAIMetadata: LanguageModelV4ToolCall = {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'testTool',
        input: '{"query":"test"}',
        providerMetadata: {
          openai: {
            itemId: 'fc_0402bf2d292dd7ed00697a35fb10e0819ab0098545c4d0d7f5',
          },
        },
      };

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [toolCallWithOpenAIMetadata],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
          }),
        )
        .mockImplementationOnce(
          async (prompt, _modelInit, _writable, _tools, _options) => {
            capturedPrompt = prompt;
            return createMockDoStreamStepResult();
          },
        );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          testTool: {
            description: 'A test tool',
            execute: async () => ({ result: 'success' }),
          },
        } as unknown as ToolSet,
        writable: mockWritable,
        model: mockModel as any,
      });

      await iterator.next();

      const toolResults: LanguageModelV4ToolResultPart[] = [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'testTool',
          output: { type: 'text', value: '{"result":"success"}' },
        },
      ];

      await iterator.next(toolResults);

      const assistantMessage = capturedPrompt?.find(
        msg => msg.role === 'assistant',
      );
      const toolCallPart = (assistantMessage?.content as any[])?.find(
        part => part.type === 'tool-call',
      );

      expect(toolCallPart).toBeDefined();
      expect(toolCallPart.providerOptions).toEqual({
        openai: {
          itemId: 'fc_0402bf2d292dd7ed00697a35fb10e0819ab0098545c4d0d7f5',
        },
      });
    });

    it('preserves all OpenAI tool-call provider metadata fields', async () => {
      const mockWritable = createMockWritable();
      const mockModel = vi.fn();

      let capturedPrompt: LanguageModelV4Prompt | undefined;

      const toolCallWithMixedOpenAIMetadata: LanguageModelV4ToolCall = {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'testTool',
        input: '{"query":"test"}',
        providerMetadata: {
          openai: {
            itemId: 'fc_0402bf2d292dd7ed00697a35fb10e0819ab0098545c4d0d7f5',
            someOtherField: 'should-be-preserved',
          },
        },
      };

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [toolCallWithMixedOpenAIMetadata],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
          }),
        )
        .mockImplementationOnce(
          async (prompt, _modelInit, _writable, _tools, _options) => {
            capturedPrompt = prompt;
            return createMockDoStreamStepResult();
          },
        );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          testTool: {
            description: 'A test tool',
            execute: async () => ({ result: 'success' }),
          },
        } as unknown as ToolSet,
        writable: mockWritable,
        model: mockModel as any,
      });

      await iterator.next();

      const toolResults: LanguageModelV4ToolResultPart[] = [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'testTool',
          output: { type: 'text', value: '{"result":"success"}' },
        },
      ];

      await iterator.next(toolResults);

      const assistantMessage = capturedPrompt?.find(
        msg => msg.role === 'assistant',
      );
      const toolCallPart = (assistantMessage?.content as any[])?.find(
        part => part.type === 'tool-call',
      );

      expect(toolCallPart).toBeDefined();
      expect(toolCallPart.providerOptions).toEqual({
        openai: {
          itemId: 'fc_0402bf2d292dd7ed00697a35fb10e0819ab0098545c4d0d7f5',
          someOtherField: 'should-be-preserved',
        },
      });
    });

    it('preserves mixed provider metadata on tool calls', async () => {
      const mockWritable = createMockWritable();
      const mockModel = vi.fn();

      let capturedPrompt: LanguageModelV4Prompt | undefined;

      const toolCallWithMixedProviders: LanguageModelV4ToolCall = {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'testTool',
        input: '{"query":"test"}',
        providerMetadata: {
          google: {
            thoughtSignature: 'sig_gemini_preserved',
          },
          openai: {
            itemId: 'fc_should_be_preserved',
          },
        },
      };

      vi.mocked(doStreamStep)
        .mockResolvedValueOnce(
          createMockDoStreamStepResult({
            toolCalls: [toolCallWithMixedProviders],
            finishReason: 'tool-calls',
            finishRaw: 'tool_calls',
          }),
        )
        .mockImplementationOnce(
          async (prompt, _modelInit, _writable, _tools, _options) => {
            capturedPrompt = prompt;
            return createMockDoStreamStepResult();
          },
        );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {
          testTool: {
            description: 'A test tool',
            execute: async () => ({ result: 'success' }),
          },
        } as unknown as ToolSet,
        writable: mockWritable,
        model: mockModel as any,
      });

      await iterator.next();

      const toolResults: LanguageModelV4ToolResultPart[] = [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'testTool',
          output: { type: 'text', value: '{"result":"success"}' },
        },
      ];

      await iterator.next(toolResults);

      const assistantMessage = capturedPrompt?.find(
        msg => msg.role === 'assistant',
      );
      const toolCallPart = (assistantMessage?.content as any[])?.find(
        part => part.type === 'tool-call',
      );

      expect(toolCallPart).toBeDefined();
      expect(toolCallPart.providerOptions).toEqual({
        google: {
          thoughtSignature: 'sig_gemini_preserved',
        },
        openai: {
          itemId: 'fc_should_be_preserved',
        },
      });
    });
  });

  describe('runtimeContext and toolsContext', () => {
    it('applies current contexts to the reconstructed step and yield value', async () => {
      const runtimeContext = { tenantId: 'tenant_123' };
      const toolsContext = { weather: { unit: 'celsius' } };

      vi.mocked(doStreamStep).mockResolvedValueOnce(
        createMockDoStreamStepResult({ finishReason: 'stop' }),
      );

      const iterator = modelCallIterator({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        tools: {},
        writable: createMockWritable(),
        model: vi.fn() as any,
        runtimeContext,
        toolsContext,
      });

      const result = await iterator.next();
      const yielded = result.value as ModelCallIteratorYieldValue;

      // Contexts are no longer serialized across the step boundary; the
      // iterator applies them when it reconstructs the StepResult outside.
      expect(doStreamStep).toHaveBeenCalledWith(
        expect.any(Array),
        expect.any(Function),
        expect.any(WritableStream),
        expect.any(Object),
        expect.not.objectContaining({ runtimeContext }),
      );
      expect(yielded).toMatchObject({
        runtimeContext,
        toolsContext,
      });
      expect(yielded.step).toMatchObject({
        stepNumber: 0,
        runtimeContext,
        toolsContext,
      });
    });
  });
});

describe('modelCallIterator custom parts', () => {
  it('carries custom parts into the step content and the conversation in stream mode', async () => {
    const providerMetadata = {
      openai: { type: 'compaction', itemId: 'cmp_synthetic', encryptedContent: 'enc-payload' },
    };
    const customPart = {
      type: 'custom' as const,
      kind: 'openai.compaction',
      providerMetadata,
    };

    vi.mocked(doStreamStep).mockResolvedValue(
      createMockDoStreamStepResult({
        finishReason: 'tool-calls',
        toolCalls: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'search',
            input: { query: 'docs' },
          },
        ],
        rawOverrides: { content: [customPart] } as any,
      }),
    );

    const iterator = modelCallIterator({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'search' }] },
      ] as any,
      tools: {
        search: {
          inputSchema: jsonSchema({
            type: 'object',
            properties: { query: { type: 'string' } },
          }),
        },
      } as any,
      model: vi.fn() as any,
    });

    const result = await iterator.next();

    const step = (result.value as any).step;
    expect(step.content).toContainEqual(customPart);

    const messages = (result.value as any).messages;
    const assistant = messages.find(
      (message: any) => message.role === 'assistant',
    );
    expect(assistant.content).toContainEqual({
      type: 'custom',
      kind: 'openai.compaction',
      providerOptions: providerMetadata,
    });
  });
});
