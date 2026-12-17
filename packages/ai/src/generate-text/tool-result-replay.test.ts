import type { ToolSet } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { createUIMessageSnapshot } from '../ui-message-stream/ui-message-snapshot';
import type { TextUIPart, UIMessage } from '../ui/ui-messages';
import { replaySources } from '../util/replay-snapshot';
import type { EnrichedStreamPart } from './stream-text';
import { createToolResultReplay } from './tool-result-replay';

function streamingMessage(...texts: string[]) {
  return {
    id: '1',
    role: 'assistant',
    parts: texts.map(
      (text): TextUIPart => ({ type: 'text', state: 'streaming', text }),
    ),
  } satisfies UIMessage;
}

function result(
  output: unknown,
  preliminary = true,
): EnrichedStreamPart<ToolSet, undefined> {
  return {
    part: {
      type: 'tool-result',
      toolCallId: '1',
      toolName: 'delegate',
      input: {},
      output,
      preliminary,
      dynamic: true,
    },
    partialOutput: undefined,
  };
}

describe('tool result replay', () => {
  it('captures registered outputs by identity and restores them on each read', () => {
    const prepare = createToolResultReplay();
    const progress = { completed: 0 };
    replaySources.set(progress, {
      capture() {
        const { completed } = progress;
        return { restore: () => ({ completed }) };
      },
    });

    progress.completed = 1;
    const copy = result({ ...progress });
    expect(prepare(copy)).toBe(copy);

    const first = prepare(result(progress));
    progress.completed = 2;
    const second = prepare(result(progress));
    const read = first.part;
    if (read.type !== 'tool-result') throw new Error('Expected a tool result');
    (read.output as typeof progress).completed = 3;
    expect(first.part).toMatchObject({ output: { completed: 1 } });
    expect(second.part).toMatchObject({ output: { completed: 2 } });
  });

  it('materializes independent prefixes for late readers, including out-of-order yields', () => {
    const prepare = createToolResultReplay();
    const message = streamingMessage('one');
    const first = createUIMessageSnapshot(message, false);
    message.parts[0].text += ' two';
    const second = createUIMessageSnapshot(message, false);
    const later = prepare(result(second));
    const earlier = prepare(result(first));

    const read = earlier.part;
    if (read.type !== 'tool-result') throw new Error('Expected a tool result');
    const part = (read.output as UIMessage).parts[0];
    if (part.type !== 'text') throw new Error('Expected text');
    part.text = 'edited by reader';

    expect(earlier.part).toMatchObject({ output: streamingMessage('one') });
    expect(later.part).toMatchObject({ output: streamingMessage('one two') });
  });

  it('replays unedited prefixes when a tool changes one of several streaming parts', () => {
    const prepare = createToolResultReplay();
    const message = streamingMessage('one', 'two', 'three');
    const snapshot = createUIMessageSnapshot(message, false);
    snapshot.parts[1] = { type: 'text', state: 'done', text: 'edited' };
    const earlier = prepare(result(snapshot));
    for (const part of message.parts) part.text += ' more';
    const later = prepare(result(createUIMessageSnapshot(message, false)));

    expect(earlier.part).toMatchObject({ output: snapshot });
    expect(later.part).toMatchObject({ output: message });
  });

  it('preserves earlier text if a caller rewrites a seeded part', () => {
    const prepare = createToolResultReplay();
    const message = streamingMessage('before');
    const before = prepare(result(createUIMessageSnapshot(message, true)));
    message.parts[0].text = 'after replacement';
    const after = prepare(result(createUIMessageSnapshot(message, true)));
    expect(before.part).toMatchObject({ output: streamingMessage('before') });
    expect(after.part).toMatchObject({ output: message });
  });

  it('passes through final results and arbitrary tool outputs without inspecting their parts', () => {
    const prepare = createToolResultReplay();
    const other = result({
      get parts() {
        throw new Error('not a UI message');
      },
    });
    const snapshot = createUIMessageSnapshot(streamingMessage('hello'), false);
    const final = result(snapshot, false);
    expect(prepare(other)).toBe(other);
    expect(prepare(final)).toBe(final);
  });
});
