import type { ToolSet } from '@ai-sdk/provider-utils';
import type { TextStreamPart } from '../generate-text/stream-text-result';

/**
 * Converts a stream of `TextStreamPart` chunks into a stream of text deltas.
 */
export function toTextStream<TOOLS extends ToolSet = ToolSet>({
  stream,
}: {
  stream: ReadableStream<TextStreamPart<TOOLS>>;
}): ReadableStream<string> {
  const emittedLengths = new Map<string, number>();
  const currentLengths = new Map<string, number>();

  return stream.pipeThrough(
    new TransformStream<TextStreamPart<TOOLS>, string>({
      transform(part, controller) {
        if (part.type === 'start-step' || part.type === 'finish-step') {
          emittedLengths.clear();
          currentLengths.clear();
          return;
        }

        if (part.type === 'reset-step') {
          currentLengths.clear();
          return;
        }

        if (part.type === 'text-delta') {
          const prevCurrent = currentLengths.get(part.id) ?? 0;
          const nextCurrent = prevCurrent + part.text.length;
          currentLengths.set(part.id, nextCurrent);

          const emitted = emittedLengths.get(part.id) ?? 0;
          if (nextCurrent <= emitted) {
            return;
          }

          const unsent =
            prevCurrent < emitted
              ? part.text.slice(emitted - prevCurrent)
              : part.text;
          emittedLengths.set(part.id, nextCurrent);
          controller.enqueue(unsent);
        }
      },
    }),
  );
}
