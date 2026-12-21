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
  const emittedText = new Map<string, string>();
  let replayTargets = new Map<string, string>();
  const suppressedText = new Map<string, string>();

  return stream.pipeThrough(
    new TransformStream<TextStreamPart<TOOLS>, string>({
      transform(part, controller) {
        if (part.type === 'start-step' || part.type === 'finish-step') {
          emittedText.clear();
          replayTargets.clear();
          suppressedText.clear();
          return;
        }

        if (part.type === 'reset-step') {
          replayTargets = new Map(emittedText);
          emittedText.clear();
          suppressedText.clear();
          return;
        }

        if (part.type === 'text-end') {
          const pending = suppressedText.get(part.id);
          if (pending != null) {
            replayTargets.delete(part.id);
            suppressedText.delete(part.id);
            emittedText.set(part.id, pending);
            controller.enqueue(pending);
          }
          return;
        }

        if (part.type === 'text-delta') {
          const target = replayTargets.get(part.id);
          if (target == null) {
            emittedText.set(
              part.id,
              (emittedText.get(part.id) ?? '') + part.text,
            );
            controller.enqueue(part.text);
            return;
          }

          const candidate = (suppressedText.get(part.id) ?? '') + part.text;
          if (target.startsWith(candidate)) {
            suppressedText.set(part.id, candidate);
            if (candidate.length === target.length) {
              replayTargets.delete(part.id);
              suppressedText.delete(part.id);
              emittedText.set(part.id, candidate);
            }
            return;
          }

          replayTargets.delete(part.id);
          suppressedText.delete(part.id);

          const output = candidate.startsWith(target)
            ? candidate.slice(target.length)
            : candidate;
          emittedText.set(part.id, candidate);
          if (output.length > 0) {
            controller.enqueue(output);
          }
        }
      },
    }),
  );
}
