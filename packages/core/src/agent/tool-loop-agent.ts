import {
  validateTypes,
  withUserAgentSuffix,
  type Context,
  type Experimental_SandboxSession as SandboxSession,
  type ModelMessage,
  type ToolSet,
} from '@ai-sdk/provider-utils-core';
import { generateText } from '../generate-text/generate-text';
import type {
  GenerateTextOnStartCallback,
  GenerateTextOnStepStartCallback,
} from '../generate-text/generate-text-events';
import type { GenerateTextResult } from '../generate-text/generate-text-result';
import type { Output } from '../generate-text/output';
import {
  streamText,
  type StreamTextOptions,
} from '../generate-text/stream-text';
import type { StreamTextResult } from '../generate-text/stream-text-result';
import type { Steering } from '../generate-text/steering';
import type { Prompt } from '../prompt';
import type { LanguageModel } from '../types/language-model';
import type { LanguageModelProviderOptionsInput } from '../types/language-model-provider-options';
import { isCausedByAbort } from '../util/is-caused-by-abort';
import { mergeCallbacks } from '../util/merge-callbacks';
import { notify } from '../util/notify';
import type {
  Agent,
  AgentCallParameters,
  AgentStreamParameters,
} from './agent';
import type { ToolLoopAgentSettings } from './tool-loop-agent-settings';
import { createDefaultStopCondition } from './default-stop-condition';

/**
 * Call parameters that only `ToolLoopAgent` supports.
 */
export interface ToolLoopAgentCallExtensions {
  /**
   * A steering object created with `experimental_createSteering()`.
   * Messages sent with it are added to the run at the next step boundary.
   */
  experimental_steering?: Steering;
}

/**
 * Bound execution primitives for `ToolLoopAgent`.
 */
export interface ToolLoopAgentRunner {
  readonly generateText: typeof generateText;
  readonly streamText: typeof streamText;
  readonly validateTypes: typeof validateTypes;
}

const defaultRunner: ToolLoopAgentRunner = {
  generateText,
  streamText,
  validateTypes,
};

class ToolLoopAgent<
  CALL_OPTIONS = never,
  TOOLS extends ToolSet = {},
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = never,
> implements Agent<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  readonly version = 'agent-v1';

  private readonly _settings: ToolLoopAgentSettings<
    CALL_OPTIONS,
    TOOLS,
    RUNTIME_CONTEXT,
    OUTPUT
  >;

  constructor(
    settings: ToolLoopAgentSettings<
      CALL_OPTIONS,
      TOOLS,
      RUNTIME_CONTEXT,
      OUTPUT
    >,
  ) {
    this._settings = { ...settings };
  }

  protected get runner(): ToolLoopAgentRunner {
    return defaultRunner;
  }

  /**
   * The settings that the agent was created with. Read-only.
   */
  get settings(): Readonly<
    ToolLoopAgentSettings<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT, OUTPUT>
  > {
    return this._settings;
  }

  /**
   * The id of the agent.
   */
  get id(): string | undefined {
    return this.settings.id;
  }

  /**
   * The tools that the agent can use.
   */
  get tools(): TOOLS {
    return this.settings.tools as TOOLS;
  }

  private async prepareCall(options: {
    prompt?: string | Array<ModelMessage>;
    messages?: Array<ModelMessage>;
    options?: CALL_OPTIONS;
    experimental_sandbox?: SandboxSession;
  }): Promise<
    Omit<
      ToolLoopAgentSettings<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT, OUTPUT>,
      | 'prepareCall'
      | 'instructions'
      | 'allowSystemInMessages'
      | 'onStart'
      | 'experimental_onStart'
      | 'onStepStart'
      | 'experimental_onStepStart'
      | 'onToolExecutionStart'
      | 'onToolExecutionEnd'
      | 'onStepEnd'
      | 'onStepFinish'
      | 'onError'
      | 'onAbort'
      | 'onEnd'
      | 'onFinish'
    > &
      Prompt
  > {
    if (
      this.settings.callOptionsSchema != null &&
      options.options !== undefined
    ) {
      const validatedOptions = await this.runner.validateTypes({
        value: options.options,
        schema: this.settings.callOptionsSchema,
        context: { field: 'options' },
      });
      options = { ...options, options: validatedOptions };
    }

    const {
      onStart: _settingsStableOnStart,
      experimental_onStart: _settingsExperimentalOnStart,
      onStepStart: _settingsStableOnStepStart,
      experimental_onStepStart: _settingsExperimentalOnStepStart,
      onToolExecutionStart: _settingsOnToolExecutionStart,
      onToolExecutionEnd: _settingsOnToolExecutionEnd,
      onStepEnd: _settingsOnStepEnd,
      onStepFinish: _settingsOnStepFinish,
      onError: _settingsOnError,
      onAbort: _settingsOnAbort,
      onFinish: _settingsOnFinish,
      onEnd: _settingsOnEnd,
      ...settingsWithoutCallbacks
    } = this.settings;

    const baseCallArgs = {
      ...settingsWithoutCallbacks,
      stopWhen:
        this.settings.stopWhen ??
        createDefaultStopCondition(20, this.settings.onWarning),
      ...options,
    };

    const preparedCallArgs =
      (await this.settings.prepareCall?.(
        baseCallArgs as Parameters<
          NonNullable<
            ToolLoopAgentSettings<
              CALL_OPTIONS,
              TOOLS,
              RUNTIME_CONTEXT,
              OUTPUT
            >['prepareCall']
          >
        >[0],
      )) ?? baseCallArgs;

    const {
      instructions,
      allowSystemInMessages,
      messages,
      prompt,
      runtimeContext,
      ...callArgs
    } = preparedCallArgs;

    const promptArgs = {
      instructions,
      allowSystemInMessages,
      messages,
      prompt,
    } as Prompt;

    if (runtimeContext === undefined) {
      return {
        ...callArgs,
        ...promptArgs,
      };
    }

    return {
      ...callArgs,
      runtimeContext,
      ...promptArgs,
    };
  }

  /**
   * Tags outgoing requests so usage can be attributed to ToolLoopAgent. Chains
   * with the `ai/<version>` and `ai-sdk/<provider>/<version>` suffixes added
   * downstream by generateText/streamText and the provider.
   */
  private agentHeaders(preparedCall: {
    headers?: unknown;
  }): Record<string, string> {
    return withUserAgentSuffix(
      (preparedCall.headers as Record<string, string | undefined>) ?? {},
      'ai-sdk-agent/tool-loop',
    );
  }

  /**
   * Generates an output from the agent (non-streaming).
   */
  async generate({
    abortSignal,
    timeout,
    experimental_sandbox: sandbox,
    experimental_steering: steering,
    onStart,
    experimental_onStart,
    onStepStart,
    experimental_onStepStart,
    onToolExecutionStart,
    onToolExecutionEnd,
    onStepEnd,
    onStepFinish,
    onFinish,
    onEnd = onFinish,
    ...options
  }: AgentCallParameters<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT> &
    ToolLoopAgentCallExtensions): Promise<
    GenerateTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>
  > {
    const preparedCall = await this.prepareCall({
      ...options,
      experimental_sandbox: sandbox,
    });
    const callbackArgs = {
      abortSignal,
      timeout: timeout ?? preparedCall.timeout,
      experimental_sandbox: sandbox,
      experimental_steering: steering,
      onStart: mergeCallbacks(
        this.settings.onStart ?? this.settings.experimental_onStart,
        (onStart ?? experimental_onStart) as
          | GenerateTextOnStartCallback<TOOLS, RUNTIME_CONTEXT, OUTPUT>
          | undefined,
      ),
      onStepStart: mergeCallbacks(
        this.settings.onStepStart ?? this.settings.experimental_onStepStart,
        (onStepStart ?? experimental_onStepStart) as
          | GenerateTextOnStepStartCallback<TOOLS, RUNTIME_CONTEXT, OUTPUT>
          | undefined,
      ),
      onToolExecutionStart: mergeCallbacks(
        this.settings.onToolExecutionStart,
        onToolExecutionStart,
      ),
      onToolExecutionEnd: mergeCallbacks(
        this.settings.onToolExecutionEnd,
        onToolExecutionEnd,
      ),
      onStepEnd: mergeCallbacks(
        this.settings.onStepEnd ?? this.settings.onStepFinish,
        onStepEnd ?? onStepFinish,
      ),
      onEnd: mergeCallbacks(
        this.settings.onEnd ?? this.settings.onFinish,
        onEnd,
      ),
    };

    try {
      return await this.runner.generateText<TOOLS, RUNTIME_CONTEXT, OUTPUT>({
        ...preparedCall,
        ...callbackArgs,
        headers: this.agentHeaders(preparedCall),
      });
    } catch (error) {
      // generateText has no onError option, so report the error before it is
      // thrown. Aborts (with any reason) and timeouts are not reported, like in
      // streamText:
      if (!isCausedByAbort(error) && !abortSignal?.aborted) {
        await notify({ event: { error }, callbacks: this.settings.onError });
      }
      throw error;
    }
  }

  protected async prepareStreamOptions({
    abortSignal,
    timeout,
    experimental_sandbox: sandbox,
    experimental_steering: steering,
    experimental_transform,
    onStart,
    experimental_onStart,
    onStepStart,
    experimental_onStepStart,
    onToolExecutionStart,
    onToolExecutionEnd,
    onStepEnd,
    onStepFinish,
    onFinish,
    onEnd = onFinish,
    ...options
  }: AgentStreamParameters<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT> &
    ToolLoopAgentCallExtensions): Promise<
    StreamTextOptions<
      TOOLS,
      RUNTIME_CONTEXT,
      OUTPUT,
      LanguageModel,
      LanguageModelProviderOptionsInput<LanguageModel, never>
    >
  > {
    const preparedCall = await this.prepareCall({
      ...options,
      experimental_sandbox: sandbox,
    });
    const callbackArgs = {
      abortSignal,
      timeout: timeout ?? preparedCall.timeout,
      experimental_sandbox: sandbox,
      experimental_steering: steering,
      experimental_transform,
      onStart: mergeCallbacks(
        this.settings.onStart ?? this.settings.experimental_onStart,
        (onStart ?? experimental_onStart) as
          | GenerateTextOnStartCallback<TOOLS, RUNTIME_CONTEXT, OUTPUT>
          | undefined,
      ),
      onStepStart: mergeCallbacks(
        this.settings.onStepStart ?? this.settings.experimental_onStepStart,
        (onStepStart ?? experimental_onStepStart) as
          | GenerateTextOnStepStartCallback<TOOLS, RUNTIME_CONTEXT, OUTPUT>
          | undefined,
      ),
      onToolExecutionStart: mergeCallbacks(
        this.settings.onToolExecutionStart,
        onToolExecutionStart,
      ),
      onToolExecutionEnd: mergeCallbacks(
        this.settings.onToolExecutionEnd,
        onToolExecutionEnd,
      ),
      onStepEnd: mergeCallbacks(
        this.settings.onStepEnd ?? this.settings.onStepFinish,
        onStepEnd ?? onStepFinish,
      ),
      onEnd: mergeCallbacks(
        this.settings.onEnd ?? this.settings.onFinish,
        onEnd,
      ),
      onError: this.settings.onError,
      onAbort: this.settings.onAbort,
    };

    return {
      ...preparedCall,
      ...callbackArgs,
      headers: this.agentHeaders(preparedCall),
    };
  }

  /**
   * Streams an output from the agent (streaming).
   */
  async stream(
    options: AgentStreamParameters<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT> &
      ToolLoopAgentCallExtensions,
  ): Promise<StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>> {
    return await this.runner.streamText<TOOLS, RUNTIME_CONTEXT, OUTPUT>(
      await this.prepareStreamOptions(options),
    );
  }
}

/**
 * A tool loop agent is an agent that runs tools in a loop. In each step,
 * it calls the LLM, and if there are tool calls, it executes the tools
 * and calls the LLM again in a new step with the tool results.
 *
 * The loop continues until:
 * - A finish reasoning other than tool-calls is returned, or
 * - A tool that is invoked does not have an execute function, or
 * - A tool call needs approval via `toolApproval` or tool-level `needsApproval`, or
 * - A stop condition is met (default stop condition is isStepCount(20))
 */
interface ModelAwareToolLoopAgent<
  CALL_OPTIONS = never,
  TOOLS extends ToolSet = {},
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = never,
> extends Agent<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  readonly version: 'agent-v1';

  /**
   * The settings that the agent was created with. Read-only.
   */
  readonly settings: Readonly<
    ToolLoopAgentSettings<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT, OUTPUT>
  >;

  /**
   * The id of the agent.
   */
  readonly id: string | undefined;

  /**
   * The tools that the agent can use.
   */
  readonly tools: TOOLS;

  /**
   * Generates an output from the agent (non-streaming).
   */
  generate(
    options: AgentCallParameters<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT> &
      ToolLoopAgentCallExtensions,
  ): Promise<GenerateTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>>;

  /**
   * Streams an output from the agent (streaming).
   */
  stream(
    options: AgentStreamParameters<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT> &
      ToolLoopAgentCallExtensions,
  ): Promise<StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>>;
}

// The constructor checks `providerOptions` against the model. The model is a
// type parameter of the constructor and not of the class, so that it does not
// become part of every agent's type.
const ModelAwareToolLoopAgent = ToolLoopAgent as {
  new <
    CALL_OPTIONS = never,
    TOOLS extends ToolSet = {},
    RUNTIME_CONTEXT extends Context = Context,
    OUTPUT extends Output = never,
    MODEL extends LanguageModel = LanguageModel,
    const OPTIONS extends LanguageModelProviderOptionsInput<MODEL, OPTIONS> =
      LanguageModelProviderOptionsInput<MODEL, never>,
  >(
    settings: ToolLoopAgentSettings<
      CALL_OPTIONS,
      TOOLS,
      RUNTIME_CONTEXT,
      OUTPUT,
      MODEL,
      OPTIONS
    >,
  ): ModelAwareToolLoopAgent<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT, OUTPUT>;
};

export {
  ModelAwareToolLoopAgent as ToolLoopAgent,
  ToolLoopAgent as ToolLoopAgentBase,
};
