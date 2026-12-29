import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3FunctionTool,
  LanguageModelV3Prompt,
  LanguageModelV3ProviderTool,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
  SharedV3ProviderMetadata,
  SharedV3Warning,
} from '@ai-sdk/provider';
import {
  delay,
  DelayedPromise,
  dynamicTool,
  jsonSchema,
  tool,
  type ModelMessage,
  type Tool,
  type ToolExecuteFunction,
} from '@ai-sdk/provider-utils';
import {
  convertArrayToReadableStream,
  convertAsyncIterableToArray,
  convertReadableStreamToArray,
  convertResponseStreamToArray,
  mockId,
} from '@ai-sdk/provider-utils/test';
import assert from 'node:assert';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  vitest,
} from 'vitest';
import { z } from 'zod/v4';
import { Output } from '..';
import * as logWarningsModule from '../logger/log-warnings';
import { MockLanguageModelV3 } from '../test/mock-language-model-v3';
import { createMockServerResponse } from '../test/mock-server-response';
import { MockTracer } from '../test/mock-tracer';
import { mockValues } from '../test/mock-values';
import {
  asLanguageModelUsage,
  createNullLanguageModelUsage,
} from '../types/usage';
import { readUIMessageStream } from '../ui-message-stream/read-ui-message-stream';
import { convertToModelMessages } from '../ui/convert-to-model-messages';
import type { UIMessage } from '../ui/ui-messages';
import { validateUIMessages } from '../ui/validate-ui-messages';
import type { StepResult } from './step-result';
import { isLoopFinished, stepCountIs } from './stop-condition';
import {
  streamText,
  type StreamTextOnFinishCallback,
  type StreamTextOnStartCallback,
  type StreamTextOnStepStartCallback,
  type StreamTextOnToolCallFinishCallback,
  type StreamTextOnToolCallStartCallback,
} from './stream-text';
import type { StreamTextResult, TextStreamPart } from './stream-text-result';
import { verifyToolApprovalSignature } from './tool-approval-signature';
import type { ToolSet } from './tool-set';

const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const nodeVersionIs24_15 =
  nodeMajor > 24 || (nodeMajor === 24 && nodeMinor >= 15);

const defaultSettings = () =>
  ({
    prompt: 'prompt',
    experimental_generateMessageId: mockId({ prefix: 'msg' }),
    _internal: {
      generateId: mockId({ prefix: 'id' }),
    },
    onError: () => {},
  }) as const;

type ObjectPrototypeState = {
  providerMetadata?: unknown;
  text?: unknown;
};

function clearObjectPrototypeState() {
  const objectPrototype = Object.prototype as ObjectPrototypeState;
  delete objectPrototype.providerMetadata;
  delete objectPrototype.text;
}

function trackAbortListeners(signal: AbortSignal) {
  const activeAbortListeners = new Set<EventListenerOrEventListenerObject>();
  const originalAddEventListener = signal.addEventListener.bind(signal);
  const originalRemoveEventListener = signal.removeEventListener.bind(signal);

  signal.addEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (type === 'abort') {
      activeAbortListeners.add(listener);
    }
    originalAddEventListener(type, listener, options);
  }) as AbortSignal['addEventListener'];
  signal.removeEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ) => {
    if (type === 'abort') {
      activeAbortListeners.delete(listener);
    }
    originalRemoveEventListener(type, listener, options);
  }) as AbortSignal['removeEventListener'];

  return activeAbortListeners;
}

const testUsage: LanguageModelV3Usage = {
  inputTokens: {
    total: 3,
    noCache: 3,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: {
    total: 10,
    text: 10,
    reasoning: undefined,
  },
};

const testUsage2: LanguageModelV3Usage = {
  inputTokens: {
    total: 3,
    noCache: 3,
    cacheRead: 0,
    cacheWrite: 0,
  },
  outputTokens: {
    total: 10,
    text: 10,
    reasoning: 10,
  },
};

function createTestModel({
  warnings = [],
  stream = convertArrayToReadableStream([
    {
      type: 'stream-start',
      warnings,
    },
    {
      type: 'response-metadata',
      id: 'id-0',
      modelId: 'mock-model-id',
      timestamp: new Date(0),
    },
    { type: 'text-start', id: '1' },
    { type: 'text-delta', id: '1', delta: 'Hello' },
    { type: 'text-delta', id: '1', delta: ', ' },
    { type: 'text-delta', id: '1', delta: `world!` },
    { type: 'text-end', id: '1' },
    {
      type: 'finish',
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: testUsage,
      providerMetadata: {
        testProvider: { testKey: 'testValue' },
      },
    },
  ]),
  request = undefined,
  response = undefined,
}: {
  stream?: ReadableStream<LanguageModelV3StreamPart>;
  request?: { body: string };
  response?: { headers: Record<string, string> };
  warnings?: SharedV3Warning[];
} = {}): LanguageModelV3 {
  return new MockLanguageModelV3({
    doStream: async () => ({ stream, request, response, warnings }),
  });
}

const modelWithSources = new MockLanguageModelV3({
  doStream: async () => ({
    stream: convertArrayToReadableStream([
      {
        type: 'source',
        sourceType: 'url',
        id: '123',
        url: 'https://example.com',
        title: 'Example',
        providerMetadata: { provider: { custom: 'value' } },
      },
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'Hello!' },
      { type: 'text-end', id: '1' },
      {
        type: 'source',
        sourceType: 'url',
        id: '456',
        url: 'https://example.com/2',
        title: 'Example 2',
        providerMetadata: { provider: { custom: 'value2' } },
      },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: testUsage,
      },
    ]),
  }),
});

const modelWithDocumentSources = new MockLanguageModelV3({
  doStream: async () => ({
    stream: convertArrayToReadableStream([
      {
        type: 'source',
        sourceType: 'document',
        id: 'doc-123',
        mediaType: 'application/pdf',
        title: 'Document Example',
        filename: 'example.pdf',
        providerMetadata: { provider: { custom: 'doc-value' } },
      },
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'Hello from document!' },
      { type: 'text-end', id: '1' },
      {
        type: 'source',
        sourceType: 'document',
        id: 'doc-456',
        mediaType: 'text/plain',
        title: 'Text Document',
        providerMetadata: { provider: { custom: 'doc-value2' } },
      },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: testUsage,
      },
    ]),
  }),
});

const modelWithFiles = new MockLanguageModelV3({
  doStream: async () => ({
    stream: convertArrayToReadableStream([
      {
        type: 'file',
        data: 'Hello World',
        mediaType: 'text/plain',
      },
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'Hello!' },
      { type: 'text-end', id: '1' },
      {
        type: 'file',
        data: 'QkFVRw==',
        mediaType: 'image/jpeg',
      },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: testUsage,
      },
    ]),
  }),
});

const modelWithFilesAndProviderMetadata = new MockLanguageModelV3({
  doStream: async () => ({
    stream: convertArrayToReadableStream([
      {
        type: 'file',
        data: 'Hello World',
        mediaType: 'text/plain',
        providerMetadata: {
          testProvider: { signature: 'sig-1' },
        },
      },
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'Hello!' },
      { type: 'text-end', id: '1' },
      {
        type: 'file',
        data: 'QkFVRw==',
        mediaType: 'image/jpeg',
      },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: testUsage,
      },
    ]),
  }),
});

const modelWithReasoning = new MockLanguageModelV3({
  doStream: async () => ({
    stream: convertArrayToReadableStream([
      {
        type: 'response-metadata',
        id: 'id-0',
        modelId: 'mock-model-id',
        timestamp: new Date(0),
      },
      { type: 'reasoning-start', id: '1' },
      {
        type: 'reasoning-delta',
        id: '1',
        delta: 'I will open the conversation',
      },
      {
        type: 'reasoning-delta',
        id: '1',
        delta: ' with witty banter.',
      },
      {
        type: 'reasoning-delta',
        id: '1',
        delta: '',
        providerMetadata: {
          testProvider: { signature: '1234567890' },
        } as SharedV3ProviderMetadata,
      },
      { type: 'reasoning-end', id: '1' },
      {
        type: 'reasoning-start',
        id: '2',
        providerMetadata: {
          testProvider: { redactedData: 'redacted-reasoning-data' },
        },
      },
      { type: 'reasoning-end', id: '2' },
      { type: 'reasoning-start', id: '3' },
      {
        type: 'reasoning-delta',
        id: '3',
        delta: ' Once the user has relaxed,',
      },
      {
        type: 'reasoning-delta',
        id: '3',
        delta: ' I will pry for valuable information.',
      },
      {
        type: 'reasoning-end',
        id: '3',
        providerMetadata: {
          testProvider: { signature: '1234567890' },
        } as SharedV3ProviderMetadata,
      },
      {
        type: 'reasoning-start',
        id: '4',
        providerMetadata: {
          testProvider: { signature: '1234567890' },
        } as SharedV3ProviderMetadata,
      },
      {
        type: 'reasoning-delta',
        id: '4',
        delta: ' I need to think about',
      },
      {
        type: 'reasoning-delta',
        id: '4',
        delta: ' this problem carefully.',
      },
      {
        type: 'reasoning-start',
        id: '5',
        providerMetadata: {
          testProvider: { signature: '1234567890' },
        } as SharedV3ProviderMetadata,
      },
      {
        type: 'reasoning-delta',
        id: '5',
        delta: ' The best solution',
      },
      {
        type: 'reasoning-delta',
        id: '5',
        delta: ' requires careful',
      },
      {
        type: 'reasoning-delta',
        id: '5',
        delta: ' consideration of all factors.',
      },
      {
        type: 'reasoning-end',
        id: '4',
        providerMetadata: {
          testProvider: { signature: '0987654321' },
        } as SharedV3ProviderMetadata,
      },
      {
        type: 'reasoning-end',
        id: '5',
        providerMetadata: {
          testProvider: { signature: '0987654321' },
        } as SharedV3ProviderMetadata,
      },
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'Hi' },
      { type: 'text-delta', id: '1', delta: ' there!' },
      {
        type: 'text-end',
        id: '1',
        providerMetadata: {
          testProvider: { signature: '0987654321' },
        } as SharedV3ProviderMetadata,
      },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: testUsage,
      },
    ]),
  }),
});

describe('streamText', () => {
  let logWarningsSpy: ReturnType<typeof vitest.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(0));
    logWarningsSpy = vitest
      .spyOn(logWarningsModule, 'logWarnings')
      .mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    logWarningsSpy.mockRestore();
  });

  it('should reject calls to inactive tools without executing them', async () => {
    const execute = vi.fn(async () => 'result');
    let providerToolCount: number | undefined;

    const result = streamText({
      model: new MockLanguageModelV3({
        doStream: async ({ tools }) => {
          providerToolCount = tools?.length;

          return {
            stream: convertArrayToReadableStream([
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'weather',
                input: JSON.stringify({ location: 'Basel' }),
              },
              {
                type: 'finish',
                finishReason: {
                  unified: 'tool-calls' as const,
                  raw: 'tool-calls',
                },
                usage: testUsage,
              },
            ]),
          };
        },
      }),
      tools: {
        weather: tool({
          inputSchema: z.object({ location: z.string() }),
          execute,
        }),
      },
      prompt: 'test-input',
      activeTools: [],
    });

    await result.consumeStream();

    const [toolCall] = await result.toolCalls;

    expect({
      executeCallCount: execute.mock.calls.length,
      providerToolCount,
      toolCall: {
        type: toolCall.type,
        toolName: toolCall.toolName,
        invalid: toolCall.invalid,
        error: toolCall.invalid ? toolCall.error : undefined,
      },
      toolResults: await result.toolResults,
    }).toMatchInlineSnapshot(`
      {
        "executeCallCount": 0,
        "providerToolCount": 0,
        "toolCall": {
          "error": [AI_NoSuchToolError: Model tried to call unavailable tool 'weather'. Available tools: .],
          "invalid": true,
          "toolName": "weather",
          "type": "tool-call",
        },
        "toolResults": [],
      }
    `);
  });

  it('should apply prepareStep activeTools to tool execution', async () => {
    const execute = vi.fn(async () => 'result');
    const providerToolCounts: Array<number | undefined> = [];
    let modelCallCount = 0;

    const result = streamText({
      model: new MockLanguageModelV3({
        doStream: async ({ tools }) => {
          providerToolCounts.push(tools?.length);
          modelCallCount++;

          return {
            stream: convertArrayToReadableStream([
              {
                type: 'tool-call',
                toolCallId: `call-${modelCallCount}`,
                toolName: 'weather',
                input: JSON.stringify({ location: 'Basel' }),
              },
              {
                type: 'finish',
                finishReason: {
                  unified: 'tool-calls' as const,
                  raw: 'tool-calls',
                },
                usage: testUsage,
              },
            ]),
          };
        },
      }),
      tools: {
        weather: tool({
          inputSchema: z.object({ location: z.string() }),
          execute,
        }),
      },
      prompt: 'test-input',
      prepareStep: ({ stepNumber }) =>
        stepNumber === 1 ? { activeTools: [] } : undefined,
      stopWhen: stepCountIs(2),
    });

    await result.consumeStream();
    const steps = await result.steps;
    const [secondStepToolCall] = steps[1].toolCalls;

    expect({
      executeCallCount: execute.mock.calls.length,
      providerToolCounts,
      firstStepToolResults: steps[0].toolResults,
      secondStepToolCall: {
        type: secondStepToolCall.type,
        toolName: secondStepToolCall.toolName,
        invalid: secondStepToolCall.invalid,
        error: secondStepToolCall.invalid
          ? secondStepToolCall.error
          : undefined,
      },
      secondStepToolResults: steps[1].toolResults,
    }).toMatchInlineSnapshot(`
      {
        "executeCallCount": 1,
        "firstStepToolResults": [
          {
            "dynamic": false,
            "input": {
              "location": "Basel",
            },
            "output": "result",
            "toolCallId": "call-1",
            "toolName": "weather",
            "type": "tool-result",
          },
        ],
        "providerToolCounts": [
          1,
          0,
        ],
        "secondStepToolCall": {
          "error": [AI_NoSuchToolError: Model tried to call unavailable tool 'weather'. Available tools: .],
          "invalid": true,
          "toolName": "weather",
          "type": "tool-call",
        },
        "secondStepToolResults": [],
      }
    `);
  });

  describe('result.textStream', () => {
    it('should send text deltas', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ prompt }) => {
            expect(prompt).toStrictEqual([
              {
                role: 'user',
                content: [{ type: 'text', text: 'test-input' }],
                providerOptions: undefined,
              },
            ]);

            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-delta', id: '1', delta: ', ' },
                { type: 'text-delta', id: '1', delta: `world!` },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
      });

      expect(
        await convertAsyncIterableToArray(result.textStream),
      ).toStrictEqual(['Hello', ', ', 'world!']);
    });

    it('should filter out empty text deltas', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: '' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-delta', id: '1', delta: '' },
            { type: 'text-delta', id: '1', delta: ', ' },
            { type: 'text-delta', id: '1', delta: '' },
            { type: 'text-delta', id: '1', delta: 'world!' },
            { type: 'text-delta', id: '1', delta: '' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
      });

      expect(
        await convertAsyncIterableToArray(result.textStream),
      ).toMatchSnapshot();
    });

    it('should not include reasoning content in textStream', async () => {
      const result = streamText({
        model: modelWithReasoning,
        ...defaultSettings(),
      });

      expect(
        await convertAsyncIterableToArray(result.textStream),
      ).toMatchSnapshot();
    });
  });

  describe('result.fullStream', () => {
    it('should send text deltas', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ prompt }) => {
            expect(prompt).toStrictEqual([
              {
                role: 'user',
                content: [{ type: 'text', text: 'test-input' }],
                providerOptions: undefined,
              },
            ]);

            return {
              stream: convertArrayToReadableStream([
                {
                  type: 'response-metadata',
                  id: 'response-id',
                  modelId: 'response-model-id',
                  timestamp: new Date(5000),
                },
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-delta', id: '1', delta: ', ' },
                { type: 'text-delta', id: '1', delta: `world!` },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
      });

      expect(await convertAsyncIterableToArray(result.fullStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "request": {},
              "type": "start-step",
              "warnings": [],
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "Hello",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": ", ",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "world!",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "finishReason": "stop",
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "response": {
                "headers": undefined,
                "id": "response-id",
                "modelId": "response-model-id",
                "timestamp": 1970-01-01T00:00:05.000Z,
              },
              "type": "finish-step",
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
            },
            {
              "finishReason": "stop",
              "rawFinishReason": "stop",
              "totalUsage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "type": "finish",
            },
          ]
        `);
    });

    it('should preserve provider metadata from empty text deltas', async () => {
      const providerMetadata = {
        testProvider: { signature: 'test-signature' },
      };
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            {
              type: 'text-delta',
              id: '1',
              delta: '',
              providerMetadata,
            },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
      });

      expect(
        await convertAsyncIterableToArray(result.fullStream),
      ).toContainEqual({
        type: 'text-delta',
        id: '1',
        text: '',
        providerMetadata,
      });
      expect((await result.steps)[0].content).toContainEqual({
        type: 'text',
        text: 'Hello',
        providerMetadata,
      });
    });

    it('should send reasoning deltas', async () => {
      const result = streamText({
        model: modelWithReasoning,
        ...defaultSettings(),
      });

      expect(await convertAsyncIterableToArray(result.fullStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "request": {},
              "type": "start-step",
              "warnings": [],
            },
            {
              "id": "1",
              "type": "reasoning-start",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "I will open the conversation",
              "type": "reasoning-delta",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": " with witty banter.",
              "type": "reasoning-delta",
            },
            {
              "id": "1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1234567890",
                },
              },
              "text": "",
              "type": "reasoning-delta",
            },
            {
              "id": "1",
              "type": "reasoning-end",
            },
            {
              "id": "2",
              "providerMetadata": {
                "testProvider": {
                  "redactedData": "redacted-reasoning-data",
                },
              },
              "type": "reasoning-start",
            },
            {
              "id": "2",
              "type": "reasoning-end",
            },
            {
              "id": "3",
              "type": "reasoning-start",
            },
            {
              "id": "3",
              "providerMetadata": undefined,
              "text": " Once the user has relaxed,",
              "type": "reasoning-delta",
            },
            {
              "id": "3",
              "providerMetadata": undefined,
              "text": " I will pry for valuable information.",
              "type": "reasoning-delta",
            },
            {
              "id": "3",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1234567890",
                },
              },
              "type": "reasoning-end",
            },
            {
              "id": "4",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1234567890",
                },
              },
              "type": "reasoning-start",
            },
            {
              "id": "4",
              "providerMetadata": undefined,
              "text": " I need to think about",
              "type": "reasoning-delta",
            },
            {
              "id": "4",
              "providerMetadata": undefined,
              "text": " this problem carefully.",
              "type": "reasoning-delta",
            },
            {
              "id": "5",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1234567890",
                },
              },
              "type": "reasoning-start",
            },
            {
              "id": "5",
              "providerMetadata": undefined,
              "text": " The best solution",
              "type": "reasoning-delta",
            },
            {
              "id": "5",
              "providerMetadata": undefined,
              "text": " requires careful",
              "type": "reasoning-delta",
            },
            {
              "id": "5",
              "providerMetadata": undefined,
              "text": " consideration of all factors.",
              "type": "reasoning-delta",
            },
            {
              "id": "4",
              "providerMetadata": {
                "testProvider": {
                  "signature": "0987654321",
                },
              },
              "type": "reasoning-end",
            },
            {
              "id": "5",
              "providerMetadata": {
                "testProvider": {
                  "signature": "0987654321",
                },
              },
              "type": "reasoning-end",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "Hi",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": " there!",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "0987654321",
                },
              },
              "type": "text-end",
            },
            {
              "finishReason": "stop",
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "response": {
                "headers": undefined,
                "id": "id-0",
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "type": "finish-step",
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
            },
            {
              "finishReason": "stop",
              "rawFinishReason": "stop",
              "totalUsage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "type": "finish",
            },
          ]
        `);
    });

    it('should send sources', async () => {
      const result = streamText({
        model: modelWithSources,
        ...defaultSettings(),
      });

      expect(await convertAsyncIterableToArray(result.fullStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "request": {},
              "type": "start-step",
              "warnings": [],
            },
            {
              "id": "123",
              "providerMetadata": {
                "provider": {
                  "custom": "value",
                },
              },
              "sourceType": "url",
              "title": "Example",
              "type": "source",
              "url": "https://example.com",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "Hello!",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "id": "456",
              "providerMetadata": {
                "provider": {
                  "custom": "value2",
                },
              },
              "sourceType": "url",
              "title": "Example 2",
              "type": "source",
              "url": "https://example.com/2",
            },
            {
              "finishReason": "stop",
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "response": {
                "headers": undefined,
                "id": "id-0",
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "type": "finish-step",
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
            },
            {
              "finishReason": "stop",
              "rawFinishReason": "stop",
              "totalUsage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "type": "finish",
            },
          ]
        `);
    });

    it('should send files', async () => {
      const result = streamText({
        model: modelWithFiles,
        ...defaultSettings(),
      });

      expect(await convertAsyncIterableToArray(result.fullStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "request": {},
              "type": "start-step",
              "warnings": [],
            },
            {
              "file": DefaultGeneratedFileWithType {
                "base64Data": "Hello World",
                "mediaType": "text/plain",
                "type": "file",
                "uint8ArrayData": undefined,
              },
              "type": "file",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "Hello!",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "file": DefaultGeneratedFileWithType {
                "base64Data": "QkFVRw==",
                "mediaType": "image/jpeg",
                "type": "file",
                "uint8ArrayData": undefined,
              },
              "type": "file",
            },
            {
              "finishReason": "stop",
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "response": {
                "headers": undefined,
                "id": "id-0",
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "type": "finish-step",
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
            },
            {
              "finishReason": "stop",
              "rawFinishReason": "stop",
              "totalUsage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "type": "finish",
            },
          ]
        `);
    });

    it('should send files with providerMetadata', async () => {
      const result = streamText({
        model: modelWithFilesAndProviderMetadata,
        ...defaultSettings(),
      });

      const parts = await convertAsyncIterableToArray(result.fullStream);
      const fileParts = parts.filter(p => p.type === 'file');

      expect(fileParts).toMatchInlineSnapshot(`
        [
          {
            "file": DefaultGeneratedFileWithType {
              "base64Data": "Hello World",
              "mediaType": "text/plain",
              "type": "file",
              "uint8ArrayData": undefined,
            },
            "providerMetadata": {
              "testProvider": {
                "signature": "sig-1",
              },
            },
            "type": "file",
          },
          {
            "file": DefaultGeneratedFileWithType {
              "base64Data": "QkFVRw==",
              "mediaType": "image/jpeg",
              "type": "file",
              "uint8ArrayData": undefined,
            },
            "type": "file",
          },
        ]
      `);
    });

    it('should use fallback response metadata when response metadata is not provided', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ prompt }) => {
            expect(prompt).toStrictEqual([
              {
                role: 'user',
                content: [{ type: 'text', text: 'test-input' }],
                providerOptions: undefined,
              },
            ]);

            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-delta', id: '1', delta: ', ' },
                { type: 'text-delta', id: '1', delta: `world!` },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        _internal: {
          generateId: mockValues('id-2000'),
        },
      });

      expect(await convertAsyncIterableToArray(result.fullStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "request": {},
              "type": "start-step",
              "warnings": [],
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "Hello",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": ", ",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "world!",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "finishReason": "stop",
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "response": {
                "headers": undefined,
                "id": "id-2000",
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "type": "finish-step",
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
            },
            {
              "finishReason": "stop",
              "rawFinishReason": "stop",
              "totalUsage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "type": "finish",
            },
          ]
        `);
    });

    it('should send tool calls', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ prompt, tools, toolChoice }) => {
            expect(tools).toStrictEqual([
              {
                type: 'function',
                name: 'tool1',
                description: undefined,
                inputSchema: {
                  $schema: 'http://json-schema.org/draft-07/schema#',
                  additionalProperties: false,
                  properties: { value: { type: 'string' } },
                  required: ['value'],
                  type: 'object',
                },
                providerOptions: undefined,
              },
            ]);

            expect(toolChoice).toStrictEqual({ type: 'required' });

            expect(prompt).toStrictEqual([
              {
                role: 'user',
                content: [{ type: 'text', text: 'test-input' }],
                providerOptions: undefined,
              },
            ]);

            return {
              stream: convertArrayToReadableStream([
                {
                  type: 'response-metadata',
                  id: 'id-0',
                  modelId: 'mock-model-id',
                  timestamp: new Date(0),
                },
                {
                  type: 'tool-call',
                  toolCallId: 'call-1',
                  toolName: 'tool1',
                  input: `{ "value": "value" }`,
                  providerMetadata: {
                    testProvider: {
                      signature: 'sig',
                    },
                  },
                },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        tools: {
          tool1: tool({
            title: 'Tool 1',
            inputSchema: z.object({ value: z.string() }),
          }),
        },
        toolChoice: 'required',
        prompt: 'test-input',
      });

      expect(
        await convertAsyncIterableToArray(result.fullStream),
      ).toMatchSnapshot();
    });

    it('should send tool call deltas', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            {
              type: 'tool-input-start',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              toolName: 'test-tool',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: '{"',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: 'value',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: '":"',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: 'Spark',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: 'le',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: ' Day',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: '"}',
            },
            {
              type: 'tool-input-end',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
            },
            {
              type: 'tool-call',
              toolCallId: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              toolName: 'test-tool',
              input: '{"value":"Sparkle Day"}',
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: undefined },
              usage: testUsage2,
            },
          ]),
        }),
        tools: {
          'test-tool': tool({
            inputSchema: z.object({ value: z.string() }),
          }),
        },
        toolChoice: 'required',
        prompt: 'test-input',
      });

      expect(await convertAsyncIterableToArray(result.fullStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "request": {},
              "type": "start-step",
              "warnings": [],
            },
            {
              "dynamic": false,
              "id": "call_O17Uplv4lJvD6DVdIvFFeRMw",
              "title": undefined,
              "toolName": "test-tool",
              "type": "tool-input-start",
            },
            {
              "delta": "{"",
              "id": "call_O17Uplv4lJvD6DVdIvFFeRMw",
              "type": "tool-input-delta",
            },
            {
              "delta": "value",
              "id": "call_O17Uplv4lJvD6DVdIvFFeRMw",
              "type": "tool-input-delta",
            },
            {
              "delta": "":"",
              "id": "call_O17Uplv4lJvD6DVdIvFFeRMw",
              "type": "tool-input-delta",
            },
            {
              "delta": "Spark",
              "id": "call_O17Uplv4lJvD6DVdIvFFeRMw",
              "type": "tool-input-delta",
            },
            {
              "delta": "le",
              "id": "call_O17Uplv4lJvD6DVdIvFFeRMw",
              "type": "tool-input-delta",
            },
            {
              "delta": " Day",
              "id": "call_O17Uplv4lJvD6DVdIvFFeRMw",
              "type": "tool-input-delta",
            },
            {
              "delta": ""}",
              "id": "call_O17Uplv4lJvD6DVdIvFFeRMw",
              "type": "tool-input-delta",
            },
            {
              "id": "call_O17Uplv4lJvD6DVdIvFFeRMw",
              "type": "tool-input-end",
            },
            {
              "input": {
                "value": "Sparkle Day",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call_O17Uplv4lJvD6DVdIvFFeRMw",
              "toolName": "test-tool",
              "type": "tool-call",
            },
            {
              "finishReason": "tool-calls",
              "providerMetadata": undefined,
              "rawFinishReason": undefined,
              "response": {
                "headers": undefined,
                "id": "id-0",
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "type": "finish-step",
              "usage": {
                "cachedInputTokens": 0,
                "inputTokenDetails": {
                  "cacheReadTokens": 0,
                  "cacheWriteTokens": 0,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": 10,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": 10,
                "totalTokens": 13,
              },
            },
            {
              "finishReason": "tool-calls",
              "rawFinishReason": undefined,
              "totalUsage": {
                "cachedInputTokens": 0,
                "inputTokenDetails": {
                  "cacheReadTokens": 0,
                  "cacheWriteTokens": 0,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": 10,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "reasoningTokens": 10,
                "totalTokens": 13,
              },
              "type": "finish",
            },
          ]
        `);
    });

    it('should pass through providerMetadata on tool-input-start', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            {
              type: 'tool-input-start',
              id: 'call-1',
              toolName: 'test-tool',
              providerMetadata: {
                testProvider: { someKey: 'someValue' },
              },
            },
            {
              type: 'tool-input-delta',
              id: 'call-1',
              delta: '{"value":"test"}',
            },
            {
              type: 'tool-input-end',
              id: 'call-1',
            },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'test-tool',
              input: '{"value":"test"}',
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: undefined },
              usage: testUsage2,
            },
          ]),
        }),
        tools: {
          'test-tool': tool({
            inputSchema: z.object({ value: z.string() }),
          }),
        },
        toolChoice: 'required',
        prompt: 'test-input',
      });

      const chunks = await convertAsyncIterableToArray(result.fullStream);
      const toolInputStart = chunks.find(
        (c): c is Extract<typeof c, { type: 'tool-input-start' }> =>
          c.type === 'tool-input-start',
      );

      expect(toolInputStart?.providerMetadata).toEqual({
        testProvider: { someKey: 'someValue' },
      });
    });

    it('should send tool results', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: tool({
            title: 'Tool 1',
            inputSchema: z.object({ value: z.string() }),
            execute: async (input, options) => {
              expect(input).toStrictEqual({ value: 'value' });
              expect(options.messages).toStrictEqual([
                { role: 'user', content: 'test-input' },
              ]);
              return `${input.value}-result`;
            },
          }),
        },
        prompt: 'test-input',
      });

      expect(
        await convertAsyncIterableToArray(result.fullStream),
      ).toMatchSnapshot();
    });

    it('should send delayed asynchronous tool results', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: {
            title: 'Tool 1',
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => {
              await delay(50); // delay to show bug where step finish is sent before tool result
              return `${value}-result`;
            },
          },
        },
        prompt: 'test-input',
      });

      expect(
        await convertAsyncIterableToArray(result.fullStream),
      ).toMatchSnapshot();
    });

    it('should filter out empty text deltas', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: '' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-delta', id: '1', delta: '' },
            { type: 'text-delta', id: '1', delta: ', ' },
            { type: 'text-delta', id: '1', delta: '' },
            { type: 'text-delta', id: '1', delta: 'world!' },
            { type: 'text-delta', id: '1', delta: '' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
      });

      expect(await convertAsyncIterableToArray(result.fullStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "request": {},
              "type": "start-step",
              "warnings": [],
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "Hello",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": ", ",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "world!",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "finishReason": "stop",
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "response": {
                "headers": undefined,
                "id": "id-0",
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "type": "finish-step",
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
            },
            {
              "finishReason": "stop",
              "rawFinishReason": "stop",
              "totalUsage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "type": "finish",
            },
          ]
        `);
    });
  });

  describe('tool choice none', () => {
    it.each([
      { toolChoice: 'none', stepToolChoice: undefined, finishReason: 'stop' },
      {
        toolChoice: 'none',
        stepToolChoice: undefined,
        finishReason: 'tool-calls',
      },
      {
        toolChoice: 'auto',
        stepToolChoice: 'none',
        finishReason: 'tool-calls',
      },
    ] as const)(
      'should reject tool calls with none ($toolChoice, $stepToolChoice, $finishReason)',
      async ({ toolChoice, stepToolChoice, finishReason }) => {
        const execute = vi.fn(async () => 'tool-result');
        const onInputStart = vi.fn();
        const onInputDelta = vi.fn();
        const onInputAvailable = vi.fn();
        const onError = vi.fn();

        const result = streamText({
          model: new MockLanguageModelV3({
            doStream: {
              stream: convertArrayToReadableStream([
                { type: 'tool-input-start', id: 'call-1', toolName: 'tool1' },
                { type: 'tool-input-delta', id: 'call-1', delta: '{}' },
                { type: 'tool-input-end', id: 'call-1' },
                {
                  type: 'tool-call',
                  toolCallId: 'call-1',
                  toolName: 'tool1',
                  input: '{}',
                },
                {
                  type: 'finish',
                  finishReason: { unified: finishReason, raw: finishReason },
                  usage: testUsage,
                },
              ]),
            },
          }),
          tools: {
            tool1: tool({
              inputSchema: z.object({}),
              execute,
              onInputStart,
              onInputDelta,
              onInputAvailable,
            }),
          },
          toolChoice,
          prepareStep:
            stepToolChoice == null
              ? undefined
              : () => ({ toolChoice: stepToolChoice }),
          prompt: 'test-input',
          onError,
        });

        await result.consumeStream();

        expect(onError).toHaveBeenCalledOnce();
        expect(onError.mock.calls[0][0].error).toMatchObject({
          name: 'AI_ToolChoiceViolationError',
          message:
            'Model response contained a tool call even though tool choice was none.',
          toolChoice: { type: 'none' },
          finishReason,
          provider: 'mock-provider',
          modelId: 'mock-model-id',
          content: [expect.objectContaining({ type: 'tool-call' })],
        });
        await expect(result.finishReason).resolves.toBe('error');
        await expect(result.usage).resolves.toEqual(
          asLanguageModelUsage(testUsage),
        );
        expect(execute).not.toHaveBeenCalled();
        expect(onInputStart).not.toHaveBeenCalled();
        expect(onInputDelta).not.toHaveBeenCalled();
        expect(onInputAvailable).not.toHaveBeenCalled();
      },
    );

    it('should withhold tool parts with none and not repair tool calls', async () => {
      const repairToolCall = vi.fn();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: {
            stream: convertArrayToReadableStream([
              { type: 'tool-input-start', id: 'call-1', toolName: 'tool1' },
              { type: 'tool-input-delta', id: 'call-1', delta: 'invalid' },
              { type: 'tool-input-end', id: 'call-1' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: 'invalid json',
              },
              {
                type: 'tool-call',
                toolCallId: 'call-2',
                toolName: 'tool2',
                input: '{"value":"x"}',
              },
              {
                type: 'tool-call',
                toolCallId: 'call-3',
                toolName: 'web_search',
                input: '{}',
                providerExecuted: true,
                dynamic: true,
              },
              {
                type: 'tool-result',
                toolCallId: 'call-3',
                toolName: 'web_search',
                result: { ok: true },
                dynamic: true,
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: testUsage,
              },
            ]),
          },
        }),
        tools: {
          // client-side tools without execute:
          tool1: tool({ inputSchema: z.object({ value: z.string() }) }),
          tool2: tool({ inputSchema: z.object({ value: z.string() }) }),
        },
        toolChoice: 'none',
        experimental_repairToolCall: repairToolCall,
        prompt: 'test-input',
        onError: () => {},
      });

      const fullStreamTypes = (
        await convertAsyncIterableToArray(result.fullStream)
      ).map(part => part.type);
      const uiStreamTypes = (
        await convertAsyncIterableToArray(result.toUIMessageStream())
      ).map(part => part.type);

      expect(fullStreamTypes).toContain('error');
      expect(fullStreamTypes.filter(type => type.startsWith('tool-'))).toEqual(
        [],
      );
      expect(uiStreamTypes).toContain('error');
      expect(uiStreamTypes.filter(type => type.startsWith('tool-'))).toEqual(
        [],
      );
      expect(repairToolCall).not.toHaveBeenCalled();
    });

    it('should allow text responses with none and preserve tool definitions', async () => {
      const onError = vi.fn();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ tools, toolChoice }) => {
            expect(tools).toEqual([
              expect.objectContaining({ type: 'function', name: 'tool1' }),
            ]);
            expect(toolChoice).toEqual({ type: 'none' });
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'No tool call.' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        tools: { tool1: tool({ inputSchema: z.object({}) }) },
        toolChoice: 'none',
        prompt: 'test-input',
        onError,
      });

      await expect(result.text).resolves.toBe('No tool call.');
      await expect(result.finishReason).resolves.toBe('stop');
      expect(onError).not.toHaveBeenCalled();
    });

    it('should allow prepareStep to replace none with auto', async () => {
      const execute = vi.fn(async () => 'tool-result');
      const onInputAvailable = vi.fn();
      const onError = vi.fn();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: {
            stream: convertArrayToReadableStream([
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{}',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: testUsage,
              },
            ]),
          },
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({}),
            execute,
            onInputAvailable,
          }),
        },
        toolChoice: 'none',
        prepareStep: () => ({ toolChoice: 'auto' }),
        prompt: 'test-input',
        onError,
      });

      await result.consumeStream();

      expect(execute).toHaveBeenCalledOnce();
      expect(onInputAvailable).toHaveBeenCalledOnce();
      expect(onError).not.toHaveBeenCalled();
    });
  });

  describe('tool choice required and tool', () => {
    it('should reject when a required tool choice produces no tool call', async () => {
      const onError = vi.fn();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: {
            stream: convertArrayToReadableStream([
              { type: 'reasoning-start', id: '1' },
              { type: 'reasoning-delta', id: '1', delta: 'I will not ' },
              { type: 'reasoning-delta', id: '1', delta: 'call the tool.' },
              { type: 'reasoning-end', id: '1' },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'No tool ' },
              { type: 'text-delta', id: '1', delta: 'call.' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          },
        }),
        tools: {
          tool1: tool({ inputSchema: z.object({ value: z.string() }) }),
        },
        toolChoice: 'required',
        prompt: 'test-input',
        onError,
      });

      await result.consumeStream();

      expect(onError).toHaveBeenCalledOnce();
      expect(onError.mock.calls[0][0].error).toMatchObject({
        name: 'AI_ToolChoiceViolationError',
        message:
          'Model response did not contain a tool call even though tool choice was required.',
        toolChoice: { type: 'required' },
        finishReason: 'stop',
        provider: 'mock-provider',
        modelId: 'mock-model-id',
        content: [
          { type: 'reasoning', text: 'I will not call the tool.' },
          { type: 'text', text: 'No tool call.' },
        ],
      });
      await expect(result.finishReason).resolves.toBe('error');
      await expect(result.usage).resolves.toEqual(
        asLanguageModelUsage(testUsage),
      );
    });

    it.each([
      { name: 'toolChoice', usePrepareStep: false },
      { name: 'prepareStep', usePrepareStep: true },
    ])(
      'should not execute a different tool than the tool selected with $name',
      async ({ usePrepareStep }) => {
        const executeTool1 = vi.fn(async () => 'tool1-result');
        const executeTool2 = vi.fn(async () => 'tool2-result');
        const onError = vi.fn();
        const model = new MockLanguageModelV3({
          doStream: {
            stream: convertArrayToReadableStream([
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool2',
                input: `{ "value": "value" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: testUsage,
              },
            ]),
          },
        });

        const result = streamText({
          model,
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: executeTool1,
            }),
            tool2: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: executeTool2,
            }),
          },
          toolChoice: usePrepareStep
            ? 'auto'
            : { type: 'tool', toolName: 'tool1' },
          prepareStep: usePrepareStep
            ? () => ({ toolChoice: { type: 'tool', toolName: 'tool1' } })
            : undefined,
          stopWhen: stepCountIs(3),
          prompt: 'test-input',
          onError,
        });

        const fullStreamTypes = (
          await convertAsyncIterableToArray(result.fullStream)
        ).map(part => part.type);

        expect(onError).toHaveBeenCalledOnce();
        expect(onError.mock.calls[0][0].error).toMatchObject({
          name: 'AI_ToolChoiceViolationError',
          message:
            "Model response did not contain a call to the required tool 'tool1'.",
          toolChoice: { type: 'tool', toolName: 'tool1' },
          finishReason: 'tool-calls',
          provider: 'mock-provider',
          modelId: 'mock-model-id',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool2',
              input: `{ "value": "value" }`,
            },
          ],
        });
        expect(executeTool1).not.toHaveBeenCalled();
        expect(executeTool2).not.toHaveBeenCalled();
        expect(fullStreamTypes).toContain('error');
        expect(fullStreamTypes).not.toContain('tool-result');
        expect(model.doStreamCalls).toHaveLength(1);
        await expect(result.finishReason).resolves.toBe('error');
        await expect(result.usage).resolves.toEqual(
          asLanguageModelUsage(testUsage),
        );
      },
    );

    it.each([
      [
        'should not request approval for a different tool than the selected tool',
        'tool2',
        true,
      ],
      ['should request approval for the selected tool', 'tool1', false],
    ] as const)('%s', async (_title, calledToolName, isViolation) => {
      const execute = vi.fn(async () => 'tool-result');
      const onError = vi.fn();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: {
            stream: convertArrayToReadableStream([
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: calledToolName,
                input: `{ "value": "value" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: testUsage,
              },
            ]),
          },
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            needsApproval: true,
            execute,
          }),
          tool2: tool({
            inputSchema: z.object({ value: z.string() }),
            needsApproval: true,
            execute,
          }),
        },
        toolChoice: { type: 'tool', toolName: 'tool1' },
        prompt: 'test-input',
        onError,
      });

      const fullStreamTypes = (
        await convertAsyncIterableToArray(result.fullStream)
      ).map(part => part.type);
      const contentTypes = (await result.content).map(part => part.type);

      expect(fullStreamTypes.includes('tool-approval-request')).toBe(
        !isViolation,
      );
      expect(contentTypes.includes('tool-approval-request')).toBe(!isViolation);
      expect(onError).toHaveBeenCalledTimes(isViolation ? 1 : 0);
      expect(execute).not.toHaveBeenCalled();
    });

    it('should execute the selected tool', async () => {
      const execute = vi.fn(async () => 'tool-result');
      const onError = vi.fn();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: {
            stream: convertArrayToReadableStream([
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "value" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: testUsage,
              },
            ]),
          },
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute,
          }),
        },
        toolChoice: { type: 'tool', toolName: 'tool1' },
        prompt: 'test-input',
        onError,
      });

      await result.consumeStream();

      expect(execute).toHaveBeenCalledOnce();
      expect(onError).not.toHaveBeenCalled();
      await expect(result.finishReason).resolves.toBe('tool-calls');
    });

    it('should allow prepareStep to replace a required tool choice', async () => {
      const onError = vi.fn();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: {
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'No tool call.' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          },
        }),
        tools: {
          tool1: tool({ inputSchema: z.object({ value: z.string() }) }),
        },
        toolChoice: 'required',
        prepareStep: () => ({ toolChoice: 'auto' }),
        prompt: 'test-input',
        onError,
      });

      await expect(result.text).resolves.toBe('No tool call.');
      await expect(result.finishReason).resolves.toBe('stop');
      expect(onError).not.toHaveBeenCalled();
    });
  });

  describe('errors', () => {
    it('should swallow error to prevent server crash', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            throw new Error('test error');
          },
        }),
        prompt: 'test-input',
        onError: () => {},
      });

      expect(
        await convertAsyncIterableToArray(result.textStream),
      ).toMatchSnapshot();
    });

    it('should forward error in doStream as error stream part', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            throw new Error('test error');
          },
        }),
        prompt: 'test-input',
        onError: () => {},
      });

      expect(
        await convertAsyncIterableToArray(result.fullStream),
      ).toStrictEqual([
        {
          type: 'start',
        },
        {
          type: 'error',
          error: new Error('test error'),
        },
      ]);
    });

    it('should not read Object.prototype for missing text part ids', async () => {
      clearObjectPrototypeState();
      const protoKey: string = '__proto__';

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-delta', id: protoKey, delta: 'Hello' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
        onError: () => {},
      });

      try {
        expect(
          await convertAsyncIterableToArray(result.fullStream),
        ).toContainEqual({
          type: 'error',
          error: `text part ${protoKey} not found`,
        });

        expect(Object.hasOwn(Object.prototype, 'providerMetadata')).toBe(false);
        expect(Object.hasOwn(Object.prototype, 'text')).toBe(false);
      } finally {
        clearObjectPrototypeState();
      }
    });

    it('should not read Object.prototype for missing reasoning part ids', async () => {
      clearObjectPrototypeState();
      const protoKey: string = '__proto__';

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'reasoning-delta', id: protoKey, delta: 'Thinking...' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
        onError: () => {},
      });

      try {
        expect(
          await convertAsyncIterableToArray(result.fullStream),
        ).toContainEqual({
          type: 'error',
          error: `reasoning part ${protoKey} not found`,
        });

        expect(Object.hasOwn(Object.prototype, 'providerMetadata')).toBe(false);
        expect(Object.hasOwn(Object.prototype, 'text')).toBe(false);
      } finally {
        clearObjectPrototypeState();
      }
    });

    it('should invoke onError callback when error is thrown', async () => {
      const onError = vi.fn();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            throw new Error('test error');
          },
        }),
        prompt: 'test-input',
        onError,
      });

      await result.consumeStream();

      expect(onError).toHaveBeenCalledWith({
        error: new Error('test error'),
      });
    });

    it('should call onFinish even when error chunk occurs mid-stream', async () => {
      const onFinish = vi.fn();
      const onError = vi.fn();

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'error', error: new Error('chunk error') },
            // Note: finish-step and finish are still added after error
            {
              type: 'finish',
              finishReason: { unified: 'error', raw: undefined },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
        onError,
        onFinish,
      });

      await result.consumeStream();

      // Verify onError was called
      expect(onError).toHaveBeenCalledWith({
        error: new Error('chunk error'),
      });

      // Verify onFinish was still called after the error
      expect(onFinish).toHaveBeenCalledWith(
        expect.objectContaining({
          finishReason: 'error',
          text: 'Hello',
          usage: asLanguageModelUsage(testUsage),
        }),
      );
    });

    it('should invoke onError callback when error is thrown in 2nd step', async () => {
      const onError = vi.fn();
      let responseCount = 0;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ prompt, tools, toolChoice }) => {
            if (responseCount++ === 0) {
              return {
                stream: convertArrayToReadableStream([
                  {
                    type: 'response-metadata',
                    id: 'id-0',
                    modelId: 'mock-model-id',
                    timestamp: new Date(0),
                  },
                  {
                    type: 'tool-call',
                    toolCallId: 'call-1',
                    toolName: 'tool1',
                    input: `{ "value": "value" }`,
                  },
                  {
                    type: 'finish',
                    finishReason: { unified: 'tool-calls', raw: undefined },
                    usage: testUsage,
                  },
                ]),
                response: { headers: { call: '1' } },
              };
            }

            throw new Error('test error');
          },
        }),
        prompt: 'test-input',
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'result1',
          },
        },
        stopWhen: stepCountIs(3),
        onError,
      });

      await result.consumeStream();

      expect(onError).toHaveBeenCalledWith({
        error: new Error('test error'),
      });
    });

    it('should reject text promise when error is thrown', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            throw new Error('test error');
          },
        }),
        prompt: 'test-input',
        onError: () => {},
      });

      await expect(result.text).rejects.toThrow(
        'No output generated. Check the stream for errors.',
      );
      await expect(
        Promise.race([
          Promise.resolve(result.output),
          delay(100).then(() => {
            throw new Error('output did not settle');
          }),
        ]),
      ).rejects.toThrow('No output generated. Check the stream for errors.');
    });

    it('should reject when provider stream closes before finish chunk', async () => {
      const onError = vi.fn();
      const onStepFinish = vi.fn();

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'stream-start',
              warnings: [],
            },
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
          ]),
        }),
        prompt: 'test-input',
        onError,
        onStepFinish,
      });

      await result.consumeStream();

      await expect(result.text).rejects.toThrow(
        'No output generated. The model stream ended without a finish chunk.',
      );
      await expect(result.steps).rejects.toThrow(
        'No output generated. The model stream ended without a finish chunk.',
      );
      await expect(result.finishReason).rejects.toThrow(
        'No output generated. The model stream ended without a finish chunk.',
      );
      await expect(result.totalUsage).rejects.toThrow(
        'No output generated. The model stream ended without a finish chunk.',
      );
      await expect(
        Promise.race([
          Promise.resolve(result.output),
          delay(100).then(() => {
            throw new Error('output did not settle');
          }),
        ]),
      ).rejects.toThrow(
        'No output generated. The model stream ended without a finish chunk.',
      );
      expect(onError).toHaveBeenCalledWith({
        error: expect.objectContaining({
          message:
            'No output generated. The model stream ended without a finish chunk.',
        }),
      });

      expect(onStepFinish).not.toHaveBeenCalled();
    });

    it('should resolve with partial output when provider stream closes before finish chunk after producing output', async () => {
      const onError = vi.fn();

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'stream-start',
              warnings: [],
            },
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-delta', id: '1', delta: ', world' },
            // stream truncated: no text-end, no finish chunk
          ]),
        }),
        prompt: 'test-input',
        onError,
      });

      await result.consumeStream();

      expect(await result.text).toStrictEqual('Hello, world');
      expect(await result.finishReason).toStrictEqual('other');
      expect(await result.steps).toHaveLength(1);
      expect(onError).not.toHaveBeenCalled();
    });

    it('should reject result promises when provider stream errors after metadata', async () => {
      const onConsumeError = vi.fn();

      const result = streamText({
        model: createTestModel({
          stream: new ReadableStream<LanguageModelV3StreamPart>({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              controller.enqueue({
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              });
              queueMicrotask(() => {
                controller.error(new Error('simulated provider stream error'));
              });
            },
          }),
        }),
        prompt: 'test-input',
      });

      await expect(
        result.consumeStream({ onError: onConsumeError }),
      ).resolves.not.toThrow();

      await expect(result.text).rejects.toThrow(
        'simulated provider stream error',
      );
      await expect(result.steps).rejects.toThrow(
        'simulated provider stream error',
      );
      await expect(result.finishReason).rejects.toThrow(
        'simulated provider stream error',
      );
      await expect(result.totalUsage).rejects.toThrow(
        'simulated provider stream error',
      );
      expect(onConsumeError).toHaveBeenCalledWith(
        new Error('simulated provider stream error'),
      );
    });

    it('should reject when provider stream is incomplete on a continuation step', async () => {
      const onError = vi.fn();
      const onStepFinish = vi.fn();
      let responseCount = 0;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            switch (responseCount++) {
              case 0:
                return {
                  stream: convertArrayToReadableStream([
                    { type: 'stream-start', warnings: [] },
                    {
                      type: 'tool-call',
                      toolCallId: 'call-1',
                      toolName: 'tool1',
                      input: '{}',
                    },
                    {
                      type: 'finish',
                      finishReason: { unified: 'tool-calls', raw: undefined },
                      usage: testUsage,
                    },
                  ]),
                };
              case 1:
                // continuation step ends without a finish chunk:
                return {
                  stream: convertArrayToReadableStream([
                    { type: 'stream-start', warnings: [] },
                    {
                      type: 'response-metadata',
                      id: 'id-1',
                      modelId: 'mock-model-id',
                      timestamp: new Date(0),
                    },
                  ]),
                };
              default:
                throw new Error(`Unexpected response count: ${responseCount}`);
            }
          },
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({}),
            execute: async () => 'result1',
          }),
        },
        prompt: 'test-input',
        stopWhen: stepCountIs(3),
        onError,
        onStepFinish,
      });

      await result.consumeStream();

      await expect(result.steps).rejects.toThrow(
        'No output generated. The model stream ended without a finish chunk.',
      );
      await expect(result.finishReason).rejects.toThrow(
        'No output generated. The model stream ended without a finish chunk.',
      );
      await expect(result.totalUsage).rejects.toThrow(
        'No output generated. The model stream ended without a finish chunk.',
      );
      expect(onError).toHaveBeenCalledWith({
        error: expect.objectContaining({
          message:
            'No output generated. The model stream ended without a finish chunk.',
        }),
      });

      expect(onStepFinish).toHaveBeenCalledTimes(1);
    });
  });

  describe('result.pipeUIMessageStreamToResponse', async () => {
    it('should write data stream parts to a Node.js response-like object', async () => {
      const mockResponse = createMockServerResponse();

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
      });

      result.pipeUIMessageStreamToResponse(mockResponse);

      await mockResponse.waitForEnd();

      expect(mockResponse.statusCode).toBe(200);
      expect(mockResponse.headers).toMatchInlineSnapshot(`
        {
          "cache-control": "no-cache",
          "connection": "keep-alive",
          "content-type": "text/event-stream",
          "x-accel-buffering": "no",
          "x-vercel-ai-ui-message-stream": "v1",
        }
      `);
      expect(mockResponse.getDecodedChunks()).toMatchInlineSnapshot(`
        [
          "data: {"type":"start"}

        ",
          "data: {"type":"start-step"}

        ",
          "data: {"type":"text-start","id":"1"}

        ",
          "data: {"type":"text-delta","id":"1","delta":"Hello"}

        ",
          "data: {"type":"text-delta","id":"1","delta":", "}

        ",
          "data: {"type":"text-delta","id":"1","delta":"world!"}

        ",
          "data: {"type":"text-end","id":"1"}

        ",
          "data: {"type":"finish-step"}

        ",
          "data: {"type":"finish","finishReason":"stop"}

        ",
          "data: [DONE]

        ",
        ]
      `);
    });

    it('should create a Response with a data stream and custom headers', async () => {
      const mockResponse = createMockServerResponse();

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
      });

      result.pipeUIMessageStreamToResponse(mockResponse, {
        status: 201,
        statusText: 'foo',
        headers: {
          'custom-header': 'custom-value',
        },
      });

      await mockResponse.waitForEnd();

      expect(mockResponse.statusCode).toBe(201);
      expect(mockResponse.statusMessage).toBe('foo');

      expect(mockResponse.headers).toMatchInlineSnapshot(`
        {
          "cache-control": "no-cache",
          "connection": "keep-alive",
          "content-type": "text/event-stream",
          "custom-header": "custom-value",
          "x-accel-buffering": "no",
          "x-vercel-ai-ui-message-stream": "v1",
        }
      `);

      expect(mockResponse.getDecodedChunks()).toMatchInlineSnapshot(`
        [
          "data: {"type":"start"}

        ",
          "data: {"type":"start-step"}

        ",
          "data: {"type":"text-start","id":"1"}

        ",
          "data: {"type":"text-delta","id":"1","delta":"Hello"}

        ",
          "data: {"type":"text-delta","id":"1","delta":", "}

        ",
          "data: {"type":"text-delta","id":"1","delta":"world!"}

        ",
          "data: {"type":"text-end","id":"1"}

        ",
          "data: {"type":"finish-step"}

        ",
          "data: {"type":"finish","finishReason":"stop"}

        ",
          "data: [DONE]

        ",
        ]
      `);
    });

    it('should mask error messages by default', async () => {
      const mockResponse = createMockServerResponse();

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'error', error: 'error' },
          ]),
        }),
        prompt: 'test-input',
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
        onError: () => {},
      });

      result.pipeUIMessageStreamToResponse(mockResponse);

      await mockResponse.waitForEnd();

      expect(mockResponse.getDecodedChunks()).toMatchSnapshot();
    });

    it('should support custom error messages', async () => {
      const mockResponse = createMockServerResponse();

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'error', error: 'error' },
          ]),
        }),
        prompt: 'test-input',
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
        onError: () => {},
      });

      result.pipeUIMessageStreamToResponse(mockResponse, {
        onError: error => `custom error message: ${error}`,
      });

      await mockResponse.waitForEnd();

      expect(mockResponse.getDecodedChunks()).toMatchSnapshot();
    });

    it('should omit message finish event (d:) when sendFinish is false', async () => {
      const mockResponse = createMockServerResponse();

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello, World!' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        ...defaultSettings(),
      });

      result.pipeUIMessageStreamToResponse(mockResponse, { sendFinish: false });

      await mockResponse.waitForEnd();

      expect(mockResponse.getDecodedChunks()).toMatchInlineSnapshot(`
        [
          "data: {"type":"start"}

        ",
          "data: {"type":"start-step"}

        ",
          "data: {"type":"text-start","id":"1"}

        ",
          "data: {"type":"text-delta","id":"1","delta":"Hello, World!"}

        ",
          "data: {"type":"text-end","id":"1"}

        ",
          "data: {"type":"finish-step"}

        ",
          "data: [DONE]

        ",
        ]
      `);
    });

    it('should write reasoning content to a Node.js response-like object', async () => {
      const mockResponse = createMockServerResponse();

      const result = streamText({
        model: modelWithReasoning,
        ...defaultSettings(),
      });

      result.pipeUIMessageStreamToResponse(mockResponse, {
        sendReasoning: true,
      });

      await mockResponse.waitForEnd();

      expect(mockResponse.statusCode).toBe(200);
      expect(mockResponse.headers).toMatchInlineSnapshot(`
        {
          "cache-control": "no-cache",
          "connection": "keep-alive",
          "content-type": "text/event-stream",
          "x-accel-buffering": "no",
          "x-vercel-ai-ui-message-stream": "v1",
        }
      `);
      expect(mockResponse.getDecodedChunks()).toMatchInlineSnapshot(`
        [
          "data: {"type":"start"}

        ",
          "data: {"type":"start-step"}

        ",
          "data: {"type":"reasoning-start","id":"1"}

        ",
          "data: {"type":"reasoning-delta","id":"1","delta":"I will open the conversation"}

        ",
          "data: {"type":"reasoning-delta","id":"1","delta":" with witty banter."}

        ",
          "data: {"type":"reasoning-delta","id":"1","delta":"","providerMetadata":{"testProvider":{"signature":"1234567890"}}}

        ",
          "data: {"type":"reasoning-end","id":"1"}

        ",
          "data: {"type":"reasoning-start","id":"2","providerMetadata":{"testProvider":{"redactedData":"redacted-reasoning-data"}}}

        ",
          "data: {"type":"reasoning-end","id":"2"}

        ",
          "data: {"type":"reasoning-start","id":"3"}

        ",
          "data: {"type":"reasoning-delta","id":"3","delta":" Once the user has relaxed,"}

        ",
          "data: {"type":"reasoning-delta","id":"3","delta":" I will pry for valuable information."}

        ",
          "data: {"type":"reasoning-end","id":"3","providerMetadata":{"testProvider":{"signature":"1234567890"}}}

        ",
          "data: {"type":"reasoning-start","id":"4","providerMetadata":{"testProvider":{"signature":"1234567890"}}}

        ",
          "data: {"type":"reasoning-delta","id":"4","delta":" I need to think about"}

        ",
          "data: {"type":"reasoning-delta","id":"4","delta":" this problem carefully."}

        ",
          "data: {"type":"reasoning-start","id":"5","providerMetadata":{"testProvider":{"signature":"1234567890"}}}

        ",
          "data: {"type":"reasoning-delta","id":"5","delta":" The best solution"}

        ",
          "data: {"type":"reasoning-delta","id":"5","delta":" requires careful"}

        ",
          "data: {"type":"reasoning-delta","id":"5","delta":" consideration of all factors."}

        ",
          "data: {"type":"reasoning-end","id":"4","providerMetadata":{"testProvider":{"signature":"0987654321"}}}

        ",
          "data: {"type":"reasoning-end","id":"5","providerMetadata":{"testProvider":{"signature":"0987654321"}}}

        ",
          "data: {"type":"text-start","id":"1"}

        ",
          "data: {"type":"text-delta","id":"1","delta":"Hi"}

        ",
          "data: {"type":"text-delta","id":"1","delta":" there!"}

        ",
          "data: {"type":"text-end","id":"1","providerMetadata":{"testProvider":{"signature":"0987654321"}}}

        ",
          "data: {"type":"finish-step"}

        ",
          "data: {"type":"finish","finishReason":"stop"}

        ",
          "data: [DONE]

        ",
        ]
      `);
    });

    it('should write source content to a Node.js response-like object', async () => {
      const mockResponse = createMockServerResponse();

      const result = streamText({
        model: modelWithSources,
        ...defaultSettings(),
      });

      result.pipeUIMessageStreamToResponse(mockResponse, {
        sendSources: true,
      });

      await mockResponse.waitForEnd();

      expect(mockResponse.statusCode).toBe(200);
      expect(mockResponse.headers).toMatchInlineSnapshot(`
        {
          "cache-control": "no-cache",
          "connection": "keep-alive",
          "content-type": "text/event-stream",
          "x-accel-buffering": "no",
          "x-vercel-ai-ui-message-stream": "v1",
        }
      `);
      expect(mockResponse.getDecodedChunks()).toMatchInlineSnapshot(`
        [
          "data: {"type":"start"}

        ",
          "data: {"type":"start-step"}

        ",
          "data: {"type":"source-url","sourceId":"123","url":"https://example.com","title":"Example","providerMetadata":{"provider":{"custom":"value"}}}

        ",
          "data: {"type":"text-start","id":"1"}

        ",
          "data: {"type":"text-delta","id":"1","delta":"Hello!"}

        ",
          "data: {"type":"text-end","id":"1"}

        ",
          "data: {"type":"source-url","sourceId":"456","url":"https://example.com/2","title":"Example 2","providerMetadata":{"provider":{"custom":"value2"}}}

        ",
          "data: {"type":"finish-step"}

        ",
          "data: {"type":"finish","finishReason":"stop"}

        ",
          "data: [DONE]

        ",
        ]
      `);
    });

    it('should write file content to a Node.js response-like object', async () => {
      const mockResponse = createMockServerResponse();

      const result = streamText({
        model: modelWithFiles,
        ...defaultSettings(),
      });

      result.pipeUIMessageStreamToResponse(mockResponse);

      await mockResponse.waitForEnd();

      expect(mockResponse.statusCode).toBe(200);
      expect(mockResponse.headers).toMatchInlineSnapshot(`
        {
          "cache-control": "no-cache",
          "connection": "keep-alive",
          "content-type": "text/event-stream",
          "x-accel-buffering": "no",
          "x-vercel-ai-ui-message-stream": "v1",
        }
      `);
      expect(mockResponse.getDecodedChunks()).toMatchInlineSnapshot(`
        [
          "data: {"type":"start"}

        ",
          "data: {"type":"start-step"}

        ",
          "data: {"type":"file","mediaType":"text/plain","url":"data:text/plain;base64,Hello World"}

        ",
          "data: {"type":"text-start","id":"1"}

        ",
          "data: {"type":"text-delta","id":"1","delta":"Hello!"}

        ",
          "data: {"type":"text-end","id":"1"}

        ",
          "data: {"type":"file","mediaType":"image/jpeg","url":"data:image/jpeg;base64,QkFVRw=="}

        ",
          "data: {"type":"finish-step"}

        ",
          "data: {"type":"finish","finishReason":"stop"}

        ",
          "data: [DONE]

        ",
        ]
      `);
    });
  });

  describe('result.pipeTextStreamToResponse', async () => {
    it('should write text deltas to a Node.js response-like object', async () => {
      const mockResponse = createMockServerResponse();

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-delta', id: '1', delta: ', ' },
            { type: 'text-delta', id: '1', delta: 'world!' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
      });

      result.pipeTextStreamToResponse(mockResponse);

      await mockResponse.waitForEnd();

      expect(mockResponse.statusCode).toBe(200);
      expect(mockResponse.headers).toMatchInlineSnapshot(`
        {
          "content-type": "text/plain; charset=utf-8",
        }
      `);
      expect(mockResponse.getDecodedChunks()).toEqual([
        'Hello',
        ', ',
        'world!',
      ]);
    });
  });

  describe('result.toUIMessageStream', () => {
    it.each([undefined, 'json', 'text'] as const)(
      'should preserve tool input encoding %s in full and UI streams',
      async inputEncoding => {
        const input = 'text("probe");\n';
        const delta = inputEncoding === 'text' ? input : JSON.stringify(input);
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              {
                type: 'tool-input-start',
                id: 'call-1',
                toolName: 'exec',
                inputEncoding,
              },
              { type: 'tool-input-delta', id: 'call-1', delta },
              { type: 'tool-input-end', id: 'call-1' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'exec',
                input: JSON.stringify(input),
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
                usage: testUsage,
              },
            ]),
          }),
          tools: {
            exec: dynamicTool({
              inputSchema: z.string(),
              execute: async input => input,
            }),
          },
          prompt: 'test-input',
        });

        const fullStream = await convertAsyncIterableToArray(result.fullStream);
        expect(fullStream).toContainEqual(
          expect.objectContaining({ type: 'tool-input-start', inputEncoding }),
        );

        const chunks = await convertReadableStreamToArray(
          result.toUIMessageStream(),
        );
        expect(chunks.find(chunk => chunk.type === 'tool-input-start')).toEqual(
          {
            type: 'tool-input-start',
            toolCallId: 'call-1',
            toolName: 'exec',
            dynamic: true,
            ...(inputEncoding != null ? { inputEncoding } : {}),
          },
        );
        expect(chunks).toContainEqual({
          type: 'tool-input-delta',
          toolCallId: 'call-1',
          inputTextDelta: delta,
        });
        expect(chunks).toContainEqual(
          expect.objectContaining({ type: 'tool-input-available', input }),
        );
      },
    );

    it('should include tool metadata in ui message stream chunks', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'test-tool',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          'test-tool': dynamicTool({
            metadata: { clientName: 'MyMCPClient' },
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'result',
          }),
        },
        prompt: 'test-input',
      });

      const chunks = await convertReadableStreamToArray(
        result.toUIMessageStream(),
      );

      expect(chunks.find(chunk => chunk.type === 'tool-input-available'))
        .toMatchInlineSnapshot(`
        {
          "dynamic": true,
          "input": {
            "value": "value",
          },
          "toolCallId": "call-1",
          "toolMetadata": {
            "clientName": "MyMCPClient",
          },
          "toolName": "test-tool",
          "type": "tool-input-available",
        }
      `);
    });

    it('should create a ui message stream', async () => {
      const onFinish = vi.fn();
      const result = streamText({
        model: createTestModel(),
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream({ onFinish });

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hello",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": ", ",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": "world!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
      expect(onFinish).toHaveBeenCalledTimes(1);
      expect(onFinish.mock.calls[0][0].outcome).toEqual({
        status: 'completed',
      });
    });

    it('should report provider stream failures as failed exactly once', async () => {
      const sourceError = new Error('provider stream failed');
      const onFinish = vi.fn();
      const result = streamText({
        model: createTestModel({
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              });
              queueMicrotask(() => controller.error(sourceError));
            },
          }),
        }),
        ...defaultSettings(),
      });

      await expect(
        convertReadableStreamToArray(result.toUIMessageStream({ onFinish })),
      ).rejects.toBe(sourceError);

      expect(onFinish).toHaveBeenCalledTimes(1);
      expect(onFinish.mock.calls[0][0].outcome).toEqual({
        status: 'failed',
        error: sourceError,
      });
    });

    it('should report UI message conversion failures as failed exactly once', async () => {
      const conversionError = new Error('UI message conversion failed');
      const onFinish = vi.fn();
      const result = streamText({
        model: createTestModel(),
        ...defaultSettings(),
      });

      await expect(
        convertReadableStreamToArray(
          result.toUIMessageStream({
            messageMetadata: () => {
              throw conversionError;
            },
            onFinish,
          }),
        ),
      ).rejects.toBe(conversionError);

      expect(onFinish).toHaveBeenCalledTimes(1);
      expect(onFinish.mock.calls[0][0].outcome).toEqual({
        status: 'failed',
        error: conversionError,
      });
    });

    it('should create a ui message stream with provider metadata', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'stream-start',
              warnings: [],
            },
            {
              type: 'reasoning-start',
              id: 'r1',
              providerMetadata: { testProvider: { signature: 'r1' } },
            },
            {
              type: 'reasoning-delta',
              id: 'r1',
              delta: 'Hello',
              providerMetadata: { testProvider: { signature: 'r2' } },
            },
            {
              type: 'reasoning-delta',
              id: 'r1',
              delta: ', ',
              providerMetadata: { testProvider: { signature: 'r3' } },
            },
            {
              type: 'reasoning-end',
              id: 'r1',
              providerMetadata: { testProvider: { signature: 'r4' } },
            },
            {
              type: 'text-start',
              id: '1',
              providerMetadata: { testProvider: { signature: '1' } },
            },
            {
              type: 'text-delta',
              id: '1',
              delta: 'Hello',
              providerMetadata: { testProvider: { signature: '2' } },
            },
            {
              type: 'text-delta',
              id: '1',
              delta: ', ',
              providerMetadata: { testProvider: { signature: '3' } },
            },
            {
              type: 'text-delta',
              id: '1',
              delta: 'world!',
              providerMetadata: { testProvider: { signature: '4' } },
            },
            {
              type: 'text-end',
              id: '1',
              providerMetadata: { testProvider: { signature: '5' } },
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream();

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "id": "r1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "r1",
                },
              },
              "type": "reasoning-start",
            },
            {
              "delta": "Hello",
              "id": "r1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "r2",
                },
              },
              "type": "reasoning-delta",
            },
            {
              "delta": ", ",
              "id": "r1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "r3",
                },
              },
              "type": "reasoning-delta",
            },
            {
              "id": "r1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "r4",
                },
              },
              "type": "reasoning-end",
            },
            {
              "id": "1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1",
                },
              },
              "type": "text-start",
            },
            {
              "delta": "Hello",
              "id": "1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "2",
                },
              },
              "type": "text-delta",
            },
            {
              "delta": ", ",
              "id": "1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "3",
                },
              },
              "type": "text-delta",
            },
            {
              "delta": "world!",
              "id": "1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "4",
                },
              },
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "5",
                },
              },
              "type": "text-end",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
    });

    it('should send tool call, tool call stream start, tool call deltas, and tool result stream parts', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'tool-input-start', id: 'call-1', toolName: 'tool1' },
            { type: 'tool-input-delta', id: 'call-1', delta: '{ "value":' },
            { type: 'tool-input-delta', id: 'call-1', delta: ' "value" }' },
            { type: 'tool-input-end', id: 'call-1' },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          },
        },
        ...defaultSettings(),
      });

      expect(
        await convertReadableStreamToArray(result.toUIMessageStream()),
      ).toMatchSnapshot();
    });

    it('should send message metadata as defined in the metadata function', async () => {
      const result = streamText({
        model: createTestModel(),
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream({
        messageMetadata: mockValues(
          { key1: 'value1' },
          { key2: 'value2' },
          { key3: 'value3' },
          { key4: 'value4' },
          { key5: 'value5' },
          { key6: 'value6' },
          { key7: 'value7' },
          { key8: 'value8' },
        ),
      });

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "messageMetadata": {
                "key1": "value1",
              },
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "messageMetadata": {
                "key2": "value2",
              },
              "type": "message-metadata",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "messageMetadata": {
                "key3": "value3",
              },
              "type": "message-metadata",
            },
            {
              "delta": "Hello",
              "id": "1",
              "type": "text-delta",
            },
            {
              "messageMetadata": {
                "key4": "value4",
              },
              "type": "message-metadata",
            },
            {
              "delta": ", ",
              "id": "1",
              "type": "text-delta",
            },
            {
              "messageMetadata": {
                "key5": "value5",
              },
              "type": "message-metadata",
            },
            {
              "delta": "world!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "messageMetadata": {
                "key6": "value6",
              },
              "type": "message-metadata",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "messageMetadata": {
                "key7": "value7",
              },
              "type": "message-metadata",
            },
            {
              "type": "finish-step",
            },
            {
              "messageMetadata": {
                "key8": "value8",
              },
              "type": "message-metadata",
            },
            {
              "finishReason": "stop",
              "messageMetadata": {
                "key8": "value8",
              },
              "type": "finish",
            },
          ]
        `);
    });

    it('should mask error messages by default', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'error', error: 'error' },
          ]),
        }),
        ...defaultSettings(),
        onError: () => {},
      });

      const uiMessageStream = result.toUIMessageStream();

      expect(
        await convertReadableStreamToArray(uiMessageStream),
      ).toMatchSnapshot();
    });

    it('should support custom error messages', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'error', error: 'error' },
          ]),
        }),
        ...defaultSettings(),
        onError: () => {},
      });

      const uiMessageStream = result.toUIMessageStream({
        onError: error => `custom error message: ${error}`,
      });

      expect(
        await convertReadableStreamToArray(uiMessageStream),
      ).toMatchSnapshot();
    });

    it('should omit message finish event when sendFinish is false', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello, World!' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream({ sendFinish: false });

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hello, World!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "type": "finish-step",
            },
          ]
        `);
    });

    it('should omit message start event when sendStart is false', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello, World!' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream({ sendStart: false });

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start-step",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hello, World!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
    });

    it('should omit reasoning content when sendReasoning is false', async () => {
      const result = streamText({
        model: modelWithReasoning,
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream({
        sendReasoning: false,
      });

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hi",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": " there!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "0987654321",
                },
              },
              "type": "text-end",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
    });

    it('should send reasoning content when sendReasoning is true', async () => {
      const result = streamText({
        model: modelWithReasoning,
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream({ sendReasoning: true });

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "id": "1",
              "type": "reasoning-start",
            },
            {
              "delta": "I will open the conversation",
              "id": "1",
              "type": "reasoning-delta",
            },
            {
              "delta": " with witty banter.",
              "id": "1",
              "type": "reasoning-delta",
            },
            {
              "delta": "",
              "id": "1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1234567890",
                },
              },
              "type": "reasoning-delta",
            },
            {
              "id": "1",
              "type": "reasoning-end",
            },
            {
              "id": "2",
              "providerMetadata": {
                "testProvider": {
                  "redactedData": "redacted-reasoning-data",
                },
              },
              "type": "reasoning-start",
            },
            {
              "id": "2",
              "type": "reasoning-end",
            },
            {
              "id": "3",
              "type": "reasoning-start",
            },
            {
              "delta": " Once the user has relaxed,",
              "id": "3",
              "type": "reasoning-delta",
            },
            {
              "delta": " I will pry for valuable information.",
              "id": "3",
              "type": "reasoning-delta",
            },
            {
              "id": "3",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1234567890",
                },
              },
              "type": "reasoning-end",
            },
            {
              "id": "4",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1234567890",
                },
              },
              "type": "reasoning-start",
            },
            {
              "delta": " I need to think about",
              "id": "4",
              "type": "reasoning-delta",
            },
            {
              "delta": " this problem carefully.",
              "id": "4",
              "type": "reasoning-delta",
            },
            {
              "id": "5",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1234567890",
                },
              },
              "type": "reasoning-start",
            },
            {
              "delta": " The best solution",
              "id": "5",
              "type": "reasoning-delta",
            },
            {
              "delta": " requires careful",
              "id": "5",
              "type": "reasoning-delta",
            },
            {
              "delta": " consideration of all factors.",
              "id": "5",
              "type": "reasoning-delta",
            },
            {
              "id": "4",
              "providerMetadata": {
                "testProvider": {
                  "signature": "0987654321",
                },
              },
              "type": "reasoning-end",
            },
            {
              "id": "5",
              "providerMetadata": {
                "testProvider": {
                  "signature": "0987654321",
                },
              },
              "type": "reasoning-end",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hi",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": " there!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "0987654321",
                },
              },
              "type": "text-end",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
    });

    it('should send source content when sendSources is true', async () => {
      const result = streamText({
        model: modelWithSources,
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream({ sendSources: true });

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "providerMetadata": {
                "provider": {
                  "custom": "value",
                },
              },
              "sourceId": "123",
              "title": "Example",
              "type": "source-url",
              "url": "https://example.com",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hello!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "providerMetadata": {
                "provider": {
                  "custom": "value2",
                },
              },
              "sourceId": "456",
              "title": "Example 2",
              "type": "source-url",
              "url": "https://example.com/2",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
    });

    it('should send document source content when sendSources is true', async () => {
      const result = streamText({
        model: modelWithDocumentSources,
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream({ sendSources: true });

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "filename": "example.pdf",
              "mediaType": "application/pdf",
              "providerMetadata": {
                "provider": {
                  "custom": "doc-value",
                },
              },
              "sourceId": "doc-123",
              "title": "Document Example",
              "type": "source-document",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hello from document!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "filename": undefined,
              "mediaType": "text/plain",
              "providerMetadata": {
                "provider": {
                  "custom": "doc-value2",
                },
              },
              "sourceId": "doc-456",
              "title": "Text Document",
              "type": "source-document",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
    });

    it('should send file content', async () => {
      const result = streamText({
        model: modelWithFiles,
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream();

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "mediaType": "text/plain",
              "type": "file",
              "url": "data:text/plain;base64,Hello World",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hello!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "mediaType": "image/jpeg",
              "type": "file",
              "url": "data:image/jpeg;base64,QkFVRw==",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
    });

    it('should send file content with providerMetadata', async () => {
      const result = streamText({
        model: modelWithFilesAndProviderMetadata,
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream();
      const parts = await convertReadableStreamToArray(uiMessageStream);
      const fileParts = parts.filter(
        (p: Record<string, unknown>) => p.type === 'file',
      );

      expect(fileParts).toMatchInlineSnapshot(`
        [
          {
            "mediaType": "text/plain",
            "providerMetadata": {
              "testProvider": {
                "signature": "sig-1",
              },
            },
            "type": "file",
            "url": "data:text/plain;base64,Hello World",
          },
          {
            "mediaType": "image/jpeg",
            "type": "file",
            "url": "data:image/jpeg;base64,QkFVRw==",
          },
        ]
      `);
    });

    it('should not generate a new message id when onFinish is provided and generateMessageId is not provided', async () => {
      const result = streamText({
        model: createTestModel(),
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream({
        onFinish: () => {}, // provided onFinish should trigger a new message id
      });

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hello",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": ", ",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": "world!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
    });

    it('should generate a new message id when generateMessageId is provided', async () => {
      const result = streamText({
        model: createTestModel(),
        ...defaultSettings(),
      });

      const uiMessageStream = result.toUIMessageStream({
        generateMessageId: mockId({ prefix: 'message' }),
      });

      expect(await convertReadableStreamToArray(uiMessageStream))
        .toMatchInlineSnapshot(`
          [
            {
              "messageId": "message-0",
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hello",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": ", ",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": "world!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
    });

    it('should call onFinish when reader.cancel() is called', async () => {
      const onFinishCallback = vi.fn();

      const model = new MockLanguageModelV3({
        doStream: async () => ({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'msg-2',
              modelId: 'test-model',
              timestamp: new Date(),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Streaming' },
            { type: 'text-delta', id: '1', delta: ' content' },
            { type: 'text-delta', id: '1', delta: ' that' },
            { type: 'text-delta', id: '1', delta: ' will' },
            { type: 'text-delta', id: '1', delta: ' be' },
            { type: 'text-delta', id: '1', delta: ' cancelled' },
          ]),
        }),
      });

      const result = streamText({
        model,
        prompt: 'Generate content',
      });

      const uiStream = result.toUIMessageStream({
        onFinish: onFinishCallback,
      });

      const reader = uiStream.getReader();
      const chunks = [];
      for (let i = 0; i < 4; i++) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
      }

      await reader.cancel();
      reader.releaseLock();

      expect(onFinishCallback).toHaveBeenCalledTimes(1);
      const callArgs = onFinishCallback.mock.calls[0][0];
      expect(callArgs.responseMessage).toBeDefined();
      expect(callArgs.responseMessage.role).toBe('assistant');
      const textPart = callArgs.responseMessage.parts.find(
        (p: any) => p.type === 'text',
      );
      expect(textPart).toBeDefined();
      expect(textPart.text).toContain('Streaming'); // Partial content
      expect(textPart.state).toBe('streaming');
      expect(callArgs.isAborted).toBe(false); // Stream was cancelled, not aborted
      expect(callArgs.outcome).toEqual({ status: 'unknown' });
    });

    it('should call onFinish when async iteration stops mid-stream', async () => {
      const onFinishCallback = vi.fn();

      const model = new MockLanguageModelV3({
        doStream: async () => ({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'msg-4',
              modelId: 'test-model',
              timestamp: new Date(),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'First' },
            { type: 'text-delta', id: '1', delta: ' chunk' },
            { type: 'text-delta', id: '1', delta: ' of' },
            { type: 'text-delta', id: '1', delta: ' text' },
            { type: 'text-delta', id: '1', delta: ' that' },
            { type: 'text-delta', id: '1', delta: ' will' },
            { type: 'text-delta', id: '1', delta: ' be' },
            { type: 'text-delta', id: '1', delta: ' interrupted' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: {
                inputTokens: {
                  total: 10,
                  noCache: 10,
                  cacheRead: 0,
                  cacheWrite: 0,
                },
                outputTokens: { total: 5, text: 5, reasoning: 0 },
              },
            },
          ]),
        }),
      });

      const result = streamText({
        model,
        prompt: 'Generate text',
      });

      const uiStream = result.toUIMessageStream({
        onFinish: onFinishCallback,
        generateMessageId: () => 'msg-async-iter',
      });

      let chunkCount = 0;
      const collectedChunks: any[] = [];

      for await (const chunk of uiStream) {
        collectedChunks.push(chunk);
        chunkCount++;

        if (chunkCount >= 5) {
          break;
        }
      }

      expect(chunkCount).toBe(5);
      expect(collectedChunks).toHaveLength(5);

      expect(onFinishCallback).toHaveBeenCalledTimes(1);
      const callArgs = onFinishCallback.mock.calls[0][0];
      expect(callArgs.responseMessage.id).toBe('msg-async-iter');
      expect(callArgs.responseMessage.role).toBe('assistant');

      const textPart = callArgs.responseMessage.parts.find(
        (p: any) => p.type === 'text',
      );
      expect(textPart).toBeDefined();
      expect(textPart.text).toContain('First chunk'); // Should have at least the first parts
      expect(textPart.state).toBe('streaming');
      expect(callArgs.isAborted).toBe(false); // No explicit abort, just stopped iteration
    });

    it('should call onFinish when stream is aborted via AbortController', async () => {
      const onFinishCallback = vi.fn();
      const abortController = new AbortController();

      const model = new MockLanguageModelV3({
        doStream: async ({ abortSignal }) => {
          const stream = new ReadableStream({
            async start(controller) {
              const onAbort = () => {
                controller.error(new DOMException('Aborted', 'AbortError'));
              };
              abortSignal?.addEventListener('abort', onAbort, { once: true });

              controller.enqueue({
                type: 'response-metadata',
                id: 'msg-1',
                modelId: 'test-model',
                timestamp: new Date(),
              });
              controller.enqueue({ type: 'text-start', id: '1' });
              controller.enqueue({
                type: 'text-delta',
                id: '1',
                delta: 'Hello',
              });
              controller.enqueue({
                type: 'text-delta',
                id: '1',
                delta: ' world',
              });

              await new Promise(resolve => setTimeout(resolve, 10));

              if (!abortSignal?.aborted) {
                controller.enqueue({
                  type: 'text-delta',
                  id: '1',
                  delta: ' from AI',
                });
                controller.enqueue({ type: 'text-end', id: '1' });
                controller.enqueue({
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
                });
                controller.close();
              }
            },
          });

          return { stream };
        },
      });

      const result = streamText({
        model,
        prompt: 'Say hello',
        abortSignal: abortController.signal,
      });

      const uiStream = result.toUIMessageStream({
        onFinish: onFinishCallback,
      });

      const reader = uiStream.getReader();
      const chunks = [];

      for (let i = 0; i < 3; i++) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
      }

      abortController.abort();
      const { value: chunkAfterAbort } = await reader.read();

      if (nodeVersionIs24_15) {
        expect(chunkAfterAbort?.type).toBe('text-delta');

        const { value: secondChunkAfterAbort } = await reader.read();
        expect(secondChunkAfterAbort?.type).toBe('text-delta');

        const { value: abortChunk } = await reader.read();
        expect(abortChunk?.type).toBe('abort');
      } else {
        expect(chunkAfterAbort?.type).toBe('abort');
      }

      while (true) {
        const { done } = await reader.read();
        if (done) break;
      }

      expect(onFinishCallback).toHaveBeenCalledTimes(1);
      const callArgs = onFinishCallback.mock.calls[0][0];
      expect(callArgs.responseMessage).toBeDefined();
      expect(callArgs.responseMessage.role).toBe('assistant');
      const textPart = callArgs.responseMessage.parts.find(
        (p: any) => p.type === 'text',
      );
      expect(textPart).toBeDefined();
      expect(textPart.text).toBe(nodeVersionIs24_15 ? 'Hello world' : '');
      expect(callArgs.isAborted).toBe(true); // Stream was aborted
      expect(callArgs.outcome).toEqual({ status: 'aborted' });

      reader.releaseLock();
    });

    it('should NOT call onFinish when for-await loop breaks early', async () => {
      const onFinish = vi.fn();

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-delta', id: '1', delta: ' World' },
            { type: 'text-delta', id: '1', delta: '!' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
        onFinish,
      });

      // Get the UI message stream and break after third chunk
      const stream = result.toUIMessageStream();
      let chunkCount = 0;

      for await (const chunk of stream) {
        chunkCount++;
        if (chunkCount === 3) {
          break; // Break the iteration early, simulating cancellation
        }
      }

      // Verify that onFinish was NOT called when stream was cancelled
      expect(onFinish).not.toHaveBeenCalled();
    });

    it('should NOT call onFinish when reader.cancel() is called', async () => {
      const onFinishCallback = vi.fn();

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-delta', id: '1', delta: ' World' },
            { type: 'text-delta', id: '1', delta: '!' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
        onFinish: onFinishCallback,
      });

      const uiStream = result.toUIMessageStream();

      const reader = uiStream.getReader();
      const chunks = [];
      for (let i = 0; i < 4; i++) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
      }

      await reader.cancel();
      reader.releaseLock();

      // Verify that onFinish was NOT called when stream was cancelled
      expect(onFinishCallback).not.toHaveBeenCalled();
    });
  });

  describe('result.toUIMessageStreamResponse', () => {
    it('should create a Response with a data stream', async () => {
      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
      });

      const response = result.toUIMessageStreamResponse();

      expect(response.status).toStrictEqual(200);
      expect(Object.fromEntries(response.headers.entries()))
        .toMatchInlineSnapshot(`
          {
            "cache-control": "no-cache",
            "connection": "keep-alive",
            "content-type": "text/event-stream",
            "x-accel-buffering": "no",
            "x-vercel-ai-ui-message-stream": "v1",
          }
        `);

      expect(await convertResponseStreamToArray(response))
        .toMatchInlineSnapshot(`
          [
            "data: {"type":"start"}

          ",
            "data: {"type":"start-step"}

          ",
            "data: {"type":"text-start","id":"1"}

          ",
            "data: {"type":"text-delta","id":"1","delta":"Hello"}

          ",
            "data: {"type":"text-delta","id":"1","delta":", "}

          ",
            "data: {"type":"text-delta","id":"1","delta":"world!"}

          ",
            "data: {"type":"text-end","id":"1"}

          ",
            "data: {"type":"finish-step"}

          ",
            "data: {"type":"finish","finishReason":"stop"}

          ",
            "data: [DONE]

          ",
          ]
        `);
    });

    it('should create a Response with a data stream and custom headers', async () => {
      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
      });

      const response = result.toUIMessageStreamResponse({
        status: 201,
        statusText: 'foo',
        headers: {
          'custom-header': 'custom-value',
        },
      });

      expect(response.status).toStrictEqual(201);
      expect(response.statusText).toStrictEqual('foo');
      expect(Object.fromEntries(response.headers.entries()))
        .toMatchInlineSnapshot(`
          {
            "cache-control": "no-cache",
            "connection": "keep-alive",
            "content-type": "text/event-stream",
            "custom-header": "custom-value",
            "x-accel-buffering": "no",
            "x-vercel-ai-ui-message-stream": "v1",
          }
        `);
      expect(await convertResponseStreamToArray(response))
        .toMatchInlineSnapshot(`
          [
            "data: {"type":"start"}

          ",
            "data: {"type":"start-step"}

          ",
            "data: {"type":"text-start","id":"1"}

          ",
            "data: {"type":"text-delta","id":"1","delta":"Hello"}

          ",
            "data: {"type":"text-delta","id":"1","delta":", "}

          ",
            "data: {"type":"text-delta","id":"1","delta":"world!"}

          ",
            "data: {"type":"text-end","id":"1"}

          ",
            "data: {"type":"finish-step"}

          ",
            "data: {"type":"finish","finishReason":"stop"}

          ",
            "data: [DONE]

          ",
          ]
        `);
    });

    it('should mask error messages by default', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'error', error: 'error' },
          ]),
        }),
        prompt: 'test-input',
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
        onError: () => {},
      });

      const response = result.toUIMessageStreamResponse();

      expect(await convertResponseStreamToArray(response)).toMatchSnapshot();
    });

    it('should support custom error messages', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'error', error: 'error' },
          ]),
        }),
        prompt: 'test-input',
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
        onError: () => {},
      });

      const response = result.toUIMessageStreamResponse({
        onError: error => `custom error message: ${error}`,
      });

      expect(await convertResponseStreamToArray(response)).toMatchSnapshot();
    });
  });

  describe('result.toTextStreamResponse', () => {
    it('should create a Response with a text stream', async () => {
      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
      });

      const response = result.toTextStreamResponse();

      expect(response.status).toStrictEqual(200);
      expect(Object.fromEntries(response.headers.entries())).toStrictEqual({
        'content-type': 'text/plain; charset=utf-8',
      });
      expect(await convertResponseStreamToArray(response)).toStrictEqual([
        'Hello',
        ', ',
        'world!',
      ]);
    });
  });

  describe('result.consumeStream', () => {
    it('should ignore AbortError during stream consumption', async () => {
      const result = streamText({
        model: createTestModel({
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'text-start', id: '1' });
              controller.enqueue({
                type: 'text-delta',
                id: '1',
                delta: 'Hello',
              });
              queueMicrotask(() => {
                controller.error(
                  Object.assign(new Error('Stream aborted'), {
                    name: 'AbortError',
                  }),
                );
              });
            },
          }),
        }),
        prompt: 'test-input',
      });

      await expect(result.consumeStream()).resolves.not.toThrow();
    });

    it('should ignore ResponseAborted error during stream consumption', async () => {
      const result = streamText({
        model: createTestModel({
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'text-start', id: '1' });
              controller.enqueue({
                type: 'text-delta',
                id: '1',
                delta: 'Hello',
              });
              queueMicrotask(() => {
                controller.error(
                  Object.assign(new Error('Response aborted'), {
                    name: 'ResponseAborted',
                  }),
                );
              });
            },
          }),
        }),
        prompt: 'test-input',
      });

      await expect(result.consumeStream()).resolves.not.toThrow();
    });

    it('should ignore any errors during stream consumption', async () => {
      const result = streamText({
        model: createTestModel({
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'text-start', id: '1' });
              controller.enqueue({
                type: 'text-delta',
                id: '1',
                delta: 'Hello',
              });
              queueMicrotask(() => {
                controller.error(Object.assign(new Error('Some error')));
              });
            },
          }),
        }),
        prompt: 'test-input',
      });

      await expect(result.consumeStream()).resolves.not.toThrow();
    });

    it('should call the onError callback with the error', async () => {
      const onErrorCallback = vi.fn();
      const result = streamText({
        model: createTestModel({
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'text-start', id: '1' });
              controller.enqueue({
                type: 'text-delta',
                id: '1',
                delta: 'Hello',
              });
              queueMicrotask(() => {
                controller.error(Object.assign(new Error('Some error')));
              });
            },
          }),
        }),
        prompt: 'test-input',
      });

      await expect(
        result.consumeStream({ onError: onErrorCallback }),
      ).resolves.not.toThrow();
      expect(onErrorCallback).toHaveBeenCalledWith(new Error('Some error'));
    });
  });

  describe('multiple stream consumption', () => {
    it('should support text stream, ai stream, full stream on single result object', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-delta', id: '1', delta: ', ' },
            { type: 'text-delta', id: '1', delta: 'world!' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
      });

      expect({
        textStream: await convertAsyncIterableToArray(result.textStream),
        fullStream: await convertAsyncIterableToArray(result.fullStream),
        uiMessageStream: await convertReadableStreamToArray(
          result.toUIMessageStream(),
        ),
      }).toMatchInlineSnapshot(`
        {
          "fullStream": [
            {
              "type": "start",
            },
            {
              "request": {},
              "type": "start-step",
              "warnings": [],
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "Hello",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": ", ",
              "type": "text-delta",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "world!",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "finishReason": "stop",
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "response": {
                "headers": undefined,
                "id": "id-0",
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "type": "finish-step",
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
            },
            {
              "finishReason": "stop",
              "rawFinishReason": "stop",
              "totalUsage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "type": "finish",
            },
          ],
          "textStream": [
            "Hello",
            ", ",
            "world!",
          ],
          "uiMessageStream": [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "Hello",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": ", ",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": "world!",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ],
        }
      `);
    });
  });

  describe('result.warnings', () => {
    it('should resolve with warnings', async () => {
      const result = streamText({
        model: createTestModel({
          warnings: [{ type: 'other', message: 'test-warning' }],
        }),
        prompt: 'test-input',
      });

      expect(await result.warnings).toStrictEqual([
        { type: 'other', message: 'test-warning' },
      ]);
    });
  });

  describe('result.usage', () => {
    it('should resolve with token usage', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
      });

      expect(await result.usage).toMatchInlineSnapshot(`
        {
          "cachedInputTokens": undefined,
          "inputTokenDetails": {
            "cacheReadTokens": undefined,
            "cacheWriteTokens": undefined,
            "noCacheTokens": 3,
          },
          "inputTokens": 3,
          "outputTokenDetails": {
            "reasoningTokens": undefined,
            "textTokens": 10,
          },
          "outputTokens": 10,
          "raw": undefined,
          "reasoningTokens": undefined,
          "totalTokens": 13,
        }
      `);
    });
  });

  describe('result.finishReason', () => {
    it('should resolve with finish reason', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
      });

      expect(await result.finishReason).toStrictEqual('stop');
    });
  });

  describe('result.providerMetadata', () => {
    it('should resolve with provider metadata', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
              providerMetadata: {
                testProvider: { testKey: 'testValue' },
              },
            },
          ]),
        }),
        prompt: 'test-input',
      });

      expect(await result.providerMetadata).toStrictEqual({
        testProvider: { testKey: 'testValue' },
      });
    });
  });

  describe('result.response.messages', () => {
    it('should contain reasoning', async () => {
      const result = streamText({
        model: modelWithReasoning,
        ...defaultSettings(),
      });

      expect((await result.response).messages).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "providerOptions": {
                  "testProvider": {
                    "signature": "1234567890",
                  },
                },
                "text": "I will open the conversation with witty banter.",
                "type": "reasoning",
              },
              {
                "providerOptions": {
                  "testProvider": {
                    "redactedData": "redacted-reasoning-data",
                  },
                },
                "text": "",
                "type": "reasoning",
              },
              {
                "providerOptions": {
                  "testProvider": {
                    "signature": "1234567890",
                  },
                },
                "text": " Once the user has relaxed, I will pry for valuable information.",
                "type": "reasoning",
              },
              {
                "providerOptions": {
                  "testProvider": {
                    "signature": "0987654321",
                  },
                },
                "text": " I need to think about this problem carefully.",
                "type": "reasoning",
              },
              {
                "providerOptions": {
                  "testProvider": {
                    "signature": "0987654321",
                  },
                },
                "text": " The best solution requires careful consideration of all factors.",
                "type": "reasoning",
              },
              {
                "providerOptions": {
                  "testProvider": {
                    "signature": "0987654321",
                  },
                },
                "text": "Hi there!",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });
  });

  describe('result.request', () => {
    it('should resolve with request information by default', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
          request: { body: 'test body' },
        }),
        prompt: 'test-input',
      });

      expect(await result.request).toStrictEqual({
        body: 'test body',
      });
    });

    it('should exclude request body when retention.requestBody is false', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
          request: { body: 'test body' },
        }),
        prompt: 'test-input',
        experimental_include: { requestBody: false },
      });

      expect(await result.request).toStrictEqual({
        body: undefined,
      });
    });
  });

  describe('result.response', () => {
    it('should resolve with response information', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
          response: { headers: { call: '2' } },
        }),
        ...defaultSettings(),
      });

      expect(await result.response).toMatchInlineSnapshot(`
        {
          "headers": {
            "call": "2",
          },
          "id": "id-0",
          "messages": [
            {
              "content": [
                {
                  "providerOptions": undefined,
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
          "modelId": "mock-model-id",
          "timestamp": 1970-01-01T00:00:00.000Z,
        }
      `);
    });
  });

  describe('result.text', () => {
    it('should resolve with full text', async () => {
      const result = streamText({
        model: createTestModel(),
        ...defaultSettings(),
      });

      expect(await result.text).toMatchSnapshot();
    });
  });

  describe('result.reasoningText', () => {
    it('should contain reasoning text from model response', async () => {
      const result = streamText({
        model: modelWithReasoning,
        ...defaultSettings(),
      });

      expect(await result.reasoningText).toMatchSnapshot();
    });
  });

  describe('result.reasoning', () => {
    it('should contain reasoning from model response', async () => {
      const result = streamText({
        model: modelWithReasoning,
        ...defaultSettings(),
      });

      expect(await result.reasoning).toMatchSnapshot();
    });
  });

  describe('result.sources', () => {
    it('should contain sources', async () => {
      const result = streamText({
        model: modelWithSources,
        ...defaultSettings(),
      });

      expect(await result.sources).toMatchSnapshot();
    });
  });

  describe('result.files', () => {
    it('should contain files', async () => {
      const result = streamText({
        model: modelWithFiles,
        ...defaultSettings(),
      });

      expect(await result.files).toMatchSnapshot();
    });
  });

  describe('result.steps', () => {
    it('should add the reasoning from the model response to the step result', async () => {
      const result = streamText({
        model: modelWithReasoning,
        ...defaultSettings(),
      });

      expect(await result.steps).toMatchInlineSnapshot(`
        [
          DefaultStepResult {
            "content": [
              {
                "providerMetadata": {
                  "testProvider": {
                    "signature": "1234567890",
                  },
                },
                "text": "I will open the conversation with witty banter.",
                "type": "reasoning",
              },
              {
                "providerMetadata": {
                  "testProvider": {
                    "redactedData": "redacted-reasoning-data",
                  },
                },
                "text": "",
                "type": "reasoning",
              },
              {
                "providerMetadata": {
                  "testProvider": {
                    "signature": "1234567890",
                  },
                },
                "text": " Once the user has relaxed, I will pry for valuable information.",
                "type": "reasoning",
              },
              {
                "providerMetadata": {
                  "testProvider": {
                    "signature": "0987654321",
                  },
                },
                "text": " I need to think about this problem carefully.",
                "type": "reasoning",
              },
              {
                "providerMetadata": {
                  "testProvider": {
                    "signature": "0987654321",
                  },
                },
                "text": " The best solution requires careful consideration of all factors.",
                "type": "reasoning",
              },
              {
                "providerMetadata": {
                  "testProvider": {
                    "signature": "0987654321",
                  },
                },
                "text": "Hi there!",
                "type": "text",
              },
            ],
            "experimental_context": undefined,
            "finishReason": "stop",
            "functionId": undefined,
            "metadata": undefined,
            "model": {
              "modelId": "mock-model-id",
              "provider": "mock-provider",
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "request": {},
            "response": {
              "headers": undefined,
              "id": "id-0",
              "messages": [
                {
                  "content": [
                    {
                      "providerOptions": {
                        "testProvider": {
                          "signature": "1234567890",
                        },
                      },
                      "text": "I will open the conversation with witty banter.",
                      "type": "reasoning",
                    },
                    {
                      "providerOptions": {
                        "testProvider": {
                          "redactedData": "redacted-reasoning-data",
                        },
                      },
                      "text": "",
                      "type": "reasoning",
                    },
                    {
                      "providerOptions": {
                        "testProvider": {
                          "signature": "1234567890",
                        },
                      },
                      "text": " Once the user has relaxed, I will pry for valuable information.",
                      "type": "reasoning",
                    },
                    {
                      "providerOptions": {
                        "testProvider": {
                          "signature": "0987654321",
                        },
                      },
                      "text": " I need to think about this problem carefully.",
                      "type": "reasoning",
                    },
                    {
                      "providerOptions": {
                        "testProvider": {
                          "signature": "0987654321",
                        },
                      },
                      "text": " The best solution requires careful consideration of all factors.",
                      "type": "reasoning",
                    },
                    {
                      "providerOptions": {
                        "testProvider": {
                          "signature": "0987654321",
                        },
                      },
                      "text": "Hi there!",
                      "type": "text",
                    },
                  ],
                  "role": "assistant",
                },
              ],
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "stepNumber": 0,
            "usage": {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 3,
              },
              "inputTokens": 3,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "reasoningTokens": undefined,
              "totalTokens": 13,
            },
            "warnings": [],
          },
        ]
      `);
    });

    it('should add the sources from the model response to the step result', async () => {
      const result = streamText({
        model: modelWithSources,
        ...defaultSettings(),
      });

      expect(await result.steps).toMatchInlineSnapshot(`
        [
          DefaultStepResult {
            "content": [
              {
                "id": "123",
                "providerMetadata": {
                  "provider": {
                    "custom": "value",
                  },
                },
                "sourceType": "url",
                "title": "Example",
                "type": "source",
                "url": "https://example.com",
              },
              {
                "providerMetadata": undefined,
                "text": "Hello!",
                "type": "text",
              },
              {
                "id": "456",
                "providerMetadata": {
                  "provider": {
                    "custom": "value2",
                  },
                },
                "sourceType": "url",
                "title": "Example 2",
                "type": "source",
                "url": "https://example.com/2",
              },
            ],
            "experimental_context": undefined,
            "finishReason": "stop",
            "functionId": undefined,
            "metadata": undefined,
            "model": {
              "modelId": "mock-model-id",
              "provider": "mock-provider",
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "request": {},
            "response": {
              "headers": undefined,
              "id": "id-0",
              "messages": [
                {
                  "content": [
                    {
                      "providerOptions": undefined,
                      "text": "Hello!",
                      "type": "text",
                    },
                  ],
                  "role": "assistant",
                },
              ],
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "stepNumber": 0,
            "usage": {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 3,
              },
              "inputTokens": 3,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "reasoningTokens": undefined,
              "totalTokens": 13,
            },
            "warnings": [],
          },
        ]
      `);
    });

    it('should add the files from the model response to the step result', async () => {
      const result = streamText({
        model: modelWithFiles,
        ...defaultSettings(),
      });

      expect(await result.steps).toMatchInlineSnapshot(`
        [
          DefaultStepResult {
            "content": [
              {
                "file": DefaultGeneratedFileWithType {
                  "base64Data": "Hello World",
                  "mediaType": "text/plain",
                  "type": "file",
                  "uint8ArrayData": undefined,
                },
                "type": "file",
              },
              {
                "providerMetadata": undefined,
                "text": "Hello!",
                "type": "text",
              },
              {
                "file": DefaultGeneratedFileWithType {
                  "base64Data": "QkFVRw==",
                  "mediaType": "image/jpeg",
                  "type": "file",
                  "uint8ArrayData": undefined,
                },
                "type": "file",
              },
            ],
            "experimental_context": undefined,
            "finishReason": "stop",
            "functionId": undefined,
            "metadata": undefined,
            "model": {
              "modelId": "mock-model-id",
              "provider": "mock-provider",
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "request": {},
            "response": {
              "headers": undefined,
              "id": "id-0",
              "messages": [
                {
                  "content": [
                    {
                      "data": "Hello World",
                      "mediaType": "text/plain",
                      "providerOptions": undefined,
                      "type": "file",
                    },
                    {
                      "providerOptions": undefined,
                      "text": "Hello!",
                      "type": "text",
                    },
                    {
                      "data": "QkFVRw==",
                      "mediaType": "image/jpeg",
                      "providerOptions": undefined,
                      "type": "file",
                    },
                  ],
                  "role": "assistant",
                },
              ],
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "stepNumber": 0,
            "usage": {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 3,
              },
              "inputTokens": 3,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "reasoningTokens": undefined,
              "totalTokens": 13,
            },
            "warnings": [],
          },
        ]
      `);
    });
  });

  describe('result.toolCalls', () => {
    it('should resolve with tool calls', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
          }),
        },
        prompt: 'test-input',
      });

      expect(await result.toolCalls).toMatchInlineSnapshot(`
        [
          {
            "input": {
              "value": "value",
            },
            "providerExecuted": undefined,
            "providerMetadata": undefined,
            "title": undefined,
            "toolCallId": "call-1",
            "toolName": "tool1",
            "type": "tool-call",
          },
        ]
      `);
    });
  });

  describe('result.toolResults', () => {
    it('should resolve with tool results', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          },
        },
        prompt: 'test-input',
      });

      expect(await result.toolResults).toMatchInlineSnapshot(`
        [
          {
            "dynamic": false,
            "input": {
              "value": "value",
            },
            "output": "value-result",
            "toolCallId": "call-1",
            "toolName": "tool1",
            "type": "tool-result",
          },
        ]
      `);
    });
  });

  describe('options.experimental_onStart', () => {
    it('should send correct information with text prompt', async () => {
      let startEvent!: Parameters<StreamTextOnStartCallback>[0];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        experimental_telemetry: {
          functionId: 'test-function',
          metadata: { customKey: 'customValue' },
        },
        experimental_onStart: async event => {
          startEvent = event;
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(startEvent).toMatchSnapshot();
    });

    it('should pass experimental_context', async () => {
      let startEvent!: Parameters<StreamTextOnStartCallback>[0];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        experimental_context: { userId: 'test-user', sessionId: '123' },
        experimental_onStart: async event => {
          startEvent = event;
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(startEvent.experimental_context).toEqual({
        userId: 'test-user',
        sessionId: '123',
      });
    });

    it('should send correct information with system and messages', async () => {
      let startEvent!: Parameters<StreamTextOnStartCallback>[0];

      const result = streamText({
        model: createTestModel(),
        system: 'you are a helpful assistant',
        messages: [{ role: 'user', content: 'test-message' }],
        maxOutputTokens: 100,
        temperature: 0.5,
        experimental_onStart: async event => {
          startEvent = event;
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(startEvent.model).toEqual({
        provider: 'mock-provider',
        modelId: 'mock-model-id',
      });
      expect(startEvent.system).toBe('you are a helpful assistant');
      expect(startEvent.prompt).toBeUndefined();
      expect(startEvent.messages).toEqual([
        { role: 'user', content: 'test-message' },
      ]);
      expect(startEvent.maxOutputTokens).toBe(100);
      expect(startEvent.temperature).toBe(0.5);
      expect(startEvent.maxRetries).toBe(2);
    });

    it('should be called before doStream', async () => {
      const callOrder: string[] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            callOrder.push('doStream');
            return {
              stream: convertArrayToReadableStream([
                {
                  type: 'stream-start',
                  warnings: [],
                },
                {
                  type: 'response-metadata',
                  id: 'id-0',
                  modelId: 'mock-model-id',
                  timestamp: new Date(0),
                },
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello!' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        experimental_onStart: async () => {
          callOrder.push('onStart');
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(callOrder).toEqual(['onStart', 'doStream']);
    });

    it('should not break generation when callback throws', async () => {
      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        experimental_onStart: async () => {
          throw new Error('callback error');
        },
        onError: () => {},
      });

      expect(await result.text).toBe('Hello, world!');
    });

    it('should expose tools and toolChoice', async () => {
      let startEvent!: Parameters<StreamTextOnStartCallback<any>>[0];

      const testTool = tool({
        inputSchema: z.object({ value: z.string() }),
      });

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        tools: { myTool: testTool },
        toolChoice: 'auto',
        experimental_onStart: async event => {
          startEvent = event;
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(startEvent.tools).toEqual({ myTool: testTool });
      expect(startEvent.toolChoice).toBe('auto');
    });

    it('should expose providerOptions', async () => {
      let startEvent!: Parameters<StreamTextOnStartCallback>[0];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        providerOptions: { openai: { logprobs: true } },
        experimental_onStart: async event => {
          startEvent = event;
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(startEvent.providerOptions).toEqual({
        openai: { logprobs: true },
      });
    });

    it('should expose timeout and stopWhen', async () => {
      let startEvent!: Parameters<StreamTextOnStartCallback>[0];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        timeout: { totalMs: 5000, stepMs: 1000 },
        stopWhen: stepCountIs(3),
        experimental_onStart: async event => {
          startEvent = event;
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(startEvent.timeout).toEqual({ totalMs: 5000, stepMs: 1000 });
      expect(startEvent.stopWhen).toBeDefined();
    });

    it('should expose include settings', async () => {
      let startEvent!: Parameters<StreamTextOnStartCallback>[0];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        experimental_include: { requestBody: false },
        experimental_onStart: async event => {
          startEvent = event;
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(startEvent.include).toEqual({ requestBody: false });
    });
  });

  describe('options.experimental_onStepStart', () => {
    it('should be called with correct data for a single step', async () => {
      let stepStartEvent!: Parameters<
        StreamTextOnStepStartCallback<any, any>
      >[0];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        experimental_onStepStart: async event => {
          stepStartEvent = event;
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(stepStartEvent.stepNumber).toBe(0);
      expect(stepStartEvent.model).toEqual({
        provider: 'mock-provider',
        modelId: 'mock-model-id',
      });
      expect(stepStartEvent.messages).toEqual([
        {
          role: 'user',
          content: 'test-input',
        },
      ]);
      expect(stepStartEvent.steps).toEqual([]);
    });

    it('should be called once per step in a multi-step tool loop', async () => {
      const stepStartEvents: Parameters<
        StreamTextOnStepStartCallback<any, any>
      >[0][] = [];
      let responseCount = 0;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            switch (responseCount++) {
              case 0:
                return {
                  stream: convertArrayToReadableStream([
                    {
                      type: 'response-metadata' as const,
                      id: 'id-0',
                      modelId: 'mock-model-id',
                      timestamp: new Date(0),
                    },
                    {
                      type: 'tool-call' as const,
                      id: 'call-1',
                      toolCallId: 'call-1',
                      toolName: 'tool1',
                      input: '{ "value": "test" }',
                    },
                    {
                      type: 'finish' as const,
                      finishReason: {
                        unified: 'tool-calls' as const,
                        raw: undefined,
                      },
                      usage: testUsage,
                    },
                  ]),
                };
              case 1:
              default:
                return {
                  stream: convertArrayToReadableStream([
                    {
                      type: 'response-metadata' as const,
                      id: 'id-1',
                      modelId: 'mock-model-id',
                      timestamp: new Date(1000),
                    },
                    { type: 'text-start' as const, id: '1' },
                    {
                      type: 'text-delta' as const,
                      id: '1',
                      delta: 'Final answer.',
                    },
                    { type: 'text-end' as const, id: '1' },
                    {
                      type: 'finish' as const,
                      finishReason: {
                        unified: 'stop' as const,
                        raw: 'stop',
                      },
                      usage: testUsage,
                    },
                  ]),
                };
            }
          },
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        stopWhen: stepCountIs(3),
        experimental_onStepStart: async event => {
          stepStartEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(stepStartEvents.length).toBe(2);
      expect(stepStartEvents[0].stepNumber).toBe(0);
      expect(stepStartEvents[1].stepNumber).toBe(1);
    });

    it('should be called before doStream on each step', async () => {
      const callOrder: string[] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            callOrder.push('doStream');
            return {
              stream: convertArrayToReadableStream([
                {
                  type: 'stream-start',
                  warnings: [],
                },
                {
                  type: 'response-metadata',
                  id: 'id-0',
                  modelId: 'mock-model-id',
                  timestamp: new Date(0),
                },
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello!' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        experimental_onStepStart: async () => {
          callOrder.push('onStepStart');
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(callOrder).toEqual(['onStepStart', 'doStream']);
    });

    it('should not break generation when callback throws', async () => {
      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        experimental_onStepStart: async () => {
          throw new Error('callback error');
        },
        onError: () => {},
      });

      expect(await result.text).toBe('Hello, world!');
    });

    it('should reflect model changes from prepareStep in step events and results', async () => {
      const stepStartEvents: Parameters<
        StreamTextOnStepStartCallback<any, any>
      >[0][] = [];
      const stepFinishModels: Array<StepResult<any>['model']> = [];
      const stepFinishResponseModelIds: string[] = [];
      let finishModel: StepResult<any>['model'] | undefined;
      let finishStepModels: Array<StepResult<any>['model']> = [];
      let finishResponseModelId: string | undefined;
      let responseCount = 0;

      const alternateModel = new MockLanguageModelV3({
        provider: 'alternate-provider',
        modelId: 'alternate-model-id',
        doStream: async () => ({
          stream: convertArrayToReadableStream([
            { type: 'text-start' as const, id: '1' },
            { type: 'text-delta' as const, id: '1', delta: 'Final answer.' },
            { type: 'text-end' as const, id: '1' },
            {
              type: 'finish' as const,
              finishReason: { unified: 'stop' as const, raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
      });

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            responseCount++;
            return {
              stream: convertArrayToReadableStream([
                {
                  type: 'response-metadata' as const,
                  id: 'id-0',
                  modelId: 'mock-model-id',
                  timestamp: new Date(0),
                },
                {
                  type: 'tool-call' as const,
                  id: 'call-1',
                  toolCallId: 'call-1',
                  toolName: 'tool1',
                  input: '{ "value": "test" }',
                },
                {
                  type: 'finish' as const,
                  finishReason: {
                    unified: 'tool-calls' as const,
                    raw: undefined,
                  },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        stopWhen: stepCountIs(3),
        prepareStep: async ({ stepNumber }) => {
          if (stepNumber === 1) {
            return { model: alternateModel };
          }
          return undefined;
        },
        experimental_onStepStart: async event => {
          stepStartEvents.push(event);
        },
        onStepFinish: async event => {
          stepFinishModels.push(event.model);
          stepFinishResponseModelIds.push(event.response.modelId);
        },
        onFinish: async event => {
          finishModel = event.model;
          finishStepModels = event.steps.map(step => step.model);
          finishResponseModelId = event.response.modelId;
        },
        onError: () => {},
      });

      await result.consumeStream();

      const expectedModels = [
        { provider: 'mock-provider', modelId: 'mock-model-id' },
        {
          provider: 'alternate-provider',
          modelId: 'alternate-model-id',
        },
      ];

      expect(stepStartEvents.map(event => event.model)).toEqual(expectedModels);
      expect(stepFinishModels).toEqual(expectedModels);
      expect(stepFinishResponseModelIds).toEqual([
        'mock-model-id',
        'alternate-model-id',
      ]);
      expect((await result.steps).map(step => step.model)).toEqual(
        expectedModels,
      );
      expect((await result.steps).map(step => step.response.modelId)).toEqual([
        'mock-model-id',
        'alternate-model-id',
      ]);
      expect(finishStepModels).toEqual(expectedModels);
      expect(finishModel).toEqual(expectedModels[1]);
      expect(finishResponseModelId).toBe('alternate-model-id');
    });

    it('should apply prepareStep model call settings only to the current step', async () => {
      const modelCallOptions: Array<LanguageModelV3CallOptions> = [];
      const tracer = new MockTracer();
      let responseCount = 0;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async options => {
            modelCallOptions.push(options);
            const currentResponse = responseCount++;

            return {
              stream: convertArrayToReadableStream<LanguageModelV3StreamPart>(
                currentResponse < 2
                  ? [
                      {
                        type: 'tool-call' as const,
                        toolCallId: `call-${currentResponse}`,
                        toolName: 'tool1',
                        input: '{ "value": "test" }',
                      },
                      {
                        type: 'finish' as const,
                        finishReason: {
                          unified: 'tool-calls' as const,
                          raw: undefined,
                        },
                        usage: testUsage,
                      },
                    ]
                  : [
                      { type: 'text-start' as const, id: '1' },
                      {
                        type: 'text-delta' as const,
                        id: '1',
                        delta: 'Final answer.',
                      },
                      { type: 'text-end' as const, id: '1' },
                      {
                        type: 'finish' as const,
                        finishReason: {
                          unified: 'stop' as const,
                          raw: 'stop',
                        },
                        usage: testUsage,
                      },
                    ],
              ),
            };
          },
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        stopWhen: stepCountIs(3),
        maxOutputTokens: 100,
        temperature: 1,
        topP: 0.9,
        topK: 40,
        presencePenalty: 0.4,
        frequencyPenalty: 0.3,
        stopSequences: ['outer'],
        seed: 123,
        prepareStep: async ({ stepNumber }) =>
          stepNumber === 1
            ? {
                maxOutputTokens: 50,
                temperature: 0,
                topP: 0.5,
                topK: 10,
                presencePenalty: 0,
                frequencyPenalty: -0.2,
                stopSequences: [],
                seed: 0,
              }
            : stepNumber === 2
              ? { temperature: undefined }
              : undefined,
        experimental_telemetry: {
          isEnabled: true,
          tracer,
        },
        onError: () => {},
      });

      await result.consumeStream();

      const selectCallSettings = ({
        maxOutputTokens,
        temperature,
        topP,
        topK,
        presencePenalty,
        frequencyPenalty,
        stopSequences,
        seed,
      }: LanguageModelV3CallOptions) => ({
        maxOutputTokens,
        temperature,
        topP,
        topK,
        presencePenalty,
        frequencyPenalty,
        stopSequences,
        seed,
      });

      expect(modelCallOptions.map(selectCallSettings)).toEqual([
        {
          maxOutputTokens: 100,
          temperature: 1,
          topP: 0.9,
          topK: 40,
          presencePenalty: 0.4,
          frequencyPenalty: 0.3,
          stopSequences: ['outer'],
          seed: 123,
        },
        {
          maxOutputTokens: 50,
          temperature: 0,
          topP: 0.5,
          topK: 10,
          presencePenalty: 0,
          frequencyPenalty: -0.2,
          stopSequences: [],
          seed: 0,
        },
        {
          maxOutputTokens: 100,
          temperature: 1,
          topP: 0.9,
          topK: 40,
          presencePenalty: 0.4,
          frequencyPenalty: 0.3,
          stopSequences: ['outer'],
          seed: 123,
        },
      ]);
      expect(
        tracer.jsonSpans
          .filter(span => span.name === 'ai.streamText.doStream')
          .map(span => span.attributes['gen_ai.request.temperature']),
      ).toEqual([1, 0, 1]);
    });

    it('should validate model call settings returned from prepareStep', async () => {
      let validationError: unknown;
      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        prepareStep: async () => ({
          maxOutputTokens: 0,
        }),
        onError: ({ error }) => {
          validationError = error;
        },
      });

      await result.consumeStream();

      expect(validationError).toMatchObject({
        message:
          'Invalid argument for parameter maxOutputTokens: maxOutputTokens must be >= 1',
      });
    });

    it('should expose providerOptions and experimental_context', async () => {
      let stepStartEvent!: Parameters<
        StreamTextOnStepStartCallback<any, any>
      >[0];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        providerOptions: { openai: { logprobs: true } },
        experimental_context: { userId: 'test-user' },
        experimental_onStepStart: async event => {
          stepStartEvent = event;
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(stepStartEvent.providerOptions).toEqual({
        openai: { logprobs: true },
      });
      expect(stepStartEvent.experimental_context).toEqual({
        userId: 'test-user',
      });
    });

    it('should expose functionId and metadata from telemetry', async () => {
      let stepStartEvent!: Parameters<
        StreamTextOnStepStartCallback<any, any>
      >[0];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        experimental_telemetry: {
          functionId: 'test-function',
          metadata: { customKey: 'customValue' },
        },
        experimental_onStepStart: async event => {
          stepStartEvent = event;
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(stepStartEvent.functionId).toBe('test-function');
      expect(stepStartEvent.metadata).toEqual({ customKey: 'customValue' });
    });
  });

  describe('options.experimental_onToolCallStart', () => {
    it('should be called with correct tool name, id, and input', async () => {
      const toolCallStartEvents: Parameters<
        StreamTextOnToolCallStartCallback<any>
      >[0][] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test-arg" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallStart: async event => {
          toolCallStartEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallStartEvents.length).toBe(1);
      expect(toolCallStartEvents[0]).toMatchSnapshot();
    });

    it('should be called once per tool call in a multi-tool step', async () => {
      const toolCallStartEvents: Parameters<
        StreamTextOnToolCallStartCallback<any>
      >[0][] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "a" }',
              },
              {
                type: 'tool-call',
                toolCallId: 'call-2',
                toolName: 'tool1',
                input: '{ "value": "b" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallStart: async event => {
          toolCallStartEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallStartEvents.length).toBe(2);
      expect(toolCallStartEvents[0].toolCall.toolCallId).toBe('call-1');
      expect(toolCallStartEvents[1].toolCall.toolCallId).toBe('call-2');
    });

    it('should be called before tool execution', async () => {
      const callOrder: string[] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => {
              callOrder.push('execute');
              return `${value}-result`;
            },
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallStart: async () => {
          callOrder.push('onToolCallStart');
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(callOrder.indexOf('onToolCallStart')).toBeLessThan(
        callOrder.indexOf('execute'),
      );
    });

    it('should not break generation when callback throws', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallStart: async () => {
          throw new Error('callback error');
        },
        onError: () => {},
      });

      await result.consumeStream();

      const toolResults = await result.toolResults;
      expect(toolResults.length).toBe(1);
      expect(toolResults[0].output).toBe('test-result');
    });

    it('should not fire for tools without execute', async () => {
      const toolCallStartEvents: Parameters<
        StreamTextOnToolCallStartCallback<any>
      >[0][] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallStart: async event => {
          toolCallStartEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallStartEvents.length).toBe(0);
    });

    it('should pass experimental_context', async () => {
      const toolCallStartEvents: Parameters<
        StreamTextOnToolCallStartCallback<any>
      >[0][] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        experimental_context: { traceId: 'trace-abc', spanId: 'span-123' },
        experimental_onToolCallStart: async event => {
          toolCallStartEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallStartEvents.length).toBe(1);
      expect(toolCallStartEvents[0].experimental_context).toEqual({
        traceId: 'trace-abc',
        spanId: 'span-123',
      });
    });
  });

  describe('options.experimental_onToolCallFinish', () => {
    it('should be called with correct data on success', async () => {
      const toolCallFinishEvents: Parameters<
        StreamTextOnToolCallFinishCallback<any>
      >[0][] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test-arg" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallFinish: async event => {
          toolCallFinishEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallFinishEvents.length).toBe(1);
      expect(toolCallFinishEvents[0].toolCall.toolName).toBe('tool1');
      expect(toolCallFinishEvents[0].toolCall.toolCallId).toBe('call-1');
      expect(toolCallFinishEvents[0].toolCall.input).toEqual({
        value: 'test-arg',
      });
      expect(toolCallFinishEvents[0].success).toBe(true);
      expect(toolCallFinishEvents[0].output).toBe('test-arg-result');
      expect(toolCallFinishEvents[0].durationMs).toBeGreaterThanOrEqual(0);
    });

    it('should be called with error data when tool execution fails', async () => {
      const toolCallFinishEvents: Parameters<
        StreamTextOnToolCallFinishCallback<any>
      >[0][] = [];
      const toolError = new Error('tool execution failed');

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async (): Promise<string> => {
              throw toolError;
            },
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallFinish: async event => {
          toolCallFinishEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallFinishEvents.length).toBe(1);
      expect(toolCallFinishEvents[0].toolCall.toolName).toBe('tool1');
      expect(toolCallFinishEvents[0].toolCall.toolCallId).toBe('call-1');
      expect(toolCallFinishEvents[0].success).toBe(false);
      expect(toolCallFinishEvents[0].error).toBe(toolError);
      expect(toolCallFinishEvents[0].durationMs).toBeGreaterThanOrEqual(0);
    });

    it('should have a positive durationMs', async () => {
      const toolCallFinishEvents: Parameters<
        StreamTextOnToolCallFinishCallback<any>
      >[0][] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallFinish: async event => {
          toolCallFinishEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallFinishEvents[0].durationMs).toBeGreaterThanOrEqual(0);
      expect(typeof toolCallFinishEvents[0].durationMs).toBe('number');
    });

    it('should not break generation when callback throws', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallFinish: async () => {
          throw new Error('callback error');
        },
        onError: () => {},
      });

      await result.consumeStream();

      const toolResults = await result.toolResults;
      expect(toolResults.length).toBe(1);
      expect(toolResults[0].output).toBe('test-result');
    });

    it('should not fire for tools without execute', async () => {
      const toolCallFinishEvents: Parameters<
        StreamTextOnToolCallFinishCallback<any>
      >[0][] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallFinish: async event => {
          toolCallFinishEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallFinishEvents.length).toBe(0);
    });

    it('should pass experimental_context on success', async () => {
      const toolCallFinishEvents: Parameters<
        StreamTextOnToolCallFinishCallback<any>
      >[0][] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        experimental_context: { traceId: 'trace-xyz', operation: 'test-op' },
        experimental_onToolCallFinish: async event => {
          toolCallFinishEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallFinishEvents.length).toBe(1);
      expect(toolCallFinishEvents[0].success).toBe(true);
      expect(toolCallFinishEvents[0].experimental_context).toEqual({
        traceId: 'trace-xyz',
        operation: 'test-op',
      });
    });

    it('should pass experimental_context on error', async () => {
      const toolCallFinishEvents: Parameters<
        StreamTextOnToolCallFinishCallback<any>
      >[0][] = [];
      const toolError = new Error('Tool execution failed');

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async (): Promise<string> => {
              throw toolError;
            },
          }),
        },
        prompt: 'test-input',
        experimental_context: { errorTraceId: 'err-trace' },
        experimental_onToolCallFinish: async event => {
          toolCallFinishEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallFinishEvents.length).toBe(1);
      expect(toolCallFinishEvents[0].success).toBe(false);
      expect(toolCallFinishEvents[0].error).toBe(toolError);
      expect(toolCallFinishEvents[0].experimental_context).toEqual({
        errorTraceId: 'err-trace',
      });
    });
  });

  describe('options.experimental_onToolCallStart and experimental_onToolCallFinish ordering', () => {
    it('should call start before finish', async () => {
      const callOrder: string[] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        experimental_onToolCallStart: async () => {
          callOrder.push('onToolCallStart');
        },
        experimental_onToolCallFinish: async () => {
          callOrder.push('onToolCallFinish');
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(callOrder).toEqual(['onToolCallStart', 'onToolCallFinish']);
    });

    it('should fire tool call callbacks for each tool in a multi-step loop', async () => {
      const toolCallStartEvents: Parameters<
        StreamTextOnToolCallStartCallback<any>
      >[0][] = [];
      const toolCallFinishEvents: Parameters<
        StreamTextOnToolCallFinishCallback<any>
      >[0][] = [];
      let callCount = 0;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            switch (callCount++) {
              case 0:
                return {
                  stream: convertArrayToReadableStream([
                    {
                      type: 'response-metadata',
                      id: 'id-0',
                      modelId: 'mock-model-id',
                      timestamp: new Date(0),
                    },
                    {
                      type: 'tool-call',
                      toolCallId: 'call-1',
                      toolName: 'tool1',
                      input: '{ "value": "step0" }',
                    },
                    {
                      type: 'finish',
                      finishReason: { unified: 'tool-calls', raw: undefined },
                      usage: testUsage,
                    },
                  ]),
                };
              case 1:
                return {
                  stream: convertArrayToReadableStream([
                    {
                      type: 'response-metadata',
                      id: 'id-1',
                      modelId: 'mock-model-id',
                      timestamp: new Date(0),
                    },
                    {
                      type: 'tool-call',
                      toolCallId: 'call-2',
                      toolName: 'tool1',
                      input: '{ "value": "step1" }',
                    },
                    {
                      type: 'finish',
                      finishReason: { unified: 'tool-calls', raw: undefined },
                      usage: testUsage,
                    },
                  ]),
                };
              case 2:
              default:
                return {
                  stream: convertArrayToReadableStream([
                    {
                      type: 'response-metadata',
                      id: 'id-2',
                      modelId: 'mock-model-id',
                      timestamp: new Date(0),
                    },
                    { type: 'text-start', id: '1' },
                    { type: 'text-delta', id: '1', delta: 'Done.' },
                    { type: 'text-end', id: '1' },
                    {
                      type: 'finish',
                      finishReason: { unified: 'stop', raw: 'stop' },
                      usage: testUsage,
                    },
                  ]),
                };
            }
          },
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        stopWhen: stepCountIs(4),
        experimental_onToolCallStart: async event => {
          toolCallStartEvents.push(event);
        },
        experimental_onToolCallFinish: async event => {
          toolCallFinishEvents.push(event);
        },
        onError: () => {},
      });

      await result.consumeStream();

      expect(toolCallStartEvents.length).toBe(2);
      expect(toolCallFinishEvents.length).toBe(2);

      expect(toolCallStartEvents[0].toolCall.toolCallId).toBe('call-1');
      expect(toolCallStartEvents[1].toolCall.toolCallId).toBe('call-2');

      expect(toolCallFinishEvents[0].success).toBe(true);
      expect(toolCallFinishEvents[0].output).toBe('step0-result');
      expect(toolCallFinishEvents[1].success).toBe(true);
      expect(toolCallFinishEvents[1].output).toBe('step1-result');
    });
  });

  describe('options.onChunk', () => {
    let result: Array<
      Extract<
        TextStreamPart<any>,
        {
          type:
            | 'text-delta'
            | 'reasoning-delta'
            | 'source'
            | 'tool-call'
            | 'tool-input-start'
            | 'tool-input-delta'
            | 'tool-result'
            | 'raw';
        }
      >
    >;

    beforeEach(async () => {
      result = [];

      const resultObject = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-end', id: '1' },
            { type: 'tool-input-start', id: '2', toolName: 'tool1' },
            { type: 'tool-input-delta', id: '2', delta: '{"value": "' },
            { type: 'reasoning-start', id: '3' },
            { type: 'reasoning-delta', id: '3', delta: 'Feeling clever' },
            { type: 'reasoning-end', id: '3' },
            { type: 'tool-input-delta', id: '2', delta: 'test' },
            { type: 'tool-input-delta', id: '2', delta: '"}' },
            {
              type: 'source',
              sourceType: 'url',
              id: '123',
              url: 'https://example.com',
              title: 'Example',
              providerMetadata: { provider: { custom: 'value' } },
            },
            { type: 'tool-input-end', id: '2' },
            {
              type: 'tool-call',
              toolCallId: '2',
              toolName: 'tool1',
              input: `{ "value": "test" }`,
              providerMetadata: { provider: { custom: 'value' } },
            },
            { type: 'text-start', id: '4' },
            { type: 'text-delta', id: '4', delta: ' World' },
            { type: 'text-end', id: '4' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage2,
            },
          ]),
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          },
        },
        prompt: 'test-input',
        onChunk(event) {
          result.push(event.chunk);
        },
      });

      await resultObject.consumeStream();
    });

    it('should return events in order', async () => {
      expect(result).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "Hello",
            "type": "text-delta",
          },
          {
            "dynamic": false,
            "id": "2",
            "title": undefined,
            "toolName": "tool1",
            "type": "tool-input-start",
          },
          {
            "delta": "{"value": "",
            "id": "2",
            "type": "tool-input-delta",
          },
          {
            "id": "3",
            "providerMetadata": undefined,
            "text": "Feeling clever",
            "type": "reasoning-delta",
          },
          {
            "delta": "test",
            "id": "2",
            "type": "tool-input-delta",
          },
          {
            "delta": ""}",
            "id": "2",
            "type": "tool-input-delta",
          },
          {
            "id": "123",
            "providerMetadata": {
              "provider": {
                "custom": "value",
              },
            },
            "sourceType": "url",
            "title": "Example",
            "type": "source",
            "url": "https://example.com",
          },
          {
            "input": {
              "value": "test",
            },
            "providerExecuted": undefined,
            "providerMetadata": {
              "provider": {
                "custom": "value",
              },
            },
            "title": undefined,
            "toolCallId": "2",
            "toolName": "tool1",
            "type": "tool-call",
          },
          {
            "id": "4",
            "providerMetadata": undefined,
            "text": " World",
            "type": "text-delta",
          },
          {
            "dynamic": false,
            "input": {
              "value": "test",
            },
            "output": "test-result",
            "providerMetadata": {
              "provider": {
                "custom": "value",
              },
            },
            "toolCallId": "2",
            "toolName": "tool1",
            "type": "tool-result",
          },
        ]
      `);
    });

    it('should continue stream processing when onChunk throws', async () => {
      const onStepFinish = vi.fn();
      const onFinish = vi.fn();

      const resultObject = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
        onChunk({ chunk }) {
          if (chunk.type === 'text-delta') {
            throw new Error('callback error');
          }
        },
        onStepFinish,
        onFinish,
      });

      await expect(
        convertAsyncIterableToArray(resultObject.textStream),
      ).resolves.toStrictEqual(['Hello']);
      await expect(resultObject.finishReason).resolves.toBe('stop');
      await expect(resultObject.steps).resolves.toHaveLength(1);
      expect(onStepFinish).toHaveBeenCalledOnce();
      expect(onFinish).toHaveBeenCalledOnce();
    });
  });

  describe('options.onError', () => {
    it('should invoke onError', async () => {
      const result: Array<{ error: unknown }> = [];

      const resultObject = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            throw new Error('test error');
          },
        }),
        prompt: 'test-input',
        onError(event) {
          result.push(event);
        },
      });

      await resultObject.consumeStream();

      expect(result).toStrictEqual([{ error: new Error('test error') }]);
    });

    it('should preserve error parts and finish callbacks when onError throws', async () => {
      const error = new Error('provider error');
      const onStepFinish = vi.fn();
      const onFinish = vi.fn();

      const resultObject = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'error', error },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'error', raw: 'error' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
        onError() {
          throw new Error('callback error');
        },
        onStepFinish,
        onFinish,
      });

      await expect(
        convertAsyncIterableToArray(resultObject.fullStream),
      ).resolves.toContainEqual({ type: 'error', error });
      await expect(resultObject.finishReason).resolves.toBe('error');
      await expect(resultObject.steps).resolves.toHaveLength(1);
      expect(onStepFinish).toHaveBeenCalledOnce();
      expect(onFinish).toHaveBeenCalledOnce();
    });
  });

  describe('options.onFinish', () => {
    it('should send correct information', async () => {
      let result!: Parameters<StreamTextOnFinishCallback<any>>[0];

      const resultObject = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello' },
            { type: 'text-delta', id: '1', delta: ', ' },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            { type: 'text-delta', id: '1', delta: `world!` },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
              providerMetadata: {
                testProvider: { testKey: 'testValue' },
              },
            },
          ]),
          response: { headers: { call: '2' } },
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          },
        },
        onFinish: async event => {
          result = event as unknown as typeof result;
        },
        ...defaultSettings(),
      });

      await resultObject.consumeStream();

      expect(result).toMatchInlineSnapshot(`
        {
          "content": [
            {
              "providerMetadata": undefined,
              "text": "Hello, world!",
              "type": "text",
            },
            {
              "input": {
                "value": "value",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-call",
            },
            {
              "dynamic": false,
              "input": {
                "value": "value",
              },
              "output": "value-result",
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-result",
            },
          ],
          "dynamicToolCalls": [],
          "dynamicToolResults": [],
          "experimental_context": undefined,
          "files": [],
          "finishReason": "stop",
          "functionId": undefined,
          "metadata": undefined,
          "model": {
            "modelId": "mock-model-id",
            "provider": "mock-provider",
          },
          "providerMetadata": {
            "testProvider": {
              "testKey": "testValue",
            },
          },
          "rawFinishReason": "stop",
          "reasoning": [],
          "reasoningText": undefined,
          "request": {},
          "response": {
            "headers": {
              "call": "2",
            },
            "id": "id-0",
            "messages": [
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "Hello, world!",
                    "type": "text",
                  },
                  {
                    "input": {
                      "value": "value",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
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
                      "value": "value-result",
                    },
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "role": "tool",
              },
            ],
            "modelId": "mock-model-id",
            "timestamp": 1970-01-01T00:00:00.000Z,
          },
          "sources": [],
          "staticToolCalls": [
            {
              "input": {
                "value": "value",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-call",
            },
          ],
          "staticToolResults": [
            {
              "dynamic": false,
              "input": {
                "value": "value",
              },
              "output": "value-result",
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-result",
            },
          ],
          "stepNumber": 0,
          "steps": [
            DefaultStepResult {
              "content": [
                {
                  "providerMetadata": undefined,
                  "text": "Hello, world!",
                  "type": "text",
                },
                {
                  "input": {
                    "value": "value",
                  },
                  "providerExecuted": undefined,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-call",
                },
                {
                  "dynamic": false,
                  "input": {
                    "value": "value",
                  },
                  "output": "value-result",
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-result",
                },
              ],
              "experimental_context": undefined,
              "finishReason": "stop",
              "functionId": undefined,
              "metadata": undefined,
              "model": {
                "modelId": "mock-model-id",
                "provider": "mock-provider",
              },
              "providerMetadata": {
                "testProvider": {
                  "testKey": "testValue",
                },
              },
              "rawFinishReason": "stop",
              "request": {},
              "response": {
                "headers": {
                  "call": "2",
                },
                "id": "id-0",
                "messages": [
                  {
                    "content": [
                      {
                        "providerOptions": undefined,
                        "text": "Hello, world!",
                        "type": "text",
                      },
                      {
                        "input": {
                          "value": "value",
                        },
                        "providerExecuted": undefined,
                        "providerOptions": undefined,
                        "toolCallId": "call-1",
                        "toolName": "tool1",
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
                          "value": "value-result",
                        },
                        "toolCallId": "call-1",
                        "toolName": "tool1",
                        "type": "tool-result",
                      },
                    ],
                    "role": "tool",
                  },
                ],
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "stepNumber": 0,
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "warnings": [],
            },
          ],
          "text": "Hello, world!",
          "toolCalls": [
            {
              "input": {
                "value": "value",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-call",
            },
          ],
          "toolResults": [
            {
              "dynamic": false,
              "input": {
                "value": "value",
              },
              "output": "value-result",
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-result",
            },
          ],
          "totalUsage": {
            "cachedInputTokens": undefined,
            "inputTokenDetails": {
              "cacheReadTokens": undefined,
              "cacheWriteTokens": undefined,
              "noCacheTokens": 3,
            },
            "inputTokens": 3,
            "outputTokenDetails": {
              "reasoningTokens": undefined,
              "textTokens": 10,
            },
            "outputTokens": 10,
            "reasoningTokens": undefined,
            "totalTokens": 13,
          },
          "usage": {
            "cachedInputTokens": undefined,
            "inputTokenDetails": {
              "cacheReadTokens": undefined,
              "cacheWriteTokens": undefined,
              "noCacheTokens": 3,
            },
            "inputTokens": 3,
            "outputTokenDetails": {
              "reasoningTokens": undefined,
              "textTokens": 10,
            },
            "outputTokens": 10,
            "raw": undefined,
            "reasoningTokens": undefined,
            "totalTokens": 13,
          },
          "warnings": [],
        }
      `);
    });

    it('should send sources', async () => {
      let result!: Parameters<
        Required<Parameters<typeof streamText>[0]>['onFinish']
      >[0];

      const resultObject = streamText({
        model: modelWithSources,
        onFinish: async event => {
          result = event as unknown as typeof result;
        },
        ...defaultSettings(),
      });

      await resultObject.consumeStream();

      expect(result).toMatchInlineSnapshot(`
        {
          "content": [
            {
              "id": "123",
              "providerMetadata": {
                "provider": {
                  "custom": "value",
                },
              },
              "sourceType": "url",
              "title": "Example",
              "type": "source",
              "url": "https://example.com",
            },
            {
              "providerMetadata": undefined,
              "text": "Hello!",
              "type": "text",
            },
            {
              "id": "456",
              "providerMetadata": {
                "provider": {
                  "custom": "value2",
                },
              },
              "sourceType": "url",
              "title": "Example 2",
              "type": "source",
              "url": "https://example.com/2",
            },
          ],
          "dynamicToolCalls": [],
          "dynamicToolResults": [],
          "experimental_context": undefined,
          "files": [],
          "finishReason": "stop",
          "functionId": undefined,
          "metadata": undefined,
          "model": {
            "modelId": "mock-model-id",
            "provider": "mock-provider",
          },
          "providerMetadata": undefined,
          "rawFinishReason": "stop",
          "reasoning": [],
          "reasoningText": undefined,
          "request": {},
          "response": {
            "headers": undefined,
            "id": "id-0",
            "messages": [
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "Hello!",
                    "type": "text",
                  },
                ],
                "role": "assistant",
              },
            ],
            "modelId": "mock-model-id",
            "timestamp": 1970-01-01T00:00:00.000Z,
          },
          "sources": [
            {
              "id": "123",
              "providerMetadata": {
                "provider": {
                  "custom": "value",
                },
              },
              "sourceType": "url",
              "title": "Example",
              "type": "source",
              "url": "https://example.com",
            },
            {
              "id": "456",
              "providerMetadata": {
                "provider": {
                  "custom": "value2",
                },
              },
              "sourceType": "url",
              "title": "Example 2",
              "type": "source",
              "url": "https://example.com/2",
            },
          ],
          "staticToolCalls": [],
          "staticToolResults": [],
          "stepNumber": 0,
          "steps": [
            DefaultStepResult {
              "content": [
                {
                  "id": "123",
                  "providerMetadata": {
                    "provider": {
                      "custom": "value",
                    },
                  },
                  "sourceType": "url",
                  "title": "Example",
                  "type": "source",
                  "url": "https://example.com",
                },
                {
                  "providerMetadata": undefined,
                  "text": "Hello!",
                  "type": "text",
                },
                {
                  "id": "456",
                  "providerMetadata": {
                    "provider": {
                      "custom": "value2",
                    },
                  },
                  "sourceType": "url",
                  "title": "Example 2",
                  "type": "source",
                  "url": "https://example.com/2",
                },
              ],
              "experimental_context": undefined,
              "finishReason": "stop",
              "functionId": undefined,
              "metadata": undefined,
              "model": {
                "modelId": "mock-model-id",
                "provider": "mock-provider",
              },
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "request": {},
              "response": {
                "headers": undefined,
                "id": "id-0",
                "messages": [
                  {
                    "content": [
                      {
                        "providerOptions": undefined,
                        "text": "Hello!",
                        "type": "text",
                      },
                    ],
                    "role": "assistant",
                  },
                ],
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "stepNumber": 0,
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "warnings": [],
            },
          ],
          "text": "Hello!",
          "toolCalls": [],
          "toolResults": [],
          "totalUsage": {
            "cachedInputTokens": undefined,
            "inputTokenDetails": {
              "cacheReadTokens": undefined,
              "cacheWriteTokens": undefined,
              "noCacheTokens": 3,
            },
            "inputTokens": 3,
            "outputTokenDetails": {
              "reasoningTokens": undefined,
              "textTokens": 10,
            },
            "outputTokens": 10,
            "reasoningTokens": undefined,
            "totalTokens": 13,
          },
          "usage": {
            "cachedInputTokens": undefined,
            "inputTokenDetails": {
              "cacheReadTokens": undefined,
              "cacheWriteTokens": undefined,
              "noCacheTokens": 3,
            },
            "inputTokens": 3,
            "outputTokenDetails": {
              "reasoningTokens": undefined,
              "textTokens": 10,
            },
            "outputTokens": 10,
            "raw": undefined,
            "reasoningTokens": undefined,
            "totalTokens": 13,
          },
          "warnings": [],
        }
      `);
    });

    it('should send files', async () => {
      let result!: Parameters<
        Required<Parameters<typeof streamText>[0]>['onFinish']
      >[0];

      const resultObject = streamText({
        model: modelWithFiles,
        onFinish: async event => {
          result = event as unknown as typeof result;
        },
        ...defaultSettings(),
      });

      await resultObject.consumeStream();

      expect(result).toMatchInlineSnapshot(`
        {
          "content": [
            {
              "file": DefaultGeneratedFileWithType {
                "base64Data": "Hello World",
                "mediaType": "text/plain",
                "type": "file",
                "uint8ArrayData": undefined,
              },
              "type": "file",
            },
            {
              "providerMetadata": undefined,
              "text": "Hello!",
              "type": "text",
            },
            {
              "file": DefaultGeneratedFileWithType {
                "base64Data": "QkFVRw==",
                "mediaType": "image/jpeg",
                "type": "file",
                "uint8ArrayData": undefined,
              },
              "type": "file",
            },
          ],
          "dynamicToolCalls": [],
          "dynamicToolResults": [],
          "experimental_context": undefined,
          "files": [
            DefaultGeneratedFileWithType {
              "base64Data": "Hello World",
              "mediaType": "text/plain",
              "type": "file",
              "uint8ArrayData": undefined,
            },
            DefaultGeneratedFileWithType {
              "base64Data": "QkFVRw==",
              "mediaType": "image/jpeg",
              "type": "file",
              "uint8ArrayData": undefined,
            },
          ],
          "finishReason": "stop",
          "functionId": undefined,
          "metadata": undefined,
          "model": {
            "modelId": "mock-model-id",
            "provider": "mock-provider",
          },
          "providerMetadata": undefined,
          "rawFinishReason": "stop",
          "reasoning": [],
          "reasoningText": undefined,
          "request": {},
          "response": {
            "headers": undefined,
            "id": "id-0",
            "messages": [
              {
                "content": [
                  {
                    "data": "Hello World",
                    "mediaType": "text/plain",
                    "providerOptions": undefined,
                    "type": "file",
                  },
                  {
                    "providerOptions": undefined,
                    "text": "Hello!",
                    "type": "text",
                  },
                  {
                    "data": "QkFVRw==",
                    "mediaType": "image/jpeg",
                    "providerOptions": undefined,
                    "type": "file",
                  },
                ],
                "role": "assistant",
              },
            ],
            "modelId": "mock-model-id",
            "timestamp": 1970-01-01T00:00:00.000Z,
          },
          "sources": [],
          "staticToolCalls": [],
          "staticToolResults": [],
          "stepNumber": 0,
          "steps": [
            DefaultStepResult {
              "content": [
                {
                  "file": DefaultGeneratedFileWithType {
                    "base64Data": "Hello World",
                    "mediaType": "text/plain",
                    "type": "file",
                    "uint8ArrayData": undefined,
                  },
                  "type": "file",
                },
                {
                  "providerMetadata": undefined,
                  "text": "Hello!",
                  "type": "text",
                },
                {
                  "file": DefaultGeneratedFileWithType {
                    "base64Data": "QkFVRw==",
                    "mediaType": "image/jpeg",
                    "type": "file",
                    "uint8ArrayData": undefined,
                  },
                  "type": "file",
                },
              ],
              "experimental_context": undefined,
              "finishReason": "stop",
              "functionId": undefined,
              "metadata": undefined,
              "model": {
                "modelId": "mock-model-id",
                "provider": "mock-provider",
              },
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "request": {},
              "response": {
                "headers": undefined,
                "id": "id-0",
                "messages": [
                  {
                    "content": [
                      {
                        "data": "Hello World",
                        "mediaType": "text/plain",
                        "providerOptions": undefined,
                        "type": "file",
                      },
                      {
                        "providerOptions": undefined,
                        "text": "Hello!",
                        "type": "text",
                      },
                      {
                        "data": "QkFVRw==",
                        "mediaType": "image/jpeg",
                        "providerOptions": undefined,
                        "type": "file",
                      },
                    ],
                    "role": "assistant",
                  },
                ],
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "stepNumber": 0,
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "warnings": [],
            },
          ],
          "text": "Hello!",
          "toolCalls": [],
          "toolResults": [],
          "totalUsage": {
            "cachedInputTokens": undefined,
            "inputTokenDetails": {
              "cacheReadTokens": undefined,
              "cacheWriteTokens": undefined,
              "noCacheTokens": 3,
            },
            "inputTokens": 3,
            "outputTokenDetails": {
              "reasoningTokens": undefined,
              "textTokens": 10,
            },
            "outputTokens": 10,
            "reasoningTokens": undefined,
            "totalTokens": 13,
          },
          "usage": {
            "cachedInputTokens": undefined,
            "inputTokenDetails": {
              "cacheReadTokens": undefined,
              "cacheWriteTokens": undefined,
              "noCacheTokens": 3,
            },
            "inputTokens": 3,
            "outputTokenDetails": {
              "reasoningTokens": undefined,
              "textTokens": 10,
            },
            "outputTokens": 10,
            "raw": undefined,
            "reasoningTokens": undefined,
            "totalTokens": 13,
          },
          "warnings": [],
        }
      `);
    });

    it('should not prevent error from being forwarded', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            throw new Error('test error');
          },
        }),
        prompt: 'test-input',
        onFinish() {}, // just defined; do nothing
        onError: () => {},
      });

      expect(
        await convertAsyncIterableToArray(result.fullStream),
      ).toStrictEqual([
        {
          type: 'start',
        },
        {
          type: 'error',
          error: new Error('test error'),
        },
      ]);
    });
  });

  describe('result.responseMessages', () => {
    it('should contain assistant response message when there are no tool calls', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello, ' },
            { type: 'text-delta', id: '1', delta: 'world!' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
      });

      expect((await result.response).messages).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "providerOptions": undefined,
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should contain assistant response message and tool message when there are tool calls with results', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Hello, ' },
            { type: 'text-delta', id: '1', delta: 'world!' },
            { type: 'text-end', id: '1' },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'result1',
          },
        },
        prompt: 'test-input',
      });

      expect((await result.response).messages).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "providerOptions": undefined,
                "text": "Hello, world!",
                "type": "text",
              },
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": undefined,
                "providerOptions": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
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
                  "value": "result1",
                },
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
            ],
            "role": "tool",
          },
        ]
      `);
    });
  });

  describe('options.stopWhen', () => {
    let result: StreamTextResult<any, any>;
    let onFinishResult: Parameters<StreamTextOnFinishCallback<any>>[0];
    let onStepFinishResults: StepResult<any>[];
    let tracer: MockTracer;
    let stepInputs: Array<any>;

    beforeEach(() => {
      result = undefined as any;
      onFinishResult = undefined as any;
      onStepFinishResults = [];
      tracer = new MockTracer();
      stepInputs = [];
    });

    describe('2 steps: initial, tool-result', () => {
      beforeEach(async () => {
        let responseCount = 0;
        result = streamText({
          model: new MockLanguageModelV3({
            doStream: async ({ prompt, tools, toolChoice }) => {
              stepInputs.push({ prompt, tools, toolChoice });

              switch (responseCount++) {
                case 0: {
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'id-0',
                        modelId: 'mock-model-id',
                        timestamp: new Date(0),
                      },
                      { type: 'reasoning-start', id: '0' },
                      { type: 'reasoning-delta', id: '0', delta: 'thinking' },
                      { type: 'reasoning-end', id: '0' },
                      {
                        type: 'tool-call',
                        id: 'call-1',
                        toolCallId: 'call-1',
                        toolName: 'tool1',
                        input: `{ "value": "value" }`,
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'tool-calls', raw: undefined },
                        usage: testUsage,
                      },
                    ]),
                    response: { headers: { call: '1' } },
                  };
                }
                case 1: {
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'id-1',
                        modelId: 'mock-model-id',
                        timestamp: new Date(1000),
                      },
                      { type: 'text-start', id: '1' },
                      { type: 'text-delta', id: '1', delta: 'Hello, ' },
                      { type: 'text-delta', id: '1', delta: `world!` },
                      { type: 'text-end', id: '1' },
                      {
                        type: 'finish',
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: testUsage2,
                      },
                    ]),
                    response: { headers: { call: '2' } },
                  };
                }
                default:
                  throw new Error(
                    `Unexpected response count: ${responseCount}`,
                  );
              }
            },
          }),
          tools: {
            tool1: {
              inputSchema: z.object({ value: z.string() }),
              execute: async () => 'result1',
            },
          },
          prompt: 'test-input',
          onFinish: async event => {
            onFinishResult = event as unknown as typeof onFinishResult;
          },
          onStepFinish: async event => {
            onStepFinishResults.push(event);
          },
          experimental_telemetry: { isEnabled: true, tracer },
          stopWhen: stepCountIs(3),
          _internal: {
            now: mockValues(0, 100, 500, 600, 1000),
            generateId: mockId({ prefix: 'id' }),
          },
        });
      });

      it('should contain correct step inputs', async () => {
        await result.consumeStream();

        expect(stepInputs).toMatchInlineSnapshot(`
          [
            {
              "prompt": [
                {
                  "content": [
                    {
                      "text": "test-input",
                      "type": "text",
                    },
                  ],
                  "providerOptions": undefined,
                  "role": "user",
                },
              ],
              "toolChoice": {
                "type": "auto",
              },
              "tools": [
                {
                  "description": undefined,
                  "inputSchema": {
                    "$schema": "http://json-schema.org/draft-07/schema#",
                    "additionalProperties": false,
                    "properties": {
                      "value": {
                        "type": "string",
                      },
                    },
                    "required": [
                      "value",
                    ],
                    "type": "object",
                  },
                  "name": "tool1",
                  "providerOptions": undefined,
                  "type": "function",
                },
              ],
            },
            {
              "prompt": [
                {
                  "content": [
                    {
                      "text": "test-input",
                      "type": "text",
                    },
                  ],
                  "providerOptions": undefined,
                  "role": "user",
                },
                {
                  "content": [
                    {
                      "providerOptions": undefined,
                      "text": "thinking",
                      "type": "reasoning",
                    },
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerOptions": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-call",
                    },
                  ],
                  "providerOptions": undefined,
                  "role": "assistant",
                },
                {
                  "content": [
                    {
                      "output": {
                        "type": "text",
                        "value": "result1",
                      },
                      "providerOptions": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "providerOptions": undefined,
                  "role": "tool",
                },
              ],
              "toolChoice": {
                "type": "auto",
              },
              "tools": [
                {
                  "description": undefined,
                  "inputSchema": {
                    "$schema": "http://json-schema.org/draft-07/schema#",
                    "additionalProperties": false,
                    "properties": {
                      "value": {
                        "type": "string",
                      },
                    },
                    "required": [
                      "value",
                    ],
                    "type": "object",
                  },
                  "name": "tool1",
                  "providerOptions": undefined,
                  "type": "function",
                },
              ],
            },
          ]
        `);
      });

      it('should contain assistant response message and tool message from all steps', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "id": "0",
                "type": "reasoning-start",
              },
              {
                "id": "0",
                "providerMetadata": undefined,
                "text": "thinking",
                "type": "reasoning-delta",
              },
              {
                "id": "0",
                "type": "reasoning-end",
              },
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              {
                "dynamic": false,
                "input": {
                  "value": "value",
                },
                "output": "result1",
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
              {
                "finishReason": "tool-calls",
                "providerMetadata": undefined,
                "rawFinishReason": undefined,
                "response": {
                  "headers": {
                    "call": "1",
                  },
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "Hello, ",
                "type": "text-delta",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "world!",
                "type": "text-delta",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "finishReason": "stop",
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "response": {
                  "headers": {
                    "call": "2",
                  },
                  "id": "id-1",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:01.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": 0,
                  "inputTokenDetails": {
                    "cacheReadTokens": 0,
                    "cacheWriteTokens": 0,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": 10,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": 10,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "stop",
                "rawFinishReason": "stop",
                "totalUsage": {
                  "cachedInputTokens": 0,
                  "inputTokenDetails": {
                    "cacheReadTokens": 0,
                    "cacheWriteTokens": 0,
                    "noCacheTokens": 6,
                  },
                  "inputTokens": 6,
                  "outputTokenDetails": {
                    "reasoningTokens": 10,
                    "textTokens": 20,
                  },
                  "outputTokens": 20,
                  "reasoningTokens": 10,
                  "totalTokens": 26,
                },
                "type": "finish",
              },
            ]
          `);
      });

      describe('callbacks', () => {
        beforeEach(async () => {
          await result.consumeStream();
        });

        it('onFinish should send correct information', async () => {
          expect(onFinishResult).toMatchInlineSnapshot(`
            {
              "content": [
                {
                  "providerMetadata": undefined,
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "dynamicToolCalls": [],
              "dynamicToolResults": [],
              "experimental_context": undefined,
              "files": [],
              "finishReason": "stop",
              "functionId": undefined,
              "metadata": undefined,
              "model": {
                "modelId": "mock-model-id",
                "provider": "mock-provider",
              },
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "reasoning": [],
              "reasoningText": undefined,
              "request": {},
              "response": {
                "headers": {
                  "call": "2",
                },
                "id": "id-1",
                "messages": [
                  {
                    "content": [
                      {
                        "providerOptions": undefined,
                        "text": "thinking",
                        "type": "reasoning",
                      },
                      {
                        "input": {
                          "value": "value",
                        },
                        "providerExecuted": undefined,
                        "providerOptions": undefined,
                        "toolCallId": "call-1",
                        "toolName": "tool1",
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
                          "value": "result1",
                        },
                        "toolCallId": "call-1",
                        "toolName": "tool1",
                        "type": "tool-result",
                      },
                    ],
                    "role": "tool",
                  },
                  {
                    "content": [
                      {
                        "providerOptions": undefined,
                        "text": "Hello, world!",
                        "type": "text",
                      },
                    ],
                    "role": "assistant",
                  },
                ],
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:01.000Z,
              },
              "sources": [],
              "staticToolCalls": [],
              "staticToolResults": [],
              "stepNumber": 1,
              "steps": [
                DefaultStepResult {
                  "content": [
                    {
                      "providerMetadata": undefined,
                      "text": "thinking",
                      "type": "reasoning",
                    },
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerMetadata": undefined,
                      "title": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-call",
                    },
                    {
                      "dynamic": false,
                      "input": {
                        "value": "value",
                      },
                      "output": "result1",
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "experimental_context": undefined,
                  "finishReason": "tool-calls",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": undefined,
                  "request": {},
                  "response": {
                    "headers": {
                      "call": "1",
                    },
                    "id": "id-0",
                    "messages": [
                      {
                        "content": [
                          {
                            "providerOptions": undefined,
                            "text": "thinking",
                            "type": "reasoning",
                          },
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "result1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:00.000Z,
                  },
                  "stepNumber": 0,
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
                DefaultStepResult {
                  "content": [
                    {
                      "providerMetadata": undefined,
                      "text": "Hello, world!",
                      "type": "text",
                    },
                  ],
                  "experimental_context": undefined,
                  "finishReason": "stop",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": "stop",
                  "request": {},
                  "response": {
                    "headers": {
                      "call": "2",
                    },
                    "id": "id-1",
                    "messages": [
                      {
                        "content": [
                          {
                            "providerOptions": undefined,
                            "text": "thinking",
                            "type": "reasoning",
                          },
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "result1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                      {
                        "content": [
                          {
                            "providerOptions": undefined,
                            "text": "Hello, world!",
                            "type": "text",
                          },
                        ],
                        "role": "assistant",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:01.000Z,
                  },
                  "stepNumber": 1,
                  "usage": {
                    "cachedInputTokens": 0,
                    "inputTokenDetails": {
                      "cacheReadTokens": 0,
                      "cacheWriteTokens": 0,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": 10,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": 10,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
              ],
              "text": "Hello, world!",
              "toolCalls": [],
              "toolResults": [],
              "totalUsage": {
                "cachedInputTokens": 0,
                "inputTokenDetails": {
                  "cacheReadTokens": 0,
                  "cacheWriteTokens": 0,
                  "noCacheTokens": 6,
                },
                "inputTokens": 6,
                "outputTokenDetails": {
                  "reasoningTokens": 10,
                  "textTokens": 20,
                },
                "outputTokens": 20,
                "reasoningTokens": 10,
                "totalTokens": 26,
              },
              "usage": {
                "cachedInputTokens": 0,
                "inputTokenDetails": {
                  "cacheReadTokens": 0,
                  "cacheWriteTokens": 0,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": 10,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": 10,
                "totalTokens": 13,
              },
              "warnings": [],
            }
          `);
        });

        it('onStepFinish should send correct information', async () => {
          expect(onStepFinishResults).toMatchInlineSnapshot(`
            [
              DefaultStepResult {
                "content": [
                  {
                    "providerMetadata": undefined,
                    "text": "thinking",
                    "type": "reasoning",
                  },
                  {
                    "input": {
                      "value": "value",
                    },
                    "providerExecuted": undefined,
                    "providerMetadata": undefined,
                    "title": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-call",
                  },
                  {
                    "dynamic": false,
                    "input": {
                      "value": "value",
                    },
                    "output": "result1",
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "experimental_context": undefined,
                "finishReason": "tool-calls",
                "functionId": undefined,
                "metadata": undefined,
                "model": {
                  "modelId": "mock-model-id",
                  "provider": "mock-provider",
                },
                "providerMetadata": undefined,
                "rawFinishReason": undefined,
                "request": {},
                "response": {
                  "headers": {
                    "call": "1",
                  },
                  "id": "id-0",
                  "messages": [
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "thinking",
                          "type": "reasoning",
                        },
                        {
                          "input": {
                            "value": "value",
                          },
                          "providerExecuted": undefined,
                          "providerOptions": undefined,
                          "toolCallId": "call-1",
                          "toolName": "tool1",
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
                            "value": "result1",
                          },
                          "toolCallId": "call-1",
                          "toolName": "tool1",
                          "type": "tool-result",
                        },
                      ],
                      "role": "tool",
                    },
                  ],
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "stepNumber": 0,
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "warnings": [],
              },
              DefaultStepResult {
                "content": [
                  {
                    "providerMetadata": undefined,
                    "text": "Hello, world!",
                    "type": "text",
                  },
                ],
                "experimental_context": undefined,
                "finishReason": "stop",
                "functionId": undefined,
                "metadata": undefined,
                "model": {
                  "modelId": "mock-model-id",
                  "provider": "mock-provider",
                },
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "request": {},
                "response": {
                  "headers": {
                    "call": "2",
                  },
                  "id": "id-1",
                  "messages": [
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "thinking",
                          "type": "reasoning",
                        },
                        {
                          "input": {
                            "value": "value",
                          },
                          "providerExecuted": undefined,
                          "providerOptions": undefined,
                          "toolCallId": "call-1",
                          "toolName": "tool1",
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
                            "value": "result1",
                          },
                          "toolCallId": "call-1",
                          "toolName": "tool1",
                          "type": "tool-result",
                        },
                      ],
                      "role": "tool",
                    },
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "Hello, world!",
                          "type": "text",
                        },
                      ],
                      "role": "assistant",
                    },
                  ],
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:01.000Z,
                },
                "stepNumber": 1,
                "usage": {
                  "cachedInputTokens": 0,
                  "inputTokenDetails": {
                    "cacheReadTokens": 0,
                    "cacheWriteTokens": 0,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": 10,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": 10,
                  "totalTokens": 13,
                },
                "warnings": [],
              },
            ]
          `);
        });
      });

      describe('value promises', () => {
        beforeEach(async () => {
          await result.consumeStream();
        });

        it('result.totalUsage should contain total token usage', async () => {
          expect(await result.totalUsage).toMatchInlineSnapshot(`
            {
              "cachedInputTokens": 0,
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 6,
              },
              "inputTokens": 6,
              "outputTokenDetails": {
                "reasoningTokens": 10,
                "textTokens": 20,
              },
              "outputTokens": 20,
              "reasoningTokens": 10,
              "totalTokens": 26,
            }
          `);
        });

        it('result.usage should contain token usage from final step', async () => {
          expect(await result.totalUsage).toMatchInlineSnapshot(`
            {
              "cachedInputTokens": 0,
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 6,
              },
              "inputTokens": 6,
              "outputTokenDetails": {
                "reasoningTokens": 10,
                "textTokens": 20,
              },
              "outputTokens": 20,
              "reasoningTokens": 10,
              "totalTokens": 26,
            }
          `);
        });

        it('result.finishReason should contain finish reason from final step', async () => {
          assert.strictEqual(await result.finishReason, 'stop');
        });

        it('result.text should contain text from final step', async () => {
          assert.strictEqual(await result.text, 'Hello, world!');
        });

        it('result.steps should contain all steps', async () => {
          expect(await result.steps).toMatchInlineSnapshot(`
            [
              DefaultStepResult {
                "content": [
                  {
                    "providerMetadata": undefined,
                    "text": "thinking",
                    "type": "reasoning",
                  },
                  {
                    "input": {
                      "value": "value",
                    },
                    "providerExecuted": undefined,
                    "providerMetadata": undefined,
                    "title": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-call",
                  },
                  {
                    "dynamic": false,
                    "input": {
                      "value": "value",
                    },
                    "output": "result1",
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "experimental_context": undefined,
                "finishReason": "tool-calls",
                "functionId": undefined,
                "metadata": undefined,
                "model": {
                  "modelId": "mock-model-id",
                  "provider": "mock-provider",
                },
                "providerMetadata": undefined,
                "rawFinishReason": undefined,
                "request": {},
                "response": {
                  "headers": {
                    "call": "1",
                  },
                  "id": "id-0",
                  "messages": [
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "thinking",
                          "type": "reasoning",
                        },
                        {
                          "input": {
                            "value": "value",
                          },
                          "providerExecuted": undefined,
                          "providerOptions": undefined,
                          "toolCallId": "call-1",
                          "toolName": "tool1",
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
                            "value": "result1",
                          },
                          "toolCallId": "call-1",
                          "toolName": "tool1",
                          "type": "tool-result",
                        },
                      ],
                      "role": "tool",
                    },
                  ],
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "stepNumber": 0,
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "warnings": [],
              },
              DefaultStepResult {
                "content": [
                  {
                    "providerMetadata": undefined,
                    "text": "Hello, world!",
                    "type": "text",
                  },
                ],
                "experimental_context": undefined,
                "finishReason": "stop",
                "functionId": undefined,
                "metadata": undefined,
                "model": {
                  "modelId": "mock-model-id",
                  "provider": "mock-provider",
                },
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "request": {},
                "response": {
                  "headers": {
                    "call": "2",
                  },
                  "id": "id-1",
                  "messages": [
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "thinking",
                          "type": "reasoning",
                        },
                        {
                          "input": {
                            "value": "value",
                          },
                          "providerExecuted": undefined,
                          "providerOptions": undefined,
                          "toolCallId": "call-1",
                          "toolName": "tool1",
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
                            "value": "result1",
                          },
                          "toolCallId": "call-1",
                          "toolName": "tool1",
                          "type": "tool-result",
                        },
                      ],
                      "role": "tool",
                    },
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "Hello, world!",
                          "type": "text",
                        },
                      ],
                      "role": "assistant",
                    },
                  ],
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:01.000Z,
                },
                "stepNumber": 1,
                "usage": {
                  "cachedInputTokens": 0,
                  "inputTokenDetails": {
                    "cacheReadTokens": 0,
                    "cacheWriteTokens": 0,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": 10,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": 10,
                  "totalTokens": 13,
                },
                "warnings": [],
              },
            ]
          `);
        });

        it('result.response.messages should contain response messages from all steps', async () => {
          expect((await result.response).messages).toMatchInlineSnapshot(`
            [
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "thinking",
                    "type": "reasoning",
                  },
                  {
                    "input": {
                      "value": "value",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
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
                      "value": "result1",
                    },
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "role": "tool",
              },
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "Hello, world!",
                    "type": "text",
                  },
                ],
                "role": "assistant",
              },
            ]
          `);
        });
      });

      it('should record telemetry data for each step', async () => {
        await result.consumeStream();
        expect(tracer.jsonSpans).toMatchSnapshot();
      });

      it('should have correct ui message stream', async () => {
        expect(await convertReadableStreamToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "id": "0",
                "type": "reasoning-start",
              },
              {
                "delta": "thinking",
                "id": "0",
                "type": "reasoning-delta",
              },
              {
                "id": "0",
                "type": "reasoning-end",
              },
              {
                "input": {
                  "value": "value",
                },
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-input-available",
              },
              {
                "output": "result1",
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "type": "finish-step",
              },
              {
                "type": "start-step",
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "delta": "Hello, ",
                "id": "1",
                "type": "text-delta",
              },
              {
                "delta": "world!",
                "id": "1",
                "type": "text-delta",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "stop",
                "type": "finish",
              },
            ]
          `);
      });
    });

    describe('2 steps: initial, tool-result with prepareStep', () => {
      let doStreamCalls: Array<LanguageModelV3CallOptions>;
      let prepareStepCalls: Array<{
        modelId: string;
        stepNumber: number;
        steps: Array<StepResult<any>>;
        messages: Array<ModelMessage>;
        experimental_context: unknown;
      }>;

      beforeEach(async () => {
        doStreamCalls = [];
        prepareStepCalls = [];

        result = streamText({
          model: new MockLanguageModelV3({
            doStream: async options => {
              doStreamCalls.push(options);
              switch (doStreamCalls.length) {
                case 1:
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'id-0',
                        modelId: 'mock-model-id',
                        timestamp: new Date(0),
                      },
                      {
                        type: 'tool-call',
                        toolCallId: 'call-1',
                        toolName: 'tool1',
                        input: `{ "value": "value" }`,
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'tool-calls', raw: undefined },
                        usage: testUsage,
                      },
                    ]),
                    response: { headers: { call: '1' } },
                  };
                case 2:
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'id-1',
                        modelId: 'mock-model-id',
                        timestamp: new Date(1000),
                      },
                      { type: 'text-start', id: '2' },
                      { type: 'text-delta', id: '2', delta: 'Hello, ' },
                      { type: 'text-delta', id: '2', delta: `world!` },
                      { type: 'text-end', id: '2' },
                      {
                        type: 'finish',
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: testUsage2,
                      },
                    ]),
                    response: { headers: { call: '2' } },
                  };
                default:
                  throw new Error(
                    `Unexpected response count: ${doStreamCalls.length}`,
                  );
              }
            },
          }),
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: async () => 'result1',
            }),
          },
          experimental_context: { context: 'state1' },
          prompt: 'test-input',
          stopWhen: stepCountIs(3),
          prepareStep: async ({
            model,
            stepNumber,
            steps,
            messages,
            experimental_context,
          }) => {
            prepareStepCalls.push({
              modelId: typeof model === 'string' ? model : model.modelId,
              stepNumber,
              steps,
              messages,
              experimental_context,
            });

            if (stepNumber === 0) {
              return {
                toolChoice: {
                  type: 'tool',
                  toolName: 'tool1' as const,
                },
                system: 'system-message-0',
                messages: [
                  {
                    role: 'user',
                    content: 'new input from prepareStep',
                  },
                ],
                experimental_context: { context: 'state2' },
              };
            }

            if (stepNumber === 1) {
              return {
                activeTools: [],
                system: 'system-message-1',
                experimental_context: { context: 'state3' },
              };
            }
          },
        });
      });

      it('should contain all doStream calls', async () => {
        await result.consumeStream();
        expect(doStreamCalls).toMatchInlineSnapshot(`
          [
            {
              "abortSignal": undefined,
              "frequencyPenalty": undefined,
              "headers": undefined,
              "includeRawChunks": false,
              "maxOutputTokens": undefined,
              "presencePenalty": undefined,
              "prompt": [
                {
                  "content": "system-message-0",
                  "role": "system",
                },
                {
                  "content": [
                    {
                      "text": "new input from prepareStep",
                      "type": "text",
                    },
                  ],
                  "providerOptions": undefined,
                  "role": "user",
                },
              ],
              "providerOptions": undefined,
              "responseFormat": undefined,
              "seed": undefined,
              "stopSequences": undefined,
              "temperature": undefined,
              "toolChoice": {
                "toolName": "tool1",
                "type": "tool",
              },
              "tools": [
                {
                  "description": undefined,
                  "inputSchema": {
                    "$schema": "http://json-schema.org/draft-07/schema#",
                    "additionalProperties": false,
                    "properties": {
                      "value": {
                        "type": "string",
                      },
                    },
                    "required": [
                      "value",
                    ],
                    "type": "object",
                  },
                  "name": "tool1",
                  "providerOptions": undefined,
                  "type": "function",
                },
              ],
              "topK": undefined,
              "topP": undefined,
            },
            {
              "abortSignal": undefined,
              "frequencyPenalty": undefined,
              "headers": undefined,
              "includeRawChunks": false,
              "maxOutputTokens": undefined,
              "presencePenalty": undefined,
              "prompt": [
                {
                  "content": "system-message-1",
                  "role": "system",
                },
                {
                  "content": [
                    {
                      "text": "test-input",
                      "type": "text",
                    },
                  ],
                  "providerOptions": undefined,
                  "role": "user",
                },
                {
                  "content": [
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerOptions": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-call",
                    },
                  ],
                  "providerOptions": undefined,
                  "role": "assistant",
                },
                {
                  "content": [
                    {
                      "output": {
                        "type": "text",
                        "value": "result1",
                      },
                      "providerOptions": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "providerOptions": undefined,
                  "role": "tool",
                },
              ],
              "providerOptions": undefined,
              "responseFormat": undefined,
              "seed": undefined,
              "stopSequences": undefined,
              "temperature": undefined,
              "toolChoice": {
                "type": "auto",
              },
              "tools": [],
              "topK": undefined,
              "topP": undefined,
            },
          ]
        `);
      });

      it('should contain all prepareStep calls', async () => {
        await result.consumeStream();
        expect(prepareStepCalls).toMatchInlineSnapshot(`
          [
            {
              "experimental_context": {
                "context": "state1",
              },
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
              ],
              "modelId": "mock-model-id",
              "stepNumber": 0,
              "steps": [
                DefaultStepResult {
                  "content": [
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerMetadata": undefined,
                      "title": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-call",
                    },
                    {
                      "dynamic": false,
                      "input": {
                        "value": "value",
                      },
                      "output": "result1",
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "experimental_context": {
                    "context": "state2",
                  },
                  "finishReason": "tool-calls",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": undefined,
                  "request": {},
                  "response": {
                    "headers": {
                      "call": "1",
                    },
                    "id": "id-0",
                    "messages": [
                      {
                        "content": [
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "result1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:00.000Z,
                  },
                  "stepNumber": 0,
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
                DefaultStepResult {
                  "content": [
                    {
                      "providerMetadata": undefined,
                      "text": "Hello, world!",
                      "type": "text",
                    },
                  ],
                  "experimental_context": {
                    "context": "state3",
                  },
                  "finishReason": "stop",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": "stop",
                  "request": {},
                  "response": {
                    "headers": {
                      "call": "2",
                    },
                    "id": "id-1",
                    "messages": [
                      {
                        "content": [
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "result1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                      {
                        "content": [
                          {
                            "providerOptions": undefined,
                            "text": "Hello, world!",
                            "type": "text",
                          },
                        ],
                        "role": "assistant",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:01.000Z,
                  },
                  "stepNumber": 1,
                  "usage": {
                    "cachedInputTokens": 0,
                    "inputTokenDetails": {
                      "cacheReadTokens": 0,
                      "cacheWriteTokens": 0,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": 10,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": 10,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
              ],
            },
            {
              "experimental_context": {
                "context": "state2",
              },
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
                {
                  "content": [
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerOptions": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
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
                        "value": "result1",
                      },
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "role": "tool",
                },
              ],
              "modelId": "mock-model-id",
              "stepNumber": 1,
              "steps": [
                DefaultStepResult {
                  "content": [
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerMetadata": undefined,
                      "title": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-call",
                    },
                    {
                      "dynamic": false,
                      "input": {
                        "value": "value",
                      },
                      "output": "result1",
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "experimental_context": {
                    "context": "state2",
                  },
                  "finishReason": "tool-calls",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": undefined,
                  "request": {},
                  "response": {
                    "headers": {
                      "call": "1",
                    },
                    "id": "id-0",
                    "messages": [
                      {
                        "content": [
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "result1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:00.000Z,
                  },
                  "stepNumber": 0,
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
                DefaultStepResult {
                  "content": [
                    {
                      "providerMetadata": undefined,
                      "text": "Hello, world!",
                      "type": "text",
                    },
                  ],
                  "experimental_context": {
                    "context": "state3",
                  },
                  "finishReason": "stop",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": "stop",
                  "request": {},
                  "response": {
                    "headers": {
                      "call": "2",
                    },
                    "id": "id-1",
                    "messages": [
                      {
                        "content": [
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "result1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                      {
                        "content": [
                          {
                            "providerOptions": undefined,
                            "text": "Hello, world!",
                            "type": "text",
                          },
                        ],
                        "role": "assistant",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:01.000Z,
                  },
                  "stepNumber": 1,
                  "usage": {
                    "cachedInputTokens": 0,
                    "inputTokenDetails": {
                      "cacheReadTokens": 0,
                      "cacheWriteTokens": 0,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": 10,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": 10,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
              ],
            },
          ]
        `);
      });
    });

    describe('2 steps: initial, tool-result with transformed tool results', () => {
      const upperCaseToolResultTransform = () =>
        new TransformStream<
          TextStreamPart<{ tool1: Tool<{ value: string }, string> }>,
          TextStreamPart<{ tool1: Tool<{ value: string }, string> }>
        >({
          transform(chunk, controller) {
            if (chunk.type === 'tool-result' && !chunk.dynamic) {
              chunk.output = chunk.output.toUpperCase();
              chunk.input = {
                ...chunk.input,
                value: chunk.input.value.toUpperCase(),
              };
            }

            controller.enqueue(chunk);
          },
        });

      beforeEach(async () => {
        let responseCount = 0;
        result = streamText({
          model: new MockLanguageModelV3({
            doStream: async ({ prompt, tools, toolChoice }) => {
              switch (responseCount++) {
                case 0: {
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'id-0',
                        modelId: 'mock-model-id',
                        timestamp: new Date(0),
                      },
                      { type: 'reasoning-start', id: 'id-0' },
                      {
                        type: 'reasoning-delta',
                        id: 'id-0',
                        delta: 'thinking',
                      },
                      { type: 'reasoning-end', id: 'id-0' },
                      {
                        type: 'tool-call',
                        toolCallId: 'call-1',
                        toolName: 'tool1',
                        input: `{ "value": "value" }`,
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'tool-calls', raw: undefined },
                        usage: testUsage,
                      },
                    ]),
                    response: { headers: { call: '1' } },
                  };
                }
                case 1: {
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'id-1',
                        modelId: 'mock-model-id',
                        timestamp: new Date(1000),
                      },
                      { type: 'text-start', id: '1' },
                      { type: 'text-delta', id: '1', delta: 'Hello, ' },
                      { type: 'text-delta', id: '1', delta: `world!` },
                      { type: 'text-end', id: '1' },
                      {
                        type: 'finish',
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: testUsage2,
                      },
                    ]),
                    response: { headers: { call: '2' } },
                  };
                }
                default:
                  throw new Error(
                    `Unexpected response count: ${responseCount}`,
                  );
              }
            },
          }),
          tools: {
            tool1: {
              inputSchema: z.object({ value: z.string() }),
              execute: async () => 'result1',
            },
          },
          experimental_transform: upperCaseToolResultTransform,
          prompt: 'test-input',
          onFinish: async event => {
            expect(onFinishResult).to.be.undefined;
            onFinishResult = event as unknown as typeof onFinishResult;
          },
          onStepFinish: async event => {
            onStepFinishResults.push(event);
          },
          experimental_telemetry: { isEnabled: true, tracer },
          stopWhen: stepCountIs(3),
          _internal: {
            now: mockValues(0, 100, 500, 600, 1000),
            generateId: mockId({ prefix: 'id' }),
          },
        });
      });

      it('should contain assistant response message and tool message from all steps', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "id": "id-0",
                "type": "reasoning-start",
              },
              {
                "id": "id-0",
                "providerMetadata": undefined,
                "text": "thinking",
                "type": "reasoning-delta",
              },
              {
                "id": "id-0",
                "type": "reasoning-end",
              },
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              {
                "dynamic": false,
                "input": {
                  "value": "VALUE",
                },
                "output": "RESULT1",
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
              {
                "finishReason": "tool-calls",
                "providerMetadata": undefined,
                "rawFinishReason": undefined,
                "response": {
                  "headers": {
                    "call": "1",
                  },
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "Hello, ",
                "type": "text-delta",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "world!",
                "type": "text-delta",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "finishReason": "stop",
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "response": {
                  "headers": {
                    "call": "2",
                  },
                  "id": "id-1",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:01.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": 0,
                  "inputTokenDetails": {
                    "cacheReadTokens": 0,
                    "cacheWriteTokens": 0,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": 10,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": 10,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "stop",
                "rawFinishReason": "stop",
                "totalUsage": {
                  "cachedInputTokens": 0,
                  "inputTokenDetails": {
                    "cacheReadTokens": 0,
                    "cacheWriteTokens": 0,
                    "noCacheTokens": 6,
                  },
                  "inputTokens": 6,
                  "outputTokenDetails": {
                    "reasoningTokens": 10,
                    "textTokens": 20,
                  },
                  "outputTokens": 20,
                  "reasoningTokens": 10,
                  "totalTokens": 26,
                },
                "type": "finish",
              },
            ]
          `);
      });

      describe('callbacks', () => {
        beforeEach(async () => {
          await result.consumeStream();
        });

        it('onFinish should send correct information', async () => {
          expect(onFinishResult).toMatchInlineSnapshot(`
            {
              "content": [
                {
                  "providerMetadata": undefined,
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "dynamicToolCalls": [],
              "dynamicToolResults": [],
              "experimental_context": undefined,
              "files": [],
              "finishReason": "stop",
              "functionId": undefined,
              "metadata": undefined,
              "model": {
                "modelId": "mock-model-id",
                "provider": "mock-provider",
              },
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "reasoning": [],
              "reasoningText": undefined,
              "request": {},
              "response": {
                "headers": {
                  "call": "2",
                },
                "id": "id-1",
                "messages": [
                  {
                    "content": [
                      {
                        "providerOptions": undefined,
                        "text": "thinking",
                        "type": "reasoning",
                      },
                      {
                        "input": {
                          "value": "value",
                        },
                        "providerExecuted": undefined,
                        "providerOptions": undefined,
                        "toolCallId": "call-1",
                        "toolName": "tool1",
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
                          "value": "RESULT1",
                        },
                        "toolCallId": "call-1",
                        "toolName": "tool1",
                        "type": "tool-result",
                      },
                    ],
                    "role": "tool",
                  },
                  {
                    "content": [
                      {
                        "providerOptions": undefined,
                        "text": "Hello, world!",
                        "type": "text",
                      },
                    ],
                    "role": "assistant",
                  },
                ],
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:01.000Z,
              },
              "sources": [],
              "staticToolCalls": [],
              "staticToolResults": [],
              "stepNumber": 1,
              "steps": [
                DefaultStepResult {
                  "content": [
                    {
                      "providerMetadata": undefined,
                      "text": "thinking",
                      "type": "reasoning",
                    },
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerMetadata": undefined,
                      "title": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-call",
                    },
                    {
                      "dynamic": false,
                      "input": {
                        "value": "VALUE",
                      },
                      "output": "RESULT1",
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "experimental_context": undefined,
                  "finishReason": "tool-calls",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": undefined,
                  "request": {},
                  "response": {
                    "headers": {
                      "call": "1",
                    },
                    "id": "id-0",
                    "messages": [
                      {
                        "content": [
                          {
                            "providerOptions": undefined,
                            "text": "thinking",
                            "type": "reasoning",
                          },
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "RESULT1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:00.000Z,
                  },
                  "stepNumber": 0,
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
                DefaultStepResult {
                  "content": [
                    {
                      "providerMetadata": undefined,
                      "text": "Hello, world!",
                      "type": "text",
                    },
                  ],
                  "experimental_context": undefined,
                  "finishReason": "stop",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": "stop",
                  "request": {},
                  "response": {
                    "headers": {
                      "call": "2",
                    },
                    "id": "id-1",
                    "messages": [
                      {
                        "content": [
                          {
                            "providerOptions": undefined,
                            "text": "thinking",
                            "type": "reasoning",
                          },
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "RESULT1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                      {
                        "content": [
                          {
                            "providerOptions": undefined,
                            "text": "Hello, world!",
                            "type": "text",
                          },
                        ],
                        "role": "assistant",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:01.000Z,
                  },
                  "stepNumber": 1,
                  "usage": {
                    "cachedInputTokens": 0,
                    "inputTokenDetails": {
                      "cacheReadTokens": 0,
                      "cacheWriteTokens": 0,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": 10,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": 10,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
              ],
              "text": "Hello, world!",
              "toolCalls": [],
              "toolResults": [],
              "totalUsage": {
                "cachedInputTokens": 0,
                "inputTokenDetails": {
                  "cacheReadTokens": 0,
                  "cacheWriteTokens": 0,
                  "noCacheTokens": 6,
                },
                "inputTokens": 6,
                "outputTokenDetails": {
                  "reasoningTokens": 10,
                  "textTokens": 20,
                },
                "outputTokens": 20,
                "reasoningTokens": 10,
                "totalTokens": 26,
              },
              "usage": {
                "cachedInputTokens": 0,
                "inputTokenDetails": {
                  "cacheReadTokens": 0,
                  "cacheWriteTokens": 0,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": 10,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": 10,
                "totalTokens": 13,
              },
              "warnings": [],
            }
          `);
        });

        it('onStepFinish should send correct information', async () => {
          expect(onStepFinishResults).toMatchInlineSnapshot(`
            [
              DefaultStepResult {
                "content": [
                  {
                    "providerMetadata": undefined,
                    "text": "thinking",
                    "type": "reasoning",
                  },
                  {
                    "input": {
                      "value": "value",
                    },
                    "providerExecuted": undefined,
                    "providerMetadata": undefined,
                    "title": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-call",
                  },
                  {
                    "dynamic": false,
                    "input": {
                      "value": "VALUE",
                    },
                    "output": "RESULT1",
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "experimental_context": undefined,
                "finishReason": "tool-calls",
                "functionId": undefined,
                "metadata": undefined,
                "model": {
                  "modelId": "mock-model-id",
                  "provider": "mock-provider",
                },
                "providerMetadata": undefined,
                "rawFinishReason": undefined,
                "request": {},
                "response": {
                  "headers": {
                    "call": "1",
                  },
                  "id": "id-0",
                  "messages": [
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "thinking",
                          "type": "reasoning",
                        },
                        {
                          "input": {
                            "value": "value",
                          },
                          "providerExecuted": undefined,
                          "providerOptions": undefined,
                          "toolCallId": "call-1",
                          "toolName": "tool1",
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
                            "value": "RESULT1",
                          },
                          "toolCallId": "call-1",
                          "toolName": "tool1",
                          "type": "tool-result",
                        },
                      ],
                      "role": "tool",
                    },
                  ],
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "stepNumber": 0,
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "warnings": [],
              },
              DefaultStepResult {
                "content": [
                  {
                    "providerMetadata": undefined,
                    "text": "Hello, world!",
                    "type": "text",
                  },
                ],
                "experimental_context": undefined,
                "finishReason": "stop",
                "functionId": undefined,
                "metadata": undefined,
                "model": {
                  "modelId": "mock-model-id",
                  "provider": "mock-provider",
                },
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "request": {},
                "response": {
                  "headers": {
                    "call": "2",
                  },
                  "id": "id-1",
                  "messages": [
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "thinking",
                          "type": "reasoning",
                        },
                        {
                          "input": {
                            "value": "value",
                          },
                          "providerExecuted": undefined,
                          "providerOptions": undefined,
                          "toolCallId": "call-1",
                          "toolName": "tool1",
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
                            "value": "RESULT1",
                          },
                          "toolCallId": "call-1",
                          "toolName": "tool1",
                          "type": "tool-result",
                        },
                      ],
                      "role": "tool",
                    },
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "Hello, world!",
                          "type": "text",
                        },
                      ],
                      "role": "assistant",
                    },
                  ],
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:01.000Z,
                },
                "stepNumber": 1,
                "usage": {
                  "cachedInputTokens": 0,
                  "inputTokenDetails": {
                    "cacheReadTokens": 0,
                    "cacheWriteTokens": 0,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": 10,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": 10,
                  "totalTokens": 13,
                },
                "warnings": [],
              },
            ]
          `);
        });
      });

      describe('value promises', () => {
        it('result.totalUsage should contain total token usage', async () => {
          expect(await result.totalUsage).toMatchInlineSnapshot(`
            {
              "cachedInputTokens": 0,
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 6,
              },
              "inputTokens": 6,
              "outputTokenDetails": {
                "reasoningTokens": 10,
                "textTokens": 20,
              },
              "outputTokens": 20,
              "reasoningTokens": 10,
              "totalTokens": 26,
            }
          `);
        });

        it('result.usage should contain token usage from final step', async () => {
          expect(await result.totalUsage).toMatchInlineSnapshot(`
            {
              "cachedInputTokens": 0,
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 6,
              },
              "inputTokens": 6,
              "outputTokenDetails": {
                "reasoningTokens": 10,
                "textTokens": 20,
              },
              "outputTokens": 20,
              "reasoningTokens": 10,
              "totalTokens": 26,
            }
          `);
        });

        it('result.finishReason should contain finish reason from final step', async () => {
          assert.strictEqual(await result.finishReason, 'stop');
        });

        it('result.text should contain text from final step', async () => {
          assert.strictEqual(await result.text, 'Hello, world!');
        });

        it('result.steps should contain all steps', async () => {
          expect(await result.steps).toMatchInlineSnapshot(`
            [
              DefaultStepResult {
                "content": [
                  {
                    "providerMetadata": undefined,
                    "text": "thinking",
                    "type": "reasoning",
                  },
                  {
                    "input": {
                      "value": "value",
                    },
                    "providerExecuted": undefined,
                    "providerMetadata": undefined,
                    "title": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-call",
                  },
                  {
                    "dynamic": false,
                    "input": {
                      "value": "VALUE",
                    },
                    "output": "RESULT1",
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "experimental_context": undefined,
                "finishReason": "tool-calls",
                "functionId": undefined,
                "metadata": undefined,
                "model": {
                  "modelId": "mock-model-id",
                  "provider": "mock-provider",
                },
                "providerMetadata": undefined,
                "rawFinishReason": undefined,
                "request": {},
                "response": {
                  "headers": {
                    "call": "1",
                  },
                  "id": "id-0",
                  "messages": [
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "thinking",
                          "type": "reasoning",
                        },
                        {
                          "input": {
                            "value": "value",
                          },
                          "providerExecuted": undefined,
                          "providerOptions": undefined,
                          "toolCallId": "call-1",
                          "toolName": "tool1",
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
                            "value": "RESULT1",
                          },
                          "toolCallId": "call-1",
                          "toolName": "tool1",
                          "type": "tool-result",
                        },
                      ],
                      "role": "tool",
                    },
                  ],
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "stepNumber": 0,
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "warnings": [],
              },
              DefaultStepResult {
                "content": [
                  {
                    "providerMetadata": undefined,
                    "text": "Hello, world!",
                    "type": "text",
                  },
                ],
                "experimental_context": undefined,
                "finishReason": "stop",
                "functionId": undefined,
                "metadata": undefined,
                "model": {
                  "modelId": "mock-model-id",
                  "provider": "mock-provider",
                },
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "request": {},
                "response": {
                  "headers": {
                    "call": "2",
                  },
                  "id": "id-1",
                  "messages": [
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "thinking",
                          "type": "reasoning",
                        },
                        {
                          "input": {
                            "value": "value",
                          },
                          "providerExecuted": undefined,
                          "providerOptions": undefined,
                          "toolCallId": "call-1",
                          "toolName": "tool1",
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
                            "value": "RESULT1",
                          },
                          "toolCallId": "call-1",
                          "toolName": "tool1",
                          "type": "tool-result",
                        },
                      ],
                      "role": "tool",
                    },
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "Hello, world!",
                          "type": "text",
                        },
                      ],
                      "role": "assistant",
                    },
                  ],
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:01.000Z,
                },
                "stepNumber": 1,
                "usage": {
                  "cachedInputTokens": 0,
                  "inputTokenDetails": {
                    "cacheReadTokens": 0,
                    "cacheWriteTokens": 0,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": 10,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": 10,
                  "totalTokens": 13,
                },
                "warnings": [],
              },
            ]
          `);
        });

        it('result.response.messages should contain response messages from all steps', async () => {
          expect((await result.response).messages).toMatchInlineSnapshot(`
            [
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "thinking",
                    "type": "reasoning",
                  },
                  {
                    "input": {
                      "value": "value",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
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
                      "value": "RESULT1",
                    },
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "role": "tool",
              },
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "Hello, world!",
                    "type": "text",
                  },
                ],
                "role": "assistant",
              },
            ]
          `);
        });
      });

      it('should record telemetry data for each step', async () => {
        await result.consumeStream();
        expect(tracer.jsonSpans).toMatchInlineSnapshot(`
          [
            {
              "attributes": {
                "ai.model.id": "mock-model-id",
                "ai.model.provider": "mock-provider",
                "ai.operationId": "ai.streamText",
                "ai.prompt": "{"prompt":"test-input"}",
                "ai.response.finishReason": "stop",
                "ai.response.text": "Hello, world!",
                "ai.settings.maxRetries": 2,
                "ai.usage.cachedInputTokens": 0,
                "ai.usage.inputTokenDetails.cacheReadTokens": 0,
                "ai.usage.inputTokenDetails.cacheWriteTokens": 0,
                "ai.usage.inputTokenDetails.noCacheTokens": 6,
                "ai.usage.inputTokens": 6,
                "ai.usage.outputTokenDetails.reasoningTokens": 10,
                "ai.usage.outputTokenDetails.textTokens": 20,
                "ai.usage.outputTokens": 20,
                "ai.usage.reasoningTokens": 10,
                "ai.usage.totalTokens": 26,
                "operation.name": "ai.streamText",
              },
              "events": [],
              "name": "ai.streamText",
            },
            {
              "attributes": {
                "ai.model.id": "mock-model-id",
                "ai.model.provider": "mock-provider",
                "ai.operationId": "ai.streamText.doStream",
                "ai.prompt.messages": "[{"role":"user","content":[{"type":"text","text":"test-input"}]}]",
                "ai.prompt.toolChoice": "{"type":"auto"}",
                "ai.prompt.tools": [
                  "{"type":"function","name":"tool1","inputSchema":{"$schema":"http://json-schema.org/draft-07/schema#","type":"object","properties":{"value":{"type":"string"}},"required":["value"],"additionalProperties":false}}",
                ],
                "ai.response.avgOutputTokensPerSecond": 20,
                "ai.response.finishReason": "tool-calls",
                "ai.response.id": "id-0",
                "ai.response.model": "mock-model-id",
                "ai.response.msToFinish": 500,
                "ai.response.msToFirstChunk": 100,
                "ai.response.reasoning": "thinking",
                "ai.response.text": "",
                "ai.response.timestamp": "1970-01-01T00:00:00.000Z",
                "ai.response.toolCalls": "[{"type":"tool-call","toolCallId":"call-1","toolName":"tool1","input":{"value":"value"}}]",
                "ai.settings.maxRetries": 2,
                "ai.usage.inputTokenDetails.noCacheTokens": 3,
                "ai.usage.inputTokens": 3,
                "ai.usage.outputTokenDetails.textTokens": 10,
                "ai.usage.outputTokens": 10,
                "ai.usage.totalTokens": 13,
                "gen_ai.request.model": "mock-model-id",
                "gen_ai.response.finish_reasons": [
                  "tool-calls",
                ],
                "gen_ai.response.id": "id-0",
                "gen_ai.response.model": "mock-model-id",
                "gen_ai.system": "mock-provider",
                "gen_ai.usage.input_tokens": 3,
                "gen_ai.usage.output_tokens": 10,
                "operation.name": "ai.streamText.doStream",
              },
              "events": [
                {
                  "attributes": {
                    "ai.response.msToFirstChunk": 100,
                  },
                  "name": "ai.stream.firstChunk",
                },
                {
                  "attributes": undefined,
                  "name": "ai.stream.finish",
                },
              ],
              "name": "ai.streamText.doStream",
            },
            {
              "attributes": {
                "ai.operationId": "ai.toolCall",
                "ai.toolCall.args": "{"value":"value"}",
                "ai.toolCall.id": "call-1",
                "ai.toolCall.name": "tool1",
                "ai.toolCall.result": ""result1"",
                "operation.name": "ai.toolCall",
              },
              "events": [],
              "name": "ai.toolCall",
            },
            {
              "attributes": {
                "ai.model.id": "mock-model-id",
                "ai.model.provider": "mock-provider",
                "ai.operationId": "ai.streamText.doStream",
                "ai.prompt.messages": "[{"role":"user","content":[{"type":"text","text":"test-input"}]},{"role":"assistant","content":[{"type":"reasoning","text":"thinking"},{"type":"tool-call","toolCallId":"call-1","toolName":"tool1","input":{"value":"value"}}]},{"role":"tool","content":[{"type":"tool-result","toolCallId":"call-1","toolName":"tool1","output":{"type":"text","value":"RESULT1"}}]}]",
                "ai.prompt.toolChoice": "{"type":"auto"}",
                "ai.prompt.tools": [
                  "{"type":"function","name":"tool1","inputSchema":{"$schema":"http://json-schema.org/draft-07/schema#","type":"object","properties":{"value":{"type":"string"}},"required":["value"],"additionalProperties":false}}",
                ],
                "ai.response.avgOutputTokensPerSecond": 25,
                "ai.response.finishReason": "stop",
                "ai.response.id": "id-1",
                "ai.response.model": "mock-model-id",
                "ai.response.msToFinish": 400,
                "ai.response.msToFirstChunk": 400,
                "ai.response.text": "Hello, world!",
                "ai.response.timestamp": "1970-01-01T00:00:01.000Z",
                "ai.settings.maxRetries": 2,
                "ai.usage.cachedInputTokens": 0,
                "ai.usage.inputTokenDetails.cacheReadTokens": 0,
                "ai.usage.inputTokenDetails.cacheWriteTokens": 0,
                "ai.usage.inputTokenDetails.noCacheTokens": 3,
                "ai.usage.inputTokens": 3,
                "ai.usage.outputTokenDetails.reasoningTokens": 10,
                "ai.usage.outputTokenDetails.textTokens": 10,
                "ai.usage.outputTokens": 10,
                "ai.usage.reasoningTokens": 10,
                "ai.usage.totalTokens": 13,
                "gen_ai.request.model": "mock-model-id",
                "gen_ai.response.finish_reasons": [
                  "stop",
                ],
                "gen_ai.response.id": "id-1",
                "gen_ai.response.model": "mock-model-id",
                "gen_ai.system": "mock-provider",
                "gen_ai.usage.input_tokens": 3,
                "gen_ai.usage.output_tokens": 10,
                "operation.name": "ai.streamText.doStream",
              },
              "events": [
                {
                  "attributes": {
                    "ai.response.msToFirstChunk": 400,
                  },
                  "name": "ai.stream.firstChunk",
                },
                {
                  "attributes": undefined,
                  "name": "ai.stream.finish",
                },
              ],
              "name": "ai.streamText.doStream",
            },
          ]
        `);
      });

      it('should have correct ui message stream', async () => {
        expect(await convertReadableStreamToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "id": "id-0",
                "type": "reasoning-start",
              },
              {
                "delta": "thinking",
                "id": "id-0",
                "type": "reasoning-delta",
              },
              {
                "id": "id-0",
                "type": "reasoning-end",
              },
              {
                "input": {
                  "value": "value",
                },
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-input-available",
              },
              {
                "output": "RESULT1",
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "type": "finish-step",
              },
              {
                "type": "start-step",
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "delta": "Hello, ",
                "id": "1",
                "type": "text-delta",
              },
              {
                "delta": "world!",
                "id": "1",
                "type": "text-delta",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "stop",
                "type": "finish",
              },
            ]
          `);
      });
    });

    describe('2 stop conditions', () => {
      let stopConditionCalls: Array<{
        number: number;
        steps: StepResult<any>[];
      }>;

      beforeEach(async () => {
        stopConditionCalls = [];

        let responseCount = 0;
        result = streamText({
          model: new MockLanguageModelV3({
            doStream: async () => {
              switch (responseCount++) {
                case 0: {
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'id-0',
                        modelId: 'mock-model-id',
                        timestamp: new Date(0),
                      },
                      {
                        type: 'reasoning-start',
                        id: 'id-0',
                      },
                      {
                        type: 'reasoning-delta',
                        id: 'id-0',
                        delta: 'thinking',
                      },
                      {
                        type: 'reasoning-end',
                        id: 'id-0',
                      },
                      {
                        type: 'tool-call',
                        id: 'call-1',
                        toolCallId: 'call-1',
                        toolName: 'tool1',
                        input: `{ "value": "value" }`,
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'tool-calls', raw: undefined },
                        usage: testUsage,
                      },
                    ]),
                    response: { headers: { call: '1' } },
                  };
                }
                default:
                  throw new Error(
                    `Unexpected response count: ${responseCount}`,
                  );
              }
            },
          }),
          tools: {
            tool1: {
              inputSchema: z.object({ value: z.string() }),
              execute: async () => 'result1',
            },
          },
          prompt: 'test-input',
          experimental_telemetry: { isEnabled: true, tracer },
          stopWhen: [
            ({ steps }) => {
              stopConditionCalls.push({ number: 0, steps });
              return false;
            },
            ({ steps }) => {
              stopConditionCalls.push({ number: 1, steps });
              return true;
            },
          ],
          _internal: {
            now: mockValues(0, 100, 500, 600, 1000),
          },
        });
      });

      it('result.steps should contain a single step', async () => {
        expect((await result.steps).length).toStrictEqual(1);
      });

      it('stopConditionCalls should be called for each stop condition', async () => {
        await result.consumeStream();
        expect(stopConditionCalls).toMatchInlineSnapshot(`
          [
            {
              "number": 0,
              "steps": [
                DefaultStepResult {
                  "content": [
                    {
                      "providerMetadata": undefined,
                      "text": "thinking",
                      "type": "reasoning",
                    },
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerMetadata": undefined,
                      "title": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-call",
                    },
                    {
                      "dynamic": false,
                      "input": {
                        "value": "value",
                      },
                      "output": "result1",
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "experimental_context": undefined,
                  "finishReason": "tool-calls",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": undefined,
                  "request": {},
                  "response": {
                    "headers": {
                      "call": "1",
                    },
                    "id": "id-0",
                    "messages": [
                      {
                        "content": [
                          {
                            "providerOptions": undefined,
                            "text": "thinking",
                            "type": "reasoning",
                          },
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "result1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:00.000Z,
                  },
                  "stepNumber": 0,
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
              ],
            },
            {
              "number": 1,
              "steps": [
                DefaultStepResult {
                  "content": [
                    {
                      "providerMetadata": undefined,
                      "text": "thinking",
                      "type": "reasoning",
                    },
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerMetadata": undefined,
                      "title": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-call",
                    },
                    {
                      "dynamic": false,
                      "input": {
                        "value": "value",
                      },
                      "output": "result1",
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "experimental_context": undefined,
                  "finishReason": "tool-calls",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": undefined,
                  "request": {},
                  "response": {
                    "headers": {
                      "call": "1",
                    },
                    "id": "id-0",
                    "messages": [
                      {
                        "content": [
                          {
                            "providerOptions": undefined,
                            "text": "thinking",
                            "type": "reasoning",
                          },
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "result1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:00.000Z,
                  },
                  "stepNumber": 0,
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
              ],
            },
          ]
        `);
      });
    });

    it('should complete tool loop with isLoopFinished()', async () => {
      let responseCount = 0;
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            switch (responseCount++) {
              case 0:
                return {
                  stream: convertArrayToReadableStream([
                    {
                      type: 'response-metadata',
                      id: 'id-0',
                      modelId: 'mock-model-id',
                      timestamp: new Date(0),
                    },
                    {
                      type: 'tool-call',
                      id: 'call-1',
                      toolCallId: 'call-1',
                      toolName: 'tool1',
                      input: `{ "value": "value" }`,
                    },
                    {
                      type: 'finish',
                      finishReason: { unified: 'tool-calls', raw: undefined },
                      usage: testUsage,
                    },
                  ]),
                  response: {},
                };
              case 1:
                return {
                  stream: convertArrayToReadableStream([
                    {
                      type: 'response-metadata',
                      id: 'id-1',
                      modelId: 'mock-model-id',
                      timestamp: new Date(1000),
                    },
                    { type: 'text-start', id: '1' },
                    { type: 'text-delta', id: '1', delta: 'Done!' },
                    { type: 'text-end', id: '1' },
                    {
                      type: 'finish',
                      finishReason: { unified: 'stop', raw: 'stop' },
                      usage: testUsage,
                    },
                  ]),
                  response: {},
                };
              default:
                throw new Error(`Unexpected response count: ${responseCount}`);
            }
          },
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'result1',
          },
        },
        prompt: 'test-input',
        stopWhen: isLoopFinished(),
      });

      await result.consumeStream();

      expect(await result.text).toBe('Done!');
      expect((await result.steps).length).toBe(2);
    });
  });

  describe('multi-step part IDs', () => {
    it('should emit unique text part IDs across steps when providers reuse IDs', async () => {
      let responseCount = 0;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            switch (responseCount++) {
              case 0:
                return {
                  stream: convertArrayToReadableStream([
                    { type: 'text-start', id: '0' },
                    { type: 'text-delta', id: '0', delta: 'Let me check.' },
                    { type: 'text-end', id: '0' },
                    {
                      type: 'tool-call',
                      toolCallId: 'call-1',
                      toolName: 'tool1',
                      input: `{ "value": "test" }`,
                    },
                    {
                      type: 'finish',
                      finishReason: { unified: 'tool-calls', raw: undefined },
                      usage: testUsage,
                    },
                  ]),
                };
              case 1:
                return {
                  stream: convertArrayToReadableStream([
                    // provider part IDs restart at 0 on the new model call:
                    { type: 'text-start', id: '0' },
                    { type: 'text-delta', id: '0', delta: 'It is sunny.' },
                    { type: 'text-end', id: '0' },
                    {
                      type: 'finish',
                      finishReason: { unified: 'stop', raw: 'stop' },
                      usage: testUsage,
                    },
                  ]),
                };
              default:
                throw new Error(`Unexpected response count: ${responseCount}`);
            }
          },
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'result1',
          },
        },
        prompt: 'test-input',
        stopWhen: stepCountIs(2),
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
      });

      const parts = await convertAsyncIterableToArray(result.fullStream);

      // no mismatched part errors were recorded:
      expect(parts.filter(part => part.type === 'error')).toEqual([]);

      // the first provider ID is kept, the collision is remapped, and
      // delta/end parts carry the same ID as their start part:
      expect(
        parts.filter(
          part =>
            part.type === 'text-start' ||
            part.type === 'text-delta' ||
            part.type === 'text-end',
        ),
      ).toMatchInlineSnapshot(`
        [
          {
            "id": "0",
            "type": "text-start",
          },
          {
            "id": "0",
            "providerMetadata": undefined,
            "text": "Let me check.",
            "type": "text-delta",
          },
          {
            "id": "0",
            "type": "text-end",
          },
          {
            "id": "id-3",
            "type": "text-start",
          },
          {
            "id": "id-3",
            "providerMetadata": undefined,
            "text": "It is sunny.",
            "type": "text-delta",
          },
          {
            "id": "id-3",
            "type": "text-end",
          },
        ]
      `);

      // the recorded step content is unchanged:
      const steps = await result.steps;
      expect(steps[0].text).toBe('Let me check.');
      expect(steps[1].text).toBe('It is sunny.');
    });

    it('should emit unique reasoning part IDs across steps when providers reuse IDs', async () => {
      let responseCount = 0;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            switch (responseCount++) {
              case 0:
                return {
                  stream: convertArrayToReadableStream([
                    { type: 'reasoning-start', id: '0' },
                    { type: 'reasoning-delta', id: '0', delta: 'thinking' },
                    { type: 'reasoning-end', id: '0' },
                    {
                      type: 'tool-call',
                      toolCallId: 'call-1',
                      toolName: 'tool1',
                      input: `{ "value": "test" }`,
                    },
                    {
                      type: 'finish',
                      finishReason: { unified: 'tool-calls', raw: undefined },
                      usage: testUsage,
                    },
                  ]),
                };
              case 1:
                return {
                  stream: convertArrayToReadableStream([
                    // provider part IDs restart at 0 on the new model call:
                    { type: 'reasoning-start', id: '0' },
                    {
                      type: 'reasoning-delta',
                      id: '0',
                      delta: 'thinking more',
                    },
                    { type: 'reasoning-end', id: '0' },
                    { type: 'text-start', id: '1' },
                    { type: 'text-delta', id: '1', delta: 'It is sunny.' },
                    { type: 'text-end', id: '1' },
                    {
                      type: 'finish',
                      finishReason: { unified: 'stop', raw: 'stop' },
                      usage: testUsage,
                    },
                  ]),
                };
              default:
                throw new Error(`Unexpected response count: ${responseCount}`);
            }
          },
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'result1',
          },
        },
        prompt: 'test-input',
        stopWhen: stepCountIs(2),
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
      });

      const parts = await convertAsyncIterableToArray(result.fullStream);

      // no mismatched part errors were recorded:
      expect(parts.filter(part => part.type === 'error')).toEqual([]);

      // the first provider ID is kept, the collision is remapped, and
      // delta/end parts carry the same ID as their start part:
      expect(
        parts.filter(
          part =>
            part.type === 'reasoning-start' ||
            part.type === 'reasoning-delta' ||
            part.type === 'reasoning-end',
        ),
      ).toMatchInlineSnapshot(`
        [
          {
            "id": "0",
            "type": "reasoning-start",
          },
          {
            "id": "0",
            "providerMetadata": undefined,
            "text": "thinking",
            "type": "reasoning-delta",
          },
          {
            "id": "0",
            "type": "reasoning-end",
          },
          {
            "id": "id-3",
            "type": "reasoning-start",
          },
          {
            "id": "id-3",
            "providerMetadata": undefined,
            "text": "thinking more",
            "type": "reasoning-delta",
          },
          {
            "id": "id-3",
            "type": "reasoning-end",
          },
        ]
      `);

      // the recorded step content is unchanged:
      const steps = await result.steps;
      expect(steps[0].reasoningText).toBe('thinking');
      expect(steps[1].reasoningText).toBe('thinking more');
    });

    it('should keep provider part IDs as-is when they are unique across steps', async () => {
      let responseCount = 0;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            switch (responseCount++) {
              case 0:
                return {
                  stream: convertArrayToReadableStream([
                    { type: 'text-start', id: '0' },
                    { type: 'text-delta', id: '0', delta: 'Hello' },
                    { type: 'text-end', id: '0' },
                    {
                      type: 'tool-call',
                      toolCallId: 'call-1',
                      toolName: 'tool1',
                      input: `{ "value": "test" }`,
                    },
                    {
                      type: 'finish',
                      finishReason: { unified: 'tool-calls', raw: undefined },
                      usage: testUsage,
                    },
                  ]),
                };
              case 1:
                return {
                  stream: convertArrayToReadableStream([
                    { type: 'text-start', id: '1' },
                    { type: 'text-delta', id: '1', delta: 'World' },
                    { type: 'text-end', id: '1' },
                    {
                      type: 'finish',
                      finishReason: { unified: 'stop', raw: 'stop' },
                      usage: testUsage,
                    },
                  ]),
                };
              default:
                throw new Error(`Unexpected response count: ${responseCount}`);
            }
          },
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'result1',
          },
        },
        prompt: 'test-input',
        stopWhen: stepCountIs(2),
      });

      const parts = await convertAsyncIterableToArray(result.fullStream);

      expect(
        parts.filter(
          part =>
            part.type === 'text-start' ||
            part.type === 'text-delta' ||
            part.type === 'text-end',
        ),
      ).toMatchInlineSnapshot(`
        [
          {
            "id": "0",
            "type": "text-start",
          },
          {
            "id": "0",
            "providerMetadata": undefined,
            "text": "Hello",
            "type": "text-delta",
          },
          {
            "id": "0",
            "type": "text-end",
          },
          {
            "id": "1",
            "type": "text-start",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "World",
            "type": "text-delta",
          },
          {
            "id": "1",
            "type": "text-end",
          },
        ]
      `);
    });
  });

  describe('options.headers', () => {
    it('should set headers', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ headers }) => {
            expect(headers).toStrictEqual({
              'custom-request-header': 'request-header-value',
            });

            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-delta', id: '1', delta: ', ' },
                { type: 'text-delta', id: '1', delta: `world!` },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        headers: { 'custom-request-header': 'request-header-value' },
      });

      assert.deepStrictEqual(
        await convertAsyncIterableToArray(result.textStream),
        ['Hello', ', ', 'world!'],
      );
    });
  });

  describe('provider-executed tools', () => {
    describe('single provider-executed tool call and result', () => {
      let result: StreamTextResult<any, any>;

      beforeEach(async () => {
        result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              {
                type: 'tool-input-start',
                id: 'call-1',
                toolName: 'web_search',
                providerExecuted: true,
              },
              {
                type: 'tool-input-delta',
                id: 'call-1',
                delta: '{ "value": "value" }',
              },
              {
                type: 'tool-input-end',
                id: 'call-1',
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'web_search',
                input: `{ "value": "value" }`,
                providerExecuted: true,
              },
              {
                type: 'tool-result',
                toolCallId: 'call-1',
                toolName: 'web_search',
                result: `{ "value": "result1" }`,
                providerExecuted: true,
                providerMetadata: {
                  provider: { itemId: 'result-1' },
                },
              },
              {
                type: 'tool-call',
                toolCallId: 'call-2',
                toolName: 'web_search',
                input: `{ "value": "value" }`,
                providerExecuted: true,
              },
              {
                type: 'tool-result',
                toolCallId: 'call-2',
                toolName: 'web_search',
                result: `ERROR`,
                isError: true,
                providerExecuted: true,
                providerMetadata: {
                  provider: { itemId: 'error-1' },
                },
              },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          tools: {
            web_search: {
              type: 'provider',
              id: 'test.web_search',
              inputSchema: z.object({ value: z.string() }),
              outputSchema: z.object({ value: z.string() }),
              args: {},
            },
          },
          ...defaultSettings(),
          stopWhen: stepCountIs(4),
        });
      });

      it('should only execute a single step', async () => {
        expect((await result.steps).length).toBe(1);
      });

      it('should include provider-executed tool call and result content', async () => {
        expect(await result.content).toMatchInlineSnapshot(`
          [
            {
              "input": {
                "value": "value",
              },
              "providerExecuted": true,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "web_search",
              "type": "tool-call",
            },
            {
              "dynamic": undefined,
              "input": {
                "value": "value",
              },
              "output": "{ "value": "result1" }",
              "providerExecuted": true,
              "providerMetadata": {
                "provider": {
                  "itemId": "result-1",
                },
              },
              "toolCallId": "call-1",
              "toolName": "web_search",
              "type": "tool-result",
            },
            {
              "input": {
                "value": "value",
              },
              "providerExecuted": true,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-2",
              "toolName": "web_search",
              "type": "tool-call",
            },
            {
              "dynamic": undefined,
              "error": "ERROR",
              "input": {
                "value": "value",
              },
              "providerExecuted": true,
              "providerMetadata": {
                "provider": {
                  "itemId": "error-1",
                },
              },
              "toolCallId": "call-2",
              "toolName": "web_search",
              "type": "tool-error",
            },
          ]
        `);
      });

      it('should include provider-executed tool call and result in the full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "dynamic": false,
                "id": "call-1",
                "providerExecuted": true,
                "title": undefined,
                "toolName": "web_search",
                "type": "tool-input-start",
              },
              {
                "delta": "{ "value": "value" }",
                "id": "call-1",
                "type": "tool-input-delta",
              },
              {
                "id": "call-1",
                "type": "tool-input-end",
              },
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": true,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "web_search",
                "type": "tool-call",
              },
              {
                "dynamic": undefined,
                "input": {
                  "value": "value",
                },
                "output": "{ "value": "result1" }",
                "providerExecuted": true,
                "providerMetadata": {
                  "provider": {
                    "itemId": "result-1",
                  },
                },
                "toolCallId": "call-1",
                "toolName": "web_search",
                "type": "tool-result",
              },
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": true,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-2",
                "toolName": "web_search",
                "type": "tool-call",
              },
              {
                "dynamic": undefined,
                "error": "ERROR",
                "input": {
                  "value": "value",
                },
                "providerExecuted": true,
                "providerMetadata": {
                  "provider": {
                    "itemId": "error-1",
                  },
                },
                "toolCallId": "call-2",
                "toolName": "web_search",
                "type": "tool-error",
              },
              {
                "finishReason": "stop",
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "stop",
                "rawFinishReason": "stop",
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should include provider-executed tool call and result in the ui message stream', async () => {
        expect(await convertReadableStreamToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "providerExecuted": true,
                "toolCallId": "call-1",
                "toolName": "web_search",
                "type": "tool-input-start",
              },
              {
                "inputTextDelta": "{ "value": "value" }",
                "toolCallId": "call-1",
                "type": "tool-input-delta",
              },
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": true,
                "toolCallId": "call-1",
                "toolName": "web_search",
                "type": "tool-input-available",
              },
              {
                "output": "{ "value": "result1" }",
                "providerExecuted": true,
                "providerMetadata": {
                  "provider": {
                    "itemId": "result-1",
                  },
                },
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": true,
                "toolCallId": "call-2",
                "toolName": "web_search",
                "type": "tool-input-available",
              },
              {
                "errorText": "ERROR",
                "providerExecuted": true,
                "providerMetadata": {
                  "provider": {
                    "itemId": "error-1",
                  },
                },
                "toolCallId": "call-2",
                "type": "tool-output-error",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "stop",
                "type": "finish",
              },
            ]
          `);
      });
    });

    describe('provider-executed tool error with structured object preserves error in ui message stream', () => {
      it('should preserve structured error despite custom onError for provider-executed tools', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'web_fetch',
                input: `{ "url": "https://example.com" }`,
                providerExecuted: true,
              },
              {
                type: 'tool-result',
                toolCallId: 'call-1',
                toolName: 'web_fetch',
                result: {
                  type: 'web_fetch_tool_result_error',
                  errorCode: 'url_not_accessible',
                },
                isError: true,
                providerExecuted: true,
              },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          tools: {
            web_fetch: {
              type: 'provider',
              id: 'test.web_fetch',
              inputSchema: z.object({ url: z.string() }),
              args: {},
            },
          },
          ...defaultSettings(),
          stopWhen: stepCountIs(4),
        });

        const chunks = await convertReadableStreamToArray(
          result.toUIMessageStream({
            onError: () => 'Oops, an error occurred!',
          }),
        );

        const errorChunk = chunks.find(
          (c: any) => c.type === 'tool-output-error',
        );

        const parsed = JSON.parse((errorChunk as any).errorText);
        expect(parsed).toEqual({
          type: 'web_fetch_tool_result_error',
          errorCode: 'url_not_accessible',
        });
      });
    });

    describe('provider-executed tool result replay across steps', () => {
      it('should preserve provider metadata when replaying the next step', async () => {
        const stepInputs: Array<{ prompt: LanguageModelV3Prompt }> = [];
        let responseCount = 0;

        const result = streamText({
          ...defaultSettings(),
          model: new MockLanguageModelV3({
            doStream: async ({ prompt }) => {
              stepInputs.push({ prompt });

              switch (responseCount++) {
                case 0: {
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'id-0',
                        modelId: 'mock-model-id',
                        timestamp: new Date(0),
                      },
                      {
                        type: 'tool-call',
                        id: 'tool-search-call-1',
                        toolCallId: 'tool-search-call-1',
                        toolName: 'toolSearch',
                        input: JSON.stringify({
                          arguments: { paths: ['get_weather'] },
                          call_id: null,
                        }),
                        providerExecuted: true,
                        providerMetadata: {
                          openai: { itemId: 'tsc_123' },
                        },
                      },
                      {
                        type: 'tool-result',
                        toolCallId: 'tool-search-call-1',
                        toolName: 'toolSearch',
                        result: {
                          tools: [
                            {
                              type: 'function',
                              name: 'get_weather',
                              description:
                                'Get the current weather at a specific location',
                              parameters: {
                                type: 'object',
                                properties: {
                                  location: { type: 'string' },
                                },
                                required: ['location'],
                              },
                            },
                          ],
                        },
                        providerExecuted: true,
                        providerMetadata: {
                          openai: { itemId: 'tso_123' },
                        },
                      },
                      {
                        type: 'tool-call',
                        id: 'call-2',
                        toolCallId: 'call-2',
                        toolName: 'get_weather',
                        input: JSON.stringify({
                          location: 'San Francisco, CA',
                        }),
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'tool-calls', raw: undefined },
                        usage: testUsage,
                      },
                    ]),
                    response: { headers: { call: '1' } },
                  };
                }

                case 1: {
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'id-1',
                        modelId: 'mock-model-id',
                        timestamp: new Date(1000),
                      },
                      { type: 'text-start', id: '1' },
                      { type: 'text-delta', id: '1', delta: 'Sunny.' },
                      { type: 'text-end', id: '1' },
                      {
                        type: 'finish',
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: testUsage2,
                      },
                    ]),
                    response: { headers: { call: '2' } },
                  };
                }

                default:
                  throw new Error(
                    `Unexpected response count: ${responseCount}`,
                  );
              }
            },
          }),
          tools: {
            toolSearch: {
              type: 'provider',
              id: 'openai.tool_search',
              inputSchema: z.object({
                arguments: z.object({
                  paths: z.array(z.string()),
                }),
                call_id: z.null(),
              }),
              outputSchema: z.object({
                tools: z.array(z.record(z.string(), z.unknown())),
              }),
              args: {},
            },
            get_weather: tool({
              inputSchema: z.object({
                location: z.string(),
              }),
              execute: async () => 'sunny',
            }),
          },
          prompt: 'test-input',
          stopWhen: stepCountIs(3),
        });

        await result.consumeStream();

        expect(stepInputs).toHaveLength(2);
        expect(stepInputs[1].prompt).toEqual([
          {
            role: 'user',
            content: [{ type: 'text', text: 'test-input' }],
            providerOptions: undefined,
          },
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'tool-search-call-1',
                toolName: 'toolSearch',
                input: {
                  arguments: { paths: ['get_weather'] },
                  call_id: null,
                },
                providerExecuted: true,
                providerOptions: {
                  openai: { itemId: 'tsc_123' },
                },
              },
              {
                type: 'tool-result',
                toolCallId: 'tool-search-call-1',
                toolName: 'toolSearch',
                output: {
                  type: 'json',
                  value: {
                    tools: [
                      {
                        type: 'function',
                        name: 'get_weather',
                        description:
                          'Get the current weather at a specific location',
                        parameters: {
                          type: 'object',
                          properties: {
                            location: { type: 'string' },
                          },
                          required: ['location'],
                        },
                      },
                    ],
                  },
                },
                providerOptions: {
                  openai: { itemId: 'tso_123' },
                },
              },
              {
                type: 'tool-call',
                toolCallId: 'call-2',
                toolName: 'get_weather',
                input: {
                  location: 'San Francisco, CA',
                },
                providerExecuted: undefined,
                providerOptions: undefined,
              },
            ],
            providerOptions: undefined,
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'call-2',
                toolName: 'get_weather',
                output: {
                  type: 'text',
                  value: 'sunny',
                },
              },
            ],
            providerOptions: undefined,
          },
        ]);
      });
    });
  });

  describe('dynamic tools', () => {
    describe('single dynamic tool call and result', () => {
      let result: StreamTextResult<any, any>;

      beforeEach(async () => {
        result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              {
                type: 'tool-input-start',
                id: 'call-1',
                toolName: 'dynamicTool',
              },
              {
                type: 'tool-input-delta',
                id: 'call-1',
                delta: '{ "value": "value" }',
              },
              {
                type: 'tool-input-end',
                id: 'call-1',
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'dynamicTool',
                input: `{ "value": "value" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
          tools: {
            dynamicTool: dynamicTool({
              inputSchema: z.object({ value: z.string() }),
              execute: async () => {
                return { value: 'test-result' };
              },
            }),
          },
          ...defaultSettings(),
        });
      });

      it('should include dynamic tool call and result content', async () => {
        expect(await result.content).toMatchInlineSnapshot(`
          [
            {
              "dynamic": true,
              "input": {
                "value": "value",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "dynamicTool",
              "type": "tool-call",
            },
            {
              "dynamic": true,
              "input": {
                "value": "value",
              },
              "output": {
                "value": "test-result",
              },
              "toolCallId": "call-1",
              "toolName": "dynamicTool",
              "type": "tool-result",
            },
          ]
        `);
      });

      it('should include dynamic tool call and result in the full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "dynamic": true,
                "id": "call-1",
                "title": undefined,
                "toolName": "dynamicTool",
                "type": "tool-input-start",
              },
              {
                "delta": "{ "value": "value" }",
                "id": "call-1",
                "type": "tool-input-delta",
              },
              {
                "id": "call-1",
                "type": "tool-input-end",
              },
              {
                "dynamic": true,
                "input": {
                  "value": "value",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "dynamicTool",
                "type": "tool-call",
              },
              {
                "dynamic": true,
                "input": {
                  "value": "value",
                },
                "output": {
                  "value": "test-result",
                },
                "toolCallId": "call-1",
                "toolName": "dynamicTool",
                "type": "tool-result",
              },
              {
                "finishReason": "tool-calls",
                "providerMetadata": undefined,
                "rawFinishReason": undefined,
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "tool-calls",
                "rawFinishReason": undefined,
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should include dynamic tool call and result in the ui message stream', async () => {
        expect(await convertReadableStreamToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "dynamic": true,
                "toolCallId": "call-1",
                "toolName": "dynamicTool",
                "type": "tool-input-start",
              },
              {
                "inputTextDelta": "{ "value": "value" }",
                "toolCallId": "call-1",
                "type": "tool-input-delta",
              },
              {
                "dynamic": true,
                "input": {
                  "value": "value",
                },
                "toolCallId": "call-1",
                "toolName": "dynamicTool",
                "type": "tool-input-available",
              },
              {
                "dynamic": true,
                "output": {
                  "value": "test-result",
                },
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "tool-calls",
                "type": "finish",
              },
            ]
          `);
      });
    });
  });

  describe('options.providerMetadata', () => {
    it('should pass provider metadata to model', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ providerOptions }) => {
            expect(providerOptions).toStrictEqual({
              aProvider: { someKey: 'someValue' },
            });

            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                {
                  type: 'text-delta',
                  id: '1',
                  delta: 'provider metadata test',
                },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        providerOptions: {
          aProvider: { someKey: 'someValue' },
        },
      });

      assert.deepStrictEqual(
        await convertAsyncIterableToArray(result.textStream),
        ['provider metadata test'],
      );
    });
  });

  describe('options.abortSignal', () => {
    it('should forward abort signal to tool execution during streaming', async () => {
      const abortController = new AbortController();
      const toolExecuteMock = vi.fn().mockResolvedValue('tool result');

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: toolExecuteMock,
          },
        },
        prompt: 'test-input',
        abortSignal: abortController.signal,
      });

      await convertAsyncIterableToArray(result.fullStream);

      abortController.abort();

      expect(toolExecuteMock).toHaveBeenCalledWith(
        { value: 'value' },
        {
          abortSignal: abortController.signal,
          toolCallId: 'call-1',
          messages: expect.any(Array),
        },
      );
    });
  });

  describe('options.timeout', () => {
    it('should remove step timeout cleanup listeners after caller abort', async () => {
      const longLivedAbortController = new AbortController();
      const callAbortController = new AbortController();
      const abortSignal = AbortSignal.any([
        longLivedAbortController.signal,
        callAbortController.signal,
      ]);
      const activeAbortListeners = trackAbortListeners(abortSignal);

      let pullCount = 0;
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: new ReadableStream({
              pull(controller) {
                pullCount++;

                if (pullCount === 1) {
                  controller.enqueue({ type: 'text-start', id: '1' });
                } else if (pullCount === 2) {
                  controller.enqueue({
                    type: 'text-delta',
                    id: '1',
                    delta: 'partial',
                  });
                } else {
                  callAbortController.abort();
                  controller.error(
                    new DOMException(
                      'The user aborted a request.',
                      'AbortError',
                    ),
                  );
                }
              },
            }),
          }),
        }),
        prompt: 'test-input',
        abortSignal,
        onError: () => {},
      });

      await result.consumeStream();

      expect(activeAbortListeners.size).toBe(0);
    });

    it('should remove step timeout cleanup listeners after a provider stream error', async () => {
      const longLivedAbortController = new AbortController();
      const callAbortController = new AbortController();
      const abortSignal = AbortSignal.any([
        longLivedAbortController.signal,
        callAbortController.signal,
      ]);
      const activeAbortListeners = trackAbortListeners(abortSignal);
      const providerError = new Error('simulated provider stream error');

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: new ReadableStream({
              start(controller) {
                controller.error(providerError);
              },
            }),
          }),
        }),
        prompt: 'test-input',
        abortSignal,
        onError: () => {},
      });

      await result.consumeStream();

      expect(activeAbortListeners.size).toBe(0);
    });

    it('should remove step timeout cleanup listeners when the registered step stream is cancelled', async () => {
      const longLivedAbortController = new AbortController();
      const callAbortController = new AbortController();
      const abortSignal = AbortSignal.any([
        longLivedAbortController.signal,
        callAbortController.signal,
      ]);
      const activeAbortListeners = trackAbortListeners(abortSignal);

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: new ReadableStream({
              start(controller) {
                controller.enqueue({ type: 'stream-start', warnings: [] });
                controller.enqueue({
                  type: 'response-metadata',
                  id: 'response-1',
                });
              },
            }),
          }),
        }),
        prompt: 'test-input',
        abortSignal,
        experimental_transform: ({ stopStream }) =>
          new TransformStream({
            transform(chunk, controller) {
              if (chunk.type === 'start-step') {
                stopStream();
              }
              controller.enqueue(chunk);
            },
          }),
        onError: () => {},
      });

      await result.consumeStream();

      expect(activeAbortListeners.size).toBe(0);
    });

    it('should forward timeout as abort signal to model', async () => {
      let receivedAbortSignal: AbortSignal | undefined;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        timeout: 5000,
        onError: () => {},
      });

      await result.consumeStream();

      expect(receivedAbortSignal).toBeDefined();
    });

    it('should merge timeout with abort signal', async () => {
      const abortController = new AbortController();
      let receivedAbortSignal: AbortSignal | undefined;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        timeout: 5000,
        abortSignal: abortController.signal,
        onError: () => {},
      });

      await result.consumeStream();

      // The merged signal should be different from the original
      expect(receivedAbortSignal).toBeDefined();
      expect(receivedAbortSignal).not.toBe(abortController.signal);
    });

    it('should pass undefined when no timeout or abortSignal provided', async () => {
      let receivedAbortSignal: AbortSignal | undefined = 'not-set' as any;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        onError: () => {},
      });

      await result.consumeStream();

      expect(receivedAbortSignal).toBeUndefined();
    });

    it('should throw Timeout error when abort signal is aborted', async () => {
      const delayedPromise = new DelayedPromise();
      const abortController = new AbortController();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            await delayedPromise.promise;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        abortSignal: abortController.signal,
        onError: () => {},
      });

      abortController.abort();
      delayedPromise.resolve(undefined);

      await expect(result.text).rejects.toHaveProperty('name', 'AbortError');
    });

    it('should support timeout object with totalMs', async () => {
      let receivedAbortSignal: AbortSignal | undefined;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        timeout: { totalMs: 5000 },
        onError: () => {},
      });

      await result.consumeStream();

      expect(receivedAbortSignal).toBeDefined();
    });

    it('should merge timeout object with abort signal', async () => {
      const abortController = new AbortController();
      let receivedAbortSignal: AbortSignal | undefined;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        timeout: { totalMs: 5000 },
        abortSignal: abortController.signal,
        onError: () => {},
      });

      await result.consumeStream();

      // The merged signal should be different from the original
      expect(receivedAbortSignal).toBeDefined();
      expect(receivedAbortSignal).not.toBe(abortController.signal);
    });

    it('should pass undefined when timeout object has no totalMs', async () => {
      let receivedAbortSignal: AbortSignal | undefined = 'not-set' as any;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        timeout: {},
        onError: () => {},
      });

      await result.consumeStream();

      expect(receivedAbortSignal).toBeUndefined();
    });

    it('should forward stepMs as abort signal to each step', async () => {
      const receivedAbortSignals: (AbortSignal | undefined)[] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignals.push(abortSignal);
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        timeout: { stepMs: 5000 },
        onError: () => {},
      });

      await result.consumeStream();

      expect(receivedAbortSignals.length).toBe(1);
      expect(receivedAbortSignals[0]).toBeDefined();
    });

    it('should reuse the same abort signal for all steps when stepMs is set', async () => {
      const receivedAbortSignals: (AbortSignal | undefined)[] = [];
      let stepCount = 0;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignals.push(abortSignal);
            stepCount++;
            if (stepCount === 1) {
              return {
                stream: convertArrayToReadableStream([
                  {
                    type: 'tool-call',
                    toolCallType: 'function',
                    toolCallId: 'call-1',
                    toolName: 'tool1',
                    input: `{ "value": "test" }`,
                  },
                  {
                    type: 'finish',
                    finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
                    usage: testUsage,
                  },
                ]),
              };
            }
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Final response' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'tool result',
          },
        },
        prompt: 'test-input',
        timeout: { stepMs: 5000 },
        stopWhen: stepCountIs(2),
        onError: () => {},
      });

      await result.consumeStream();

      expect(receivedAbortSignals.length).toBe(2);
      // The same abort signal is reused for all steps (timeout is reset per step)
      expect(receivedAbortSignals[0]).toBeDefined();
      expect(receivedAbortSignals[1]).toBeDefined();
      expect(receivedAbortSignals[0]).toBe(receivedAbortSignals[1]);
    });

    it('should clear the step timeout on normal completion of a multi-step run', async () => {
      const receivedAbortSignals: (AbortSignal | undefined)[] = [];
      let stepCount = 0;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignals.push(abortSignal);
            stepCount++;
            if (stepCount === 1) {
              return {
                stream: convertArrayToReadableStream([
                  {
                    type: 'tool-call',
                    toolCallType: 'function',
                    toolCallId: 'call-1',
                    toolName: 'tool1',
                    input: `{ "value": "test" }`,
                  },
                  {
                    type: 'finish',
                    finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
                    usage: testUsage,
                  },
                ]),
              };
            }
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Final response' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'tool result',
          },
        },
        prompt: 'test-input',
        timeout: { stepMs: 50 }, // small step timeout
        stopWhen: stepCountIs(2),
        onError: () => {},
      });

      // Both steps finish synchronously, well within stepMs.
      await result.consumeStream();

      // Advance well past stepMs: because each step's timeout is cleared on
      // finish, the (shared) abort signal must NOT fire. If the timers leaked,
      // a stale step timer would abort the signal here.
      await vi.advanceTimersByTimeAsync(100);

      expect(stepCount).toBe(2);
      expect(receivedAbortSignals[0]?.aborted).toBe(false);
      expect(receivedAbortSignals[1]?.aborted).toBe(false);
    });

    it('should support both totalMs and stepMs together', async () => {
      let receivedAbortSignal: AbortSignal | undefined;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        timeout: { totalMs: 10000, stepMs: 5000 },
        onError: () => {},
      });

      await result.consumeStream();

      expect(receivedAbortSignal).toBeDefined();
    });

    it('should abort when step timeout expires', async () => {
      let receivedAbortSignal: AbortSignal | undefined;
      const delayedPromise = new DelayedPromise<void>();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: new ReadableStream({
                async start(controller) {
                  // Open the stream but stall before producing any content,
                  // modelling a model that returns 200 OK and then idles.
                  // The step timeout must abort this stalled step.
                  await delayedPromise.promise;

                  controller.enqueue({ type: 'text-start', id: '1' });
                  controller.enqueue({
                    type: 'text-delta',
                    id: '1',
                    delta: 'Hello',
                  });
                  controller.enqueue({ type: 'text-end', id: '1' });
                  controller.enqueue({
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: testUsage,
                  });
                  controller.close();
                },
              }),
            };
          },
        }),
        prompt: 'test-input',
        timeout: { stepMs: 50 }, // 50ms step timeout
        onError: () => {},
      });

      // Start consuming the stream (won't complete until delayedPromise resolves)
      const consumePromise = result.consumeStream();

      // Advance time past the step timeout
      await vi.advanceTimersByTimeAsync(100);

      // Resolve the delayed promise to allow the stream to finish
      delayedPromise.resolve(undefined);

      await consumePromise;

      // The abort signal should have been triggered due to step timeout
      expect(receivedAbortSignal?.aborted).toBe(true);
    });

    it('should forward chunkMs as abort signal to model', async () => {
      let receivedAbortSignal: AbortSignal | undefined;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        timeout: { chunkMs: 5000 },
        onError: () => {},
      });

      await result.consumeStream();

      expect(receivedAbortSignal).toBeDefined();
    });

    it('should complete successfully when chunks arrive within chunkMs timeout', async () => {
      let receivedAbortSignal: AbortSignal | undefined;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-delta', id: '1', delta: ' World' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        timeout: { chunkMs: 5000 }, // generous chunk timeout
        onError: () => {},
      });

      await result.consumeStream();

      // Stream should complete successfully without abort
      expect(receivedAbortSignal?.aborted).toBeFalsy();
    });

    it('should abort when chunk timeout expires', async () => {
      let receivedAbortSignal: AbortSignal | undefined;
      const delayedPromise = new DelayedPromise<void>();

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: new ReadableStream({
                async start(controller) {
                  // Send first chunk immediately
                  controller.enqueue({ type: 'text-start', id: '1' });
                  controller.enqueue({
                    type: 'text-delta',
                    id: '1',
                    delta: 'Hello',
                  });

                  // Wait for the stream to stall (will be resolved after timeout fires)
                  await delayedPromise.promise;

                  controller.enqueue({ type: 'text-end', id: '1' });
                  controller.enqueue({
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: testUsage,
                  });
                  controller.close();
                },
              }),
            };
          },
        }),
        prompt: 'test-input',
        timeout: { chunkMs: 50 }, // 50ms chunk timeout
        onError: () => {},
      });

      // Start consuming the stream (won't complete until delayedPromise resolves)
      const consumePromise = result.consumeStream();

      // Advance time past the chunk timeout
      await vi.advanceTimersByTimeAsync(100);

      // Resolve the delayed promise to allow the stream to finish
      delayedPromise.resolve(undefined);

      await consumePromise;

      // The abort signal should have been triggered due to chunk timeout
      expect(receivedAbortSignal?.aborted).toBe(true);
      expect((receivedAbortSignal?.reason as Error)?.name).toBe('TimeoutError');
    });

    it('should support chunkMs alongside totalMs and stepMs', async () => {
      let receivedAbortSignal: AbortSignal | undefined;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ abortSignal }) => {
            receivedAbortSignal = abortSignal;
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        prompt: 'test-input',
        timeout: { totalMs: 30000, stepMs: 10000, chunkMs: 5000 },
        onError: () => {},
      });

      await result.consumeStream();

      expect(receivedAbortSignal).toBeDefined();
    });

    it('should clean up step timeout when doStream throws an error', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            throw new Error('Fail immediately');
          },
        }),
        prompt: 'test-input',
        maxRetries: 0,
        timeout: { stepMs: 10000 },
        onError: () => {},
      });

      await result.consumeStream();
    });
  });

  describe('telemetry', () => {
    let tracer: MockTracer;

    beforeEach(() => {
      tracer = new MockTracer();
    });

    it('should not record any telemetry data when not explicitly enabled', async () => {
      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        _internal: {
          now: mockValues(0, 100, 500),
        },
      });

      await result.consumeStream();

      expect(tracer.jsonSpans).toMatchSnapshot();
    });

    it('should record telemetry data when enabled', async () => {
      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        topK: 0.1,
        topP: 0.2,
        frequencyPenalty: 0.3,
        presencePenalty: 0.4,
        temperature: 0.5,
        stopSequences: ['stop'],
        headers: {
          header1: 'value1',
          header2: 'value2',
        },
        experimental_telemetry: {
          isEnabled: true,
          functionId: 'test-function-id',
          metadata: {
            test1: 'value1',
            test2: false,
          },
          tracer,
        },
        _internal: { now: mockValues(0, 100, 500) },
      });

      await result.consumeStream();

      expect(tracer.jsonSpans).toMatchSnapshot();
    });

    it('should end root and model call spans once when the model call fails', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => {
            throw new Error('provider failed');
          },
        }),
        prompt: 'test-input',
        maxRetries: 0,
        experimental_telemetry: { isEnabled: true, tracer },
        onError: () => {},
      });

      await result.consumeStream();

      const rootSpan = tracer.spans.find(span => span.name === 'ai.streamText');

      expect(
        tracer.spans.map(span => ({
          name: span.name,
          endCalls: span.endCalls,
          status: span.status,
        })),
      ).toEqual([
        {
          name: 'ai.streamText',
          endCalls: 1,
          status: { code: 2, message: 'provider failed' },
        },
        {
          name: 'ai.streamText.doStream',
          endCalls: 1,
          status: { code: 2, message: 'provider failed' },
        },
      ]);

      // The provider rejected before producing a finish part or usage, so
      // failure telemetry must not fabricate response metadata.
      expect(rootSpan?.attributes['ai.response.finishReason']).toBeUndefined();
      expect(rootSpan?.attributes['ai.usage.totalTokens']).toBeUndefined();
    });

    it('should record successful tool call', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          },
        },
        prompt: 'test-input',
        experimental_telemetry: { isEnabled: true, tracer },
        _internal: { now: mockValues(0, 100, 500) },
      });

      await result.consumeStream();

      expect(tracer.jsonSpans).toMatchSnapshot();
    });

    it('should record error on tool call', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => {
              throw new Error('Tool execution failed');
            },
          },
        },
        prompt: 'test-input',
        experimental_telemetry: { isEnabled: true, tracer },
        _internal: { now: mockValues(0, 100, 500) },
      });

      await result.consumeStream();

      expect(tracer.jsonSpans).toHaveLength(3);

      // Check that we have the expected spans
      expect(tracer.jsonSpans[0].name).toBe('ai.streamText');
      expect(tracer.jsonSpans[1].name).toBe('ai.streamText.doStream');
      expect(tracer.jsonSpans[2].name).toBe('ai.toolCall');

      // Check that the tool call span has error status
      const toolCallSpan = tracer.jsonSpans[2];
      expect(toolCallSpan.status).toEqual({
        code: 2,
        message: 'Tool execution failed',
      });

      // Check that the tool call span has exception event
      expect(toolCallSpan.events).toHaveLength(1);
      const exceptionEvent = toolCallSpan.events[0];
      expect(exceptionEvent.name).toBe('exception');
      expect(exceptionEvent.attributes).toMatchObject({
        'exception.message': 'Tool execution failed',
        'exception.name': 'Error',
      });
      expect(exceptionEvent.attributes?.['exception.stack']).toContain(
        'Tool execution failed',
      );
      expect(exceptionEvent.time).toEqual([0, 0]);
    });

    it('should not record telemetry inputs / outputs when disabled', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          },
        },
        prompt: 'test-input',
        experimental_telemetry: {
          isEnabled: true,
          recordInputs: false,
          recordOutputs: false,
          tracer,
        },
        _internal: { now: mockValues(0, 100, 500) },
      });

      await result.consumeStream();

      expect(tracer.jsonSpans).toMatchSnapshot();
    });

    it('should not record provider metadata in telemetry when recordOutputs is false', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'answer' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
              providerMetadata: {
                openai: {
                  logprobs: [
                    { token: 'SECRET-TOKEN', logprob: -0.1, top_logprobs: [] },
                  ],
                },
              },
            },
          ]),
        }),
        prompt: 'test-input',
        experimental_telemetry: {
          isEnabled: true,
          recordOutputs: false,
          tracer,
        },
      });

      await result.consumeStream();

      expect(JSON.stringify(tracer.jsonSpans)).not.toContain('SECRET-TOKEN');
    });

    it('should record reasoning in telemetry when present', async () => {
      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            { type: 'reasoning-start', id: '1' },
            {
              type: 'reasoning-delta',
              id: '1',
              delta: 'This is my reasoning ',
            },
            {
              type: 'reasoning-delta',
              id: '1',
              delta: 'about the problem.',
            },
            { type: 'reasoning-end', id: '1' },
            { type: 'text-start', id: '2' },
            { type: 'text-delta', id: '2', delta: 'Hello, world!' },
            { type: 'text-end', id: '2' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        prompt: 'test-input',
        experimental_telemetry: {
          isEnabled: true,
          tracer,
        },
        _internal: { now: mockValues(0, 100, 500) },
      });

      await result.consumeStream();

      // Check that reasoning is recorded in both spans
      const rootSpan = tracer.jsonSpans.find(
        span => span.name === 'ai.streamText',
      );
      const doStreamSpan = tracer.jsonSpans.find(
        span => span.name === 'ai.streamText.doStream',
      );

      expect(rootSpan?.attributes['ai.response.reasoning']).toBe(
        'This is my reasoning about the problem.',
      );
      expect(doStreamSpan?.attributes['ai.response.reasoning']).toBe(
        'This is my reasoning about the problem.',
      );
    });
  });

  describe('tool callbacks', () => {
    it('should invoke callbacks in the correct order', async () => {
      const recordedCalls: unknown[] = [];

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            {
              type: 'tool-input-start',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              toolName: 'test-tool',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: '{"',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: 'value',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: '":"',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: 'Spark',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: 'le',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: ' Day',
            },
            {
              type: 'tool-input-delta',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              delta: '"}',
            },
            {
              type: 'tool-input-end',
              id: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
            },
            {
              type: 'tool-call',
              toolCallId: 'call_O17Uplv4lJvD6DVdIvFFeRMw',
              toolName: 'test-tool',
              input: '{"value":"Sparkle Day"}',
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: undefined },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          'test-tool': tool({
            inputSchema: jsonSchema<{ value: string }>({
              type: 'object',
              properties: { value: { type: 'string' } },
              required: ['value'],
              additionalProperties: false,
            }),
            onInputAvailable: options => {
              recordedCalls.push({ type: 'onInputAvailable', options });
            },
            onInputStart: options => {
              recordedCalls.push({ type: 'onInputStart', options });
            },
            onInputDelta: options => {
              recordedCalls.push({ type: 'onInputDelta', options });
            },
          }),
        },
        toolChoice: 'required',
        prompt: 'test-input',
        _internal: {
          now: mockValues(0, 100, 500),
        },
      });

      await result.consumeStream();

      expect(recordedCalls).toMatchInlineSnapshot(`
        [
          {
            "options": {
              "abortSignal": undefined,
              "experimental_context": undefined,
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
              ],
              "toolCallId": "call_O17Uplv4lJvD6DVdIvFFeRMw",
            },
            "type": "onInputStart",
          },
          {
            "options": {
              "abortSignal": undefined,
              "experimental_context": undefined,
              "inputTextDelta": "{"",
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
              ],
              "toolCallId": "call_O17Uplv4lJvD6DVdIvFFeRMw",
            },
            "type": "onInputDelta",
          },
          {
            "options": {
              "abortSignal": undefined,
              "experimental_context": undefined,
              "inputTextDelta": "value",
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
              ],
              "toolCallId": "call_O17Uplv4lJvD6DVdIvFFeRMw",
            },
            "type": "onInputDelta",
          },
          {
            "options": {
              "abortSignal": undefined,
              "experimental_context": undefined,
              "inputTextDelta": "":"",
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
              ],
              "toolCallId": "call_O17Uplv4lJvD6DVdIvFFeRMw",
            },
            "type": "onInputDelta",
          },
          {
            "options": {
              "abortSignal": undefined,
              "experimental_context": undefined,
              "inputTextDelta": "Spark",
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
              ],
              "toolCallId": "call_O17Uplv4lJvD6DVdIvFFeRMw",
            },
            "type": "onInputDelta",
          },
          {
            "options": {
              "abortSignal": undefined,
              "experimental_context": undefined,
              "inputTextDelta": "le",
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
              ],
              "toolCallId": "call_O17Uplv4lJvD6DVdIvFFeRMw",
            },
            "type": "onInputDelta",
          },
          {
            "options": {
              "abortSignal": undefined,
              "experimental_context": undefined,
              "inputTextDelta": " Day",
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
              ],
              "toolCallId": "call_O17Uplv4lJvD6DVdIvFFeRMw",
            },
            "type": "onInputDelta",
          },
          {
            "options": {
              "abortSignal": undefined,
              "experimental_context": undefined,
              "inputTextDelta": ""}",
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
              ],
              "toolCallId": "call_O17Uplv4lJvD6DVdIvFFeRMw",
            },
            "type": "onInputDelta",
          },
          {
            "options": {
              "abortSignal": undefined,
              "experimental_context": undefined,
              "input": {
                "value": "Sparkle Day",
              },
              "messages": [
                {
                  "content": "test-input",
                  "role": "user",
                },
              ],
              "toolCallId": "call_O17Uplv4lJvD6DVdIvFFeRMw",
            },
            "type": "onInputAvailable",
          },
        ]
      `);
    });
  });

  describe('tools with custom schema', () => {
    it('should send tool calls', async () => {
      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ prompt, tools, toolChoice }) => {
            expect(tools).toStrictEqual([
              {
                type: 'function',
                name: 'tool1',
                description: undefined,
                inputSchema: {
                  additionalProperties: false,
                  properties: { value: { type: 'string' } },
                  required: ['value'],
                  type: 'object',
                },
                providerOptions: undefined,
              },
            ]);
            expect(toolChoice).toStrictEqual({ type: 'required' });

            expect(prompt).toStrictEqual([
              {
                role: 'user',
                content: [{ type: 'text', text: 'test-input' }],
                providerOptions: undefined,
              },
            ]);

            return {
              stream: convertArrayToReadableStream([
                {
                  type: 'response-metadata',
                  id: 'id-0',
                  modelId: 'mock-model-id',
                  timestamp: new Date(0),
                },
                {
                  type: 'tool-call',
                  toolCallId: 'call-1',
                  toolName: 'tool1',
                  input: `{ "value": "value" }`,
                },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        tools: {
          tool1: {
            title: 'Tool 1',
            inputSchema: jsonSchema<{ value: string }>({
              type: 'object',
              properties: { value: { type: 'string' } },
              required: ['value'],
              additionalProperties: false,
            }),
          },
        },
        toolChoice: 'required',
        prompt: 'test-input',
        _internal: {
          now: mockValues(0, 100, 500),
        },
      });

      expect(
        await convertAsyncIterableToArray(result.fullStream),
      ).toMatchSnapshot();
    });
  });

  describe('options.messages', () => {
    it('should support models that use "this" context in supportedUrls', async () => {
      let supportedUrlsCalled = false;
      class MockLanguageModelWithImageSupport extends MockLanguageModelV3 {
        constructor() {
          super({
            supportedUrls() {
              supportedUrlsCalled = true;
              // Reference 'this' to verify context
              return this.modelId === 'mock-model-id'
                ? ({ 'image/*': [/^https:\/\/.*$/] } as Record<
                    string,
                    RegExp[]
                  >)
                : {};
            },
            doStream: async () => ({
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-delta', id: '1', delta: ', ' },
                { type: 'text-delta', id: '1', delta: 'world!' },
                { type: 'text-end', id: '1' },
              ]),
            }),
          });
        }
      }

      const model = new MockLanguageModelWithImageSupport();
      const result = streamText({
        model,
        messages: [
          {
            role: 'user',
            content: [{ type: 'image', image: 'https://example.com/test.jpg' }],
          },
        ],
      });

      await result.consumeStream();

      expect(supportedUrlsCalled).toBe(true);
      expect(await result.text).toBe('Hello, world!');
    });
  });

  describe('tool execution errors', () => {
    let result: StreamTextResult<any, any>;

    beforeEach(async () => {
      result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'response-metadata',
              id: 'id-0',
              modelId: 'mock-model-id',
              timestamp: new Date(0),
            },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'tool1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          tool1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async (): Promise<string> => {
              throw new Error('test error');
            },
          }),
        },
        ...defaultSettings(),
      });
    });

    it('should include tool error part in the full stream', async () => {
      expect(await convertAsyncIterableToArray(result.fullStream))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "request": {},
              "type": "start-step",
              "warnings": [],
            },
            {
              "input": {
                "value": "value",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-call",
            },
            {
              "dynamic": false,
              "error": [Error: test error],
              "input": {
                "value": "value",
              },
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-error",
            },
            {
              "finishReason": "stop",
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "response": {
                "headers": undefined,
                "id": "id-0",
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "type": "finish-step",
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
            },
            {
              "finishReason": "stop",
              "rawFinishReason": "stop",
              "totalUsage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "type": "finish",
            },
          ]
        `);
    });

    it('should include the error part in the step stream', async () => {
      expect(await result.steps).toMatchInlineSnapshot(`
        [
          DefaultStepResult {
            "content": [
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              {
                "dynamic": false,
                "error": [Error: test error],
                "input": {
                  "value": "value",
                },
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-error",
              },
            ],
            "experimental_context": undefined,
            "finishReason": "stop",
            "functionId": undefined,
            "metadata": undefined,
            "model": {
              "modelId": "mock-model-id",
              "provider": "mock-provider",
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "request": {},
            "response": {
              "headers": undefined,
              "id": "id-0",
              "messages": [
                {
                  "content": [
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerOptions": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-call",
                    },
                  ],
                  "role": "assistant",
                },
                {
                  "content": [
                    {
                      "output": {
                        "type": "error-text",
                        "value": "test error",
                      },
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "role": "tool",
                },
              ],
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "stepNumber": 0,
            "usage": {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 3,
              },
              "inputTokens": 3,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "reasoningTokens": undefined,
              "totalTokens": 13,
            },
            "warnings": [],
          },
        ]
      `);
    });

    it('should include error result in response messages', async () => {
      expect((await result.response).messages).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": undefined,
                "providerOptions": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
            ],
            "role": "assistant",
          },
          {
            "content": [
              {
                "output": {
                  "type": "error-text",
                  "value": "test error",
                },
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
            ],
            "role": "tool",
          },
        ]
      `);
    });

    it('should add tool-error parts to ui message stream', async () => {
      expect(await convertReadableStreamToArray(result.toUIMessageStream()))
        .toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "type": "start-step",
            },
            {
              "input": {
                "value": "value",
              },
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-input-available",
            },
            {
              "errorText": "test error",
              "toolCallId": "call-1",
              "type": "tool-output-error",
            },
            {
              "type": "finish-step",
            },
            {
              "finishReason": "stop",
              "type": "finish",
            },
          ]
        `);
    });
    describe('redactToolErrors', () => {
      it('should redact tool errors in toUIMessageStream', async () => {
        const chunks = await convertReadableStreamToArray(
          result.toUIMessageStream({ redactToolErrors: true }),
        );

        expect(
          chunks.filter(chunk => chunk.type === 'tool-output-error'),
        ).toEqual([
          {
            type: 'tool-output-error',
            toolCallId: 'call-1',
            errorText: 'An error occurred.',
          },
        ]);
      });

      it('should redact tool errors in toUIMessageStreamResponse', async () => {
        const response = result.toUIMessageStreamResponse({
          redactToolErrors: true,
        });
        const body = (await convertResponseStreamToArray(response)).join('');

        expect(body).toContain('"errorText":"An error occurred."');
        expect(body).not.toContain('test error');
      });

      it('should redact tool errors in pipeUIMessageStreamToResponse', async () => {
        const mockResponse = createMockServerResponse();

        result.pipeUIMessageStreamToResponse(mockResponse, {
          redactToolErrors: true,
        });

        await mockResponse.waitForEnd();

        const body = mockResponse.getDecodedChunks().join('');

        expect(body).toContain('"errorText":"An error occurred."');
        expect(body).not.toContain('test error');
      });

      it('should keep the provided onError behavior by default', async () => {
        const chunks = await convertReadableStreamToArray(
          result.toUIMessageStream({ onError: () => 'safe error' }),
        );

        expect(
          chunks.filter(chunk => chunk.type === 'tool-output-error'),
        ).toEqual([
          {
            type: 'tool-output-error',
            toolCallId: 'call-1',
            errorText: 'safe error',
          },
        ]);
      });

      it('should use model error text when redaction is disabled', async () => {
        const chunks = await convertReadableStreamToArray(
          result.toUIMessageStream({
            onError: () => 'safe error',
            redactToolErrors: false,
          }),
        );

        expect(
          chunks.filter(chunk => chunk.type === 'tool-output-error'),
        ).toEqual([
          {
            type: 'tool-output-error',
            toolCallId: 'call-1',
            errorText: 'test error',
          },
        ]);
      });
    });
  });

  describe('options.transform', () => {
    describe('with base transformation', () => {
      const upperCaseTransform = () =>
        new TransformStream<
          TextStreamPart<{ tool1: Tool<{ value: string }> }>,
          TextStreamPart<{ tool1: Tool<{ value: string }> }>
        >({
          transform(chunk, controller) {
            if (
              chunk.type === 'text-delta' ||
              chunk.type === 'reasoning-delta'
            ) {
              chunk.text = chunk.text.toUpperCase();
            }

            if (chunk.type === 'tool-input-delta') {
              chunk.delta = chunk.delta.toUpperCase();
            }

            // assuming test arg structure:
            if (chunk.type === 'tool-call' && !chunk.dynamic) {
              chunk.input = {
                ...chunk.input,
                value: chunk.input.value.toUpperCase(),
              };
            }

            if (chunk.type === 'tool-result' && !chunk.dynamic) {
              chunk.output = chunk.output.toUpperCase();
              chunk.input = {
                ...chunk.input,
                value: chunk.input.value.toUpperCase(),
              };
            }

            if (chunk.type === 'start-step') {
              if (chunk.request.body != null) {
                chunk.request.body = (
                  chunk.request.body as string
                ).toUpperCase();
              }
            }

            if (chunk.type === 'finish-step') {
              if (chunk.providerMetadata?.testProvider != null) {
                chunk.providerMetadata.testProvider = {
                  testKey: 'TEST VALUE',
                };
              }
            }

            controller.enqueue(chunk);
          },
        });

      it('should transform the stream', async () => {
        const result = streamText({
          model: createTestModel(),
          experimental_transform: upperCaseTransform,
          prompt: 'test-input',
        });

        expect(
          await convertAsyncIterableToArray(result.textStream),
        ).toStrictEqual(['HELLO', ', ', 'WORLD!']);
      });

      it('result.text should be transformed', async () => {
        const result = streamText({
          model: createTestModel(),
          experimental_transform: upperCaseTransform,
          prompt: 'test-input',
        });

        expect(await result.text).toStrictEqual('HELLO, WORLD!');
      });

      it('result.response.messages should be transformed', async () => {
        const result = streamText({
          model: createTestModel(),
          experimental_transform: upperCaseTransform,
          prompt: 'test-input',
        });

        expect(await result.response).toStrictEqual({
          id: expect.any(String),
          timestamp: expect.any(Date),
          modelId: expect.any(String),
          headers: undefined,
          messages: [
            {
              role: 'assistant',
              content: [
                {
                  providerOptions: undefined,
                  text: 'HELLO, WORLD!',
                  type: 'text',
                },
              ],
            },
          ],
        });
      });

      it('result.totalUsage should be transformed', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          experimental_transform: () =>
            new TransformStream<TextStreamPart<any>, TextStreamPart<any>>({
              transform(chunk, controller) {
                if (chunk.type === 'finish') {
                  chunk.totalUsage = {
                    inputTokens: 200,
                    inputTokenDetails: {
                      noCacheTokens: 200,
                      cacheReadTokens: undefined,
                      cacheWriteTokens: undefined,
                    },
                    outputTokens: 300,
                    outputTokenDetails: {
                      reasoningTokens: undefined,
                      textTokens: 300,
                    },
                    totalTokens: undefined,
                    reasoningTokens: undefined,
                    cachedInputTokens: undefined,
                  };
                }
                controller.enqueue(chunk);
              },
            }),
          prompt: 'test-input',
        });

        expect(await result.totalUsage).toMatchInlineSnapshot(`
          {
            "cachedInputTokens": undefined,
            "inputTokenDetails": {
              "cacheReadTokens": undefined,
              "cacheWriteTokens": undefined,
              "noCacheTokens": 200,
            },
            "inputTokens": 200,
            "outputTokenDetails": {
              "reasoningTokens": undefined,
              "textTokens": 300,
            },
            "outputTokens": 300,
            "reasoningTokens": undefined,
            "totalTokens": undefined,
          }
        `);
      });

      it('result.finishReason should be transformed', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'length', raw: 'raw-length' },
                usage: testUsage,
              },
            ]),
          }),
          experimental_transform: () =>
            new TransformStream<TextStreamPart<any>, TextStreamPart<any>>({
              transform(chunk, controller) {
                if (chunk.type === 'finish') {
                  chunk.finishReason = 'stop';
                }
                controller.enqueue(chunk);
              },
            }),
          prompt: 'test-input',
        });

        expect(await result.finishReason).toStrictEqual('stop');
      });

      it('result.toolCalls should be transformed', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello, ' },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "value" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          tools: {
            tool1: {
              inputSchema: z.object({ value: z.string() }),
              execute: async () => 'result1',
            },
          },
          experimental_transform: upperCaseTransform,
          prompt: 'test-input',
        });

        expect(await result.toolCalls).toMatchInlineSnapshot(`
          [
            {
              "input": {
                "value": "VALUE",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-call",
            },
          ]
        `);
      });

      it('result.toolResults should be transformed', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello, ' },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "value" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          tools: {
            tool1: {
              inputSchema: z.object({ value: z.string() }),
              execute: async () => 'result1',
            },
          },
          experimental_transform: upperCaseTransform,
          prompt: 'test-input',
        });

        expect(await result.toolResults).toMatchInlineSnapshot(`
          [
            {
              "dynamic": false,
              "input": {
                "value": "VALUE",
              },
              "output": "RESULT1",
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-result",
            },
          ]
        `);
      });

      it('result.steps should be transformed', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello, ' },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "value" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          tools: {
            tool1: {
              inputSchema: z.object({ value: z.string() }),
              execute: async () => 'result1',
            },
          },
          experimental_transform: upperCaseTransform,
          prompt: 'test-input',
        });

        expect(await result.steps).toMatchInlineSnapshot(`
          [
            DefaultStepResult {
              "content": [
                {
                  "providerMetadata": undefined,
                  "text": "HELLO, WORLD!",
                  "type": "text",
                },
                {
                  "input": {
                    "value": "VALUE",
                  },
                  "providerExecuted": undefined,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-call",
                },
                {
                  "dynamic": false,
                  "input": {
                    "value": "VALUE",
                  },
                  "output": "RESULT1",
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-result",
                },
              ],
              "experimental_context": undefined,
              "finishReason": "stop",
              "functionId": undefined,
              "metadata": undefined,
              "model": {
                "modelId": "mock-model-id",
                "provider": "mock-provider",
              },
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "request": {},
              "response": {
                "headers": undefined,
                "id": "id-0",
                "messages": [
                  {
                    "content": [
                      {
                        "providerOptions": undefined,
                        "text": "HELLO, WORLD!",
                        "type": "text",
                      },
                      {
                        "input": {
                          "value": "VALUE",
                        },
                        "providerExecuted": undefined,
                        "providerOptions": undefined,
                        "toolCallId": "call-1",
                        "toolName": "tool1",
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
                          "value": "RESULT1",
                        },
                        "toolCallId": "call-1",
                        "toolName": "tool1",
                        "type": "tool-result",
                      },
                    ],
                    "role": "tool",
                  },
                ],
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "stepNumber": 0,
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "warnings": [],
            },
          ]
        `);
      });

      it('result.request should be transformed', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
            request: { body: 'test body' },
          }),
          prompt: 'test-input',
          experimental_transform: upperCaseTransform,
        });

        expect(await result.request).toStrictEqual({
          body: 'TEST BODY',
        });
      });

      it('result.providerMetadata should be transformed', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
                providerMetadata: {
                  testProvider: {
                    testKey: 'testValue',
                  },
                },
              },
            ]),
            request: { body: 'test body' },
          }),
          prompt: 'test-input',
          experimental_transform: upperCaseTransform,
        });

        expect(JSON.stringify(await result.providerMetadata)).toStrictEqual(
          JSON.stringify({
            testProvider: {
              testKey: 'TEST VALUE',
            },
          }),
        );
      });

      it('options.onFinish should receive transformed data', async () => {
        let result!: Parameters<
          Required<Parameters<typeof streamText>[0]>['onFinish']
        >[0];

        const resultObject = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'text-delta', id: '1', delta: ', ' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "value" }`,
              },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
                providerMetadata: {
                  testProvider: { testKey: 'testValue' },
                },
              },
            ]),
            response: { headers: { call: '2' } },
          }),
          tools: {
            tool1: {
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => `${value}-result`,
            },
          },
          prompt: 'test-input',
          onFinish: async event => {
            result = event as unknown as typeof result;
          },
          experimental_transform: upperCaseTransform,
        });

        await resultObject.consumeStream();

        expect(result).toMatchInlineSnapshot(`
          {
            "content": [
              {
                "providerMetadata": undefined,
                "text": "HELLO, WORLD!",
                "type": "text",
              },
              {
                "input": {
                  "value": "VALUE",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              {
                "dynamic": false,
                "input": {
                  "value": "VALUE",
                },
                "output": "VALUE-RESULT",
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
            ],
            "dynamicToolCalls": [],
            "dynamicToolResults": [],
            "experimental_context": undefined,
            "files": [],
            "finishReason": "stop",
            "functionId": undefined,
            "metadata": undefined,
            "model": {
              "modelId": "mock-model-id",
              "provider": "mock-provider",
            },
            "providerMetadata": {
              "testProvider": {
                "testKey": "TEST VALUE",
              },
            },
            "rawFinishReason": "stop",
            "reasoning": [],
            "reasoningText": undefined,
            "request": {},
            "response": {
              "headers": {
                "call": "2",
              },
              "id": "id-0",
              "messages": [
                {
                  "content": [
                    {
                      "providerOptions": undefined,
                      "text": "HELLO, WORLD!",
                      "type": "text",
                    },
                    {
                      "input": {
                        "value": "VALUE",
                      },
                      "providerExecuted": undefined,
                      "providerOptions": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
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
                        "value": "VALUE-RESULT",
                      },
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "role": "tool",
                },
              ],
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "sources": [],
            "staticToolCalls": [
              {
                "input": {
                  "value": "VALUE",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
            ],
            "staticToolResults": [
              {
                "dynamic": false,
                "input": {
                  "value": "VALUE",
                },
                "output": "VALUE-RESULT",
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
            ],
            "stepNumber": 0,
            "steps": [
              DefaultStepResult {
                "content": [
                  {
                    "providerMetadata": undefined,
                    "text": "HELLO, WORLD!",
                    "type": "text",
                  },
                  {
                    "input": {
                      "value": "VALUE",
                    },
                    "providerExecuted": undefined,
                    "providerMetadata": undefined,
                    "title": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-call",
                  },
                  {
                    "dynamic": false,
                    "input": {
                      "value": "VALUE",
                    },
                    "output": "VALUE-RESULT",
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "experimental_context": undefined,
                "finishReason": "stop",
                "functionId": undefined,
                "metadata": undefined,
                "model": {
                  "modelId": "mock-model-id",
                  "provider": "mock-provider",
                },
                "providerMetadata": {
                  "testProvider": {
                    "testKey": "TEST VALUE",
                  },
                },
                "rawFinishReason": "stop",
                "request": {},
                "response": {
                  "headers": {
                    "call": "2",
                  },
                  "id": "id-0",
                  "messages": [
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "HELLO, WORLD!",
                          "type": "text",
                        },
                        {
                          "input": {
                            "value": "VALUE",
                          },
                          "providerExecuted": undefined,
                          "providerOptions": undefined,
                          "toolCallId": "call-1",
                          "toolName": "tool1",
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
                            "value": "VALUE-RESULT",
                          },
                          "toolCallId": "call-1",
                          "toolName": "tool1",
                          "type": "tool-result",
                        },
                      ],
                      "role": "tool",
                    },
                  ],
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "stepNumber": 0,
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "warnings": [],
              },
            ],
            "text": "HELLO, WORLD!",
            "toolCalls": [
              {
                "input": {
                  "value": "VALUE",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
            ],
            "toolResults": [
              {
                "dynamic": false,
                "input": {
                  "value": "VALUE",
                },
                "output": "VALUE-RESULT",
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
            ],
            "totalUsage": {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 3,
              },
              "inputTokens": 3,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "reasoningTokens": undefined,
              "totalTokens": 13,
            },
            "usage": {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 3,
              },
              "inputTokens": 3,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "reasoningTokens": undefined,
              "totalTokens": 13,
            },
            "warnings": [],
          }
        `);
      });

      it('options.onStepFinish should receive transformed data', async () => {
        let result!: Parameters<
          Required<Parameters<typeof streamText>[0]>['onStepFinish']
        >[0];

        const resultObject = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'text-delta', id: '1', delta: ', ' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "value" }`,
              },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
                providerMetadata: {
                  testProvider: { testKey: 'testValue' },
                },
              },
            ]),
            response: { headers: { call: '2' } },
          }),
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => `${value}-result`,
            }),
          },
          prompt: 'test-input',
          onStepFinish: async event => {
            result = event as unknown as typeof result;
          },
          experimental_transform: upperCaseTransform,
        });

        await resultObject.consumeStream();

        expect(result).toMatchInlineSnapshot(`
          DefaultStepResult {
            "content": [
              {
                "providerMetadata": undefined,
                "text": "HELLO, WORLD!",
                "type": "text",
              },
              {
                "input": {
                  "value": "VALUE",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              {
                "dynamic": false,
                "input": {
                  "value": "VALUE",
                },
                "output": "VALUE-RESULT",
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
            ],
            "experimental_context": undefined,
            "finishReason": "stop",
            "functionId": undefined,
            "metadata": undefined,
            "model": {
              "modelId": "mock-model-id",
              "provider": "mock-provider",
            },
            "providerMetadata": {
              "testProvider": {
                "testKey": "TEST VALUE",
              },
            },
            "rawFinishReason": "stop",
            "request": {},
            "response": {
              "headers": {
                "call": "2",
              },
              "id": "id-0",
              "messages": [
                {
                  "content": [
                    {
                      "providerOptions": undefined,
                      "text": "HELLO, WORLD!",
                      "type": "text",
                    },
                    {
                      "input": {
                        "value": "VALUE",
                      },
                      "providerExecuted": undefined,
                      "providerOptions": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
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
                        "value": "VALUE-RESULT",
                      },
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "role": "tool",
                },
              ],
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "stepNumber": 0,
            "usage": {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 3,
              },
              "inputTokens": 3,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "reasoningTokens": undefined,
              "totalTokens": 13,
            },
            "warnings": [],
          }
        `);
      });

      it('telemetry should record transformed data when enabled', async () => {
        const tracer = new MockTracer();

        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'text-delta', id: '1', delta: ', ' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "value" }`,
              },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
                providerMetadata: {
                  testProvider: { testKey: 'testValue' },
                },
              },
            ]),
          }),
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => `${value}-result`,
            }),
          },
          prompt: 'test-input',
          experimental_transform: upperCaseTransform,
          experimental_telemetry: { isEnabled: true, tracer },
          _internal: { now: mockValues(0, 100, 500) },
        });

        await result.consumeStream();

        expect(tracer.jsonSpans).toMatchSnapshot();
      });

      it('it should send transformed chunks to onChunk', async () => {
        const result: Array<
          Extract<
            TextStreamPart<any>,
            {
              type:
                | 'text-delta'
                | 'reasoning-delta'
                | 'source'
                | 'tool-call'
                | 'tool-input-start'
                | 'tool-input-delta'
                | 'tool-result'
                | 'raw';
            }
          >
        > = [];

        const resultObject = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'reasoning-start', id: '2' },
              { type: 'reasoning-delta', id: '2', delta: 'Feeling clever' },
              { type: 'reasoning-end', id: '2' },
              { type: 'tool-input-start', id: 'call-1', toolName: 'tool1' },
              { type: 'tool-input-delta', id: 'call-1', delta: '{"value": "' },
              { type: 'tool-input-delta', id: 'call-1', delta: 'test' },
              { type: 'tool-input-delta', id: 'call-1', delta: '"}' },
              { type: 'tool-input-end', id: 'call-1' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "test" }`,
              },
              { type: 'text-delta', id: '1', delta: ' World' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          tools: {
            tool1: {
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => `${value}-result`,
            },
          },
          prompt: 'test-input',
          onChunk(event) {
            result.push(event.chunk);
          },
          experimental_transform: upperCaseTransform,
        });

        await resultObject.consumeStream();

        expect(result).toMatchInlineSnapshot(`
          [
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "HELLO",
              "type": "text-delta",
            },
            {
              "id": "2",
              "providerMetadata": undefined,
              "text": "FEELING CLEVER",
              "type": "reasoning-delta",
            },
            {
              "dynamic": false,
              "id": "call-1",
              "title": undefined,
              "toolName": "tool1",
              "type": "tool-input-start",
            },
            {
              "delta": "{"VALUE": "",
              "id": "call-1",
              "type": "tool-input-delta",
            },
            {
              "delta": "TEST",
              "id": "call-1",
              "type": "tool-input-delta",
            },
            {
              "delta": ""}",
              "id": "call-1",
              "type": "tool-input-delta",
            },
            {
              "input": {
                "value": "TEST",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-call",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": " WORLD",
              "type": "text-delta",
            },
            {
              "dynamic": false,
              "input": {
                "value": "TEST",
              },
              "output": "TEST-RESULT",
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-result",
            },
          ]
        `);
      });
    });

    describe('with multiple transformations', () => {
      const toUppercaseAndAddCommaTransform =
        <TOOLS extends ToolSet>() =>
        (options: { tools: TOOLS }) =>
          new TransformStream<TextStreamPart<TOOLS>, TextStreamPart<TOOLS>>({
            transform(chunk, controller) {
              if (chunk.type !== 'text-delta') {
                controller.enqueue(chunk);
                return;
              }

              controller.enqueue({
                ...chunk,
                text: `${chunk.text.toUpperCase()},`,
              });
            },
          });

      const omitCommaTransform =
        <TOOLS extends ToolSet>() =>
        (options: { tools: TOOLS }) =>
          new TransformStream<TextStreamPart<TOOLS>, TextStreamPart<TOOLS>>({
            transform(chunk, controller) {
              if (chunk.type !== 'text-delta') {
                controller.enqueue(chunk);
                return;
              }

              controller.enqueue({
                ...chunk,
                text: chunk.text.replaceAll(',', ''),
              });
            },
          });

      it('should transform the stream', async () => {
        const result = streamText({
          model: createTestModel(),
          experimental_transform: [
            toUppercaseAndAddCommaTransform(),
            omitCommaTransform(),
          ],
          prompt: 'test-input',
        });

        expect(
          await convertAsyncIterableToArray(result.textStream),
        ).toStrictEqual(['HELLO', ' ', 'WORLD!']);
      });
    });

    describe('with transformation that aborts stream', () => {
      const stopWordTransform =
        <TOOLS extends ToolSet>() =>
        ({ stopStream }: { stopStream: () => void }) =>
          new TransformStream<TextStreamPart<TOOLS>, TextStreamPart<TOOLS>>({
            // note: this is a simplified transformation for testing;
            // in a real-world version more there would need to be
            // stream buffering and scanning to correctly emit prior text
            // and to detect all STOP occurrences.
            transform(chunk, controller) {
              if (chunk.type !== 'text-delta') {
                controller.enqueue(chunk);
                return;
              }

              if (chunk.text.includes('STOP')) {
                stopStream();

                controller.enqueue({
                  type: 'finish-step',
                  finishReason: 'stop',
                  rawFinishReason: undefined,
                  providerMetadata: undefined,
                  usage: createNullLanguageModelUsage(),
                  response: {
                    id: 'response-id',
                    modelId: 'mock-model-id',
                    timestamp: new Date(0),
                  },
                });

                controller.enqueue({
                  type: 'finish',
                  finishReason: 'stop',
                  rawFinishReason: undefined,
                  totalUsage: createNullLanguageModelUsage(),
                });

                return;
              }

              controller.enqueue(chunk);
            },
          });

      it('stream should stop when STOP token is encountered', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello, ' },
              { type: 'text-delta', id: '1', delta: 'STOP' },
              { type: 'text-delta', id: '1', delta: ' World' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: {
                  inputTokens: {
                    total: undefined,
                    noCache: undefined,
                    cacheRead: undefined,
                    cacheWrite: undefined,
                  },
                  outputTokens: {
                    total: undefined,
                    text: undefined,
                    reasoning: undefined,
                  },
                },
              },
            ]),
          }),
          prompt: 'test-input',
          experimental_transform: stopWordTransform(),
        });

        const fullStream = await convertAsyncIterableToArray(result.fullStream);

        expect(fullStream).toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "request": {},
              "type": "start-step",
              "warnings": [],
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "id": "1",
              "providerMetadata": undefined,
              "text": "Hello, ",
              "type": "text-delta",
            },
            {
              "finishReason": "stop",
              "providerMetadata": undefined,
              "rawFinishReason": undefined,
              "response": {
                "id": "response-id",
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "type": "finish-step",
              "usage": {
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": undefined,
                },
                "inputTokens": undefined,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": undefined,
                },
                "outputTokens": undefined,
                "raw": undefined,
                "totalTokens": undefined,
              },
            },
            {
              "finishReason": "stop",
              "rawFinishReason": undefined,
              "totalUsage": {
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": undefined,
                },
                "inputTokens": undefined,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": undefined,
                },
                "outputTokens": undefined,
                "raw": undefined,
                "totalTokens": undefined,
              },
              "type": "finish",
            },
          ]
        `);
      });

      it('options.onStepFinish should be called', async () => {
        let result!: Parameters<
          Required<Parameters<typeof streamText>[0]>['onStepFinish']
        >[0];

        const resultObject = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello, ' },
              { type: 'text-delta', id: '1', delta: 'STOP' },
              { type: 'text-delta', id: '1', delta: ' World' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'test-input',
          onStepFinish: async event => {
            result = event as unknown as typeof result;
          },
          experimental_transform: stopWordTransform(),
        });

        await resultObject.consumeStream();

        expect(result).toMatchInlineSnapshot(`
        DefaultStepResult {
          "content": [
            {
              "providerMetadata": undefined,
              "text": "Hello, ",
              "type": "text",
            },
          ],
          "experimental_context": undefined,
          "finishReason": "stop",
          "functionId": undefined,
          "metadata": undefined,
          "model": {
            "modelId": "mock-model-id",
            "provider": "mock-provider",
          },
          "providerMetadata": undefined,
          "rawFinishReason": undefined,
          "request": {},
          "response": {
            "id": "response-id",
            "messages": [
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "Hello, ",
                    "type": "text",
                  },
                ],
                "role": "assistant",
              },
            ],
            "modelId": "mock-model-id",
            "timestamp": 1970-01-01T00:00:00.000Z,
          },
          "stepNumber": 0,
          "usage": {
            "inputTokenDetails": {
              "cacheReadTokens": undefined,
              "cacheWriteTokens": undefined,
              "noCacheTokens": undefined,
            },
            "inputTokens": undefined,
            "outputTokenDetails": {
              "reasoningTokens": undefined,
              "textTokens": undefined,
            },
            "outputTokens": undefined,
            "raw": undefined,
            "totalTokens": undefined,
          },
          "warnings": [],
        }
      `);
      });
    });
  });

  describe('options.output', () => {
    describe('text output (default)', () => {
      it('should send partial output stream', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello, ' },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'prompt',
        });

        expect(await convertAsyncIterableToArray(result.partialOutputStream))
          .toMatchInlineSnapshot(`
          [
            "Hello, ",
            "Hello, world!",
          ]
        `);
      });

      it('should resolve output promise with the correct content', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello, ' },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'prompt',
        });

        expect(await result.output).toStrictEqual('Hello, world!');
      });
    });

    describe('text output', () => {
      it('should send partial output stream', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello, ' },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'prompt',
          output: Output.text(),
        });

        expect(await convertAsyncIterableToArray(result.partialOutputStream))
          .toMatchInlineSnapshot(`
          [
            "Hello, ",
            "Hello, world!",
          ]
        `);
      });

      it('should not call JSON.stringify for string partial outputs', async () => {
        const originalStringify = JSON.stringify;
        const stringifySpy = vi.spyOn(JSON, 'stringify').mockImplementation(((
          ...args: Parameters<typeof JSON.stringify>
        ) => {
          if (typeof args[0] === 'string') {
            throw new Error(
              'JSON.stringify should not be called for string partial outputs',
            );
          }
          return originalStringify.call(JSON, ...args);
        }) as typeof JSON.stringify);

        try {
          const result = streamText({
            model: createTestModel({
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello, ' },
                { type: 'text-delta', id: '1', delta: 'world!' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            }),
            prompt: 'prompt',
            output: Output.text(),
          });

          expect(await convertAsyncIterableToArray(result.partialOutputStream))
            .toMatchInlineSnapshot(`
            [
              "Hello, ",
              "Hello, world!",
            ]
          `);
        } finally {
          stringifySpy.mockRestore();
        }
      });

      it('should resolve output promise with the correct content', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello, ' },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'prompt',
          output: Output.text(),
        });

        expect(await result.output).toStrictEqual('Hello, world!');
      });
    });

    describe('object output', () => {
      it('should set responseFormat to json and send schema as part of the responseFormat', async () => {
        let callOptions!: LanguageModelV3CallOptions;

        const result = streamText({
          model: new MockLanguageModelV3({
            doStream: async args => {
              callOptions = args;
              return {
                stream: convertArrayToReadableStream([
                  { type: 'text-start', id: '1' },
                  { type: 'text-delta', id: '1', delta: '{ ' },
                  { type: 'text-delta', id: '1', delta: '"value": ' },
                  { type: 'text-delta', id: '1', delta: `"Hello, ` },
                  { type: 'text-delta', id: '1', delta: `world` },
                  { type: 'text-delta', id: '1', delta: `!"` },
                  { type: 'text-delta', id: '1', delta: ' }' },
                  { type: 'text-end', id: '1' },
                  {
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: testUsage,
                  },
                ]),
              };
            },
          }),
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'prompt',
        });

        await result.consumeStream();

        expect(callOptions).toMatchInlineSnapshot(`
          {
            "abortSignal": undefined,
            "frequencyPenalty": undefined,
            "headers": undefined,
            "includeRawChunks": false,
            "maxOutputTokens": undefined,
            "presencePenalty": undefined,
            "prompt": [
              {
                "content": [
                  {
                    "text": "prompt",
                    "type": "text",
                  },
                ],
                "providerOptions": undefined,
                "role": "user",
              },
            ],
            "providerOptions": undefined,
            "responseFormat": {
              "schema": {
                "$schema": "http://json-schema.org/draft-07/schema#",
                "additionalProperties": false,
                "properties": {
                  "value": {
                    "type": "string",
                  },
                },
                "required": [
                  "value",
                ],
                "type": "object",
              },
              "type": "json",
            },
            "seed": undefined,
            "stopSequences": undefined,
            "temperature": undefined,
            "toolChoice": undefined,
            "tools": undefined,
            "topK": undefined,
            "topP": undefined,
          }
        `);
      });

      it('should send valid partial text fragments', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: '{ ' },
              { type: 'text-delta', id: '1', delta: '"value": ' },
              { type: 'text-delta', id: '1', delta: `"Hello, ` },
              { type: 'text-delta', id: '1', delta: `world` },
              { type: 'text-delta', id: '1', delta: `!"` },
              { type: 'text-delta', id: '1', delta: ' }' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'prompt',
        });

        expect(
          await convertAsyncIterableToArray(result.textStream),
        ).toStrictEqual([
          `{ `,
          // key difference: need to combine after `:`
          `"value": "Hello, `,
          `world`,
          `!"`,
          ` }`,
        ]);
      });

      it('should send partial output stream', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: '{ ' },
              { type: 'text-delta', id: '1', delta: '"value": ' },
              { type: 'text-delta', id: '1', delta: `"Hello, ` },
              { type: 'text-delta', id: '1', delta: `world` },
              { type: 'text-delta', id: '1', delta: `!"` },
              { type: 'text-delta', id: '1', delta: ' }' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'prompt',
        });

        expect(
          await convertAsyncIterableToArray(result.partialOutputStream),
        ).toStrictEqual([
          {},
          { value: 'Hello, ' },
          { value: 'Hello, world' },
          { value: 'Hello, world!' },
        ]);
      });

      it('should stream structured output after an earlier tool step emits text', async () => {
        let responseCount = 0;
        const result = streamText({
          model: new MockLanguageModelV3({
            doStream: async () => {
              switch (responseCount++) {
                case 0:
                  return {
                    stream: convertArrayToReadableStream([
                      { type: 'text-start', id: 'intro' },
                      {
                        type: 'text-delta',
                        id: 'intro',
                        delta: 'Checking the value.',
                      },
                      { type: 'text-end', id: 'intro' },
                      {
                        type: 'tool-call',
                        toolCallId: 'call-1',
                        toolName: 'lookup',
                        input: '{}',
                      },
                      {
                        type: 'finish',
                        finishReason: {
                          unified: 'tool-calls',
                          raw: 'tool-calls',
                        },
                        usage: testUsage,
                      },
                    ]),
                  };
                case 1:
                  return {
                    stream: convertArrayToReadableStream([
                      { type: 'text-start', id: 'answer' },
                      {
                        type: 'text-delta',
                        id: 'answer',
                        delta: '{"value":"done"}',
                      },
                      { type: 'text-end', id: 'answer' },
                      {
                        type: 'finish',
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: testUsage,
                      },
                    ]),
                  };
                default:
                  throw new Error(
                    `Unexpected response count: ${responseCount}`,
                  );
              }
            },
          }),
          tools: {
            lookup: tool({
              inputSchema: z.object({}),
              execute: async () => 'done',
            }),
          },
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'Look up the value and return it.',
          stopWhen: stepCountIs(2),
        });

        await expect(
          convertAsyncIterableToArray(result.partialOutputStream),
        ).resolves.toStrictEqual([{ value: 'done' }]);
        await expect(result.output).resolves.toStrictEqual({ value: 'done' });
      });

      it('should send partial output stream when last chunk contains content', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: '{ ' },
              { type: 'text-delta', id: '1', delta: '"value": ' },
              { type: 'text-delta', id: '1', delta: `"Hello, ` },
              { type: 'text-delta', id: '1', delta: `world!" }` },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'prompt',
        });

        expect(
          await convertAsyncIterableToArray(result.partialOutputStream),
        ).toStrictEqual([{}, { value: 'Hello, ' }, { value: 'Hello, world!' }]);
      });

      it('should resolve text promise with the correct content', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: '{ ' },
              { type: 'text-delta', id: '1', delta: '"value": ' },
              { type: 'text-delta', id: '1', delta: `"Hello, ` },
              { type: 'text-delta', id: '1', delta: `world!" ` },
              { type: 'text-delta', id: '1', delta: '}' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'prompt',
        });

        expect(await result.text).toStrictEqual('{ "value": "Hello, world!" }');
      });

      it('should resolve output promise with the correct content', async () => {
        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: '{ ' },
              { type: 'text-delta', id: '1', delta: '"value": ' },
              { type: 'text-delta', id: '1', delta: `"Hello, ` },
              { type: 'text-delta', id: '1', delta: `world!" ` },
              { type: 'text-delta', id: '1', delta: '}' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'prompt',
        });

        expect(await result.output).toStrictEqual({ value: 'Hello, world!' });
      });

      it('should expose parsed output to onFinish after the stream completes', async () => {
        let callbackOutput: { value: string } | undefined;

        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              {
                type: 'text-delta',
                id: '1',
                delta: '{ "value": "Hello, world!" }',
              },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'prompt',
          onFinish: ({ output }) => {
            callbackOutput = output;
          },
        });

        await result.consumeStream();

        expect(callbackOutput).toStrictEqual({ value: 'Hello, world!' });
      });

      it('should not delay output for an active onFinish callback', async () => {
        const callbackStarted = new DelayedPromise<void>();
        const finishCallback = new DelayedPromise<void>();

        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              {
                type: 'text-delta',
                id: '1',
                delta: '{ "value": "Hello, world!" }',
              },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'prompt',
          onFinish: async () => {
            callbackStarted.resolve();
            await finishCallback.promise;
          },
        });

        const outputPromise = Promise.resolve(result.output);
        await callbackStarted.promise;

        expect(await outputPromise).toStrictEqual({ value: 'Hello, world!' });

        finishCallback.resolve();
        await result.consumeStream();
      });

      it('should parse complete output once for onFinish and the output promise', async () => {
        const output = Output.object({
          schema: z.object({ value: z.string() }),
        });
        const parseCompleteOutput = vi.spyOn(output, 'parseCompleteOutput');
        let callbackOutput: { value: string } | undefined;

        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              {
                type: 'text-delta',
                id: '1',
                delta: '{ "value": "Hello, world!" }',
              },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output,
          prompt: 'prompt',
          onFinish: async ({ output }) => {
            callbackOutput = output;
          },
        });

        const [resultOutput] = await Promise.all([
          result.output,
          result.consumeStream(),
        ]);

        expect(resultOutput).toStrictEqual({ value: 'Hello, world!' });
        expect(callbackOutput).toStrictEqual({ value: 'Hello, world!' });
        expect(parseCompleteOutput).toHaveBeenCalledTimes(1);
      });

      it('should provide undefined output to onFinish when parsing fails', async () => {
        let callbackOutput: { value: string } | undefined;

        const result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              {
                type: 'text-delta',
                id: '1',
                delta: '{ "value": 42 }',
              },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'prompt',
          onFinish: ({ output }) => {
            callbackOutput = output;
          },
        });

        await result.consumeStream();

        expect(callbackOutput).toBeUndefined();
        await expect(result.output).rejects.toThrow(
          'No object generated: response did not match schema.',
        );
      });

      it('should allow onFinish to await the output promise after asynchronous work', async () => {
        const output = Output.object({
          schema: z.object({ value: z.string() }),
        });
        let callbackOutput: { value: string } | undefined;
        let result!: StreamTextResult<any, typeof output>;

        result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              {
                type: 'text-delta',
                id: '1',
                delta: '{ "value": "Hello, world!" }',
              },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output,
          prompt: 'prompt',
          onFinish: async () => {
            await delay(1);
            callbackOutput = await result.output;
          },
        });

        await result.consumeStream();

        expect(callbackOutput).toStrictEqual({ value: 'Hello, world!' });
        expect(await result.output).toStrictEqual({ value: 'Hello, world!' });
      });

      it('should call onFinish with the correct content', async () => {
        let result!: Parameters<
          Required<Parameters<typeof streamText>[0]>['onFinish']
        >[0];

        const resultObject = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: '{ ' },
              { type: 'text-delta', id: '1', delta: '"value": ' },
              { type: 'text-delta', id: '1', delta: `"Hello, ` },
              { type: 'text-delta', id: '1', delta: `world!" ` },
              { type: 'text-delta', id: '1', delta: '}' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          output: Output.object({
            schema: z.object({ value: z.string() }),
          }),
          prompt: 'prompt',
          onFinish: async event => {
            result = event as unknown as typeof result;
          },
          _internal: {
            generateId: mockId({ prefix: 'id' }),
          },
        });

        resultObject.consumeStream();

        await resultObject.consumeStream();

        expect(result).toMatchInlineSnapshot(`
          {
            "content": [
              {
                "providerMetadata": undefined,
                "text": "{ "value": "Hello, world!" }",
                "type": "text",
              },
            ],
            "dynamicToolCalls": [],
            "dynamicToolResults": [],
            "experimental_context": undefined,
            "files": [],
            "finishReason": "stop",
            "functionId": undefined,
            "metadata": undefined,
            "model": {
              "modelId": "mock-model-id",
              "provider": "mock-provider",
            },
            "output": {
              "value": "Hello, world!",
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "reasoning": [],
            "reasoningText": undefined,
            "request": {},
            "response": {
              "headers": undefined,
              "id": "id-0",
              "messages": [
                {
                  "content": [
                    {
                      "providerOptions": undefined,
                      "text": "{ "value": "Hello, world!" }",
                      "type": "text",
                    },
                  ],
                  "role": "assistant",
                },
              ],
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "sources": [],
            "staticToolCalls": [],
            "staticToolResults": [],
            "stepNumber": 0,
            "steps": [
              DefaultStepResult {
                "content": [
                  {
                    "providerMetadata": undefined,
                    "text": "{ "value": "Hello, world!" }",
                    "type": "text",
                  },
                ],
                "experimental_context": undefined,
                "finishReason": "stop",
                "functionId": undefined,
                "metadata": undefined,
                "model": {
                  "modelId": "mock-model-id",
                  "provider": "mock-provider",
                },
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "request": {},
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "messages": [
                    {
                      "content": [
                        {
                          "providerOptions": undefined,
                          "text": "{ "value": "Hello, world!" }",
                          "type": "text",
                        },
                      ],
                      "role": "assistant",
                    },
                  ],
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "stepNumber": 0,
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "warnings": [],
              },
            ],
            "text": "{ "value": "Hello, world!" }",
            "toolCalls": [],
            "toolResults": [],
            "totalUsage": {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 3,
              },
              "inputTokens": 3,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "reasoningTokens": undefined,
              "totalTokens": 13,
            },
            "usage": {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 3,
              },
              "inputTokens": 3,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "reasoningTokens": undefined,
              "totalTokens": 13,
            },
            "warnings": [],
          }
        `);
      });
    });

    describe('array output', () => {
      let result: StreamTextResult<any, any> | undefined;

      let onFinishResult:
        | Parameters<Required<Parameters<typeof streamText>[0]>['onFinish']>[0]
        | undefined;

      beforeEach(async () => {
        result = undefined;
        onFinishResult = undefined;
      });

      describe('array with 3 elements', () => {
        beforeEach(async () => {
          result = streamText({
            model: createTestModel({
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: '{"elements":[' },
                // first element:
                { type: 'text-delta', id: '1', delta: '{' },
                { type: 'text-delta', id: '1', delta: '"content":' },
                { type: 'text-delta', id: '1', delta: `"element 1"` },
                { type: 'text-delta', id: '1', delta: '},' },
                // second element:
                { type: 'text-delta', id: '1', delta: '{ ' },
                { type: 'text-delta', id: '1', delta: '"content": ' },
                { type: 'text-delta', id: '1', delta: `"element 2"` },
                { type: 'text-delta', id: '1', delta: '},' },
                // third element:
                { type: 'text-delta', id: '1', delta: '{' },
                { type: 'text-delta', id: '1', delta: '"content":' },
                { type: 'text-delta', id: '1', delta: `"element 3"` },
                { type: 'text-delta', id: '1', delta: '}' },
                // end of array
                { type: 'text-delta', id: '1', delta: ']' },
                { type: 'text-delta', id: '1', delta: '}' },
                { type: 'text-end', id: '1' },
                // finish
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            }),
            output: Output.array({
              element: z.object({ content: z.string() }),
            }),
            prompt: 'prompt',
            onFinish: async event => {
              onFinishResult = event as unknown as typeof onFinishResult;
            },
          });
        });

        it('should stream only complete objects in partialObjectStream', async () => {
          expect(await convertAsyncIterableToArray(result!.partialOutputStream))
            .toMatchInlineSnapshot(`
            [
              [],
              [
                {
                  "content": "element 1",
                },
              ],
              [
                {
                  "content": "element 1",
                },
                {
                  "content": "element 2",
                },
              ],
              [
                {
                  "content": "element 1",
                },
                {
                  "content": "element 2",
                },
                {
                  "content": "element 3",
                },
              ],
            ]
          `);
        });

        it('should stream individual elements in elementStream', async () => {
          expect(await convertAsyncIterableToArray(result!.elementStream))
            .toMatchInlineSnapshot(`
            [
              {
                "content": "element 1",
              },
              {
                "content": "element 2",
              },
              {
                "content": "element 3",
              },
            ]
          `);
        });

        it('should resolve output promise with the correct content', async () => {
          expect(await result!.output).toStrictEqual([
            { content: 'element 1' },
            { content: 'element 2' },
            { content: 'element 3' },
          ]);
        });

        it('should resolve text promise with the correct text', async () => {
          expect(await result!.text).toMatchInlineSnapshot(
            `"{"elements":[{"content":"element 1"},{ "content": "element 2"},{"content":"element 3"}]}"`,
          );
        });
      });

      describe('array with 2 elements streamed in 1 chunk', () => {
        beforeEach(async () => {
          result = streamText({
            model: createTestModel({
              stream: convertArrayToReadableStream([
                {
                  type: 'text-start',
                  id: '1',
                },
                {
                  type: 'text-delta',
                  id: '1',
                  delta:
                    '{"elements":[{"content":"element 1"},{"content":"element 2"}]}',
                },
                {
                  type: 'text-end',
                  id: '1',
                },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            }),
            output: Output.array({
              element: z.object({ content: z.string() }),
            }),
            prompt: 'prompt',
            onFinish: async event => {
              onFinishResult = event as unknown as typeof onFinishResult;
            },
          });
        });

        it('should stream only complete objects in partialObjectStream', async () => {
          expect(await convertAsyncIterableToArray(result!.partialOutputStream))
            .toMatchInlineSnapshot(`
            [
              [
                {
                  "content": "element 1",
                },
                {
                  "content": "element 2",
                },
              ],
            ]
          `);
        });

        it('should stream individual elements in elementStream', async () => {
          expect(await convertAsyncIterableToArray(result!.elementStream))
            .toMatchInlineSnapshot(`
            [
              {
                "content": "element 1",
              },
              {
                "content": "element 2",
              },
            ]
          `);
        });

        it('should resolve output promise with the correct content', async () => {
          expect(await result!.output).toStrictEqual([
            { content: 'element 1' },
            { content: 'element 2' },
          ]);
        });

        it('should resolve text promise with the correct text', async () => {
          expect(await result!.text).toMatchInlineSnapshot(
            `"{"elements":[{"content":"element 1"},{"content":"element 2"}]}"`,
          );
        });
      });

      it('should stream array elements after an earlier tool step emits text', async () => {
        let responseCount = 0;
        const result = streamText({
          model: new MockLanguageModelV3({
            doStream: async () => {
              switch (responseCount++) {
                case 0:
                  return {
                    stream: convertArrayToReadableStream([
                      { type: 'text-start', id: 'answer' },
                      {
                        type: 'text-delta',
                        id: 'answer',
                        delta: 'Checking the value.',
                      },
                      { type: 'text-end', id: 'answer' },
                      {
                        type: 'tool-call',
                        toolCallId: 'call-1',
                        toolName: 'lookup',
                        input: '{}',
                      },
                      {
                        type: 'finish',
                        finishReason: {
                          unified: 'tool-calls',
                          raw: 'tool-calls',
                        },
                        usage: testUsage,
                      },
                    ]),
                  };
                case 1:
                  return {
                    stream: convertArrayToReadableStream([
                      { type: 'text-start', id: 'answer' },
                      {
                        type: 'text-delta',
                        id: 'answer',
                        delta: '{"elements":[{"value":"done"}]}',
                      },
                      { type: 'text-end', id: 'answer' },
                      {
                        type: 'finish',
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: testUsage,
                      },
                    ]),
                  };
                default:
                  throw new Error(
                    `Unexpected response count: ${responseCount}`,
                  );
              }
            },
          }),
          tools: {
            lookup: tool({
              inputSchema: z.object({}),
              execute: async () => 'done',
            }),
          },
          output: Output.array({
            element: z.object({ value: z.string() }),
          }),
          prompt: 'Look up the value and return it.',
          stopWhen: stepCountIs(2),
        });

        const [partials, elements, output] = await Promise.all([
          convertAsyncIterableToArray(result.partialOutputStream),
          convertAsyncIterableToArray(result.elementStream),
          result.output,
        ]);

        expect(partials).toStrictEqual([[{ value: 'done' }]]);
        expect(elements).toStrictEqual([{ value: 'done' }]);
        expect(output).toStrictEqual([{ value: 'done' }]);
      });
    });

    describe('json output', () => {
      it('should stream null and empty string values', async () => {
        for (const value of [null, ''] as const) {
          const result = streamText({
            model: createTestModel({
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                {
                  type: 'text-delta',
                  id: '1',
                  delta: JSON.stringify(value),
                },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            }),
            output: Output.json(),
            prompt: 'prompt',
          });

          expect(
            await convertAsyncIterableToArray(result.partialOutputStream),
          ).toStrictEqual([value]);
          await expect(result.output).resolves.toStrictEqual(value);
        }
      });
    });

    describe('choice output', () => {
      it('should stream an choice value', async () => {
        const mockModel = createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: '{ ' },
            { type: 'text-delta', id: '1', delta: '"result": ' },
            { type: 'text-delta', id: '1', delta: `"su` },
            { type: 'text-delta', id: '1', delta: `nny` },
            { type: 'text-delta', id: '1', delta: `"` },
            { type: 'text-delta', id: '1', delta: ' }' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        });

        const result = streamText({
          model: mockModel,
          output: Output.choice({
            options: ['sunny', 'rainy', 'snowy'],
          }),
          prompt: 'prompt',
        });

        expect(await convertAsyncIterableToArray(result.partialOutputStream))
          .toMatchInlineSnapshot(`
            [
              "sunny",
            ]
          `);
      });

      it('should resolve text promise with the correct text', async () => {
        const mockModel = createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: '{ ' },
            { type: 'text-delta', id: '1', delta: '"result": ' },
            { type: 'text-delta', id: '1', delta: `"su` },
            { type: 'text-delta', id: '1', delta: `nny` },
            { type: 'text-delta', id: '1', delta: `"` },
            { type: 'text-delta', id: '1', delta: ' }' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        });

        const result = streamText({
          model: mockModel,
          output: Output.choice({
            options: ['sunny', 'rainy', 'snowy'],
          }),
          prompt: 'prompt',
        });

        expect(await result.text).toBe('{ "result": "sunny" }');
      });

      it('should resolve output promise with the correct content', async () => {
        const mockModel = createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: '{ ' },
            { type: 'text-delta', id: '1', delta: '"result": ' },
            { type: 'text-delta', id: '1', delta: `"su` },
            { type: 'text-delta', id: '1', delta: `nny` },
            { type: 'text-delta', id: '1', delta: `"` },
            { type: 'text-delta', id: '1', delta: ' }' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        });

        const result = streamText({
          model: mockModel,
          output: Output.choice({
            options: ['sunny', 'rainy', 'snowy'],
          }),
          prompt: 'prompt',
        });

        expect(await result.output).toBe('sunny');
      });

      it('should not stream incorrect values', async () => {
        const mockModel = new MockLanguageModelV3({
          doStream: {
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: '{ ' },
              { type: 'text-delta', id: '1', delta: '"result": ' },
              { type: 'text-delta', id: '1', delta: `"foo` },
              { type: 'text-delta', id: '1', delta: `bar` },
              { type: 'text-delta', id: '1', delta: `"` },
              { type: 'text-delta', id: '1', delta: ' }' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          },
        });

        const result = streamText({
          model: mockModel,
          output: Output.choice({
            options: ['sunny', 'rainy', 'snowy'],
          }),
          prompt: 'prompt',
        });

        expect(
          await convertAsyncIterableToArray(result.partialOutputStream),
        ).toMatchInlineSnapshot(`[]`);
      });

      it('should handle ambiguous values', async () => {
        const mockModel = createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: '{ ' },
            { type: 'text-delta', id: '1', delta: '"result": ' },
            { type: 'text-delta', id: '1', delta: `"foo` },
            { type: 'text-delta', id: '1', delta: `bar` },
            { type: 'text-delta', id: '1', delta: `"` },
            { type: 'text-delta', id: '1', delta: ' }' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        });

        const result = streamText({
          model: mockModel,
          output: Output.choice({
            options: ['foobar', 'foobar2'],
          }),
          prompt: 'prompt',
        });

        expect(await convertAsyncIterableToArray(result.partialOutputStream))
          .toMatchInlineSnapshot(`
          [
            "foobar",
          ]
        `);
      });

      it('should handle non-ambiguous values', async () => {
        const mockModel = createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: '{ ' },
            { type: 'text-delta', id: '1', delta: '"result": ' },
            { type: 'text-delta', id: '1', delta: `"foo` },
            { type: 'text-delta', id: '1', delta: `bar` },
            { type: 'text-delta', id: '1', delta: `"` },
            { type: 'text-delta', id: '1', delta: ' }' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        });

        const result = streamText({
          model: mockModel,
          output: Output.choice({
            options: ['foobar', 'barfoo'],
          }),
          prompt: 'prompt',
        });

        expect(await convertAsyncIterableToArray(result.partialOutputStream))
          .toMatchInlineSnapshot(`
          [
            "foobar",
          ]
        `);
      });
    });
  });

  describe('options.activeTools', () => {
    it('should filter available tools to only the ones in activeTools', async () => {
      let tools:
        | (LanguageModelV3FunctionTool | LanguageModelV3ProviderTool)[]
        | undefined;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ tools: toolsArg }) => {
            tools = toolsArg;

            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Hello' },
                { type: 'text-delta', id: '1', delta: ', ' },
                { type: 'text-delta', id: '1', delta: `world!` },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        tools: {
          tool1: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'result1',
          },
          tool2: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'result2',
          },
        },
        prompt: 'test-input',
        activeTools: ['tool1'],
      });

      await result.consumeStream();

      expect(tools).toMatchInlineSnapshot(`
        [
          {
            "description": undefined,
            "inputSchema": {
              "$schema": "http://json-schema.org/draft-07/schema#",
              "additionalProperties": false,
              "properties": {
                "value": {
                  "type": "string",
                },
              },
              "required": [
                "value",
              ],
              "type": "object",
            },
            "name": "tool1",
            "providerOptions": undefined,
            "type": "function",
          },
        ]
      `);
    });
  });

  describe('raw chunks forwarding', () => {
    it('should forward raw chunks when includeRawChunks is enabled', async () => {
      const modelWithRawChunks = createTestModel({
        stream: convertArrayToReadableStream([
          { type: 'stream-start', warnings: [] },
          {
            type: 'raw',
            rawValue: {
              type: 'raw-data',
              content: 'should appear',
            },
          },
          {
            type: 'response-metadata',
            id: 'test-id',
            modelId: 'test-model',
            timestamp: new Date(0),
          },
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'Hello, world!' },
          { type: 'text-end', id: '1' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: testUsage,
          },
        ]),
      });

      const result = streamText({
        model: modelWithRawChunks,
        prompt: 'test prompt',
        includeRawChunks: true,
      });

      const chunks = await convertAsyncIterableToArray(result.fullStream);

      expect(chunks.filter(chunk => chunk.type === 'raw'))
        .toMatchInlineSnapshot(`
          [
            {
              "rawValue": {
                "content": "should appear",
                "type": "raw-data",
              },
              "type": "raw",
            },
          ]
        `);
    });

    it('should not forward raw chunks when includeRawChunks is disabled', async () => {
      const modelWithRawChunks = createTestModel({
        stream: convertArrayToReadableStream([
          { type: 'stream-start', warnings: [] },
          {
            type: 'raw',
            rawValue: {
              type: 'raw-data',
              content: 'should not appear',
            },
          },
          {
            type: 'response-metadata',
            id: 'test-id',
            modelId: 'test-model',
            timestamp: new Date(0),
          },
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'Hello, world!' },
          { type: 'text-end', id: '1' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: testUsage,
          },
        ]),
      });

      const result = streamText({
        model: modelWithRawChunks,
        prompt: 'test prompt',
        includeRawChunks: false,
      });

      const chunks = await convertAsyncIterableToArray(result.fullStream);

      expect(chunks.filter(chunk => chunk.type === 'raw')).toHaveLength(0);
    });

    it('should pass through the includeRawChunks flag correctly to the model', async () => {
      let capturedOptions: any;

      const model = new MockLanguageModelV3({
        doStream: async options => {
          capturedOptions = options;

          return {
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      await streamText({
        model,
        prompt: 'test prompt',
        includeRawChunks: true,
      }).consumeStream();

      expect(capturedOptions.includeRawChunks).toBe(true);
    });

    it('should call onChunk with raw chunks when includeRawChunks is enabled', async () => {
      const onChunkCalls: Array<any> = [];

      const modelWithRawChunks = createTestModel({
        stream: convertArrayToReadableStream([
          { type: 'stream-start', warnings: [] },
          {
            type: 'raw',
            rawValue: { type: 'stream-start', data: 'start' },
          },
          {
            type: 'raw',
            rawValue: {
              type: 'response-metadata',
              id: 'test-id',
              modelId: 'test-model',
            },
          },
          {
            type: 'raw',
            rawValue: { type: 'text-delta', content: 'Hello' },
          },
          {
            type: 'raw',
            rawValue: { type: 'text-delta', content: ', world!' },
          },
          {
            type: 'raw',
            rawValue: { type: 'finish', reason: 'stop' },
          },
          {
            type: 'response-metadata',
            id: 'test-id',
            modelId: 'test-model',
            timestamp: new Date(0),
          },
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'Hello, world!' },
          { type: 'text-end', id: '1' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: testUsage,
          },
        ]),
      });

      const result = streamText({
        model: modelWithRawChunks,
        prompt: 'test prompt',
        includeRawChunks: true,
        onChunk({ chunk }) {
          onChunkCalls.push(chunk);
        },
      });

      await result.consumeStream();

      expect(onChunkCalls).toMatchInlineSnapshot(`
        [
          {
            "rawValue": {
              "data": "start",
              "type": "stream-start",
            },
            "type": "raw",
          },
          {
            "rawValue": {
              "id": "test-id",
              "modelId": "test-model",
              "type": "response-metadata",
            },
            "type": "raw",
          },
          {
            "rawValue": {
              "content": "Hello",
              "type": "text-delta",
            },
            "type": "raw",
          },
          {
            "rawValue": {
              "content": ", world!",
              "type": "text-delta",
            },
            "type": "raw",
          },
          {
            "rawValue": {
              "reason": "stop",
              "type": "finish",
            },
            "type": "raw",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "Hello, world!",
            "type": "text-delta",
          },
        ]
      `);
    });

    it('should pass includeRawChunks flag correctly to the model', async () => {
      let capturedOptions: any;

      const model = new MockLanguageModelV3({
        doStream: async options => {
          capturedOptions = options;
          return {
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'response-metadata',
                id: 'test-id',
                modelId: 'test-model',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      await streamText({
        model,
        prompt: 'test prompt',
        includeRawChunks: true,
      }).consumeStream();

      expect(capturedOptions.includeRawChunks).toBe(true);

      await streamText({
        model,
        prompt: 'test prompt',
        includeRawChunks: false,
      }).consumeStream();

      expect(capturedOptions.includeRawChunks).toBe(false);

      await streamText({
        model,
        prompt: 'test prompt',
      }).consumeStream();

      expect(capturedOptions.includeRawChunks).toBe(false);
    });
  });

  describe('mixed multi content streaming with interleaving parts', () => {
    describe('mixed text and reasoning blocks', () => {
      let result: StreamTextResult<any, any>;

      beforeEach(async () => {
        result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              { type: 'reasoning-start', id: '0' },
              { type: 'text-start', id: '1' },
              { type: 'reasoning-delta', id: '0', delta: 'Thinking...' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'text-delta', id: '1', delta: ', ' },
              { type: 'text-start', id: '2' },
              { type: 'text-delta', id: '2', delta: `This ` },
              { type: 'text-delta', id: '2', delta: `is ` },
              { type: 'reasoning-start', id: '3' },
              { type: 'reasoning-delta', id: '0', delta: `I'm thinking...` },
              { type: 'reasoning-delta', id: '3', delta: `Separate thoughts` },
              { type: 'text-delta', id: '2', delta: `a` },
              { type: 'text-delta', id: '1', delta: `world!` },
              { type: 'reasoning-end', id: '0' },
              { type: 'text-delta', id: '2', delta: ` test.` },
              { type: 'text-end', id: '2' },
              { type: 'reasoning-end', id: '3' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'test-input',
          _internal: {
            generateId: mockId(),
          },
        });
      });

      it('should return the full stream with the correct parts', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "id": "0",
                "type": "reasoning-start",
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "id": "0",
                "providerMetadata": undefined,
                "text": "Thinking...",
                "type": "reasoning-delta",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "Hello",
                "type": "text-delta",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": ", ",
                "type": "text-delta",
              },
              {
                "id": "2",
                "type": "text-start",
              },
              {
                "id": "2",
                "providerMetadata": undefined,
                "text": "This ",
                "type": "text-delta",
              },
              {
                "id": "2",
                "providerMetadata": undefined,
                "text": "is ",
                "type": "text-delta",
              },
              {
                "id": "3",
                "type": "reasoning-start",
              },
              {
                "id": "0",
                "providerMetadata": undefined,
                "text": "I'm thinking...",
                "type": "reasoning-delta",
              },
              {
                "id": "3",
                "providerMetadata": undefined,
                "text": "Separate thoughts",
                "type": "reasoning-delta",
              },
              {
                "id": "2",
                "providerMetadata": undefined,
                "text": "a",
                "type": "text-delta",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "world!",
                "type": "text-delta",
              },
              {
                "id": "0",
                "type": "reasoning-end",
              },
              {
                "id": "2",
                "providerMetadata": undefined,
                "text": " test.",
                "type": "text-delta",
              },
              {
                "id": "2",
                "type": "text-end",
              },
              {
                "id": "3",
                "type": "reasoning-end",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "finishReason": "stop",
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "stop",
                "rawFinishReason": "stop",
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should return the content parts in the correct order', async () => {
        expect(await result.content).toMatchInlineSnapshot(`
          [
            {
              "providerMetadata": undefined,
              "text": "Thinking...I'm thinking...",
              "type": "reasoning",
            },
            {
              "providerMetadata": undefined,
              "text": "Hello, world!",
              "type": "text",
            },
            {
              "providerMetadata": undefined,
              "text": "This is a test.",
              "type": "text",
            },
            {
              "providerMetadata": undefined,
              "text": "Separate thoughts",
              "type": "reasoning",
            },
          ]
        `);
      });

      it('should return the step content parts in the correct order', async () => {
        expect(await result.steps).toMatchInlineSnapshot(`
          [
            DefaultStepResult {
              "content": [
                {
                  "providerMetadata": undefined,
                  "text": "Thinking...I'm thinking...",
                  "type": "reasoning",
                },
                {
                  "providerMetadata": undefined,
                  "text": "Hello, world!",
                  "type": "text",
                },
                {
                  "providerMetadata": undefined,
                  "text": "This is a test.",
                  "type": "text",
                },
                {
                  "providerMetadata": undefined,
                  "text": "Separate thoughts",
                  "type": "reasoning",
                },
              ],
              "experimental_context": undefined,
              "finishReason": "stop",
              "functionId": undefined,
              "metadata": undefined,
              "model": {
                "modelId": "mock-model-id",
                "provider": "mock-provider",
              },
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "request": {},
              "response": {
                "headers": undefined,
                "id": "id-0",
                "messages": [
                  {
                    "content": [
                      {
                        "providerOptions": undefined,
                        "text": "Thinking...I'm thinking...",
                        "type": "reasoning",
                      },
                      {
                        "providerOptions": undefined,
                        "text": "Hello, world!",
                        "type": "text",
                      },
                      {
                        "providerOptions": undefined,
                        "text": "This is a test.",
                        "type": "text",
                      },
                      {
                        "providerOptions": undefined,
                        "text": "Separate thoughts",
                        "type": "reasoning",
                      },
                    ],
                    "role": "assistant",
                  },
                ],
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "stepNumber": 0,
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "warnings": [],
            },
          ]
        `);
      });
    });
  });

  describe('abort signal', () => {
    describe('basic abort', () => {
      let result: StreamTextResult<ToolSet, never>;
      let onErrorCalls: Array<{ error: unknown }> = [];
      let onAbortCalls: Array<{ steps: StepResult<ToolSet>[] }> = [];

      beforeEach(() => {
        onErrorCalls = [];
        onAbortCalls = [];

        const abortController = new AbortController();
        const textChunkReceived = new DelayedPromise<void>();
        let pullCalls = 0;

        result = streamText({
          abortSignal: abortController.signal,
          onChunk({ chunk }) {
            if (chunk.type === 'text-delta') {
              textChunkReceived.resolve();
            }
          },
          onError: error => {
            onErrorCalls.push({ error });
          },
          onAbort: event => {
            onAbortCalls.push(event);
          },
          model: new MockLanguageModelV3({
            doStream: async () => ({
              stream: new ReadableStream({
                async pull(controller) {
                  switch (pullCalls++) {
                    case 0:
                      controller.enqueue({
                        type: 'stream-start',
                        warnings: [],
                      });
                      break;
                    case 1:
                      controller.enqueue({
                        type: 'text-start',
                        id: '1',
                      });
                      break;
                    case 2:
                      controller.enqueue({
                        type: 'text-delta',
                        id: '1',
                        delta: 'Hello',
                      });
                      break;
                    case 3:
                      // Wait for the chunk to reach the output before aborting.
                      await textChunkReceived.promise;
                      abortController.abort();
                      controller.error(
                        new DOMException(
                          'The user aborted a request.',
                          'AbortError',
                        ),
                      );
                      break;
                  }
                },
              }),
            }),
          }),
          prompt: 'test-input',
        });
      });

      it('should not call onError for abort errors', async () => {
        await result.consumeStream();
        expect(onErrorCalls).toMatchInlineSnapshot(`[]`);
      });

      it('should call onAbort when the abort signal is triggered', async () => {
        await result.consumeStream();
        expect(onAbortCalls).toMatchInlineSnapshot(`
          [
            {
              "steps": [],
            },
          ]
        `);
      });

      it('should only stream initial chunks in full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "Hello",
                "type": "text-delta",
              },
              {
                "reason": "This operation was aborted",
                "type": "abort",
              },
            ]
          `);
      });

      it('should sent an abort chunk in the ui message stream', async () => {
        expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "delta": "Hello",
                "id": "1",
                "type": "text-delta",
              },
              {
                "reason": "This operation was aborted",
                "type": "abort",
              },
            ]
          `);
      });

      it('should include abort reason when provided', async () => {
        const abortController = new AbortController();
        let pullCalls = 0;

        const resultWithReason = streamText({
          abortSignal: abortController.signal,
          model: new MockLanguageModelV3({
            doStream: async () => ({
              stream: new ReadableStream({
                pull(controller) {
                  switch (pullCalls++) {
                    case 0:
                      controller.enqueue({
                        type: 'stream-start',
                        warnings: [],
                      });
                      break;
                    case 1:
                      abortController.abort('manual abort');
                      controller.error(
                        new DOMException(
                          'The user aborted a request.',
                          'AbortError',
                        ),
                      );
                      break;
                  }
                },
              }),
            }),
          }),
          prompt: 'test-input',
        });

        expect(await convertAsyncIterableToArray(resultWithReason.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "reason": "manual abort",
                "type": "abort",
              },
            ]
          `);

        expect(
          await convertAsyncIterableToArray(
            resultWithReason.toUIMessageStream(),
          ),
        ).toMatchInlineSnapshot(`
          [
            {
              "type": "start",
            },
            {
              "reason": "manual abort",
              "type": "abort",
            },
          ]
        `);
      });
    });

    describe('abort in 2nd step', () => {
      let result: StreamTextResult<any, never>;
      let onErrorCalls: Array<{ error: unknown }> = [];
      let onAbortCalls: Array<{ steps: StepResult<any>[] }> = [];

      beforeEach(() => {
        onErrorCalls = [];
        onAbortCalls = [];

        const abortController = new AbortController();
        const textChunkReceived = new DelayedPromise<void>();
        let pullCalls = 0;
        let streamCalls = 0;

        result = streamText({
          abortSignal: abortController.signal,
          onChunk({ chunk }) {
            if (chunk.type === 'text-delta') {
              textChunkReceived.resolve();
            }
          },
          onAbort: event => {
            onAbortCalls.push(event);
          },
          model: new MockLanguageModelV3({
            doStream: async () => ({
              stream: new ReadableStream({
                start(controller) {
                  streamCalls++;
                  pullCalls = 0;
                },
                async pull(controller) {
                  if (streamCalls === 1) {
                    switch (pullCalls++) {
                      case 0:
                        controller.enqueue({
                          type: 'stream-start',
                          warnings: [],
                        });
                        break;
                      case 1:
                        controller.enqueue({
                          type: 'tool-call',
                          toolCallId: 'call-1',
                          toolName: 'tool1',
                          input: `{ "value": "value" }`,
                        });
                        break;
                      case 2:
                        controller.enqueue({
                          type: 'finish',
                          finishReason: {
                            unified: 'tool-calls',
                            raw: undefined,
                          },
                          usage: testUsage,
                        });
                        controller.close();
                        break;
                    }
                  } else
                    switch (pullCalls++) {
                      case 0:
                        controller.enqueue({
                          type: 'stream-start',
                          warnings: [],
                        });
                        break;
                      case 1:
                        controller.enqueue({
                          type: 'text-start',
                          id: '1',
                        });
                        break;
                      case 2:
                        controller.enqueue({
                          type: 'text-delta',
                          id: '1',
                          delta: 'Hello',
                        });
                        break;
                      case 3:
                        // Wait for the chunk to reach the output before aborting.
                        await textChunkReceived.promise;
                        abortController.abort();
                        controller.error(
                          new DOMException(
                            'The user aborted a request.',
                            'AbortError',
                          ),
                        );
                        break;
                    }
                },
              }),
            }),
          }),
          tools: {
            tool1: {
              inputSchema: z.object({ value: z.string() }),
              execute: async () => 'result1',
            },
          },
          stopWhen: stepCountIs(3),
          ...defaultSettings(),
          onError: error => {
            onErrorCalls.push({ error });
          },
        });
      });

      it('should not call onError for abort errors', async () => {
        await result.consumeStream();
        expect(onErrorCalls).toMatchInlineSnapshot(`[]`);
      });

      it('should call onAbort when the abort signal is triggered', async () => {
        await result.consumeStream();
        expect(onAbortCalls).toMatchInlineSnapshot(`
          [
            {
              "steps": [
                DefaultStepResult {
                  "content": [
                    {
                      "input": {
                        "value": "value",
                      },
                      "providerExecuted": undefined,
                      "providerMetadata": undefined,
                      "title": undefined,
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-call",
                    },
                    {
                      "dynamic": false,
                      "input": {
                        "value": "value",
                      },
                      "output": "result1",
                      "toolCallId": "call-1",
                      "toolName": "tool1",
                      "type": "tool-result",
                    },
                  ],
                  "experimental_context": undefined,
                  "finishReason": "tool-calls",
                  "functionId": undefined,
                  "metadata": undefined,
                  "model": {
                    "modelId": "mock-model-id",
                    "provider": "mock-provider",
                  },
                  "providerMetadata": undefined,
                  "rawFinishReason": undefined,
                  "request": {},
                  "response": {
                    "headers": undefined,
                    "id": "id-0",
                    "messages": [
                      {
                        "content": [
                          {
                            "input": {
                              "value": "value",
                            },
                            "providerExecuted": undefined,
                            "providerOptions": undefined,
                            "toolCallId": "call-1",
                            "toolName": "tool1",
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
                              "value": "result1",
                            },
                            "toolCallId": "call-1",
                            "toolName": "tool1",
                            "type": "tool-result",
                          },
                        ],
                        "role": "tool",
                      },
                    ],
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:00.000Z,
                  },
                  "stepNumber": 0,
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 13,
                  },
                  "warnings": [],
                },
              ],
            },
          ]
        `);
      });

      it('should only stream initial chunks in full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              {
                "dynamic": false,
                "input": {
                  "value": "value",
                },
                "output": "result1",
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
              {
                "finishReason": "tool-calls",
                "providerMetadata": undefined,
                "rawFinishReason": undefined,
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "Hello",
                "type": "text-delta",
              },
              {
                "reason": "This operation was aborted",
                "type": "abort",
              },
            ]
          `);
      });

      it('should sent an abort chunk in the ui message stream', async () => {
        expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "input": {
                  "value": "value",
                },
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-input-available",
              },
              {
                "output": "result1",
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "type": "finish-step",
              },
              {
                "type": "start-step",
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "delta": "Hello",
                "id": "1",
                "type": "text-delta",
              },
              {
                "reason": "This operation was aborted",
                "type": "abort",
              },
            ]
          `);
      });
    });

    describe('abort during tool call', () => {
      let result: StreamTextResult<any, never>;
      let onErrorCalls: Array<{ error: unknown }> = [];
      let onAbortCalls: Array<{ steps: StepResult<any>[] }> = [];

      beforeEach(() => {
        onErrorCalls = [];
        onAbortCalls = [];

        const abortController = new AbortController();
        const toolCallReceived = new DelayedPromise<void>();
        let pullCalls = 0;
        let streamCalls = 0;

        result = streamText({
          ...defaultSettings(),
          abortSignal: abortController.signal,
          onChunk({ chunk }) {
            if (chunk.type === 'tool-call') {
              toolCallReceived.resolve();
            }
          },
          onError: error => {
            onErrorCalls.push({ error });
          },
          onAbort: event => {
            onAbortCalls.push(event);
          },
          model: new MockLanguageModelV3({
            doStream: async () => ({
              stream: new ReadableStream({
                start(controller) {
                  streamCalls++;
                  pullCalls = 0;
                },
                pull(controller) {
                  if (streamCalls === 1) {
                    switch (pullCalls++) {
                      case 0:
                        controller.enqueue({
                          type: 'stream-start',
                          warnings: [],
                        });
                        break;
                      case 1:
                        controller.enqueue({
                          type: 'tool-call',
                          toolCallId: 'call-1',
                          toolName: 'tool1',
                          input: `{ "value": "value" }`,
                        });
                        break;
                      case 2:
                        controller.enqueue({
                          type: 'finish',
                          finishReason: {
                            unified: 'tool-calls',
                            raw: undefined,
                          },
                          usage: testUsage,
                        });
                        controller.close();
                        break;
                    }
                  } else
                    switch (pullCalls++) {
                      case 0:
                        controller.enqueue({
                          type: 'stream-start',
                          warnings: [],
                        });
                        break;
                      case 1:
                        controller.enqueue({
                          type: 'text-start',
                          id: '1',
                        });
                        break;
                      case 2:
                        controller.enqueue({
                          type: 'text-delta',
                          id: '1',
                          delta: 'Hello',
                        });
                        break;
                      case 3:
                        controller.enqueue({
                          type: 'text-end',
                          id: '1',
                        });
                        controller.enqueue({
                          type: 'finish',
                          finishReason: {
                            unified: 'tool-calls',
                            raw: undefined,
                          },
                          usage: testUsage,
                        });
                        controller.close();
                        break;
                    }
                },
              }),
            }),
          }),
          tools: {
            tool1: {
              inputSchema: z.object({ value: z.string() }),
              execute: async () => {
                // Wait for the tool call to reach the output before aborting.
                await toolCallReceived.promise;
                abortController.abort();
                return 'result1';
              },
            },
          },
          stopWhen: stepCountIs(3),
        });
      });

      it('should not call onError for abort errors', async () => {
        await result.consumeStream();
        expect(onErrorCalls).toMatchInlineSnapshot(`[]`);
      });

      it('should call onAbort when the abort signal is triggered during tool call', async () => {
        await result.consumeStream();
        expect(onAbortCalls).toMatchInlineSnapshot(`
          [
            {
              "steps": [],
            },
          ]
        `);
      });

      it('should end full stream with abort part', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              {
                "reason": "This operation was aborted",
                "type": "abort",
              },
            ]
          `);
      });
    });
  });

  describe('context', () => {
    it('should send context to tool execution', async () => {
      let recordedContext: unknown | undefined;

      const result = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            {
              type: 'tool-input-start',
              id: 'call-1',
              toolName: 'web_search',
              providerExecuted: true,
            },
            {
              type: 'tool-input-delta',
              id: 'call-1',
              delta: '{ "value": "value" }',
            },
            {
              type: 'tool-input-end',
              id: 'call-1',
            },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 't1',
              input: `{ "value": "value" }`,
            },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools: {
          t1: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }, { experimental_context }) => {
              recordedContext = experimental_context;
              return { value: 'test-result' };
            },
          }),
        },
        experimental_context: {
          context: 'test',
        },
        prompt: 'test-input',
      });

      await result.consumeStream();

      // tool should be executed by client
      expect(recordedContext).toStrictEqual({
        context: 'test',
      });
    });

    it('should pass experimental_context to prepareStep', async () => {
      let capturedContext: unknown;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
            response: {},
          }),
        }),
        experimental_context: { myData: 'test-value' },
        prepareStep: async ({ experimental_context }) => {
          capturedContext = experimental_context;
          return undefined;
        },
        prompt: 'test',
      });

      await result.consumeStream();
      expect(capturedContext).toEqual({ myData: 'test-value' });
    });

    it('should send context in onFinish callback', async () => {
      let recordedContext: unknown | undefined;

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'Hello, ' },
              { type: 'text-delta', id: '1', delta: 'world!' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
        }),
        experimental_context: {
          context: 'test',
        },
        prompt: 'test-input',
        onFinish: ({ experimental_context }) => {
          recordedContext = experimental_context;
        },
      });

      await result.consumeStream();

      expect(recordedContext).toStrictEqual({
        context: 'test',
      });
    });
  });

  describe('invalid tool calls', () => {
    describe('single invalid tool call', () => {
      let result: StreamTextResult<any, any>;

      beforeEach(async () => {
        result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-input-start',
                id: 'call-1',
                toolName: 'cityAttractions',
              },
              {
                type: 'tool-input-delta',
                id: 'call-1',
                delta: `{ "cities": "San Francisco" }`,
              },
              {
                type: 'tool-input-end',
                id: 'call-1',
              },
              {
                type: 'tool-call',
                toolCallType: 'function',
                toolCallId: 'call-1',
                toolName: 'cityAttractions',
                // wrong tool call arguments (city vs cities):
                input: `{ "cities": "San Francisco" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'test-input',
          _internal: {
            generateId: mockId(),
          },
          tools: {
            cityAttractions: tool({
              inputSchema: z.object({ city: z.string() }),
            }),
          },
        });
      });

      it('should add tool call and result error parts to the content', async () => {
        expect(await result.content).toMatchInlineSnapshot(`
          [
            {
              "dynamic": true,
              "error": [AI_InvalidToolInputError: Invalid input for tool cityAttractions: Type validation failed: Value: {"cities":"San Francisco"}.
          Error message: [
            {
              "expected": "string",
              "code": "invalid_type",
              "path": [
                "city"
              ],
              "message": "Invalid input: expected string, received undefined"
            }
          ]],
              "input": {
                "cities": "San Francisco",
              },
              "invalid": true,
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "cityAttractions",
              "type": "tool-call",
            },
            {
              "dynamic": true,
              "error": "Invalid input for tool cityAttractions: Type validation failed: Value: {"cities":"San Francisco"}.
          Error message: [
            {
              "expected": "string",
              "code": "invalid_type",
              "path": [
                "city"
              ],
              "message": "Invalid input: expected string, received undefined"
            }
          ]",
              "input": {
                "cities": "San Francisco",
              },
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "cityAttractions",
              "type": "tool-error",
            },
          ]
        `);
      });

      it('should add tool call and result error parts to the full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "dynamic": false,
                "id": "call-1",
                "title": undefined,
                "toolName": "cityAttractions",
                "type": "tool-input-start",
              },
              {
                "delta": "{ "cities": "San Francisco" }",
                "id": "call-1",
                "type": "tool-input-delta",
              },
              {
                "id": "call-1",
                "type": "tool-input-end",
              },
              {
                "dynamic": true,
                "error": [AI_InvalidToolInputError: Invalid input for tool cityAttractions: Type validation failed: Value: {"cities":"San Francisco"}.
            Error message: [
              {
                "expected": "string",
                "code": "invalid_type",
                "path": [
                  "city"
                ],
                "message": "Invalid input: expected string, received undefined"
              }
            ]],
                "input": {
                  "cities": "San Francisco",
                },
                "invalid": true,
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-call",
              },
              {
                "dynamic": true,
                "error": "Invalid input for tool cityAttractions: Type validation failed: Value: {"cities":"San Francisco"}.
            Error message: [
              {
                "expected": "string",
                "code": "invalid_type",
                "path": [
                  "city"
                ],
                "message": "Invalid input: expected string, received undefined"
              }
            ]",
                "input": {
                  "cities": "San Francisco",
                },
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-error",
              },
              {
                "finishReason": "stop",
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "stop",
                "rawFinishReason": "stop",
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should add tool call and result error parts to the ui message stream', async () => {
        expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-input-start",
              },
              {
                "inputTextDelta": "{ "cities": "San Francisco" }",
                "toolCallId": "call-1",
                "type": "tool-input-delta",
              },
              {
                "errorText": "Invalid input for tool cityAttractions: Type validation failed: Value: {"cities":"San Francisco"}.
            Error message: [
              {
                "expected": "string",
                "code": "invalid_type",
                "path": [
                  "city"
                ],
                "message": "Invalid input: expected string, received undefined"
              }
            ]",
                "input": {
                  "cities": "San Francisco",
                },
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-input-error",
              },
              {
                "errorText": "Invalid input for tool cityAttractions: Type validation failed: Value: {"cities":"San Francisco"}.
            Error message: [
              {
                "expected": "string",
                "code": "invalid_type",
                "path": [
                  "city"
                ],
                "message": "Invalid input: expected string, received undefined"
              }
            ]",
                "toolCallId": "call-1",
                "type": "tool-output-error",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "stop",
                "type": "finish",
              },
            ]
          `);
      });
    });
  });

  describe('tools with preliminary results', () => {
    describe('single tool with preliminary results', () => {
      let result: StreamTextResult<any, any>;

      beforeEach(async () => {
        result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallType: 'function',
                toolCallId: 'call-1',
                toolName: 'cityAttractions',
                input: `{ "city": "San Francisco" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'test-input',
          _internal: {
            generateId: mockId(),
          },
          tools: {
            cityAttractions: tool({
              inputSchema: z.object({ city: z.string() }),
              async *execute({ city }) {
                yield {
                  status: 'loading',
                  text: `Getting weather for ${city}`,
                };

                yield {
                  status: 'success',
                  text: `The weather in ${city} is 72°F`,
                  temperature: 72,
                };
              },
            }),
          },
        });
      });

      it('should include preliminary tool results in full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "input": {
                  "city": "San Francisco",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-call",
              },
              {
                "input": {
                  "city": "San Francisco",
                },
                "output": {
                  "status": "loading",
                  "text": "Getting weather for San Francisco",
                },
                "preliminary": true,
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-result",
              },
              {
                "input": {
                  "city": "San Francisco",
                },
                "output": {
                  "status": "success",
                  "temperature": 72,
                  "text": "The weather in San Francisco is 72°F",
                },
                "preliminary": true,
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-result",
              },
              {
                "dynamic": false,
                "input": {
                  "city": "San Francisco",
                },
                "output": {
                  "status": "success",
                  "temperature": 72,
                  "text": "The weather in San Francisco is 72°F",
                },
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-result",
              },
              {
                "finishReason": "stop",
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "stop",
                "rawFinishReason": "stop",
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should include preliminary tool results in ui message stream', async () => {
        expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "input": {
                  "city": "San Francisco",
                },
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-input-available",
              },
              {
                "output": {
                  "status": "loading",
                  "text": "Getting weather for San Francisco",
                },
                "preliminary": true,
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "output": {
                  "status": "success",
                  "temperature": 72,
                  "text": "The weather in San Francisco is 72°F",
                },
                "preliminary": true,
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "output": {
                  "status": "success",
                  "temperature": 72,
                  "text": "The weather in San Francisco is 72°F",
                },
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "stop",
                "type": "finish",
              },
            ]
          `);
      });

      it('should only include final tool result in content', async () => {
        expect(await result.content).toMatchInlineSnapshot(`
          [
            {
              "input": {
                "city": "San Francisco",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "cityAttractions",
              "type": "tool-call",
            },
            {
              "dynamic": false,
              "input": {
                "city": "San Francisco",
              },
              "output": {
                "status": "success",
                "temperature": 72,
                "text": "The weather in San Francisco is 72°F",
              },
              "toolCallId": "call-1",
              "toolName": "cityAttractions",
              "type": "tool-result",
            },
          ]
        `);
      });

      it('should only include final tool result in step content', async () => {
        expect(await result.steps).toMatchInlineSnapshot(`
          [
            DefaultStepResult {
              "content": [
                {
                  "input": {
                    "city": "San Francisco",
                  },
                  "providerExecuted": undefined,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "call-1",
                  "toolName": "cityAttractions",
                  "type": "tool-call",
                },
                {
                  "dynamic": false,
                  "input": {
                    "city": "San Francisco",
                  },
                  "output": {
                    "status": "success",
                    "temperature": 72,
                    "text": "The weather in San Francisco is 72°F",
                  },
                  "toolCallId": "call-1",
                  "toolName": "cityAttractions",
                  "type": "tool-result",
                },
              ],
              "experimental_context": undefined,
              "finishReason": "stop",
              "functionId": undefined,
              "metadata": undefined,
              "model": {
                "modelId": "mock-model-id",
                "provider": "mock-provider",
              },
              "providerMetadata": undefined,
              "rawFinishReason": "stop",
              "request": {},
              "response": {
                "headers": undefined,
                "id": "id-0",
                "messages": [
                  {
                    "content": [
                      {
                        "input": {
                          "city": "San Francisco",
                        },
                        "providerExecuted": undefined,
                        "providerOptions": undefined,
                        "toolCallId": "call-1",
                        "toolName": "cityAttractions",
                        "type": "tool-call",
                      },
                    ],
                    "role": "assistant",
                  },
                  {
                    "content": [
                      {
                        "output": {
                          "type": "json",
                          "value": {
                            "status": "success",
                            "temperature": 72,
                            "text": "The weather in San Francisco is 72°F",
                          },
                        },
                        "toolCallId": "call-1",
                        "toolName": "cityAttractions",
                        "type": "tool-result",
                      },
                    ],
                    "role": "tool",
                  },
                ],
                "modelId": "mock-model-id",
                "timestamp": 1970-01-01T00:00:00.000Z,
              },
              "stepNumber": 0,
              "usage": {
                "cachedInputTokens": undefined,
                "inputTokenDetails": {
                  "cacheReadTokens": undefined,
                  "cacheWriteTokens": undefined,
                  "noCacheTokens": 3,
                },
                "inputTokens": 3,
                "outputTokenDetails": {
                  "reasoningTokens": undefined,
                  "textTokens": 10,
                },
                "outputTokens": 10,
                "raw": undefined,
                "reasoningTokens": undefined,
                "totalTokens": 13,
              },
              "warnings": [],
            },
          ]
        `);
      });
    });
  });

  describe('provider-executed dynamic tools', () => {
    describe('single provider-executed dynamic tool with input streaming', () => {
      let result: StreamTextResult<any, any>;

      beforeEach(async () => {
        result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-input-start',
                id: 'call-1',
                toolName: 'cityAttractions',
                providerExecuted: true,
                dynamic: true,
                providerMetadata: {
                  anthropic: {
                    serverName: 'echo',
                  },
                },
              },
              {
                type: 'tool-input-delta',
                id: 'call-1',
                delta: `{ "city": "San Francisco" }`,
              },
              {
                type: 'tool-input-end',
                id: 'call-1',
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'cityAttractions',
                input: `{ "city": "San Francisco" }`,
                providerExecuted: true,
                dynamic: true,
                providerMetadata: {
                  anthropic: {
                    serverName: 'echo',
                  },
                },
              },
              {
                type: 'tool-result',
                toolCallId: 'call-1',
                toolName: 'cityAttractions',
                input: `{ "city": "San Francisco" }`,
                result: {
                  status: 'success',
                  text: 'The weather in San Francisco is 72°F',
                },
                providerExecuted: true,
                dynamic: true,
                providerMetadata: {
                  anthropic: {
                    serverName: 'echo',
                  },
                },
              },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'test-input',
          _internal: {
            generateId: mockId(),
          },
        });
      });

      it('should set dynamic and providerExecuted in full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "dynamic": true,
                "id": "call-1",
                "providerExecuted": true,
                "providerMetadata": {
                  "anthropic": {
                    "serverName": "echo",
                  },
                },
                "title": undefined,
                "toolName": "cityAttractions",
                "type": "tool-input-start",
              },
              {
                "delta": "{ "city": "San Francisco" }",
                "id": "call-1",
                "type": "tool-input-delta",
              },
              {
                "id": "call-1",
                "type": "tool-input-end",
              },
              {
                "dynamic": true,
                "input": {
                  "city": "San Francisco",
                },
                "providerExecuted": true,
                "providerMetadata": {
                  "anthropic": {
                    "serverName": "echo",
                  },
                },
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-call",
              },
              {
                "dynamic": true,
                "input": {
                  "city": "San Francisco",
                },
                "output": {
                  "status": "success",
                  "text": "The weather in San Francisco is 72°F",
                },
                "providerExecuted": true,
                "providerMetadata": {
                  "anthropic": {
                    "serverName": "echo",
                  },
                },
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-result",
              },
              {
                "finishReason": "stop",
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "stop",
                "rawFinishReason": "stop",
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should set dynamic and providerExecuted in ui message stream', async () => {
        expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "dynamic": true,
                "providerExecuted": true,
                "providerMetadata": {
                  "anthropic": {
                    "serverName": "echo",
                  },
                },
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-input-start",
              },
              {
                "inputTextDelta": "{ "city": "San Francisco" }",
                "toolCallId": "call-1",
                "type": "tool-input-delta",
              },
              {
                "dynamic": true,
                "input": {
                  "city": "San Francisco",
                },
                "providerExecuted": true,
                "providerMetadata": {
                  "anthropic": {
                    "serverName": "echo",
                  },
                },
                "toolCallId": "call-1",
                "toolName": "cityAttractions",
                "type": "tool-input-available",
              },
              {
                "dynamic": true,
                "output": {
                  "status": "success",
                  "text": "The weather in San Francisco is 72°F",
                },
                "providerExecuted": true,
                "providerMetadata": {
                  "anthropic": {
                    "serverName": "echo",
                  },
                },
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "stop",
                "type": "finish",
              },
            ]
          `);
      });

      it('should set dynamic and providerExecuted in content', async () => {
        expect(await result.content).toMatchInlineSnapshot(`
          [
            {
              "dynamic": true,
              "input": {
                "city": "San Francisco",
              },
              "providerExecuted": true,
              "providerMetadata": {
                "anthropic": {
                  "serverName": "echo",
                },
              },
              "toolCallId": "call-1",
              "toolName": "cityAttractions",
              "type": "tool-call",
            },
            {
              "dynamic": true,
              "input": {
                "city": "San Francisco",
              },
              "output": {
                "status": "success",
                "text": "The weather in San Francisco is 72°F",
              },
              "providerExecuted": true,
              "providerMetadata": {
                "anthropic": {
                  "serverName": "echo",
                },
              },
              "toolCallId": "call-1",
              "toolName": "cityAttractions",
              "type": "tool-result",
            },
          ]
        `);
      });
    });
  });

  describe('programmatic tool calling', () => {
    describe('5 steps: code_execution triggers client tool across multiple turns (dice game fixture)', () => {
      let result: StreamTextResult<any, any>;
      let onFinishResult: Parameters<StreamTextOnFinishCallback<any>>[0];
      let onStepFinishResults: StepResult<any>[];
      let doStreamCalls: Array<LanguageModelV3CallOptions>;
      let prepareStepCalls: Array<{
        modelId: string;
        stepNumber: number;
        steps: Array<StepResult<any>>;
        messages: Array<ModelMessage>;
      }>;
      let rollDieExecutions: Array<{ player: string }>;

      // Fixture-based tool call IDs (from anthropic-programmatic-tool-calling.1.chunks.txt)
      const CODE_EXEC_ID = 'srvtoolu_01MzSrFWsmzBdcoQkGWLyRjK';
      const CONTAINER_ID = 'container_011CWHPPTDTn1XufeRB9uHeH';

      beforeEach(async () => {
        onFinishResult = undefined as any;
        onStepFinishResults = [];
        doStreamCalls = [];
        prepareStepCalls = [];
        rollDieExecutions = [];

        let responseCount = 0;

        result = streamText({
          model: new MockLanguageModelV3({
            doStream: async options => {
              doStreamCalls.push(options);

              switch (responseCount++) {
                case 0:
                  // Step 1: text + server_tool_use (code_execution) + rollDie call
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'msg_01ERcBqAvLTHWQDk9c9qJLWC',
                        modelId: 'claude-sonnet-4-5-20250929',
                        timestamp: new Date(0),
                      },
                      { type: 'text-start', id: '1' },
                      {
                        type: 'text-delta',
                        id: '1',
                        delta:
                          "I'll help you simulate this game between two players where one is using a loaded die.",
                      },
                      { type: 'text-end', id: '1' },
                      {
                        type: 'tool-call',
                        toolCallId: CODE_EXEC_ID,
                        toolName: 'code_execution',
                        input: `{"type":"programmatic-tool-call","code":"game_loop()"}`,
                        providerExecuted: true,
                      },
                      {
                        type: 'tool-call',
                        toolCallId: 'toolu_019jKkXz4jAdwHweHBw92CVY',
                        toolName: 'rollDie',
                        input: `{ "player": "player1" }`,
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'tool-calls', raw: undefined },
                        usage: {
                          inputTokens: {
                            total: 3369,
                            noCache: 3369,
                            cacheRead: undefined,
                            cacheWrite: undefined,
                          },
                          outputTokens: {
                            total: 725,
                            text: 725,
                            reasoning: undefined,
                          },
                        },
                        providerMetadata: {
                          anthropic: {
                            container: { id: CONTAINER_ID },
                          },
                        },
                      },
                    ]),
                    response: { headers: { call: '1' } },
                  };

                case 1:
                  // Step 2: rollDie call (player2)
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'msg_01KSVw3xmXbMNJPNMt46BC5W',
                        modelId: 'claude-sonnet-4-5-20250929',
                        timestamp: new Date(1000),
                      },
                      {
                        type: 'tool-call',
                        toolCallId: 'toolu_015dGLMbwBKv1ZRQr6KdJzeH',
                        toolName: 'rollDie',
                        input: `{ "player": "player2" }`,
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'tool-calls', raw: undefined },
                        usage: {
                          inputTokens: {
                            total: 0,
                            noCache: 0,
                            cacheRead: undefined,
                            cacheWrite: undefined,
                          },
                          outputTokens: {
                            total: 0,
                            text: 0,
                            reasoning: undefined,
                          },
                        },
                        providerMetadata: {
                          anthropic: {
                            container: { id: CONTAINER_ID },
                          },
                        },
                      },
                    ]),
                    response: { headers: { call: '2' } },
                  };

                case 2:
                  // Step 3: rollDie calls (round 2)
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'msg_016fLapHzDx8DG2SUcsGKyPA',
                        modelId: 'claude-sonnet-4-5-20250929',
                        timestamp: new Date(2000),
                      },
                      {
                        type: 'tool-call',
                        toolCallId: 'toolu_01YYqBNq5mk1wMtv3PAqY44m',
                        toolName: 'rollDie',
                        input: `{ "player": "player1" }`,
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'tool-calls', raw: undefined },
                        usage: {
                          inputTokens: {
                            total: 0,
                            noCache: 0,
                            cacheRead: undefined,
                            cacheWrite: undefined,
                          },
                          outputTokens: {
                            total: 0,
                            text: 0,
                            reasoning: undefined,
                          },
                        },
                        providerMetadata: {
                          anthropic: {
                            container: { id: CONTAINER_ID },
                          },
                        },
                      },
                    ]),
                    response: { headers: { call: '3' } },
                  };

                case 3:
                  // Step 4: more rollDie calls
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'msg_01MQHz6AzmwmZoTry5nk5EQC',
                        modelId: 'claude-sonnet-4-5-20250929',
                        timestamp: new Date(3000),
                      },
                      {
                        type: 'tool-call',
                        toolCallId: 'toolu_018WxjDkQG8h7i63poySGT2x',
                        toolName: 'rollDie',
                        input: `{ "player": "player2" }`,
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'tool-calls', raw: undefined },
                        usage: {
                          inputTokens: {
                            total: 0,
                            noCache: 0,
                            cacheRead: undefined,
                            cacheWrite: undefined,
                          },
                          outputTokens: {
                            total: 0,
                            text: 0,
                            reasoning: undefined,
                          },
                        },
                        providerMetadata: {
                          anthropic: {
                            container: { id: CONTAINER_ID },
                          },
                        },
                      },
                    ]),
                    response: { headers: { call: '4' } },
                  };

                case 4:
                  // Step 5: code_execution_tool_result + final text
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'msg_01CfmDducyrt61n4Q7QS8VFK',
                        modelId: 'claude-sonnet-4-5-20250929',
                        timestamp: new Date(4000),
                      },
                      {
                        type: 'tool-result',
                        toolCallId: CODE_EXEC_ID,
                        toolName: 'code_execution',
                        result: {
                          type: 'code_execution_result',
                          stdout:
                            '=== DICE GAME: First to 3 Wins ===\n\n--- Round 1 ---\nPlayer 1 rolls: 5\nPlayer 2 rolls: 6\nPlayer 2 wins this round!\nScore: Player 1 = 0, Player 2 = 1\n\n--- Round 2 ---\nPlayer 1 rolls: 4\nPlayer 2 rolls: 6\nPlayer 2 wins this round!\nScore: Player 1 = 0, Player 2 = 2\n\n--- Round 3 ---\nPlayer 1 rolls: 5\nPlayer 2 rolls: 2\nPlayer 1 wins this round!\nScore: Player 1 = 1, Player 2 = 2\n\n--- Round 4 ---\nPlayer 1 rolls: 6\nPlayer 2 rolls: 6\nDraw! No one gets a point.\nScore: Player 1 = 1, Player 2 = 2\n\n--- Round 5 ---\nPlayer 1 rolls: 3\nPlayer 2 rolls: 2\nPlayer 1 wins this round!\nScore: Player 1 = 2, Player 2 = 2\n\n--- Round 6 ---\nPlayer 1 rolls: 6\nPlayer 2 rolls: 6\nDraw! No one gets a point.\nScore: Player 1 = 2, Player 2 = 2\n\n--- Round 7 ---\nPlayer 1 rolls: 2\nPlayer 2 rolls: 3\nPlayer 2 wins this round!\nScore: Player 1 = 2, Player 2 = 3\n\n========================================\n🏆 GAME OVER: Player 2 wins the game! (3-2)\n========================================\n\n📊 Analysis:\nTotal rounds played: 7\nPlayer 2 had better results - likely using the loaded die! 🎲\n',
                          stderr: '',
                          return_code: 0,
                          content: [],
                        },
                        providerExecuted: true,
                      },
                      { type: 'text-start', id: '2' },
                      {
                        type: 'text-delta',
                        id: '2',
                        delta:
                          '## Game Results\n\n**Player 2 wins the game 3-2!** 🏆\n\nThe game lasted 7 rounds with the following breakdown:\n- **Player 1**: 2 round wins\n- **Player 2**: 3 round wins\n- **Draws**: 2 rounds (both rolling 6)\n\nBased on the results, **Player 2 appears to be the one using the loaded die**.',
                      },
                      { type: 'text-end', id: '2' },
                      {
                        type: 'finish',
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: {
                          inputTokens: {
                            total: 4551,
                            noCache: 4551,
                            cacheRead: undefined,
                            cacheWrite: undefined,
                          },
                          outputTokens: {
                            total: 197,
                            text: 197,
                            reasoning: undefined,
                          },
                        },
                      },
                    ]),
                    response: { headers: { call: '5' } },
                  };

                default:
                  throw new Error(
                    `Unexpected response count: ${responseCount}`,
                  );
              }
            },
          }),
          tools: {
            code_execution: {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              inputSchema: z.object({ code: z.string() }),
              outputSchema: z.object({
                stdout: z.string(),
                stderr: z.string(),
              }),
              args: {},
              supportsDeferredResults: true,
            },
            rollDie: tool({
              description: 'Roll a die and return the result.',
              inputSchema: z.object({
                player: z.enum(['player1', 'player2']),
              }),
              execute: async ({ player }) => {
                rollDieExecutions.push({ player });
                return player === 'player1' ? 6 : 3;
              },
              providerOptions: {
                anthropic: {
                  allowedCallers: ['code_execution_20250825'],
                },
              },
            }),
          },
          prompt: 'Play a dice game between two players.',
          stopWhen: stepCountIs(10),
          onFinish: async event => {
            onFinishResult = event as unknown as typeof onFinishResult;
          },
          onStepFinish: async event => {
            onStepFinishResults.push(event);
          },
          prepareStep: async ({ model, stepNumber, steps, messages }) => {
            prepareStepCalls.push({
              modelId: typeof model === 'string' ? model : model.modelId,
              stepNumber,
              steps: [...steps],
              messages: [...messages],
            });

            // Forward container ID from previous step (simulating forwardAnthropicContainerIdFromLastStep)
            if (stepNumber > 0 && steps.length > 0) {
              const lastStep = steps[steps.length - 1];
              const containerId = (
                lastStep.providerMetadata?.anthropic as
                  | { container?: { id?: string } }
                  | undefined
              )?.container?.id;

              if (containerId) {
                return {
                  providerOptions: {
                    anthropic: {
                      container: { id: containerId },
                    },
                  },
                };
              }
            }
            return undefined;
          },
        });
      });

      describe('step inputs', () => {
        it('should send correct prompt in step 1', async () => {
          await result.consumeStream();
          expect(doStreamCalls[0].prompt).toMatchInlineSnapshot(`
            [
              {
                "content": [
                  {
                    "text": "Play a dice game between two players.",
                    "type": "text",
                  },
                ],
                "providerOptions": undefined,
                "role": "user",
              },
            ]
          `);
        });

        it('should send correct tools in step 1', async () => {
          await result.consumeStream();
          expect(doStreamCalls[0].tools).toMatchInlineSnapshot(`
            [
              {
                "args": {},
                "id": "anthropic.code_execution_20250825",
                "name": "code_execution",
                "type": "provider",
              },
              {
                "description": "Roll a die and return the result.",
                "inputSchema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "player": {
                      "enum": [
                        "player1",
                        "player2",
                      ],
                      "type": "string",
                    },
                  },
                  "required": [
                    "player",
                  ],
                  "type": "object",
                },
                "name": "rollDie",
                "providerOptions": {
                  "anthropic": {
                    "allowedCallers": [
                      "code_execution_20250825",
                    ],
                  },
                },
                "type": "function",
              },
            ]
          `);
        });

        it('should include assistant messages and tool results in step 2 prompt', async () => {
          await result.consumeStream();
          expect(doStreamCalls[1].prompt).toMatchInlineSnapshot(`
            [
              {
                "content": [
                  {
                    "text": "Play a dice game between two players.",
                    "type": "text",
                  },
                ],
                "providerOptions": undefined,
                "role": "user",
              },
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "I'll help you simulate this game between two players where one is using a loaded die.",
                    "type": "text",
                  },
                  {
                    "input": {
                      "code": "game_loop()",
                    },
                    "providerExecuted": true,
                    "providerOptions": undefined,
                    "toolCallId": "srvtoolu_01MzSrFWsmzBdcoQkGWLyRjK",
                    "toolName": "code_execution",
                    "type": "tool-call",
                  },
                  {
                    "input": {
                      "player": "player1",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "toolu_019jKkXz4jAdwHweHBw92CVY",
                    "toolName": "rollDie",
                    "type": "tool-call",
                  },
                ],
                "providerOptions": undefined,
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "output": {
                      "type": "json",
                      "value": 6,
                    },
                    "providerOptions": undefined,
                    "toolCallId": "toolu_019jKkXz4jAdwHweHBw92CVY",
                    "toolName": "rollDie",
                    "type": "tool-result",
                  },
                ],
                "providerOptions": undefined,
                "role": "tool",
              },
            ]
          `);
        });

        it('should include all previous messages in step 3 prompt (round 2)', async () => {
          await result.consumeStream();
          expect(doStreamCalls[2].prompt).toMatchInlineSnapshot(`
            [
              {
                "content": [
                  {
                    "text": "Play a dice game between two players.",
                    "type": "text",
                  },
                ],
                "providerOptions": undefined,
                "role": "user",
              },
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "I'll help you simulate this game between two players where one is using a loaded die.",
                    "type": "text",
                  },
                  {
                    "input": {
                      "code": "game_loop()",
                    },
                    "providerExecuted": true,
                    "providerOptions": undefined,
                    "toolCallId": "srvtoolu_01MzSrFWsmzBdcoQkGWLyRjK",
                    "toolName": "code_execution",
                    "type": "tool-call",
                  },
                  {
                    "input": {
                      "player": "player1",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "toolu_019jKkXz4jAdwHweHBw92CVY",
                    "toolName": "rollDie",
                    "type": "tool-call",
                  },
                ],
                "providerOptions": undefined,
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "output": {
                      "type": "json",
                      "value": 6,
                    },
                    "providerOptions": undefined,
                    "toolCallId": "toolu_019jKkXz4jAdwHweHBw92CVY",
                    "toolName": "rollDie",
                    "type": "tool-result",
                  },
                ],
                "providerOptions": undefined,
                "role": "tool",
              },
              {
                "content": [
                  {
                    "input": {
                      "player": "player2",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "toolu_015dGLMbwBKv1ZRQr6KdJzeH",
                    "toolName": "rollDie",
                    "type": "tool-call",
                  },
                ],
                "providerOptions": undefined,
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "output": {
                      "type": "json",
                      "value": 3,
                    },
                    "providerOptions": undefined,
                    "toolCallId": "toolu_015dGLMbwBKv1ZRQr6KdJzeH",
                    "toolName": "rollDie",
                    "type": "tool-result",
                  },
                ],
                "providerOptions": undefined,
                "role": "tool",
              },
            ]
          `);
        });

        it('should forward container ID via providerOptions in step 2', async () => {
          await result.consumeStream();
          expect(doStreamCalls[1].providerOptions).toMatchInlineSnapshot(`
            {
              "anthropic": {
                "container": {
                  "id": "container_011CWHPPTDTn1XufeRB9uHeH",
                },
              },
            }
          `);
        });

        it('should include all previous messages in step 5 prompt (final step)', async () => {
          await result.consumeStream();
          expect(doStreamCalls[4].prompt).toMatchSnapshot();
        });
      });

      describe('result.response.messages', () => {
        it('should contain all response messages from all steps', async () => {
          await result.consumeStream();
          expect((await result.response).messages).toMatchInlineSnapshot(`
            [
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "I'll help you simulate this game between two players where one is using a loaded die.",
                    "type": "text",
                  },
                  {
                    "input": {
                      "code": "game_loop()",
                    },
                    "providerExecuted": true,
                    "providerOptions": undefined,
                    "toolCallId": "srvtoolu_01MzSrFWsmzBdcoQkGWLyRjK",
                    "toolName": "code_execution",
                    "type": "tool-call",
                  },
                  {
                    "input": {
                      "player": "player1",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "toolu_019jKkXz4jAdwHweHBw92CVY",
                    "toolName": "rollDie",
                    "type": "tool-call",
                  },
                ],
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "output": {
                      "type": "json",
                      "value": 6,
                    },
                    "toolCallId": "toolu_019jKkXz4jAdwHweHBw92CVY",
                    "toolName": "rollDie",
                    "type": "tool-result",
                  },
                ],
                "role": "tool",
              },
              {
                "content": [
                  {
                    "input": {
                      "player": "player2",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "toolu_015dGLMbwBKv1ZRQr6KdJzeH",
                    "toolName": "rollDie",
                    "type": "tool-call",
                  },
                ],
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "output": {
                      "type": "json",
                      "value": 3,
                    },
                    "toolCallId": "toolu_015dGLMbwBKv1ZRQr6KdJzeH",
                    "toolName": "rollDie",
                    "type": "tool-result",
                  },
                ],
                "role": "tool",
              },
              {
                "content": [
                  {
                    "input": {
                      "player": "player1",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "toolu_01YYqBNq5mk1wMtv3PAqY44m",
                    "toolName": "rollDie",
                    "type": "tool-call",
                  },
                ],
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "output": {
                      "type": "json",
                      "value": 6,
                    },
                    "toolCallId": "toolu_01YYqBNq5mk1wMtv3PAqY44m",
                    "toolName": "rollDie",
                    "type": "tool-result",
                  },
                ],
                "role": "tool",
              },
              {
                "content": [
                  {
                    "input": {
                      "player": "player2",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "toolu_018WxjDkQG8h7i63poySGT2x",
                    "toolName": "rollDie",
                    "type": "tool-call",
                  },
                ],
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "output": {
                      "type": "json",
                      "value": 3,
                    },
                    "toolCallId": "toolu_018WxjDkQG8h7i63poySGT2x",
                    "toolName": "rollDie",
                    "type": "tool-result",
                  },
                ],
                "role": "tool",
              },
              {
                "content": [
                  {
                    "output": {
                      "type": "json",
                      "value": {
                        "content": [],
                        "return_code": 0,
                        "stderr": "",
                        "stdout": "=== DICE GAME: First to 3 Wins ===

            --- Round 1 ---
            Player 1 rolls: 5
            Player 2 rolls: 6
            Player 2 wins this round!
            Score: Player 1 = 0, Player 2 = 1

            --- Round 2 ---
            Player 1 rolls: 4
            Player 2 rolls: 6
            Player 2 wins this round!
            Score: Player 1 = 0, Player 2 = 2

            --- Round 3 ---
            Player 1 rolls: 5
            Player 2 rolls: 2
            Player 1 wins this round!
            Score: Player 1 = 1, Player 2 = 2

            --- Round 4 ---
            Player 1 rolls: 6
            Player 2 rolls: 6
            Draw! No one gets a point.
            Score: Player 1 = 1, Player 2 = 2

            --- Round 5 ---
            Player 1 rolls: 3
            Player 2 rolls: 2
            Player 1 wins this round!
            Score: Player 1 = 2, Player 2 = 2

            --- Round 6 ---
            Player 1 rolls: 6
            Player 2 rolls: 6
            Draw! No one gets a point.
            Score: Player 1 = 2, Player 2 = 2

            --- Round 7 ---
            Player 1 rolls: 2
            Player 2 rolls: 3
            Player 2 wins this round!
            Score: Player 1 = 2, Player 2 = 3

            ========================================
            🏆 GAME OVER: Player 2 wins the game! (3-2)
            ========================================

            📊 Analysis:
            Total rounds played: 7
            Player 2 had better results - likely using the loaded die! 🎲
            ",
                        "type": "code_execution_result",
                      },
                    },
                    "providerOptions": undefined,
                    "toolCallId": "srvtoolu_01MzSrFWsmzBdcoQkGWLyRjK",
                    "toolName": "code_execution",
                    "type": "tool-result",
                  },
                  {
                    "providerOptions": undefined,
                    "text": "## Game Results

            **Player 2 wins the game 3-2!** 🏆

            The game lasted 7 rounds with the following breakdown:
            - **Player 1**: 2 round wins
            - **Player 2**: 3 round wins
            - **Draws**: 2 rounds (both rolling 6)

            Based on the results, **Player 2 appears to be the one using the loaded die**.",
                    "type": "text",
                  },
                ],
                "role": "assistant",
              },
            ]
          `);
        });
      });

      describe('result.toolCalls and result.toolResults', () => {
        it('should return empty toolCalls from final step (no tool calls in step 3)', async () => {
          expect(await result.toolCalls).toMatchInlineSnapshot(`[]`);
        });

        it('should return deferred tool results from final step', async () => {
          expect(await result.toolResults).toMatchInlineSnapshot(`
            [
              {
                "dynamic": undefined,
                "input": undefined,
                "output": {
                  "content": [],
                  "return_code": 0,
                  "stderr": "",
                  "stdout": "=== DICE GAME: First to 3 Wins ===

            --- Round 1 ---
            Player 1 rolls: 5
            Player 2 rolls: 6
            Player 2 wins this round!
            Score: Player 1 = 0, Player 2 = 1

            --- Round 2 ---
            Player 1 rolls: 4
            Player 2 rolls: 6
            Player 2 wins this round!
            Score: Player 1 = 0, Player 2 = 2

            --- Round 3 ---
            Player 1 rolls: 5
            Player 2 rolls: 2
            Player 1 wins this round!
            Score: Player 1 = 1, Player 2 = 2

            --- Round 4 ---
            Player 1 rolls: 6
            Player 2 rolls: 6
            Draw! No one gets a point.
            Score: Player 1 = 1, Player 2 = 2

            --- Round 5 ---
            Player 1 rolls: 3
            Player 2 rolls: 2
            Player 1 wins this round!
            Score: Player 1 = 2, Player 2 = 2

            --- Round 6 ---
            Player 1 rolls: 6
            Player 2 rolls: 6
            Draw! No one gets a point.
            Score: Player 1 = 2, Player 2 = 2

            --- Round 7 ---
            Player 1 rolls: 2
            Player 2 rolls: 3
            Player 2 wins this round!
            Score: Player 1 = 2, Player 2 = 3

            ========================================
            🏆 GAME OVER: Player 2 wins the game! (3-2)
            ========================================

            📊 Analysis:
            Total rounds played: 7
            Player 2 had better results - likely using the loaded die! 🎲
            ",
                  "type": "code_execution_result",
                },
                "providerExecuted": true,
                "toolCallId": "srvtoolu_01MzSrFWsmzBdcoQkGWLyRjK",
                "toolName": "code_execution",
                "type": "tool-result",
              },
            ]
          `);
        });
      });

      describe('tool execution', () => {
        it('should execute rollDie tool 4 times (twice per step for steps 1 and 2)', async () => {
          await result.consumeStream();
          expect(rollDieExecutions).toMatchInlineSnapshot(`
            [
              {
                "player": "player1",
              },
              {
                "player": "player2",
              },
              {
                "player": "player1",
              },
              {
                "player": "player2",
              },
            ]
          `);
        });
      });

      describe('result.steps', () => {
        it('should contain 5 steps', async () => {
          expect((await result.steps).length).toBe(5);
        });

        it('should have correct finishReason for each step', async () => {
          const steps = await result.steps;
          expect(steps[0].finishReason).toBe('tool-calls');
          expect(steps[1].finishReason).toBe('tool-calls');
          expect(steps[2].finishReason).toBe('tool-calls');
          expect(steps[3].finishReason).toBe('tool-calls');
          expect(steps[4].finishReason).toBe('stop');
        });
      });

      describe('result.text', () => {
        it('should return final text from last step', async () => {
          expect(await result.text).toContain('Game Results');
        });
      });

      describe('result.finishReason', () => {
        it('should return stop from final step', async () => {
          expect(await result.finishReason).toBe('stop');
        });
      });

      describe('result.totalUsage', () => {
        it('should sum token usage across all steps', async () => {
          await result.consumeStream();
          expect(await result.totalUsage).toMatchInlineSnapshot(`
            {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 7920,
              },
              "inputTokens": 7920,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 922,
              },
              "outputTokens": 922,
              "reasoningTokens": undefined,
              "totalTokens": 8842,
            }
          `);
        });
      });

      describe('prepareStep calls', () => {
        it('should call prepareStep for each step with correct stepNumber', async () => {
          await result.consumeStream();
          expect(prepareStepCalls.length).toBe(5);
          expect(prepareStepCalls[0].stepNumber).toBe(0);
          expect(prepareStepCalls[1].stepNumber).toBe(1);
          expect(prepareStepCalls[2].stepNumber).toBe(2);
          expect(prepareStepCalls[3].stepNumber).toBe(3);
          expect(prepareStepCalls[4].stepNumber).toBe(4);
        });

        it('should pass empty steps array for first prepareStep call', async () => {
          await result.consumeStream();
          expect(prepareStepCalls[0].steps.length).toBe(0);
        });

        it('should pass accumulated steps to subsequent prepareStep calls', async () => {
          await result.consumeStream();
          expect(prepareStepCalls[1].steps.length).toBe(1);
          expect(prepareStepCalls[2].steps.length).toBe(2);
          expect(prepareStepCalls[3].steps.length).toBe(3);
          expect(prepareStepCalls[4].steps.length).toBe(4);
        });

        it('should pass accumulated messages to prepareStep', async () => {
          await result.consumeStream();
          // Step 0: just the initial user message
          expect(prepareStepCalls[0].messages.length).toBe(1);

          // Step 1: user message + assistant message + tool message
          expect(prepareStepCalls[1].messages.length).toBe(3);

          // Step 2: user message + assistant + tool + assistant + tool
          expect(prepareStepCalls[2].messages.length).toBe(5);

          // Step 3: continued accumulation
          expect(prepareStepCalls[3].messages.length).toBe(7);

          // Step 4: continued accumulation
          expect(prepareStepCalls[4].messages.length).toBe(9);
        });
      });

      describe('onStepFinish callback', () => {
        it('should be called for each step', async () => {
          await result.consumeStream();
          expect(onStepFinishResults.length).toBe(5);
        });

        it('should contain correct finishReason for each step', async () => {
          await result.consumeStream();
          expect(onStepFinishResults[0].finishReason).toBe('tool-calls');
          expect(onStepFinishResults[1].finishReason).toBe('tool-calls');
          expect(onStepFinishResults[2].finishReason).toBe('tool-calls');
          expect(onStepFinishResults[3].finishReason).toBe('tool-calls');
          expect(onStepFinishResults[4].finishReason).toBe('stop');
        });

        it('should contain provider metadata with container ID for steps 1 and 2', async () => {
          await result.consumeStream();
          expect(onStepFinishResults[0].providerMetadata)
            .toMatchInlineSnapshot(`
              {
                "anthropic": {
                  "container": {
                    "id": "container_011CWHPPTDTn1XufeRB9uHeH",
                  },
                },
              }
            `);
          expect(onStepFinishResults[1].providerMetadata)
            .toMatchInlineSnapshot(`
              {
                "anthropic": {
                  "container": {
                    "id": "container_011CWHPPTDTn1XufeRB9uHeH",
                  },
                },
              }
            `);
        });
      });

      describe('onFinish callback', () => {
        it('should be called with correct text', async () => {
          await result.consumeStream();
          expect(onFinishResult.text).toContain('Game Results');
        });

        it('should be called with correct finishReason', async () => {
          await result.consumeStream();
          expect(onFinishResult.finishReason).toBe('stop');
        });

        it('should contain all steps', async () => {
          await result.consumeStream();
          expect(onFinishResult.steps.length).toBe(5);
        });

        it('should contain correct totalUsage', async () => {
          await result.consumeStream();
          expect(onFinishResult.totalUsage).toMatchInlineSnapshot(`
            {
              "cachedInputTokens": undefined,
              "inputTokenDetails": {
                "cacheReadTokens": undefined,
                "cacheWriteTokens": undefined,
                "noCacheTokens": 7920,
              },
              "inputTokens": 7920,
              "outputTokenDetails": {
                "reasoningTokens": undefined,
                "textTokens": 922,
              },
              "outputTokens": 922,
              "reasoningTokens": undefined,
              "totalTokens": 8842,
            }
          `);
        });

        it('should contain all response messages', async () => {
          await result.consumeStream();
          expect(onFinishResult.response.messages.length).toBe(9);
        });
      });

      describe('fullStream events', () => {
        it('should emit correct stream parts including tool calls and deferred results', async () => {
          expect(await convertAsyncIterableToArray(result.fullStream))
            .toMatchInlineSnapshot(`
              [
                {
                  "type": "start",
                },
                {
                  "request": {},
                  "type": "start-step",
                  "warnings": [],
                },
                {
                  "id": "1",
                  "type": "text-start",
                },
                {
                  "id": "1",
                  "providerMetadata": undefined,
                  "text": "I'll help you simulate this game between two players where one is using a loaded die.",
                  "type": "text-delta",
                },
                {
                  "id": "1",
                  "type": "text-end",
                },
                {
                  "input": {
                    "code": "game_loop()",
                  },
                  "providerExecuted": true,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "srvtoolu_01MzSrFWsmzBdcoQkGWLyRjK",
                  "toolName": "code_execution",
                  "type": "tool-call",
                },
                {
                  "input": {
                    "player": "player1",
                  },
                  "providerExecuted": undefined,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "toolu_019jKkXz4jAdwHweHBw92CVY",
                  "toolName": "rollDie",
                  "type": "tool-call",
                },
                {
                  "dynamic": false,
                  "input": {
                    "player": "player1",
                  },
                  "output": 6,
                  "toolCallId": "toolu_019jKkXz4jAdwHweHBw92CVY",
                  "toolName": "rollDie",
                  "type": "tool-result",
                },
                {
                  "finishReason": "tool-calls",
                  "providerMetadata": {
                    "anthropic": {
                      "container": {
                        "id": "container_011CWHPPTDTn1XufeRB9uHeH",
                      },
                    },
                  },
                  "rawFinishReason": undefined,
                  "response": {
                    "headers": {
                      "call": "1",
                    },
                    "id": "msg_01ERcBqAvLTHWQDk9c9qJLWC",
                    "modelId": "claude-sonnet-4-5-20250929",
                    "timestamp": 1970-01-01T00:00:00.000Z,
                  },
                  "type": "finish-step",
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 3369,
                    },
                    "inputTokens": 3369,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 725,
                    },
                    "outputTokens": 725,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 4094,
                  },
                },
                {
                  "request": {},
                  "type": "start-step",
                  "warnings": [],
                },
                {
                  "input": {
                    "player": "player2",
                  },
                  "providerExecuted": undefined,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "toolu_015dGLMbwBKv1ZRQr6KdJzeH",
                  "toolName": "rollDie",
                  "type": "tool-call",
                },
                {
                  "dynamic": false,
                  "input": {
                    "player": "player2",
                  },
                  "output": 3,
                  "toolCallId": "toolu_015dGLMbwBKv1ZRQr6KdJzeH",
                  "toolName": "rollDie",
                  "type": "tool-result",
                },
                {
                  "finishReason": "tool-calls",
                  "providerMetadata": {
                    "anthropic": {
                      "container": {
                        "id": "container_011CWHPPTDTn1XufeRB9uHeH",
                      },
                    },
                  },
                  "rawFinishReason": undefined,
                  "response": {
                    "headers": {
                      "call": "2",
                    },
                    "id": "msg_01KSVw3xmXbMNJPNMt46BC5W",
                    "modelId": "claude-sonnet-4-5-20250929",
                    "timestamp": 1970-01-01T00:00:01.000Z,
                  },
                  "type": "finish-step",
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 0,
                    },
                    "inputTokens": 0,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 0,
                    },
                    "outputTokens": 0,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 0,
                  },
                },
                {
                  "request": {},
                  "type": "start-step",
                  "warnings": [],
                },
                {
                  "input": {
                    "player": "player1",
                  },
                  "providerExecuted": undefined,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "toolu_01YYqBNq5mk1wMtv3PAqY44m",
                  "toolName": "rollDie",
                  "type": "tool-call",
                },
                {
                  "dynamic": false,
                  "input": {
                    "player": "player1",
                  },
                  "output": 6,
                  "toolCallId": "toolu_01YYqBNq5mk1wMtv3PAqY44m",
                  "toolName": "rollDie",
                  "type": "tool-result",
                },
                {
                  "finishReason": "tool-calls",
                  "providerMetadata": {
                    "anthropic": {
                      "container": {
                        "id": "container_011CWHPPTDTn1XufeRB9uHeH",
                      },
                    },
                  },
                  "rawFinishReason": undefined,
                  "response": {
                    "headers": {
                      "call": "3",
                    },
                    "id": "msg_016fLapHzDx8DG2SUcsGKyPA",
                    "modelId": "claude-sonnet-4-5-20250929",
                    "timestamp": 1970-01-01T00:00:02.000Z,
                  },
                  "type": "finish-step",
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 0,
                    },
                    "inputTokens": 0,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 0,
                    },
                    "outputTokens": 0,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 0,
                  },
                },
                {
                  "request": {},
                  "type": "start-step",
                  "warnings": [],
                },
                {
                  "input": {
                    "player": "player2",
                  },
                  "providerExecuted": undefined,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "toolu_018WxjDkQG8h7i63poySGT2x",
                  "toolName": "rollDie",
                  "type": "tool-call",
                },
                {
                  "dynamic": false,
                  "input": {
                    "player": "player2",
                  },
                  "output": 3,
                  "toolCallId": "toolu_018WxjDkQG8h7i63poySGT2x",
                  "toolName": "rollDie",
                  "type": "tool-result",
                },
                {
                  "finishReason": "tool-calls",
                  "providerMetadata": {
                    "anthropic": {
                      "container": {
                        "id": "container_011CWHPPTDTn1XufeRB9uHeH",
                      },
                    },
                  },
                  "rawFinishReason": undefined,
                  "response": {
                    "headers": {
                      "call": "4",
                    },
                    "id": "msg_01MQHz6AzmwmZoTry5nk5EQC",
                    "modelId": "claude-sonnet-4-5-20250929",
                    "timestamp": 1970-01-01T00:00:03.000Z,
                  },
                  "type": "finish-step",
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 0,
                    },
                    "inputTokens": 0,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 0,
                    },
                    "outputTokens": 0,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 0,
                  },
                },
                {
                  "request": {},
                  "type": "start-step",
                  "warnings": [],
                },
                {
                  "dynamic": undefined,
                  "input": undefined,
                  "output": {
                    "content": [],
                    "return_code": 0,
                    "stderr": "",
                    "stdout": "=== DICE GAME: First to 3 Wins ===

              --- Round 1 ---
              Player 1 rolls: 5
              Player 2 rolls: 6
              Player 2 wins this round!
              Score: Player 1 = 0, Player 2 = 1

              --- Round 2 ---
              Player 1 rolls: 4
              Player 2 rolls: 6
              Player 2 wins this round!
              Score: Player 1 = 0, Player 2 = 2

              --- Round 3 ---
              Player 1 rolls: 5
              Player 2 rolls: 2
              Player 1 wins this round!
              Score: Player 1 = 1, Player 2 = 2

              --- Round 4 ---
              Player 1 rolls: 6
              Player 2 rolls: 6
              Draw! No one gets a point.
              Score: Player 1 = 1, Player 2 = 2

              --- Round 5 ---
              Player 1 rolls: 3
              Player 2 rolls: 2
              Player 1 wins this round!
              Score: Player 1 = 2, Player 2 = 2

              --- Round 6 ---
              Player 1 rolls: 6
              Player 2 rolls: 6
              Draw! No one gets a point.
              Score: Player 1 = 2, Player 2 = 2

              --- Round 7 ---
              Player 1 rolls: 2
              Player 2 rolls: 3
              Player 2 wins this round!
              Score: Player 1 = 2, Player 2 = 3

              ========================================
              🏆 GAME OVER: Player 2 wins the game! (3-2)
              ========================================

              📊 Analysis:
              Total rounds played: 7
              Player 2 had better results - likely using the loaded die! 🎲
              ",
                    "type": "code_execution_result",
                  },
                  "providerExecuted": true,
                  "toolCallId": "srvtoolu_01MzSrFWsmzBdcoQkGWLyRjK",
                  "toolName": "code_execution",
                  "type": "tool-result",
                },
                {
                  "id": "2",
                  "type": "text-start",
                },
                {
                  "id": "2",
                  "providerMetadata": undefined,
                  "text": "## Game Results

              **Player 2 wins the game 3-2!** 🏆

              The game lasted 7 rounds with the following breakdown:
              - **Player 1**: 2 round wins
              - **Player 2**: 3 round wins
              - **Draws**: 2 rounds (both rolling 6)

              Based on the results, **Player 2 appears to be the one using the loaded die**.",
                  "type": "text-delta",
                },
                {
                  "id": "2",
                  "type": "text-end",
                },
                {
                  "finishReason": "stop",
                  "providerMetadata": undefined,
                  "rawFinishReason": "stop",
                  "response": {
                    "headers": {
                      "call": "5",
                    },
                    "id": "msg_01CfmDducyrt61n4Q7QS8VFK",
                    "modelId": "claude-sonnet-4-5-20250929",
                    "timestamp": 1970-01-01T00:00:04.000Z,
                  },
                  "type": "finish-step",
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 4551,
                    },
                    "inputTokens": 4551,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 197,
                    },
                    "outputTokens": 197,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 4748,
                  },
                },
                {
                  "finishReason": "stop",
                  "rawFinishReason": "stop",
                  "totalUsage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 7920,
                    },
                    "inputTokens": 7920,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 922,
                    },
                    "outputTokens": 922,
                    "reasoningTokens": undefined,
                    "totalTokens": 8842,
                  },
                  "type": "finish",
                },
              ]
            `);
        });
      });
    });

    describe('deferred tool calls with tool-error', () => {
      it('should resolve deferred tool call when tool-error is in the same step', async () => {
        const result = streamText({
          model: new MockLanguageModelV3({
            doStream: async () => {
              return {
                stream: convertArrayToReadableStream([
                  {
                    type: 'response-metadata',
                    id: 'msg-1',
                    modelId: 'mock-model-id',
                    timestamp: new Date(0),
                  },
                  {
                    type: 'tool-call',
                    toolCallId: 'call-1',
                    toolName: 'deferred_tool',
                    input: `{ "value": "test" }`,
                    providerExecuted: true,
                  },
                  {
                    type: 'tool-result',
                    toolCallId: 'call-1',
                    toolName: 'deferred_tool',
                    result: `ERROR`,
                    isError: true,
                    providerExecuted: true,
                  },
                  {
                    type: 'text-start',
                    id: '1',
                  },
                  {
                    type: 'text-delta',
                    id: '1',
                    delta: 'Final response',
                  },
                  {
                    type: 'text-end',
                    id: '1',
                  },
                  {
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: testUsage,
                  },
                ]),
                response: {},
              };
            },
          }),
          tools: {
            deferred_tool: {
              type: 'provider',
              id: 'test.deferred_tool',
              inputSchema: z.object({ value: z.string() }),
              outputSchema: z.object({ value: z.string() }),
              args: {},
              supportsDeferredResults: true,
            },
          },
          ...defaultSettings(),
          stopWhen: stepCountIs(2),
        });

        // Consume the stream
        await result.consumeStream();

        // Verify that the stream completes with only one step
        // (if the deferred tool call wasn't resolved, it would wait for another step)
        expect((await result.steps).length).toBe(1);

        expect(await result.content).toMatchInlineSnapshot(`
          [
            {
              "input": {
                "value": "test",
              },
              "providerExecuted": true,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "deferred_tool",
              "type": "tool-call",
            },
            {
              "dynamic": undefined,
              "error": "ERROR",
              "input": {
                "value": "test",
              },
              "providerExecuted": true,
              "toolCallId": "call-1",
              "toolName": "deferred_tool",
              "type": "tool-error",
            },
            {
              "providerMetadata": undefined,
              "text": "Final response",
              "type": "text",
            },
          ]
        `);
      });

      it('should resolve deferred tool call when tool-error arrives in a later step', async () => {
        let responseCount = 0;
        const result = streamText({
          model: new MockLanguageModelV3({
            doStream: async () => {
              switch (responseCount++) {
                case 0:
                  // Step 1: tool call without result
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'msg-1',
                        modelId: 'mock-model-id',
                        timestamp: new Date(0),
                      },
                      {
                        type: 'tool-call',
                        toolCallId: 'call-1',
                        toolName: 'deferred_tool',
                        input: `{ "value": "test" }`,
                        providerExecuted: true,
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'tool-calls', raw: undefined },
                        usage: testUsage,
                      },
                    ]),
                    response: {},
                  };
                case 1:
                  // Step 2: tool-error arrives
                  return {
                    stream: convertArrayToReadableStream([
                      {
                        type: 'response-metadata',
                        id: 'msg-2',
                        modelId: 'mock-model-id',
                        timestamp: new Date(1000),
                      },
                      {
                        type: 'tool-result',
                        toolCallId: 'call-1',
                        toolName: 'deferred_tool',
                        result: `ERROR`,
                        isError: true,
                        providerExecuted: true,
                      },
                      {
                        type: 'text-start',
                        id: '1',
                      },
                      {
                        type: 'text-delta',
                        id: '1',
                        delta: 'Final response',
                      },
                      {
                        type: 'text-end',
                        id: '1',
                      },
                      {
                        type: 'finish',
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: testUsage,
                      },
                    ]),
                    response: {},
                  };
                default:
                  throw new Error(
                    `Unexpected response count: ${responseCount}`,
                  );
              }
            },
          }),
          tools: {
            deferred_tool: {
              type: 'provider',
              id: 'test.deferred_tool',
              inputSchema: z.object({ value: z.string() }),
              outputSchema: z.object({ value: z.string() }),
              args: {},
              supportsDeferredResults: true,
            },
          },
          ...defaultSettings(),
          stopWhen: stepCountIs(3),
        });

        // Consume the stream
        await result.consumeStream();

        // Verify that the stream completes with two steps
        expect((await result.steps).length).toBe(2);

        expect(await result.content).toMatchInlineSnapshot(`
          [
            {
              "dynamic": undefined,
              "error": "ERROR",
              "input": undefined,
              "providerExecuted": true,
              "toolCallId": "call-1",
              "toolName": "deferred_tool",
              "type": "tool-error",
            },
            {
              "providerMetadata": undefined,
              "text": "Final response",
              "type": "text",
            },
          ]
        `);
      });
    });
  });

  describe('logWarnings', () => {
    it('should call logWarnings with warnings from a single step', async () => {
      const expectedWarnings = [
        {
          type: 'other' as const,
          message: 'Setting is not supported',
        },
        {
          type: 'unsupported' as const,
          feature: 'temperature',
          details: 'Temperature parameter not supported',
        },
      ];

      const result = streamText({
        model: createTestModel({
          warnings: expectedWarnings,
        }),
        ...defaultSettings(),
      });

      // Consume the stream to trigger the warning logging
      await result.finishReason;

      expect(logWarningsSpy).toHaveBeenCalledOnce();
      expect(logWarningsSpy).toHaveBeenCalledWith({
        warnings: expectedWarnings,
        provider: 'mock-provider',
        model: 'mock-model-id',
      });
    });

    it('should call logWarnings once for each step with warnings from that step', async () => {
      const warning1 = {
        type: 'other' as const,
        message: 'Warning from step 1',
      };
      const warning2 = {
        type: 'other' as const,
        message: 'Warning from step 2',
      };

      let callCount = 0;
      const model = new MockLanguageModelV3({
        doStream: async _options => {
          switch (callCount++) {
            case 0:
              return {
                stream: convertArrayToReadableStream([
                  {
                    type: 'stream-start',
                    warnings: [warning1],
                  },
                  {
                    type: 'response-metadata',
                    id: 'id-0',
                    modelId: 'mock-model-id',
                    timestamp: new Date(0),
                  },
                  {
                    type: 'tool-call',
                    toolCallType: 'function',
                    toolCallId: 'call-1',
                    toolName: 'testTool',
                    input: `{ "value": "test" }`,
                  },
                  {
                    type: 'finish',
                    finishReason: { unified: 'tool-calls', raw: undefined },
                    usage: testUsage,
                  },
                ]),
                response: {},
              };
            case 1:
              return {
                stream: convertArrayToReadableStream([
                  {
                    type: 'stream-start',
                    warnings: [warning2],
                  },
                  {
                    type: 'response-metadata',
                    id: 'id-1',
                    modelId: 'mock-model-id',
                    timestamp: new Date(10000),
                  },
                  { type: 'text-start', id: '1' },
                  { type: 'text-delta', id: '1', delta: 'Final response' },
                  { type: 'text-end', id: '1' },
                  {
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: testUsage,
                  },
                ]),
                response: {},
              };
            default:
              throw new Error('Unexpected call');
          }
        },
      });

      const result = streamText({
        model,
        tools: {
          testTool: {
            inputSchema: z.object({ value: z.string() }),
            execute: async () => 'result',
          },
        },
        stopWhen: stepCountIs(3),
        ...defaultSettings(),
      });

      // Consume the stream to trigger the warning logging
      await result.finishReason;

      expect(logWarningsSpy).toHaveBeenCalledTimes(2);
      expect(logWarningsSpy).toHaveBeenNthCalledWith(1, {
        warnings: [warning1],
        provider: 'mock-provider',
        model: 'mock-model-id',
      });
      expect(logWarningsSpy).toHaveBeenNthCalledWith(2, {
        warnings: [warning2],
        provider: 'mock-provider',
        model: 'mock-model-id',
      });
    });

    it('should call logWarnings with empty array when no warnings are present', async () => {
      const result = streamText({
        model: createTestModel({
          warnings: [], // no warnings
        }),
        ...defaultSettings(),
      });

      // Consume the stream to trigger the warning logging
      await result.finishReason;

      expect(logWarningsSpy).toHaveBeenCalledOnce();
      expect(logWarningsSpy).toHaveBeenCalledWith({
        warnings: [],
        provider: 'mock-provider',
        model: 'mock-model-id',
      });
    });
  });

  describe('tool execution approval', () => {
    it('should execute transformed approved input after a persisted UI message round trip', async () => {
      const execute = vi.fn(async ({ count }: { count: number }) => count);
      const tools = {
        count: tool({
          inputSchema: z.object({
            count: z.string().transform(Number),
          }),
          execute,
          needsApproval: true,
        }),
      };
      const firstResult = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'stream-start', warnings: [] },
            {
              type: 'tool-call',
              toolCallId: 'count-call',
              toolName: 'count',
              input: '{"count":"3"}',
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: undefined },
              usage: testUsage,
            },
          ]),
        }),
        tools,
        prompt: 'Count three items.',
        _internal: {
          generateId: mockId({ prefix: 'id' }),
        },
      });

      const uiMessages = await convertReadableStreamToArray(
        readUIMessageStream({ stream: firstResult.toUIMessageStream() }),
      );
      const persistedMessage = JSON.parse(
        JSON.stringify(uiMessages.at(-1)),
      ) as UIMessage;
      const toolPart = persistedMessage.parts.find(
        part => part.type === 'tool-count',
      );

      if (
        toolPart == null ||
        toolPart.type !== 'tool-count' ||
        toolPart.state !== 'approval-requested'
      ) {
        throw new Error('Expected a count tool approval request.');
      }

      Object.assign(toolPart, {
        state: 'approval-responded',
        approval: { ...toolPart.approval, approved: true },
      });

      const validatedMessages = await validateUIMessages({
        messages: [persistedMessage],
        tools: tools as any,
      });
      const modelMessages = await convertToModelMessages(validatedMessages, {
        tools: tools as any,
      });

      const secondResult = streamText({
        model: createTestModel({
          stream: convertArrayToReadableStream([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Done' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: testUsage,
            },
          ]),
        }),
        tools,
        messages: [
          { role: 'user', content: 'Count three items.' },
          ...modelMessages,
        ],
      });

      expect(await secondResult.text).toBe('Done');
      expect(execute).toHaveBeenCalledOnce();
      expect(execute).toHaveBeenCalledWith({ count: 3 }, expect.anything());
    });

    it('should stream invalid approved input as a tool error and continue', async () => {
      const executeFunction = vi.fn().mockReturnValue('result1');
      const prompts: LanguageModelV3Prompt[] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async ({ prompt }) => {
            prompts.push(prompt);
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: 'Recovered.' },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        }),
        tools: {
          deleteFile: tool({
            inputSchema: z.object({ path: z.string() }),
            execute: executeFunction,
            needsApproval: true,
          }),
        },
        messages: [
          { role: 'user', content: 'test-input' },
          {
            role: 'assistant',
            content: [
              {
                input: { path: 42 },
                toolCallId: 'call-1',
                toolName: 'deleteFile',
                type: 'tool-call',
              },
              {
                approvalId: 'id-1',
                toolCallId: 'call-1',
                type: 'tool-approval-request',
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                approvalId: 'id-1',
                type: 'tool-approval-response',
                approved: true,
              },
            ],
          },
        ],
      });

      const parts = await convertAsyncIterableToArray(result.fullStream);

      expect(executeFunction).not.toHaveBeenCalled();
      expect(parts).toContainEqual(
        expect.objectContaining({
          type: 'tool-error',
          toolCallId: 'call-1',
          toolName: 'deleteFile',
          error: expect.stringMatching(/Invalid input for tool deleteFile/),
        }),
      );
      expect(
        parts.find(
          part => part.type === 'tool-error' && part.toolCallId === 'call-1',
        ),
      ).not.toHaveProperty('dynamic');
      expect(await result.text).toBe('Recovered.');
      expect(prompts[0].at(-1)).toMatchObject({
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'deleteFile',
            output: {
              type: 'error-text',
              value: expect.stringMatching(/Invalid input for tool deleteFile/),
            },
          },
        ],
      });
    });

    describe('when a single tool needs approval', () => {
      let result: StreamTextResult<any, any>;

      beforeEach(async () => {
        result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallType: 'function',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "value" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'test-input',
          _internal: {
            generateId: mockId({ prefix: 'id' }),
          },
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: async () => 'result1',
              needsApproval: true,
            }),
          },
        });
      });

      it('should add tool approval requests to the full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "input": {
                  "value": "value",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              {
                "approvalId": "id-1",
                "toolCall": {
                  "input": {
                    "value": "value",
                  },
                  "providerExecuted": undefined,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-call",
                },
                "type": "tool-approval-request",
              },
              {
                "finishReason": "tool-calls",
                "providerMetadata": undefined,
                "rawFinishReason": undefined,
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "tool-calls",
                "rawFinishReason": undefined,
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should add tool approval requests to the UI message stream', async () => {
        expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "input": {
                  "value": "value",
                },
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-input-available",
              },
              {
                "approvalId": "id-1",
                "toolCallId": "call-1",
                "type": "tool-approval-request",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "tool-calls",
                "type": "finish",
              },
            ]
          `);
      });

      it('should add tool approval requests to the content', async () => {
        expect(await result.content).toMatchInlineSnapshot(`
          [
            {
              "input": {
                "value": "value",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-call",
            },
            {
              "approvalId": "id-1",
              "toolCall": {
                "input": {
                  "value": "value",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              "type": "tool-approval-request",
            },
          ]
        `);
      });

      it('should add tool approval requests to the response messages', async () => {
        expect((await result.response).messages).toMatchInlineSnapshot(`
          [
            {
              "content": [
                {
                  "input": {
                    "value": "value",
                  },
                  "providerExecuted": undefined,
                  "providerOptions": undefined,
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-call",
                },
                {
                  "approvalId": "id-1",
                  "toolCallId": "call-1",
                  "type": "tool-approval-request",
                },
              ],
              "role": "assistant",
            },
          ]
        `);
      });
    });

    describe('when a tool needs approval and a tool approval secret is configured', () => {
      let result: StreamTextResult<any, any>;

      beforeEach(async () => {
        result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallType: 'function',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "value" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
          prompt: 'test-input',
          _internal: {
            generateId: mockId({ prefix: 'id' }),
          },
          experimental_toolApprovalSecret: 'test-secret',
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: async () => 'result1',
              needsApproval: true,
            }),
          },
        });
      });

      // Regression: the HMAC signature must reach the client over the UI
      // message stream, otherwise replayed approvals would always fail the
      // "missing signature" check when a secret is configured.
      it('should forward the HMAC signature on the UI message stream approval request', async () => {
        const chunks = await convertAsyncIterableToArray(
          result.toUIMessageStream(),
        );
        const approvalRequest = chunks.find(
          chunk => chunk.type === 'tool-approval-request',
        ) as { signature?: string } | undefined;

        expect(approvalRequest).toMatchObject({
          type: 'tool-approval-request',
          approvalId: 'id-1',
          toolCallId: 'call-1',
          signature: expect.any(String),
        });

        const valid = await verifyToolApprovalSignature({
          secret: 'test-secret',
          signature: approvalRequest!.signature!,
          approvalId: 'id-1',
          toolCallId: 'call-1',
          toolName: 'tool1',
          input: { value: 'value' },
        });
        expect(valid).toBe(true);
      });
    });

    describe('when a single tool has a needsApproval function', () => {
      let result: StreamTextResult<any, any>;
      let needsApprovalCalls: Array<{ input: any; options: any }> = [];

      beforeEach(async () => {
        needsApprovalCalls = [];
        result = streamText({
          model: createTestModel({
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallType: 'function',
                toolCallId: 'call-1',
                toolName: 'tool1',
                input: `{ "value": "value-needs-approval" }`,
              },
              {
                type: 'tool-call',
                toolCallType: 'function',
                toolCallId: 'call-2',
                toolName: 'tool1',
                input: `{ "value": "value-no-approval" }`,
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: input => `result for ${input.value}`,
              needsApproval: (input, options) => {
                needsApprovalCalls.push({ input, options });
                return input.value === 'value-needs-approval';
              },
            }),
          },
          stopWhen: stepCountIs(3),
          prompt: 'test-input',
          _internal: {
            generateId: mockId({ prefix: 'id' }),
          },
        });
      });

      it('should add tool approval requests to the full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "input": {
                  "value": "value-needs-approval",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              {
                "approvalId": "id-1",
                "toolCall": {
                  "input": {
                    "value": "value-needs-approval",
                  },
                  "providerExecuted": undefined,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-call",
                },
                "type": "tool-approval-request",
              },
              {
                "input": {
                  "value": "value-no-approval",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-2",
                "toolName": "tool1",
                "type": "tool-call",
              },
              {
                "dynamic": false,
                "input": {
                  "value": "value-no-approval",
                },
                "output": "result for value-no-approval",
                "toolCallId": "call-2",
                "toolName": "tool1",
                "type": "tool-result",
              },
              {
                "finishReason": "tool-calls",
                "providerMetadata": undefined,
                "rawFinishReason": undefined,
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "tool-calls",
                "rawFinishReason": undefined,
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should add tool approval requests to the UI message stream', async () => {
        expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "type": "start-step",
              },
              {
                "input": {
                  "value": "value-needs-approval",
                },
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-input-available",
              },
              {
                "approvalId": "id-1",
                "toolCallId": "call-1",
                "type": "tool-approval-request",
              },
              {
                "input": {
                  "value": "value-no-approval",
                },
                "toolCallId": "call-2",
                "toolName": "tool1",
                "type": "tool-input-available",
              },
              {
                "output": "result for value-no-approval",
                "toolCallId": "call-2",
                "type": "tool-output-available",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "tool-calls",
                "type": "finish",
              },
            ]
          `);
      });

      it('should only execute 1 step when the tool needs approval', async () => {
        expect((await result.steps).length).toBe(1);
      });

      it('should have tool-calls finish reason', async () => {
        expect(await result.finishReason).toBe('tool-calls');
      });

      it('should add a tool approval request to the content', async () => {
        expect(await result.content).toMatchInlineSnapshot(`
          [
            {
              "input": {
                "value": "value-needs-approval",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "tool-call",
            },
            {
              "approvalId": "id-1",
              "toolCall": {
                "input": {
                  "value": "value-needs-approval",
                },
                "providerExecuted": undefined,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-call",
              },
              "type": "tool-approval-request",
            },
            {
              "input": {
                "value": "value-no-approval",
              },
              "providerExecuted": undefined,
              "providerMetadata": undefined,
              "title": undefined,
              "toolCallId": "call-2",
              "toolName": "tool1",
              "type": "tool-call",
            },
            {
              "dynamic": false,
              "input": {
                "value": "value-no-approval",
              },
              "output": "result for value-no-approval",
              "toolCallId": "call-2",
              "toolName": "tool1",
              "type": "tool-result",
            },
          ]
        `);
      });

      it('should add tool approval requests to the response messages', async () => {
        expect((await result.response).messages).toMatchInlineSnapshot(`
          [
            {
              "content": [
                {
                  "input": {
                    "value": "value-needs-approval",
                  },
                  "providerExecuted": undefined,
                  "providerOptions": undefined,
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-call",
                },
                {
                  "approvalId": "id-1",
                  "toolCallId": "call-1",
                  "type": "tool-approval-request",
                },
                {
                  "input": {
                    "value": "value-no-approval",
                  },
                  "providerExecuted": undefined,
                  "providerOptions": undefined,
                  "toolCallId": "call-2",
                  "toolName": "tool1",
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
                    "value": "result for value-no-approval",
                  },
                  "toolCallId": "call-2",
                  "toolName": "tool1",
                  "type": "tool-result",
                },
              ],
              "role": "tool",
            },
          ]
        `);
      });

      it('should call the needsApproval function with the correct input and options', async () => {
        expect(needsApprovalCalls).toMatchInlineSnapshot(`[]`);
      });
    });

    describe('when a call from a single tool that needs approval is approved', () => {
      let result: StreamTextResult<any, any>;
      let prompts: LanguageModelV3Prompt[];
      let executeFunction: ToolExecuteFunction<any, any>;

      beforeEach(async () => {
        prompts = [];
        executeFunction = vi.fn().mockReturnValue('result1');
        result = streamText({
          model: new MockLanguageModelV3({
            doStream: async ({ prompt }) => {
              prompts.push(prompt);
              return {
                stream: convertArrayToReadableStream([
                  { type: 'stream-start', warnings: [] },
                  { type: 'text-start', id: '1' },
                  {
                    type: 'text-delta',
                    id: '1',
                    delta: 'Hello, world!',
                  },
                  { type: 'text-end', id: '1' },
                  {
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: testUsage,
                  },
                ]),
              };
            },
          }),
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: executeFunction,
              needsApproval: true,
            }),
          },
          stopWhen: stepCountIs(3),
          _internal: {
            generateId: mockId({ prefix: 'id' }),
          },
          messages: [
            { role: 'user', content: 'test-input' },
            {
              role: 'assistant',
              content: [
                {
                  input: {
                    value: 'value',
                  },
                  providerExecuted: undefined,
                  providerOptions: undefined,
                  toolCallId: 'call-1',
                  toolName: 'tool1',
                  type: 'tool-call',
                },
                {
                  approvalId: 'id-1',
                  toolCallId: 'call-1',
                  type: 'tool-approval-request',
                },
              ],
            },
            {
              role: 'tool',
              content: [
                {
                  approvalId: 'id-1',
                  type: 'tool-approval-response',
                  approved: true,
                },
              ],
            },
          ],
        });

        await result.consumeStream();
      });

      it('should execute the tool', async () => {
        expect(executeFunction).toHaveBeenCalledWith(
          { value: 'value' },
          expect.objectContaining({
            abortSignal: undefined,
            toolCallId: 'call-1',
            messages: expect.any(Array),
          }),
        );
      });

      it('should call the model with a prompt that includes the tool result', async () => {
        expect(prompts).toMatchInlineSnapshot(`
          [
            [
              {
                "content": [
                  {
                    "text": "test-input",
                    "type": "text",
                  },
                ],
                "providerOptions": undefined,
                "role": "user",
              },
              {
                "content": [
                  {
                    "input": {
                      "value": "value",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-call",
                  },
                ],
                "providerOptions": undefined,
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "output": {
                      "type": "text",
                      "value": "result1",
                    },
                    "providerOptions": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "providerOptions": undefined,
                "role": "tool",
              },
            ],
          ]
        `);
      });

      it('should include the tool result in the response messages', async () => {
        expect((await result.response).messages).toMatchInlineSnapshot(`
          [
            {
              "content": [
                {
                  "output": {
                    "type": "text",
                    "value": "result1",
                  },
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-result",
                },
              ],
              "role": "tool",
            },
            {
              "content": [
                {
                  "providerOptions": undefined,
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ]
        `);
      });

      it('should include the tool result in the full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "dynamic": false,
                "input": {
                  "value": "value",
                },
                "output": "result1",
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "Hello, world!",
                "type": "text-delta",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "finishReason": "stop",
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "stop",
                "rawFinishReason": "stop",
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should include the tool result in the ui message stream', async () => {
        expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "output": "result1",
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "type": "start-step",
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "delta": "Hello, world!",
                "id": "1",
                "type": "text-delta",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "stop",
                "type": "finish",
              },
            ]
          `);
      });
    });

    describe('when a call from a single tool that needs approval is approved and the tool throws', () => {
      let result: StreamTextResult<any, any>;
      let prompts: LanguageModelV3Prompt[];

      beforeEach(async () => {
        prompts = [];
        result = streamText({
          model: new MockLanguageModelV3({
            doStream: async ({ prompt }) => {
              prompts.push(prompt);
              return {
                stream: convertArrayToReadableStream([
                  { type: 'stream-start', warnings: [] },
                  { type: 'text-start', id: '1' },
                  {
                    type: 'text-delta',
                    id: '1',
                    delta: 'Hello, world!',
                  },
                  { type: 'text-end', id: '1' },
                  {
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: testUsage,
                  },
                ]),
              };
            },
          }),
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: async (): Promise<string> => {
                throw new Error('No valid token for plugin');
              },
              needsApproval: true,
            }),
          },
          stopWhen: stepCountIs(3),
          _internal: {
            generateId: mockId({ prefix: 'id' }),
          },
          messages: [
            { role: 'user', content: 'test-input' },
            {
              role: 'assistant',
              content: [
                {
                  input: {
                    value: 'value',
                  },
                  providerExecuted: undefined,
                  providerOptions: undefined,
                  toolCallId: 'call-1',
                  toolName: 'tool1',
                  type: 'tool-call',
                },
                {
                  approvalId: 'id-1',
                  toolCallId: 'call-1',
                  type: 'tool-approval-request',
                },
              ],
            },
            {
              role: 'tool',
              content: [
                {
                  approvalId: 'id-1',
                  type: 'tool-approval-response',
                  approved: true,
                },
              ],
            },
          ],
        });

        await result.consumeStream();
      });

      it('should serialize the tool error as error-text in the continuation prompt', async () => {
        expect(prompts).toEqual([
          [
            {
              role: 'user',
              content: [{ type: 'text', text: 'test-input' }],
              providerOptions: undefined,
            },
            {
              role: 'assistant',
              content: [
                {
                  type: 'tool-call',
                  toolCallId: 'call-1',
                  toolName: 'tool1',
                  input: { value: 'value' },
                  providerExecuted: undefined,
                  providerOptions: undefined,
                },
              ],
              providerOptions: undefined,
            },
            {
              role: 'tool',
              content: [
                {
                  type: 'tool-result',
                  toolCallId: 'call-1',
                  toolName: 'tool1',
                  output: {
                    type: 'error-text',
                    value: 'No valid token for plugin',
                  },
                  providerOptions: undefined,
                },
              ],
              providerOptions: undefined,
            },
          ],
        ]);
      });
    });

    describe('when a call from a single tool with preliminary results that needs approval is approved', () => {
      let result: StreamTextResult<any, any>;
      let prompts: LanguageModelV3Prompt[];

      beforeEach(async () => {
        prompts = [];
        result = streamText({
          model: new MockLanguageModelV3({
            doStream: async ({ prompt }) => {
              prompts.push(prompt);
              return {
                stream: convertArrayToReadableStream([
                  { type: 'stream-start', warnings: [] },
                  { type: 'text-start', id: '1' },
                  {
                    type: 'text-delta',
                    id: '1',
                    delta: 'Hello, world!',
                  },
                  { type: 'text-end', id: '1' },
                  {
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: testUsage,
                  },
                ]),
              };
            },
          }),
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              async *execute() {
                yield 'preliminary-result';
                yield 'final-result';
              },
              needsApproval: true,
            }),
          },
          stopWhen: stepCountIs(3),
          _internal: {
            generateId: mockId({ prefix: 'id' }),
          },
          messages: [
            { role: 'user', content: 'test-input' },
            {
              role: 'assistant',
              content: [
                {
                  input: {
                    value: 'value',
                  },
                  providerExecuted: undefined,
                  providerOptions: undefined,
                  toolCallId: 'call-1',
                  toolName: 'tool1',
                  type: 'tool-call',
                },
                {
                  approvalId: 'id-1',
                  toolCallId: 'call-1',
                  type: 'tool-approval-request',
                },
              ],
            },
            {
              role: 'tool',
              content: [
                {
                  approvalId: 'id-1',
                  type: 'tool-approval-response',
                  approved: true,
                },
              ],
            },
          ],
        });

        await result.consumeStream();
      });

      it('should call the model with a prompt that includes the tool result', async () => {
        expect(prompts).toMatchInlineSnapshot(`
          [
            [
              {
                "content": [
                  {
                    "text": "test-input",
                    "type": "text",
                  },
                ],
                "providerOptions": undefined,
                "role": "user",
              },
              {
                "content": [
                  {
                    "input": {
                      "value": "value",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-call",
                  },
                ],
                "providerOptions": undefined,
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "output": {
                      "type": "text",
                      "value": "final-result",
                    },
                    "providerOptions": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "providerOptions": undefined,
                "role": "tool",
              },
            ],
          ]
        `);
      });

      it('should include the tool result in the response messages', async () => {
        expect((await result.response).messages).toMatchInlineSnapshot(`
          [
            {
              "content": [
                {
                  "output": {
                    "type": "text",
                    "value": "final-result",
                  },
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-result",
                },
              ],
              "role": "tool",
            },
            {
              "content": [
                {
                  "providerOptions": undefined,
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ]
        `);
      });

      it('should include the tool result in the full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "input": {
                  "value": "value",
                },
                "output": "preliminary-result",
                "preliminary": true,
                "providerExecuted": undefined,
                "providerOptions": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
              {
                "input": {
                  "value": "value",
                },
                "output": "final-result",
                "preliminary": true,
                "providerExecuted": undefined,
                "providerOptions": undefined,
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
              {
                "dynamic": false,
                "input": {
                  "value": "value",
                },
                "output": "final-result",
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-result",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "Hello, world!",
                "type": "text-delta",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "finishReason": "stop",
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "stop",
                "rawFinishReason": "stop",
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should include the tool result in the ui message stream', async () => {
        expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "output": "preliminary-result",
                "preliminary": true,
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "output": "final-result",
                "preliminary": true,
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "output": "final-result",
                "toolCallId": "call-1",
                "type": "tool-output-available",
              },
              {
                "type": "start-step",
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "delta": "Hello, world!",
                "id": "1",
                "type": "text-delta",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "stop",
                "type": "finish",
              },
            ]
          `);
      });
    });

    describe('when a call from a single tool that needs approval is denied', () => {
      let result: StreamTextResult<any, any>;
      let prompts: LanguageModelV3Prompt[];
      let executeFunction: ToolExecuteFunction<any, any>;

      beforeEach(async () => {
        prompts = [];
        executeFunction = vi.fn().mockReturnValue('result1');
        result = streamText({
          model: new MockLanguageModelV3({
            doStream: async ({ prompt }) => {
              prompts.push(prompt);
              return {
                stream: convertArrayToReadableStream([
                  { type: 'stream-start', warnings: [] },
                  { type: 'text-start', id: '1' },
                  {
                    type: 'text-delta',
                    id: '1',
                    delta: 'Hello, world!',
                  },
                  { type: 'text-end', id: '1' },
                  {
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: testUsage,
                  },
                ]),
              };
            },
          }),
          tools: {
            tool1: tool({
              inputSchema: z.object({ value: z.string() }),
              execute: executeFunction,
              needsApproval: true,
            }),
          },
          stopWhen: stepCountIs(3),
          _internal: {
            generateId: mockId({ prefix: 'id' }),
          },
          messages: [
            { role: 'user', content: 'test-input' },
            {
              role: 'assistant',
              content: [
                {
                  input: {
                    value: 'value',
                  },
                  providerExecuted: undefined,
                  providerOptions: undefined,
                  toolCallId: 'call-1',
                  toolName: 'tool1',
                  type: 'tool-call',
                },
                {
                  approvalId: 'id-1',
                  toolCallId: 'call-1',
                  type: 'tool-approval-request',
                },
              ],
            },
            {
              role: 'tool',
              content: [
                {
                  approvalId: 'id-1',
                  type: 'tool-approval-response',
                  approved: false,
                },
              ],
            },
          ],
        });

        await result.consumeStream();
      });

      it('should not execute the tool', async () => {
        expect(executeFunction).not.toHaveBeenCalled();
      });

      it('should call the model with a prompt that includes the tool result', async () => {
        expect(prompts).toMatchInlineSnapshot(`
          [
            [
              {
                "content": [
                  {
                    "text": "test-input",
                    "type": "text",
                  },
                ],
                "providerOptions": undefined,
                "role": "user",
              },
              {
                "content": [
                  {
                    "input": {
                      "value": "value",
                    },
                    "providerExecuted": undefined,
                    "providerOptions": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-call",
                  },
                ],
                "providerOptions": undefined,
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "output": {
                      "reason": undefined,
                      "type": "execution-denied",
                    },
                    "providerOptions": undefined,
                    "toolCallId": "call-1",
                    "toolName": "tool1",
                    "type": "tool-result",
                  },
                ],
                "providerOptions": undefined,
                "role": "tool",
              },
            ],
          ]
        `);
      });

      it('should include the tool error in the response messages', async () => {
        expect((await result.response).messages).toMatchInlineSnapshot(`
          [
            {
              "content": [
                {
                  "output": {
                    "reason": undefined,
                    "type": "execution-denied",
                  },
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "tool-result",
                },
              ],
              "role": "tool",
            },
            {
              "content": [
                {
                  "providerOptions": undefined,
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ]
        `);
      });

      it('should include the tool denied in the full stream', async () => {
        expect(await convertAsyncIterableToArray(result.fullStream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "toolCallId": "call-1",
                "toolName": "tool1",
                "type": "tool-output-denied",
              },
              {
                "request": {},
                "type": "start-step",
                "warnings": [],
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "id": "1",
                "providerMetadata": undefined,
                "text": "Hello, world!",
                "type": "text-delta",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "finishReason": "stop",
                "providerMetadata": undefined,
                "rawFinishReason": "stop",
                "response": {
                  "headers": undefined,
                  "id": "id-0",
                  "modelId": "mock-model-id",
                  "timestamp": 1970-01-01T00:00:00.000Z,
                },
                "type": "finish-step",
                "usage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "raw": undefined,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
              },
              {
                "finishReason": "stop",
                "rawFinishReason": "stop",
                "totalUsage": {
                  "cachedInputTokens": undefined,
                  "inputTokenDetails": {
                    "cacheReadTokens": undefined,
                    "cacheWriteTokens": undefined,
                    "noCacheTokens": 3,
                  },
                  "inputTokens": 3,
                  "outputTokenDetails": {
                    "reasoningTokens": undefined,
                    "textTokens": 10,
                  },
                  "outputTokens": 10,
                  "reasoningTokens": undefined,
                  "totalTokens": 13,
                },
                "type": "finish",
              },
            ]
          `);
      });

      it('should include the tool denied in the ui message stream', async () => {
        expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "start",
              },
              {
                "toolCallId": "call-1",
                "type": "tool-output-denied",
              },
              {
                "type": "start-step",
              },
              {
                "id": "1",
                "type": "text-start",
              },
              {
                "delta": "Hello, world!",
                "id": "1",
                "type": "text-delta",
              },
              {
                "id": "1",
                "type": "text-end",
              },
              {
                "type": "finish-step",
              },
              {
                "finishReason": "stop",
                "type": "finish",
              },
            ]
          `);
      });
    });

    describe('provider-executed tool (MCP) approval', () => {
      describe('when a provider-executed tool emits tool-approval-request', () => {
        let result: StreamTextResult<any, any>;

        beforeEach(async () => {
          result = streamText({
            model: createTestModel({
              stream: convertArrayToReadableStream([
                { type: 'stream-start', warnings: [] },
                {
                  type: 'tool-call',
                  toolCallId: 'mcp-call-1',
                  toolName: 'mcp_tool',
                  input: `{ "query": "test" }`,
                  providerExecuted: true,
                },
                {
                  type: 'tool-approval-request',
                  approvalId: 'mcp-approval-1',
                  toolCallId: 'mcp-call-1',
                },
                {
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: undefined },
                  usage: testUsage,
                },
              ]),
            }),
            tools: {
              mcp_tool: {
                type: 'provider',
                id: 'test.mcp_tool',
                inputSchema: z.object({ query: z.string() }),
                args: {},
              },
            },
            prompt: 'test-input',
            _internal: {
              generateId: mockId({ prefix: 'id' }),
            },
          });
        });

        it('should add provider-executed tool approval request to full stream', async () => {
          expect(await convertAsyncIterableToArray(result.fullStream))
            .toMatchInlineSnapshot(`
              [
                {
                  "type": "start",
                },
                {
                  "request": {},
                  "type": "start-step",
                  "warnings": [],
                },
                {
                  "input": {
                    "query": "test",
                  },
                  "providerExecuted": true,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "mcp-call-1",
                  "toolName": "mcp_tool",
                  "type": "tool-call",
                },
                {
                  "approvalId": "mcp-approval-1",
                  "toolCall": {
                    "input": {
                      "query": "test",
                    },
                    "providerExecuted": true,
                    "providerMetadata": undefined,
                    "title": undefined,
                    "toolCallId": "mcp-call-1",
                    "toolName": "mcp_tool",
                    "type": "tool-call",
                  },
                  "type": "tool-approval-request",
                },
                {
                  "finishReason": "tool-calls",
                  "providerMetadata": undefined,
                  "rawFinishReason": undefined,
                  "response": {
                    "headers": undefined,
                    "id": "id-0",
                    "modelId": "mock-model-id",
                    "timestamp": 1970-01-01T00:00:00.000Z,
                  },
                  "type": "finish-step",
                  "usage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "raw": undefined,
                    "reasoningTokens": undefined,
                    "totalTokens": 13,
                  },
                },
                {
                  "finishReason": "tool-calls",
                  "rawFinishReason": undefined,
                  "totalUsage": {
                    "cachedInputTokens": undefined,
                    "inputTokenDetails": {
                      "cacheReadTokens": undefined,
                      "cacheWriteTokens": undefined,
                      "noCacheTokens": 3,
                    },
                    "inputTokens": 3,
                    "outputTokenDetails": {
                      "reasoningTokens": undefined,
                      "textTokens": 10,
                    },
                    "outputTokens": 10,
                    "reasoningTokens": undefined,
                    "totalTokens": 13,
                  },
                  "type": "finish",
                },
              ]
            `);
        });

        it('should add provider-executed tool approval request to UI message stream', async () => {
          expect(await convertAsyncIterableToArray(result.toUIMessageStream()))
            .toMatchInlineSnapshot(`
              [
                {
                  "type": "start",
                },
                {
                  "type": "start-step",
                },
                {
                  "input": {
                    "query": "test",
                  },
                  "providerExecuted": true,
                  "toolCallId": "mcp-call-1",
                  "toolName": "mcp_tool",
                  "type": "tool-input-available",
                },
                {
                  "approvalId": "mcp-approval-1",
                  "toolCallId": "mcp-call-1",
                  "type": "tool-approval-request",
                },
                {
                  "type": "finish-step",
                },
                {
                  "finishReason": "tool-calls",
                  "type": "finish",
                },
              ]
            `);
        });

        it('should add provider-executed tool approval request to content', async () => {
          expect(await result.content).toMatchInlineSnapshot(`
            [
              {
                "input": {
                  "query": "test",
                },
                "providerExecuted": true,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "mcp-call-1",
                "toolName": "mcp_tool",
                "type": "tool-call",
              },
              {
                "approvalId": "mcp-approval-1",
                "toolCall": {
                  "input": {
                    "query": "test",
                  },
                  "providerExecuted": true,
                  "providerMetadata": undefined,
                  "title": undefined,
                  "toolCallId": "mcp-call-1",
                  "toolName": "mcp_tool",
                  "type": "tool-call",
                },
                "type": "tool-approval-request",
              },
            ]
          `);
        });

        it('should add provider-executed tool approval request to response messages', async () => {
          expect((await result.response).messages).toMatchInlineSnapshot(`
            [
              {
                "content": [
                  {
                    "input": {
                      "query": "test",
                    },
                    "providerExecuted": true,
                    "providerOptions": undefined,
                    "toolCallId": "mcp-call-1",
                    "toolName": "mcp_tool",
                    "type": "tool-call",
                  },
                  {
                    "approvalId": "mcp-approval-1",
                    "toolCallId": "mcp-call-1",
                    "type": "tool-approval-request",
                  },
                ],
                "role": "assistant",
              },
            ]
          `);
        });

        it('should have tool-calls finish reason', async () => {
          expect(await result.finishReason).toBe('tool-calls');
        });
      });

      describe('when a provider-executed tool approval is approved', () => {
        let result: StreamTextResult<any, any>;
        let prompts: LanguageModelV3Prompt[];

        beforeEach(async () => {
          prompts = [];
          result = streamText({
            model: new MockLanguageModelV3({
              doStream: async ({ prompt }) => {
                prompts.push(prompt);
                return {
                  stream: convertArrayToReadableStream([
                    { type: 'stream-start', warnings: [] },
                    {
                      type: 'tool-call',
                      toolCallId: 'mcp-call-1',
                      toolName: 'mcp_tool',
                      input: `{ "query": "test" }`,
                      providerExecuted: true,
                    },
                    {
                      type: 'tool-result',
                      toolCallId: 'mcp-call-1',
                      toolName: 'mcp_tool',
                      result: { shortened_url: 'https://short.url/abc' },
                      providerExecuted: true,
                    },
                    {
                      type: 'text-start',
                      id: '1',
                    },
                    {
                      type: 'text-delta',
                      id: '1',
                      delta:
                        'Here is your shortened URL: https://short.url/abc',
                    },
                    {
                      type: 'text-end',
                      id: '1',
                    },
                    {
                      type: 'finish',
                      finishReason: { unified: 'stop', raw: 'stop' },
                      usage: testUsage,
                    },
                  ]),
                };
              },
            }),
            tools: {
              mcp_tool: {
                type: 'provider',
                id: 'test.mcp_tool',
                inputSchema: z.object({ query: z.string() }),
                args: {},
              },
            },
            _internal: {
              generateId: mockId({ prefix: 'id' }),
            },
            messages: [
              {
                role: 'user',
                content: 'Shorten this URL: https://example.com',
              },
              {
                role: 'assistant',
                content: [
                  {
                    input: { query: 'test' },
                    providerExecuted: true,
                    providerOptions: undefined,
                    toolCallId: 'mcp-call-1',
                    toolName: 'mcp_tool',
                    type: 'tool-call',
                  },
                  {
                    approvalId: 'mcp-approval-1',
                    toolCallId: 'mcp-call-1',
                    type: 'tool-approval-request',
                  },
                ],
              },
              {
                role: 'tool',
                content: [
                  {
                    approvalId: 'mcp-approval-1',
                    type: 'tool-approval-response',
                    approved: true,
                    providerExecuted: true,
                  },
                ],
              },
            ],
          });
        });

        it('should send tool-approval-response to the model exactly once', async () => {
          await result.consumeStream();
          expect(prompts[0]).toMatchInlineSnapshot(`
            [
              {
                "content": [
                  {
                    "text": "Shorten this URL: https://example.com",
                    "type": "text",
                  },
                ],
                "providerOptions": undefined,
                "role": "user",
              },
              {
                "content": [
                  {
                    "input": {
                      "query": "test",
                    },
                    "providerExecuted": true,
                    "providerOptions": undefined,
                    "toolCallId": "mcp-call-1",
                    "toolName": "mcp_tool",
                    "type": "tool-call",
                  },
                ],
                "providerOptions": undefined,
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "approvalId": "mcp-approval-1",
                    "approved": true,
                    "reason": undefined,
                    "type": "tool-approval-response",
                  },
                ],
                "providerOptions": undefined,
                "role": "tool",
              },
            ]
          `);
        });

        it('should include provider-executed tool result in content', async () => {
          expect(await result.content).toMatchInlineSnapshot(`
            [
              {
                "input": {
                  "query": "test",
                },
                "providerExecuted": true,
                "providerMetadata": undefined,
                "title": undefined,
                "toolCallId": "mcp-call-1",
                "toolName": "mcp_tool",
                "type": "tool-call",
              },
              {
                "dynamic": undefined,
                "input": {
                  "query": "test",
                },
                "output": {
                  "shortened_url": "https://short.url/abc",
                },
                "providerExecuted": true,
                "toolCallId": "mcp-call-1",
                "toolName": "mcp_tool",
                "type": "tool-result",
              },
              {
                "providerMetadata": undefined,
                "text": "Here is your shortened URL: https://short.url/abc",
                "type": "text",
              },
            ]
          `);
        });
      });

      describe('when a provider-executed tool approval is denied', () => {
        let result: StreamTextResult<any, any>;
        let prompts: LanguageModelV3Prompt[];

        beforeEach(async () => {
          prompts = [];
          result = streamText({
            model: new MockLanguageModelV3({
              doStream: async ({ prompt }) => {
                prompts.push(prompt);
                return {
                  stream: convertArrayToReadableStream([
                    { type: 'stream-start', warnings: [] },
                    {
                      type: 'text-start',
                      id: '1',
                    },
                    {
                      type: 'text-delta',
                      id: '1',
                      delta:
                        'I understand. The tool execution was not approved.',
                    },
                    {
                      type: 'text-end',
                      id: '1',
                    },
                    {
                      type: 'finish',
                      finishReason: { unified: 'stop', raw: 'stop' },
                      usage: testUsage,
                    },
                  ]),
                };
              },
            }),
            tools: {
              mcp_tool: {
                type: 'provider',
                id: 'test.mcp_tool',
                inputSchema: z.object({ query: z.string() }),
                args: {},
              },
            },
            _internal: {
              generateId: mockId({ prefix: 'id' }),
            },
            messages: [
              {
                role: 'user',
                content: 'Shorten this URL: https://example.com',
              },
              {
                role: 'assistant',
                content: [
                  {
                    input: { query: 'test' },
                    providerExecuted: true,
                    providerOptions: undefined,
                    toolCallId: 'mcp-call-1',
                    toolName: 'mcp_tool',
                    type: 'tool-call',
                  },
                  {
                    approvalId: 'mcp-approval-1',
                    toolCallId: 'mcp-call-1',
                    type: 'tool-approval-request',
                  },
                ],
              },
              {
                role: 'tool',
                content: [
                  {
                    approvalId: 'mcp-approval-1',
                    type: 'tool-approval-response',
                    approved: false,
                    reason: 'User denied the request',
                    providerExecuted: true,
                  },
                ],
              },
            ],
          });
        });

        it('should send denied tool-approval-response to the model exactly once', async () => {
          await result.consumeStream();
          expect(prompts[0]).toMatchInlineSnapshot(`
            [
              {
                "content": [
                  {
                    "text": "Shorten this URL: https://example.com",
                    "type": "text",
                  },
                ],
                "providerOptions": undefined,
                "role": "user",
              },
              {
                "content": [
                  {
                    "input": {
                      "query": "test",
                    },
                    "providerExecuted": true,
                    "providerOptions": undefined,
                    "toolCallId": "mcp-call-1",
                    "toolName": "mcp_tool",
                    "type": "tool-call",
                  },
                ],
                "providerOptions": undefined,
                "role": "assistant",
              },
              {
                "content": [
                  {
                    "approvalId": "mcp-approval-1",
                    "approved": false,
                    "reason": "User denied the request",
                    "type": "tool-approval-response",
                  },
                ],
                "providerOptions": undefined,
                "role": "tool",
              },
            ]
          `);
        });

        it('should include text response from model in content', async () => {
          expect(await result.content).toMatchInlineSnapshot(`
            [
              {
                "providerMetadata": undefined,
                "text": "I understand. The tool execution was not approved.",
                "type": "text",
              },
            ]
          `);
        });

        it('should have stop finish reason', async () => {
          expect(await result.finishReason).toBe('stop');
        });
      });
    });
  });

  describe('prepareStep with model switch and image URLs', () => {
    it('should use the prepareStep model supportedUrls for download decision', async () => {
      const downloadCalls: Array<{ url: URL; isUrlSupportedByModel: boolean }> =
        [];
      const languageModelCalls: Array<LanguageModelV3CallOptions> = [];

      const modelWithImageUrlSupport = new MockLanguageModelV3({
        provider: 'with-image-url-support',
        modelId: 'with-image-url-support',
        supportedUrls: {
          'image/*': [/^https?:\/\/.*$/],
        },
        doStream: async options => {
          languageModelCalls.push(options);
          return {
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              {
                type: 'text-delta',
                id: '1',
                delta: 'response from with-image-url-support',
              },
              { type: 'text-end', id: '1' },
            ]),
          };
        },
      });

      const modelWithoutImageUrlSupport = new MockLanguageModelV3({
        provider: 'without-image-url-support',
        modelId: 'without-image-url-support',
        supportedUrls: {},
        doStream: async options => {
          languageModelCalls.push(options);
          return {
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: '1' },
              {
                type: 'text-delta',
                id: '1',
                delta: 'response from without-image-url-support',
              },
              { type: 'text-end', id: '1' },
            ]),
          };
        },
      });

      const customDownload = async (
        requestedDownloads: Array<{ url: URL; isUrlSupportedByModel: boolean }>,
      ) => {
        downloadCalls.push(...requestedDownloads);
        return requestedDownloads.map(download =>
          download.isUrlSupportedByModel
            ? null
            : {
                data: new Uint8Array([1, 2, 3, 4]),
                mediaType: 'image/png',
              },
        );
      };

      const result = streamText({
        model: modelWithImageUrlSupport,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Describe this image' },
              { type: 'image', image: 'https://example.com/test.jpg' },
            ],
          },
        ],
        prepareStep: async () => {
          return {
            model: modelWithoutImageUrlSupport, // model switch
          };
        },
        experimental_download: customDownload,
      });

      await result.consumeStream();

      expect(downloadCalls).toMatchInlineSnapshot(`
        [
          {
            "isUrlSupportedByModel": false,
            "url": "https://example.com/test.jpg",
          },
        ]
      `);

      expect(languageModelCalls).toMatchInlineSnapshot(`
        [
          {
            "abortSignal": undefined,
            "frequencyPenalty": undefined,
            "headers": undefined,
            "includeRawChunks": false,
            "maxOutputTokens": undefined,
            "presencePenalty": undefined,
            "prompt": [
              {
                "content": [
                  {
                    "providerOptions": undefined,
                    "text": "Describe this image",
                    "type": "text",
                  },
                  {
                    "data": Uint8Array [
                      1,
                      2,
                      3,
                      4,
                    ],
                    "filename": undefined,
                    "mediaType": "image/png",
                    "providerOptions": undefined,
                    "type": "file",
                  },
                ],
                "providerOptions": undefined,
                "role": "user",
              },
            ],
            "providerOptions": undefined,
            "responseFormat": undefined,
            "seed": undefined,
            "stopSequences": undefined,
            "temperature": undefined,
            "toolChoice": undefined,
            "tools": undefined,
            "topK": undefined,
            "topP": undefined,
          },
        ]
      `);

      expect(await result.text).toBe('response from without-image-url-support');
    });
  });

  describe('telemetry integrations', () => {
    afterEach(() => {
      globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = undefined;
    });

    it('should call per-call integration listeners for all lifecycle events', async () => {
      const events: string[] = [];

      const result = streamText({
        model: new MockLanguageModelV3({
          doStream: async () => ({
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'testTool',
                input: '{ "value": "test" }',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: testUsage,
              },
            ]),
          }),
        }),
        tools: {
          testTool: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: async ({ value }) => `${value}-result`,
          }),
        },
        prompt: 'test-input',
        onError: () => {},
        experimental_telemetry: {
          integrations: {
            onStart: async () => {
              events.push('onStart');
            },
            onStepStart: async () => {
              events.push('onStepStart');
            },
            onToolCallStart: async () => {
              events.push('onToolCallStart');
            },
            onToolCallFinish: async () => {
              events.push('onToolCallFinish');
            },
            onStepFinish: async () => {
              events.push('onStepFinish');
            },
            onFinish: async () => {
              events.push('onFinish');
            },
          },
        },
      });

      await result.consumeStream();

      expect(events).toEqual([
        'onStart',
        'onStepStart',
        'onToolCallStart',
        'onToolCallFinish',
        'onStepFinish',
        'onFinish',
      ]);
    });

    it('should call globally registered integration listeners', async () => {
      const events: string[] = [];

      globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = [
        {
          onStart: async () => {
            events.push('global-onStart');
          },
          onStepFinish: async () => {
            events.push('global-onStepFinish');
          },
          onFinish: async () => {
            events.push('global-onFinish');
          },
        },
      ];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        onError: () => {},
      });

      await result.consumeStream();

      expect(events).toEqual([
        'global-onStart',
        'global-onStepFinish',
        'global-onFinish',
      ]);
    });

    it('should call global integrations before per-call integrations', async () => {
      const events: string[] = [];

      globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = [
        {
          onStart: async () => {
            events.push('global');
          },
        },
      ];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        onError: () => {},
        experimental_telemetry: {
          integrations: {
            onStart: async () => {
              events.push('per-call');
            },
          },
        },
      });

      await result.consumeStream();

      expect(events).toEqual(['global', 'per-call']);
    });

    it('should call integration listeners alongside user callbacks', async () => {
      const events: string[] = [];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        onError: () => {},
        experimental_onStart: async () => {
          events.push('user-onStart');
        },
        onStepFinish: async () => {
          events.push('user-onStepFinish');
        },
        onFinish: async () => {
          events.push('user-onFinish');
        },
        experimental_telemetry: {
          integrations: {
            onStart: async () => {
              events.push('integration-onStart');
            },
            onStepFinish: async () => {
              events.push('integration-onStepFinish');
            },
            onFinish: async () => {
              events.push('integration-onFinish');
            },
          },
        },
      });

      await result.consumeStream();

      expect(events).toEqual([
        'user-onStart',
        'integration-onStart',
        'user-onStepFinish',
        'integration-onStepFinish',
        'user-onFinish',
        'integration-onFinish',
      ]);
    });

    it('should not break streaming when an integration listener throws', async () => {
      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        onError: () => {},
        experimental_telemetry: {
          integrations: {
            onStart: async () => {
              throw new Error('integration error');
            },
            onStepFinish: async () => {
              throw new Error('integration error');
            },
            onFinish: async () => {
              throw new Error('integration error');
            },
          },
        },
      });

      await result.consumeStream();

      expect(await result.text).toBe('Hello, world!');
    });

    it('should support multiple per-call integrations as an array', async () => {
      const events: string[] = [];

      const result = streamText({
        model: createTestModel(),
        prompt: 'test-input',
        onError: () => {},
        experimental_telemetry: {
          integrations: [
            {
              onStart: async () => {
                events.push('first');
              },
            },
            {
              onStart: async () => {
                events.push('second');
              },
            },
          ],
        },
      });

      await result.consumeStream();

      expect(events).toEqual(['first', 'second']);
    });
  });
});
