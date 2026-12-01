import type { LanguageModelV4, SharedV4Headers } from '@ai-sdk/provider';
import {
  delay,
  getErrorMessage,
  isAbortError,
  type Context,
  type InferToolSetContext,
  type ModelMessage,
  type ProviderOptions,
  type Experimental_SandboxSession as SandboxSession,
  type ToolSet,
  type UserModelMessage,
} from '@ai-sdk/provider-utils';
import { RetryError } from '../util/retry-error';
import type { LogWarningsFunction } from '../logger/log-warnings';
import { resolveLanguageModel } from '../model/resolve-model';
import type { Instructions } from '../prompt';
import type { LanguageModelCallOptions } from '../prompt/language-model-call-options';
import { prepareToolChoice } from '../prompt/prepare-tool-choice';
import { prepareTools } from '../prompt/prepare-tools';
import type { LanguageModel, ToolChoice } from '../types/language-model';
import { mergeObjects } from '../util/merge-objects';
import {
  getRetryDelayInMs,
  isRetryableError,
} from '../util/retry-with-exponential-backoff';
import type { ActiveTools } from './active-tools';
import {
  filterActiveTools,
  type ActiveToolSubset,
} from './filter-active-tools';
import type { PrepareStepResult } from './prepare-step';
import { prepareStepCallSettings } from './prepare-step-call-settings';
import type { StepResult } from './step-result';
import {
  appendToolCallerMessages,
  prepareToolsForToolCallers,
  type ResolvedToolCallers,
} from './tool-caller-configuration';
import type { ToolOrder } from './tool-order';

/**
 * Record of a failed model-call attempt within a step.
 */
export type RetryAttempt = {
  /**
   * The number of the attempt. The first attempt of a step is `0`.
   */
  attemptNumber: number;

  /**
   * The model of the attempt.
   */
  model: LanguageModel;

  /**
   * The error of the attempt.
   */
  error: unknown;

  /**
   * Where the error came from.
   */
  errorSource: 'request' | 'stream';

  /**
   * The delay before the attempt in milliseconds. `0` for the first attempt.
   */
  delayMs: number;

  /**
   * Time of the attempt in milliseconds, without the delay before it.
   */
  attemptTimeMs: number;
};

/**
 * Options passed to the {@link PrepareRetryFunction} callback when an attempt fails.
 */
export type PrepareRetryOptions<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
> = {
  /**
   * The number of the failed attempt. It starts at `0` like `stepNumber`:
   * when the first attempt of a step fails, `attemptNumber` is `0`. Same as
   * `attempts.at(-1).attemptNumber`.
   */
  attemptNumber: number;

  /**
   * The error of the failed attempt.
   */
  error: unknown;

  /**
   * Where the error came from:
   * - `request`: the model call threw before a response or a stream was available.
   * - `stream`: the stream sent an `error` part after it started (`streamText` only).
   */
  errorSource: 'request' | 'stream';

  /**
   * The decision of the built-in strategy: `true` when the error is an
   * `APICallError` or a `GatewayError` with `isRetryable: true`.
   */
  isRetryable: boolean;

  /**
   * The delay in milliseconds that the built-in strategy would use before the
   * next attempt: the exponential backoff, or the `retry-after-ms` or
   * `retry-after` header of the response.
   */
  defaultDelay: number;

  /**
   * The model of the failed attempt.
   */
  model: LanguageModel;

  /**
   * All failed attempts of this step, oldest first. The last entry is the
   * attempt that just failed.
   */
  attempts: Array<RetryAttempt>;

  /**
   * Time in milliseconds since the first attempt of this step started,
   * including all attempts and delays.
   */
  stepTimeMs: number;

  /**
   * Time of the failed attempt in milliseconds, without the delay before it.
   */
  attemptTimeMs: number;

  /**
   * The number of the step that is being executed. Same as in `prepareStep`.
   */
  stepNumber: number;

  /**
   * The steps that have been executed so far. Same as in `prepareStep`.
   */
  steps: Array<StepResult<NoInfer<TOOLS>, NoInfer<RUNTIME_CONTEXT>>>;

  /**
   * The messages that were sent to the model for the failed attempt.
   */
  messages: Array<ModelMessage>;

  /**
   * User-defined runtime context. Same as in `prepareStep`.
   */
  runtimeContext: RUNTIME_CONTEXT;
};

/**
 * Result returned by {@link PrepareRetryFunction} to stop retrying or configure
 * the next retry attempt of the current step.
 */
export type PrepareRetryResult<TOOLS extends ToolSet> =
  /**
   * Retry after `defaultDelay` with the settings of the failed attempt.
   * Same as `{ retry: true }`.
   */
  | undefined

  /**
   * Do not retry. The error goes to the caller.
   */
  | { retry: false }

  /**
   * Retry with the given delay and settings. The settings apply to the
   * remaining attempts of this step only. The next step starts again with
   * `prepareStep`.
   */
  | ({
      retry?: true;

      /**
       * Milliseconds to wait before the next attempt. The `abortSignal` of the
       * call stops the wait. Default: `defaultDelay`.
       */
      delay?: number;
    } & Pick<
      NonNullable<PrepareStepResult<TOOLS>>,
      | 'model'
      | 'activeTools'
      | 'toolChoice'
      | 'toolOrder'
      | 'instructions'
      | 'messages'
      | 'providerOptions'
      | keyof LanguageModelCallOptions
    >);

/**
 * Function that controls retries of a step after an attempt fails.
 *
 * It receives the failed attempt context and returns `{ retry: false }` to stop,
 * `undefined` to retry with the default delay and previous settings, or settings
 * overrides for the next attempt.
 */
export type PrepareRetryFunction<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
> = (
  options: PrepareRetryOptions<TOOLS, RUNTIME_CONTEXT>,
) => PromiseLike<PrepareRetryResult<TOOLS>> | PrepareRetryResult<TOOLS>;

export type RetryDecision<TOOLS extends ToolSet> =
  | {
      shouldRetry: true;
      delayMs: number;
      overrides: Exclude<
        PrepareRetryResult<TOOLS>,
        { retry: false } | undefined
      >;
    }
  | {
      shouldRetry: false;
      terminalError: unknown;
    };

/**
 * Evaluates a failed step attempt using `prepareRetry` against the step's shared
 * `maxRetries` budget, updating `attempts` and resolving either the next attempt
 * overrides/delay or the terminal error.
 */
export async function evaluatePrepareRetry<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
>({
  prepareRetry,
  maxRetries,
  error,
  errorSource,
  responseHeaders,
  attemptModel,
  attemptMessages,
  attemptDelayMs,
  attemptStartMs,
  stepStartTimestampMs,
  attempts,
  stepNumber,
  steps,
  runtimeContext,
  now,
  abortSignal,
}: {
  prepareRetry: PrepareRetryFunction<TOOLS, RUNTIME_CONTEXT>;
  maxRetries: number;
  error: unknown;
  errorSource: 'request' | 'stream';
  responseHeaders?: SharedV4Headers | Record<string, string>;
  attemptModel: LanguageModel;
  attemptMessages: Array<ModelMessage>;
  attemptDelayMs: number;
  attemptStartMs: number;
  stepStartTimestampMs: number;
  attempts: Array<RetryAttempt>;
  stepNumber: number;
  steps: Array<StepResult<NoInfer<TOOLS>, NoInfer<RUNTIME_CONTEXT>>>;
  runtimeContext: RUNTIME_CONTEXT;
  now: () => number;
  abortSignal: AbortSignal | undefined;
}): Promise<RetryDecision<TOOLS>> {
  if (isAbortError(error) || abortSignal?.aborted) {
    return { shouldRetry: false, terminalError: error };
  }

  const failedAtMs = now();
  const attemptNumber = attempts.length;
  const attemptTimeMs = Math.max(0, failedAtMs - attemptStartMs);
  const stepTimeMs = Math.max(0, failedAtMs - stepStartTimestampMs);

  attempts.push({
    attemptNumber,
    model: attemptModel,
    error,
    errorSource,
    delayMs: attemptDelayMs,
    attemptTimeMs,
  });

  if (maxRetries === 0) {
    return { shouldRetry: false, terminalError: error };
  }

  const tryCount = attempts.length;
  if (tryCount > maxRetries) {
    return {
      shouldRetry: false,
      terminalError: new RetryError({
        message: `Failed after ${tryCount} attempts. Last error: ${getErrorMessage(error)}`,
        reason: 'maxRetriesExceeded',
        errors: attempts.map(attempt => attempt.error),
      }),
    };
  }

  const defaultDelay = getRetryDelayInMs({
    error,
    responseHeaders,
    exponentialBackoffDelay: 2000 * 2 ** attemptNumber,
  });

  const decision = await prepareRetry({
    attemptNumber,
    error,
    errorSource,
    isRetryable: isRetryableError(error),
    defaultDelay,
    model: attemptModel,
    attempts: [...attempts],
    stepTimeMs,
    attemptTimeMs,
    stepNumber,
    steps: [...steps],
    messages: attemptMessages,
    runtimeContext,
  });

  if (decision != null && decision.retry === false) {
    return {
      shouldRetry: false,
      terminalError:
        tryCount === 1
          ? error
          : new RetryError({
              message: `Failed after ${tryCount} attempts with non-retryable error: '${getErrorMessage(error)}'`,
              reason: 'errorNotRetryable',
              errors: attempts.map(attempt => attempt.error),
            }),
    };
  }

  const delayMs = Math.max(0, decision?.delay ?? defaultDelay);
  const { retry: _retry, delay: _delay, ...overrides } = decision ?? {};

  return {
    shouldRetry: true,
    delayMs,
    overrides,
  };
}

/**
 * Waits for `delayMs` before the next retry attempt, respecting `abortSignal`.
 * When `delayMs <= 0`, checks `abortSignal` synchronously without scheduling a timer.
 */
export async function waitForRetryDelay({
  delayMs,
  abortSignal,
}: {
  delayMs: number;
  abortSignal: AbortSignal | undefined;
}): Promise<void> {
  if (delayMs <= 0) {
    if (abortSignal?.aborted) {
      throw new DOMException('Delay was aborted', 'AbortError');
    }
    return;
  }

  await delay(delayMs, { abortSignal });
}

export type StepAttemptState<TOOLS extends ToolSet> = {
  model: LanguageModelV4;
  instructions: Instructions | undefined;
  baseMessages: Array<ModelMessage>;
  messages: Array<ModelMessage>;
  activeTools: ActiveTools<TOOLS>;
  allExecutionTools: ToolSet | undefined;
  executionTools: ToolSet | undefined;
  modelTools: ToolSet | undefined;
  toolCallerMessages: Array<UserModelMessage>;
  tools: Awaited<ReturnType<typeof prepareTools>>;
  toolOrder: ToolOrder<TOOLS>;
  rawToolChoice: ToolChoice<TOOLS> | undefined;
  toolChoice: ReturnType<typeof prepareToolChoice>;
  providerOptions: ProviderOptions | undefined;
  callSettings: LanguageModelCallOptions;
};

/**
 * Applies per-retry overrides returned by `prepareRetry` to the current
 * attempt state for the remaining attempts of the current step.
 */
export async function applyRetryOverrides<TOOLS extends ToolSet>({
  current,
  overrides,
  tools,
  toolsContext,
  stepSandbox,
  resolvedToolCallers,
  prepareToolSearch,
  onWarning,
}: {
  current: StepAttemptState<TOOLS>;
  overrides: Exclude<PrepareRetryResult<TOOLS>, { retry: false } | undefined>;
  tools: TOOLS | undefined;
  toolsContext: InferToolSetContext<TOOLS>;
  stepSandbox: SandboxSession | undefined;
  resolvedToolCallers: ResolvedToolCallers | undefined;
  prepareToolSearch: (
    activeTools: ToolSet | undefined,
    options?: {
      toolsContext?: InferToolSetContext<ToolSet>;
      experimental_sandbox?: SandboxSession;
    },
  ) => ToolSet | undefined;
  onWarning: LogWarningsFunction | undefined;
}): Promise<StepAttemptState<TOOLS>> {
  const nextModel =
    overrides.model !== undefined
      ? resolveLanguageModel(overrides.model, onWarning)
      : current.model;

  const nextInstructions =
    overrides.instructions !== undefined
      ? overrides.instructions
      : current.instructions;

  const activeToolsChanged = overrides.activeTools !== undefined;
  const toolOrderChanged = overrides.toolOrder !== undefined;
  const toolChoiceChanged = overrides.toolChoice !== undefined;
  const messagesChanged = overrides.messages !== undefined;

  const nextActiveTools = activeToolsChanged
    ? overrides.activeTools
    : current.activeTools;
  const nextToolOrder = toolOrderChanged
    ? overrides.toolOrder
    : current.toolOrder;
  const nextRawToolChoice = toolChoiceChanged
    ? overrides.toolChoice
    : current.rawToolChoice;

  let nextAllExecutionTools = current.allExecutionTools;
  let nextModelTools = current.modelTools;
  let nextToolCallerMessages = current.toolCallerMessages;
  let nextPreparedTools = current.tools;

  if (activeToolsChanged) {
    const filteredActiveTools = filterActiveTools({
      tools,
      activeTools: nextActiveTools,
    });
    const preparedCallers = prepareToolsForToolCallers({
      tools: prepareToolSearch(filteredActiveTools, {
        toolsContext,
        experimental_sandbox: stepSandbox,
      }),
      toolCallers: resolvedToolCallers,
    });
    nextAllExecutionTools = preparedCallers.executionTools;
    nextModelTools = preparedCallers.modelTools;
    nextToolCallerMessages = preparedCallers.toolCallerMessages;
  }

  if (activeToolsChanged || toolOrderChanged) {
    nextPreparedTools = await prepareTools({
      tools: nextModelTools as ActiveToolSubset<
        TOOLS,
        ActiveTools<NoInfer<TOOLS>>
      >,
      toolOrder: nextToolOrder as ToolOrder<
        ActiveToolSubset<TOOLS, ActiveTools<NoInfer<TOOLS>>>
      >,
      toolsContext: toolsContext as unknown as InferToolSetContext<
        ActiveToolSubset<TOOLS, ActiveTools<NoInfer<TOOLS>>>
      >,
      experimental_sandbox: stepSandbox,
    });
  }

  const nextToolChoice =
    activeToolsChanged || toolChoiceChanged
      ? prepareToolChoice({ toolChoice: nextRawToolChoice })
      : current.toolChoice;

  const nextStepExecutionTools =
    nextToolChoice.type === 'none' ? undefined : nextAllExecutionTools;

  const nextBaseMessages = messagesChanged
    ? stripToolCallerMessages(overrides.messages!, current.toolCallerMessages)
    : current.baseMessages;

  const nextMessages =
    messagesChanged || activeToolsChanged
      ? appendToolCallerMessages({
          messages: nextBaseMessages,
          toolCallerMessages: nextToolCallerMessages,
        })
      : current.messages;

  const nextProviderOptions =
    overrides.providerOptions !== undefined
      ? mergeObjects(current.providerOptions, overrides.providerOptions)
      : current.providerOptions;

  const nextCallSettings = prepareStepCallSettings({
    callSettings: current.callSettings,
    stepSettings: overrides,
  });

  return {
    model: nextModel,
    instructions: nextInstructions,
    baseMessages: nextBaseMessages,
    messages: nextMessages,
    activeTools: nextActiveTools,
    allExecutionTools: nextAllExecutionTools,
    executionTools: nextStepExecutionTools,
    modelTools: nextModelTools,
    toolCallerMessages: nextToolCallerMessages,
    tools: nextPreparedTools,
    toolOrder: nextToolOrder,
    rawToolChoice: nextRawToolChoice,
    toolChoice: nextToolChoice,
    providerOptions: nextProviderOptions,
    callSettings: nextCallSettings,
  };
}

function stripToolCallerMessages(
  messages: Array<ModelMessage>,
  toolCallerMessages: Array<UserModelMessage>,
): Array<ModelMessage> {
  if (toolCallerMessages.length === 0) {
    return [...messages];
  }

  const callerContents = new Set(
    toolCallerMessages
      .map(message => message.content)
      .filter((content): content is string => typeof content === 'string'),
  );

  return messages.filter(
    message =>
      !(
        message.role === 'user' &&
        typeof message.content === 'string' &&
        callerContents.has(message.content)
      ),
  );
}
