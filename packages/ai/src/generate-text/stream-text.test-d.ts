import type { JSONValue } from '@ai-sdk/provider';
import {
  experimental_toolCaller,
  tool,
  type Context,
  type ModelMessage,
  type Tool,
} from '@ai-sdk/provider-utils';
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod/v4';
import {
  Output,
  experimental_streamTextLowMemory,
  streamText,
  type StreamTextEndEvent,
  type StreamTextOnEndCallback,
  type StreamTextOnErrorCallback,
  type StreamTextOnErrorRetryCallback,
} from '../generate-text';
import type { Instructions } from '../prompt';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import type { ProviderMetadata } from '../types';
import type { UIMessage } from '../ui';
import type {
  UIMessageStreamOnEndCallback,
  UIMessageStreamOnFinishCallback,
} from '../ui-message-stream';
import type { AsyncIterableStream } from '../util';
import type { DeepPartial } from '../util/deep-partial';
import type {
  GenerateTextAbortEvent,
  GenerateTextEndEvent,
} from './generate-text-events';
import type { ResponseMessage } from './response-message';
import type { StepResult } from './step-result';

describe('streamText types', () => {
  describe('result shape', () => {
    it('should retain final output for reusable options', () => {
      const options: Parameters<typeof streamText>[0] = {
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
      };
      const result = streamText(options);

      expectTypeOf(result.output).toMatchTypeOf<PromiseLike<unknown>>();
      expectTypeOf(result.text).toEqualTypeOf<PromiseLike<string>>();
    });

    it('should retain final output in ReturnType', () => {
      type Result = ReturnType<typeof streamText>;

      expectTypeOf<Result>().toHaveProperty('output');
      expectTypeOf<Result['text']>().toEqualTypeOf<PromiseLike<string>>();
    });

    it('should infer structured output for reusable options', () => {
      const output = Output.object({ schema: z.object({ value: z.string() }) });
      const options: Parameters<
        typeof streamText<{}, Context, typeof output>
      >[0] = {
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        output,
      };

      expectTypeOf(streamText(options).output).toEqualTypeOf<
        PromiseLike<{ value: string }>
      >();
    });
  });

  describe('experimental_streamTextLowMemory', () => {
    it('should omit final output and preserve typed partial output', () => {
      const result = experimental_streamTextLowMemory({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        output: Output.object({ schema: z.object({ value: z.string() }) }),
      });

      // @ts-expect-error low-memory results do not retain final output
      result.output;
      // @ts-expect-error low-memory results do not retain final text
      result.text;
      expectTypeOf(result.partialOutputStream).toEqualTypeOf<
        AsyncIterableStream<DeepPartial<{ value: string }>>
      >();
    });

    it('should accept reusable streamText options', () => {
      const options: Parameters<typeof streamText>[0] = {
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
      };
      const result = experimental_streamTextLowMemory(options);

      expectTypeOf(result.textStream).toEqualTypeOf<
        AsyncIterableStream<string>
      >();
      // @ts-expect-error low-memory results do not retain final output
      result.output;
    });
  });

  it('should accept toolCallConcurrency', () => {
    streamText({
      model: new MockLanguageModelV4(),
      prompt: 'Hello',
      toolCallConcurrency: 1,
    });
  });

  describe('stream retries', () => {
    it('should accept streamRetries and an onError retry result', () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        streamRetries: 2,
        onError: () => ({ retry: true }),
      });
    });

    it('should preserve the existing async void callback contract', () => {
      expectTypeOf<
        ReturnType<StreamTextOnErrorCallback>
      >().toEqualTypeOf<PromiseLike<void> | void>();

      const callbackResult: ReturnType<StreamTextOnErrorCallback> =
        Promise.resolve();

      expectTypeOf(callbackResult).toMatchTypeOf<PromiseLike<void> | void>();
    });

    it('should accept existing value-returning callbacks', () => {
      const errors: unknown[] = [];

      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        onError: () => 'replacement text',
      });

      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        onError: async () => 'replacement text',
      });

      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        onError: ({ error }) => errors.push(error),
      });

      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        onError: () => ({ ignored: true }),
      });
    });

    it('should accept a conditional async retry result', () => {
      const onError: StreamTextOnErrorRetryCallback = async ({ error }) => {
        if (error instanceof Error) {
          return { retry: true } as const;
        }
      };

      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        streamRetries: 0,
        onError,
      });
    });
  });

  describe('onLanguageModelCallEnd', () => {
    it('should expose provider metadata', () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        onLanguageModelCallEnd: event => {
          expectTypeOf(event.providerMetadata).toEqualTypeOf<
            ProviderMetadata | undefined
          >();
        },
      });
    });
  });

  describe('experimental_toolCallers', () => {
    it('should accept caller-capable tool names', () => {
      const codeMode = experimental_toolCaller(
        tool({
          inputSchema: z.object({}),
          execute: async () => undefined,
        }),
        {
          type: 'local',
          bind: () =>
            tool({
              inputSchema: z.object({}),
              execute: async () => undefined,
            }),
        },
      );

      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        tools: {
          code_mode: codeMode,
          getInventory: tool({
            inputSchema: z.object({ sku: z.string() }),
            execute: async ({ sku }) => ({ sku }),
          }),
        },
        experimental_toolCallers: {
          getInventory: ['AI_SDK_DIRECT_TOOL_CALL', 'code_mode'],
        },
      });
    });
  });

  describe('timeout', () => {
    it('should accept a first chunk timeout', () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        timeout: { firstChunkMs: 1000 },
      });
    });
  });

  describe('onAbort', () => {
    it('should expose call metadata and the abort reason', () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        onAbort: event => {
          expectTypeOf(event).toMatchTypeOf<GenerateTextAbortEvent>();
          expectTypeOf(event.callId).toEqualTypeOf<string>();
          expectTypeOf(event.reason).toEqualTypeOf<unknown>();
        },
      });
    });
  });

  describe('onEnd', () => {
    it('should expose end event properties', () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        onEnd: event => {
          expectTypeOf(event).toMatchTypeOf<GenerateTextEndEvent>();
          expectTypeOf(event.totalUsage).toEqualTypeOf<
            GenerateTextEndEvent['usage']
          >();
          expectTypeOf(event.reasoning).toEqualTypeOf<
            StepResult<any>['reasoning']
          >();
          expectTypeOf(event.reasoningText).toEqualTypeOf<string | undefined>();
          expectTypeOf(event.request).toEqualTypeOf<
            StepResult<any>['request']
          >();
          expectTypeOf(event.response).toEqualTypeOf<
            StepResult<any>['response']
          >();
          expectTypeOf(event.providerMetadata).toEqualTypeOf<
            StepResult<any>['providerMetadata']
          >();
        },
      });
    });

    it('should infer structured output for reusable callbacks', () => {
      const output = Output.object({
        schema: z.object({ value: z.string() }),
      });
      const onEnd: StreamTextOnEndCallback<
        {},
        Context,
        typeof output
      > = event => {
        expectTypeOf(event).toEqualTypeOf<
          StreamTextEndEvent<{}, Context, typeof output>
        >();
        expectTypeOf(event.output).toEqualTypeOf<
          { value: string } | undefined
        >();
      };

      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        output,
        onEnd,
      });
    });
  });

  describe('onFinish compatibility', () => {
    it('should expose deprecated AI SDK 6 properties', () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        onFinish: event => {
          expectTypeOf(event).toMatchTypeOf<GenerateTextEndEvent>();
          expectTypeOf(event.totalUsage).toEqualTypeOf<
            GenerateTextEndEvent['usage']
          >();
          expectTypeOf(event.reasoning).toEqualTypeOf<
            StepResult<any>['reasoning']
          >();
          expectTypeOf(event.reasoningText).toEqualTypeOf<string | undefined>();
          expectTypeOf(event.request).toEqualTypeOf<
            StepResult<any>['request']
          >();
          expectTypeOf(event.response).toEqualTypeOf<
            StepResult<any>['response']
          >();
          expectTypeOf(event.providerMetadata).toEqualTypeOf<
            StepResult<any>['providerMetadata']
          >();
        },
      });
    });

    it('should infer structured output', () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        output: Output.object({
          schema: z.object({ value: z.string() }),
        }),
        onFinish: event => {
          expectTypeOf(event.output).toEqualTypeOf<
            { value: string } | undefined
          >();
        },
      });
    });
  });

  describe('toUIMessageStream options', () => {
    it('preserves custom UI message types in step callbacks across all conversion methods', () => {
      type Message = UIMessage<
        { totalTokens: number },
        { context: { project: string } },
        {
          weather: {
            input: { location: string };
            output: { temperature: number };
          };
        }
      >;
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
      });
      const checkSnapshot = (message: Message) => {
        expectTypeOf(message.metadata).toEqualTypeOf<
          { totalTokens: number } | undefined
        >();
        for (const part of message.parts) {
          if (part.type === 'data-context') {
            expectTypeOf(part.data).toEqualTypeOf<{ project: string }>();
          }
          if (
            part.type === 'tool-weather' &&
            part.state === 'output-available'
          ) {
            expectTypeOf(part.input).toEqualTypeOf<{ location: string }>();
            expectTypeOf(part.output).toEqualTypeOf<{ temperature: number }>();
          }
        }
      };
      result.toUIMessageStream<Message>({
        onStepEnd: event => {
          expectTypeOf(event.responseMessage).toEqualTypeOf<Message>();
          expectTypeOf(event.messages).toEqualTypeOf<Message[]>();
          checkSnapshot(event.responseMessage);
        },
      });
      result.toUIMessageStreamResponse<Message>({
        onStepEnd: event => {
          expectTypeOf(event.responseMessage).toEqualTypeOf<Message>();
          expectTypeOf(event.messages).toEqualTypeOf<Message[]>();
          checkSnapshot(event.responseMessage);
        },
      });
      result.pipeUIMessageStreamToResponse<Message>(null as never, {
        onStepFinish: event => {
          expectTypeOf(event.responseMessage).toEqualTypeOf<Message>();
          expectTypeOf(event.messages).toEqualTypeOf<Message[]>();
          checkSnapshot(event.responseMessage);
        },
      });
    });

    it('should support onEnd and deprecated onFinish', () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
      });

      result.toUIMessageStream({
        onEnd: event => {
          expectTypeOf(event).toMatchTypeOf<
            Parameters<UIMessageStreamOnEndCallback<UIMessage>>[0]
          >();
        },
      });

      result.toUIMessageStream({
        onFinish: event => {
          expectTypeOf(event).toMatchTypeOf<
            Parameters<UIMessageStreamOnFinishCallback<UIMessage>>[0]
          >();
        },
      });
    });
  });

  describe('output', () => {
    it('should infer text output type (default)', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
      });

      expectTypeOf<typeof result.output>().toEqualTypeOf<PromiseLike<string>>();
    });

    it('should infer text output type', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.text(),
      });

      expectTypeOf<typeof result.output>().toEqualTypeOf<PromiseLike<string>>();
    });

    it('should infer object output type', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.object({ schema: z.object({ value: z.string() }) }),
      });

      expectTypeOf<typeof result.output>().toEqualTypeOf<
        PromiseLike<{ value: string }>
      >();
    });

    it('should infer array output type', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.array({ element: z.string() }),
      });

      expectTypeOf<typeof result.output>().toEqualTypeOf<
        PromiseLike<string[]>
      >();
    });

    it('should infer choice output type', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.choice({ options: ['a', 'b', 'c'] as const }),
      });

      expectTypeOf<typeof result.output>().toEqualTypeOf<
        PromiseLike<'a' | 'b' | 'c'>
      >();
    });

    it('should infer json output type', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.json(),
      });

      expectTypeOf<typeof result.output>().toEqualTypeOf<
        PromiseLike<JSONValue>
      >();
    });
  });

  describe('partialOutputStream', () => {
    it('should infer text partial output type (default)', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
      });

      expectTypeOf<typeof result.partialOutputStream>().toEqualTypeOf<
        AsyncIterableStream<string>
      >();
    });

    it('should infer text partial output type', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.text(),
      });

      expectTypeOf<typeof result.partialOutputStream>().toEqualTypeOf<
        AsyncIterableStream<string>
      >();
    });

    it('should infer object partial output type', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.object({ schema: z.object({ value: z.string() }) }),
      });

      expectTypeOf<typeof result.partialOutputStream>().toEqualTypeOf<
        AsyncIterableStream<DeepPartial<{ value: string }>>
      >();
    });

    it('should infer array partial output type', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.array({ element: z.string() }),
      });

      expectTypeOf<typeof result.partialOutputStream>().toEqualTypeOf<
        AsyncIterableStream<string[]>
      >();
    });

    it('should infer choice partial output type', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.choice({ options: ['a', 'b', 'c'] as const }),
      });

      expectTypeOf<typeof result.partialOutputStream>().toEqualTypeOf<
        AsyncIterableStream<'a' | 'b' | 'c'>
      >();
    });

    it('should infer json partial output type', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.json(),
      });

      expectTypeOf<typeof result.partialOutputStream>().toEqualTypeOf<
        AsyncIterableStream<JSONValue>
      >();
    });
  });

  describe('stream', () => {
    it('should infer stream part type', () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
      });

      const stream: AsyncIterableStream<unknown> = result.stream;

      expectTypeOf<typeof stream>().toEqualTypeOf<
        AsyncIterableStream<unknown>
      >();
    });
  });

  describe('elementStream', () => {
    it('should infer element type for array output', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.array({ element: z.object({ value: z.string() }) }),
      });

      expectTypeOf<typeof result.elementStream>().toEqualTypeOf<
        AsyncIterableStream<{ value: string }>
      >();
    });

    it('should infer never for text output', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.text(),
      });

      expectTypeOf<typeof result.elementStream>().toEqualTypeOf<
        AsyncIterableStream<never>
      >();
    });

    it('should infer never for object output', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
        output: Output.object({ schema: z.object({ value: z.string() }) }),
      });

      expectTypeOf<typeof result.elementStream>().toEqualTypeOf<
        AsyncIterableStream<never>
      >();
    });

    it('should infer never for default output', async () => {
      const result = streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello, world!',
      });

      expectTypeOf<typeof result.elementStream>().toEqualTypeOf<
        AsyncIterableStream<never>
      >();
    });
  });

  const toolWithoutContext = {
    calculator: tool({
      inputSchema: z.object({ expression: z.string() }),
      execute: async () => 'result',
    }),
  };

  const twoToolsWithContext = {
    weather: tool({
      inputSchema: z.object({ location: z.string() }),
      contextSchema: z.object({ weatherApiKey: z.string() }),
      execute: async ({ location }, { context: { weatherApiKey } }) => {
        return { location, weatherApiKey };
      },
    }),
    db: tool({
      inputSchema: z.object({ query: z.string() }),
      contextSchema: z.object({ dbUrl: z.string() }),
      execute: async ({ query }, { context: { dbUrl } }) => {
        return { query, dbUrl };
      },
    }),
  };

  const mixedTools = {
    weather: tool({
      inputSchema: z.object({ location: z.string() }),
      contextSchema: z.object({ weatherApiKey: z.string() }),
      execute: async ({ location }, { context: { weatherApiKey } }) => {
        return { location, weatherApiKey };
      },
    }),
    calculator: tool({
      inputSchema: z.object({ expression: z.string() }),
      execute: async () => 'result',
    }),
  };

  type ToolWithFullyOptionalContext = {
    weather: Tool<{ location: string }, never, { weatherApiKey?: string }>;
  };

  type ToolWithOptionalContextObject = {
    weather: Tool<
      { location: string },
      never,
      { weatherApiKey: string } | undefined
    >;
  };

  const toolWithFullyOptionalContext = {} as ToolWithFullyOptionalContext;
  const toolWithOptionalContextObject = {} as ToolWithOptionalContextObject;

  describe('experimental_refineToolInput', () => {
    it('should infer input and return types for each tool', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        tools: mixedTools,
        toolsContext: { weather: { weatherApiKey: 'key' } },
        experimental_refineToolInput: {
          weather: input => {
            expectTypeOf(input).toEqualTypeOf<{ location: string }>();
            return { location: input.location.trim() };
          },
          calculator: input => {
            expectTypeOf(input).toEqualTypeOf<{ expression: string }>();
            return { expression: input.expression.trim() };
          },
        },
      });
    });

    it('should reject refinements that return a different shape', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        tools: mixedTools,
        toolsContext: { weather: { weatherApiKey: 'key' } },
        experimental_refineToolInput: {
          // @ts-expect-error refinement must return the same tool input type
          weather: _input => ({
            location: 123,
          }),
        },
      });
    });

    it('should reject refinements for unknown tools', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        tools: mixedTools,
        toolsContext: { weather: { weatherApiKey: 'key' } },
        experimental_refineToolInput: {
          // @ts-expect-error unknown tool names are not accepted
          unknown: input => input,
        },
      });
    });
  });

  describe('runtimeContext', () => {
    it('should accept no runtimeContext', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
      });
    });

    it('should allow empty runtimeContext', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        runtimeContext: {},
      });
    });

    it('should accept user runtimeContext', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        runtimeContext: { telemetryId: '123' },
      });
    });

    it('should accept includeRuntimeContext for runtimeContext keys', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        runtimeContext: { userId: 'user-123', requestId: 'request-123' },
        telemetry: {
          includeRuntimeContext: {
            userId: true,
            requestId: false,
          },
        },
      });
    });

    it('should accept includeToolsContext for toolsContext keys', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        tools: twoToolsWithContext,
        toolsContext: {
          weather: { weatherApiKey: 'key' },
          db: { dbUrl: 'url' },
        },
        telemetry: {
          includeToolsContext: {
            weather: { weatherApiKey: true },
            db: { dbUrl: false },
          },
        },
      });
    });

    it('should reject unknown includeToolsContext keys', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        tools: twoToolsWithContext,
        toolsContext: {
          weather: { weatherApiKey: 'key' },
          db: { dbUrl: 'url' },
        },
        telemetry: {
          includeToolsContext: {
            weather: {
              // @ts-expect-error includeToolsContext only supports tool context properties
              unknown: true,
            },
          },
        },
      });
    });

    it('should expose original runtimeContext in callbacks', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        runtimeContext: { userId: 'user-123', requestId: 'request-123' },
        telemetry: {
          includeRuntimeContext: { userId: true },
        },
        onStart: ({ runtimeContext }) => {
          expectTypeOf(runtimeContext).toEqualTypeOf<{
            userId: string;
            requestId: string;
          }>();
        },
        onStepStart: ({ runtimeContext }) => {
          expectTypeOf(runtimeContext).toEqualTypeOf<{
            userId: string;
            requestId: string;
          }>();
        },
        onStepEnd: ({ runtimeContext }) => {
          expectTypeOf(runtimeContext).toEqualTypeOf<{
            userId: string;
            requestId: string;
          }>();
        },
        onStepError: ({ runtimeContext }) => {
          expectTypeOf(runtimeContext).toEqualTypeOf<{
            userId: string;
            requestId: string;
          }>();
        },
        onFinish: ({ runtimeContext }) => {
          expectTypeOf(runtimeContext).toEqualTypeOf<{
            userId: string;
            requestId: string;
          }>();
        },
      });
    });

    it('should reject unknown includeRuntimeContext keys', async () => {
      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        runtimeContext: { userId: 'user-123' },
        telemetry: {
          includeRuntimeContext: {
            // @ts-expect-error includeRuntimeContext only supports runtimeContext properties
            unknown: true,
          },
        },
      });
    });

    describe('prepareStep', () => {
      it('should expose default runtimeContext type', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          prepareStep: ({
            instructions,
            initialInstructions,
            initialMessages,
            responseMessages,
            runtimeContext,
            toolsContext,
          }) => {
            expectTypeOf(instructions).toEqualTypeOf<
              Instructions | undefined
            >();
            expectTypeOf(initialInstructions).toEqualTypeOf<
              Instructions | undefined
            >();
            expectTypeOf(initialMessages).toEqualTypeOf<Array<ModelMessage>>();
            expectTypeOf(responseMessages).toEqualTypeOf<
              Array<ResponseMessage>
            >();
            expectTypeOf(runtimeContext).toEqualTypeOf<Context>();
            expectTypeOf(toolsContext).toEqualTypeOf<{}>();

            return {};
          },
        });
      });

      it('should accept empty runtimeContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          runtimeContext: {},
          prepareStep: ({ runtimeContext, toolsContext }) => {
            expectTypeOf(runtimeContext).toEqualTypeOf<{}>();
            expectTypeOf(toolsContext).toEqualTypeOf<{}>();

            return {};
          },
        });
      });

      it('should accept arbitrary runtimeContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          runtimeContext: { someValue: 'value' },
          prepareStep: ({ runtimeContext, toolsContext }) => {
            expectTypeOf(runtimeContext).toMatchObjectType<{
              someValue: string;
            }>();
            expectTypeOf(toolsContext).toEqualTypeOf<{}>();

            return {};
          },
        });
      });

      it('should accept user runtimeContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          runtimeContext: { telemetryId: '123' },
          prepareStep: ({ runtimeContext, toolsContext }) => {
            expectTypeOf(runtimeContext).toMatchObjectType<{
              telemetryId: string;
            }>();
            expectTypeOf(toolsContext).toEqualTypeOf<{}>();

            return {};
          },
        });
      });

      it('should accept sandbox overrides', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          prepareStep: () => ({
            experimental_sandbox: {
              description: 'test sandbox',
              run: async () => ({
                exitCode: 0,
                stdout: 'ok',
                stderr: '',
              }),
              readFile: async () => null,
              readBinaryFile: async () => null,
              readTextFile: async () => null,
              writeFile: async () => {},
              writeBinaryFile: async () => {},
              writeTextFile: async () => {},
              stat: async () => null,
              listDirectory: async () => null,
              deleteFile: async () => false,
              spawn: async () => {
                throw new Error('spawn is not implemented in this mock.');
              },
            },
          }),
        });
      });

      it('should accept model call setting overrides', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          prepareStep: () => ({
            maxOutputTokens: 100,
            temperature: 0,
            topP: 0.9,
            topK: 40,
            presencePenalty: 0,
            frequencyPenalty: 0,
            stopSequences: ['stop'],
            seed: 0,
            reasoning: 'max',
          }),
        });
      });
    });

    it('should pass the runtimeContext type into toolApproval callbacks', async () => {
      type RC = { tenantId: string };

      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        tools: mixedTools,
        toolsContext: { weather: { weatherApiKey: 'k' } },
        runtimeContext: { tenantId: 'acme' } as RC,
        toolApproval: ({ runtimeContext }) => {
          expectTypeOf(runtimeContext).toEqualTypeOf<RC>();
          return 'not-applicable';
        },
      });

      streamText({
        model: new MockLanguageModelV4(),
        prompt: 'Hello',
        tools: mixedTools,
        toolsContext: { weather: { weatherApiKey: 'k' } },
        runtimeContext: { tenantId: 'acme' } as RC,
        toolApproval: {
          weather: (_input, { runtimeContext }) => {
            expectTypeOf(runtimeContext).toEqualTypeOf<RC>();
            return 'not-applicable';
          },
        },
      });
    });
  });

  describe('toolsContext', () => {
    describe('no tools', () => {
      it('should reject toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          // @ts-expect-error toolsContext is not accepted when no tools are provided
          toolsContext: {},
        });
      });
    });

    describe('single tool without contextSchema', () => {
      it('should reject toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: toolWithoutContext,
          // @ts-expect-error toolsContext is not accepted when no tools require it
          toolsContext: {},
        });
      });
    });

    describe('single tool with fully optional contextSchema', () => {
      it('should reject no toolsContext', async () => {
        // @ts-expect-error toolsContext is required when a tool has contextSchema
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: toolWithFullyOptionalContext,
        });
      });

      it('should accept empty toolsContext entry', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: toolWithFullyOptionalContext,
          toolsContext: { weather: {} },
        });
      });
    });

    describe('single tool with optional context object', () => {
      it('should accept no toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: toolWithOptionalContextObject,
        });
      });

      it('should accept empty toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: toolWithOptionalContextObject,
          toolsContext: {},
        });
      });

      it('should accept undefined toolsContext entry', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: toolWithOptionalContextObject,
          toolsContext: { weather: undefined },
        });
      });

      it('should accept defined toolsContext entry', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: toolWithOptionalContextObject,
          toolsContext: { weather: { weatherApiKey: 'key' } },
        });
      });

      it('should reject missing required fields when context object is provided', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: toolWithOptionalContextObject,
          // @ts-expect-error missing required weather.weatherApiKey
          toolsContext: { weather: {} },
        });
      });
    });

    describe('two tools with contextSchema', () => {
      it('should reject no toolsContext', async () => {
        // @ts-expect-error toolsContext is required when tools have contextSchema
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: twoToolsWithContext,
        });
      });

      it('should reject empty toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: twoToolsWithContext,
          // @ts-expect-error missing required weather and db tool contexts
          toolsContext: {},
        });
      });

      it('should reject wrong toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: twoToolsWithContext,
          // @ts-expect-error missing required weather and db tool contexts
          toolsContext: { wrong: 'value' },
        });
      });

      it('should accept valid toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: twoToolsWithContext,
          toolsContext: {
            weather: { weatherApiKey: 'key' },
            db: { dbUrl: 'url' },
          },
        });
      });
    });

    describe('mixed tools', () => {
      it('should reject no toolsContext', async () => {
        // @ts-expect-error toolsContext is required when at least one tool has contextSchema
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: mixedTools,
        });
      });

      it('should reject empty toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: mixedTools,
          // @ts-expect-error missing required weather tool context
          toolsContext: {},
        });
      });

      it('should reject wrong toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: mixedTools,
          // @ts-expect-error missing required weather tool context
          toolsContext: { wrong: 'value' },
        });
      });

      it('should accept valid toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: mixedTools,
          toolsContext: { weather: { weatherApiKey: 'key' } },
        });
      });
    });

    describe('prepareStep', () => {
      it('should expose toolsContext separately in prepareStep', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: mixedTools,
          toolsContext: { weather: { weatherApiKey: 'key' } },
          prepareStep: ({ runtimeContext, toolsContext }) => {
            expectTypeOf(runtimeContext).toEqualTypeOf<Context>();
            expectTypeOf(toolsContext).toEqualTypeOf<{
              weather: {
                weatherApiKey: string;
              };
            }>();

            return {};
          },
        });
      });

      it('should reject empty toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: mixedTools,
          // @ts-expect-error missing required weather tool context
          toolsContext: {},
          prepareStep: ({ runtimeContext, toolsContext }) => {
            expectTypeOf(runtimeContext).toEqualTypeOf<Context>();
            expectTypeOf(toolsContext).toEqualTypeOf<{
              weather: {
                weatherApiKey: string;
              };
            }>();

            return {};
          },
        });
      });

      it('should reject wrong toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: mixedTools,
          // @ts-expect-error missing required weather.weatherApiKey
          toolsContext: { weather: { wrong: 'value' } },
          prepareStep: ({ runtimeContext, toolsContext }) => {
            expectTypeOf(runtimeContext).toEqualTypeOf<Context>();
            expectTypeOf(toolsContext).toEqualTypeOf<{
              weather: {
                weatherApiKey: string;
              };
            }>();

            return {};
          },
        });
      });
    });

    describe('no tools with prepareStep', () => {
      it('should reject toolsContext', async () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          // @ts-expect-error toolsContext is not accepted when no tools are provided
          toolsContext: {},
          prepareStep: ({ runtimeContext, toolsContext }) => {
            expectTypeOf(runtimeContext).toEqualTypeOf<Context>();
            expectTypeOf(toolsContext).toEqualTypeOf<{}>();

            return {};
          },
        });
      });
    });

    describe('prepareRetry', () => {
      it('should expose retry attempt context, tools, and runtimeContext types', () => {
        streamText({
          model: new MockLanguageModelV4(),
          prompt: 'Hello',
          tools: mixedTools,
          toolsContext: { weather: { weatherApiKey: 'key' } },
          runtimeContext: { traceId: '123' },
          maxRetries: Infinity,
          prepareRetry: ({ errorSource, runtimeContext }) => {
            expectTypeOf(errorSource).toEqualTypeOf<'request' | 'stream'>();
            expectTypeOf(runtimeContext).toMatchObjectType<{
              traceId: string;
            }>();

            return {
              activeTools: ['weather'],
              delay: 0,
            };
          },
        });
      });
    });
  });
});
