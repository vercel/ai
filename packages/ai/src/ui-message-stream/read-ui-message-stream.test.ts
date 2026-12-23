import {
  convertArrayToReadableStream,
  convertAsyncIterableToArray,
} from '@ai-sdk/provider-utils/test';
import { convertToModelMessages } from '../ui/convert-to-model-messages';
import type { UIMessage } from '../ui/ui-messages';
import { validateUIMessages } from '../ui/validate-ui-messages';
import type { UIMessageChunk } from './ui-message-chunks';
import { readUIMessageStream } from './read-ui-message-stream';
import { describe, it, expect, vi } from 'vitest';

function createUIMessageStream(parts: UIMessageChunk[]) {
  return convertArrayToReadableStream(parts);
}

describe('readUIMessageStream', () => {
  it.each([
    { finish: true, error: false },
    { finish: false, error: false },
    { finish: false, error: true },
  ])(
    'replays a late result after persistence (finish: $finish, error: $error)',
    async ({ finish, error }) => {
      const running = {
        type: 'tool-result',
        toolName: 'build',
        toolCallId: 'a',
        output: { type: 'text', value: 'Building' },
        providerOptions: { test: { status: 'running' } },
      } as const;
      const messages = await convertAsyncIterableToArray(
        readUIMessageStream({
          stream: createUIMessageStream([
            { type: 'start', messageId: 'msg' },
            { type: 'start-step' },
            {
              type: 'tool-input-available',
              toolName: 'build',
              toolCallId: 'a',
              input: {},
            },
            { type: 'finish-step', runningToolResults: [running] },
            { type: 'start-step' },
            { type: 'text-start', id: 'b' },
            { type: 'text-delta', id: 'b', delta: 'Working' },
            { type: 'text-end', id: 'b' },
            error
              ? {
                  type: 'tool-output-error',
                  toolCallId: 'a',
                  errorText: 'Failed',
                }
              : {
                  type: 'tool-output-available',
                  toolCallId: 'a',
                  output: 'Done',
                },
            ...(finish
              ? [{ type: 'finish-step' as const, lateToolCallIds: ['a'] }]
              : []),
          ]),
        }),
      );
      const saved = await validateUIMessages({ messages: [messages.at(-1)] });
      expect(await convertToModelMessages(saved)).toMatchObject([
        {
          role: 'assistant',
          content: [{ type: 'tool-call', toolCallId: 'a' }],
        },
        { role: 'tool', content: [running] },
        { role: 'assistant', content: [{ type: 'text', text: 'Working' }] },
        {
          role: 'tool',
          content: [
            { toolCallId: 'a', output: { value: error ? 'Failed' : 'Done' } },
          ],
        },
      ]);
    },
  );

  it('keeps running results with their calls when merged steps overlap', async () => {
    const running = {
      type: 'tool-result',
      toolName: 'build',
      toolCallId: 'a',
      output: { type: 'text', value: 'Building' },
    } as const;
    const messages = await convertAsyncIterableToArray(
      readUIMessageStream({
        stream: createUIMessageStream([
          { type: 'start-step' },
          {
            type: 'tool-input-available',
            toolName: 'build',
            toolCallId: 'a',
            input: {},
          },
          { type: 'start-step' },
          { type: 'finish-step', runningToolResults: [running] },
        ]),
      }),
    );
    expect(messages.at(-1)?.parts[0]).toEqual({
      type: 'step-start',
      runningToolResults: [running],
    });
  });

  it.each([false, true])(
    'resumes raw text input after persistence (dynamic: %s)',
    async dynamic => {
      const messages = await convertAsyncIterableToArray(
        readUIMessageStream({
          stream: createUIMessageStream([
            { type: 'start', messageId: 'message-1' },
            {
              type: 'tool-input-start',
              toolCallId: 'call-1',
              toolName: 'exec',
              inputEncoding: 'text',
              dynamic,
            },
            {
              type: 'tool-input-delta',
              toolCallId: 'call-1',
              inputTextDelta: 'text("',
            },
          ]),
        }),
      );
      const [persisted] = await validateUIMessages({
        messages: [messages.at(-1)],
      });
      expect(persisted.parts[0]).toMatchObject({
        state: 'input-streaming',
        inputEncoding: 'text',
        input: 'text("',
        rawInput: 'text("',
      });

      const resumed = await convertAsyncIterableToArray(
        readUIMessageStream({
          message: persisted,
          stream: createUIMessageStream([
            {
              type: 'tool-input-delta',
              toolCallId: 'call-1',
              inputTextDelta: 'probe");\n',
            },
          ]),
          terminateOnError: true,
        }),
      );
      expect(resumed.at(-1)?.parts[0]).toMatchObject({
        state: 'input-streaming',
        inputEncoding: 'text',
        input: 'text("probe");\n',
        rawInput: 'text("probe");\n',
      });
    },
  );

  it.each([undefined, 'json'] as const)(
    'keeps JSON parsing for interleaved calls with encoding %s',
    async inputEncoding => {
      const messages = await convertAsyncIterableToArray(
        readUIMessageStream({
          stream: createUIMessageStream([
            { type: 'start', messageId: 'message-1' },
            {
              type: 'tool-input-start',
              toolCallId: 'text',
              toolName: 'exec',
              inputEncoding: 'text',
            },
            {
              type: 'tool-input-start',
              toolCallId: 'json',
              toolName: 'weather',
              inputEncoding,
            },
            {
              type: 'tool-input-start',
              toolCallId: 'encoded-string',
              toolName: 'legacy',
              inputEncoding,
            },
            {
              type: 'tool-input-delta',
              toolCallId: 'text',
              inputTextDelta: '"quoted',
            },
            {
              type: 'tool-input-delta',
              toolCallId: 'json',
              inputTextDelta: '{"city":"Paris"}',
            },
            {
              type: 'tool-input-delta',
              toolCallId: 'encoded-string',
              inputTextDelta: '"already encoded"',
            },
            {
              type: 'tool-input-delta',
              toolCallId: 'text',
              inputTextDelta: '"',
            },
          ]),
          terminateOnError: true,
        }),
      );
      expect(messages.at(-1)?.parts).toEqual([
        expect.objectContaining({ toolCallId: 'text', input: '"quoted"' }),
        expect.objectContaining({
          toolCallId: 'json',
          input: { city: 'Paris' },
        }),
        expect.objectContaining({
          toolCallId: 'encoded-string',
          input: 'already encoded',
        }),
      ]);
    },
  );

  it('should discard a seeded assistant message when the stream starts with a different message id', async () => {
    const messages = await convertAsyncIterableToArray(
      readUIMessageStream({
        message: {
          id: 'previous-response',
          role: 'assistant',
          metadata: { source: 'previous' },
          parts: [{ type: 'text', text: 'Previous response' }],
        },
        stream: createUIMessageStream([
          { type: 'start', messageId: 'resumed-response' },
          { type: 'text-start', id: 'text-1' },
          { type: 'text-delta', id: 'text-1', delta: 'Resumed response' },
          { type: 'text-end', id: 'text-1' },
          { type: 'finish' },
        ]),
      }),
    );

    expect(messages.at(-1)).toEqual({
      id: 'resumed-response',
      role: 'assistant',
      metadata: undefined,
      parts: [
        {
          type: 'text',
          text: 'Resumed response',
          state: 'done',
          providerMetadata: undefined,
        },
      ],
    });
  });

  it.each([
    {
      name: 'the same message id',
      startChunk: {
        type: 'start' as const,
        messageId: 'resumed-response',
      },
    },
    {
      name: 'no message id',
      startChunk: undefined,
    },
  ])('should preserve a seeded assistant message with $name', async options => {
    const messages = await convertAsyncIterableToArray(
      readUIMessageStream({
        message: {
          id: 'resumed-response',
          role: 'assistant',
          metadata: { source: 'seed' },
          parts: [{ type: 'text', text: 'Partial response' }],
        },
        stream: createUIMessageStream([
          ...(options.startChunk == null ? [] : [options.startChunk]),
          { type: 'text-start', id: 'text-1' },
          { type: 'text-delta', id: 'text-1', delta: ' continued' },
          { type: 'text-end', id: 'text-1' },
          { type: 'finish' },
        ]),
      }),
    );

    expect(messages.at(-1)).toEqual({
      id: 'resumed-response',
      role: 'assistant',
      metadata: { source: 'seed' },
      parts: [
        { type: 'text', text: 'Partial response' },
        {
          type: 'text',
          text: ' continued',
          state: 'done',
          providerMetadata: undefined,
        },
      ],
    });
  });

  it('should continue a hydrated partial static tool call', async () => {
    const message: UIMessage = {
      id: 'msg-123',
      role: 'assistant',
      parts: [
        {
          type: 'tool-createDocument',
          toolCallId: 'tool-1',
          state: 'input-streaming',
          input: { title: 'Hel' },
          rawInput: '{"title":"Hel',
        },
      ],
    };

    const messages = await convertAsyncIterableToArray(
      readUIMessageStream({
        message,
        stream: createUIMessageStream([
          {
            type: 'tool-input-delta',
            toolCallId: 'tool-1',
            inputTextDelta: 'lo"}',
          },
          {
            type: 'tool-input-available',
            toolCallId: 'tool-1',
            toolName: 'createDocument',
            input: { title: 'Hello' },
          },
        ]),
        terminateOnError: true,
      }),
    );

    expect(messages.at(-1)?.parts).toMatchObject([
      {
        type: 'tool-createDocument',
        toolCallId: 'tool-1',
        state: 'input-available',
        input: { title: 'Hello' },
      },
    ]);
  });

  it('should accept a hydrated partial static tool call without raw input', async () => {
    const message: UIMessage = {
      id: 'msg-123',
      role: 'assistant',
      parts: [
        {
          type: 'tool-createDocument',
          toolCallId: 'tool-1',
          state: 'input-streaming',
          input: { title: 'Hel' },
        },
      ],
    };

    const messages = await convertAsyncIterableToArray(
      readUIMessageStream({
        message,
        stream: createUIMessageStream([
          {
            type: 'tool-input-delta',
            toolCallId: 'tool-1',
            inputTextDelta: 'lo"}',
          },
          {
            type: 'tool-input-available',
            toolCallId: 'tool-1',
            toolName: 'createDocument',
            input: { title: 'Hello' },
          },
        ]),
        terminateOnError: true,
      }),
    );

    expect(messages.at(-1)?.parts).toMatchObject([
      {
        type: 'tool-createDocument',
        toolCallId: 'tool-1',
        state: 'input-available',
        input: { title: 'Hello' },
      },
    ]);
  });

  it('should return a ui message object stream for a basic input stream', async () => {
    const stream = createUIMessageStream([
      { type: 'start', messageId: 'msg-123' },
      { type: 'start-step' },
      { type: 'text-start', id: 'text-1' },
      { type: 'text-delta', id: 'text-1', delta: 'Hello, ' },
      { type: 'text-delta', id: 'text-1', delta: 'world!' },
      { type: 'text-end', id: 'text-1' },
      { type: 'finish-step' },
      { type: 'finish' },
    ]);

    const uiMessages = readUIMessageStream({ stream });

    expect(await convertAsyncIterableToArray(uiMessages))
      .toMatchInlineSnapshot(`
        [
          {
            "id": "msg-123",
            "metadata": undefined,
            "parts": [],
            "role": "assistant",
          },
          {
            "id": "msg-123",
            "metadata": undefined,
            "parts": [
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "streaming",
                "text": "",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
          {
            "id": "msg-123",
            "metadata": undefined,
            "parts": [
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "streaming",
                "text": "Hello, ",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
          {
            "id": "msg-123",
            "metadata": undefined,
            "parts": [
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "streaming",
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
          {
            "id": "msg-123",
            "metadata": undefined,
            "parts": [
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "done",
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
  });

  it('should preserve tool parts when tool call ids repeat across steps', async () => {
    const stream = createUIMessageStream([
      { type: 'start', messageId: 'msg-123' },
      { type: 'start-step' },
      {
        type: 'tool-input-available',
        toolCallId: 'call-0',
        toolName: 'recordStep',
        input: { step: 1 },
        providerMetadata: { openai: { itemId: 'fc-step-1' } },
      },
      {
        type: 'tool-output-available',
        toolCallId: 'call-0',
        output: { recorded: 1 },
      },
      { type: 'finish-step' },
      { type: 'start-step' },
      {
        type: 'tool-input-available',
        toolCallId: 'call-0',
        toolName: 'recordStep',
        input: { step: 2 },
        providerMetadata: { openai: { itemId: 'fc-step-2' } },
      },
      {
        type: 'tool-output-available',
        toolCallId: 'call-0',
        output: { recorded: 2 },
      },
      { type: 'finish-step' },
      { type: 'finish' },
    ]);

    const messages = await convertAsyncIterableToArray(
      readUIMessageStream({ stream }),
    );
    const toolParts = messages
      .at(-1)!
      .parts.filter(
        part => part.type.startsWith('tool-') || part.type === 'dynamic-tool',
      );

    expect(toolParts).toHaveLength(2);
    expect(toolParts).toMatchObject([
      {
        type: 'tool-recordStep',
        toolCallId: 'call-0',
        state: 'output-available',
        input: { step: 1 },
        output: { recorded: 1 },
        callProviderMetadata: { openai: { itemId: 'fc-step-1' } },
      },
      {
        type: 'tool-recordStep',
        toolCallId: 'call-0',
        state: 'output-available',
        input: { step: 2 },
        output: { recorded: 2 },
        callProviderMetadata: { openai: { itemId: 'fc-step-2' } },
      },
    ]);
  });

  it('should preserve independent snapshots without cloning accumulated text', async () => {
    type TestUIMessage = UIMessage<
      { nested: { value: string } },
      { test: { value: string } }
    >;

    const nestedMetadata = { value: 'metadata' };
    const nestedData = { value: 'data' };
    const message: TestUIMessage = {
      id: 'msg-123',
      role: 'assistant',
      metadata: { nested: nestedMetadata },
      parts: [{ type: 'data-test', data: nestedData }],
    };

    const snapshots = await convertAsyncIterableToArray(
      readUIMessageStream({
        message,
        stream: createUIMessageStream([
          { type: 'text-start', id: 'text-1' },
          { type: 'text-delta', id: 'text-1', delta: 'Hello' },
          { type: 'text-end', id: 'text-1' },
        ]),
      }),
    );

    expect(snapshots).toHaveLength(3);
    expect(snapshots[0]).not.toBe(snapshots[1]);
    expect(snapshots[0].parts).not.toBe(snapshots[1].parts);
    expect(snapshots[0].parts[0]).not.toBe(snapshots[1].parts[0]);
    expect(snapshots[0].metadata).not.toBe(snapshots[1].metadata);

    expect(snapshots[0].metadata?.nested).not.toBe(nestedMetadata);
    expect(snapshots[0].metadata?.nested).not.toBe(
      snapshots[1].metadata?.nested,
    );
    const firstDataPart = snapshots[0].parts[0];
    const secondDataPart = snapshots[1].parts[0];

    expect(firstDataPart).toMatchObject({
      type: 'data-test',
      data: { value: 'data' },
    });

    if (
      firstDataPart.type !== 'data-test' ||
      secondDataPart.type !== 'data-test'
    ) {
      throw new Error('Expected data-test parts');
    }

    expect(firstDataPart.data).not.toBe(nestedData);
    expect(firstDataPart.data).not.toBe(secondDataPart.data);

    expect(snapshots[0].parts[1]).toMatchObject({
      type: 'text',
      text: '',
      state: 'streaming',
    });
    expect(snapshots[1].parts[1]).toMatchObject({
      type: 'text',
      text: 'Hello',
      state: 'streaming',
    });
    expect(snapshots[2].parts[1]).toMatchObject({
      type: 'text',
      text: 'Hello',
      state: 'done',
    });
  });

  it('should exclude accumulated text from structured cloning when falling back to structuredClone', async () => {
    const originalStructuredClone = globalThis.structuredClone;
    let clonedTextLength = 0;
    const structuredCloneSpy = vi
      .spyOn(globalThis, 'structuredClone')
      .mockImplementation(value => {
        if (
          value != null &&
          typeof value === 'object' &&
          'parts' in value &&
          Array.isArray(value.parts)
        ) {
          for (const part of value.parts) {
            if (part.type === 'text' || part.type === 'reasoning') {
              clonedTextLength += part.text.length;
            }
          }
        }

        return originalStructuredClone(value);
      });

    try {
      const snapshots = await convertAsyncIterableToArray(
        readUIMessageStream({
          stream: createUIMessageStream([
            // a Date is not plain JSON and forces the structuredClone fallback
            { type: 'start', messageMetadata: { createdAt: new Date(0) } },
            { type: 'text-start', id: 'text-1' },
            ...Array.from({ length: 10 }, () => ({
              type: 'text-delta' as const,
              id: 'text-1',
              delta: 'x'.repeat(100),
            })),
            { type: 'text-end', id: 'text-1' },
          ]),
        }),
      );

      expect(snapshots.at(-1)?.parts[0]).toMatchObject({
        type: 'text',
        text: 'x'.repeat(1000),
        state: 'done',
      });
      expect(structuredCloneSpy).toHaveBeenCalled();
      expect(clonedTextLength).toBe(0);
    } finally {
      structuredCloneSpy.mockRestore();
    }
  });

  it('should isolate nested snapshot values from other snapshots and inputs', async () => {
    type TestMetadata = Array<{ value: string }> & {
      custom?: { value: string };
    };
    type TestUIMessage = UIMessage<TestMetadata, { test: { value: string } }>;

    const metadata: TestMetadata = [];
    metadata.length = 2;
    metadata[1] = { value: 'metadata' };
    metadata.custom = { value: 'custom' };

    const seedData = { value: 'seed' };
    const chunkData = { value: 'chunk' };
    const message: TestUIMessage = {
      id: 'msg-123',
      role: 'assistant',
      metadata,
      parts: [{ type: 'data-test', data: seedData }],
    };

    const snapshots = await convertAsyncIterableToArray(
      readUIMessageStream({
        message,
        stream: createUIMessageStream([
          { type: 'data-test', data: chunkData },
          { type: 'text-start', id: 'text-1' },
        ]),
      }),
    );

    const firstMetadata = snapshots[0].metadata!;
    const firstSeedPart = snapshots[0].parts[0];
    const firstChunkPart = snapshots[0].parts[1];

    if (
      firstSeedPart.type !== 'data-test' ||
      firstChunkPart.type !== 'data-test'
    ) {
      throw new Error('Expected data-test parts');
    }

    const firstSeedData = firstSeedPart.data;
    const firstChunkData = firstChunkPart.data;

    firstMetadata[1].value = 'changed';
    firstMetadata.custom!.value = 'changed';
    firstSeedData.value = 'changed';
    firstChunkData.value = 'changed';

    expect(0 in firstMetadata).toBe(false);
    expect(0 in snapshots[1].metadata!).toBe(false);
    expect(snapshots[1].metadata).toMatchObject({
      1: { value: 'metadata' },
      custom: { value: 'custom' },
    });
    expect(snapshots[1].parts[0]).toMatchObject({
      data: { value: 'seed' },
    });
    expect(snapshots[1].parts[1]).toMatchObject({
      data: { value: 'chunk' },
    });
    expect(metadata).toMatchObject({
      1: { value: 'metadata' },
      custom: { value: 'custom' },
    });
    expect(seedData).toEqual({ value: 'seed' });
    expect(chunkData).toEqual({ value: 'chunk' });
  });

  it('should clone plain snapshots without structuredClone', async () => {
    const structuredCloneSpy = vi.spyOn(globalThis, 'structuredClone');
    const shared = { value: 'shared' };

    try {
      const snapshots = await convertAsyncIterableToArray(
        readUIMessageStream({
          stream: createUIMessageStream([
            { type: 'start', messageMetadata: { a: shared, b: shared } },
            { type: 'data-test', data: { list: [1, { nested: true }] } },
            { type: 'text-start', id: 'text-1' },
            { type: 'text-delta', id: 'text-1', delta: 'Hello' },
            { type: 'text-end', id: 'text-1' },
          ]),
        }),
      );

      expect(structuredCloneSpy).not.toHaveBeenCalled();

      const metadata = snapshots[0].metadata as Record<string, unknown>;
      expect(metadata.a).toEqual(shared);
      expect(metadata.a).not.toBe(shared);
      expect(metadata.a).toBe(metadata.b);
      expect(snapshots[1].parts[0]).not.toBe(snapshots[2].parts[0]);
      expect(snapshots.at(-1)?.parts).toEqual([
        { type: 'data-test', data: { list: [1, { nested: true }] } },
        { type: 'text', text: 'Hello', state: 'done' },
      ]);
    } finally {
      structuredCloneSpy.mockRestore();
    }
  });

  it('should fall back to structuredClone semantics for non-plain values', async () => {
    const createdAt = new Date(0);
    const tags = new Map([['key', 'value']]);

    const snapshots = await convertAsyncIterableToArray(
      readUIMessageStream({
        stream: createUIMessageStream([
          { type: 'start', messageMetadata: { createdAt, tags } },
          { type: 'text-start', id: 'text-1' },
        ]),
      }),
    );

    const metadata = snapshots[1].metadata as {
      createdAt: Date;
      tags: Map<string, string>;
    };

    expect(metadata.createdAt).toBeInstanceOf(Date);
    expect(metadata.createdAt).not.toBe(createdAt);
    expect(metadata.createdAt.getTime()).toBe(0);
    expect(metadata.tags).toBeInstanceOf(Map);
    expect(metadata.tags).not.toBe(tags);
    expect(metadata.tags.get('key')).toBe('value');
  });

  it('should throw an error when encountering an error UI stream part', async () => {
    const stream = createUIMessageStream([
      { type: 'start', messageId: 'msg-123' },
      { type: 'text-start', id: 'text-1' },
      { type: 'text-delta', id: 'text-1', delta: 'Hello' },
      { type: 'error', errorText: 'Test error message' },
    ]);

    const uiMessages = readUIMessageStream({
      stream,
      terminateOnError: true,
    });

    await expect(convertAsyncIterableToArray(uiMessages)).rejects.toThrow(
      'Test error message',
    );
  });

  it('should cancel the input stream when iteration exits early', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: 'start', messageId: 'msg-123' });
        controller.enqueue({ type: 'text-start', id: 'text-1' });
        controller.enqueue({
          type: 'text-delta',
          id: 'text-1',
          delta: 'Hello',
        });
      },
      cancel,
    });

    for await (const message of readUIMessageStream({ stream })) {
      if (
        message.parts.some(part => part.type === 'text' && part.text.length > 0)
      ) {
        break;
      }
    }

    await vi.waitFor(() => {
      expect(cancel).toHaveBeenCalledOnce();
    });
  });

  it('should cancel the input stream when its reader is cancelled', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: 'start', messageId: 'msg-123' });
        controller.enqueue({ type: 'text-start', id: 'text-1' });
        controller.enqueue({
          type: 'text-delta',
          id: 'text-1',
          delta: 'Hello',
        });
      },
      cancel,
    });
    const reader = readUIMessageStream({ stream }).getReader();

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (
          done ||
          value.parts.some(part => part.type === 'text' && part.text.length > 0)
        ) {
          break;
        }
      }

      await reader.cancel();
    } finally {
      reader.releaseLock();
    }

    await vi.waitFor(() => {
      expect(cancel).toHaveBeenCalledOnce();
    });
  });
});
