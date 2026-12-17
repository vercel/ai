import type { OutputInterface as Output } from '@ai-sdk/core';
import {
  createSingleConsumerStreamTextResult as createCoreSingleConsumerStreamTextResult,
  type StreamTextSingleConsumerResult as CoreStreamTextSingleConsumerResult,
} from '@ai-sdk/core/internal';
import type { Context, ToolSet } from '@ai-sdk/provider-utils';
import type { StreamTextUIResponseMethods } from './stream-text-response';
import type { StreamTextResult } from './stream-text-result';

/** A single-consumer view of a text generation, without replay or final content getters. */
export type StreamTextSingleConsumerResult<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
> = CoreStreamTextSingleConsumerResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> &
  StreamTextUIResponseMethods;

/** Expose only the stream and completion metadata for a single consumer. */
export function createSingleConsumerStreamTextResult<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
>(
  result: StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>,
): StreamTextSingleConsumerResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  return Object.assign(createCoreSingleConsumerStreamTextResult(result), {
    toUIMessageStream: result.toUIMessageStream.bind(result),
    toUIMessageStreamResponse: result.toUIMessageStreamResponse.bind(result),
    pipeUIMessageStreamToResponse:
      result.pipeUIMessageStreamToResponse.bind(result),
  });
}
