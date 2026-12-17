import './language-model';
import {
  experimental_streamTextLowMemory as coreStreamTextLowMemory,
  streamText as coreStreamText,
  type LanguageModel,
  type LanguageModelProviderOptionsInput,
  type OutputInterface as Output,
} from '@ai-sdk/core';
import type { StreamTextOptions } from '@ai-sdk/core/internal';
import type { Context, ToolSet } from '@ai-sdk/provider-utils';
import { withLanguageModelDefaults } from './resolve-model';
import {
  adaptSingleConsumerStreamTextResult,
  adaptStreamTextResult,
} from './stream-text-response';
import type { StreamTextResult } from './stream-text-result';
import type { StreamTextSingleConsumerResult } from './stream-text-single-consumer-result';

/**
 * Generate a text and call tools for a given prompt using a language model.
 *
 * This function streams the output. If you do not want to stream the output, use `generateText` instead.
 */
export function streamText<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = Output<string, string, never>,
  MODEL extends LanguageModel = LanguageModel,
  const OPTIONS extends LanguageModelProviderOptionsInput<MODEL, OPTIONS> =
    LanguageModelProviderOptionsInput<MODEL, never>,
>(
  options: StreamTextOptions<TOOLS, RUNTIME_CONTEXT, OUTPUT, MODEL, OPTIONS>,
): StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  return adaptStreamTextResult(
    coreStreamText<TOOLS, RUNTIME_CONTEXT, OUTPUT, MODEL, OPTIONS>(
      withLanguageModelDefaults(options),
    ),
    options.tools,
  );
}

/**
 * Stream text with a single consumer, without replay or final-content getters.
 * Accepts the same options as streamText and uses the same execution engine.
 */
export function streamTextLowMemory<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = Output<string, string, never>,
  MODEL extends LanguageModel = LanguageModel,
  const OPTIONS extends LanguageModelProviderOptionsInput<MODEL, OPTIONS> =
    LanguageModelProviderOptionsInput<MODEL, never>,
>(
  options: StreamTextOptions<TOOLS, RUNTIME_CONTEXT, OUTPUT, MODEL, OPTIONS>,
): StreamTextSingleConsumerResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  return adaptSingleConsumerStreamTextResult(
    coreStreamTextLowMemory<TOOLS, RUNTIME_CONTEXT, OUTPUT, MODEL, OPTIONS>(
      withLanguageModelDefaults(options),
    ),
    options.tools,
  );
}
