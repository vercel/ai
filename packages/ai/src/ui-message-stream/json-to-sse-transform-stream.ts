/**
 * A TransformStream that converts JSON objects to Server-Sent Events (SSE) format.
 * Each object is serialized to JSON and wrapped in `data: ...\n\n` format.
 * When the stream ends, a `data: [DONE]\n\n` message is sent.
 */
export class JsonToSseTransformStream extends TransformStream<unknown, string> {
  constructor() {
    super(createSseTransformer(frame => frame));
  }
}

export function createSseTransformer<T>(
  encode: (frame: string) => T,
): Transformer<unknown, T> {
  return {
    transform(part, controller) {
      controller.enqueue(encode(`data: ${JSON.stringify(part)}\n\n`));
    },
    flush(controller) {
      controller.enqueue(encode('data: [DONE]\n\n'));
    },
  };
}
