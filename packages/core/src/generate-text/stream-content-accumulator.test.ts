import { describe, expect, it } from 'vitest';
import type { Citation } from '../types/citation';
import { DefaultGeneratedFileWithType } from './generated-file';
import {
  createRawLanguageModelContentAccumulator,
  createStreamContentAccumulator,
} from './stream-content-accumulator';

const citations: Array<Citation> = [
  {
    source: {
      type: 'source',
      sourceType: 'url',
      id: 'cited',
      url: 'https://example.com/cited',
      title: 'Cited reference',
    },
    startIndex: 0,
    endIndex: 5,
  },
];

describe('createStreamContentAccumulator', () => {
  it('accumulates text with citations and providerMetadata', () => {
    const accumulator = createStreamContentAccumulator({
      collectContent: true,
    });

    expect(accumulator.addPart({ type: 'text-start', id: 'text-1' })).toBe(
      undefined,
    );
    expect(
      accumulator.addPart({
        type: 'text-delta',
        id: 'text-1',
        text: 'Hello ',
      }),
    ).toBe(undefined);
    expect(
      accumulator.addPart({
        type: 'text-delta',
        id: 'text-1',
        text: 'world',
        providerMetadata: { test: { step: 1 } },
      }),
    ).toBe(undefined);
    expect(
      accumulator.addPart({
        type: 'text-end',
        id: 'text-1',
        citations,
        providerMetadata: { test: { step: 2 } },
      }),
    ).toBe(undefined);

    expect(accumulator.content).toEqual([
      {
        type: 'text',
        text: 'Hello world',
        citations,
        providerMetadata: { test: { step: 2 } },
      },
    ]);
  });

  it('upserts orphan text-end with citations when strictPartLifecycle is false', () => {
    const accumulator = createStreamContentAccumulator({
      collectContent: true,
      strictPartLifecycle: false,
    });

    expect(
      accumulator.addPart({
        type: 'text-end',
        id: 'orphan',
        citations,
      }),
    ).toBe(undefined);

    expect(accumulator.content).toEqual([
      {
        type: 'text',
        text: '',
        citations,
      },
    ]);
  });

  it('returns lifecycle errors when strictPartLifecycle is true', () => {
    const accumulator = createStreamContentAccumulator({
      collectContent: true,
      strictPartLifecycle: true,
    });

    expect(
      accumulator.addPart({
        type: 'text-delta',
        id: 'missing-text',
        text: 'hi',
      }),
    ).toBe('text part missing-text not found');
    expect(
      accumulator.addPart({
        type: 'text-end',
        id: 'missing-text',
        citations,
      }),
    ).toBe('text part missing-text not found');
    expect(
      accumulator.addPart({
        type: 'reasoning-delta',
        id: 'missing-reasoning',
        text: 'hmm',
      }),
    ).toBe('reasoning part missing-reasoning not found');
    expect(
      accumulator.addPart({
        type: 'reasoning-end',
        id: 'missing-reasoning',
      }),
    ).toBe('reasoning part missing-reasoning not found');
  });

  it('still validates strict lifecycle without retaining content when collectContent is false', () => {
    const accumulator = createStreamContentAccumulator({
      collectContent: false,
      strictPartLifecycle: true,
    });

    expect(accumulator.addPart({ type: 'text-start', id: 'text-1' })).toBe(
      undefined,
    );
    expect(
      accumulator.addPart({ type: 'text-delta', id: 'text-1', text: 'hello' }),
    ).toBe(undefined);
    expect(
      accumulator.addPart({ type: 'text-end', id: 'text-1', citations }),
    ).toBe(undefined);
    expect(
      accumulator.addPart({ type: 'text-delta', id: 'text-1', text: 'after' }),
    ).toBe('text part text-1 not found');

    expect(accumulator.content).toEqual([]);
  });

  it('respects includeUndefinedProviderMetadata', () => {
    const omitted = createStreamContentAccumulator({
      collectContent: true,
      includeUndefinedProviderMetadata: false,
    });
    omitted.addPart({ type: 'text-start', id: '1' });
    omitted.addPart({ type: 'text-end', id: '1' });
    expect('providerMetadata' in omitted.content[0]).toBe(false);

    const included = createStreamContentAccumulator({
      collectContent: true,
      includeUndefinedProviderMetadata: true,
    });
    included.addPart({ type: 'text-start', id: '1' });
    included.addPart({ type: 'text-end', id: '1' });
    expect('providerMetadata' in included.content[0]).toBe(true);
    expect(included.content[0]).toEqual({
      type: 'text',
      text: '',
      providerMetadata: undefined,
    });
  });

  it('respects includePreliminaryToolResults', () => {
    const toolResult = {
      type: 'tool-result' as const,
      toolCallId: 'call-1',
      toolName: 'search',
      input: { q: 'ai' },
      output: { status: 'loading' },
      preliminary: true,
      dynamic: true as const,
    };

    const excluded = createStreamContentAccumulator({
      collectContent: true,
      includePreliminaryToolResults: false,
    });
    excluded.addPart(toolResult);
    expect(excluded.content).toEqual([]);

    const included = createStreamContentAccumulator({
      collectContent: true,
      includePreliminaryToolResults: true,
    });
    included.addPart(toolResult);
    expect(included.content).toEqual([toolResult]);
  });

  it('replaces the content array on reset without mutating previous snapshots', () => {
    const accumulator = createStreamContentAccumulator({
      collectContent: true,
    });
    const file = new DefaultGeneratedFileWithType({
      data: new Uint8Array([1, 2, 3]),
      mediaType: 'application/octet-stream',
    });

    accumulator.addPart({ type: 'file', file });
    const firstContent = accumulator.content;

    accumulator.reset();
    accumulator.addPart({ type: 'text-start', id: '1' });
    accumulator.addPart({ type: 'text-delta', id: '1', text: 'next' });
    accumulator.addPart({ type: 'text-end', id: '1' });

    expect(firstContent).toEqual([{ type: 'file', file }]);
    expect(accumulator.content).toEqual([{ type: 'text', text: 'next' }]);
  });
});

describe('createRawLanguageModelContentAccumulator', () => {
  it('accumulates raw text citations, reasoning, and raw provider chunks', () => {
    const accumulator = createRawLanguageModelContentAccumulator({
      collectContent: true,
    });

    accumulator.addPart({ type: 'text-start', id: 'text-1' });
    accumulator.addPart({ type: 'text-delta', id: 'text-1', delta: 'Answer' });
    accumulator.addPart({ type: 'text-end', id: 'text-1', citations });
    accumulator.addPart({
      type: 'reasoning-start',
      id: 'reasoning-1',
    });
    accumulator.addPart({
      type: 'reasoning-delta',
      id: 'reasoning-1',
      delta: 'Thinking',
    });
    accumulator.addPart({
      type: 'reasoning-end',
      id: 'reasoning-1',
    });
    accumulator.addPart({
      type: 'source',
      sourceType: 'url',
      id: 'src-1',
      url: 'https://example.com',
    });

    expect(accumulator.content).toEqual([
      {
        type: 'text',
        text: 'Answer',
        citations,
      },
      {
        type: 'reasoning',
        text: 'Thinking',
      },
      {
        type: 'source',
        sourceType: 'url',
        id: 'src-1',
        url: 'https://example.com',
      },
    ]);
  });

  it('uses chunk.delta even if a raw provider delta carries an extraneous text field', () => {
    const accumulator = createRawLanguageModelContentAccumulator({
      collectContent: true,
    });

    accumulator.addPart({ type: 'text-start', id: 'text-1' });
    accumulator.addPart({
      type: 'text-delta',
      id: 'text-1',
      delta: 'expected',
      text: 'extraneous',
    } as Parameters<typeof accumulator.addPart>[0]);
    accumulator.addPart({ type: 'text-end', id: 'text-1' });

    expect(accumulator.content).toEqual([{ type: 'text', text: 'expected' }]);
  });
});
