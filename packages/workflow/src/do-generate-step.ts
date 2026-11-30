import { serializeTelemetryBody } from './serializable-telemetry-body.js';
import type { LanguageModelV4Prompt } from '@ai-sdk/provider';
import { generateId, convertUint8ArrayToBase64 } from '@ai-sdk/provider-utils';
import {
  ToolChoiceViolationError,
  type LanguageModel,
  type ModelMessage,
} from 'ai';
import {
  asLanguageModelUsage,
  convertToLanguageModelPrompt,
  convertLanguageModelContent,
  logWarnings,
  parseToolCall,
  prepareLanguageModelCallOptions,
  prepareRetries,
  prepareToolChoice,
  prepareTools,
  resolveLanguageModel,
} from 'ai/internal';
import { languageModelPromptToModelMessages } from './language-model-prompt-to-model-messages.js';
import { createModelCallTimeouts } from './model-call-timeouts.js';
import {
  asFatalModelStepError,
  MODEL_STEP_MAX_RETRIES,
} from './model-step-retries.js';
import type {
  ModelCallOptions,
  ModelCallRawContentPart,
  ModelCallResult,
  ProviderExecutedToolResult,
  ToolInputLifecycleEvent,
} from './model-call.js';
import {
  resolveSerializableTools,
  type SerializableToolDef,
} from './serializable-schema.js';
import {
  runModelCallWithTelemetry,
  type LanguageModelCallTelemetry,
} from './model-call-telemetry.js';
import { runWithStoredPrompt } from './frozen-prompt.js';

/** A single durable provider call; orchestration and callbacks stay in the workflow. */
export async function doGenerateStep(
  prompt: LanguageModelV4Prompt,
  modelInit: LanguageModel,
  serializedTools: Record<string, SerializableToolDef>,
  options: ModelCallOptions = {},
): Promise<ModelCallResult> {
  'use step';

  try {
    return await runWithStoredPrompt(prompt, stepPrompt =>
      runGenerateModelCall(stepPrompt, modelInit, serializedTools, options),
    );
  } catch (error) {
    // A fatal failure keeps the workflow runtime from running the step again.
    throw asFatalModelStepError(error);
  }
}

function runGenerateModelCall(
  prompt: LanguageModelV4Prompt,
  modelInit: LanguageModel,
  serializedTools: Record<string, SerializableToolDef>,
  options: ModelCallOptions,
): Promise<ModelCallResult> {
  return runModelCallWithTelemetry({
    telemetry: options.telemetry,
    serializedTools,
    execute: async (languageModelCallTelemetry): Promise<ModelCallResult> => {
      // The step timeout covers the whole model call, including SDK retries.
      const timeouts = createModelCallTimeouts({
        abortSignal: options.abortSignal,
        stepTimeoutMs: options.stepTimeoutMs,
      });
      timeouts.startStepTimeout();
      try {
        return await generateModelCall(
          prompt,
          modelInit,
          serializedTools,
          { ...options, abortSignal: timeouts.abortSignal },
          languageModelCallTelemetry,
        );
      } catch (error) {
        // Carry failures as data so Workflow does not normalize arbitrary thrown
        // values (including undefined) before the agent rejects in workflow code.
        return {
          toolCalls: [],
          finish: undefined,
          raw: { content: [], reasoning: [] },
          providerExecutedToolResults: new Map(),
          terminalError: error,
        };
      } finally {
        timeouts.clear();
      }
    },
  });
}

async function generateModelCall(
  prompt: LanguageModelV4Prompt,
  modelInit: LanguageModel,
  serializedTools: Record<string, SerializableToolDef>,
  options: ModelCallOptions,
  languageModelCallTelemetry: LanguageModelCallTelemetry | undefined,
): Promise<ModelCallResult> {
  const remaining =
    options.timeoutAt == null ? undefined : options.timeoutAt - Date.now();
  options.abortSignal?.throwIfAborted();
  if (remaining != null && remaining <= 0) {
    throw new DOMException('The generation deadline expired.', 'TimeoutError');
  }
  const abortSignal =
    remaining == null
      ? options.abortSignal
      : AbortSignal.any([
          ...(options.abortSignal == null ? [] : [options.abortSignal]),
          AbortSignal.timeout(remaining),
        ]);
  const model = resolveLanguageModel(modelInit);
  const modelPrompt = await convertToLanguageModelPrompt({
    prompt: {
      instructions: undefined,
      messages: languageModelPromptToModelMessages(prompt),
    },
    supportedUrls: await model.supportedUrls,
    download: options.download,
    abortSignal,
    provider: model.provider.split('.')[0],
  });
  const tools = resolveSerializableTools(serializedTools);
  const toolChoice = prepareToolChoice({ toolChoice: options.toolChoice });
  const modelTools = await prepareTools({
    tools,
    toolOrder: options.toolOrder,
  });
  const settings = prepareLanguageModelCallOptions(options);
  const { retry } = prepareRetries({
    maxRetries: options.maxRetries,
    abortSignal,
  });
  const callId = languageModelCallTelemetry?.callId;
  const executeLanguageModelCall =
    languageModelCallTelemetry?.executeLanguageModelCallInTelemetryContext ??
    (({ execute }) => execute());
  await languageModelCallTelemetry?.onLanguageModelCallStart?.({
    callId,
    provider: model.provider,
    modelId: model.modelId,
    messages: prompt,
    tools: modelTools,
    ...settings,
    providerOptions: options.providerOptions,
    headers: options.headers,
  });
  const start = Date.now();
  const response = await retry(async () => {
    abortSignal?.throwIfAborted();
    if (options.timeoutAt != null && options.timeoutAt <= Date.now())
      throw new DOMException(
        'The generation deadline expired.',
        'TimeoutError',
      );
    return executeLanguageModelCall({
      callId: callId ?? '',
      execute: () =>
        model.doGenerate({
          ...settings,
          prompt: modelPrompt,
          tools: modelTools,
          toolChoice,
          responseFormat: options.responseFormat,
          providerOptions: options.providerOptions,
          headers: options.headers,
          abortSignal,
        }),
    });
  });
  const responseTimeMs = Date.now() - start;
  abortSignal?.throwIfAborted();
  // Reject before parsing so tool calls are neither repaired nor executed.
  if (
    toolChoice.type === 'none' &&
    response.content.some(part => part.type === 'tool-call')
  ) {
    throw new ToolChoiceViolationError({
      toolChoice,
      finishReason: response.finishReason.unified,
      provider: model.provider,
      modelId: model.modelId,
      content: response.content,
    });
  }
  const repairedToolCallIds = new Set<string>();
  const repairToolCall = options.repairToolCall;
  const trackedRepairToolCall = repairToolCall
    ? async (repairOptions: Parameters<typeof repairToolCall>[0]) => {
        const repaired = await repairToolCall(repairOptions);
        if (repaired != null) {
          repairedToolCallIds.add(repairOptions.toolCall.toolCallId);
        }
        return repaired;
      }
    : undefined;
  const toolCalls = await Promise.all(
    response.content
      .filter(part => part.type === 'tool-call')
      .map(toolCall =>
        parseToolCall({
          toolCall,
          tools,
          repairToolCall: trackedRepairToolCall as Parameters<
            typeof parseToolCall
          >[0]['repairToolCall'],
          instructions:
            modelPrompt
              .filter(message => message.role === 'system')
              .map(message => message.content)
              .join('\n') || undefined,
          messages: prompt.filter(
            message => message.role !== 'system',
          ) as unknown as ModelMessage[],
        }),
      ),
  );
  if (
    (toolChoice.type === 'required' || toolChoice.type === 'tool') &&
    !toolCalls.some(
      call =>
        toolChoice.type === 'required' || call.toolName === toolChoice.toolName,
    )
  ) {
    throw new ToolChoiceViolationError({
      toolChoice,
      finishReason: response.finishReason.unified,
      provider: model.provider,
      modelId: model.modelId,
      content: response.content,
    });
  }
  await languageModelCallTelemetry?.onLanguageModelCallEnd?.({
    callId,
    provider: model.provider,
    modelId: response.response?.modelId ?? model.modelId,
    finishReason: response.finishReason.unified,
    usage: asLanguageModelUsage(response.usage),
    content: await convertLanguageModelContent({
      content: response.content,
      toolCalls,
      toolOutputs: [],
      toolApprovalRequests: [],
      toolApprovalResponses: [],
      tools,
      abortSignal,
    }),
    responseId: response.response?.id,
    ...(response.providerMetadata != null
      ? { providerMetadata: response.providerMetadata }
      : {}),
    performance: { responseTimeMs },
    timestamp: start + responseTimeMs,
  });
  const providerExecutedToolResults = new Map<
    string,
    ProviderExecutedToolResult
  >();
  const content: ModelCallRawContentPart[] = response.content.map(part => {
    switch (part.type) {
      case 'tool-call':
        return {
          type: 'tool-call',
          toolCallIndex: toolCalls.findIndex(
            call => call.toolCallId === part.toolCallId,
          ),
        };
      case 'tool-result':
        providerExecutedToolResults.set(part.toolCallId, part);
        return { type: 'provider-tool-result', toolCallId: part.toolCallId };
      case 'file':
        return {
          type: 'file',
          data:
            part.data.type === 'data'
              ? typeof part.data.data === 'string'
                ? part.data.data
                : convertUint8ArrayToBase64(part.data.data)
              : part.data.url.toString(),
          mediaType: part.mediaType,
          providerMetadata: part.providerMetadata,
        };
      default:
        return part;
    }
  });
  const toolInputLifecycleEvents: ToolInputLifecycleEvent[] = toolCalls.flatMap(
    call => {
      const tool = serializedTools[call.toolName];
      if (call.invalid || tool == null) return [];
      const events: ToolInputLifecycleEvent[] = [];
      if (tool.hasOnInputStart || tool.hasOnInputAvailable)
        events.push(['start', call.toolCallId, call.toolName]);
      if (tool.hasOnInputAvailable) events.push(['available', call.toolCallId]);
      return events;
    },
  );
  logWarnings({
    warnings: response.warnings,
    provider: model.provider,
    model: model.modelId,
  });
  return {
    toolCalls,
    finish: {
      finishReason: response.finishReason.unified,
      rawFinishReason: response.finishReason.raw,
      usage: asLanguageModelUsage(response.usage),
      providerMetadata: response.providerMetadata,
    },
    raw: {
      content,
      reasoning: [],
      telemetryBodies: {
        request: options.include?.requestBody
          ? serializeTelemetryBody(response.request?.body)
          : undefined,
        response: options.include?.responseBody
          ? serializeTelemetryBody(response.response?.body)
          : undefined,
      },
      warnings: response.warnings,
      responseMetadata: {
        id: response.response?.id ?? generateId(),
        timestamp: response.response?.timestamp ?? new Date(),
        modelId: response.response?.modelId ?? model.modelId,
        headers: response.response?.headers,
        ...(options.include?.responseBody
          ? { body: response.response?.body }
          : {}),
      },
      generation: {
        provider: model.provider,
        modelId: model.modelId,
        responseTimeMs,
        request: options.include?.requestBody ? response.request : undefined,
      },
    },
    providerExecutedToolResults,
    toolInputLifecycleEvents,
    repairedToolCallIds: [...repairedToolCallIds],
  };
}

doGenerateStep.maxRetries = MODEL_STEP_MAX_RETRIES;
