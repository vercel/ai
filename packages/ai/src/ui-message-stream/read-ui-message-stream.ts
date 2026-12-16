import type { UIMessage } from '../ui/ui-messages';
import type { UIMessageChunk } from './ui-message-chunks';
import {
  createStreamingUIMessageState,
  processUIMessageStream,
} from '../ui/process-ui-message-stream';
import {
  asAsyncIterableStream,
  type AsyncIterableStream,
} from '../util/async-iterable-stream';
import { consumeStream } from '../util/consume-stream';
import { createUIMessageSnapshot } from './ui-message-snapshot';

/**
 * Transforms a stream of `UIMessageChunk`s into an `AsyncIterableStream` of `UIMessage`s.
 *
 * @param options.message - The last assistant message to use as a starting point when the conversation is resumed. Otherwise undefined.
 * @param options.stream - The stream of `UIMessageChunk`s to read.
 * @param options.terminateOnError - Whether to terminate the stream if an error occurs.
 * @param options.onError - A function that is called when an error occurs.
 *
 * @returns An `AsyncIterableStream` of `UIMessage`s. Each stream part is a different state of the same message
 * as it is being completed.
 */
export function readUIMessageStream<UI_MESSAGE extends UIMessage>({
  message,
  stream,
  onError,
  terminateOnError = false,
}: {
  message?: UI_MESSAGE;
  stream: ReadableStream<UIMessageChunk>;
  onError?: (error: unknown) => void;
  terminateOnError?: boolean;
}): AsyncIterableStream<UI_MESSAGE> {
  let controller: ReadableStreamDefaultController<UI_MESSAGE> | undefined;
  const abortController = new AbortController();

  const outputStream = new ReadableStream<UI_MESSAGE>({
    start(controllerParam) {
      controller = controllerParam;
    },
    cancel() {
      controller = undefined;
      abortController.abort();
    },
  });

  const state = createStreamingUIMessageState<UI_MESSAGE>({
    messageId: message?.id ?? '',
    lastMessage: message,
  });

  const handleError = (error: unknown) => {
    onError?.(error);

    if (terminateOnError) {
      controller?.error(error);
      controller = undefined;
    }
  };

  function write() {
    const current = state.message;
    controller?.enqueue(createUIMessageSnapshot(current, current === message));
  }

  consumeStream({
    stream: processUIMessageStream<UI_MESSAGE>({
      stream,
      resetStateOnMessageIdChange: true,
      runUpdateMessageJob: job => job({ state, write }),
      onError: handleError,
    }),
    onError: handleError,
    abortSignal: abortController.signal,
  }).finally(() => controller?.close());

  return asAsyncIterableStream(outputStream);
}
