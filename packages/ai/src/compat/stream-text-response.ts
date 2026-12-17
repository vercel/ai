import type {
  AsyncIterableStream,
  OutputInterface as Output,
  StreamTextResult as CoreStreamTextResult,
  TextStreamPart,
} from '@ai-sdk/core';
import {
  createAsyncIterableStream,
  type StreamTextSingleConsumerResult as CoreStreamTextSingleConsumerResult,
} from '@ai-sdk/core/internal';
import type { Context, IdGenerator, ToolSet } from '@ai-sdk/provider-utils';
import type { ServerResponse } from 'node:http';
import { createUIMessageStreamResponse } from '../ui-message-stream/create-ui-message-stream-response';
import { pipeUIMessageStreamToResponse } from '../ui-message-stream/pipe-ui-message-stream-to-response';
import { toUIMessageStream as toUIMessageStreamHelper } from '../ui-message-stream/to-ui-message-stream';
import type { InferUIMessageChunk } from '../ui-message-stream/ui-message-chunks';
import type { UIMessageStreamOnEndCallback } from '../ui-message-stream/ui-message-stream-on-end-callback';
import type { UIMessageStreamOnStepEndCallback } from '../ui-message-stream/ui-message-stream-on-step-end-callback';
import type { UIMessageStreamOnStepFinishCallback } from '../ui-message-stream/ui-message-stream-on-step-finish-callback';
import type { UIMessageStreamResponseInit } from '../ui-message-stream/ui-message-stream-response-init';
import type { InferUIMessageMetadata, UIMessage } from '../ui/ui-messages';
import type { StreamTextResult } from './stream-text-result';
import type { StreamTextSingleConsumerResult } from './stream-text-single-consumer-result';

export type UIMessageStreamOptions<UI_MESSAGE extends UIMessage> = {
  /**
   * The original messages. If they are provided, persistence mode is assumed,
   * and a message ID is provided for the response message.
   */
  originalMessages?: UI_MESSAGE[];

  /**
   * Generate a message ID for the response message.
   *
   * If not provided, no message ID will be set for the response message (unless
   * the original messages are provided and the last message is an assistant message).
   */
  generateMessageId?: IdGenerator;

  /**
   * Called after each step is converted to UI message parts.
   * Receives the accumulated UI message for inspection or persistence.
   */
  onStepEnd?: UIMessageStreamOnStepEndCallback<UI_MESSAGE>;

  /** @deprecated Use `onStepEnd` instead. */
  onStepFinish?: UIMessageStreamOnStepFinishCallback<UI_MESSAGE>;

  onEnd?: UIMessageStreamOnEndCallback<UI_MESSAGE>;

  /**
   * @deprecated Use `onEnd` instead.
   */
  onFinish?: UIMessageStreamOnEndCallback<UI_MESSAGE>;

  /**
   * Extracts message metadata that will be sent to the client.
   *
   * Called on `start` and `finish` events.
   */
  messageMetadata?: (options: {
    part: TextStreamPart<ToolSet>;
  }) => InferUIMessageMetadata<UI_MESSAGE> | undefined;

  /**
   * Send reasoning parts to the client.
   * Default to true.
   */
  sendReasoning?: boolean;

  /**
   * Send source parts to the client.
   * Default to false.
   */
  sendSources?: boolean;

  /**
   * Send the finish event to the client.
   * Set to false if you are using additional streamText calls
   * that send additional data.
   * Default to true.
   */
  sendFinish?: boolean;

  /**
   * Send the message start event to the client.
   * Set to false if you are using additional streamText calls
   * and the message start event has already been sent.
   * Default to true.
   */
  sendStart?: boolean;

  /**
   * Process an error, e.g. to log it. Default to `() => 'An error occurred.'`.
   *
   * This callback handles stream errors. It also handles failed tool calls
   * (tool execution errors and invalid tool calls) when `redactToolErrors` is
   * enabled, which is the default when this callback is provided.
   *
   * Tool execution errors marked `providerExecuted: true` bypass this callback.
   * Their strings pass through unchanged; other values are JSON-stringified to
   * preserve provider error data for model-message round trips and harness
   * runtime error messages. Invalid tool calls of provider-executed tools
   * always use it.
   *
   * @returns error message to include in the data stream.
   */
  onError?: (error: unknown) => string;

  /**
   * Replace the error text of failed tool calls (tool execution errors and
   * invalid tool calls) with the result of `onError`.
   *
   * By default, the client receives the same error text as the model. The UI
   * messages are sent back to the model on the next request, so a different
   * text changes the message history that the model's reasoning and answers
   * are based on. Some models reject such a history, for example Anthropic
   * models with preserved thinking. To keep error details away from the model
   * and the client, throw a safe error from the tool's `execute` function.
   *
   * Default to `true` when `onError` is provided, so that an existing
   * `onError` keeps handling tool errors, and to `false` otherwise.
   */
  redactToolErrors?: boolean;
};

export interface StreamTextUIResponseMethods {
  /**
   * Converts the result to a UI message stream.
   *
   * @returns A UI message stream.
   *
   * @deprecated Use the standalone `toUIMessageStream` helper from
   *   `'ai'` with `result.stream` instead. This method will be removed
   *   in the next major release.
   */
  toUIMessageStream<UI_MESSAGE extends UIMessage>(
    options?: UIMessageStreamOptions<UI_MESSAGE>,
  ): AsyncIterableStream<InferUIMessageChunk<UI_MESSAGE>>;

  /**
   * Writes UI message stream output to a Node.js response-like object.
   *
   * @deprecated Use the standalone `toUIMessageStream` and
   *   `pipeUIMessageStreamToResponse` helpers from `'ai'` with `result.stream`
   *   instead. This method will be removed in the next major release.
   */
  pipeUIMessageStreamToResponse<UI_MESSAGE extends UIMessage>(
    response: ServerResponse,
    options?: UIMessageStreamResponseInit & UIMessageStreamOptions<UI_MESSAGE>,
  ): Promise<void>;

  /**
   * Converts the result to a streamed response object with a stream data part stream.
   *
   * @returns A response object.
   *
   * @deprecated Use the standalone `toUIMessageStream` and
   *   `createUIMessageStreamResponse` helpers from `'ai'` with `result.stream`
   *   instead. This method will be removed in the next major release.
   */
  toUIMessageStreamResponse<UI_MESSAGE extends UIMessage>(
    options?: UIMessageStreamResponseInit & UIMessageStreamOptions<UI_MESSAGE>,
  ): Response;
}

function splitUIMessageStreamResponseOptions<UI_MESSAGE extends UIMessage>({
  originalMessages,
  generateMessageId,
  onStepEnd,
  onStepFinish,
  onEnd,
  onFinish,
  messageMetadata,
  sendReasoning,
  sendSources,
  sendStart,
  sendFinish,
  onError,
  redactToolErrors,
  ...init
}: UIMessageStreamResponseInit & UIMessageStreamOptions<UI_MESSAGE> = {}): {
  streamOptions: UIMessageStreamOptions<UI_MESSAGE>;
  init: UIMessageStreamResponseInit;
} {
  return {
    streamOptions: {
      originalMessages,
      generateMessageId,
      onStepEnd: onStepEnd ?? onStepFinish,
      onEnd: onEnd ?? onFinish,
      messageMetadata,
      sendReasoning,
      sendSources,
      sendStart,
      sendFinish,
      onError,
      redactToolErrors,
    },
    init,
  };
}

export function createStreamTextUIResponseMethods<TOOLS extends ToolSet>(
  result: { readonly stream: AsyncIterableStream<TextStreamPart<TOOLS>> },
  tools?: TOOLS,
): StreamTextUIResponseMethods {
  const methods: StreamTextUIResponseMethods = {
    toUIMessageStream<UI_MESSAGE extends UIMessage>(
      options?: UIMessageStreamOptions<UI_MESSAGE>,
    ): AsyncIterableStream<InferUIMessageChunk<UI_MESSAGE>> {
      const { streamOptions } = splitUIMessageStreamResponseOptions(options);
      return createAsyncIterableStream(
        toUIMessageStreamHelper({
          stream: result.stream,
          tools,
          ...streamOptions,
        }),
      );
    },

    pipeUIMessageStreamToResponse<UI_MESSAGE extends UIMessage>(
      response: ServerResponse,
      options?: UIMessageStreamResponseInit &
        UIMessageStreamOptions<UI_MESSAGE>,
    ) {
      const { streamOptions, init } =
        splitUIMessageStreamResponseOptions(options);
      return pipeUIMessageStreamToResponse({
        response,
        stream: methods.toUIMessageStream(streamOptions),
        ...init,
      });
    },

    toUIMessageStreamResponse<UI_MESSAGE extends UIMessage>(
      options?: UIMessageStreamResponseInit &
        UIMessageStreamOptions<UI_MESSAGE>,
    ): Response {
      const { streamOptions, init } =
        splitUIMessageStreamResponseOptions(options);
      return createUIMessageStreamResponse({
        stream: methods.toUIMessageStream(streamOptions),
        ...init,
      });
    },
  };

  return methods;
}

/**
 * Attaches UI message stream response methods directly onto a fresh core
 * `StreamTextResult` instance without mutating prototypes or evaluating getters.
 */
export function adaptStreamTextResult<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
>(
  result: CoreStreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>,
  tools?: TOOLS,
): StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  const methods = createStreamTextUIResponseMethods(result, tools);

  for (const [key, value] of Object.entries(methods)) {
    Object.defineProperty(result, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }

  return result as StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>;
}

/**
 * Attaches UI message stream response methods directly onto a fresh core
 * `StreamTextSingleConsumerResult` facade without evaluating getters.
 */
export function adaptSingleConsumerStreamTextResult<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
>(
  result: CoreStreamTextSingleConsumerResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>,
  tools?: TOOLS,
): StreamTextSingleConsumerResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  return Object.assign(
    result,
    createStreamTextUIResponseMethods(result, tools),
  );
}
