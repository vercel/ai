import type { Experimental_BatchV4 as BatchV4 } from '@ai-sdk/provider';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  convertArrayToReadableStream,
  convertAsyncIterableToArray,
} from '@ai-sdk/provider-utils/test';
import {
  context,
  createTraceState,
  metrics,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Span,
  type SpanOptions,
  type Tracer,
} from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import {
  AggregationTemporality,
  DataPointType,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { z } from 'zod/v4';
import {
  DownloadError,
  embed,
  embedMany,
  experimental_cancelBatch as cancelBatch,
  experimental_getBatchResults as getBatchResults,
  experimental_getBatchStatus as getBatchStatus,
  experimental_listBatches as listBatches,
  experimental_startBatch as startBatch,
  experimental_createSteering,
  experimental_decide,
  experimental_evaluate,
  experimental_extract,
  generateObject,
  generateText,
  isStepCount,
  streamObject,
  streamText,
  tool,
  type GenerateTextEndEvent,
  type Telemetry,
} from 'ai';
import {
  Experimental_DecisionMockModelV4,
  Experimental_ExtractionMockModelV4,
  MockEmbeddingModelV4,
  MockLanguageModelV4,
} from 'ai/test';
import { OpenTelemetryIdGenerator } from './durable-span-ids';
import { OpenTelemetry, type EnrichSpan } from './open-telemetry';

type MockSpan = Span & {
  name: string;
  attributes: Attributes;
  events: Array<{ name: string; attributes?: Attributes }>;
  ended: boolean;
  status: { code: number; message?: string } | undefined;
  exceptions: unknown[];
};

function createMockSpan(name?: string): MockSpan {
  const span: MockSpan = {
    name: name ?? '',
    attributes: {},
    events: [],
    ended: false,
    status: undefined,
    exceptions: [],
    spanContext: () => ({
      traceId: 'trace-1',
      spanId: 'span-1',
      traceFlags: 1,
    }),
    setAttribute: vi.fn((key: string, value) => {
      span.attributes[key] = value;
      return span;
    }),
    setAttributes: vi.fn((attrs: Attributes) => {
      Object.assign(span.attributes, attrs);
      return span;
    }),
    addEvent: vi.fn((eventName: string, attrs?: Attributes) => {
      span.events.push({ name: eventName, attributes: attrs });
      return span;
    }),
    addLink: vi.fn(() => span),
    addLinks: vi.fn(() => span),
    setStatus: vi.fn(status => {
      span.status = status;
      return span;
    }),
    updateName: vi.fn(() => span),
    end: vi.fn(() => {
      span.ended = true;
    }),
    isRecording: vi.fn(() => true),
    recordException: vi.fn(exception => {
      span.exceptions.push(exception);
    }),
  };
  return span;
}

interface MockTracer extends Tracer {
  spans: MockSpan[];
}

function createMockTracer(): MockTracer {
  const tracer: MockTracer = {
    spans: [],
    startSpan: vi.fn((name: string, _options?, _context?) => {
      const span = createMockSpan(name);
      tracer.spans.push(span);
      return span;
    }),
    startActiveSpan: vi.fn() as Tracer['startActiveSpan'],
  };
  return tracer;
}

function createSdkTracer() {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  });

  return {
    exporter,
    tracer: provider.getTracer('test-tracer'),
  };
}

function getExportedSpan(exporter: InMemorySpanExporter, name: string) {
  const span = exporter.getFinishedSpans().find(span => span.name === name);
  expect(span).toBeDefined();
  return span!;
}

function getStartSpanAttributes(
  tracer: MockTracer,
  callIndex: number,
): Attributes {
  const mock = tracer.startSpan as ReturnType<typeof vi.fn>;
  return (
    (mock.mock.calls[callIndex][1] as SpanOptions | undefined)?.attributes ?? {}
  );
}

function getSpanStartAttributes(
  tracer: MockTracer,
  span: MockSpan,
): Attributes {
  return getStartSpanAttributes(tracer, tracer.spans.indexOf(span));
}

function serializeSpan(span: MockSpan, tracer: MockTracer) {
  const spanIndex = tracer.spans.indexOf(span);
  const initAttributes =
    spanIndex >= 0 ? getStartSpanAttributes(tracer, spanIndex) : {};

  return {
    name: span.name,
    ended: span.ended,
    ...(span.status ? { status: span.status } : {}),
    initAttributes,
    runtimeAttributes: span.attributes,
    ...(span.events.length > 0 ? { events: span.events } : {}),
    ...(span.exceptions.length > 0 ? { exceptions: span.exceptions } : {}),
  };
}

function serializeTrace(tracer: MockTracer) {
  return tracer.spans.map(span => serializeSpan(span, tracer));
}

function parseJsonAttributes(
  attrs: Attributes,
  ...keys: string[]
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const value = attrs[key];
    if (typeof value === 'string') {
      try {
        result[key] = JSON.parse(value);
      } catch {
        result[key] = value;
      }
    }
  }
  return result;
}

let callId: string;
let callIdCounter = 0;

function telemetryFields() {
  return {
    recordInputs: undefined,
    recordOutputs: undefined,
    functionId: undefined,
  };
}

const model = { provider: 'openai.chat', modelId: 'gpt-4' };

function makeOnStartEvent(overrides?: Record<string, unknown>) {
  return {
    callId,
    operationId: 'ai.generateText',
    provider: model.provider,
    modelId: model.modelId,
    instructions: undefined,
    messages: [{ role: 'user', content: 'Hello' }],
    tools: undefined,
    toolChoice: undefined,
    activeTools: undefined,
    toolOrder: undefined,
    maxOutputTokens: 100,
    temperature: 0.7,
    topP: undefined,
    topK: undefined,
    presencePenalty: undefined,
    frequencyPenalty: undefined,
    stopSequences: undefined,
    seed: undefined,
    maxRetries: 2,
    timeout: undefined,
    headers: undefined,
    providerOptions: undefined,
    stopWhen: undefined,
    output: undefined,
    abortSignal: undefined,
    include: undefined,
    toolsContext: {},
    ...telemetryFields(),
    runtimeContext: {},
    ...overrides,
  } as Parameters<
    NonNullable<Telemetry['experimental_durable']>['captureContext']
  >[0];
}

function makeStepStartEvent(overrides?: Record<string, unknown>) {
  return {
    callId,
    provider: model.provider,
    modelId: model.modelId,
    stepNumber: 0,
    instructions: undefined,
    messages: [],
    tools: undefined,
    toolChoice: undefined,
    activeTools: undefined,
    toolOrder: undefined,
    steps: [],
    providerOptions: undefined,
    abortSignal: undefined,
    include: undefined,
    output: undefined,
    runtimeContext: {},
    ...telemetryFields(),
    toolsContext: {},
    promptMessages: undefined,
    stepTools: undefined,
    stepToolChoice: undefined,
    ...overrides,
  } as Parameters<NonNullable<Telemetry['onStepStart']>>[0];
}

function makeLanguageModelCallStartEvent(overrides?: Record<string, unknown>) {
  return {
    callId,
    provider: model.provider,
    modelId: model.modelId,
    instructions: undefined,
    messages: [],
    tools: undefined,
    ...overrides,
  } as Parameters<NonNullable<Telemetry['onLanguageModelCallStart']>>[0];
}

function makeLanguageModelCallEndEvent(overrides?: Record<string, unknown>) {
  return {
    callId,
    provider: model.provider,
    modelId: model.modelId,
    finishReason: 'stop' as const,
    usage: {
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
      inputTokenDetails: {
        noCacheTokens: undefined,
        cacheReadTokens: undefined,
        cacheWriteTokens: undefined,
      },
      outputTokenDetails: {
        textTokens: undefined,
        reasoningTokens: undefined,
      },
    },
    content: [{ type: 'text', text: 'Hello world' }],
    responseId: 'test-response-id',
    performance: {
      responseTimeMs: 1000,
      effectiveOutputTokensPerSecond: 20,
      outputTokensPerSecond: undefined,
      inputTokensPerSecond: undefined,
      effectiveTotalTokensPerSecond: 30,
      timeToFirstOutputMs: undefined,
    },
    ...overrides,
  } as Parameters<NonNullable<Telemetry['onLanguageModelCallEnd']>>[0];
}

function makeStepFinishEvent(overrides?: Record<string, unknown>) {
  return {
    callId,
    stepNumber: 0,
    model,
    content: [{ type: 'text' as const, text: 'Hello world' }],
    text: 'Hello world',
    reasoning: [],
    reasoningText: undefined,
    files: [],
    sources: [],
    toolCalls: [],
    staticToolCalls: [],
    dynamicToolCalls: [],
    toolResults: [],
    staticToolResults: [],
    dynamicToolResults: [],
    finishReason: 'stop' as const,
    rawFinishReason: 'stop',
    usage: {
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
      inputTokenDetails: {
        noCacheTokens: undefined,
        cacheReadTokens: undefined,
        cacheWriteTokens: undefined,
      },
      outputTokenDetails: {
        textTokens: undefined,
        reasoningTokens: undefined,
      },
    },
    performance: {
      effectiveOutputTokensPerSecond: 20,
      outputTokensPerSecond: undefined,
      inputTokensPerSecond: undefined,
      effectiveTotalTokensPerSecond: 30,
      stepTimeMs: 1000,
      responseTimeMs: 1000,
      toolExecutionMs: {},
      timeToFirstOutputMs: undefined,
    },
    warnings: undefined,
    request: { body: undefined, messages: [] },
    response: {
      id: 'resp-1',
      modelId: 'gpt-4-0613',
      timestamp: new Date('2025-01-01T00:00:00Z'),
      messages: [],
    },
    providerMetadata: undefined,
    ...telemetryFields(),
    runtimeContext: {},
    toolsContext: {},
    ...overrides,
  } as Parameters<NonNullable<Telemetry['onStepFinish']>>[0];
}

function makeFinishEvent(overrides?: Record<string, unknown>) {
  const { usage, ...restOverrides } = overrides ?? {};
  const stepOverrides = Object.fromEntries(
    Object.entries(restOverrides).filter(([key]) =>
      [
        'providerMetadata',
        'reasoning',
        'reasoningText',
        'request',
        'response',
      ].includes(key),
    ),
  );
  const finalStep = makeStepFinishEvent(stepOverrides);
  const totalUsage = (usage as GenerateTextEndEvent['usage']) ?? {
    inputTokens: 10,
    outputTokens: 20,
    totalTokens: 30,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokenDetails: {
      textTokens: undefined,
      reasoningTokens: undefined,
    },
  };

  return {
    ...finalStep,
    responseMessages: [],
    steps: [finalStep],
    finalStep,
    usage: totalUsage,
    totalUsage,
    ...restOverrides,
  } as Parameters<NonNullable<Telemetry['onEnd']>>[0];
}

function makeToolCallStartEvent(overrides?: Record<string, unknown>) {
  return {
    callId,
    toolCall: {
      type: 'tool-call' as const,
      toolCallId: 'tool-call-1',
      toolName: 'myTool',
      input: { query: 'test' },
    },
    abortSignal: undefined,
    ...telemetryFields(),
    messages: [],
    toolContext: {},
    toolsContext: {},
    ...overrides,
  } as Parameters<NonNullable<Telemetry['onToolExecutionStart']>>[0];
}

function makeToolCallFinishEvent(
  success: boolean,
  overrides?: Record<string, unknown>,
) {
  const base = {
    callId,
    toolCall: {
      type: 'tool-call' as const,
      toolCallId: 'tool-call-1',
      toolName: 'myTool',
      input: { query: 'test' },
    },
    abortSignal: undefined,
    toolExecutionMs: 42,
    ...telemetryFields(),
    messages: [],
    toolContext: {},
    toolsContext: {},
    ...overrides,
  };

  if (success) {
    return {
      ...base,
      toolOutput: {
        type: 'tool-result' as const,
        toolCallId: 'tool-call-1',
        toolName: 'myTool',
        input: { query: 'test' },
        output: { result: 'ok' },
        dynamic: false,
      },
    } as Parameters<NonNullable<Telemetry['onToolExecutionEnd']>>[0];
  }
  return {
    ...base,
    toolOutput: {
      type: 'tool-error' as const,
      toolCallId: 'tool-call-1',
      toolName: 'myTool',
      input: { query: 'test' },
      error: new Error('tool failed'),
      dynamic: false,
    },
  } as Parameters<NonNullable<Telemetry['onToolExecutionEnd']>>[0];
}

describe('OpenTelemetry', () => {
  let tracer: MockTracer;
  let integration: Telemetry;
  let meterProvider: MeterProvider | undefined;

  beforeEach(() => {
    tracer = createMockTracer();
    callId = `test-call-${++callIdCounter}`;
    integration = new OpenTelemetry({ tracer });
  });

  afterEach(async () => {
    if (meterProvider != null) {
      metrics.disable();
      await meterProvider.shutdown();
      meterProvider = undefined;
    }
    vi.restoreAllMocks();
  });

  function createMetricReader() {
    const reader = new PeriodicExportingMetricReader({
      exporter: new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE),
      exportIntervalMillis: 60_000,
    });
    meterProvider = new MeterProvider({ readers: [reader] });
    metrics.setGlobalMeterProvider(meterProvider);
    return reader;
  }

  async function collectInferenceDuration(
    reader: PeriodicExportingMetricReader,
  ) {
    const { resourceMetrics, errors } = await reader.collect();
    expect(errors).toEqual([]);
    const metric = resourceMetrics.scopeMetrics
      .flatMap(scope => scope.metrics)
      .find(
        metric => metric.descriptor.name === 'gen_ai.client.inference.duration',
      );
    expect(metric?.dataPointType).toBe(DataPointType.HISTOGRAM);
    if (metric?.dataPointType !== DataPointType.HISTOGRAM) {
      throw new Error('Missing inference duration histogram');
    }
    return metric;
  }

  describe('provider endpoint attributes', () => {
    it.each(['generate', 'stream', 'generateObject', 'streamObject'] as const)(
      'records the endpoint reported by a %s call without URL secrets',
      async mode => {
        const request = {
          url: 'https://user:password@model.example.test:8443/private?key=secret#fragment',
        };
        const usage = {
          inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        };
        const finishReason = { unified: 'stop' as const, raw: 'stop' };
        const model = new MockLanguageModelV4({
          doGenerate: async () => ({
            content: [{ type: 'text', text: '{"value":"hello"}' }],
            finishReason,
            usage,
            warnings: [],
            request,
          }),
          doStream: async () => ({
            request,
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              { type: 'text-start', id: 'text' },
              { type: 'text-delta', id: 'text', delta: '{"value":"hello"}' },
              { type: 'text-end', id: 'text' },
              { type: 'finish', finishReason, usage },
            ]),
          }),
        });
        const onLanguageModelCallEnd = vi.fn();
        const options = {
          model,
          prompt: 'hello',
          onLanguageModelCallEnd,
          telemetry: {
            integrations: integration,
            recordInputs: false,
            recordOutputs: false,
          },
        };
        if (mode === 'generate') await generateText(options);
        else if (mode === 'stream') await streamText(options).consumeStream();
        else if (mode === 'generateObject')
          await generateObject({
            ...options,
            schema: z.object({ value: z.string() }),
          });
        else
          await convertAsyncIterableToArray(
            streamObject({
              ...options,
              schema: z.object({ value: z.string() }),
            }).partialObjectStream,
          );

        const span = tracer.spans.find(
          span => span.name === 'chat mock-model-id',
        );
        expect(span?.attributes).toMatchObject({
          'server.address': 'model.example.test',
          'server.port': 8443,
        });
        expect(JSON.stringify(span?.attributes)).not.toMatch(
          /password|private|secret|fragment/,
        );
        if (mode === 'generate' || mode === 'stream') {
          expect(onLanguageModelCallEnd).toHaveBeenCalledWith(
            expect.objectContaining({
              request: { url: 'https://model.example.test:8443' },
            }),
          );
        }
      },
    );

    it('does not guess an endpoint from a provider name', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(makeLanguageModelCallEndEvent());
      const span = tracer.spans.find(span => span.name === 'chat gpt-4');
      expect(span?.attributes).not.toHaveProperty('server.address');
      expect(span?.attributes).not.toHaveProperty('server.port');
    });
  });

  describe('inference duration metrics', () => {
    it('exports seconds and model attributes with a meter registered after initialization', async () => {
      metrics.disable();
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(makeLanguageModelCallEndEvent());

      const reader = createMetricReader();
      const endEvent = makeLanguageModelCallEndEvent({
        modelId: 'response-model',
      });
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!({
        ...endEvent,
        performance: { ...endEvent.performance, responseTimeMs: 1234 },
      });
      integration.onStepFinish!(makeStepFinishEvent());
      integration.onEnd!(makeFinishEvent());

      const histogram = await collectInferenceDuration(reader);
      expect(histogram.descriptor.unit).toBe('s');
      expect(histogram.dataPoints).toMatchObject([
        {
          attributes: {
            'gen_ai.operation.name': 'chat',
            'gen_ai.provider.name': 'openai',
            'gen_ai.request.model': 'gpt-4',
            'gen_ai.response.model': 'response-model',
          },
          value: {
            count: 1,
            sum: 1.234,
            buckets: {
              boundaries: [
                0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1.28, 2.56, 5.12,
                10.24, 20.48, 40.96, 81.92,
              ],
            },
          },
        },
      ]);
      expect(histogram.dataPoints[0].attributes).not.toHaveProperty(
        'error.type',
      );
    });

    it('records the full streamed response duration once', async () => {
      let now = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      const reader = createMetricReader();
      let finish!: () => void;
      const result = streamText({
        model: new MockLanguageModelV4({
          doStream: async () => ({
            stream: new ReadableStream({
              start(controller) {
                now += 200;
                controller.enqueue({ type: 'text-start', id: '0' });
                controller.enqueue({
                  type: 'text-delta',
                  id: '0',
                  delta: 'hello',
                });
                finish = () => {
                  now += 1400;
                  controller.enqueue({ type: 'text-end', id: '0' });
                  controller.enqueue({
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: {
                      inputTokens: {
                        total: 2,
                        noCache: 2,
                        cacheRead: 0,
                        cacheWrite: 0,
                      },
                      outputTokens: { total: 1, text: 1, reasoning: 0 },
                    },
                  });
                  controller.close();
                };
              },
            }),
          }),
        }),
        prompt: 'hello',
        telemetry: { integrations: integration },
      });
      const streamReader = result.stream.getReader();
      while ((await streamReader.read()).value?.type !== 'text-delta') {}
      expect((await reader.collect()).resourceMetrics.scopeMetrics).toEqual([]);
      finish();
      while (!(await streamReader.read()).done) {}
      streamReader.releaseLock();

      expect(
        (await collectInferenceDuration(reader)).dataPoints[0].value,
      ).toMatchObject({
        count: 1,
        sum: 1.6,
      });
    });
  });

  describe('onStart (generateText)', () => {
    it('creates root span with correct attributes', () => {
      integration.onStart!(makeOnStartEvent());

      expect(tracer.startSpan).toHaveBeenCalledTimes(1);
      expect(serializeSpan(tracer.spans[0], tracer)).toMatchInlineSnapshot(`
        {
          "ended": false,
          "initAttributes": {
            "gen_ai.input.messages": "[{"role":"user","parts":[{"type":"text","content":"Hello"}]}]",
            "gen_ai.operation.name": "invoke_agent",
            "gen_ai.provider.name": "openai",
            "gen_ai.request.max_tokens": 100,
            "gen_ai.request.model": "gpt-4",
            "gen_ai.request.temperature": 0.7,
          },
          "name": "invoke_agent gpt-4",
          "runtimeAttributes": {},
        }
      `);
    });

    it('sets system_instructions when instructions are provided', () => {
      integration.onStart!(
        makeOnStartEvent({ instructions: 'You are helpful' }),
      );

      const attrs = getStartSpanAttributes(tracer, 0);
      expect(parseJsonAttributes(attrs, 'gen_ai.system_instructions'))
        .toMatchInlineSnapshot(`
        {
          "gen_ai.system_instructions": [
            {
              "content": "You are helpful",
              "type": "text",
            },
          ],
        }
      `);
    });

    it('preserves functionId as gen_ai.agent.name', () => {
      integration.onStart!(
        makeOnStartEvent({
          functionId: 'my-agent',
        }),
      );

      const attrs = getStartSpanAttributes(tracer, 0);
      expect({
        agentName: attrs['gen_ai.agent.name'],
      }).toMatchInlineSnapshot(`
        {
          "agentName": "my-agent",
        }
      `);
    });
  });

  describe('agentSpanName', () => {
    describe.each(['ai.generateText', 'ai.generateObject'])(
      '%s',
      operationId => {
        it.each([
          {
            agentSpanName: undefined,
            functionId: 'my-agent',
            expectedName: 'invoke_agent gpt-4',
          },
          {
            agentSpanName: 'modelId' as const,
            functionId: 'my-agent',
            expectedName: 'invoke_agent gpt-4',
          },
          {
            agentSpanName: 'functionId' as const,
            functionId: 'my-agent',
            expectedName: 'invoke_agent my-agent',
          },
          {
            agentSpanName: 'functionId' as const,
            functionId: undefined,
            expectedName: 'invoke_agent gpt-4',
          },
        ])(
          'uses $expectedName with agentSpanName=$agentSpanName and functionId=$functionId',
          ({ agentSpanName, functionId, expectedName }) => {
            integration = new OpenTelemetry({ tracer, agentSpanName });

            integration.onStart!(makeOnStartEvent({ operationId, functionId }));

            expect(tracer.spans[0].name).toBe(expectedName);
            expect(getStartSpanAttributes(tracer, 0)).toMatchObject({
              'gen_ai.operation.name': 'invoke_agent',
              'gen_ai.request.model': 'gpt-4',
            });
            expect(getStartSpanAttributes(tracer, 0)['gen_ai.agent.name']).toBe(
              functionId,
            );
          },
        );
      },
    );
  });

  describe('onStepStart', () => {
    it('creates agent_step and chat spans with correct attributes', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());

      expect(tracer.startSpan).toHaveBeenCalledTimes(3);
      expect(serializeSpan(tracer.spans[1], tracer)).toMatchInlineSnapshot(`
        {
          "ended": false,
          "initAttributes": {
            "gen_ai.operation.name": "agent_step",
          },
          "name": "step 1",
          "runtimeAttributes": {},
        }
      `);
      expect(serializeSpan(tracer.spans[2], tracer)).toMatchInlineSnapshot(`
        {
          "ended": false,
          "initAttributes": {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "openai",
            "gen_ai.request.max_tokens": 100,
            "gen_ai.request.model": "gpt-4",
            "gen_ai.request.temperature": 0.7,
          },
          "name": "chat gpt-4",
          "runtimeAttributes": {},
        }
      `);
    });

    it('sets gen_ai.input.messages when messages are provided', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(
        makeLanguageModelCallStartEvent({
          messages: [
            {
              role: 'user',
              content: 'Hello',
            },
          ],
        }),
      );

      const attrs = getStartSpanAttributes(tracer, 2);
      expect(parseJsonAttributes(attrs, 'gen_ai.input.messages'))
        .toMatchInlineSnapshot(`
        {
          "gen_ai.input.messages": [
            {
              "parts": [
                {
                  "content": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
        }
      `);
    });

    it('sets gen_ai.system_instructions when instructions are provided', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(
        makeLanguageModelCallStartEvent({
          instructions: 'You are helpful',
        }),
      );

      const attrs = getStartSpanAttributes(tracer, 2);
      expect(parseJsonAttributes(attrs, 'gen_ai.system_instructions'))
        .toMatchInlineSnapshot(`
        {
          "gen_ai.system_instructions": [
            {
              "content": "You are helpful",
              "type": "text",
            },
          ],
        }
      `);
    });

    it('sets gen_ai.tool.definitions when tools provided', () => {
      const tools = [
        { type: 'function', name: 'get_weather', description: 'Get weather' },
      ];
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(
        makeLanguageModelCallStartEvent({ tools }),
      );

      const attrs = getStartSpanAttributes(tracer, 2);
      expect(parseJsonAttributes(attrs, 'gen_ai.tool.definitions'))
        .toMatchInlineSnapshot(`
        {
          "gen_ai.tool.definitions": [
            {
              "description": "Get weather",
              "name": "get_weather",
              "type": "function",
            },
          ],
        }
      `);
    });
  });

  describe('executeLanguageModelCall', () => {
    it('runs the model call inside the active chat span context', async () => {
      let activeSpan: Span | undefined;
      const contextWithSpy = vi
        .spyOn(context, 'with')
        .mockImplementation((nextContext, fn, thisArg, ...args) => {
          activeSpan = trace.getSpan(nextContext) ?? undefined;
          return fn.call(thisArg, ...args);
        });

      try {
        integration.onStart!(makeOnStartEvent());
        integration.onStepStart!(makeStepStartEvent());
        integration.onLanguageModelCallStart!(
          makeLanguageModelCallStartEvent(),
        );

        await expect(
          integration.executeLanguageModelCall!({
            callId,
            execute: async () => 'result',
          }),
        ).resolves.toBe('result');

        const activeSpanRecord = tracer.spans.find(span => span === activeSpan);
        expect(activeSpanRecord?.name).toBe('chat gpt-4');
      } finally {
        contextWithSpy.mockRestore();
      }
    });
  });

  describe('onStepFinish', () => {
    it('sets response attributes and token usage on the chat span', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({ modelId: 'response-model' }),
      );
      integration.onStepFinish!(makeStepFinishEvent());

      expect(serializeSpan(tracer.spans[2], tracer)).toMatchInlineSnapshot(`
        {
          "ended": true,
          "initAttributes": {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "openai",
            "gen_ai.request.max_tokens": 100,
            "gen_ai.request.model": "gpt-4",
            "gen_ai.request.temperature": 0.7,
          },
          "name": "chat gpt-4",
          "runtimeAttributes": {
            "gen_ai.client.operation.duration": 1,
            "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
            "gen_ai.provider.name": "openai",
            "gen_ai.response.finish_reasons": [
              "stop",
            ],
            "gen_ai.response.id": "test-response-id",
            "gen_ai.response.model": "response-model",
            "gen_ai.usage.input_tokens": 10,
            "gen_ai.usage.output_tokens": 20,
          },
        }
      `);
    });

    it('updates provider attribution when the response provider differs', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          provider: 'anthropic.messages',
          modelId: 'fallback-model',
        }),
      );

      expect(tracer.spans[2].attributes).toMatchObject({
        'gen_ai.provider.name': 'anthropic',
        'gen_ai.response.model': 'fallback-model',
      });
    });

    it('omits malformed finish reason arrays on the chat span', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({ finishReason: undefined }),
      );

      expect(
        'gen_ai.response.finish_reasons' in tracer.spans[2].attributes,
      ).toBe(false);
    });

    it('sets GenAI client performance attributes on the chat span', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          performance: {
            responseTimeMs: 1234,
            effectiveOutputTokensPerSecond: 20,
            outputTokensPerSecond: 25,
            inputTokensPerSecond: 10,
            effectiveTotalTokensPerSecond: 30,
            timeToFirstOutputMs: 345,
            timeBetweenOutputChunksMs: {
              min: 10,
              p10: 20,
              median: 50,
              avg: 67,
              p90: 90,
              max: 100,
            },
          },
        }),
      );

      expect({
        duration:
          tracer.spans[2].attributes['gen_ai.client.operation.duration'],
        timeToFirstChunk:
          tracer.spans[2].attributes[
            'gen_ai.client.operation.time_to_first_chunk'
          ],
        timePerOutputChunk:
          tracer.spans[2].attributes[
            'gen_ai.client.operation.time_per_output_chunk'
          ],
      }).toMatchInlineSnapshot(`
        {
          "duration": 1.234,
          "timePerOutputChunk": 0.067,
          "timeToFirstChunk": 0.345,
        }
      `);
    });

    it('formats output messages in SemConv format', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(makeLanguageModelCallEndEvent());
      integration.onStepFinish!(makeStepFinishEvent());

      const chatSpan = tracer.spans[2];
      expect(parseJsonAttributes(chatSpan.attributes, 'gen_ai.output.messages'))
        .toMatchInlineSnapshot(`
        {
          "gen_ai.output.messages": [
            {
              "finish_reason": "stop",
              "parts": [
                {
                  "content": "Hello world",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
        }
      `);
    });

    it('includes tool calls in output messages', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          content: [
            {
              type: 'tool-call' as const,
              toolCallId: 'tc1',
              toolName: 'search',
              input: { q: 'test' },
            },
          ],
          finishReason: 'tool-calls',
        }),
      );
      integration.onStepFinish!(
        makeStepFinishEvent({
          text: undefined,
          toolCalls: [
            {
              type: 'tool-call' as const,
              toolCallId: 'tc1',
              toolName: 'search',
              input: { q: 'test' },
            },
          ],
          finishReason: 'tool-calls',
        }),
      );

      const chatSpan = tracer.spans[2];
      expect(parseJsonAttributes(chatSpan.attributes, 'gen_ai.output.messages'))
        .toMatchInlineSnapshot(`
        {
          "gen_ai.output.messages": [
            {
              "finish_reason": "tool_call",
              "parts": [
                {
                  "arguments": {
                    "q": "test",
                  },
                  "id": "tc1",
                  "name": "search",
                  "type": "tool_call",
                },
              ],
              "role": "assistant",
            },
          ],
        }
      `);
    });

    it('records provider-executed tool results and observed definitions', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(
        makeLanguageModelCallStartEvent({
          tools: [{ type: 'provider', name: 'mcp', id: 'openai.mcp' }],
        }),
      );
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          content: [
            {
              type: 'tool-call' as const,
              toolCallId: 'tc1',
              toolName: 'mcp.ask_question',
              input: { question: 'What is this repository?' },
              providerExecuted: true,
              dynamic: true,
            },
            {
              type: 'tool-result' as const,
              toolCallId: 'tc1',
              toolName: 'mcp.ask_question',
              input: { question: 'What is this repository?' },
              output: { answer: 'An AI SDK repository.' },
              providerExecuted: true,
              dynamic: true,
            },
          ],
        }),
      );

      const chatSpan = tracer.spans[2];
      expect({
        ...parseJsonAttributes(chatSpan.attributes, 'gen_ai.output.messages'),
        ...parseJsonAttributes(chatSpan.attributes, 'gen_ai.tool.definitions'),
      }).toMatchInlineSnapshot(`
        {
          "gen_ai.output.messages": [
            {
              "finish_reason": "stop",
              "parts": [
                {
                  "arguments": {
                    "question": "What is this repository?",
                  },
                  "id": "tc1",
                  "name": "mcp.ask_question",
                  "type": "tool_call",
                },
                {
                  "id": "tc1",
                  "response": {
                    "answer": "An AI SDK repository.",
                  },
                  "type": "tool_call_response",
                },
              ],
              "role": "assistant",
            },
          ],
          "gen_ai.tool.definitions": [
            {
              "id": "openai.mcp",
              "name": "mcp",
              "type": "provider",
            },
            {
              "name": "mcp.ask_question",
              "type": "extension",
            },
          ],
        }
      `);

      expect(serializeSpan(tracer.spans[3], tracer)).toMatchInlineSnapshot(`
        {
          "ended": true,
          "initAttributes": {
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.call.arguments": "{"question":"What is this repository?"}",
            "gen_ai.tool.call.id": "tc1",
            "gen_ai.tool.name": "mcp.ask_question",
            "gen_ai.tool.type": "extension",
          },
          "name": "execute_tool mcp.ask_question",
          "runtimeAttributes": {
            "gen_ai.tool.call.result": "{"answer":"An AI SDK repository."}",
          },
        }
      `);
      const mock = tracer.startSpan as ReturnType<typeof vi.fn>;
      expect(trace.getSpan(mock.mock.calls[3][2])).toBe(chatSpan);
    });

    it('records only the final provider-executed tool result', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          content: [
            {
              type: 'tool-call' as const,
              toolCallId: 'tc1',
              toolName: 'code_execution',
              input: { code: '1 + 1' },
              providerExecuted: true,
            },
            {
              type: 'tool-result' as const,
              toolCallId: 'tc1',
              toolName: 'code_execution',
              input: { code: '1 + 1' },
              output: { value: 'running' },
              providerExecuted: true,
              preliminary: true,
            },
            {
              type: 'tool-result' as const,
              toolCallId: 'tc1',
              toolName: 'code_execution',
              input: { code: '1 + 1' },
              output: { value: 2 },
              providerExecuted: true,
            },
          ],
        }),
      );

      expect(tracer.spans[3].attributes['gen_ai.tool.call.result']).toBe(
        '{"value":2}',
      );
    });

    it('records provider-executed tool errors on the observed span', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      const error = new Error('provider tool failed');
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          content: [
            {
              type: 'tool-call' as const,
              toolCallId: 'tc1',
              toolName: 'web_search',
              input: { query: 'AI SDK' },
              providerExecuted: true,
            },
            {
              type: 'tool-error' as const,
              toolCallId: 'tc1',
              toolName: 'web_search',
              input: { query: 'AI SDK' },
              error,
              providerExecuted: true,
              dynamic: true,
            },
          ],
        }),
      );

      const toolSpan = tracer.spans[3];
      expect(toolSpan.status).toEqual({
        code: SpanStatusCode.ERROR,
        message: 'provider tool failed',
      });
      expect(toolSpan.exceptions).toHaveLength(1);
      expect(toolSpan.attributes['gen_ai.tool.call.result']).toBeUndefined();
    });

    it('keeps deferred provider tool calls visible before their result arrives', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          content: [
            {
              type: 'tool-call' as const,
              toolCallId: 'tc1',
              toolName: 'code_execution',
              input: { code: '1 + 1' },
              providerExecuted: true,
            },
          ],
        }),
      );

      const toolSpan = tracer.spans[3];
      expect(toolSpan.name).toBe('execute_tool code_execution');
      expect(toolSpan.ended).toBe(true);
      expect(toolSpan.attributes['gen_ai.tool.call.result']).toBeUndefined();

      integration.onStepFinish!(makeStepFinishEvent());
      integration.onStepStart!(makeStepStartEvent({ steps: [{}] }));
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          content: [
            {
              type: 'tool-result' as const,
              toolCallId: 'tc1',
              toolName: 'code_execution',
              input: { code: '1 + 1' },
              output: { value: 2 },
              providerExecuted: true,
            },
          ],
        }),
      );

      expect(
        tracer.spans.filter(span => span.name.startsWith('execute_tool')),
      ).toHaveLength(1);
      expect(
        parseJsonAttributes(
          tracer.spans[5].attributes,
          'gen_ai.output.messages',
        ),
      ).toMatchInlineSnapshot(`
        {
          "gen_ai.output.messages": [
            {
              "finish_reason": "stop",
              "parts": [
                {
                  "id": "tc1",
                  "response": {
                    "value": 2,
                  },
                  "type": "tool_call_response",
                },
              ],
              "role": "assistant",
            },
          ],
        }
      `);
    });

    it('sets cache token attributes when available', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          usage: {
            inputTokens: 100,
            outputTokens: 50,
            totalTokens: 150,
            inputTokenDetails: {
              noCacheTokens: 70,
              cacheReadTokens: 20,
              cacheWriteTokens: 10,
            },
            outputTokenDetails: {
              textTokens: 40,
              reasoningTokens: 10,
            },
          },
        }),
      );
      integration.onStepFinish!(
        makeStepFinishEvent({
          usage: {
            inputTokens: 100,
            outputTokens: 50,
            totalTokens: 150,
            inputTokenDetails: {
              noCacheTokens: 70,
              cacheReadTokens: 20,
              cacheWriteTokens: 10,
            },
            outputTokenDetails: {
              textTokens: 40,
              reasoningTokens: 10,
            },
          },
        }),
      );

      const chatSpan = tracer.spans[2];
      expect({
        inputTokens: chatSpan.attributes['gen_ai.usage.input_tokens'],
        outputTokens: chatSpan.attributes['gen_ai.usage.output_tokens'],
        cacheRead: chatSpan.attributes['gen_ai.usage.cache_read.input_tokens'],
        cacheCreation:
          chatSpan.attributes['gen_ai.usage.cache_creation.input_tokens'],
      }).toMatchInlineSnapshot(`
        {
          "cacheCreation": 10,
          "cacheRead": 20,
          "inputTokens": 100,
          "outputTokens": 50,
        }
      `);
    });
  });

  describe('onToolExecutionStart / onToolExecutionEnd', () => {
    it('creates an execute_tool span with correct attributes', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());

      expect(tracer.spans).toHaveLength(4);
      expect(serializeSpan(tracer.spans[3], tracer)).toMatchInlineSnapshot(`
        {
          "ended": false,
          "initAttributes": {
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.call.arguments": "{"query":"test"}",
            "gen_ai.tool.call.id": "tool-call-1",
            "gen_ai.tool.name": "myTool",
            "gen_ai.tool.type": "function",
          },
          "name": "execute_tool myTool",
          "runtimeAttributes": {},
        }
      `);
    });

    it('uses extension type for provider-executed tools', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onToolExecutionStart!(
        makeToolCallStartEvent({
          toolCall: {
            type: 'tool-call',
            toolCallId: 'tool-call-1',
            toolName: 'mcp.ask_question',
            input: { question: 'What is this repository?' },
            providerExecuted: true,
            dynamic: true,
          },
        }),
      );

      expect(
        getSpanStartAttributes(tracer, tracer.spans[2])['gen_ai.tool.type'],
      ).toBe('extension');
    });

    it('parents chat and execute_tool spans under the same step span', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());

      const mock = tracer.startSpan as ReturnType<typeof vi.fn>;
      expect(mock.mock.calls[2][2]).toBe(mock.mock.calls[3][2]);
    });

    it('parents execute_tool under the root span before a step starts', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());

      const mock = tracer.startSpan as ReturnType<typeof vi.fn>;
      const toolParentContext = mock.mock.calls[1][2];

      expect(trace.getSpan(toolParentContext)).toBe(tracer.spans[0]);
    });

    it('sets gen_ai.tool.call.result on success', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());
      integration.onToolExecutionEnd!(makeToolCallFinishEvent(true));

      expect(serializeSpan(tracer.spans[3], tracer)).toMatchInlineSnapshot(`
        {
          "ended": true,
          "initAttributes": {
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.call.arguments": "{"query":"test"}",
            "gen_ai.tool.call.id": "tool-call-1",
            "gen_ai.tool.name": "myTool",
            "gen_ai.tool.type": "function",
          },
          "name": "execute_tool myTool",
          "runtimeAttributes": {
            "gen_ai.execute_tool.duration": 0.042,
            "gen_ai.tool.call.result": "{"result":"ok"}",
          },
        }
      `);
    });

    it('sets GenAI execute_tool duration on the tool span', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());
      integration.onToolExecutionEnd!(
        makeToolCallFinishEvent(true, { toolExecutionMs: 123 }),
      );

      expect(tracer.spans[3].attributes['gen_ai.execute_tool.duration']).toBe(
        0.123,
      );
    });

    it('records error on tool failure', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());
      integration.onToolExecutionEnd!(makeToolCallFinishEvent(false));

      const toolSpan = tracer.spans[3];
      expect({
        status: toolSpan.status,
        ended: toolSpan.ended,
      }).toMatchInlineSnapshot(`
        {
          "ended": true,
          "status": {
            "code": 2,
            "message": "tool failed",
          },
        }
      `);
    });
  });

  describe('onEnd (generateText)', () => {
    it('sets total usage and output on root span', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onStepFinish!(makeStepFinishEvent());
      integration.onEnd!(makeFinishEvent());

      expect(serializeSpan(tracer.spans[0], tracer)).toMatchInlineSnapshot(`
        {
          "ended": true,
          "initAttributes": {
            "gen_ai.input.messages": "[{"role":"user","parts":[{"type":"text","content":"Hello"}]}]",
            "gen_ai.operation.name": "invoke_agent",
            "gen_ai.provider.name": "openai",
            "gen_ai.request.max_tokens": 100,
            "gen_ai.request.model": "gpt-4",
            "gen_ai.request.temperature": 0.7,
          },
          "name": "invoke_agent gpt-4",
          "runtimeAttributes": {
            "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
            "gen_ai.response.finish_reasons": [
              "stop",
            ],
            "gen_ai.usage.input_tokens": 10,
            "gen_ai.usage.output_tokens": 20,
          },
        }
      `);
    });

    it('formats output messages on root span', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onStepFinish!(makeStepFinishEvent());
      integration.onEnd!(makeFinishEvent());

      const rootSpan = tracer.spans[0];
      expect(parseJsonAttributes(rootSpan.attributes, 'gen_ai.output.messages'))
        .toMatchInlineSnapshot(`
        {
          "gen_ai.output.messages": [
            {
              "finish_reason": "stop",
              "parts": [
                {
                  "content": "Hello world",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
        }
      `);
    });
  });

  describe('onStart (generateObject)', () => {
    it('creates a root span with output.type json', () => {
      integration.onStart!(
        makeOnStartEvent({
          operationId: 'ai.generateObject',
          schema: { type: 'object' },
          schemaName: 'TestSchema',
          schemaDescription: 'A test schema',
          output: 'object',
        }),
      );

      const attrs = getStartSpanAttributes(tracer, 0);
      expect({
        operationName: attrs['gen_ai.operation.name'],
        outputType: attrs['gen_ai.output.type'],
      }).toMatchInlineSnapshot(`
        {
          "operationName": "invoke_agent",
          "outputType": "json",
        }
      `);
    });
  });

  describe('onStart (embed)', () => {
    it('creates an embeddings operation span', () => {
      integration.onStart!(
        makeOnStartEvent({
          operationId: 'ai.embed',
          value: 'test text',
        }),
      );

      expect(serializeSpan(tracer.spans[0], tracer)).toMatchInlineSnapshot(`
        {
          "ended": false,
          "initAttributes": {
            "gen_ai.operation.name": "embeddings",
            "gen_ai.provider.name": "openai",
            "gen_ai.request.model": "gpt-4",
          },
          "name": "embeddings gpt-4",
          "runtimeAttributes": {},
        }
      `);
    });
  });

  describe('onStart (rerank)', () => {
    it('creates a rerank span', () => {
      integration.onStart!(
        makeOnStartEvent({
          operationId: 'ai.rerank',
          documents: [{ text: 'doc1' }],
        }),
      );

      expect(serializeSpan(tracer.spans[0], tracer)).toMatchInlineSnapshot(`
        {
          "ended": false,
          "initAttributes": {
            "gen_ai.operation.name": "rerank",
            "gen_ai.provider.name": "openai",
            "gen_ai.request.model": "gpt-4",
          },
          "name": "rerank gpt-4",
          "runtimeAttributes": {},
        }
      `);
    });
  });

  describe.each([
    { recordInputs: undefined, recordOutputs: undefined },
    { recordInputs: false, recordOutputs: undefined },
    { recordInputs: undefined, recordOutputs: false },
    { recordInputs: false, recordOutputs: false },
  ])(
    'speech and transcription (recordInputs=$recordInputs, recordOutputs=$recordOutputs)',
    ({ recordInputs, recordOutputs }) => {
      it.each(['Hello', ''])(
        'records speech input %j and output metadata',
        text => {
          integration.onStart!({
            callId,
            operationId: 'ai.generateSpeech',
            provider: 'openai.speech',
            modelId: 'gpt-4o-mini-tts',
            text,
            voice: 'alloy',
            outputFormat: 'mp3',
            instructions: undefined,
            speed: undefined,
            language: undefined,
            maxRetries: 2,
            headers: undefined,
            providerOptions: {},
            ...telemetryFields(),
            recordInputs,
            recordOutputs,
          });
          integration.onEnd!({
            callId,
            operationId: 'ai.generateSpeech',
            provider: 'openai.speech',
            modelId: 'gpt-4o-mini-tts',
            text,
            audio: {
              byteLength: 1234,
              mediaType: 'audio/mpeg',
              format: 'mp3',
            },
            usage: { characters: 5 },
            warnings: [],
            providerMetadata: undefined,
            response: {
              timestamp: new Date(0),
              modelId: 'gpt-4o-mini-tts',
            },
            ...telemetryFields(),
            recordInputs,
            recordOutputs,
          });

          expect(tracer.startSpan).toHaveBeenCalledTimes(1);
          expect(tracer.startSpan).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ kind: SpanKind.CLIENT }),
          );
          expect(serializeSpan(tracer.spans[0], tracer)).toMatchObject({
            name: 'ai.generateSpeech gpt-4o-mini-tts',
            ended: true,
            initAttributes: {
              'gen_ai.operation.name': 'ai.generateSpeech',
              'gen_ai.provider.name': 'openai',
              'gen_ai.request.model': 'gpt-4o-mini-tts',
              'gen_ai.output.type': 'speech',
              'gen_ai.request.stream': false,
              ...(recordInputs === false ? {} : { 'ai.request.text': text }),
            },
            runtimeAttributes: {
              ...(recordOutputs === false
                ? {}
                : {
                    'ai.response.audio.size': 1234,
                    'ai.response.audio.media_type': 'audio/mpeg',
                    'ai.response.audio.format': 'mp3',
                  }),
              'gen_ai.usage.characters': 5,
            },
          });
          const attributes = {
            ...getStartSpanAttributes(tracer, 0),
            ...tracer.spans[0].attributes,
          };
          expect(attributes['gen_ai.input.messages']).toBe(
            recordInputs === false
              ? undefined
              : JSON.stringify([
                  { role: 'user', parts: [{ type: 'text', content: text }] },
                ]),
          );
          expect(attributes['gen_ai.output.messages']).toBeUndefined();
          expect(attributes['ai.request.text']).toBe(
            recordInputs === false ? undefined : text,
          );
          expect(attributes['ai.response.audio.size']).toBe(
            recordOutputs === false ? undefined : 1234,
          );
        },
      );

      it.each(['Hello', ''])(
        'records transcription audio metadata and transcript %j',
        text => {
          integration.onStart!({
            callId,
            operationId: 'ai.transcribe',
            provider: 'openai.transcription',
            modelId: 'gpt-4o-transcribe',
            audio: { byteLength: 4321, mediaType: 'audio/mpeg' },
            inputAudioFormat: undefined,
            maxRetries: 2,
            headers: undefined,
            providerOptions: {},
            ...telemetryFields(),
            recordInputs,
            recordOutputs,
          });
          integration.onEnd!({
            callId,
            operationId: 'ai.transcribe',
            provider: 'openai.transcription',
            modelId: 'gpt-4o-transcribe',
            audio: { byteLength: 4321, mediaType: 'audio/mpeg' },
            text,
            segments: [],
            language: 'en',
            durationInSeconds: 1,
            usage: { seconds: 1 },
            warnings: [],
            providerMetadata: undefined,
            response: {
              timestamp: new Date(0),
              modelId: 'gpt-4o-transcribe',
            },
            ...telemetryFields(),
            recordInputs,
            recordOutputs,
          });

          expect(tracer.startSpan).toHaveBeenCalledTimes(1);
          expect(tracer.startSpan).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ kind: SpanKind.CLIENT }),
          );
          expect(serializeSpan(tracer.spans[0], tracer)).toMatchObject({
            name: 'ai.transcribe gpt-4o-transcribe',
            ended: true,
            initAttributes: {
              'gen_ai.output.type': 'text',
              'gen_ai.request.stream': false,
              ...(recordInputs === false
                ? {}
                : {
                    'ai.request.audio.size': 4321,
                    'ai.request.audio.media_type': 'audio/mpeg',
                  }),
            },
            runtimeAttributes: {
              ...(recordOutputs === false ? {} : { 'ai.response.text': text }),
              'gen_ai.usage.seconds': 1,
            },
          });
          const attributes = {
            ...getStartSpanAttributes(tracer, 0),
            ...tracer.spans[0].attributes,
          };
          expect(attributes['gen_ai.output.messages']).toBe(
            recordOutputs === false
              ? undefined
              : JSON.stringify([
                  {
                    role: 'assistant',
                    parts: [{ type: 'text', content: text }],
                  },
                ]),
          );
          expect(attributes['gen_ai.input.messages']).toBeUndefined();
          expect(attributes['ai.response.text']).toBe(
            recordOutputs === false ? undefined : text,
          );
        },
      );

      it.each(['Hello', ''])(
        'records streaming transcript %j through isolated callbacks',
        text => {
          integration.experimental_onStreamTranscriptionStart!({
            callId,
            operationId: 'ai.streamTranscribe',
            provider: 'openai.transcription',
            modelId: 'gpt-realtime-whisper',
            audio: { byteLength: undefined, mediaType: 'audio/pcm' },
            inputAudioFormat: { type: 'audio/pcm', rate: 24000 },
            maxRetries: undefined,
            headers: undefined,
            providerOptions: {},
            ...telemetryFields(),
            recordInputs,
            recordOutputs,
          });
          integration.experimental_onStreamTranscriptionEnd!({
            callId,
            operationId: 'ai.streamTranscribe',
            provider: 'openai.transcription',
            modelId: 'gpt-realtime-whisper',
            audio: { byteLength: 2048, mediaType: 'audio/pcm' },
            text,
            segments: [],
            language: 'en',
            durationInSeconds: 1,
            usage: { inputTokens: 3 },
            warnings: [],
            providerMetadata: undefined,
            response: {
              timestamp: new Date(0),
              modelId: 'gpt-realtime-whisper',
            },
            ...telemetryFields(),
            recordInputs,
            recordOutputs,
          });

          expect(tracer.startSpan).toHaveBeenCalledTimes(1);
          expect(tracer.startSpan).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ kind: SpanKind.CLIENT }),
          );
          expect(serializeSpan(tracer.spans[0], tracer)).toMatchObject({
            name: 'ai.streamTranscribe gpt-realtime-whisper',
            ended: true,
            initAttributes: {
              'gen_ai.output.type': 'text',
              'gen_ai.request.stream': true,
              ...(recordInputs === false
                ? {}
                : { 'ai.request.audio.media_type': 'audio/pcm' }),
            },
            runtimeAttributes: {
              ...(recordInputs === false
                ? {}
                : { 'ai.request.audio.size': 2048 }),
              ...(recordOutputs === false ? {} : { 'ai.response.text': text }),
              'gen_ai.usage.input_tokens': 3,
            },
          });
          const attributes = {
            ...getStartSpanAttributes(tracer, 0),
            ...tracer.spans[0].attributes,
          };
          expect(attributes['gen_ai.output.messages']).toBe(
            recordOutputs === false
              ? undefined
              : JSON.stringify([
                  {
                    role: 'assistant',
                    parts: [{ type: 'text', content: text }],
                  },
                ]),
          );
          expect(attributes['gen_ai.input.messages']).toBeUndefined();
          expect(attributes['ai.response.text']).toBe(
            recordOutputs === false ? undefined : text,
          );
        },
      );
    },
  );

  describe('enrichSpan', () => {
    it('adds custom attributes to created spans', () => {
      const enrichSpan = vi.fn<EnrichSpan>(({ spanType, runtimeContext }) => {
        const userId = runtimeContext?.userId;

        return {
          'custom.span_type': spanType,
          ...(typeof userId === 'string' ? { 'custom.user_id': userId } : {}),
          'gen_ai.operation.name': 'custom_operation',
        };
      });

      integration = new OpenTelemetry({
        tracer,
        enrichSpan,
      });

      integration.onStart!(
        makeOnStartEvent({
          runtimeContext: { userId: 'root-user' },
        }),
      );
      integration.onStepStart!(
        makeStepStartEvent({
          runtimeContext: { userId: 'step-user' },
        }),
      );
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());

      expect(tracer.spans.map(span => getSpanStartAttributes(tracer, span)))
        .toMatchInlineSnapshot(`
        [
          {
            "custom.span_type": "operation",
            "custom.user_id": "root-user",
            "gen_ai.input.messages": "[{"role":"user","parts":[{"type":"text","content":"Hello"}]}]",
            "gen_ai.operation.name": "invoke_agent",
            "gen_ai.provider.name": "openai",
            "gen_ai.request.max_tokens": 100,
            "gen_ai.request.model": "gpt-4",
            "gen_ai.request.temperature": 0.7,
          },
          {
            "custom.span_type": "step",
            "custom.user_id": "step-user",
            "gen_ai.operation.name": "agent_step",
          },
          {
            "custom.span_type": "languageModel",
            "custom.user_id": "step-user",
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "openai",
            "gen_ai.request.max_tokens": 100,
            "gen_ai.request.model": "gpt-4",
            "gen_ai.request.temperature": 0.7,
          },
          {
            "custom.span_type": "tool",
            "custom.user_id": "step-user",
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.call.arguments": "{"query":"test"}",
            "gen_ai.tool.call.id": "tool-call-1",
            "gen_ai.tool.name": "myTool",
            "gen_ai.tool.type": "function",
          },
        ]
      `);

      expect(enrichSpan.mock.calls.map(([args]) => args)).toEqual([
        {
          callId,
          operationId: 'ai.generateText',
          runtimeContext: { userId: 'root-user' },
          spanType: 'operation',
        },
        {
          callId,
          operationId: 'ai.generateText',
          runtimeContext: { userId: 'step-user' },
          spanType: 'step',
        },
        {
          callId,
          operationId: 'ai.generateText',
          runtimeContext: { userId: 'step-user' },
          spanType: 'languageModel',
        },
        {
          callId,
          operationId: 'ai.generateText',
          runtimeContext: { userId: 'step-user' },
          spanType: 'tool',
        },
      ]);
    });

    it('ignores enrichment callback errors', () => {
      integration = new OpenTelemetry({
        tracer,
        enrichSpan: () => {
          throw new Error('custom attribute failure');
        },
      });

      integration.onStart!(makeOnStartEvent());

      expect(getStartSpanAttributes(tracer, 0)).toMatchInlineSnapshot(`
        {
          "gen_ai.input.messages": "[{"role":"user","parts":[{"type":"text","content":"Hello"}]}]",
          "gen_ai.operation.name": "invoke_agent",
          "gen_ai.provider.name": "openai",
          "gen_ai.request.max_tokens": 100,
          "gen_ai.request.model": "gpt-4",
          "gen_ai.request.temperature": 0.7,
        }
      `);
    });
  });

  describe('supplemental attributes', () => {
    it('exports flat runtime context attribute keys', () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({
        tracer: sdkTrace.tracer,
        runtimeContext: true,
      });

      integration.onStart!(
        makeOnStartEvent({
          runtimeContext: { 'foo.bar': 'baz' },
        }),
      );
      integration.onEnd!(makeFinishEvent());

      const rootSpan = getExportedSpan(sdkTrace.exporter, 'invoke_agent gpt-4');
      expect({
        'ai.settings.context.foo.bar':
          rootSpan.attributes['ai.settings.context.foo.bar'],
      }).toMatchInlineSnapshot(`
        {
          "ai.settings.context.foo.bar": "baz",
        }
      `);
    });

    it('exports nested runtime context attributes', () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({
        tracer: sdkTrace.tracer,
        runtimeContext: true,
      });

      integration.onStart!(
        makeOnStartEvent({
          runtimeContext: { foo: { bar: 'baz' } },
        }),
      );
      integration.onEnd!(makeFinishEvent());

      const rootSpan = getExportedSpan(sdkTrace.exporter, 'invoke_agent gpt-4');
      expect({
        'ai.settings.context.foo.bar':
          rootSpan.attributes['ai.settings.context.foo.bar'],
      }).toMatchInlineSnapshot(`
        {
          "ai.settings.context.foo.bar": "baz",
        }
      `);
    });

    it('emits supplemental AI SDK attributes on existing spans when enabled', () => {
      integration = new OpenTelemetry({
        tracer,
        usage: true,
        providerMetadata: true,
        embedding: true,
        reranking: true,
        runtimeContext: true,
        headers: true,
        toolChoice: true,
        schema: true,
      });

      const detailedUsage = {
        inputTokens: 10,
        outputTokens: 20,
        totalTokens: 30,
        inputTokenDetails: {
          noCacheTokens: 7,
          cacheReadTokens: 2,
          cacheWriteTokens: 1,
        },
        outputTokenDetails: {
          textTokens: 15,
          reasoningTokens: 5,
        },
      };

      integration.onStart!(
        makeOnStartEvent({
          headers: { 'x-request-id': 'request-123' },
          runtimeContext: { userId: 'user-123' },
        }),
      );
      integration.onStepStart!(
        makeStepStartEvent({
          stepToolChoice: { type: 'auto' },
        }),
      );
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          usage: detailedUsage,
          providerMetadata: { openai: { response: 'metadata' } },
        }),
      );
      integration.onToolExecutionStart!(makeToolCallStartEvent());
      integration.onToolExecutionEnd!(makeToolCallFinishEvent(true));
      integration.onStepFinish!(
        makeStepFinishEvent({
          usage: detailedUsage,
          providerMetadata: { openai: { response: 'metadata' } },
        }),
      );
      integration.onEnd!(
        makeFinishEvent({
          usage: detailedUsage,
          providerMetadata: { openai: { response: 'metadata' } },
        }),
      );

      expect(serializeTrace(tracer)).toMatchInlineSnapshot(`
        [
          {
            "ended": true,
            "initAttributes": {
              "ai.request.headers.x-request-id": "request-123",
              "ai.settings.context.userId": "user-123",
              "gen_ai.input.messages": "[{"role":"user","parts":[{"type":"text","content":"Hello"}]}]",
              "gen_ai.operation.name": "invoke_agent",
              "gen_ai.provider.name": "openai",
              "gen_ai.request.max_tokens": 100,
              "gen_ai.request.model": "gpt-4",
              "gen_ai.request.temperature": 0.7,
            },
            "name": "invoke_agent gpt-4",
            "runtimeAttributes": {
              "ai.response.providerMetadata": "{"openai":{"response":"metadata"}}",
              "ai.usage.inputTokenDetails.noCacheTokens": 7,
              "ai.usage.outputTokenDetails.reasoningTokens": 5,
              "ai.usage.outputTokenDetails.textTokens": 15,
              "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
              "gen_ai.response.finish_reasons": [
                "stop",
              ],
              "gen_ai.usage.cache_creation.input_tokens": 1,
              "gen_ai.usage.cache_read.input_tokens": 2,
              "gen_ai.usage.input_tokens": 10,
              "gen_ai.usage.output_tokens": 20,
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "ai.prompt.toolChoice": "{"type":"auto"}",
              "ai.request.headers.x-request-id": "request-123",
              "ai.settings.context.userId": "user-123",
              "gen_ai.operation.name": "agent_step",
            },
            "name": "step 1",
            "runtimeAttributes": {
              "ai.response.providerMetadata": "{"openai":{"response":"metadata"}}",
              "ai.usage.inputTokenDetails.noCacheTokens": 7,
              "ai.usage.outputTokenDetails.reasoningTokens": 5,
              "ai.usage.outputTokenDetails.textTokens": 15,
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "chat",
              "gen_ai.provider.name": "openai",
              "gen_ai.request.max_tokens": 100,
              "gen_ai.request.model": "gpt-4",
              "gen_ai.request.temperature": 0.7,
            },
            "name": "chat gpt-4",
            "runtimeAttributes": {
              "ai.response.providerMetadata": "{"openai":{"response":"metadata"}}",
              "ai.usage.inputTokenDetails.noCacheTokens": 7,
              "ai.usage.outputTokenDetails.reasoningTokens": 5,
              "ai.usage.outputTokenDetails.textTokens": 15,
              "gen_ai.client.operation.duration": 1,
              "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
              "gen_ai.provider.name": "openai",
              "gen_ai.response.finish_reasons": [
                "stop",
              ],
              "gen_ai.response.id": "test-response-id",
              "gen_ai.response.model": "gpt-4",
              "gen_ai.usage.cache_creation.input_tokens": 1,
              "gen_ai.usage.cache_read.input_tokens": 2,
              "gen_ai.usage.input_tokens": 10,
              "gen_ai.usage.output_tokens": 20,
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "execute_tool",
              "gen_ai.tool.call.arguments": "{"query":"test"}",
              "gen_ai.tool.call.id": "tool-call-1",
              "gen_ai.tool.name": "myTool",
              "gen_ai.tool.type": "function",
            },
            "name": "execute_tool myTool",
            "runtimeAttributes": {
              "gen_ai.execute_tool.duration": 0.042,
              "gen_ai.tool.call.result": "{"result":"ok"}",
            },
          },
        ]
      `);
    });

    it('only emits explicitly enabled supplemental attributes', () => {
      integration = new OpenTelemetry({
        tracer,
        runtimeContext: true,
        providerMetadata: true,
        usage: true,
      });

      integration.onStart!(
        makeOnStartEvent({
          headers: { authorization: 'secret' },
          runtimeContext: { userId: 'user-123' },
        }),
      );
      integration.onStepStart!(
        makeStepStartEvent({
          promptMessages: [
            { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
          ],
        }),
      );
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(makeLanguageModelCallEndEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());
      integration.onToolExecutionEnd!(makeToolCallFinishEvent(true));
      integration.onStepFinish!(makeStepFinishEvent());
      integration.onEnd!(makeFinishEvent());

      expect(serializeTrace(tracer)).toMatchInlineSnapshot(`
        [
          {
            "ended": true,
            "initAttributes": {
              "ai.settings.context.userId": "user-123",
              "gen_ai.input.messages": "[{"role":"user","parts":[{"type":"text","content":"Hello"}]}]",
              "gen_ai.operation.name": "invoke_agent",
              "gen_ai.provider.name": "openai",
              "gen_ai.request.max_tokens": 100,
              "gen_ai.request.model": "gpt-4",
              "gen_ai.request.temperature": 0.7,
            },
            "name": "invoke_agent gpt-4",
            "runtimeAttributes": {
              "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
              "gen_ai.response.finish_reasons": [
                "stop",
              ],
              "gen_ai.usage.input_tokens": 10,
              "gen_ai.usage.output_tokens": 20,
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "ai.settings.context.userId": "user-123",
              "gen_ai.operation.name": "agent_step",
            },
            "name": "step 1",
            "runtimeAttributes": {},
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "chat",
              "gen_ai.provider.name": "openai",
              "gen_ai.request.max_tokens": 100,
              "gen_ai.request.model": "gpt-4",
              "gen_ai.request.temperature": 0.7,
            },
            "name": "chat gpt-4",
            "runtimeAttributes": {
              "gen_ai.client.operation.duration": 1,
              "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
              "gen_ai.provider.name": "openai",
              "gen_ai.response.finish_reasons": [
                "stop",
              ],
              "gen_ai.response.id": "test-response-id",
              "gen_ai.response.model": "gpt-4",
              "gen_ai.usage.input_tokens": 10,
              "gen_ai.usage.output_tokens": 20,
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "execute_tool",
              "gen_ai.tool.call.arguments": "{"query":"test"}",
              "gen_ai.tool.call.id": "tool-call-1",
              "gen_ai.tool.name": "myTool",
              "gen_ai.tool.type": "function",
            },
            "name": "execute_tool myTool",
            "runtimeAttributes": {
              "gen_ai.execute_tool.duration": 0.042,
              "gen_ai.tool.call.result": "{"result":"ok"}",
            },
          },
        ]
      `);
    });

    it('does not emit disabled supplemental attributes', () => {
      integration = new OpenTelemetry({
        tracer,
        usage: true,
      });

      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());
      integration.onToolExecutionEnd!(makeToolCallFinishEvent(true));
      integration.onStepFinish!(makeStepFinishEvent());
      integration.onEnd!(makeFinishEvent());

      expect(serializeTrace(tracer)).toMatchInlineSnapshot(`
        [
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.input.messages": "[{"role":"user","parts":[{"type":"text","content":"Hello"}]}]",
              "gen_ai.operation.name": "invoke_agent",
              "gen_ai.provider.name": "openai",
              "gen_ai.request.max_tokens": 100,
              "gen_ai.request.model": "gpt-4",
              "gen_ai.request.temperature": 0.7,
            },
            "name": "invoke_agent gpt-4",
            "runtimeAttributes": {
              "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
              "gen_ai.response.finish_reasons": [
                "stop",
              ],
              "gen_ai.usage.input_tokens": 10,
              "gen_ai.usage.output_tokens": 20,
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "agent_step",
            },
            "name": "step 1",
            "runtimeAttributes": {},
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "execute_tool",
              "gen_ai.tool.call.arguments": "{"query":"test"}",
              "gen_ai.tool.call.id": "tool-call-1",
              "gen_ai.tool.name": "myTool",
              "gen_ai.tool.type": "function",
            },
            "name": "execute_tool myTool",
            "runtimeAttributes": {
              "gen_ai.execute_tool.duration": 0.042,
              "gen_ai.tool.call.result": "{"result":"ok"}",
            },
          },
        ]
      `);
    });
  });

  describe('onStepError', () => {
    it('records error on step and chat spans and keeps the root span open for onEnd', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());

      integration.onStepError!({
        ...makeStepStartEvent(),
        error: new Error('step failed'),
      });

      expect(
        tracer.spans.map(s => ({
          name: s.name,
          status: s.status,
          ended: s.ended,
        })),
      ).toMatchInlineSnapshot(`
        [
          {
            "ended": false,
            "name": "invoke_agent gpt-4",
            "status": undefined,
          },
          {
            "ended": true,
            "name": "step 1",
            "status": {
              "code": 2,
              "message": "step failed",
            },
          },
          {
            "ended": true,
            "name": "chat gpt-4",
            "status": {
              "code": 2,
              "message": "step failed",
            },
          },
        ]
      `);

      integration.onEnd!(makeFinishEvent());

      expect(tracer.spans[0].ended).toBe(true);
      expect(tracer.spans[0].status).toBeUndefined();
    });
  });

  describe('onError', () => {
    it('records error on root, step, and chat spans', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());

      integration.onError!({
        callId,
        error: new Error('something went wrong'),
      });

      expect(
        tracer.spans.map(s => ({
          name: s.name,
          status: s.status,
          ended: s.ended,
        })),
      ).toMatchInlineSnapshot(`
        [
          {
            "ended": true,
            "name": "invoke_agent gpt-4",
            "status": {
              "code": 2,
              "message": "something went wrong",
            },
          },
          {
            "ended": true,
            "name": "step 1",
            "status": {
              "code": 2,
              "message": "something went wrong",
            },
          },
          {
            "ended": true,
            "name": "chat gpt-4",
            "status": {
              "code": 2,
              "message": "something went wrong",
            },
          },
        ]
      `);
    });
  });

  describe('generateText integration', () => {
    it('records system instructions on the chat span', async () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });

      await generateText({
        model: new MockLanguageModelV4({
          provider: 'openai.chat',
          modelId: 'gpt-4',
          doGenerate: {
            content: [{ type: 'text', text: 'Hello' }],
            finishReason: { raw: undefined, unified: 'stop' },
            usage: {
              inputTokens: {
                total: 2,
                noCache: 2,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 1,
                text: 1,
                reasoning: undefined,
              },
            },
            warnings: [],
          },
        }),
        system: 'You are helpful',
        prompt: 'Hello',
        telemetry: {
          integrations: integration,
        },
      });

      const chatSpan = getExportedSpan(sdkTrace.exporter, 'chat gpt-4');
      expect(
        parseJsonAttributes(
          chatSpan.attributes,
          'gen_ai.system_instructions',
          'gen_ai.input.messages',
        ),
      ).toMatchInlineSnapshot(`
        {
          "gen_ai.input.messages": [
            {
              "parts": [
                {
                  "content": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "gen_ai.system_instructions": [
            {
              "content": "You are helpful",
              "type": "text",
            },
          ],
        }
      `);
    });

    it('preserves allowed system messages in chat history order', async () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });

      await generateText({
        model: new MockLanguageModelV4({
          provider: 'openai.chat',
          modelId: 'gpt-4',
          doGenerate: {
            content: [{ type: 'text', text: 'Hello' }],
            finishReason: { raw: undefined, unified: 'stop' },
            usage: {
              inputTokens: {
                total: 2,
                noCache: 2,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 1,
                text: 1,
                reasoning: undefined,
              },
            },
            warnings: [],
          },
        }),
        messages: [
          { role: 'user', content: 'First' },
          { role: 'system', content: 'Apply this to the next request' },
          { role: 'user', content: 'Second' },
        ],
        allowSystemInMessages: true,
        telemetry: {
          integrations: integration,
        },
      });

      const chatSpan = getExportedSpan(sdkTrace.exporter, 'chat gpt-4');
      expect(
        parseJsonAttributes(
          chatSpan.attributes,
          'gen_ai.system_instructions',
          'gen_ai.input.messages',
        ),
      ).toMatchInlineSnapshot(`
        {
          "gen_ai.input.messages": [
            {
              "parts": [
                {
                  "content": "First",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "parts": [
                {
                  "content": "Apply this to the next request",
                  "type": "text",
                },
              ],
              "role": "system",
            },
            {
              "parts": [
                {
                  "content": "Second",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
        }
      `);
    });

    it('records output message parts in the order they were produced', async () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });

      await generateText({
        model: new MockLanguageModelV4({
          provider: 'openai.chat',
          modelId: 'gpt-4',
          doGenerate: {
            content: [
              { type: 'text', text: 'Summary of earlier work.' },
              { type: 'reasoning', text: 'I should answer.' },
              { type: 'text', text: 'The answer is 7.' },
            ],
            finishReason: { raw: undefined, unified: 'stop' },
            usage: {
              inputTokens: {
                total: 2,
                noCache: 2,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 1,
                text: 1,
                reasoning: undefined,
              },
            },
            warnings: [],
          },
        }),
        prompt: 'Hello',
        telemetry: {
          integrations: integration,
        },
      });

      const chatSpan = getExportedSpan(sdkTrace.exporter, 'chat gpt-4');
      const rootSpan = getExportedSpan(sdkTrace.exporter, 'invoke_agent gpt-4');
      expect(
        parseJsonAttributes(rootSpan.attributes, 'gen_ai.output.messages'),
      ).toEqual(
        parseJsonAttributes(chatSpan.attributes, 'gen_ai.output.messages'),
      );
      expect(parseJsonAttributes(chatSpan.attributes, 'gen_ai.output.messages'))
        .toMatchInlineSnapshot(`
          {
            "gen_ai.output.messages": [
              {
                "finish_reason": "stop",
                "parts": [
                  {
                    "content": "Summary of earlier work.",
                    "type": "text",
                  },
                  {
                    "content": "I should answer.",
                    "type": "reasoning",
                  },
                  {
                    "content": "The answer is 7.",
                    "type": "text",
                  },
                ],
                "role": "assistant",
              },
            ],
          }
        `);
    });

    it('records step output parts the same way as the next step input', async () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });

      const usage = {
        inputTokens: {
          total: 2,
          noCache: 2,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: {
          total: 1,
          text: 1,
          reasoning: undefined,
        },
      };

      await generateText({
        model: new MockLanguageModelV4({
          provider: 'openai.chat',
          modelId: 'gpt-4',
          doGenerate: [
            {
              content: [
                { type: 'text', text: 'Summary of earlier work.' },
                { type: 'reasoning', text: 'I should look this up.' },
                { type: 'text', text: 'Looking it up now.' },
                {
                  type: 'tool-call',
                  toolCallId: 'call-1',
                  toolName: 'lookup',
                  input: '{"id":7}',
                },
              ],
              finishReason: { raw: undefined, unified: 'tool-calls' },
              usage,
              warnings: [],
            },
            {
              content: [{ type: 'text', text: 'It is seven.' }],
              finishReason: { raw: undefined, unified: 'stop' },
              usage,
              warnings: [],
            },
          ],
        }),
        prompt: 'Find 7',
        tools: {
          lookup: tool({
            inputSchema: z.object({ id: z.number() }),
            execute: async () => 'seven',
          }),
        },
        stopWhen: isStepCount(2),
        telemetry: {
          integrations: integration,
        },
      });

      const [firstChatSpan, secondChatSpan] = sdkTrace.exporter
        .getFinishedSpans()
        .filter(span => span.name === 'chat gpt-4');

      const firstOutput = parseJsonAttributes(
        firstChatSpan.attributes,
        'gen_ai.output.messages',
      )['gen_ai.output.messages'] as Array<{ parts: unknown[] }>;
      const secondInput = parseJsonAttributes(
        secondChatSpan.attributes,
        'gen_ai.input.messages',
      )['gen_ai.input.messages'] as Array<{ role: string; parts: unknown[] }>;

      expect(firstOutput[0].parts).toEqual(
        secondInput.find(message => message.role === 'assistant')?.parts,
      );
      expect(firstOutput[0].parts).toMatchInlineSnapshot(`
        [
          {
            "content": "Summary of earlier work.",
            "type": "text",
          },
          {
            "content": "I should look this up.",
            "type": "reasoning",
          },
          {
            "content": "Looking it up now.",
            "type": "text",
          },
          {
            "arguments": {
              "id": 7,
            },
            "id": "call-1",
            "name": "lookup",
            "type": "tool_call",
          },
        ]
      `);

      const rootSpan = getExportedSpan(sdkTrace.exporter, 'invoke_agent gpt-4');
      expect(parseJsonAttributes(rootSpan.attributes, 'gen_ai.output.messages'))
        .toMatchInlineSnapshot(`
        {
          "gen_ai.output.messages": [
            {
              "finish_reason": "stop",
              "parts": [
                {
                  "content": "Summary of earlier work.",
                  "type": "text",
                },
                {
                  "content": "I should look this up.",
                  "type": "reasoning",
                },
                {
                  "content": "Looking it up now.",
                  "type": "text",
                },
                {
                  "arguments": {
                    "id": 7,
                  },
                  "id": "call-1",
                  "name": "lookup",
                  "type": "tool_call",
                },
                {
                  "id": "call-1",
                  "response": "seven",
                  "type": "tool_call_response",
                },
                {
                  "content": "It is seven.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
        }
      `);
    });

    it('serializes Uint8Array file data in content tool results as base64 in gen_ai.input.messages', async () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });
      const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xff]);
      const base64 = Buffer.from(bytes).toString('base64');

      const usage = {
        inputTokens: {
          total: 2,
          noCache: 2,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: {
          total: 1,
          text: 1,
          reasoning: undefined,
        },
      };

      await generateText({
        model: new MockLanguageModelV4({
          provider: 'openai.chat',
          modelId: 'gpt-4',
          doGenerate: [
            {
              content: [
                {
                  type: 'tool-call',
                  toolCallId: 'call-img',
                  toolName: 'viewImage',
                  input: '{}',
                },
              ],
              finishReason: { raw: undefined, unified: 'tool-calls' },
              usage,
              warnings: [],
            },
            {
              content: [{ type: 'text', text: 'Done.' }],
              finishReason: { raw: undefined, unified: 'stop' },
              usage,
              warnings: [],
            },
          ],
        }),
        prompt: 'Inspect the image.',
        tools: {
          viewImage: tool({
            inputSchema: z.object({}),
            execute: async () => ({ ok: true }),
            toModelOutput: () => ({
              type: 'content',
              value: [
                {
                  type: 'file',
                  mediaType: 'image/png',
                  data: { type: 'data', data: bytes },
                },
              ],
            }),
          }),
        },
        stopWhen: isStepCount(2),
        telemetry: {
          integrations: integration,
        },
      });

      const [, secondChatSpan] = sdkTrace.exporter
        .getFinishedSpans()
        .filter(span => span.name === 'chat gpt-4');

      const rawInputMessages = secondChatSpan.attributes[
        'gen_ai.input.messages'
      ] as string;
      expect(rawInputMessages).toContain(base64);
      expect(rawInputMessages).not.toContain('"0":137');

      const parsed = parseJsonAttributes(
        secondChatSpan.attributes,
        'gen_ai.input.messages',
      )['gen_ai.input.messages'] as Array<{
        role: string;
        parts: Array<{ response?: unknown }>;
      }>;
      const toolMessage = parsed.find(message => message.role === 'tool');
      expect(toolMessage?.parts[0]?.response).toEqual({
        type: 'content',
        value: [
          {
            type: 'file',
            mediaType: 'image/png',
            data: { type: 'data', data: base64 },
          },
        ],
      });
    });
  });

  describe('embed integration', () => {
    it('reports usage only on the provider request span', async () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });

      await embed({
        model: new MockEmbeddingModelV4({
          provider: 'openai',
          modelId: 'text-embedding-model',
          doEmbed: {
            embeddings: [[0.1, 0.2, 0.3]],
            usage: { tokens: 14 },
            warnings: [],
          },
        }),
        value: 'sunny day at the beach',
        telemetry: {
          integrations: integration,
        },
      });

      expect(
        sdkTrace.exporter.getFinishedSpans().map(span => ({
          name: span.name,
          operation: span.attributes['gen_ai.operation.name'],
          inputTokens: span.attributes['gen_ai.usage.input_tokens'],
        })),
      ).toMatchInlineSnapshot(`
        [
          {
            "inputTokens": 14,
            "name": "embeddings text-embedding-model",
            "operation": "embeddings",
          },
          {
            "inputTokens": undefined,
            "name": "embeddings text-embedding-model",
            "operation": "embeddings",
          },
        ]
      `);
    });

    it('reports batched usage only on provider request spans', async () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });

      await embedMany({
        model: new MockEmbeddingModelV4({
          provider: 'openai',
          modelId: 'text-embedding-model',
          maxEmbeddingsPerCall: 2,
          doEmbed: async ({ values }) => ({
            embeddings: values.map(() => [0.1, 0.2, 0.3]),
            usage: { tokens: values.length * 14 },
            warnings: [],
          }),
        }),
        values: ['sunny', 'day', 'beach'],
        telemetry: {
          integrations: integration,
        },
      });

      expect(
        sdkTrace.exporter.getFinishedSpans().map(span => ({
          name: span.name,
          operation: span.attributes['gen_ai.operation.name'],
          inputTokens: span.attributes['gen_ai.usage.input_tokens'],
        })),
      ).toMatchInlineSnapshot(`
        [
          {
            "inputTokens": 28,
            "name": "embeddings text-embedding-model",
            "operation": "embeddings",
          },
          {
            "inputTokens": 14,
            "name": "embeddings text-embedding-model",
            "operation": "embeddings",
          },
          {
            "inputTokens": undefined,
            "name": "embeddings text-embedding-model",
            "operation": "embeddings",
          },
        ]
      `);
    });

    it('omits usage attributes when the provider does not return usage', async () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });

      const result = await embed({
        model: new MockEmbeddingModelV4({
          provider: 'openai',
          modelId: 'text-embedding-model',
          doEmbed: {
            embeddings: [[0.1, 0.2, 0.3]],
            warnings: [],
          },
        }),
        value: 'sunny day at the beach',
        telemetry: {
          integrations: integration,
        },
      });

      expect(result.usage.tokens).toBeNaN();
      expect(sdkTrace.exporter.getFinishedSpans()).toHaveLength(2);

      for (const span of sdkTrace.exporter.getFinishedSpans()) {
        expect('gen_ai.usage.input_tokens' in span.attributes).toBe(false);
      }
    });
  });

  describe('object generation integrations', () => {
    it('records generateObject instructions on the chat span', async () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });

      await generateObject({
        model: new MockLanguageModelV4({
          provider: 'openai.chat',
          modelId: 'gpt-4',
          doGenerate: {
            content: [{ type: 'text', text: '{"answer":"Hello"}' }],
            finishReason: { raw: undefined, unified: 'stop' },
            usage: {
              inputTokens: {
                total: 2,
                noCache: 2,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 1,
                text: 1,
                reasoning: undefined,
              },
            },
            warnings: [],
          },
        }),
        instructions: 'Return a greeting',
        prompt: 'Hello',
        schema: z.object({ answer: z.string() }),
        telemetry: {
          integrations: integration,
        },
      });

      const chatSpan = getExportedSpan(sdkTrace.exporter, 'chat gpt-4');
      expect(
        parseJsonAttributes(
          chatSpan.attributes,
          'gen_ai.system_instructions',
          'gen_ai.input.messages',
        ),
      ).toMatchInlineSnapshot(`
        {
          "gen_ai.input.messages": [
            {
              "parts": [
                {
                  "content": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "gen_ai.system_instructions": [
            {
              "content": "Return a greeting",
              "type": "text",
            },
          ],
        }
      `);
    });

    it('records streamObject instructions on the chat span', async () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });

      const result = streamObject({
        model: new MockLanguageModelV4({
          provider: 'openai.chat',
          modelId: 'gpt-4',
          doStream: {
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              { type: 'text-start', id: '1' },
              {
                type: 'text-delta',
                id: '1',
                delta: '{"answer":"Hello"}',
              },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { raw: undefined, unified: 'stop' },
                usage: {
                  inputTokens: {
                    total: 2,
                    noCache: 2,
                    cacheRead: undefined,
                    cacheWrite: undefined,
                  },
                  outputTokens: {
                    total: 1,
                    text: 1,
                    reasoning: undefined,
                  },
                },
              },
            ]),
          },
        }),
        instructions: 'Return a greeting',
        prompt: 'Hello',
        schema: z.object({ answer: z.string() }),
        telemetry: {
          integrations: integration,
        },
      });

      await convertAsyncIterableToArray(result.partialObjectStream);

      const chatSpan = getExportedSpan(sdkTrace.exporter, 'chat gpt-4');
      expect(
        parseJsonAttributes(
          chatSpan.attributes,
          'gen_ai.system_instructions',
          'gen_ai.input.messages',
        ),
      ).toMatchInlineSnapshot(`
        {
          "gen_ai.input.messages": [
            {
              "parts": [
                {
                  "content": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "gen_ai.system_instructions": [
            {
              "content": "Return a greeting",
              "type": "text",
            },
          ],
        }
      `);
    });
  });

  describe('abort', () => {
    it('closes streamText spans when AbortController aborts the stream', async () => {
      const reader = createMetricReader();
      const abortController = new AbortController();
      let pullCalls = 0;

      const result = streamText({
        abortSignal: abortController.signal,
        model: new MockLanguageModelV4({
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
        telemetry: {
          integrations: integration,
        },
      });

      await result.consumeStream();

      expect(
        tracer.spans.map(span => ({
          name: span.name,
          ended: span.ended,
        })),
      ).toMatchInlineSnapshot(`
        [
          {
            "ended": true,
            "name": "invoke_agent mock-model-id",
          },
          {
            "ended": true,
            "name": "step 1",
          },
          {
            "ended": true,
            "name": "chat mock-model-id",
          },
        ]
      `);
      expect((await collectInferenceDuration(reader)).dataPoints).toMatchObject(
        [
          {
            attributes: { 'error.type': 'AbortError' },
            value: { count: 1 },
          },
        ],
      );
    });
  });

  describe('steering interrupt', () => {
    it.each(['generateText', 'streamText'] as const)(
      'ends the span of the model call that an interrupt cancels in %s',
      async mode => {
        const steering = experimental_createSteering();
        const usage = {
          inputTokens: {
            total: 2,
            noCache: 2,
            cacheRead: 0,
            cacheWrite: 0,
          },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        };
        const interruptAndWaitForAbort = (signal: AbortSignal | undefined) => {
          void steering.steer('Use Paris, Texas instead.', {
            interrupt: true,
          });
          return new Promise<never>((_, reject) => {
            if (signal?.aborted) {
              reject(signal.reason);
            }
            signal?.addEventListener('abort', () => reject(signal.reason), {
              once: true,
            });
          });
        };
        const model: MockLanguageModelV4 = new MockLanguageModelV4({
          doGenerate: async ({ abortSignal }) =>
            model.doGenerateCalls.length === 1
              ? interruptAndWaitForAbort(abortSignal)
              : {
                  content: [{ type: 'text', text: 'It is sunny.' }],
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage,
                  warnings: [],
                },
          doStream: async ({ abortSignal }) =>
            model.doStreamCalls.length === 1
              ? interruptAndWaitForAbort(abortSignal)
              : {
                  stream: convertArrayToReadableStream([
                    { type: 'stream-start', warnings: [] },
                    { type: 'text-start', id: '1' },
                    { type: 'text-delta', id: '1', delta: 'It is sunny.' },
                    { type: 'text-end', id: '1' },
                    {
                      type: 'finish',
                      finishReason: { unified: 'stop', raw: 'stop' },
                      usage,
                    },
                  ]),
                },
        });
        const options = {
          model,
          prompt: 'What is the weather in Paris?',
          experimental_steering: steering,
          telemetry: { integrations: integration },
        };

        if (mode === 'generateText') {
          await generateText(options);
        } else {
          await streamText(options).consumeStream();
        }

        expect(
          tracer.spans.map(span => ({
            name: span.name,
            ended: span.ended,
            status: span.status,
          })),
        ).toEqual([
          {
            name: 'invoke_agent mock-model-id',
            ended: true,
            status: undefined,
          },
          { name: 'step 1', ended: true, status: undefined },
          {
            name: 'chat mock-model-id',
            ended: true,
            status: { code: SpanStatusCode.ERROR },
          },
          { name: 'chat mock-model-id', ended: true, status: undefined },
        ]);
      },
    );
  });

  describe('stream errors', () => {
    it.each([0, 1])(
      'records failed stream attempts when streamRetries is %i',
      async streamRetries => {
        let now = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        const reader = createMetricReader();
        const model = new MockLanguageModelV4({
          provider: 'openai.chat',
          modelId: 'test-model',
          doStream: async () => ({
            stream: new ReadableStream({
              start(controller) {
                const failed = model.doStreamCalls.length === 1;
                now += failed ? 500 : 750;
                if (failed) {
                  controller.enqueue({
                    type: 'error',
                    error: new Error('provider failed'),
                  });
                } else {
                  controller.enqueue({ type: 'text-start', id: '0' });
                  controller.enqueue({
                    type: 'text-delta',
                    id: '0',
                    delta: 'recovered',
                  });
                  controller.enqueue({ type: 'text-end', id: '0' });
                  controller.enqueue({
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: {
                      inputTokens: {
                        total: 2,
                        noCache: 2,
                        cacheRead: 0,
                        cacheWrite: 0,
                      },
                      outputTokens: { total: 1, text: 1, reasoning: 0 },
                    },
                  });
                }
                controller.close();
              },
            }),
          }),
        });
        const result = streamText({
          model,
          prompt: 'hello',
          maxRetries: 0,
          streamRetries,
          onError: () => {},
          telemetry: { integrations: integration },
        });
        await result.consumeStream();

        expect(model.doStreamCalls).toHaveLength(streamRetries + 1);
        const histogram = await collectInferenceDuration(reader);
        expect(histogram.dataPoints).toHaveLength(streamRetries + 1);
        const failure = histogram.dataPoints.find(
          point => point.attributes['error.type'] === '_OTHER',
        );
        expect(failure?.value).toMatchObject({ count: 1, sum: 0.5 });
        if (streamRetries === 1) {
          expect(await result.text).toBe('recovered');
          const success = histogram.dataPoints.find(
            point => point.attributes['error.type'] == null,
          );
          expect(success?.value).toMatchObject({ count: 1, sum: 0.75 });
        }
      },
    );

    it('records and exports streamText spans when the provider stream errors', async () => {
      const reader = createMetricReader();
      const sdkTrace = createSdkTracer();
      const sdkIntegration = new OpenTelemetry({ tracer: sdkTrace.tracer });
      let pullCalls = 0;

      const result = streamText({
        model: new MockLanguageModelV4({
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
                    controller.error(new Error('socket closed'));
                    break;
                }
              },
            }),
          }),
        }),
        prompt: 'test-input',
        telemetry: {
          integrations: sdkIntegration,
        },
      });

      await result.consumeStream();

      const rootSpan = getExportedSpan(
        sdkTrace.exporter,
        'invoke_agent mock-model-id',
      );
      const stepSpan = getExportedSpan(sdkTrace.exporter, 'step 1');
      const chatSpan = getExportedSpan(sdkTrace.exporter, 'chat mock-model-id');

      for (const span of [rootSpan, stepSpan, chatSpan]) {
        expect(span.status.code).toBe(SpanStatusCode.ERROR);
        expect(span.events).toContainEqual(
          expect.objectContaining({ name: 'exception' }),
        );
      }

      expect(stepSpan.parentSpanContext?.spanId).toBe(
        rootSpan.spanContext().spanId,
      );
      expect(chatSpan.parentSpanContext?.spanId).toBe(
        stepSpan.spanContext().spanId,
      );
      expect((await collectInferenceDuration(reader)).dataPoints).toMatchObject(
        [
          {
            attributes: { 'error.type': 'Error' },
            value: { count: 1 },
          },
        ],
      );
    });
  });

  describe('full lifecycle', () => {
    it('creates correct span hierarchy for multi-step tool loop', () => {
      integration.onStart!(makeOnStartEvent());

      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(
        makeLanguageModelCallStartEvent({
          messages: [{ role: 'user', content: 'Hello' }],
        }),
      );
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          finishReason: 'tool-calls',
          content: [
            {
              type: 'tool-call' as const,
              toolCallId: 'tool-call-1',
              toolName: 'myTool',
              input: { query: 'test' },
            },
          ],
        }),
      );
      integration.onToolExecutionStart!(makeToolCallStartEvent());
      integration.onToolExecutionEnd!(makeToolCallFinishEvent(true));
      integration.onStepFinish!(
        makeStepFinishEvent({
          finishReason: 'tool-calls',
          toolCalls: [
            {
              type: 'tool-call' as const,
              toolCallId: 'tool-call-1',
              toolName: 'myTool',
              input: { query: 'test' },
            },
          ],
          text: undefined,
        }),
      );

      integration.onStepStart!(makeStepStartEvent({ steps: [{}] }));
      integration.onLanguageModelCallStart!(
        makeLanguageModelCallStartEvent({
          messages: [{ role: 'assistant', content: 'Tool result received' }],
        }),
      );
      integration.onLanguageModelCallEnd!(makeLanguageModelCallEndEvent());
      integration.onStepFinish!(makeStepFinishEvent({ stepNumber: 1 }));

      integration.onEnd!(makeFinishEvent());

      expect(
        tracer.spans.map(s => ({
          name: s.name,
          ended: s.ended,
        })),
      ).toMatchInlineSnapshot(`
        [
          {
            "ended": true,
            "name": "invoke_agent gpt-4",
          },
          {
            "ended": true,
            "name": "step 1",
          },
          {
            "ended": true,
            "name": "chat gpt-4",
          },
          {
            "ended": true,
            "name": "execute_tool myTool",
          },
          {
            "ended": true,
            "name": "step 2",
          },
          {
            "ended": true,
            "name": "chat gpt-4",
          },
        ]
      `);
    });

    it('full trace snapshot for single-step generateText', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(makeLanguageModelCallEndEvent());
      integration.onStepFinish!(makeStepFinishEvent());
      integration.onEnd!(makeFinishEvent());

      expect(serializeTrace(tracer)).toMatchInlineSnapshot(`
        [
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.input.messages": "[{"role":"user","parts":[{"type":"text","content":"Hello"}]}]",
              "gen_ai.operation.name": "invoke_agent",
              "gen_ai.provider.name": "openai",
              "gen_ai.request.max_tokens": 100,
              "gen_ai.request.model": "gpt-4",
              "gen_ai.request.temperature": 0.7,
            },
            "name": "invoke_agent gpt-4",
            "runtimeAttributes": {
              "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
              "gen_ai.response.finish_reasons": [
                "stop",
              ],
              "gen_ai.usage.input_tokens": 10,
              "gen_ai.usage.output_tokens": 20,
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "agent_step",
            },
            "name": "step 1",
            "runtimeAttributes": {},
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "chat",
              "gen_ai.provider.name": "openai",
              "gen_ai.request.max_tokens": 100,
              "gen_ai.request.model": "gpt-4",
              "gen_ai.request.temperature": 0.7,
            },
            "name": "chat gpt-4",
            "runtimeAttributes": {
              "gen_ai.client.operation.duration": 1,
              "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
              "gen_ai.provider.name": "openai",
              "gen_ai.response.finish_reasons": [
                "stop",
              ],
              "gen_ai.response.id": "test-response-id",
              "gen_ai.response.model": "gpt-4",
              "gen_ai.usage.input_tokens": 10,
              "gen_ai.usage.output_tokens": 20,
            },
          },
        ]
      `);
    });

    it('full trace snapshot for multi-step tool loop', () => {
      integration.onStart!(makeOnStartEvent());

      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({
          finishReason: 'tool-calls',
        }),
      );
      integration.onToolExecutionStart!(makeToolCallStartEvent());
      integration.onToolExecutionEnd!(makeToolCallFinishEvent(true));
      integration.onStepFinish!(
        makeStepFinishEvent({
          finishReason: 'tool-calls',
          toolCalls: [
            {
              type: 'tool-call' as const,
              toolCallId: 'tool-call-1',
              toolName: 'myTool',
              input: { query: 'test' },
            },
          ],
          text: undefined,
        }),
      );

      integration.onStepStart!(makeStepStartEvent({ steps: [{}] }));
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(makeLanguageModelCallEndEvent());
      integration.onStepFinish!(makeStepFinishEvent({ stepNumber: 1 }));

      integration.onEnd!(makeFinishEvent());

      expect(serializeTrace(tracer)).toMatchInlineSnapshot(`
        [
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.input.messages": "[{"role":"user","parts":[{"type":"text","content":"Hello"}]}]",
              "gen_ai.operation.name": "invoke_agent",
              "gen_ai.provider.name": "openai",
              "gen_ai.request.max_tokens": 100,
              "gen_ai.request.model": "gpt-4",
              "gen_ai.request.temperature": 0.7,
            },
            "name": "invoke_agent gpt-4",
            "runtimeAttributes": {
              "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
              "gen_ai.response.finish_reasons": [
                "stop",
              ],
              "gen_ai.usage.input_tokens": 10,
              "gen_ai.usage.output_tokens": 20,
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "agent_step",
            },
            "name": "step 1",
            "runtimeAttributes": {},
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "chat",
              "gen_ai.provider.name": "openai",
              "gen_ai.request.max_tokens": 100,
              "gen_ai.request.model": "gpt-4",
              "gen_ai.request.temperature": 0.7,
            },
            "name": "chat gpt-4",
            "runtimeAttributes": {
              "gen_ai.client.operation.duration": 1,
              "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"tool_call"}]",
              "gen_ai.provider.name": "openai",
              "gen_ai.response.finish_reasons": [
                "tool-calls",
              ],
              "gen_ai.response.id": "test-response-id",
              "gen_ai.response.model": "gpt-4",
              "gen_ai.usage.input_tokens": 10,
              "gen_ai.usage.output_tokens": 20,
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "execute_tool",
              "gen_ai.tool.call.arguments": "{"query":"test"}",
              "gen_ai.tool.call.id": "tool-call-1",
              "gen_ai.tool.name": "myTool",
              "gen_ai.tool.type": "function",
            },
            "name": "execute_tool myTool",
            "runtimeAttributes": {
              "gen_ai.execute_tool.duration": 0.042,
              "gen_ai.tool.call.result": "{"result":"ok"}",
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "agent_step",
            },
            "name": "step 2",
            "runtimeAttributes": {},
          },
          {
            "ended": true,
            "initAttributes": {
              "gen_ai.operation.name": "chat",
              "gen_ai.provider.name": "openai",
              "gen_ai.request.max_tokens": 100,
              "gen_ai.request.model": "gpt-4",
              "gen_ai.request.temperature": 0.7,
            },
            "name": "chat gpt-4",
            "runtimeAttributes": {
              "gen_ai.client.operation.duration": 1,
              "gen_ai.output.messages": "[{"role":"assistant","parts":[{"type":"text","content":"Hello world"}],"finish_reason":"stop"}]",
              "gen_ai.provider.name": "openai",
              "gen_ai.response.finish_reasons": [
                "stop",
              ],
              "gen_ai.response.id": "test-response-id",
              "gen_ai.response.model": "gpt-4",
              "gen_ai.usage.input_tokens": 10,
              "gen_ai.usage.output_tokens": 20,
            },
          },
        ]
      `);
    });

    it('does not use ai.* attribute prefix anywhere', () => {
      integration.onStart!(makeOnStartEvent());
      integration.onStepStart!(makeStepStartEvent());
      integration.onLanguageModelCallStart!(makeLanguageModelCallStartEvent());
      integration.onLanguageModelCallEnd!(makeLanguageModelCallEndEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());
      integration.onToolExecutionEnd!(makeToolCallFinishEvent(true));
      integration.onStepFinish!(makeStepFinishEvent());
      integration.onEnd!(makeFinishEvent());

      for (const span of tracer.spans) {
        for (const key of Object.keys(span.attributes)) {
          expect(key).not.toMatch(/^ai\./);
        }
      }
    });
  });

  describe('durable telemetry', () => {
    function getSpanTimes(exporter: InMemorySpanExporter) {
      const toMs = ([seconds, nanoseconds]: [number, number]) =>
        seconds * 1000 + nanoseconds / 1e6;
      return Object.fromEntries(
        exporter
          .getFinishedSpans()
          .map(span => [span.name, [toMs(span.startTime), toMs(span.endTime)]]),
      );
    }

    it('uses event timestamps for span start and end times', () => {
      const sdkTrace = createSdkTracer();
      integration = new OpenTelemetry({ tracer: sdkTrace.tracer });

      // Epoch times before the process time origin must not be treated as
      // performance.now() values.
      integration.onStart!(makeOnStartEvent({ timestamp: 1_000 }));
      integration.onStepStart!(makeStepStartEvent({ timestamp: 1_100 }));
      integration.onLanguageModelCallStart!(
        makeLanguageModelCallStartEvent({ timestamp: 1_200 }),
      );
      integration.onLanguageModelCallEnd!(
        makeLanguageModelCallEndEvent({ timestamp: 1_300 }),
      );
      integration.onToolExecutionStart!(
        makeToolCallStartEvent({ timestamp: 1_400 }),
      );
      integration.onToolExecutionEnd!(
        makeToolCallFinishEvent(true, { timestamp: 1_500 }),
      );
      integration.onStepEnd!(makeStepFinishEvent({ timestamp: 1_600 }));
      integration.onEnd!(makeFinishEvent({ timestamp: 1_700 }));

      expect(getSpanTimes(sdkTrace.exporter)).toEqual({
        [`invoke_agent ${model.modelId}`]: [1_000, 1_700],
        'step 1': [1_100, 1_600],
        [`chat ${model.modelId}`]: [1_200, 1_300],
        'execute_tool myTool': [1_400, 1_500],
      });
    });

    function createDurableTracer(
      sampler?: ConstructorParameters<typeof OpenTelemetryIdGenerator>[0],
    ) {
      const durable = new OpenTelemetryIdGenerator(sampler);
      const exporter = new InMemorySpanExporter();
      const provider = new BasicTracerProvider({
        idGenerator: durable,
        sampler: durable,
        spanProcessors: [new SimpleSpanProcessor(exporter)],
      });
      return { exporter, tracer: provider.getTracer('test-tracer'), durable };
    }

    it('preserves the parent trace and sampler trace state', async () => {
      const parent = {
        traceId: 'a'.repeat(32),
        spanId: 'b'.repeat(16),
        traceFlags: 1,
        traceState: createTraceState('vendor=parent'),
      };
      const parentContext = trace.setSpanContext(context.active(), parent);
      const active = vi.spyOn(context, 'active').mockReturnValue(parentContext);
      const { tracer, exporter, durable } = createDurableTracer({
        sampler: {
          shouldSample: () => ({
            decision: 2 as const,
            traceState: createTraceState('vendor=sampled'),
            attributes: { 'sampling.attribute': 'preserved' },
          }),
        },
      });
      integration = new OpenTelemetry({ tracer, durable });
      const run =
        (await integration.experimental_durable!.captureContext(
          makeOnStartEvent(),
        ))!;
      active.mockRestore();
      expect(run).toMatchObject({
        traceId: parent.traceId,
        traceFlags: 1,
        traceState: 'vendor=sampled',
        parentSpanContext: { spanId: parent.spanId },
      });
      integration.onLanguageModelCallStart!(
        makeLanguageModelCallStartEvent({
          durableContext: { run, phase: 'live', stepNumber: 0 },
        }),
      );
      integration.onLanguageModelCallEnd!(makeLanguageModelCallEndEvent());
      integration.onStart!(
        makeOnStartEvent({ durableContext: { run, phase: 'replay' } }),
      );
      integration.onStepStart!(makeStepStartEvent());
      integration.onStepEnd!(makeStepFinishEvent());
      integration.onEnd!(makeFinishEvent());

      const spans = exporter.getFinishedSpans();
      expect(spans).toHaveLength(3);
      for (const span of spans) {
        expect(span.spanContext().traceId).toBe(parent.traceId);
        expect(span.spanContext().traceState?.serialize()).toBe(
          'vendor=sampled',
        );
      }
      const root = spans.find(span => span.name.startsWith('invoke_agent'))!;
      expect(root.parentSpanContext?.spanId).toBe(parent.spanId);
      expect(root.attributes['sampling.attribute']).toBe('preserved');
    });

    it('preserves filtered context and headers on live model spans', async () => {
      const { tracer, exporter, durable } = createDurableTracer();
      const enrich = vi.fn(() => undefined);
      integration = new OpenTelemetry({
        tracer,
        durable,
        runtimeContext: true,
        headers: true,
        enrichSpan: enrich,
      });
      const run =
        (await integration.experimental_durable!.captureContext(
          makeOnStartEvent(),
        ))!;
      const runtimeContext = { traceIdentity: { sessionId: 'session-1' } };
      integration.onLanguageModelCallStart!(
        makeLanguageModelCallStartEvent({
          durableContext: {
            run,
            phase: 'live',
            stepNumber: 0,
            runtimeContext,
            headers: { 'x-test': 'value' },
          },
        }),
      );
      integration.onLanguageModelCallEnd!(makeLanguageModelCallEndEvent());
      expect(enrich).toHaveBeenCalledWith(
        expect.objectContaining({ spanType: 'languageModel', runtimeContext }),
      );
      const chat = exporter.getFinishedSpans()[0];
      expect(chat.attributes['ai.request.headers.x-test']).toBe('value');
    });

    it('reuses the captured sampling decision for model and tool spans', async () => {
      const shouldSample = vi.fn(() => ({ decision: 2 as const }));
      const { tracer, exporter, durable } = createDurableTracer({
        sampler: { shouldSample },
      });
      const live = new OpenTelemetry({ tracer, durable });
      const run =
        (await live.experimental_durable.captureContext(makeOnStartEvent()))!;
      live.onLanguageModelCallStart(
        makeLanguageModelCallStartEvent({
          durableContext: { run, phase: 'live', stepNumber: 0 },
        }),
      );
      live.onLanguageModelCallEnd(
        makeLanguageModelCallEndEvent({
          content: [
            {
              type: 'tool-call',
              toolCallId: 'provider-tool',
              toolName: 'search',
              input: {},
              providerExecuted: true,
            },
          ],
        }),
      );
      integration = new OpenTelemetry({ tracer, durable });
      integration.onStart!(
        makeOnStartEvent({ durableContext: { run, phase: 'replay' } }),
      );
      integration.onStepStart!(makeStepStartEvent());
      integration.onToolExecutionStart!(makeToolCallStartEvent());
      integration.onToolExecutionEnd!(makeToolCallFinishEvent(true));
      integration.onStepEnd!(makeStepFinishEvent());
      integration.onEnd!(makeFinishEvent());
      expect(shouldSample).toHaveBeenCalledOnce();
      expect(exporter.getFinishedSpans()).toHaveLength(5);
    });

    it('closes failed durable attempts and a failed retry', async () => {
      const { tracer, exporter, durable } = createDurableTracer();
      const live = new OpenTelemetry({ tracer, durable });
      const run =
        (await live.experimental_durable.captureContext(makeOnStartEvent()))!;
      const event = makeLanguageModelCallStartEvent({
        durableContext: { run, phase: 'live', stepNumber: 0 },
        timestamp: 1_000,
      });
      live.onLanguageModelCallStart(event);
      live.onLanguageModelCallStart({ ...event, timestamp: 1_100 });
      live.onError({ callId, error: new Error('rejected'), timestamp: 1_200 });
      const [failed, retried] = exporter.getFinishedSpans();
      expect(exporter.getFinishedSpans()).toHaveLength(2);
      expect(failed.status.code).toBe(SpanStatusCode.ERROR);
      expect(retried.status.code).toBe(SpanStatusCode.ERROR);
      expect(retried.endTime).toEqual([1, 200_000_000]);
      expect(failed.endTime).toEqual(retried.startTime);
      expect(failed.parentSpanContext).toEqual(retried.parentSpanContext);
      expect(failed.spanContext().spanId).not.toBe(
        retried.spanContext().spanId,
      );
    });
  });
});

describe('OpenTelemetry integration with decide', () => {
  it.each(['deprecated', 'current'] as const)(
    'honors %s subclass hooks with and without super calls',
    async hooks => {
      for (const callSuper of [false, true]) {
        const calls: Array<[string, string]> = [];
        const tracer = createMockTracer();
        class DeprecatedHooksIntegration extends OpenTelemetry {
          override experimental_onEvaluateStart(
            event: Parameters<OpenTelemetry['experimental_onEvaluateStart']>[0],
          ): void {
            calls.push(['start', event.operationId]);
            if (callSuper) super.experimental_onEvaluateStart(event);
          }
          override experimental_onEvaluationModelCallStart(
            event: Parameters<
              OpenTelemetry['experimental_onEvaluationModelCallStart']
            >[0],
          ): void {
            calls.push(['model-start', event.operationId]);
            if (callSuper) super.experimental_onEvaluationModelCallStart(event);
          }
          override experimental_onEvaluationModelCallEnd(
            event: Parameters<
              OpenTelemetry['experimental_onEvaluationModelCallEnd']
            >[0],
          ): void {
            calls.push(['model-end', event.operationId]);
            if (callSuper) super.experimental_onEvaluationModelCallEnd(event);
          }
          override experimental_onEvaluateEnd(
            event: Parameters<OpenTelemetry['experimental_onEvaluateEnd']>[0],
          ): void {
            calls.push(['end', event.operationId]);
            if (callSuper) super.experimental_onEvaluateEnd(event);
          }
        }
        class CurrentHooksIntegration extends OpenTelemetry {
          override experimental_onDecideStart(
            event: Parameters<OpenTelemetry['experimental_onDecideStart']>[0],
          ): void {
            calls.push(['start', event.operationId]);
            if (callSuper) super.experimental_onDecideStart(event);
          }
          override experimental_onDecisionModelCallStart(
            event: Parameters<
              OpenTelemetry['experimental_onDecisionModelCallStart']
            >[0],
          ): void {
            calls.push(['model-start', event.operationId]);
            if (callSuper) super.experimental_onDecisionModelCallStart(event);
          }
          override experimental_onDecisionModelCallEnd(
            event: Parameters<
              OpenTelemetry['experimental_onDecisionModelCallEnd']
            >[0],
          ): void {
            calls.push(['model-end', event.operationId]);
            if (callSuper) super.experimental_onDecisionModelCallEnd(event);
          }
          override experimental_onDecideEnd(
            event: Parameters<OpenTelemetry['experimental_onDecideEnd']>[0],
          ): void {
            calls.push(['end', event.operationId]);
            if (callSuper) super.experimental_onDecideEnd(event);
          }
        }
        const Integration =
          hooks === 'deprecated'
            ? DeprecatedHooksIntegration
            : CurrentHooksIntegration;
        await experimental_decide({
          model: new Experimental_DecisionMockModelV4({
            doDecide: async () => ({
              answers: { refund: { type: 'boolean', probability: 0.9 } },
              warnings: [],
            }),
          }),
          state: 'Please refund me',
          questions: { refund: { type: 'boolean', instructions: 'Refund?' } },
          telemetry: { integrations: new Integration({ tracer }) },
        });
        expect(calls).toEqual([
          ['start', 'ai.decide'],
          ['model-start', 'ai.decide.doDecide'],
          ['model-end', 'ai.decide.doDecide'],
          ['end', 'ai.decide'],
        ]);
        expect(tracer.spans).toHaveLength(callSuper ? 2 : 0);
        for (const span of tracer.spans) {
          expect(span.ended).toBe(true);
          expect(span.end).toHaveBeenCalledOnce();
        }
      }
    },
  );

  it.each([true, false])(
    'serializes decision image bytes with recordInputs=%s',
    async recordInputs => {
      const tracer = createMockTracer();
      const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xff]);
      await experimental_decide({
        model: new Experimental_DecisionMockModelV4({
          doDecide: async () => ({
            answers: { visible: { type: 'boolean', probability: 0.9 } },
            warnings: [],
          }),
        }),
        state: [{ type: 'file', mediaType: 'image/png', data: bytes }],
        questions: {
          visible: { type: 'boolean', instructions: 'Is the product visible?' },
        },
        telemetry: {
          recordInputs,
          integrations: new OpenTelemetry({
            tracer,
            experimental_decision: true,
          }),
        },
      });
      const attributes = tracer.spans.map(
        span => serializeSpan(span, tracer).initAttributes,
      );
      expect(attributes).toHaveLength(2);
      for (const value of attributes) {
        expect(value['ai.decision.state']).toBe(
          recordInputs
            ? '[{"type":"file","mediaType":"image/png","data":"iVBOR///"}]'
            : undefined,
        );
      }
    },
  );

  it.each(['current', 'deprecated'] as const)(
    'creates decision spans through the %s API',
    async api => {
      const tracer = createMockTracer();
      const questions = {
        refund: { type: 'boolean', instructions: 'Refund?' },
      } as const;

      await (api === 'current' ? experimental_decide : experimental_evaluate)({
        model: new Experimental_DecisionMockModelV4({
          doDecide: async () => ({
            answers: { refund: { type: 'boolean', probability: 0.9 } },
            usage: { inputTokens: 12, outputTokens: 2 },
            warnings: [],
            response: {
              id: 'test-response-id',
              modelId: 'mock-model-resolved',
            },
          }),
        }),
        state: { message: 'Please refund me' },
        questions,
        telemetry: {
          integrations: new OpenTelemetry({
            tracer,
            ...(api === 'current'
              ? { experimental_decision: true }
              : { experimental_evaluation: true }),
          }),
        },
      });

      expect(tracer.spans).toHaveLength(2);
      expect(tracer.spans.map(span => serializeSpan(span, tracer)))
        .toMatchInlineSnapshot(`
        [
          {
            "ended": true,
            "initAttributes": {
              "ai.decision.questions": "{"refund":{"type":"boolean","instructions":"Refund?"}}",
              "ai.decision.state": "{"message":"Please refund me"}",
              "gen_ai.operation.name": "decide",
              "gen_ai.provider.name": "mock-provider",
              "gen_ai.request.model": "mock-model-id",
            },
            "name": "decide mock-model-id",
            "runtimeAttributes": {
              "ai.decision.answers": "{"refund":{"type":"boolean","probability":0.9}}",
            },
          },
          {
            "ended": true,
            "initAttributes": {
              "ai.decision.questions": "{"refund":{"type":"boolean","instructions":"Refund?"}}",
              "ai.decision.state": "[{"type":"json","value":{"message":"Please refund me"}}]",
              "gen_ai.operation.name": "decide",
              "gen_ai.provider.name": "mock-provider",
              "gen_ai.request.model": "mock-model-id",
            },
            "name": "decide mock-model-id",
            "runtimeAttributes": {
              "ai.decision.answers": "{"refund":{"type":"boolean","probability":0.9}}",
              "gen_ai.response.id": "test-response-id",
              "gen_ai.response.model": "mock-model-resolved",
              "gen_ai.usage.input_tokens": 12,
              "gen_ai.usage.output_tokens": 2,
            },
          },
        ]
      `);
    },
  );

  it('ends both spans with error status when decision fails', async () => {
    const tracer = createMockTracer();
    const error = new Error('decision failed');

    await expect(
      experimental_decide({
        model: new Experimental_DecisionMockModelV4({
          doDecide: async () => {
            throw error;
          },
        }),
        state: 'Please refund me',
        questions: {
          refund: { type: 'boolean', instructions: 'Refund?' },
        },
        maxRetries: 0,
        telemetry: { integrations: new OpenTelemetry({ tracer }) },
      }),
    ).rejects.toBe(error);

    expect(tracer.spans).toHaveLength(2);
    for (const span of tracer.spans) {
      expect(span.ended).toBe(true);
      expect(span.status).toEqual({
        code: SpanStatusCode.ERROR,
        message: 'decision failed',
      });
      expect(span.exceptions).toHaveLength(1);
    }
  });
});

describe('OpenTelemetry integration with extract', () => {
  const fields = {
    invoiceNumber: { type: 'text', instructions: 'Invoice number' },
  } as const;
  const createModel = () =>
    new Experimental_ExtractionMockModelV4({
      doExtract: async () => ({
        answers: { invoiceNumber: { type: 'text', value: 'INV-2041' } },
        usage: { inputTokens: 12, outputTokens: 2 },
        warnings: [],
        response: { id: 'test-response-id', modelId: 'mock-model-resolved' },
      }),
    });

  it('creates extraction spans', async () => {
    const tracer = createMockTracer();

    await experimental_extract({
      model: createModel(),
      state: 'Invoice INV-2041',
      fields,
      referenceDate: '2026-11-18',
      telemetry: {
        integrations: new OpenTelemetry({
          tracer,
          experimental_extraction: true,
        }),
      },
    });

    expect(tracer.spans).toHaveLength(2);
    expect(tracer.spans.map(span => serializeSpan(span, tracer)))
      .toMatchInlineSnapshot(`
      [
        {
          "ended": true,
          "initAttributes": {
            "ai.extraction.fields": "{"invoiceNumber":{"type":"text","instructions":"Invoice number"}}",
            "ai.extraction.referenceDate": "2026-11-18",
            "ai.extraction.state": ""Invoice INV-2041"",
            "gen_ai.operation.name": "extract",
            "gen_ai.provider.name": "mock-provider",
            "gen_ai.request.model": "mock-model-id",
          },
          "name": "extract mock-model-id",
          "runtimeAttributes": {
            "ai.extraction.answers": "{"invoiceNumber":{"type":"text","value":"INV-2041"}}",
          },
        },
        {
          "ended": true,
          "initAttributes": {
            "ai.extraction.fields": "{"invoiceNumber":{"type":"text","instructions":"Invoice number"}}",
            "ai.extraction.referenceDate": "2026-11-18",
            "ai.extraction.state": "[{"type":"text","text":"Invoice INV-2041"}]",
            "gen_ai.operation.name": "extract",
            "gen_ai.provider.name": "mock-provider",
            "gen_ai.request.model": "mock-model-id",
          },
          "name": "extract mock-model-id",
          "runtimeAttributes": {
            "ai.extraction.answers": "{"invoiceNumber":{"type":"text","value":"INV-2041"}}",
            "gen_ai.response.id": "test-response-id",
            "gen_ai.response.model": "mock-model-resolved",
            "gen_ai.usage.input_tokens": 12,
            "gen_ai.usage.output_tokens": 2,
          },
        },
      ]
    `);
  });

  it('omits extraction content unless experimental_extraction is enabled', async () => {
    const tracer = createMockTracer();

    await experimental_extract({
      model: createModel(),
      state: 'Invoice INV-2041',
      fields,
      referenceDate: '2026-11-18',
      telemetry: { integrations: new OpenTelemetry({ tracer }) },
    });

    expect(tracer.spans).toHaveLength(2);
    for (const span of tracer.spans) {
      const { initAttributes, runtimeAttributes } = serializeSpan(span, tracer);
      expect(
        Object.keys({ ...initAttributes, ...runtimeAttributes }).filter(key =>
          key.startsWith('ai.extraction.'),
        ),
      ).toEqual([]);
    }
  });

  it('hides extraction inputs when recordInputs is false', async () => {
    const tracer = createMockTracer();

    await experimental_extract({
      model: createModel(),
      state: 'Invoice INV-2041',
      fields,
      referenceDate: '2026-11-18',
      telemetry: {
        recordInputs: false,
        integrations: new OpenTelemetry({
          tracer,
          experimental_extraction: true,
        }),
      },
    });

    expect(tracer.spans).toHaveLength(2);
    for (const span of tracer.spans) {
      const { initAttributes, runtimeAttributes } = serializeSpan(span, tracer);
      expect(initAttributes['ai.extraction.state']).toBeUndefined();
      expect(initAttributes['ai.extraction.fields']).toBeUndefined();
      expect(initAttributes['ai.extraction.referenceDate']).toBeUndefined();
      expect(runtimeAttributes['ai.extraction.answers']).toBe(
        '{"invoiceNumber":{"type":"text","value":"INV-2041"}}',
      );
    }
  });

  it('keeps file urls and provider metadata out of extraction spans', async () => {
    const tracer = createMockTracer();
    const url = 'https://files.example.com/invoice.pdf?X-Amz-Signature=secret';
    const download = async () => [
      { data: new Uint8Array([1, 2, 3]), mediaType: 'application/pdf' },
    ];
    const model = new Experimental_ExtractionMockModelV4({
      doExtract: async () => ({
        answers: { invoiceNumber: { type: 'text', value: 'INV-2041' } },
        warnings: [],
        providerMetadata: { scaledown: { ocrText: 'secret document text' } },
      }),
    });

    await experimental_extract({
      model,
      state: [
        { type: 'file', mediaType: 'application/pdf', data: new URL(url) },
      ],
      fields,
      experimental_download: download,
      telemetry: {
        integrations: new OpenTelemetry({
          tracer,
          experimental_extraction: true,
          providerMetadata: true,
        }),
      },
    });

    expect(tracer.spans).toHaveLength(2);
    const spans = tracer.spans.map(span => serializeSpan(span, tracer));
    expect(JSON.stringify(spans)).not.toContain('secret');
    expect(spans[0].initAttributes['ai.extraction.state']).toBe(
      '[{"type":"file","mediaType":"application/pdf","data":"[redacted]"}]',
    );
  });

  it('keeps the url of a failed download out of extraction spans', async () => {
    const tracer = createMockTracer();
    const url = 'https://files.example.com/invoice.pdf?X-Amz-Signature=secret';

    const error = await experimental_extract({
      model: new Experimental_ExtractionMockModelV4(),
      state: [
        { type: 'file', mediaType: 'application/pdf', data: new URL(url) },
      ],
      fields,
      experimental_download: async () => {
        throw new DownloadError({
          url,
          message: `Download of ${url} exceeded maximum size of 10 bytes.`,
        });
      },
      telemetry: { integrations: new OpenTelemetry({ tracer }) },
    }).catch(error => error);

    expect(error.url).toBe(url);
    expect(tracer.spans).toHaveLength(1);
    const [span] = tracer.spans;
    expect(span.ended).toBe(true);
    expect(span.status?.code).toBe(SpanStatusCode.ERROR);
    expect(JSON.stringify(span.exceptions)).not.toContain('secret');
    expect(JSON.stringify(span.status)).not.toContain('secret');
  });

  it.each([
    {
      name: 'the model call fails',
      doExtract: async () => {
        throw new Error('extraction failed');
      },
      message: 'extraction failed',
    },
    {
      name: 'a field is refused',
      doExtract: async () => ({
        answers: { invoiceNumber: { type: 'refusal' as const } },
        warnings: [],
      }),
      message:
        'Extraction model "mock-model-id" from provider "mock-provider" refused field "invoiceNumber".',
    },
  ])(
    'ends both spans with error status when $name',
    async ({ doExtract, message }) => {
      const tracer = createMockTracer();

      await expect(
        experimental_extract({
          model: new Experimental_ExtractionMockModelV4({ doExtract }),
          state: 'Invoice INV-2041',
          fields,
          maxRetries: 0,
          telemetry: { integrations: new OpenTelemetry({ tracer }) },
        }),
      ).rejects.toThrow(message);

      expect(tracer.spans).toHaveLength(2);
      for (const span of tracer.spans) {
        expect(span.ended).toBe(true);
        expect(span.status).toEqual({ code: SpanStatusCode.ERROR, message });
        expect(span.exceptions).toHaveLength(1);
      }
    },
  );
});

describe('OpenTelemetry integration with Anthropic compaction', () => {
  const usage = {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  };

  const compactionPart = {
    type: 'text' as const,
    text: 'Summary of the earlier conversation.',
    providerMetadata: {
      anthropic: {
        type: 'compaction',
        signature: 'compaction-signature',
      },
    },
  };

  const toolCallPart = {
    type: 'tool-call' as const,
    toolCallId: 'call-1',
    toolName: 'lookup',
    input: '{"id":7}',
  };

  const tools = {
    lookup: tool({
      inputSchema: z.object({ id: z.number() }),
      execute: async () => 'found',
    }),
  };

  // Mirrors what @ai-sdk/anthropic returns for a compaction block followed by
  // a tool call, then an ordinary reply in the next step.
  function createCompactionModel() {
    let call = 0;
    return new MockLanguageModelV4({
      doGenerate: async () =>
        call++ === 0
          ? {
              content: [compactionPart, toolCallPart],
              finishReason: { unified: 'tool-calls', raw: 'tool_use' },
              usage,
              warnings: [],
            }
          : {
              content: [{ type: 'text', text: 'Done.' }],
              finishReason: { unified: 'stop', raw: 'end_turn' },
              usage,
              warnings: [],
            },
    });
  }

  const recordedCompactionPart = {
    type: 'text',
    content: 'Summary of the earlier conversation.',
    providerMetadata: { anthropic: { type: 'compaction' } },
  };

  it('records the compaction marker in the output and the following input', async () => {
    const { tracer, exporter } = createSdkTracer();

    const result = await generateText({
      model: createCompactionModel(),
      prompt: 'Find 7',
      tools,
      stopWhen: isStepCount(2),
      telemetry: { integrations: new OpenTelemetry({ tracer }) },
    });

    // The SDK response keeps the full provider options.
    expect(result.steps[0].response.messages[0].content[0]).toEqual({
      type: 'text',
      text: 'Summary of the earlier conversation.',
      providerOptions: {
        anthropic: { type: 'compaction', signature: 'compaction-signature' },
      },
    });

    const chatSpans = exporter
      .getFinishedSpans()
      .filter(span => span.attributes['gen_ai.operation.name'] === 'chat');
    expect(chatSpans).toHaveLength(2);

    expect(
      JSON.parse(chatSpans[0].attributes['gen_ai.output.messages'] as string),
    ).toEqual([
      {
        role: 'assistant',
        parts: [
          recordedCompactionPart,
          {
            type: 'tool_call',
            id: 'call-1',
            name: 'lookup',
            arguments: { id: 7 },
          },
        ],
        finish_reason: 'tool_call',
      },
    ]);

    const secondStepInput = JSON.parse(
      chatSpans[1].attributes['gen_ai.input.messages'] as string,
    );
    expect(secondStepInput).toEqual([
      { role: 'user', parts: [{ type: 'text', content: 'Find 7' }] },
      {
        role: 'assistant',
        parts: [
          recordedCompactionPart,
          {
            type: 'tool_call',
            id: 'call-1',
            name: 'lookup',
            arguments: { id: 7 },
          },
        ],
      },
      {
        role: 'tool',
        parts: [
          { type: 'tool_call_response', id: 'call-1', response: 'found' },
        ],
      },
    ]);
  });

  it('records the compaction marker for streamed text parts', async () => {
    const { tracer, exporter } = createSdkTracer();

    const result = streamText({
      model: new MockLanguageModelV4({
        doStream: {
          stream: convertArrayToReadableStream([
            {
              type: 'text-start',
              id: '0',
              providerMetadata: { anthropic: { type: 'compaction' } },
            },
            {
              type: 'text-delta',
              id: '0',
              delta: 'Summary of the earlier conversation.',
            },
            { type: 'text-end', id: '0' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'end_turn' },
              usage,
            },
          ]),
        },
      }),
      prompt: 'Find 7',
      telemetry: { integrations: new OpenTelemetry({ tracer }) },
    });

    await result.text;

    const chatSpan = exporter
      .getFinishedSpans()
      .find(span => span.attributes['gen_ai.operation.name'] === 'chat');
    expect(chatSpan).toBeDefined();
    expect(
      JSON.parse(chatSpan!.attributes['gen_ai.output.messages'] as string),
    ).toEqual([
      {
        role: 'assistant',
        parts: [recordedCompactionPart],
        finish_reason: 'stop',
      },
    ]);
  });

  it('does not record messages when input and output recording are disabled', async () => {
    const { tracer, exporter } = createSdkTracer();

    await generateText({
      model: createCompactionModel(),
      prompt: 'Find 7',
      tools,
      stopWhen: isStepCount(2),
      telemetry: {
        integrations: new OpenTelemetry({ tracer }),
        recordInputs: false,
        recordOutputs: false,
      },
    });

    const spans = exporter.getFinishedSpans();
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(span.attributes).not.toHaveProperty('gen_ai.input.messages');
      expect(span.attributes).not.toHaveProperty('gen_ai.output.messages');
    }
  });
});

describe('OpenTelemetry batch operations', () => {
  const provider: BatchV4 = {
    provider: 'openai.batch',
    specificationVersion: 'v4',
    supportedUrls: {},
    doStartBatch: async () => ({
      batchId: 'batch_123',
      status: 'pending',
      warnings: [],
    }),
    doGetBatchStatus: async () => ({
      status: 'completed',
      requestCounts: { total: 3, pending: 0, completed: 2, failed: 1 },
    }),
    doListBatches: async () => ({
      batches: [{ batchId: 'batch_123', status: 'pending' }],
      nextCursor: 'private cursor',
    }),
    doGetBatchResults: async () =>
      convertArrayToReadableStream([
        {
          id: 'a',
          type: 'text',
          status: 'failed',
          error: { message: 'private error' },
        },
        { id: 'b', type: 'text', status: 'expired' },
        { id: 'c', type: 'image', status: 'cancelled' },
      ]),
    doCancelBatch: async () => ({}),
  };

  it('records gen_ai.request.model when all batch requests use the same model', async () => {
    const { tracer, exporter } = createSdkTracer();
    await startBatch({
      provider,
      telemetry: { integrations: new OpenTelemetry({ tracer }) },
      requests: [
        { id: 'a', type: 'text', model: 'alpha', prompt: 'First' },
        { id: 'b', type: 'text', model: 'alpha', prompt: 'Second' },
      ],
    });

    expect(exporter.getFinishedSpans()[0].attributes).toMatchObject({
      'gen_ai.request.model': 'alpha',
      'ai.batch.models': ['alpha'],
      'ai.batch.request_count': 2,
    });
  });

  it('exports one client span per call with aggregate attributes even when content recording is off', async () => {
    const { tracer, exporter } = createSdkTracer();
    const telemetry = {
      integrations: new OpenTelemetry({ tracer }),
      functionId: 'nightly-batch',
      recordInputs: false,
      recordOutputs: false,
    };
    const batch = await startBatch({
      provider,
      telemetry,
      requests: [
        { id: 'a', type: 'text', model: 'alpha', prompt: 'private' },
        { id: 'b', type: 'text', model: 'alpha', prompt: 'private' },
        { id: 'c', type: 'image', model: 'beta', prompt: 'private' },
      ],
    });
    const options = { provider, batch, telemetry };
    await getBatchStatus(options);
    await listBatches({ provider, limit: 10, telemetry });
    const stream = getBatchResults(options);
    expect(exporter.getFinishedSpans()).toHaveLength(3);
    await convertAsyncIterableToArray(stream);
    await cancelBatch(options);

    const spans = exporter.getFinishedSpans();
    expect(spans.map(span => span.name)).toEqual([
      'ai.startBatch',
      'ai.getBatchStatus',
      'ai.listBatches',
      'ai.getBatchResults',
      'ai.cancelBatch',
    ]);
    for (const span of spans) {
      expect(span.kind).toBe(SpanKind.CLIENT);
      expect(span.attributes).toMatchObject({
        'gen_ai.provider.name': 'openai',
        'gen_ai.operation.name': span.name,
        'gen_ai.agent.name': 'nightly-batch',
      });
      expect(span.attributes['gen_ai.request.model']).toBeUndefined();
      if (span.name !== 'ai.listBatches') {
        expect(span.attributes['ai.batch.id']).toBe(batch.id);
      }
      expect(JSON.stringify(span.attributes)).not.toContain('private');
    }
    expect(spans[0].attributes).toMatchObject({
      'ai.batch.request_count': 3,
      'ai.batch.models': ['alpha', 'beta'],
      'ai.batch.model_request_counts': JSON.stringify([
        { modelId: 'alpha', requestCount: 2 },
        { modelId: 'beta', requestCount: 1 },
      ]),
      'ai.batch.status': 'pending',
    });
    expect(spans[1].attributes).toMatchObject({
      'ai.batch.status': 'completed',
      'ai.batch.request_counts.total': 3,
      'ai.batch.request_counts.pending': 0,
      'ai.batch.request_counts.completed': 2,
      'ai.batch.request_counts.failed': 1,
    });
    expect(spans[2].attributes).toMatchObject({
      'ai.batch.limit': 10,
      'ai.batch.count': 1,
      'ai.batch.has_more': true,
    });
    expect(spans[3].attributes).toMatchObject({
      'ai.batch.result_counts.succeeded': 0,
      'ai.batch.result_counts.failed': 1,
      'ai.batch.result_counts.cancelled': 1,
      'ai.batch.result_counts.expired': 1,
    });
    expect(spans[3].status.code).not.toBe(SpanStatusCode.ERROR);
  });

  it('passes only selected runtime context to enrichSpan and supplemental attributes', async () => {
    const tracer = createMockTracer();
    const enrichSpan = vi.fn<EnrichSpan>(() => ({ 'custom.tag': 'batch-job' }));
    await listBatches({
      provider,
      runtimeContext: { tenant: 'acme', hidden: 'private' },
      telemetry: {
        integrations: new OpenTelemetry({
          tracer,
          runtimeContext: true,
          enrichSpan,
        }),
        includeRuntimeContext: { tenant: true },
      },
    });
    expect(enrichSpan).toHaveBeenCalledWith({
      spanType: 'operation',
      operationId: 'ai.listBatches',
      callId: expect.any(String),
      runtimeContext: { tenant: 'acme' },
    });
    expect(getStartSpanAttributes(tracer, 0)).toEqual({
      'custom.tag': 'batch-job',
      'gen_ai.operation.name': 'ai.listBatches',
      'gen_ai.provider.name': 'openai',
      'ai.settings.context.tenant': 'acme',
    });
  });

  it('closes only the failed call and ignores late events after cleanup', () => {
    const tracer = createMockTracer();
    const integration = new OpenTelemetry({ tracer });
    const event = {
      callId: 'a',
      operationId: 'ai.getBatchStatus',
      provider: 'openai',
      batchId: 'batch_123',
      runtimeContext: {},
    } as const;
    integration.experimental_onBatchStart(event);
    integration.experimental_onBatchStart({ ...event, callId: 'b' });
    integration.onError({
      callId: 'a',
      error: new Error('Batch API unavailable'),
    });
    expect(tracer.spans[0].status?.code).toBe(SpanStatusCode.ERROR);
    expect(tracer.spans[0].ended).toBe(true);
    expect(tracer.spans[1].ended).toBe(false);
    integration.experimental_onBatchEnd({ ...event, status: 'failed' });
    expect(tracer.spans[0].end).toHaveBeenCalledOnce();
    integration.experimental_onBatchEnd({
      ...event,
      callId: 'b',
      status: 'pending',
    });
    expect(tracer.spans[1].ended).toBe(true);
  });
});
