import { createSseStreamWithKeepAlive } from './create-sse-stream-with-keep-alive';
import {
  createSseTransformer,
  JsonToSseTransformStream,
} from './json-to-sse-transform-stream';
import type { UIMessageChunk } from './ui-message-chunks';
import type { UIMessageStreamResponseInit } from './ui-message-stream-response-init';

export function createUIMessageStreamResponseBody({
  stream,
  keepAliveMs,
  consumeSseStream,
}: {
  stream: ReadableStream<UIMessageChunk>;
} & Pick<UIMessageStreamResponseInit, 'keepAliveMs' | 'consumeSseStream'>) {
  // Each event and keep-alive comment ends in two newlines. No surrogate
  // pair can span frames, so encode them without a streaming UTF-16 scan.
  const encoder = new TextEncoder();
  if (keepAliveMs == null && !consumeSseStream) {
    return stream.pipeThrough(
      new TransformStream(createSseTransformer(frame => encoder.encode(frame))),
    );
  }

  let frames = createSseStreamWithKeepAlive({
    stream: stream.pipeThrough(new JsonToSseTransformStream()),
    keepAliveMs,
  });

  if (consumeSseStream) {
    const [client, copy] = frames.tee();
    frames = client;
    consumeSseStream({ stream: copy });
  }

  return frames.pipeThrough(
    new TransformStream<string, Uint8Array>({
      transform(frame, controller) {
        controller.enqueue(encoder.encode(frame));
      },
    }),
  );
}
