import { redactToolDefinition } from './redact-tool-definition';
import {
  context,
  metrics,
  SpanKind,
  SpanStatusCode,
  trace,
  createTraceState,
  type Attributes,
  type Context as OpenTelemetryContext,
  type Span,
  type Tracer,
} from '@opentelemetry/api';
import type {
  DurableTelemetryContext,
  EmbeddingModelCallEndEvent,
  EmbedEndEvent,
  EmbedStartEvent,
  LanguageModelCallEndEvent,
  LanguageModelCallStartEvent,
  EmbeddingModelCallStartEvent,
  GenerateObjectEndEvent,
  GenerateObjectStartEvent,
  GenerateObjectStepEndEvent,
  GenerateObjectStepStartEvent,
  GenerateTextAbortEvent,
  GenerateTextEndEvent,
  GenerateTextStartEvent,
  GenerateTextStepEndEvent,
  GenerateTextStepErrorEvent,
  GenerateTextStepStartEvent,
  GenerateSpeechEndEvent,
  GenerateSpeechStartEvent,
  ToolExecutionEndEvent,
  ToolExecutionStartEvent,
  Experimental_BatchEndEvent,
  Experimental_BatchStartEvent,
  Experimental_DecideEndEvent as DecideEndEvent,
  Experimental_DecideStartEvent as DecideStartEvent,
  Experimental_DecisionModelCallEndEvent as DecisionModelCallEndEvent,
  Experimental_DecisionModelCallStartEvent as DecisionModelCallStartEvent,
  Experimental_ExtractEndEvent as ExtractEndEvent,
  Experimental_ExtractStartEvent as ExtractStartEvent,
  Experimental_ExtractionModelCallEndEvent as ExtractionModelCallEndEvent,
  Experimental_ExtractionModelCallStartEvent as ExtractionModelCallStartEvent,
  RerankingModelCallEndEvent,
  RerankEndEvent,
  RerankStartEvent,
  RerankingModelCallStartEvent,
  TranscriptionEndEvent,
  TranscriptionStartEvent,
  Experimental_StreamTranscriptionEndEvent as StreamTranscriptionEndEvent,
  Experimental_StreamTranscriptionStartEvent as StreamTranscriptionStartEvent,
  InferTelemetryEvent,
  Telemetry,
  TelemetryOptions,
} from 'ai';
import {
  formatInputMessages,
  formatModelMessages,
  formatObjectOutputMessages,
  formatOutputContent,
  formatSystemInstructions,
  mapOperationName,
  mapProviderName,
} from './gen-ai-format-messages';
import { stringifyDecisionStateForTelemetry } from './stringify-for-telemetry';
import { recordErrorOnSpan } from './record-span';
import { getProviderUsageAttributes } from './provider-usage-attributes';
import { getServerAttributes } from './server-attributes';
import { sanitizeAttributes } from './sanitize-attribute-value';
import { selectAttributes, type AttributeSpecMap } from './select-attributes';
import {
  getDetailedUsageAttributes,
  getHeaderAttributes,
  getRuntimeContextAttributes,
  normalizeSupplementalAttributes,
  selectSupplementalAttributes,
  type EnrichSpan,
  type OpenTelemetryOptions,
  type OpenTelemetrySpanType,
  type SupplementalAttributeOptions,
} from './supplemental-attributes';
import {
  deriveSpanId,
  type OpenTelemetryIdGenerator,
} from './durable-span-ids';

export type {
  EnrichSpan,
  OpenTelemetryOptions,
  OpenTelemetrySpanType,
} from './supplemental-attributes';

interface OtelStepStartEvent extends GenerateTextStepStartEvent {
  readonly stepToolChoice?: unknown;
}

interface CallState {
  operationId: string;
  telemetry: TelemetryOptions | undefined;
  rootSpan: Span | undefined;
  rootContext: OpenTelemetryContext | undefined;
  stepSpan: Span | undefined;
  stepContext: OpenTelemetryContext | undefined;
  inferenceSpan: Span | undefined;
  inferenceContext: OpenTelemetryContext | undefined;
  inferenceMetrics?: {
    startTime: number;
    /** Epoch milliseconds when the call was reported after the fact. */
    startTimestamp?: number;
    provider: string;
    modelId: string;
  };
  inferenceToolDefinitions?: ReadonlyArray<Record<string, unknown>>;
  embedSpans: Map<string, { span: Span; context: OpenTelemetryContext }>;
  rerankSpan: { span: Span; context: OpenTelemetryContext } | undefined;
  decisionSpan: { span: Span; context: OpenTelemetryContext } | undefined;
  extractionSpan: { span: Span; context: OpenTelemetryContext } | undefined;
  toolSpans: Map<string, { span: Span; context: OpenTelemetryContext }>;
  settings: Record<string, unknown>;
  provider: string;
  modelId: string;
  runtimeContext: Record<string, unknown> | undefined;
  baseSupplementalAttributes: Attributes;
  objectSystemInstructions?: GenerateObjectStartEvent['system'];
  /**
   * The root and step spans of a durable run use derived IDs; its model calls
   * were reported live from the durable steps.
   */
  durableContext?: DurableTelemetryContext;
  /** A model call reported live from a durable step, without a root span. */
  liveDurableContext?: DurableTelemetryContext;
}

/**
 * Returns the time an event occurred when it is reported after the fact.
 * A `Date` is used because OpenTelemetry treats numbers smaller than the
 * process time origin as `performance.now()` values.
 */
function getEventTime(event: unknown): Date | undefined {
  const timestamp = getEventTimestamp(event);
  return timestamp == null ? undefined : new Date(timestamp);
}

function getEventTimestamp(event: unknown): number | undefined {
  const timestamp =
    event != null && typeof event === 'object' && 'timestamp' in event
      ? event.timestamp
      : undefined;
  return typeof timestamp === 'number' ? timestamp : undefined;
}

function msToSeconds(durationMs: number | undefined): number | undefined {
  return durationMs == null ? undefined : durationMs / 1000;
}

function getGenAIClientPerformanceAttributes(
  performance: LanguageModelCallEndEvent['performance'],
): Attributes {
  return {
    'gen_ai.client.operation.duration': msToSeconds(performance.responseTimeMs),
    'gen_ai.client.operation.time_to_first_chunk': msToSeconds(
      performance.timeToFirstOutputMs,
    ),
    'gen_ai.client.operation.time_per_output_chunk': msToSeconds(
      performance.timeBetweenOutputChunksMs?.avg,
    ),
  };
}

function getBatchStartAttributes(
  event: InferTelemetryEvent<Experimental_BatchStartEvent>,
): AttributeSpecMap {
  switch (event.operationId) {
    case 'ai.startBatch':
      return {
        'gen_ai.request.model':
          event.models.length === 1 ? event.models[0].modelId : undefined,
        'ai.batch.request_count': event.requestCount,
        'ai.batch.models':
          event.models.length > 0
            ? event.models.map(model => model.modelId)
            : undefined,
        'ai.batch.model_request_counts':
          event.models.length > 0 ? JSON.stringify(event.models) : undefined,
      };
    case 'ai.listBatches':
      return {
        'ai.batch.limit': event.limit,
      };
    case 'ai.cancelBatch':
    case 'ai.getBatchStatus':
    case 'ai.getBatchResults':
      return {
        'ai.batch.id': event.batchId,
      };
  }
}

function getBatchEndAttributes(
  event: InferTelemetryEvent<Experimental_BatchEndEvent>,
): AttributeSpecMap {
  switch (event.operationId) {
    case 'ai.startBatch':
    case 'ai.getBatchStatus':
      return {
        'ai.batch.id':
          event.operationId === 'ai.startBatch' ? event.batchId : undefined,
        'ai.batch.status': event.status,
        'ai.batch.request_counts.total': event.requestCounts?.total,
        'ai.batch.request_counts.pending': event.requestCounts?.pending,
        'ai.batch.request_counts.completed': event.requestCounts?.completed,
        'ai.batch.request_counts.failed': event.requestCounts?.failed,
      };
    case 'ai.cancelBatch':
      return {};
    case 'ai.listBatches':
      return {
        'ai.batch.count': event.batchCount,
        'ai.batch.has_more': event.hasMore,
      };
    case 'ai.getBatchResults':
      return {
        'ai.batch.result_counts.succeeded': event.resultCounts.succeeded,
        'ai.batch.result_counts.failed': event.resultCounts.failed,
        'ai.batch.result_counts.cancelled': event.resultCounts.cancelled,
        'ai.batch.result_counts.expired': event.resultCounts.expired,
      };
  }
}

export class OpenTelemetry implements Telemetry {
  private readonly callStates = new Map<string, CallState>();

  private readonly tracer: Tracer;
  private readonly durable: OpenTelemetryIdGenerator | undefined;
  private readonly agentSpanName: OpenTelemetryOptions['agentSpanName'];
  private readonly supplementalAttributes: SupplementalAttributeOptions;
  private readonly enrichSpan: EnrichSpan | undefined;

  constructor(options: OpenTelemetryOptions = {}) {
    this.tracer = options.tracer ?? trace.getTracer('gen_ai');
    this.durable = options.durable;
    this.agentSpanName = options.agentSpanName;
    this.supplementalAttributes = normalizeSupplementalAttributes(options);
    this.enrichSpan = options.enrichSpan;
  }

  readonly experimental_durable: NonNullable<
    Telemetry['experimental_durable']
  > = {
    captureContext: event => {
      if (this.durable == null) return;
      const { spanName, rootSpanOptions } = this.prepareGenerateStart(event);
      return {
        ...this.durable.captureContext(
          event.callId,
          spanName,
          SpanKind.INTERNAL,
          rootSpanOptions.attributes,
        ),
        rootSpanName: spanName,
      };
    },
  };

  private withDurableSampling<T>(state: CallState, startSpan: () => T): T {
    const run = state.durableContext ?? state.liveDurableContext;
    return run != null && this.durable != null
      ? this.durable.withIds(
          {
            samplingDecision: run.samplingDecision,
            traceState: run.traceState,
          },
          startSpan,
        )
      : startSpan();
  }

  private getCallState(callId: string): CallState | undefined {
    return this.callStates.get(callId);
  }

  private cleanupCallState(callId: string): void {
    this.callStates.delete(callId);
  }

  private recordInferenceDuration(
    state: CallState,
    {
      responseTimeMs,
      provider,
      responseModelId,
      errorType,
      endTimestamp,
    }: {
      responseTimeMs?: number;
      provider?: string;
      responseModelId?: string;
      errorType?: string;
      /** Epoch milliseconds of the event that ends the call, if reported. */
      endTimestamp?: number;
    } = {},
  ): void {
    const inference = state.inferenceMetrics;
    if (inference == null) return;
    state.inferenceMetrics = undefined;

    const durationMs =
      responseTimeMs ??
      (inference.startTimestamp != null && endTimestamp != null
        ? Math.max(0, endTimestamp - inference.startTimestamp)
        : performance.now() - inference.startTime);

    // Resolve the meter when recording so a provider registered after this
    // integration is constructed can still receive metrics.
    const histogram = metrics
      .getMeter('gen_ai')
      .createHistogram('gen_ai.client.inference.duration', {
        description: 'GenAI client inference operation duration.',
        unit: 's',
        advice: {
          explicitBucketBoundaries: [
            0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1.28, 2.56, 5.12, 10.24,
            20.48, 40.96, 81.92,
          ],
        },
      });

    histogram.record(
      durationMs / 1000,
      selectAttributes(state.telemetry, {
        'gen_ai.operation.name': 'chat',
        'gen_ai.provider.name': mapProviderName(provider ?? inference.provider),
        'gen_ai.request.model': inference.modelId,
        'gen_ai.response.model': responseModelId,
        'error.type': errorType,
      }),
      state.inferenceContext,
    );
  }

  private getAgentSpanName({
    operationName,
    modelId,
    functionId,
  }: {
    operationName: string;
    modelId: string;
    functionId: string | undefined;
  }): string {
    const defaultName = `${operationName} ${modelId}`;

    // Other operations, such as harness turns, share the generation handler.
    if (operationName !== 'invoke_agent') {
      return defaultName;
    }

    if (this.agentSpanName === 'functionId') {
      return `invoke_agent ${functionId ?? modelId}`;
    }

    if (typeof this.agentSpanName === 'function') {
      try {
        return this.agentSpanName({ modelId, functionId }) ?? defaultName;
      } catch {
        return defaultName;
      }
    }

    return defaultName;
  }

  private getSpanAttributes({
    attributes,
    spanType,
    operationId,
    callId,
    runtimeContext,
  }: {
    attributes: Attributes;
    spanType: OpenTelemetrySpanType;
    operationId: string;
    callId: string;
    runtimeContext: Record<string, unknown> | undefined;
  }): Attributes {
    let customAttributes: Attributes | undefined;

    try {
      customAttributes = this.enrichSpan?.({
        spanType,
        operationId,
        callId,
        runtimeContext,
      });
    } catch {
      customAttributes = undefined;
    }

    return {
      ...sanitizeAttributes(customAttributes),
      ...attributes,
    };
  }

  executeTool<T>({
    callId,
    toolCallId,
    execute,
  }: {
    callId: string;
    toolCallId: string;
    execute: () => PromiseLike<T>;
  }): PromiseLike<T> {
    const toolSpanEntry = this.getCallState(callId)?.toolSpans.get(toolCallId);

    if (toolSpanEntry == null) {
      return execute();
    }

    return context.with(toolSpanEntry.context, execute);
  }

  /**
   * Runs the provider `doGenerate`/`doStream` call with the active model-call
   * context.
   */
  executeLanguageModelCall<T>({
    callId,
    execute,
  }: {
    callId: string;
    execute: () => PromiseLike<T>;
  }): PromiseLike<T> {
    const state = this.getCallState(callId);
    const modelCallContext = state?.inferenceContext ?? state?.stepContext;

    if (modelCallContext == null) {
      return execute();
    }

    return context.with(modelCallContext, execute);
  }

  onStart(
    event:
      | InferTelemetryEvent<GenerateTextStartEvent>
      | InferTelemetryEvent<GenerateObjectStartEvent>
      | InferTelemetryEvent<EmbedStartEvent>
      | InferTelemetryEvent<RerankStartEvent>
      | InferTelemetryEvent<GenerateSpeechStartEvent>
      | InferTelemetryEvent<TranscriptionStartEvent>,
  ): void {
    if (event.operationId === 'ai.generateSpeech') {
      this.onAudioOperationStart(
        event as InferTelemetryEvent<GenerateSpeechStartEvent>,
      );
      return;
    }

    if (event.operationId === 'ai.transcribe') {
      this.onAudioOperationStart(
        event as InferTelemetryEvent<TranscriptionStartEvent>,
      );
      return;
    }

    if (
      event.operationId === 'ai.embed' ||
      event.operationId === 'ai.embedMany'
    ) {
      this.onEmbedOperationStart(event as InferTelemetryEvent<EmbedStartEvent>);
      return;
    }

    if (event.operationId === 'ai.rerank') {
      this.onRerankOperationStart(
        event as InferTelemetryEvent<RerankStartEvent>,
      );
      return;
    }

    if (
      event.operationId === 'ai.generateObject' ||
      event.operationId === 'ai.streamObject'
    ) {
      this.onObjectOperationStart(
        event as InferTelemetryEvent<GenerateObjectStartEvent>,
      );
      return;
    }

    this.onGenerateStart(event as InferTelemetryEvent<GenerateTextStartEvent>);
  }

  experimental_onStreamTranscriptionStart(
    event: InferTelemetryEvent<StreamTranscriptionStartEvent>,
  ): void {
    this.onAudioOperationStart(event);
  }

  private onAudioOperationStart(
    event: InferTelemetryEvent<
      | GenerateSpeechStartEvent
      | TranscriptionStartEvent
      | StreamTranscriptionStartEvent
    >,
  ): void {
    const telemetry: TelemetryOptions = {
      recordInputs: event.recordInputs,
      recordOutputs: event.recordOutputs,
      functionId: event.functionId,
    };
    const providerName = mapProviderName(event.provider);
    const operationName = mapOperationName(event.operationId);
    const audio = 'audio' in event ? event.audio : undefined;
    const text = 'text' in event ? event.text : undefined;
    const baseSupplementalAttributes = selectSupplementalAttributes(
      telemetry,
      this.supplementalAttributes,
      {
        headers: getHeaderAttributes(event.headers),
      },
    );

    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': operationName,
      'gen_ai.provider.name': providerName,
      'gen_ai.request.model': event.modelId,
      'gen_ai.agent.name': telemetry.functionId,
      'gen_ai.output.type':
        event.operationId === 'ai.generateSpeech' ? 'speech' : 'text',
      'gen_ai.request.stream': event.operationId === 'ai.streamTranscribe',
      'gen_ai.input.messages':
        text == null
          ? undefined
          : {
              input: () =>
                JSON.stringify([
                  {
                    role: 'user',
                    parts: [{ type: 'text', content: text }],
                  },
                ]),
            },
      'ai.request.text': text == null ? undefined : { input: () => text },
      'ai.request.audio.size':
        audio?.byteLength == null
          ? undefined
          : { input: () => audio.byteLength },
      'ai.request.audio.media_type':
        audio == null ? undefined : { input: () => audio.mediaType },
      ...baseSupplementalAttributes,
    });

    const rootSpan = this.tracer.startSpan(
      `${operationName} ${event.modelId}`,
      {
        attributes: this.getSpanAttributes({
          attributes,
          spanType: 'operation',
          operationId: event.operationId,
          callId: event.callId,
          runtimeContext: undefined,
        }),
        kind: SpanKind.CLIENT,
      },
    );
    const rootContext = trace.setSpan(context.active(), rootSpan);

    this.callStates.set(event.callId, {
      operationId: event.operationId,
      telemetry,
      rootSpan,
      rootContext,
      stepSpan: undefined,
      stepContext: undefined,
      inferenceSpan: undefined,
      inferenceContext: undefined,
      embedSpans: new Map(),
      rerankSpan: undefined,
      decisionSpan: undefined,
      extractionSpan: undefined,
      toolSpans: new Map(),
      settings: {},
      provider: event.provider,
      modelId: event.modelId,
      runtimeContext: undefined,
      baseSupplementalAttributes,
    });
  }

  private prepareGenerateStart(
    event: InferTelemetryEvent<GenerateTextStartEvent>,
  ) {
    const telemetry: TelemetryOptions = {
      recordInputs: event.recordInputs,
      recordOutputs: event.recordOutputs,
      functionId: event.functionId,
    };

    const settings: Record<string, unknown> = {
      maxOutputTokens: event.maxOutputTokens,
      temperature: event.temperature,
      topP: event.topP,
      topK: event.topK,
      presencePenalty: event.presencePenalty,
      frequencyPenalty: event.frequencyPenalty,
      stopSequences: event.stopSequences,
      seed: event.seed,
      maxRetries: event.maxRetries,
    };

    const providerName = mapProviderName(event.provider);
    const operationName = mapOperationName(event.operationId);
    const runtimeContext = event.runtimeContext as
      | Record<string, unknown>
      | undefined;
    const baseSupplementalAttributes = selectSupplementalAttributes(
      telemetry,
      this.supplementalAttributes,
      {
        runtimeContext: getRuntimeContextAttributes(runtimeContext),
        headers: getHeaderAttributes(event.headers),
      },
    );

    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': operationName,
      'gen_ai.provider.name': providerName,
      'gen_ai.request.model': event.modelId,
      'gen_ai.agent.name': telemetry.functionId,
      'gen_ai.request.frequency_penalty': event.frequencyPenalty,
      'gen_ai.request.max_tokens': event.maxOutputTokens,
      'gen_ai.request.presence_penalty': event.presencePenalty,
      'gen_ai.request.temperature': event.temperature ?? undefined,
      'gen_ai.request.top_k': event.topK,
      'gen_ai.request.top_p': event.topP,
      'gen_ai.request.stop_sequences': event.stopSequences,
      'gen_ai.request.seed': event.seed,
      'gen_ai.system_instructions':
        event.instructions != null
          ? {
              input: () =>
                JSON.stringify(formatSystemInstructions(event.instructions!)),
            }
          : undefined,
      'gen_ai.input.messages': {
        input: () =>
          JSON.stringify(
            formatModelMessages({
              prompt: undefined,
              messages: event.messages,
            }),
          ),
      },
      ...baseSupplementalAttributes,
    });

    const spanName =
      event.durableContext?.run.rootSpanName ??
      this.getAgentSpanName({
        operationName,
        modelId: event.modelId,
        functionId: telemetry.functionId,
      });
    const rootSpanOptions = {
      attributes:
        event.durableContext?.run.rootAttributes ??
        this.getSpanAttributes({
          attributes,
          spanType: 'operation',
          operationId: event.operationId,
          callId: event.callId,
          runtimeContext,
        }),
      kind: SpanKind.INTERNAL,
      startTime: getEventTime(event),
    };

    return {
      spanName,
      rootSpanOptions,
      telemetry,
      settings,
      runtimeContext,
      baseSupplementalAttributes,
    };
  }

  private onGenerateStart(
    event: InferTelemetryEvent<GenerateTextStartEvent>,
  ): void {
    const {
      spanName,
      rootSpanOptions,
      telemetry,
      settings,
      runtimeContext,
      baseSupplementalAttributes,
    } = this.prepareGenerateStart(event);
    const run = event.durableContext?.run;
    let parentContext = context.active();
    let rootSpan: Span;
    if (run != null && this.durable != null) {
      parentContext = trace.deleteSpan(parentContext);
      if (run.parentSpanContext != null) {
        parentContext = trace.setSpanContext(parentContext, {
          ...run.parentSpanContext,
          traceState:
            run.parentSpanContext.traceState == null
              ? undefined
              : createTraceState(run.parentSpanContext.traceState),
          isRemote: true,
        });
      }
      rootSpan = this.durable.withIds(
        {
          traceId: run.traceId,
          spanId: run.rootSpanId,
          samplingDecision: run.samplingDecision,
          traceState: run.traceState,
        },
        () => this.tracer.startSpan(spanName, rootSpanOptions, parentContext),
      );
    } else {
      rootSpan = this.tracer.startSpan(spanName, rootSpanOptions);
    }
    const actual = rootSpan.spanContext();
    const durableContext =
      run != null &&
      actual.traceId === run.traceId &&
      actual.spanId === run.rootSpanId
        ? run
        : undefined;
    const rootContext = trace.setSpan(parentContext, rootSpan);

    this.callStates.set(event.callId, {
      operationId: event.operationId,
      telemetry,
      rootSpan,
      rootContext,
      stepSpan: undefined,
      stepContext: undefined,
      inferenceSpan: undefined,
      inferenceContext: undefined,
      embedSpans: new Map(),
      rerankSpan: undefined,
      decisionSpan: undefined,
      extractionSpan: undefined,
      toolSpans: new Map(),
      settings,
      provider: event.provider,
      modelId: event.modelId,
      runtimeContext,
      baseSupplementalAttributes,
      durableContext,
    });
  }

  private onObjectOperationStart(
    event: InferTelemetryEvent<GenerateObjectStartEvent>,
  ): void {
    const telemetry: TelemetryOptions = {
      recordInputs: event.recordInputs,
      recordOutputs: event.recordOutputs,
      functionId: event.functionId,
    };

    const settings: Record<string, unknown> = {
      maxOutputTokens: event.maxOutputTokens,
      temperature: event.temperature,
      topP: event.topP,
      topK: event.topK,
      presencePenalty: event.presencePenalty,
      frequencyPenalty: event.frequencyPenalty,
      seed: event.seed,
      maxRetries: event.maxRetries,
    };

    const providerName = mapProviderName(event.provider);
    const operationName = mapOperationName(event.operationId);
    const baseSupplementalAttributes = selectSupplementalAttributes(
      telemetry,
      this.supplementalAttributes,
      {
        headers: getHeaderAttributes(event.headers),
      },
    );

    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': operationName,
      'gen_ai.provider.name': providerName,
      'gen_ai.request.model': event.modelId,
      'gen_ai.agent.name': telemetry.functionId,
      'gen_ai.output.type': 'json',
      'gen_ai.request.frequency_penalty': event.frequencyPenalty,
      'gen_ai.request.max_tokens': event.maxOutputTokens,
      'gen_ai.request.presence_penalty': event.presencePenalty,
      'gen_ai.request.temperature': event.temperature ?? undefined,
      'gen_ai.request.top_k': event.topK,
      'gen_ai.request.top_p': event.topP,
      'gen_ai.request.seed': event.seed,
      'gen_ai.system_instructions': event.system
        ? {
            input: () =>
              JSON.stringify(formatSystemInstructions(event.system!)),
          }
        : undefined,
      'gen_ai.input.messages': {
        input: () =>
          JSON.stringify(
            formatModelMessages({
              prompt: event.prompt,
              messages: event.messages,
            }),
          ),
      },
      ...baseSupplementalAttributes,
      ...selectSupplementalAttributes(telemetry, this.supplementalAttributes, {
        schema: {
          'ai.schema': event.schema
            ? { input: () => JSON.stringify(event.schema) }
            : undefined,
          'ai.schema.name': event.schemaName,
          'ai.schema.description': event.schemaDescription,
          'ai.settings.output': event.output,
        },
      }),
    });

    const spanName = this.getAgentSpanName({
      operationName,
      modelId: event.modelId,
      functionId: telemetry.functionId,
    });
    const rootSpan = this.tracer.startSpan(spanName, {
      attributes: this.getSpanAttributes({
        attributes,
        spanType: 'operation',
        operationId: event.operationId,
        callId: event.callId,
        runtimeContext: undefined,
      }),
      kind: SpanKind.INTERNAL,
    });
    const rootContext = trace.setSpan(context.active(), rootSpan);

    this.callStates.set(event.callId, {
      operationId: event.operationId,
      telemetry,
      rootSpan,
      rootContext,
      stepSpan: undefined,
      stepContext: undefined,
      inferenceSpan: undefined,
      inferenceContext: undefined,
      embedSpans: new Map(),
      rerankSpan: undefined,
      decisionSpan: undefined,
      extractionSpan: undefined,
      toolSpans: new Map(),
      settings,
      provider: event.provider,
      modelId: event.modelId,
      runtimeContext: undefined,
      baseSupplementalAttributes,
      objectSystemInstructions: event.system,
    });
  }

  /** @deprecated */
  onObjectStepStart(event: GenerateObjectStepStartEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan || !state.rootContext) return;

    const { telemetry } = state;
    const providerName = mapProviderName(event.provider);
    const systemInstructionCount =
      state.objectSystemInstructions == null
        ? 0
        : formatSystemInstructions(state.objectSystemInstructions).length;
    const inputMessages = event.promptMessages?.slice(systemInstructionCount);

    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': providerName,
      'gen_ai.request.model': event.modelId,
      'gen_ai.output.type': 'json',
      'gen_ai.request.frequency_penalty': state.settings.frequencyPenalty as
        | number
        | undefined,
      'gen_ai.request.max_tokens': state.settings.maxOutputTokens as
        | number
        | undefined,
      'gen_ai.request.presence_penalty': state.settings.presencePenalty as
        | number
        | undefined,
      'gen_ai.request.temperature': (state.settings.temperature ?? undefined) as
        | number
        | undefined,
      'gen_ai.request.top_k': state.settings.topK as number | undefined,
      'gen_ai.request.top_p': state.settings.topP as number | undefined,
      'gen_ai.system_instructions':
        state.objectSystemInstructions != null
          ? {
              input: () =>
                JSON.stringify(
                  formatSystemInstructions(state.objectSystemInstructions!),
                ),
            }
          : undefined,
      'gen_ai.input.messages': {
        input: () =>
          inputMessages
            ? JSON.stringify(formatInputMessages(inputMessages))
            : undefined,
      },
      ...state.baseSupplementalAttributes,
    });

    const spanName = `chat ${event.modelId}`;
    state.inferenceSpan = this.tracer.startSpan(
      spanName,
      {
        attributes: this.getSpanAttributes({
          attributes,
          spanType: 'languageModel',
          operationId: state.operationId,
          callId: event.callId,
          runtimeContext: state.runtimeContext,
        }),
        kind: SpanKind.CLIENT,
      },
      state.rootContext,
    );
    state.inferenceContext = trace.setSpan(
      state.rootContext,
      state.inferenceSpan,
    );
  }

  /** @deprecated */
  onObjectStepEnd(event: GenerateObjectStepEndEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.inferenceSpan) return;

    if (event.finishReason === 'error') {
      state.inferenceSpan.setStatus({ code: SpanStatusCode.ERROR });
    }

    const { telemetry } = state;

    state.inferenceSpan.setAttributes(
      selectAttributes(telemetry, {
        ...getServerAttributes(event.request.url),
        'gen_ai.response.finish_reasons': [event.finishReason],
        'gen_ai.response.id': event.response.id,
        'gen_ai.response.model': event.response.modelId,
        'gen_ai.usage.input_tokens': event.usage.inputTokens,
        'gen_ai.usage.output_tokens': event.usage.outputTokens,
        'gen_ai.usage.cache_read.input_tokens':
          event.usage.inputTokenDetails?.cacheReadTokens,
        'gen_ai.output.messages': {
          output: () => {
            try {
              return JSON.stringify(
                formatObjectOutputMessages({
                  objectText: event.objectText,
                  finishReason: event.finishReason,
                }),
              );
            } catch {
              return event.objectText;
            }
          },
        },
        ...selectSupplementalAttributes(
          telemetry,
          this.supplementalAttributes,
          {
            providerMetadata: {
              'ai.response.providerMetadata': event.providerMetadata
                ? JSON.stringify(event.providerMetadata)
                : undefined,
            },
            usage: getDetailedUsageAttributes(event.usage),
          },
        ),
      }),
    );

    state.inferenceSpan.end();
    state.inferenceSpan = undefined;
    state.inferenceContext = undefined;
  }

  private onEmbedOperationStart(
    event: InferTelemetryEvent<EmbedStartEvent>,
  ): void {
    const telemetry: TelemetryOptions = {
      recordInputs: event.recordInputs,
      recordOutputs: event.recordOutputs,
      functionId: event.functionId,
    };

    const runtimeContext = event.runtimeContext;
    const providerName = mapProviderName(event.provider);
    const baseSupplementalAttributes = selectSupplementalAttributes(
      telemetry,
      this.supplementalAttributes,
      {
        runtimeContext: getRuntimeContextAttributes(runtimeContext),
        headers: getHeaderAttributes(event.headers),
      },
    );
    const value = event.value;
    const isMany = event.operationId === 'ai.embedMany';
    const operationName = mapOperationName(event.operationId);

    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': operationName,
      'gen_ai.provider.name': providerName,
      'gen_ai.request.model': event.modelId,
      ...baseSupplementalAttributes,
      ...selectSupplementalAttributes(telemetry, this.supplementalAttributes, {
        embedding: isMany
          ? {
              'ai.values': {
                input: () => (value as string[]).map(v => JSON.stringify(v)),
              },
            }
          : {
              'ai.value': {
                input: () => JSON.stringify(value),
              },
            },
      }),
    });

    const spanName = `${operationName} ${event.modelId}`;
    const rootSpan = this.tracer.startSpan(spanName, {
      attributes: this.getSpanAttributes({
        attributes,
        spanType: 'operation',
        operationId: event.operationId,
        callId: event.callId,
        runtimeContext,
      }),
      kind: SpanKind.CLIENT,
    });
    const rootContext = trace.setSpan(context.active(), rootSpan);

    this.callStates.set(event.callId, {
      operationId: event.operationId,
      telemetry,
      rootSpan,
      rootContext,
      stepSpan: undefined,
      stepContext: undefined,
      inferenceSpan: undefined,
      inferenceContext: undefined,
      embedSpans: new Map(),
      rerankSpan: undefined,
      decisionSpan: undefined,
      extractionSpan: undefined,
      toolSpans: new Map(),
      settings: { maxRetries: event.maxRetries },
      provider: event.provider,
      modelId: event.modelId,
      runtimeContext,
      baseSupplementalAttributes,
    });
  }

  onStepStart(event: OtelStepStartEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan || !state.rootContext) return;

    const { telemetry } = state;
    state.runtimeContext = event.runtimeContext as
      | Record<string, unknown>
      | undefined;
    const stepAttributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': 'agent_step',
      ...state.baseSupplementalAttributes,
      ...selectSupplementalAttributes(telemetry, this.supplementalAttributes, {
        toolChoice: {
          'ai.prompt.toolChoice': {
            input: () =>
              event.stepToolChoice != null
                ? JSON.stringify(event.stepToolChoice)
                : undefined,
          },
        },
      }),
    });

    const rootContext = state.rootContext;
    const options = {
      attributes: this.getSpanAttributes({
        attributes: stepAttributes,
        spanType: 'step',
        operationId: state.operationId,
        callId: event.callId,
        runtimeContext: state.runtimeContext,
      }),
      kind: SpanKind.INTERNAL,
      startTime: getEventTime(event),
    };
    const startStepSpan = () =>
      this.tracer.startSpan(
        `step ${event.steps.length + 1}`,
        options,
        rootContext,
      );
    state.stepSpan =
      state.durableContext != null && this.durable != null
        ? this.durable.withIds(
            {
              spanId: deriveSpanId(event.callId, 'step', event.stepNumber),
              samplingDecision: state.durableContext.samplingDecision,
              traceState: state.durableContext.traceState,
            },
            startStepSpan,
          )
        : startStepSpan();
    state.stepContext = trace.setSpan(rootContext, state.stepSpan);
  }

  onLanguageModelCallStart(
    event: InferTelemetryEvent<LanguageModelCallStartEvent>,
  ): void {
    const existingState = this.getCallState(event.callId);
    // The durable steps already reported the run's model calls live.
    if (existingState?.durableContext) return;

    const state = existingState ?? this.startDurableModelCall(event);
    if (!state?.stepContext) return;

    // A stream retry or a steering interrupt starts a new model call without
    // ending the previous one.
    if (state.inferenceSpan != null) {
      state.inferenceSpan.setStatus({ code: SpanStatusCode.ERROR });
      state.inferenceSpan.end(getEventTime(event));
      state.inferenceSpan = undefined;
      state.inferenceContext = undefined;
    }
    this.recordInferenceDuration(state, {
      errorType: '_OTHER',
      endTimestamp: getEventTimestamp(event),
    });

    const { telemetry } = state;
    const providerName = mapProviderName(event.provider);
    const toolDefinitions = event.tools?.map(redactToolDefinition);
    state.inferenceToolDefinitions = toolDefinitions;
    state.inferenceMetrics = {
      startTime: performance.now(),
      startTimestamp: getEventTimestamp(event),
      provider: event.provider,
      modelId: event.modelId,
    };

    const inferenceAttributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': 'chat',
      ...(state.liveDurableContext ? state.baseSupplementalAttributes : {}),
      'gen_ai.provider.name': providerName,
      'gen_ai.request.model': event.modelId,
      'gen_ai.request.frequency_penalty': state.settings.frequencyPenalty as
        | number
        | undefined,
      'gen_ai.request.max_tokens': state.settings.maxOutputTokens as
        | number
        | undefined,
      'gen_ai.request.presence_penalty': state.settings.presencePenalty as
        | number
        | undefined,
      'gen_ai.request.stop_sequences': state.settings.stopSequences as
        | string[]
        | undefined,
      'gen_ai.request.temperature': (state.settings.temperature ?? undefined) as
        | number
        | undefined,
      'gen_ai.request.top_k': state.settings.topK as number | undefined,
      'gen_ai.request.top_p': state.settings.topP as number | undefined,
      'gen_ai.system_instructions':
        event.instructions != null
          ? {
              input: () =>
                JSON.stringify(formatSystemInstructions(event.instructions!)),
            }
          : undefined,
      'gen_ai.input.messages': {
        input: () => {
          const formattedMessages = formatModelMessages({
            prompt: undefined,
            messages: event.messages,
          });

          return formattedMessages.length > 0
            ? JSON.stringify(formattedMessages)
            : undefined;
        },
      },
      'gen_ai.tool.definitions': {
        input: () =>
          toolDefinitions ? JSON.stringify(toolDefinitions) : undefined,
      },
    });

    const inferenceSpanAttributes = this.getSpanAttributes({
      attributes: inferenceAttributes,
      spanType: 'languageModel',
      operationId: state.operationId,
      callId: event.callId,
      runtimeContext: state.runtimeContext,
    });
    const startInferenceSpan = () =>
      this.tracer.startSpan(
        `chat ${event.modelId}`,
        {
          attributes: inferenceSpanAttributes,
          kind: SpanKind.CLIENT,
          startTime: getEventTime(event),
        },
        state.stepContext,
      );
    state.inferenceSpan = this.withDurableSampling(state, startInferenceSpan);
    state.inferenceContext = trace.setSpan(
      state.stepContext,
      state.inferenceSpan,
    );
  }

  onLanguageModelCallEnd(event: LanguageModelCallEndEvent): void {
    const state = this.getCallState(event.callId);
    if (state?.durableContext || !state?.inferenceSpan) return;

    this.recordInferenceDuration(state, {
      responseTimeMs: event.performance.responseTimeMs,
      provider: event.provider,
      responseModelId: event.modelId,
      errorType: event.finishReason === 'error' ? '_OTHER' : undefined,
      endTimestamp: getEventTimestamp(event),
    });

    if (event.finishReason === 'error') {
      state.inferenceSpan.setStatus({ code: SpanStatusCode.ERROR });
    }

    const { telemetry } = state;
    const providerName = mapProviderName(event.provider);
    const toolDefinitions = [...(state.inferenceToolDefinitions ?? [])];
    const definedToolNames = new Set(
      toolDefinitions.flatMap(tool =>
        typeof tool.name === 'string' ? [tool.name] : [],
      ),
    );
    let hasObservedProviderTools = false;

    for (const part of event.content) {
      if (
        part.type !== 'tool-call' ||
        !part.providerExecuted ||
        definedToolNames.has(part.toolName)
      ) {
        continue;
      }

      toolDefinitions.push({
        type: 'extension',
        name: part.toolName,
      });
      definedToolNames.add(part.toolName);
      hasObservedProviderTools = true;
    }

    state.inferenceSpan.setAttributes(
      selectAttributes(telemetry, {
        ...getGenAIClientPerformanceAttributes(event.performance),
        ...getServerAttributes(event.request?.url),
        'gen_ai.provider.name': providerName,
        'gen_ai.response.finish_reasons': [event.finishReason],
        'gen_ai.response.id': event.responseId,
        'gen_ai.response.model': event.modelId,
        'gen_ai.usage.input_tokens': event.usage.inputTokens,
        'gen_ai.usage.output_tokens': event.usage.outputTokens,
        'gen_ai.usage.cache_read.input_tokens':
          event.usage.inputTokenDetails?.cacheReadTokens,
        'gen_ai.usage.cache_creation.input_tokens':
          event.usage.inputTokenDetails?.cacheWriteTokens,
        'gen_ai.output.messages': {
          output: () =>
            JSON.stringify(
              formatOutputContent({
                content: event.content,
                finishReason: event.finishReason,
              }),
            ),
        },
        'gen_ai.tool.definitions': hasObservedProviderTools
          ? {
              input: () => JSON.stringify(toolDefinitions),
            }
          : undefined,
        ...selectSupplementalAttributes(
          telemetry,
          this.supplementalAttributes,
          {
            providerMetadata: {
              'ai.response.providerMetadata': event.providerMetadata
                ? JSON.stringify(event.providerMetadata)
                : undefined,
            },
            usage: getDetailedUsageAttributes(event.usage),
          },
        ),
      }),
    );

    const finalToolOutputs = new Map<
      string,
      Extract<
        (typeof event.content)[number],
        { type: 'tool-result' | 'tool-error' }
      >
    >();
    for (const part of event.content) {
      if (
        part.type === 'tool-error' ||
        (part.type === 'tool-result' && part.preliminary !== true)
      ) {
        finalToolOutputs.set(part.toolCallId, part);
      }
    }

    const endTime = getEventTime(event);
    const recordedToolCallIds = new Set<string>();
    for (const part of event.content) {
      if (
        part.type !== 'tool-call' ||
        !part.providerExecuted ||
        recordedToolCallIds.has(part.toolCallId)
      ) {
        continue;
      }
      recordedToolCallIds.add(part.toolCallId);

      const toolSpanOptions = {
        attributes: this.getSpanAttributes({
          attributes: selectAttributes(telemetry, {
            'gen_ai.operation.name': 'execute_tool',
            'gen_ai.tool.name': part.toolName,
            'gen_ai.tool.call.id': part.toolCallId,
            'gen_ai.tool.type': 'extension',
            'gen_ai.tool.call.arguments': {
              input: () => JSON.stringify(part.input),
            },
          }),
          spanType: 'tool',
          operationId: state.operationId,
          callId: event.callId,
          runtimeContext: state.runtimeContext,
        }),
        kind: SpanKind.INTERNAL,
        startTime: endTime,
      };
      const toolSpan = this.withDurableSampling(state, () =>
        this.tracer.startSpan(
          `execute_tool ${part.toolName}`,
          toolSpanOptions,
          state.inferenceContext,
        ),
      );

      const toolOutput = finalToolOutputs.get(part.toolCallId);
      if (toolOutput?.type === 'tool-result') {
        try {
          toolSpan.setAttributes(
            selectAttributes(telemetry, {
              'gen_ai.tool.call.result': {
                output: () => JSON.stringify(toolOutput.output),
              },
            }),
          );
        } catch {
          // JSON.stringify might fail for non-serializable results
        }
      } else if (toolOutput?.type === 'tool-error') {
        recordErrorOnSpan(toolSpan, toolOutput.error);
      }

      toolSpan.end(endTime);
    }

    state.inferenceSpan.end(endTime);
    state.inferenceSpan = undefined;
    state.inferenceContext = undefined;
    state.inferenceToolDefinitions = undefined;

    if (state.liveDurableContext) {
      this.cleanupCallState(event.callId);
    }
  }

  /**
   * Starts a model call reported live from a durable step. The run's root and
   * step spans are reported when the run ends, so the model call is parented
   * to the step span's derived ID.
   */
  private startDurableModelCall(
    event: InferTelemetryEvent<LanguageModelCallStartEvent>,
  ): CallState | undefined {
    const durable = event.durableContext;
    if (
      durable?.phase !== 'live' ||
      durable.stepNumber == null ||
      this.durable == null
    )
      return undefined;
    const run = durable.run;
    const stepContext = trace.setSpanContext(context.active(), {
      traceId: run.traceId,
      spanId: deriveSpanId(event.callId, 'step', durable.stepNumber),
      traceFlags: run.traceFlags,
      traceState:
        run.traceState == null ? undefined : createTraceState(run.traceState),
      isRemote: true,
    });
    const telemetryEvent = event;
    const state: CallState = {
      operationId: 'ai.workflowAgent.stream',
      telemetry: {
        recordInputs: telemetryEvent.recordInputs,
        recordOutputs: telemetryEvent.recordOutputs,
        functionId: telemetryEvent.functionId,
      },
      rootSpan: undefined,
      rootContext: undefined,
      stepSpan: undefined,
      stepContext,
      inferenceSpan: undefined,
      inferenceContext: undefined,
      embedSpans: new Map(),
      rerankSpan: undefined,
      decisionSpan: undefined,
      extractionSpan: undefined,
      toolSpans: new Map(),
      settings: {
        maxOutputTokens: event.maxOutputTokens,
        temperature: event.temperature,
        topP: event.topP,
        topK: event.topK,
        presencePenalty: event.presencePenalty,
        frequencyPenalty: event.frequencyPenalty,
        stopSequences: event.stopSequences,
        seed: event.seed,
      },
      provider: event.provider,
      modelId: event.modelId,
      runtimeContext: durable.runtimeContext,
      baseSupplementalAttributes: selectSupplementalAttributes(
        {
          recordInputs: telemetryEvent.recordInputs,
          recordOutputs: telemetryEvent.recordOutputs,
        },
        this.supplementalAttributes,
        {
          runtimeContext: getRuntimeContextAttributes(durable.runtimeContext),
          headers: getHeaderAttributes(durable.headers),
        },
      ),
      liveDurableContext: run,
    };
    this.callStates.set(event.callId, state);
    return state;
  }

  /**
   * Ends a model call reported live from a durable step that failed or was
   * aborted before its end event.
   */
  private endDurableModelCall(
    callId: string,
    {
      error,
      errorType,
      endTimestamp,
    }: {
      error?: unknown;
      errorType: string;
      endTimestamp: number | undefined;
    },
  ): void {
    const state = this.getCallState(callId);
    if (!state?.liveDurableContext) return;

    this.recordInferenceDuration(state, { errorType, endTimestamp });
    if (state.inferenceSpan) {
      if (error !== undefined) {
        recordErrorOnSpan(state.inferenceSpan, error);
      }
      state.inferenceSpan.end(
        endTimestamp == null ? undefined : new Date(endTimestamp),
      );
    }
    this.cleanupCallState(callId);
  }

  onToolExecutionStart(event: ToolExecutionStartEvent): void {
    const state = this.getCallState(event.callId);
    const parentContext = state?.stepContext ?? state?.rootContext;
    if (!state || !parentContext) return;

    const { telemetry } = state;
    const { toolCall } = event;

    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': toolCall.toolName,
      'gen_ai.tool.call.id': toolCall.toolCallId,
      'gen_ai.tool.type': toolCall.providerExecuted ? 'extension' : 'function',
      'gen_ai.tool.call.arguments': {
        input: () => JSON.stringify(toolCall.input),
      },
    });

    const spanName = `execute_tool ${toolCall.toolName}`;
    const toolSpanOptions = {
      attributes: this.getSpanAttributes({
        attributes,
        spanType: 'tool',
        operationId: state.operationId,
        callId: event.callId,
        runtimeContext: state.runtimeContext,
      }),
      kind: SpanKind.INTERNAL,
      startTime: getEventTime(event),
    };
    const toolSpan = this.withDurableSampling(state, () =>
      this.tracer.startSpan(spanName, toolSpanOptions, parentContext),
    );
    const toolContext = trace.setSpan(parentContext, toolSpan);

    state.toolSpans.set(toolCall.toolCallId, {
      span: toolSpan,
      context: toolContext,
    });
  }

  onToolExecutionEnd(event: ToolExecutionEndEvent): void {
    const state = this.getCallState(event.callId);
    if (!state) return;

    const toolSpanEntry = state.toolSpans.get(event.toolCall.toolCallId);
    if (!toolSpanEntry) return;

    const { span } = toolSpanEntry;
    const { telemetry } = state;

    const { toolOutput } = event;
    span.setAttributes(
      selectAttributes(telemetry, {
        'gen_ai.execute_tool.duration': msToSeconds(event.toolExecutionMs),
      }),
    );

    if (toolOutput.type === 'tool-result') {
      try {
        span.setAttributes(
          selectAttributes(telemetry, {
            'gen_ai.tool.call.result': {
              output: () => JSON.stringify(toolOutput.output),
            },
          }),
        );
      } catch {
        // JSON.stringify might fail for non-serializable results
      }
    } else {
      recordErrorOnSpan(span, toolOutput.error);
    }

    span.end(getEventTime(event));
    state.toolSpans.delete(event.toolCall.toolCallId);
  }

  onStepEnd(event: GenerateTextStepEndEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.stepSpan) return;

    // Streams can close after an error chunk without a model-call end event.
    this.recordInferenceDuration(state, {
      errorType: event.finishReason === 'error' ? '_OTHER' : undefined,
      endTimestamp: getEventTimestamp(event),
    });

    if (event.finishReason === 'error') {
      state.stepSpan.setStatus({ code: SpanStatusCode.ERROR });
    }

    const { telemetry } = state;

    state.stepSpan.setAttributes(
      selectSupplementalAttributes(telemetry, this.supplementalAttributes, {
        providerMetadata: {
          'ai.response.providerMetadata': event.providerMetadata
            ? JSON.stringify(event.providerMetadata)
            : undefined,
        },
        usage: getDetailedUsageAttributes(event.usage),
      }),
    );

    state.stepSpan.end(getEventTime(event));
    state.stepSpan = undefined;
    state.stepContext = undefined;
  }

  /** @deprecated Use `onStepEnd` instead. */
  onStepFinish(event: GenerateTextStepEndEvent): void {
    this.onStepEnd(event);
  }

  onStepError(event: GenerateTextStepErrorEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.stepSpan) return;

    this.recordInferenceDuration(state, {
      errorType: event.error instanceof Error ? event.error.name : '_OTHER',
      endTimestamp: getEventTimestamp(event),
    });

    if (state.inferenceSpan) {
      recordErrorOnSpan(state.inferenceSpan, event.error);
      state.inferenceSpan.end(getEventTime(event));
      state.inferenceSpan = undefined;
      state.inferenceContext = undefined;
    }

    recordErrorOnSpan(state.stepSpan, event.error);
    state.stepSpan.end(getEventTime(event));
    state.stepSpan = undefined;
    state.stepContext = undefined;
  }

  onEnd(
    event:
      | GenerateTextEndEvent
      | GenerateObjectEndEvent<unknown>
      | EmbedEndEvent
      | RerankEndEvent
      | GenerateSpeechEndEvent
      | TranscriptionEndEvent,
  ): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan) return;

    if (
      state.operationId === 'ai.embed' ||
      state.operationId === 'ai.embedMany'
    ) {
      this.onEmbedOperationEnd(event as EmbedEndEvent);
      return;
    }

    if (state.operationId === 'ai.rerank') {
      this.onRerankOperationEnd(event as RerankEndEvent);
      return;
    }

    if (
      state.operationId === 'ai.generateSpeech' ||
      state.operationId === 'ai.transcribe'
    ) {
      this.onAudioOperationEnd(
        event as GenerateSpeechEndEvent | TranscriptionEndEvent,
      );
      return;
    }

    if (
      state.operationId === 'ai.generateObject' ||
      state.operationId === 'ai.streamObject'
    ) {
      this.onObjectOperationEnd(event as GenerateObjectEndEvent<unknown>);
      return;
    }

    this.onGenerateEnd(event as GenerateTextEndEvent);
  }

  experimental_onStreamTranscriptionEnd(
    event: InferTelemetryEvent<StreamTranscriptionEndEvent>,
  ): void {
    this.onAudioOperationEnd(event);
  }

  private onAudioOperationEnd(
    event:
      | GenerateSpeechEndEvent
      | TranscriptionEndEvent
      | StreamTranscriptionEndEvent,
  ): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan) return;

    const outputAudio =
      event.operationId === 'ai.generateSpeech' ? event.audio : undefined;
    const inputAudio =
      event.operationId === 'ai.generateSpeech' ? undefined : event.audio;
    const transcript = 'segments' in event ? event.text : undefined;

    state.rootSpan.setAttributes(
      selectAttributes(state.telemetry, {
        'ai.request.audio.size':
          inputAudio == null
            ? undefined
            : { input: () => inputAudio.byteLength },
        'ai.request.audio.media_type':
          inputAudio == null
            ? undefined
            : { input: () => inputAudio.mediaType },
        'ai.response.text':
          transcript == null ? undefined : { output: () => transcript },
        'gen_ai.output.messages':
          transcript == null
            ? undefined
            : {
                output: () =>
                  JSON.stringify([
                    {
                      role: 'assistant',
                      parts: [{ type: 'text', content: transcript }],
                    },
                  ]),
              },
        'ai.response.audio.size':
          outputAudio == null
            ? undefined
            : { output: () => outputAudio.byteLength },
        'ai.response.audio.media_type':
          outputAudio == null
            ? undefined
            : { output: () => outputAudio.mediaType },
        'ai.response.audio.format':
          outputAudio == null || !('format' in outputAudio)
            ? undefined
            : { output: () => String(outputAudio.format) },
        ...getProviderUsageAttributes({
          usage: event.usage,
          prefix: 'gen_ai.usage',
        }),
        ...selectSupplementalAttributes(
          state.telemetry,
          this.supplementalAttributes,
          {
            usage: {
              'ai.response.usage':
                event.usage == null ? undefined : JSON.stringify(event.usage),
            },
            providerMetadata: {
              'ai.response.providerMetadata':
                event.providerMetadata == null
                  ? undefined
                  : JSON.stringify(event.providerMetadata),
            },
          },
        ),
      }),
    );

    state.rootSpan.end();
    this.cleanupCallState(event.callId);
  }

  private onGenerateEnd(event: GenerateTextEndEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan) return;

    if (event.finishReason === 'error') {
      state.rootSpan.setStatus({ code: SpanStatusCode.ERROR });
    }

    const { telemetry } = state;

    state.rootSpan.setAttributes(
      selectAttributes(telemetry, {
        'gen_ai.response.finish_reasons': [event.finishReason],
        'gen_ai.usage.input_tokens': event.usage.inputTokens,
        'gen_ai.usage.output_tokens': event.usage.outputTokens,
        'gen_ai.usage.cache_read.input_tokens':
          event.usage.inputTokenDetails?.cacheReadTokens,
        'gen_ai.usage.cache_creation.input_tokens':
          event.usage.inputTokenDetails?.cacheWriteTokens,
        'gen_ai.output.messages': {
          output: () =>
            JSON.stringify(
              formatOutputContent({
                content: event.content,
                finishReason: event.finishReason,
              }),
            ),
        },
        ...selectSupplementalAttributes(
          telemetry,
          this.supplementalAttributes,
          {
            providerMetadata: {
              'ai.response.providerMetadata': event.finalStep.providerMetadata
                ? JSON.stringify(event.finalStep.providerMetadata)
                : undefined,
            },
            usage: getDetailedUsageAttributes(event.usage),
          },
        ),
      }),
    );

    state.rootSpan.end(getEventTime(event));
    this.cleanupCallState(event.callId);
  }

  private onObjectOperationEnd(event: GenerateObjectEndEvent<unknown>): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan) return;

    if (event.finishReason === 'error') {
      state.rootSpan.setStatus({ code: SpanStatusCode.ERROR });
    }

    const { telemetry } = state;

    state.rootSpan.setAttributes(
      selectAttributes(telemetry, {
        'gen_ai.response.finish_reasons': [event.finishReason],
        'gen_ai.usage.input_tokens': event.usage.inputTokens,
        'gen_ai.usage.output_tokens': event.usage.outputTokens,
        'gen_ai.usage.cache_read.input_tokens':
          event.usage.inputTokenDetails?.cacheReadTokens,
        'gen_ai.output.messages': {
          output: () =>
            event.object != null
              ? JSON.stringify(
                  formatObjectOutputMessages({
                    objectText: JSON.stringify(event.object),
                    finishReason: event.finishReason,
                  }),
                )
              : undefined,
        },
        ...selectSupplementalAttributes(
          telemetry,
          this.supplementalAttributes,
          {
            providerMetadata: {
              'ai.response.providerMetadata': event.providerMetadata
                ? JSON.stringify(event.providerMetadata)
                : undefined,
            },
            usage: getDetailedUsageAttributes(event.usage),
          },
        ),
      }),
    );

    state.rootSpan.end();
    this.cleanupCallState(event.callId);
  }

  private onEmbedOperationEnd(event: EmbedEndEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan) return;

    const { telemetry } = state;
    const isMany = state.operationId === 'ai.embedMany';

    state.rootSpan.setAttributes(
      selectAttributes(telemetry, {
        ...selectSupplementalAttributes(
          telemetry,
          this.supplementalAttributes,
          {
            embedding: isMany
              ? {
                  'ai.embeddings': {
                    output: () =>
                      (event.embedding as number[][]).map(e =>
                        JSON.stringify(e),
                      ),
                  },
                }
              : {
                  'ai.embedding': {
                    output: () => JSON.stringify(event.embedding),
                  },
                },
          },
        ),
      }),
    );

    state.rootSpan.end();
    this.cleanupCallState(event.callId);
  }

  onEmbedStart(event: EmbeddingModelCallStartEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan || !state.rootContext) return;

    const { telemetry } = state;
    const providerName = mapProviderName(state.provider);

    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': 'embeddings',
      'gen_ai.provider.name': providerName,
      'gen_ai.request.model': state.modelId,
      ...state.baseSupplementalAttributes,
      ...selectSupplementalAttributes(telemetry, this.supplementalAttributes, {
        embedding: {
          'ai.values': {
            input: () => event.values.map(v => JSON.stringify(v)),
          },
        },
      }),
    });

    const spanName = `embeddings ${state.modelId}`;
    const embedSpan = this.tracer.startSpan(
      spanName,
      {
        attributes: this.getSpanAttributes({
          attributes,
          spanType: 'embedding',
          operationId: state.operationId,
          callId: event.callId,
          runtimeContext: state.runtimeContext,
        }),
        kind: SpanKind.CLIENT,
      },
      state.rootContext,
    );
    const embedContext = trace.setSpan(state.rootContext, embedSpan);

    state.embedSpans.set(event.embedCallId, {
      span: embedSpan,
      context: embedContext,
    });
  }

  onEmbedEnd(event: EmbeddingModelCallEndEvent): void {
    const state = this.getCallState(event.callId);
    if (!state) return;

    const embedSpanEntry = state.embedSpans.get(event.embedCallId);
    if (!embedSpanEntry) return;

    const { span } = embedSpanEntry;
    const { telemetry } = state;

    span.setAttributes(
      selectAttributes(telemetry, {
        'gen_ai.usage.input_tokens': event.usage.tokens,
        ...selectSupplementalAttributes(
          telemetry,
          this.supplementalAttributes,
          {
            embedding: {
              'ai.embeddings': {
                output: () =>
                  event.embeddings.map(embedding => JSON.stringify(embedding)),
              },
            },
          },
        ),
      }),
    );

    span.end();
    state.embedSpans.delete(event.embedCallId);
  }

  private onRerankOperationStart(
    event: InferTelemetryEvent<RerankStartEvent>,
  ): void {
    const telemetry: TelemetryOptions = {
      recordInputs: event.recordInputs,
      recordOutputs: event.recordOutputs,
      functionId: event.functionId,
    };

    const runtimeContext = event.runtimeContext;
    const providerName = mapProviderName(event.provider);
    const baseSupplementalAttributes = selectSupplementalAttributes(
      telemetry,
      this.supplementalAttributes,
      {
        runtimeContext: getRuntimeContextAttributes(runtimeContext),
        headers: getHeaderAttributes(event.headers),
      },
    );

    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': 'rerank',
      'gen_ai.provider.name': providerName,
      'gen_ai.request.model': event.modelId,
      ...baseSupplementalAttributes,
      ...selectSupplementalAttributes(telemetry, this.supplementalAttributes, {
        reranking: {
          'ai.documents': {
            input: () => event.documents.map(d => JSON.stringify(d)),
          },
        },
      }),
    });

    const spanName = `rerank ${event.modelId}`;
    const rootSpan = this.tracer.startSpan(spanName, {
      attributes: this.getSpanAttributes({
        attributes,
        spanType: 'operation',
        operationId: event.operationId,
        callId: event.callId,
        runtimeContext,
      }),
      kind: SpanKind.CLIENT,
    });
    const rootContext = trace.setSpan(context.active(), rootSpan);

    this.callStates.set(event.callId, {
      operationId: event.operationId,
      telemetry,
      rootSpan,
      rootContext,
      stepSpan: undefined,
      stepContext: undefined,
      inferenceSpan: undefined,
      inferenceContext: undefined,
      embedSpans: new Map(),
      rerankSpan: undefined,
      decisionSpan: undefined,
      extractionSpan: undefined,
      toolSpans: new Map(),
      settings: { maxRetries: event.maxRetries },
      provider: event.provider,
      modelId: event.modelId,
      runtimeContext,
      baseSupplementalAttributes,
    });
  }

  private onRerankOperationEnd(event: RerankEndEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan) return;

    state.rootSpan.end();
    this.cleanupCallState(event.callId);
  }

  onRerankStart(event: RerankingModelCallStartEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan || !state.rootContext) return;

    const { telemetry } = state;
    const providerName = mapProviderName(state.provider);

    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': 'rerank',
      'gen_ai.provider.name': providerName,
      'gen_ai.request.model': state.modelId,
      ...state.baseSupplementalAttributes,
      ...selectSupplementalAttributes(telemetry, this.supplementalAttributes, {
        reranking: {
          'ai.documents': {
            input: () => event.documents.map(d => JSON.stringify(d)),
          },
        },
      }),
    });

    const spanName = `rerank ${state.modelId}`;
    const rerankSpan = this.tracer.startSpan(
      spanName,
      {
        attributes: this.getSpanAttributes({
          attributes,
          spanType: 'reranking',
          operationId: state.operationId,
          callId: event.callId,
          runtimeContext: state.runtimeContext,
        }),
        kind: SpanKind.CLIENT,
      },
      state.rootContext,
    );
    const rerankContext = trace.setSpan(state.rootContext, rerankSpan);

    state.rerankSpan = { span: rerankSpan, context: rerankContext };
  }

  onRerankEnd(event: RerankingModelCallEndEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.rerankSpan) return;

    const { span } = state.rerankSpan;
    const { telemetry } = state;

    span.setAttributes(
      selectSupplementalAttributes(telemetry, this.supplementalAttributes, {
        reranking: {
          'ai.ranking.type': event.documentsType,
          'ai.ranking': {
            output: () => event.ranking.map(r => JSON.stringify(r)),
          },
        },
      }),
    );

    span.end();
    state.rerankSpan = undefined;
  }

  private onDecideOperationStart(
    event: InferTelemetryEvent<DecideStartEvent>,
  ): void {
    const telemetry: TelemetryOptions = {
      recordInputs: event.recordInputs,
      recordOutputs: event.recordOutputs,
      functionId: event.functionId,
    };
    const runtimeContext = event.runtimeContext;
    const baseSupplementalAttributes = selectSupplementalAttributes(
      telemetry,
      this.supplementalAttributes,
      {
        runtimeContext: getRuntimeContextAttributes(runtimeContext),
        headers: getHeaderAttributes(event.headers),
      },
    );
    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': 'decide',
      'gen_ai.provider.name': mapProviderName(event.provider),
      'gen_ai.request.model': event.modelId,
      ...baseSupplementalAttributes,
      ...selectSupplementalAttributes(telemetry, this.supplementalAttributes, {
        experimental_decision: {
          'ai.decision.state': {
            input: () => stringifyDecisionStateForTelemetry(event.state),
          },
          'ai.decision.questions': {
            input: () => JSON.stringify(event.questions),
          },
        },
      }),
    });
    const rootSpan = this.tracer.startSpan(`decide ${event.modelId}`, {
      attributes: this.getSpanAttributes({
        attributes,
        spanType: 'operation',
        operationId: event.operationId,
        callId: event.callId,
        runtimeContext,
      }),
      kind: SpanKind.CLIENT,
    });
    const rootContext = trace.setSpan(context.active(), rootSpan);

    this.callStates.set(event.callId, {
      operationId: event.operationId,
      telemetry,
      rootSpan,
      rootContext,
      stepSpan: undefined,
      stepContext: undefined,
      inferenceSpan: undefined,
      inferenceContext: undefined,
      embedSpans: new Map(),
      rerankSpan: undefined,
      decisionSpan: undefined,
      extractionSpan: undefined,
      toolSpans: new Map(),
      settings: { maxRetries: event.maxRetries },
      provider: event.provider,
      modelId: event.modelId,
      runtimeContext,
      baseSupplementalAttributes,
    });
  }

  private onDecideOperationEnd(event: DecideEndEvent): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan) return;

    state.rootSpan.setAttributes(
      selectSupplementalAttributes(
        state.telemetry,
        this.supplementalAttributes,
        {
          experimental_decision: {
            'ai.decision.answers': {
              output: () => JSON.stringify(event.answers),
            },
          },
        },
      ),
    );
    state.rootSpan.end();
    this.cleanupCallState(event.callId);
  }

  // Route through deprecated hooks to preserve existing subclass overrides.
  experimental_onDecideStart(
    event: InferTelemetryEvent<DecideStartEvent>,
  ): void {
    this.experimental_onEvaluateStart(event);
  }

  experimental_onDecideEnd(event: DecideEndEvent): void {
    this.experimental_onEvaluateEnd(event);
  }

  experimental_onDecisionModelCallStart(
    event: DecisionModelCallStartEvent,
  ): void {
    this.experimental_onEvaluationModelCallStart(event);
  }

  experimental_onDecisionModelCallEnd(event: DecisionModelCallEndEvent): void {
    this.experimental_onEvaluationModelCallEnd(event);
  }

  /** @deprecated Use `experimental_onDecideStart` instead. */
  experimental_onEvaluateStart(
    event: InferTelemetryEvent<DecideStartEvent>,
  ): void {
    this.onDecideOperationStart(event);
  }

  /** @deprecated Use `experimental_onDecideEnd` instead. */
  experimental_onEvaluateEnd(event: DecideEndEvent): void {
    this.onDecideOperationEnd(event);
  }

  /** @deprecated Use `experimental_onDecisionModelCallStart` instead. */
  experimental_onEvaluationModelCallStart(
    event: InferTelemetryEvent<DecisionModelCallStartEvent>,
  ): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan || !state.rootContext) return;

    const attributes = selectAttributes(state.telemetry, {
      'gen_ai.operation.name': 'decide',
      'gen_ai.provider.name': mapProviderName(state.provider),
      'gen_ai.request.model': state.modelId,
      ...state.baseSupplementalAttributes,
      ...selectSupplementalAttributes(
        state.telemetry,
        this.supplementalAttributes,
        {
          experimental_decision: {
            'ai.decision.state': {
              input: () => stringifyDecisionStateForTelemetry(event.state),
            },
            'ai.decision.questions': {
              input: () => JSON.stringify(event.questions),
            },
          },
        },
      ),
    });
    const span = this.tracer.startSpan(
      `decide ${state.modelId}`,
      {
        attributes: this.getSpanAttributes({
          attributes,
          spanType: 'experimental_decision',
          operationId: event.operationId,
          callId: event.callId,
          runtimeContext: state.runtimeContext,
        }),
        kind: SpanKind.CLIENT,
      },
      state.rootContext,
    );

    state.decisionSpan = {
      span,
      context: trace.setSpan(state.rootContext, span),
    };
  }

  /** @deprecated Use `experimental_onDecisionModelCallEnd` instead. */
  experimental_onEvaluationModelCallEnd(
    event: InferTelemetryEvent<DecisionModelCallEndEvent>,
  ): void {
    const state = this.getCallState(event.callId);
    if (!state?.decisionSpan) return;

    state.decisionSpan.span.setAttributes(
      selectAttributes(state.telemetry, {
        'gen_ai.response.id': event.response?.id,
        'gen_ai.response.model': event.response?.modelId,
        'gen_ai.usage.input_tokens': event.usage?.inputTokens,
        'gen_ai.usage.output_tokens': event.usage?.outputTokens,
        ...selectSupplementalAttributes(
          state.telemetry,
          this.supplementalAttributes,
          {
            experimental_decision: {
              'ai.decision.answers': {
                output: () => JSON.stringify(event.answers),
              },
            },
            providerMetadata: {
              'ai.response.providerMetadata': event.providerMetadata
                ? JSON.stringify(event.providerMetadata)
                : undefined,
            },
          },
        ),
      }),
    );
    state.decisionSpan.span.end();
    state.decisionSpan = undefined;
  }

  experimental_onExtractStart(
    event: InferTelemetryEvent<ExtractStartEvent>,
  ): void {
    const telemetry: TelemetryOptions = {
      recordInputs: event.recordInputs,
      recordOutputs: event.recordOutputs,
      functionId: event.functionId,
    };
    const runtimeContext = event.runtimeContext;
    const baseSupplementalAttributes = selectSupplementalAttributes(
      telemetry,
      this.supplementalAttributes,
      {
        runtimeContext: getRuntimeContextAttributes(runtimeContext),
        headers: getHeaderAttributes(event.headers),
      },
    );
    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': 'extract',
      'gen_ai.provider.name': mapProviderName(event.provider),
      'gen_ai.request.model': event.modelId,
      ...baseSupplementalAttributes,
      ...selectSupplementalAttributes(telemetry, this.supplementalAttributes, {
        experimental_extraction: {
          'ai.extraction.state': {
            input: () => stringifyDecisionStateForTelemetry(event.state),
          },
          'ai.extraction.fields': {
            input: () => JSON.stringify(event.fields),
          },
          'ai.extraction.referenceDate': {
            input: () => event.referenceDate,
          },
        },
      }),
    });
    const rootSpan = this.tracer.startSpan(`extract ${event.modelId}`, {
      attributes: this.getSpanAttributes({
        attributes,
        spanType: 'operation',
        operationId: event.operationId,
        callId: event.callId,
        runtimeContext,
      }),
      kind: SpanKind.CLIENT,
    });
    const rootContext = trace.setSpan(context.active(), rootSpan);

    this.callStates.set(event.callId, {
      operationId: event.operationId,
      telemetry,
      rootSpan,
      rootContext,
      stepSpan: undefined,
      stepContext: undefined,
      inferenceSpan: undefined,
      inferenceContext: undefined,
      embedSpans: new Map(),
      rerankSpan: undefined,
      decisionSpan: undefined,
      extractionSpan: undefined,
      toolSpans: new Map(),
      settings: { maxRetries: event.maxRetries },
      provider: event.provider,
      modelId: event.modelId,
      runtimeContext,
      baseSupplementalAttributes,
    });
  }

  experimental_onExtractEnd(event: InferTelemetryEvent<ExtractEndEvent>): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan) return;

    state.rootSpan.setAttributes(
      selectSupplementalAttributes(
        state.telemetry,
        this.supplementalAttributes,
        {
          experimental_extraction: {
            'ai.extraction.answers': {
              output: () => JSON.stringify(event.answers),
            },
          },
        },
      ),
    );
    state.rootSpan.end();
    this.cleanupCallState(event.callId);
  }

  experimental_onExtractionModelCallStart(
    event: InferTelemetryEvent<ExtractionModelCallStartEvent>,
  ): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan || !state.rootContext) return;

    const attributes = selectAttributes(state.telemetry, {
      'gen_ai.operation.name': 'extract',
      'gen_ai.provider.name': mapProviderName(state.provider),
      'gen_ai.request.model': state.modelId,
      ...state.baseSupplementalAttributes,
      ...selectSupplementalAttributes(
        state.telemetry,
        this.supplementalAttributes,
        {
          experimental_extraction: {
            'ai.extraction.state': {
              input: () => stringifyDecisionStateForTelemetry(event.state),
            },
            'ai.extraction.fields': {
              input: () => JSON.stringify(event.fields),
            },
            'ai.extraction.referenceDate': {
              input: () => event.referenceDate,
            },
          },
        },
      ),
    });
    const span = this.tracer.startSpan(
      `extract ${state.modelId}`,
      {
        attributes: this.getSpanAttributes({
          attributes,
          spanType: 'experimental_extraction',
          operationId: event.operationId,
          callId: event.callId,
          runtimeContext: state.runtimeContext,
        }),
        kind: SpanKind.CLIENT,
      },
      state.rootContext,
    );

    state.extractionSpan = {
      span,
      context: trace.setSpan(state.rootContext, span),
    };
  }

  experimental_onExtractionModelCallEnd(
    event: InferTelemetryEvent<ExtractionModelCallEndEvent>,
  ): void {
    const state = this.getCallState(event.callId);
    if (!state?.extractionSpan) return;

    state.extractionSpan.span.setAttributes(
      selectAttributes(state.telemetry, {
        'gen_ai.response.id': event.response?.id,
        'gen_ai.response.model': event.response?.modelId,
        'gen_ai.usage.input_tokens': event.usage?.inputTokens,
        'gen_ai.usage.output_tokens': event.usage?.outputTokens,
        ...selectSupplementalAttributes(
          state.telemetry,
          this.supplementalAttributes,
          {
            experimental_extraction: {
              'ai.extraction.answers': {
                output: () => JSON.stringify(event.answers),
              },
            },
          },
        ),
      }),
    );
    state.extractionSpan.span.end();
    state.extractionSpan = undefined;
  }

  experimental_onBatchStart(
    event: InferTelemetryEvent<Experimental_BatchStartEvent>,
  ): void {
    const telemetry: TelemetryOptions = {
      recordInputs: event.recordInputs,
      recordOutputs: event.recordOutputs,
      functionId: event.functionId,
    };
    const runtimeContext = event.runtimeContext;
    const providerName = mapProviderName(event.provider);
    const operationName = mapOperationName(event.operationId);
    const baseSupplementalAttributes = selectSupplementalAttributes(
      telemetry,
      this.supplementalAttributes,
      {
        runtimeContext: getRuntimeContextAttributes(runtimeContext),
      },
    );

    const attributes = selectAttributes(telemetry, {
      'gen_ai.operation.name': operationName,
      'gen_ai.provider.name': providerName,
      'gen_ai.agent.name': telemetry.functionId,
      ...getBatchStartAttributes(event),
      ...baseSupplementalAttributes,
    });

    const rootSpan = this.tracer.startSpan(operationName, {
      attributes: this.getSpanAttributes({
        attributes,
        spanType: 'operation',
        operationId: event.operationId,
        callId: event.callId,
        runtimeContext,
      }),
      kind: SpanKind.CLIENT,
      startTime: getEventTime(event),
    });
    const rootContext = trace.setSpan(context.active(), rootSpan);

    this.callStates.set(event.callId, {
      operationId: event.operationId,
      telemetry,
      rootSpan,
      rootContext,
      stepSpan: undefined,
      stepContext: undefined,
      inferenceSpan: undefined,
      inferenceContext: undefined,
      embedSpans: new Map(),
      rerankSpan: undefined,
      decisionSpan: undefined,
      extractionSpan: undefined,
      toolSpans: new Map(),
      settings: {},
      provider: event.provider,
      modelId: '',
      runtimeContext,
      baseSupplementalAttributes,
    });
  }

  experimental_onBatchEnd(
    event: InferTelemetryEvent<Experimental_BatchEndEvent>,
  ): void {
    const state = this.getCallState(event.callId);
    if (!state?.rootSpan) return;

    const endAttributes = selectAttributes(
      state.telemetry,
      getBatchEndAttributes(event),
    );
    if (Object.keys(endAttributes).length > 0) {
      state.rootSpan.setAttributes(endAttributes);
    }

    state.rootSpan.end(getEventTime(event));
    this.cleanupCallState(event.callId);
  }

  onAbort(event: GenerateTextAbortEvent): void {
    const state = this.getCallState(event.callId);
    if (state?.liveDurableContext) {
      this.endDurableModelCall(event.callId, {
        errorType: 'AbortError',
        endTimestamp: getEventTimestamp(event),
      });
      return;
    }
    if (!state?.rootSpan) return;

    const endTime = getEventTime(event);

    this.recordInferenceDuration(state, {
      errorType: 'AbortError',
      endTimestamp: getEventTimestamp(event),
    });

    for (const { span: toolSpan } of state.toolSpans.values()) {
      toolSpan.end(endTime);
    }
    state.toolSpans.clear();

    if (state.inferenceSpan) {
      state.inferenceSpan.end(endTime);
      state.inferenceSpan = undefined;
      state.inferenceContext = undefined;
    }

    if (state.stepSpan) {
      state.stepSpan.end(endTime);
      state.stepSpan = undefined;
      state.stepContext = undefined;
    }

    for (const { span: embedSpan } of state.embedSpans.values()) {
      embedSpan.end(endTime);
    }
    state.embedSpans.clear();

    if (state.rerankSpan) {
      state.rerankSpan.span.end(endTime);
      state.rerankSpan = undefined;
    }

    if (state.decisionSpan) {
      state.decisionSpan.span.end(endTime);
      state.decisionSpan = undefined;
    }

    if (state.extractionSpan) {
      state.extractionSpan.span.end(endTime);
      state.extractionSpan = undefined;
    }

    state.rootSpan.end(endTime);
    this.cleanupCallState(event.callId);
  }

  onError(error: unknown): void {
    const event = error as { callId?: string; error?: unknown };
    if (!event?.callId) return;

    const state = this.getCallState(event.callId);
    const actualError = event.error ?? error;
    if (state?.liveDurableContext) {
      this.endDurableModelCall(event.callId, {
        error: actualError,
        errorType: actualError instanceof Error ? actualError.name : '_OTHER',
        endTimestamp: getEventTimestamp(event),
      });
      return;
    }
    if (!state?.rootSpan) return;

    const endTime = getEventTime(event);

    this.recordInferenceDuration(state, {
      errorType: actualError instanceof Error ? actualError.name : '_OTHER',
      endTimestamp: getEventTimestamp(event),
    });

    for (const { span: toolSpan } of state.toolSpans.values()) {
      recordErrorOnSpan(toolSpan, actualError);
      toolSpan.end(endTime);
    }
    state.toolSpans.clear();

    if (state.inferenceSpan) {
      recordErrorOnSpan(state.inferenceSpan, actualError);
      state.inferenceSpan.end(endTime);
      state.inferenceSpan = undefined;
      state.inferenceContext = undefined;
    }

    if (state.stepSpan) {
      recordErrorOnSpan(state.stepSpan, actualError);
      state.stepSpan.end(endTime);
      state.stepSpan = undefined;
      state.stepContext = undefined;
    }

    for (const { span: embedSpan } of state.embedSpans.values()) {
      recordErrorOnSpan(embedSpan, actualError);
      embedSpan.end(endTime);
    }
    state.embedSpans.clear();

    if (state.rerankSpan) {
      recordErrorOnSpan(state.rerankSpan.span, actualError);
      state.rerankSpan.span.end(endTime);
      state.rerankSpan = undefined;
    }

    if (state.decisionSpan) {
      recordErrorOnSpan(state.decisionSpan.span, actualError);
      state.decisionSpan.span.end(endTime);
      state.decisionSpan = undefined;
    }

    if (state.extractionSpan) {
      recordErrorOnSpan(state.extractionSpan.span, actualError);
      state.extractionSpan.span.end(endTime);
      state.extractionSpan = undefined;
    }

    recordErrorOnSpan(state.rootSpan, actualError);

    state.rootSpan.end(endTime);
    this.cleanupCallState(event.callId);
  }
}
