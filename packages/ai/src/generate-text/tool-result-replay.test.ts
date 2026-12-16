import type { ToolSet } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { createUIMessageSnapshot } from '../ui-message-stream/ui-message-snapshot';
import type { TextUIPart, UIMessage } from '../ui/ui-messages';
import type { EnrichedStreamPart } from './stream-text';
import { createToolResultReplay } from './tool-result-replay';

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
  it('materializes independent prefixes for late readers, including out-of-order yields', () => {
    const prepare = createToolResultReplay();
    const text: TextUIPart = { type: 'text', state: 'streaming', text: 'one' };
    const message: UIMessage = { id: '1', role: 'assistant', parts: [text] };
    const first = createUIMessageSnapshot(message, false);
    text.text += ' two';
    const second = createUIMessageSnapshot(message, false);
    const later = prepare(result(second));
    const earlier = prepare(result(first));

    const read = earlier.part;
    if (read.type !== 'tool-result') throw new Error('Expected a tool result');
    const part = (read.output as UIMessage).parts[0];
    if (part.type !== 'text') throw new Error('Expected text');
    part.text = 'edited by reader';

    expect(earlier.part).toMatchObject({
      output: { parts: [{ text: 'one' }] },
    });
    expect(later.part).toMatchObject({
      output: { parts: [{ text: 'one two' }] },
    });
  });

  it('replays unedited prefixes when a tool changes one of several streaming parts', () => {
    const prepare = createToolResultReplay();
    const message: UIMessage = {
      id: '1',
      role: 'assistant',
      parts: [
        { type: 'text', state: 'streaming', text: 'one' },
        { type: 'text', state: 'streaming', text: 'two' },
        { type: 'text', state: 'streaming', text: 'three' },
      ],
    };
    const snapshot = createUIMessageSnapshot(message, false);
    snapshot.parts[1] = { type: 'text', state: 'done', text: 'edited' };
    const earlier = prepare(result(snapshot));
    for (const part of message.parts) {
      if (part.type === 'text') part.text += ' more';
    }
    const later = prepare(result(createUIMessageSnapshot(message, false)));

    expect(earlier.part).toMatchObject({ output: snapshot });
    expect(later.part).toMatchObject({ output: message });
  });

  it('preserves earlier text if a caller rewrites a seeded part', () => {
    const prepare = createToolResultReplay();
    const text: TextUIPart = {
      type: 'text',
      state: 'streaming',
      text: 'before',
    };
    const message: UIMessage = { id: '1', role: 'assistant', parts: [text] };
    const before = prepare(result(createUIMessageSnapshot(message, true)));
    text.text = 'after replacement';
    const after = prepare(result(createUIMessageSnapshot(message, true)));
    expect(before.part).toMatchObject({
      output: { parts: [{ text: 'before' }] },
    });
    expect(after.part).toMatchObject({
      output: { parts: [{ text: 'after replacement' }] },
    });
  });

  it('passes through final results and arbitrary tool outputs without inspecting their parts', () => {
    const prepare = createToolResultReplay();
    const other = result({
      get parts() {
        throw new Error('not a UI message');
      },
    });
    const final = result(
      createUIMessageSnapshot(
        {
          id: '1',
          role: 'assistant',
          parts: [{ type: 'text', text: 'hello', state: 'streaming' }],
        },
        false,
      ),
      false,
    );
    expect(prepare(other)).toBe(other);
    expect(prepare(final)).toBe(final);
  });
});
