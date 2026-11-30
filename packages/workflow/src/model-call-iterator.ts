import type {
  LanguageModelV4CallOptions,
  LanguageModelV4Prompt,
  LanguageModelV4ToolCall,
  LanguageModelV4ToolResultPart,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider';
import {
  asSchema,
  getErrorMessage,
  safeParseJSON,
  withUserAgentSuffix,
  type Context,
} from '@ai-sdk/provider-utils';
import {
  filterActiveTools,
  InvalidToolInputError,
  isDeepEqualData,
  type ActiveTools,
  type Experimental_SandboxSession as SandboxSession,
  type Instructions,
  type LanguageModel,
  type ModelMessage,
  type StepResult,
  type Telemetry,
  type ToolCallRepairFunction,
  type ToolInputRefinement,
  type ToolChoice,
  type ToolOrder,
  type ToolSet,
} from 'ai';
import {
  createRestrictedTelemetryDispatcher,
  createToolSearchState,
  filterIncludedContext,
  mergeObjects,
  parseToolCall,
} from 'ai/internal';
import { buildModelStepResult } from './build-model-step-result.js';
import { doGenerateStep } from './do-generate-step.js';
import { doStreamStep } from './do-stream-step.js';
import { shouldDispatchModelCallTelemetryInStep } from './model-call-telemetry.js';
import type {
  ModelCallStreamPart,
  ModelCallOptions,
  ModelStopCondition,
  ParsedToolCall,
  ProviderExecutedToolResult,
  ToolInputLifecycleEvent,
} from './model-call.js';
import {
  addToolResultsToConversation,
  type ProviderExecutedToolResultPosition,
} from './add-tool-results-to-conversation.js';
import { createStreamOutbox, type StreamOutbox } from './stream-outbox.js';
import {
  continuesWithToolResults,
  createPromptFreezer,
  isFrozenPrompt,
} from './frozen-prompt.js';
import { toModelResponseMessages } from './to-model-response-messages.js';
import { resolveToolContext } from './resolve-tool-context.js';
import {
  resolveSerializableTools,
  serializeToolSet,
  toLanguageModelToolDefinitions,
  type SerializableToolDef,
} from './serializable-schema.js';
import { withServerToolFields } from './with-server-tool-fields.js';
import {
  getRecordedStartEvent,
  type createWorkflowAgentTelemetryRecorder,
} from './workflow-agent-telemetry.js';
import type {
  GenerationSettings,
  PrepareStepCallback,
  WorkflowAgentOnErrorCallback,
  WorkflowAgentOnStepEndCallback,
  WorkflowAgentOnStepFinishCallback,
  TelemetryOptions,
  WorkflowAgentOnStepStartCallback,
} from './workflow-agent.js';

// Re-export for consumers
export type { ProviderExecutedToolResult } from './model-call.js';

const prepareStepGenerationSettingKeys = [
  'maxOutputTokens',
  'temperature',
  'topP',
  'topK',
  'presencePenalty',
  'frequencyPenalty',
  'stopSequences',
  'seed',
  'maxRetries',
  'reasoning',
] as const satisfies readonly (keyof GenerationSettings)[];

function mergePrepareStepGenerationSettings(
  current: GenerationSettings,
  overrides: Partial<GenerationSettings>,
): GenerationSettings {
  const definedOverrides: Partial<GenerationSettings> = {};

  for (const key of prepareStepGenerationSettingKeys) {
    if (overrides[key] !== undefined) {
      Object.assign(definedOverrides, { [key]: overrides[key] });
    }
  }

  return {
    ...current,
    ...definedOverrides,
    ...(overrides.providerOptions !== undefined && {
      providerOptions: mergeObjects(
        current.providerOptions,
        overrides.providerOptions,
      ),
    }),
    ...(overrides.headers !== undefined && {
      headers: mergePrepareStepHeaders(current.headers, overrides.headers),
    }),
  };
}

function mergePrepareStepHeaders(
  callHeaders: Record<string, string | undefined> | undefined,
  stepHeaders: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const merged = { ...callHeaders, ...stepHeaders };

  const stepSetsUserAgent = Object.keys(stepHeaders).some(
    key => key.toLowerCase() === 'user-agent',
  );

  // A user-agent returned by prepareStep replaces the call value. Add the
  // agent suffix again so usage stays attributed to WorkflowAgent.
  return stepSetsUserAgent
    ? withUserAgentSuffix(merged, 'ai-sdk-agent/workflow')
    : merged;
}

function countInstructionMessages(
  instructions: Instructions | undefined,
): number {
  if (instructions === undefined) return 0;
  if (typeof instructions === 'string') return 1;
  return Array.isArray(instructions) ? instructions.length : 1;
}

function toInstructionMessages(
  instructions: Instructions,
): LanguageModelV4Prompt {
  return typeof instructions === 'string'
    ? [{ role: 'system', content: instructions }]
    : (Array.isArray(instructions) ? instructions : [instructions]).map(
        message => ({
          role: 'system' as const,
          content: message.content,
          providerOptions: message.providerOptions,
        }),
      );
}

function countLeadingSystemMessages(prompt: LanguageModelV4Prompt): number {
  let count = 0;

  while (prompt[count]?.role === 'system') {
    count++;
  }

  return count;
}

/**
 * The value yielded by the stream text iterator when tool calls are requested.
 * Contains both the tool calls and the current conversation messages.
 */
export interface ModelCallIteratorYieldValue {
  /** The tool calls requested by the model (parsed with typed inputs) */
  toolCalls: ParsedToolCall[];
  /** The tools available for execution in the current step. */
  tools?: ToolSet;
  /** The conversation messages up to (and including) the tool call request */
  messages: LanguageModelV4Prompt;
  /** The step result from the current step */
  step?: StepResult<ToolSet, any>;
  /** The current runtime context shared across the agent loop */
  runtimeContext?: Context;
  /** The current per-tool context, keyed by tool name */
  toolsContext?: Record<string, Context | undefined>;
  /** Provider-executed tool results (keyed by tool call ID) */
  providerExecutedToolResults?: Map<string, ProviderExecutedToolResult>;
  /** Original positions of provider-executed results in assistant content. */
  providerExecutedToolResultPositions?: ProviderExecutedToolResultPosition[];
  /** The sandbox selected for the current step. */
  experimental_sandbox?: SandboxSession;
}

export interface ModelCallIteratorAbortedValue {
  aborted: true;
  messages: LanguageModelV4Prompt;
}

export interface ModelCallIteratorErrorValue {
  error: unknown;
  messages: LanguageModelV4Prompt;
}

// This runs in the workflow context
export async function* modelCallIterator({
  prompt,
  mode = 'stream',
  include,
  initialInstructions,
  initialMessages = prompt as unknown as ModelMessage[],
  tools = {},
  writable,
  streamOutbox = createStreamOutbox(writable),
  model,
  stopConditions,
  onStepEnd,
  onStepFinish,
  onStepStart,
  onError,
  prepareStep,
  generationSettings,
  toolChoice,
  toolOrder,
  runtimeContext,
  toolsContext,
  telemetry,
  telemetryRecorder,
  telemetryRun,
  includeRawChunks = false,
  timeoutAt,
  stepTimeoutMs,
  firstChunkTimeoutMs,
  chunkTimeoutMs,
  repairToolCall,
  refineToolInput,
  download,
  responseFormat,
  experimental_sandbox: sandbox,
}: {
  prompt: LanguageModelV4Prompt;
  mode?: 'generate' | 'stream';
  include?: ModelCallOptions['include'];
  initialInstructions?: Instructions;
  initialMessages?: Array<ModelMessage>;
  tools: ToolSet;
  writable?: WritableStream<ModelCallStreamPart<ToolSet>>;
  /**
   * Holds the parts that the workflow writes around the model calls. Created
   * for `writable` when the caller does not share one.
   */
  streamOutbox?: StreamOutbox;
  model: LanguageModel;
  stopConditions?: ModelStopCondition[] | ModelStopCondition;
  onStepEnd?: WorkflowAgentOnStepEndCallback<any>;
  /** @deprecated Use `onStepEnd` instead. */
  onStepFinish?: WorkflowAgentOnStepFinishCallback<any>;
  onStepStart?: WorkflowAgentOnStepStartCallback;
  onError?: WorkflowAgentOnErrorCallback;
  prepareStep?: PrepareStepCallback<any>;
  generationSettings?: GenerationSettings;
  toolChoice?: ToolChoice<ToolSet>;
  toolOrder?: ToolOrder<ToolSet>;
  runtimeContext?: Context;
  toolsContext?: Record<string, Context | undefined>;
  telemetry?: TelemetryOptions<Context, ToolSet>;
  /**
   * Records telemetry events instead of dispatching them, so a durable run
   * can report them when it ends. Model-call events then use the timing
   * measured inside the model step.
   */
  telemetryRecorder?: Telemetry;
  /**
   * The recorded run. Model steps receive its call ID and the integrations'
   * durable contexts. The first model step captures the contexts from the
   * run's start event; they are stored here when it returns.
   */
  telemetryRun?: Pick<
    ReturnType<typeof createWorkflowAgentTelemetryRecorder>,
    'callId' | 'events' | 'contexts' | 'hasModelStepStarted'
  >;
  includeRawChunks?: boolean;
  timeoutAt?: number;
  stepTimeoutMs?: number;
  firstChunkTimeoutMs?: number;
  chunkTimeoutMs?: number;
  repairToolCall?: ToolCallRepairFunction<ToolSet>;
  refineToolInput?: ToolInputRefinement<ToolSet>;
  download?: ModelCallOptions['download'];
  responseFormat?: LanguageModelV4CallOptions['responseFormat'];
  experimental_sandbox?: SandboxSession;
}): AsyncGenerator<
  ModelCallIteratorYieldValue,
  | LanguageModelV4Prompt
  | ModelCallIteratorAbortedValue
  | ModelCallIteratorErrorValue,
  LanguageModelV4ToolResultPart[]
> {
  let conversationPrompt = [...prompt]; // Create a mutable copy
  const promptFreezer = createPromptFreezer();
  let instructionMessageCount = countInstructionMessages(initialInstructions);
  let currentInstructions = initialInstructions;
  let currentModel: LanguageModel = model;
  let currentGenerationSettings = generationSettings ?? {};
  let currentToolChoice = toolChoice;
  let currentToolOrder = toolOrder;
  let currentRuntimeContext: Context = runtimeContext ?? {};
  let currentToolsContext: Record<string, Context | undefined> =
    toolsContext ?? {};
  let currentActiveTools: ActiveTools<ToolSet>;

  const steps: StepResult<any, any>[] = [];
  let done = false;
  let _isFirstIteration = true;
  let stepNumber = 0;
  let lastStep: StepResult<any, any> | undefined;
  let lastStepWasYielded = false;
  const pendingDeferredToolCallIds = new Set<string>();
  let wasAborted = false;
  let terminalError: unknown;
  let hasTerminalError = false;
  const prepareToolSearch = createToolSearchState({
    tools,
    toolCallers: undefined,
  });

  // TODO(#12164): replace this AI-core telemetry bridge with a
  // WorkflowAgent-specific typed dispatcher. `modelCallIterator` widens
  // tools/runtime context and emits Workflow-shaped events that are only
  // approximately compatible with generateText telemetry event types.
  const telemetryDispatcher = createRestrictedTelemetryDispatcher<
    any,
    any,
    any
  >({
    telemetry: (telemetryRecorder == null
      ? telemetry
      : { ...telemetry, integrations: telemetryRecorder }) as any,
    includeRuntimeContext: telemetry?.includeRuntimeContext,
    includeToolsContext: telemetry?.includeToolsContext,
  }) as any;
  const dispatchTelemetryInStep =
    shouldDispatchModelCallTelemetryInStep(telemetry);

  while (!done) {
    // Check for abort signal
    if (currentGenerationSettings.abortSignal?.aborted) {
      if (mode === 'generate')
        currentGenerationSettings.abortSignal.throwIfAborted();
      break;
    }

    let stepSandbox = sandbox;

    // Like in generateText and streamText, prepareStep overrides for the
    // model, tool choice, active tools, and generation settings apply to the
    // current step only. Every step starts from the call-level values.
    // Messages, the instructions, and contexts stay changed for later steps.
    currentModel = model;
    currentGenerationSettings = generationSettings ?? {};
    currentToolChoice = toolChoice;
    currentToolOrder = toolOrder;
    currentActiveTools = undefined;

    // Call prepareStep callback before each step if provided
    if (prepareStep) {
      const prepareResult = await prepareStep({
        model: currentModel,
        initialInstructions,
        instructions: currentInstructions,
        initialMessages,
        stepNumber,
        steps,
        messages: conversationPrompt,
        runtimeContext: currentRuntimeContext,
        toolsContext: currentToolsContext as never,
        experimental_sandbox: sandbox,
      });

      stepSandbox = prepareResult?.experimental_sandbox ?? sandbox;

      // Apply any overrides from prepareStep
      if (prepareResult?.model !== undefined) {
        currentModel = prepareResult.model;
      }
      // The messages override is applied first so the instructions are not
      // lost when messages replaces the prompt.
      if (prepareResult?.messages !== undefined) {
        conversationPrompt = [...prepareResult.messages];
        instructionMessageCount =
          countLeadingSystemMessages(conversationPrompt);
      }
      const instructionOverride =
        prepareResult?.instructions ?? prepareResult?.system;
      if (instructionOverride !== undefined) {
        // The instructions are the leading system messages of the prompt.
        // Replace them with the messages of the new instructions.
        const instructionMessages = toInstructionMessages(instructionOverride);
        conversationPrompt = [
          ...instructionMessages,
          ...conversationPrompt.slice(instructionMessageCount),
        ];
        instructionMessageCount = instructionMessages.length;
        currentInstructions = instructionOverride;
      }
      if (prepareResult?.runtimeContext !== undefined) {
        currentRuntimeContext = prepareResult.runtimeContext;
      }
      if (prepareResult?.toolsContext !== undefined) {
        currentToolsContext = prepareResult.toolsContext as Record<
          string,
          Context | undefined
        >;
      }
      if (prepareResult?.activeTools !== undefined) {
        currentActiveTools = prepareResult.activeTools;
      }
      if (prepareResult?.toolOrder !== undefined) {
        currentToolOrder = prepareResult.toolOrder;
      }
      currentGenerationSettings = mergePrepareStepGenerationSettings(
        currentGenerationSettings,
        prepareResult ?? {},
      );
      if (prepareResult?.toolChoice !== undefined) {
        currentToolChoice = prepareResult.toolChoice;
      }
    }

    if (onStepStart) {
      await onStepStart({
        stepNumber,
        model: currentModel,
        messages: conversationPrompt as unknown as ModelMessage[],
        steps: [...steps],
        runtimeContext: currentRuntimeContext,
        toolsContext: currentToolsContext as never,
      });
    }

    const stepStartModelInfo = getModelInfo(currentModel);
    await telemetryDispatcher.onStepStart?.({
      callId: 'workflow-agent',
      provider: stepStartModelInfo.provider,
      modelId: stepStartModelInfo.modelId,
      stepNumber,
      system: undefined,
      messages: conversationPrompt as unknown as ModelMessage[],
      tools,
      toolChoice: currentToolChoice,
      activeTools: currentActiveTools as never,
      steps: steps.map(normalizeStepForTelemetry),
      providerOptions: currentGenerationSettings.providerOptions,
      output: undefined,
      runtimeContext: currentRuntimeContext,
      toolsContext: currentToolsContext as never,
    });

    try {
      const stepActiveTools = filterActiveTools({
        tools,
        activeTools: currentActiveTools,
      });
      const effectiveTools =
        prepareToolSearch(stepActiveTools, {
          toolsContext: currentToolsContext as never,
          experimental_sandbox: stepSandbox,
        }) ?? {};

      // Serialize tools before crossing the step boundary — zod schemas
      // contain functions that can't be serialized by the workflow runtime.
      // Tools are reconstructed with Ajv validation inside doStreamStep.
      const serializedTools = serializeToolSet(effectiveTools, {
        toolsContext: currentToolsContext as never,
        experimental_sandbox: stepSandbox,
      });
      const modelCallInfo = getModelInfo(currentModel);

      const languageModelCallStartEvent = {
        callId: 'workflow-agent',
        provider: modelCallInfo.provider,
        modelId: modelCallInfo.modelId,
        system: undefined,
        messages: conversationPrompt as unknown as ModelMessage[],
        tools: toLanguageModelToolDefinitions(serializedTools),
        maxOutputTokens: currentGenerationSettings.maxOutputTokens,
        temperature: currentGenerationSettings.temperature,
        topP: currentGenerationSettings.topP,
        topK: currentGenerationSettings.topK,
        presencePenalty: currentGenerationSettings.presencePenalty,
        frequencyPenalty: currentGenerationSettings.frequencyPenalty,
        stopSequences: currentGenerationSettings.stopSequences,
        seed: currentGenerationSettings.seed,
        reasoning: currentGenerationSettings.reasoning,
        providerOptions: currentGenerationSettings.providerOptions,
        headers: currentGenerationSettings.headers,
      };
      // A recorded call is reported after the model step returns, with the
      // time the provider call started inside the step.
      if (telemetryRecorder == null) {
        await telemetryDispatcher.onLanguageModelCallStart?.(
          languageModelCallStartEvent,
        );
      }

      const stepInputMessages = (mode === 'generate'
        ? [...conversationPrompt]
        : conversationPrompt) as unknown as ModelMessage[];
      const callOptions = {
        ...currentGenerationSettings,
        toolChoice: currentToolChoice,
        toolOrder: currentToolOrder,
        includeRawChunks,
        timeoutAt,
        stepTimeoutMs,
        firstChunkTimeoutMs,
        chunkTimeoutMs,
        repairToolCall,
        download,
        responseFormat,
        include,
      };
      // Evaluated for every dispatch: the contexts are stored on the run when
      // the first model step returns them.
      const getModelStepTelemetry = () =>
        dispatchTelemetryInStep
          ? {
              ...(telemetryRun == null
                ? {}
                : telemetryRun.contexts == null
                  ? {
                      callId: telemetryRun.callId,
                      startEvent: getRecordedStartEvent(telemetryRun.events),
                    }
                  : {
                      callId: telemetryRun.callId,
                      contexts: telemetryRun.contexts,
                    }),
              functionId: telemetry?.functionId,
              recordInputs: telemetry?.recordInputs,
              recordOutputs: telemetry?.recordOutputs,
              stepNumber,
              includeRuntimeContext: telemetry?.includeRuntimeContext,
              // Exclude unselected fields before serializing the step input.
              runtimeContext: filterIncludedContext({
                context: currentRuntimeContext,
                includeContext: telemetry?.includeRuntimeContext,
              }),
            }
          : undefined;
      // The model step writes what the workflow held back, such as the
      // results of the tools that ran since the last model call. Taken once,
      // so that a model step that is dispatched again gets the same parts.
      const streamPrelude = streamOutbox.take();
      // Stored by the workflow runtime as its change from the prompt that
      // the preceding model step returned.
      const stepPrompt = promptFreezer.freeze(conversationPrompt);
      const runModelStep = () => {
        const options = { ...callOptions, telemetry: getModelStepTelemetry() };
        return mode === 'generate'
          ? doGenerateStep(stepPrompt, currentModel, serializedTools, options)
          : doStreamStep(stepPrompt, currentModel, writable, serializedTools, {
              ...options,
              streamPrelude,
            });
      };
      // Fallback start time for a model step that fails without returning its
      // timing. In a workflow, this is the time of the last delivered event.
      let modelStepStartedAt = Date.now();
      let modelCallResult: Awaited<ReturnType<typeof runModelStep>>;
      try {
        if (telemetryRun != null) telemetryRun.hasModelStepStarted = true;
        modelCallResult = await runModelStep();
        if (telemetryRun != null) {
          telemetryRun.contexts ??= modelCallResult.telemetryContexts;
        }
        if (modelCallResult.aborted && modelCallResult.deferred) {
          // The step captured a durable context and did not call the model.
          modelStepStartedAt = Date.now();
          modelCallResult = await runModelStep();
        }
      } catch (error) {
        // The provider call failed inside the step, for example when the
        // stream could not be started after all retries. Report the call so
        // the failed request has a model-call span; the run's error event,
        // recorded when the failure is delivered, ends it.
        if (telemetryRecorder != null) {
          await telemetryDispatcher.onLanguageModelCallStart?.({
            ...languageModelCallStartEvent,
            timestamp: modelStepStartedAt,
          });
        }
        throw error;
      }
      const modelCallTiming = modelCallResult.timing;

      if (!modelCallResult.aborted && modelCallResult.prompt != null) {
        promptFreezer.continueFrom(modelCallResult.prompt);
      } else if (
        isFrozenPrompt(stepPrompt) &&
        continuesWithToolResults(modelCallResult)
      ) {
        // The step received the prompt unfrozen: this runtime does not store
        // frozen values, so making them is of no use.
        promptFreezer.disable();
      }

      if (telemetryRecorder != null) {
        await telemetryDispatcher.onLanguageModelCallStart?.({
          ...languageModelCallStartEvent,
          timestamp: modelCallTiming?.startedAt ?? modelStepStartedAt,
        });
      }

      if (modelCallResult.aborted) {
        wasAborted = true;
        break;
      }

      if ('terminalError' in modelCallResult) {
        if (mode === 'generate') throw modelCallResult.terminalError;
        terminalError = modelCallResult.terminalError;
        hasTerminalError = true;
      }

      const {
        toolCalls: serializedToolCalls,
        finish,
        raw,
        model: modelInfo,
        providerExecutedToolResults,
        toolInputLifecycleEvents,
        repairedToolCallIds,
      } = modelCallResult;
      const toolCalls = await validateToolCallInputs({
        toolCalls: serializedToolCalls,
        tools: effectiveTools,
        serializedTools,
        repairToolCall,
        refineToolInput,
        repairedToolCallIds: new Set(repairedToolCallIds),
        instructions:
          conversationPrompt
            .filter(message => message.role === 'system')
            .map(message => message.content)
            .join('\n') || initialInstructions,
        messages: stepInputMessages.filter(
          message => message.role !== 'system',
        ),
        abortSignal: currentGenerationSettings.abortSignal,
      });
      if (mode === 'stream') {
        // Name the execution of the model step whose result this workflow
        // continues with, and replace the tool-call chunk deferred inside the
        // model step with the original schema's validated, normalized, or
        // repaired result. Held until the next step that writes: the caller
        // writes them while the tools run, or when it ends the stream.
        streamOutbox.commit(modelCallResult.attemptId);
        streamOutbox.push(
          ...deferredToolCallParts(
            toolCalls.filter(
              (_, index) =>
                serializedTools[serializedToolCalls[index].toolName]
                  ?.hasOwnValidator,
            ),
          ),
        );
      }
      await invokeToolInputLifecycleCallbacks({
        events: toolInputLifecycleEvents ?? [],
        toolCalls,
        tools: effectiveTools,
        messages: stepInputMessages,
        abortSignal: currentGenerationSettings.abortSignal,
        toolsContext: currentToolsContext,
        experimental_sandbox: stepSandbox,
      });
      // Reconstruct the full StepResult outside the step boundary so the
      // durable event log doesn't carry StepResult's redundant copies (or the
      // per-chunk snapshot the step used to return).
      const step = await buildModelStepResult(
        raw,
        toolCalls,
        finish,
        providerExecutedToolResults,
        {
          model: modelInfo,
          tools: effectiveTools,
          requestMessages:
            mode === 'generate' && include?.requestMessages
              ? stepInputMessages
              : undefined,
          stepNumber,
          runtimeContext: currentRuntimeContext,
          toolsContext: currentToolsContext,
        },
      );

      await telemetryDispatcher.onLanguageModelCallEnd?.({
        callId: step.callId,
        provider: step.model?.provider ?? 'unknown',
        modelId: step.model?.modelId ?? 'unknown',
        finishReason: step.finishReason,
        usage: step.usage,
        content: step.content,
        responseId: step.response.id,
        performance: step.performance,
        ...(finish?.providerMetadata != null
          ? { providerMetadata: finish.providerMetadata }
          : {}),
        ...(modelCallTiming != null
          ? { timestamp: modelCallTiming.endedAt }
          : {}),
      });

      _isFirstIteration = false;
      stepNumber++;
      steps.push(step);
      lastStep = step;
      lastStepWasYielded = false;

      const finishReason = finish?.finishReason;
      const isToolExecutionAllowed =
        finishReason === 'tool-calls' || finishReason === 'stop';

      for (const toolCall of toolCalls) {
        if (
          toolCall.providerExecuted &&
          serializedTools[toolCall.toolName]?.supportsDeferredResults &&
          !providerExecutedToolResults.has(toolCall.toolCallId)
        ) {
          pendingDeferredToolCallIds.add(toolCall.toolCallId);
        }
      }
      for (const toolCallId of providerExecutedToolResults.keys()) {
        pendingDeferredToolCallIds.delete(toolCallId);
      }

      const shouldProcessTools =
        (isToolExecutionAllowed &&
          (toolCalls.length > 0 || providerExecutedToolResults.size > 0)) ||
        (finishReason === 'length' && providerExecutedToolResults.size > 0);

      if (!hasTerminalError && shouldProcessTools) {
        lastStepWasYielded = true;
        // Invalid local calls still need validation error results when execution
        // is disallowed. WorkflowAgent handles them without executing the tools.
        const processableToolCalls = isToolExecutionAllowed
          ? toolCalls
          : toolCalls.filter(
              toolCall =>
                (!toolCall.providerExecuted && toolCall.invalid) ||
                (toolCall.providerExecuted &&
                  providerExecutedToolResults.has(toolCall.toolCallId)),
            );

        const {
          content: assistantContent,
          providerExecutedToolResultPositions,
        } = getAssistantMessageContent(step, mode);
        const includedToolCallIds = new Set(
          assistantContent.flatMap(part =>
            part.type === 'tool-call' ? [part.toolCallId] : [],
          ),
        );

        // Add assistant message content in provider emission order. Tool calls
        // that are missing from the step content are appended to the prompt.
        // Note: providerMetadata from the tool call is mapped to providerOptions
        // in the prompt format, following the AI SDK convention. This is critical
        // for providers like Gemini that require thoughtSignature to be preserved
        // across multi-turn tool calls. Some fields are sanitized before mapping.
        conversationPrompt.push({
          role: 'assistant',
          content: [
            ...assistantContent,
            ...toolCalls
              .filter(toolCall => !includedToolCallIds.has(toolCall.toolCallId))
              .map(toAssistantToolCallContent),
          ],
        });

        // Yield the tool calls along with the current conversation messages
        // This allows executeTool to pass the conversation context to tool execute functions
        // Also include provider-executed tool results so they can be used instead of local execution
        const toolResults = yield {
          toolCalls: processableToolCalls,
          tools: effectiveTools,
          messages: conversationPrompt,
          step,
          runtimeContext: currentRuntimeContext,
          toolsContext: currentToolsContext,
          experimental_sandbox: stepSandbox,
          providerExecutedToolResults,
          providerExecutedToolResultPositions,
        };

        const responseMessages = addToolResultsToConversation({
          messages: conversationPrompt,
          toolResults,
          providerExecutedToolCallIds: new Set([
            ...processableToolCalls.flatMap(toolCall =>
              toolCall.providerExecuted ? [toolCall.toolCallId] : [],
            ),
            ...providerExecutedToolResults.keys(),
          ]),
          providerExecutedToolResultPositions,
        });
        step.response.messages.push(
          ...(mode === 'generate'
            ? toModelResponseMessages(responseMessages)
            : (responseMessages as unknown as typeof step.response.messages)),
        );

        const stopConditionList =
          stopConditions == null
            ? []
            : Array.isArray(stopConditions)
              ? stopConditions
              : [stopConditions];
        const hasClientToolCalls = toolCalls.some(
          toolCall => !toolCall.providerExecuted,
        );
        // Like in generateText, stop conditions are only evaluated when the
        // loop can otherwise continue. A condition that records why the loop
        // stopped is then not called for a run that ends on its own.
        const canContinue =
          isToolExecutionAllowed &&
          (hasClientToolCalls || pendingDeferredToolCallIds.size > 0);

        done = !canContinue || stopConditionList.some(test => test({ steps }));
      } else if (
        hasTerminalError ||
        mode === 'generate' ||
        finishReason === 'stop' ||
        finishReason === 'tool-calls' ||
        finishReason === 'length' ||
        finishReason === 'content-filter' ||
        finishReason === 'error' ||
        finishReason === 'interrupted' ||
        finishReason === 'other' ||
        finishReason === 'unknown' ||
        !finishReason
      ) {
        // Add assistant response content to the conversation
        const { content: assistantContent } = getAssistantMessageContent(
          step,
          mode,
        );

        if (assistantContent.length > 0) {
          const assistantMessage = {
            role: 'assistant',
            content: assistantContent,
          } as const;
          conversationPrompt.push(assistantMessage);
          step.response.messages.push(
            ...(mode === 'generate'
              ? toModelResponseMessages([assistantMessage])
              : [
                  assistantMessage as unknown as (typeof step.response.messages)[number],
                ]),
          );
        }

        done = true;
      } else {
        throw new Error(
          `Unexpected finish reason: ${typeof finish?.finishReason === 'object' ? JSON.stringify(finish?.finishReason) : finish?.finishReason}`,
        );
      }

      const resolvedOnStepEnd = onStepEnd ?? onStepFinish;
      if (resolvedOnStepEnd) {
        await resolvedOnStepEnd(step);
      }
      await telemetryDispatcher.onStepEnd?.(normalizeStepForTelemetry(step));
    } catch (error) {
      if (onError) {
        await onError({ error });
      }
      throw error;
    }
  }

  // Yield the final step if it wasn't already yielded inside the loop.
  if (lastStep && !lastStepWasYielded) {
    yield {
      toolCalls: [],
      messages: conversationPrompt,
      step: lastStep,
      runtimeContext: currentRuntimeContext,
      toolsContext: currentToolsContext,
      experimental_sandbox: sandbox,
    };
  }

  if (wasAborted) {
    return { aborted: true, messages: conversationPrompt };
  }

  if (hasTerminalError) {
    return { error: terminalError, messages: conversationPrompt };
  }

  return conversationPrompt;
}

async function validateToolCallInputs({
  toolCalls,
  tools,
  serializedTools,
  repairToolCall,
  refineToolInput,
  repairedToolCallIds,
  instructions,
  messages,
  abortSignal,
}: {
  toolCalls: ParsedToolCall[];
  tools: ToolSet;
  serializedTools: Record<string, SerializableToolDef>;
  repairToolCall?: ToolCallRepairFunction<ToolSet>;
  refineToolInput?: ToolInputRefinement<ToolSet>;
  repairedToolCallIds: Set<string>;
  instructions?: Instructions;
  messages: ModelMessage[];
  abortSignal?: AbortSignal;
}): Promise<ParsedToolCall[]> {
  return Promise.all(
    toolCalls.map(async toolCall => {
      if (toolCall.invalid || toolCall.providerExecuted) {
        return toolCall;
      }

      const tool = Object.prototype.hasOwnProperty.call(
        tools,
        toolCall.toolName,
      )
        ? tools[toolCall.toolName]
        : undefined;
      if (tool == null) {
        return toolCall;
      }

      const inputSchema = asSchema(tool.inputSchema);
      if (inputSchema.validate == null) {
        // The input parsed inside the model step is final for a tool without
        // a runtime validator, so only the refinement is left to apply.
        const refine =
          refineToolInput != null &&
          Object.prototype.hasOwnProperty.call(
            refineToolInput,
            toolCall.toolName,
          )
            ? refineToolInput[toolCall.toolName]
            : undefined;
        if (refine == null) {
          return withServerToolFields(toolCall, tool);
        }
        try {
          const input = await refine(toolCall.input as never);
          return withServerToolFields(
            {
              ...toolCall,
              input,
              // Keep the input from before the refinement. When an approved call
              // is validated again, the refinement runs on this value, so a
              // refinement that is not idempotent still gives the approved input.
              ...(isDeepEqualData(toolCall.input, input)
                ? {}
                : { inputSchemaInput: toolCall.input }),
            },
            tool,
          );
        } catch (error) {
          // Like parseToolCall, a refinement that throws makes the call invalid.
          return { ...toolCall, dynamic: true, invalid: true, error };
        }
      }

      let repairedInput: { value: unknown } | undefined;
      const parsedToolCall = await parseToolCall({
        toolCall: {
          type: 'tool-call',
          toolCallId: toolCall.toolCallId,
          toolName: toolCall.toolName,
          input:
            JSON.stringify(toolCall.input) ??
            (toolCall.input == null ? '' : String(toolCall.input)),
          providerExecuted: toolCall.providerExecuted,
          providerMetadata: toolCall.providerMetadata,
        } satisfies LanguageModelV4ToolCall,
        tools,
        // A call that was already repaired inside the model step is not
        // repaired again, matching parseToolCall's single repair attempt.
        repairToolCall:
          repairToolCall == null || repairedToolCallIds.has(toolCall.toolCallId)
            ? undefined
            : async options => {
                const repairedToolCall = await repairToolCallInStep({
                  repairToolCall,
                  serializedTools,
                  toolCall: options.toolCall,
                  error: {
                    toolName: options.toolCall.toolName,
                    toolInput: options.toolCall.input,
                    message: getErrorMessage(options.error),
                  },
                  instructions,
                  messages: options.messages,
                });
                if (repairedToolCall != null) {
                  const parsedRepairedInput =
                    repairedToolCall.input.trim() === ''
                      ? { success: true as const, value: {} }
                      : await safeParseJSON({
                          text: repairedToolCall.input,
                        });
                  if (parsedRepairedInput.success) {
                    repairedInput = { value: parsedRepairedInput.value };
                  }
                }
                return repairedToolCall;
              },
        refineToolInput,
        instructions,
        messages,
        abortSignal,
      });

      const inputSchemaInput = repairedInput ?? { value: toolCall.input };

      return {
        ...toolCall,
        ...parsedToolCall,
        ...(!parsedToolCall.invalid &&
        !isDeepEqualData(inputSchemaInput.value, parsedToolCall.input)
          ? { inputSchemaInput: inputSchemaInput.value }
          : {}),
      };
    }),
  );
}

/**
 * Runs `repairToolCall` inside a step. The callback may be a `'use step'`
 * function, so its arguments must be serializable: the tools and the
 * `inputSchema` accessor are rebuilt here instead of crossing the boundary
 * from the workflow body.
 */
async function repairToolCallInStep({
  repairToolCall,
  serializedTools,
  toolCall,
  error,
  instructions,
  messages,
}: {
  repairToolCall: ToolCallRepairFunction<ToolSet>;
  serializedTools: Record<string, SerializableToolDef>;
  toolCall: LanguageModelV4ToolCall;
  error: { toolName: string; toolInput: string; message: string };
  instructions?: Instructions;
  messages: ModelMessage[];
}): Promise<LanguageModelV4ToolCall | null> {
  'use step';
  const tools = resolveSerializableTools(serializedTools);
  return repairToolCall({
    toolCall,
    tools,
    inputSchema: async ({ toolName }) =>
      asSchema(tools[toolName]?.inputSchema).jsonSchema,
    instructions,
    system: instructions,
    messages,
    // Errors are passed as plain data and rebuilt so that
    // `InvalidToolInputError.isInstance` keeps working in the callback.
    error: new InvalidToolInputError({
      toolName: error.toolName,
      toolInput: error.toolInput,
      cause: new Error(error.message),
      message: error.message,
    }),
  });
}

/** The stream parts of tool calls that the model step did not write. */
function deferredToolCallParts(
  toolCalls: ParsedToolCall[],
): Array<ModelCallStreamPart<ToolSet>> {
  const parts: Array<ModelCallStreamPart<ToolSet>> = [];
  for (const toolCall of toolCalls) {
    parts.push(toolCall as ModelCallStreamPart<ToolSet>);
    // Match streamModelCall, which follows an invalid call with a tool-error.
    if (toolCall.invalid && !toolCall.providerExecuted) {
      parts.push({
        type: 'tool-error',
        toolCallId: toolCall.toolCallId,
        toolName: toolCall.toolName,
        input: toolCall.input,
        error: getErrorMessage(toolCall.error),
        dynamic: true,
      } as ModelCallStreamPart<ToolSet>);
    }
  }
  return parts;
}

async function invokeToolInputLifecycleCallbacks({
  events,
  toolCalls,
  tools,
  messages,
  abortSignal,
  toolsContext,
  experimental_sandbox,
}: {
  events: ToolInputLifecycleEvent[];
  toolCalls: ParsedToolCall[];
  tools: ToolSet;
  messages: ModelMessage[];
  abortSignal?: AbortSignal;
  toolsContext: Record<string, Context | undefined>;
  experimental_sandbox?: SandboxSession;
}) {
  const toolNamesByCallId = new Map<string, string>();
  const toolCallsById = new Map(
    toolCalls.map(toolCall => [toolCall.toolCallId, toolCall]),
  );
  const resolvedContexts = new Map<string, Promise<unknown>>();

  for (const event of events) {
    const [type, toolCallId, value] = event;
    if (type === 'start') {
      toolNamesByCallId.set(toolCallId, value);
    }

    // An available event can lack a start event when the input was not
    // streamed, so the parsed tool call provides the tool name.
    const toolName =
      type === 'start'
        ? value
        : (toolNamesByCallId.get(toolCallId) ??
          toolCallsById.get(toolCallId)?.toolName);
    if (toolName == null) {
      continue;
    }

    const tool = tools[toolName];
    if (tool == null) {
      continue;
    }

    let resolvedContext = resolvedContexts.get(toolName);
    if (resolvedContext == null) {
      resolvedContext = resolveToolContext({
        toolName,
        tool,
        toolsContext,
      });
      resolvedContexts.set(toolName, resolvedContext);
    }

    const options = {
      toolCallId,
      messages,
      abortSignal,
      context: await resolvedContext,
      experimental_sandbox,
    };

    switch (type) {
      case 'start':
        await tool.onInputStart?.(options);
        break;
      case 'delta':
        await tool.onInputDelta?.({
          ...options,
          inputTextDelta: value,
        });
        break;
      case 'available': {
        const toolCall = toolCallsById.get(toolCallId);
        if (toolCall == null || toolCall.invalid) {
          break;
        }
        await tool.onInputAvailable?.({
          ...options,
          input: toolCall.input,
        });
        break;
      }
    }
  }
}

function getModelInfo(model: LanguageModel): {
  provider: string;
  modelId: string;
} {
  return typeof model === 'string'
    ? { provider: model.split('/')[0] ?? 'gateway', modelId: model }
    : { provider: model.provider, modelId: model.modelId };
}

function normalizeStepForTelemetry(step: StepResult<any, any>) {
  return {
    ...step,
    model: step.model ?? { provider: 'unknown', modelId: 'unknown' },
  };
}

/** Preserve assistant ordering and positions for provider-executed results. */
function getAssistantMessageContent(
  step: StepResult<any, any>,
  mode: 'generate' | 'stream',
): {
  content: Extract<
    LanguageModelV4Prompt[number],
    { role: 'assistant' }
  >['content'];
  providerExecutedToolResultPositions: ProviderExecutedToolResultPosition[];
} {
  const content: Extract<
    LanguageModelV4Prompt[number],
    { role: 'assistant' }
  >['content'] = [];
  const providerExecutedToolResultPositions: ProviderExecutedToolResultPosition[] =
    [];
  let contentIndex = 0;

  for (const part of step.content) {
    switch (part.type) {
      case 'text':
        if (part.text.length > 0 || part.providerMetadata != null) {
          content.push({
            type: 'text',
            text: part.text,
            ...(part.providerMetadata != null
              ? { providerOptions: part.providerMetadata }
              : {}),
          });
          contentIndex++;
        }
        break;
      case 'reasoning': {
        const { providerMetadata, ...messagePart } = part;
        content.push({
          ...messagePart,
          ...(providerMetadata != null
            ? { providerOptions: providerMetadata }
            : {}),
        });
        contentIndex++;
        break;
      }
      case 'custom': {
        const { providerMetadata, ...messagePart } = part;
        content.push({ ...messagePart, providerOptions: providerMetadata });
        contentIndex++;
        break;
      }
      case 'reasoning-file':
        if (mode !== 'generate') break;
      case 'file':
        content.push({
          type: part.type,
          data: { type: 'data', data: part.file.base64 },
          mediaType: part.file.mediaType,
          ...(part.providerMetadata != null
            ? {
                providerOptions:
                  part.providerMetadata as SharedV4ProviderOptions,
              }
            : {}),
        });
        contentIndex++;
        break;
      case 'tool-call':
        content.push(toAssistantToolCallContent(part));
        contentIndex++;
        break;
      case 'tool-result':
      case 'tool-error':
        if (part.providerExecuted) {
          providerExecutedToolResultPositions.push({
            toolCallId: part.toolCallId,
            contentIndex,
          });
          contentIndex++;
        }
        break;
    }
  }

  return { content, providerExecutedToolResultPositions };
}

function toAssistantToolCallContent(toolCall: {
  toolCallId: string;
  toolName: string;
  input: unknown;
  providerExecuted?: boolean;
  providerMetadata?: unknown;
}) {
  return {
    type: 'tool-call' as const,
    toolCallId: toolCall.toolCallId,
    toolName: toolCall.toolName,
    input: toolCall.input,
    ...(toolCall.providerExecuted != null
      ? { providerExecuted: toolCall.providerExecuted }
      : {}),
    ...(toolCall.providerMetadata != null
      ? {
          providerOptions: toolCall.providerMetadata as SharedV4ProviderOptions,
        }
      : {}),
  };
}
