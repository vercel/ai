import type { ToolSet } from '@ai-sdk/provider-utils';
import type { TextStreamPart } from '../generate-text/stream-text-result';

type TextDigest = {
  length: number;
  h1: number;
  h2: number;
};

type PendingReplay = {
  chunks: string[];
  digest: TextDigest;
};

function createDigest(): TextDigest {
  return { length: 0, h1: 0x811c9dc5, h2: 0x9e3779b9 };
}

function updateDigest({
  digest,
  text,
}: {
  digest: TextDigest;
  text: string;
}): void {
  let { h1, h2 } = digest;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ code, 0x85ebca6b);
  }
  digest.length += text.length;
  digest.h1 = h1;
  digest.h2 = h2;
}

/**
 * Converts a stream of `TextStreamPart` chunks into a stream of text deltas.
 */
export function toTextStream<TOOLS extends ToolSet = ToolSet>({
  stream,
}: {
  stream: ReadableStream<TextStreamPart<TOOLS>>;
}): ReadableStream<string> {
  const emittedDigests = new Map<string, TextDigest>();
  let replayTargets = new Map<string, TextDigest>();
  const pendingReplays = new Map<string, PendingReplay>();

  const flushPending = ({
    id,
    controller,
  }: {
    id: string;
    controller: TransformStreamDefaultController<string>;
  }) => {
    const pending = pendingReplays.get(id);
    if (pending == null) return;
    pendingReplays.delete(id);
    replayTargets.delete(id);
    emittedDigests.set(id, pending.digest);
    for (const chunk of pending.chunks) {
      controller.enqueue(chunk);
    }
  };

  return stream.pipeThrough(
    new TransformStream<TextStreamPart<TOOLS>, string>({
      transform(part, controller) {
        if (part.type === 'start-step' || part.type === 'finish-step') {
          for (const id of pendingReplays.keys()) {
            flushPending({ id, controller });
          }
          emittedDigests.clear();
          replayTargets.clear();
          return;
        }

        if (part.type === 'reset-step') {
          replayTargets = new Map(emittedDigests);
          emittedDigests.clear();
          pendingReplays.clear();
          return;
        }

        if (part.type === 'text-end') {
          flushPending({ id: part.id, controller });
          return;
        }

        if (part.type === 'text-delta') {
          const target = replayTargets.get(part.id);
          if (target == null) {
            let digest = emittedDigests.get(part.id);
            if (digest == null) {
              digest = createDigest();
              emittedDigests.set(part.id, digest);
            }
            updateDigest({ digest, text: part.text });
            controller.enqueue(part.text);
            return;
          }

          let pending = pendingReplays.get(part.id);
          if (pending == null) {
            pending = { chunks: [], digest: createDigest() };
            pendingReplays.set(part.id, pending);
          }
          pending.chunks.push(part.text);
          updateDigest({ digest: pending.digest, text: part.text });

          if (pending.digest.length < target.length) {
            return;
          }

          if (
            pending.digest.length === target.length &&
            pending.digest.h1 === target.h1 &&
            pending.digest.h2 === target.h2
          ) {
            pendingReplays.delete(part.id);
            replayTargets.delete(part.id);
            emittedDigests.set(part.id, pending.digest);
            return;
          }

          flushPending({ id: part.id, controller });
        }
      },
      flush(controller) {
        for (const id of pendingReplays.keys()) {
          flushPending({ id, controller });
        }
      },
    }),
  );
}
