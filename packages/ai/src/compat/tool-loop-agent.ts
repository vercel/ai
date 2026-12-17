import './language-model';
import type {
  GenerateTextResult,
  LanguageModel,
  LanguageModelProviderOptionsInput,
  OutputInterface as Output,
  ToolLoopAgentSettings,
} from '@ai-sdk/core';
import {
  ToolLoopAgentBase,
  type ToolLoopAgentCallExtensions,
  type ToolLoopAgentRunner,
} from '@ai-sdk/core/internal';
import {
  validateTypes,
  type Context,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import { generateText } from './generate-text';
import { streamText } from './stream-text';
import type { StreamTextResult } from './stream-text-result';
import type {
  Agent,
  AgentCallParameters,
  AgentStreamParameters,
} from './agent';

export type { ToolLoopAgentCallExtensions };

const aiRunner: ToolLoopAgentRunner = {
  generateText,
  streamText,
  validateTypes,
};

class ToolLoopAgent<
  CALL_OPTIONS = never,
  TOOLS extends ToolSet = {},
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = never,
>
  extends ToolLoopAgentBase<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT, OUTPUT>
  implements
    ModelAwareToolLoopAgent<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT, OUTPUT>
{
  protected override get runner(): ToolLoopAgentRunner {
    return aiRunner;
  }

  /**
   * The settings that the agent was created with. Read-only.
   */
  override get settings(): Readonly<
    ToolLoopAgentSettings<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT, OUTPUT>
  > {
    return super.settings;
  }

  /**
   * Streams an output from the agent (streaming).
   */
  override async stream(
    options: AgentStreamParameters<CALL_OPTIONS, TOOLS, RUNTIME_CONTEXT> &
      ToolLoopAgentCallExtensions,
  ): Promise<StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>> {
    return await streamText<TOOLS, RUNTIME_CONTEXT, OUTPUT>(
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

export { ModelAwareToolLoopAgent as ToolLoopAgent };
