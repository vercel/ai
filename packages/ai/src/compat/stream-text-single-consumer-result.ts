import type { OutputInterface as Output } from '@ai-sdk/core';
import type { StreamTextSingleConsumerResult as CoreStreamTextSingleConsumerResult } from '@ai-sdk/core/internal';
import type { Context, ToolSet } from '@ai-sdk/provider-utils';
import type { StreamTextUIResponseMethods } from './stream-text-response';

/** A single-consumer view of a text generation, without replay or final content getters. */
export type StreamTextSingleConsumerResult<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
> = CoreStreamTextSingleConsumerResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> &
  StreamTextUIResponseMethods;
