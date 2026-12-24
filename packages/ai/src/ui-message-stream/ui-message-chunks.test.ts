import { TypeValidationError } from '@ai-sdk/provider';
import { parseJsonEventStream, validateTypes } from '@ai-sdk/provider-utils';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { ZodError } from 'zod/v4';
import { uiMessageChunkSchema, type UIMessageChunk } from './ui-message-chunks';

function createEventStream(value: unknown): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(value)}\n\n`));
      controller.close();
    },
  });
}

describe('uiMessageChunkSchema', () => {
  it('returns a promise with a classic Zod error for an invalid chunk', async () => {
    const validation = uiMessageChunkSchema().validate!({ type: 'text-start' });

    await expect(validation).resolves.toMatchObject({
      success: false,
      error: expect.any(ZodError),
    });
  });

  it('accepts interrupted finish chunks over SSE', async () => {
    const chunk = { type: 'finish', finishReason: 'interrupted' };

    expect(
      await convertReadableStreamToArray(
        parseJsonEventStream({
          stream: createEventStream(chunk),
          schema: uiMessageChunkSchema,
        }),
      ),
    ).toEqual([{ success: true, value: chunk, rawValue: chunk }]);
  });

  it('rejects a non-string filename on a file chunk', async () => {
    await expect(
      validateTypes({
        schema: uiMessageChunkSchema,
        value: {
          type: 'file',
          url: 'https://example.com/a.pdf',
          mediaType: 'application/pdf',
          filename: 42,
        },
      }),
    ).rejects.toBeInstanceOf(TypeValidationError);
  });

  it('returns UI message chunks', async () => {
    const chunk = await validateTypes({
      schema: uiMessageChunkSchema,
      value: {
        type: 'text-delta',
        delta: 'Hello, world!',
        id: '123',
      },
    });

    expectTypeOf(chunk).toEqualTypeOf<UIMessageChunk>();
  });

  it('accepts reset-step chunks', async () => {
    await expect(
      validateTypes({
        schema: uiMessageChunkSchema,
        value: { type: 'reset-step' },
      }),
    ).resolves.toEqual({ type: 'reset-step' });
  });

  it('accepts steering message chunks over SSE', async () => {
    const chunk = {
      type: 'steering-message',
      id: 'steer-1',
      parts: [
        { type: 'text', text: 'I meant Paris, Texas.' },
        {
          type: 'file',
          mediaType: 'image/png',
          url: 'https://example.com/map.png',
        },
      ],
    };

    expect(
      await convertReadableStreamToArray(
        parseJsonEventStream({
          stream: createEventStream(chunk),
          schema: uiMessageChunkSchema,
        }),
      ),
    ).toEqual([{ success: true, value: chunk, rawValue: chunk }]);
  });

  it('accepts known chunks with fields added by newer servers', async () => {
    const chunk = {
      type: 'tool-output-available',
      toolCallId: 'call-123',
      output: { ok: true },
      optionalFieldFromNewerServer: {
        addedIn: 'future-ai-sdk-version',
      },
    };

    expect(
      await convertReadableStreamToArray(
        parseJsonEventStream({
          stream: createEventStream(chunk),
          schema: uiMessageChunkSchema,
        }),
      ),
    ).toMatchInlineSnapshot(`
      [
        {
          "rawValue": {
            "optionalFieldFromNewerServer": {
              "addedIn": "future-ai-sdk-version",
            },
            "output": {
              "ok": true,
            },
            "toolCallId": "call-123",
            "type": "tool-output-available",
          },
          "success": true,
          "value": {
            "optionalFieldFromNewerServer": {
              "addedIn": "future-ai-sdk-version",
            },
            "output": {
              "ok": true,
            },
            "toolCallId": "call-123",
            "type": "tool-output-available",
          },
        },
      ]
    `);
  });

  it('rejects chunk types unknown to the client', async () => {
    await expect(
      validateTypes({
        schema: uiMessageChunkSchema,
        value: {
          type: 'future-control-chunk',
        },
      }),
    ).rejects.toBeInstanceOf(TypeValidationError);
  });

  it('validates providerMetadata, toolMetadata, and citations chunks', async () => {
    const textEndChunk = {
      type: 'text-end' as const,
      id: 'txt-1',
      providerMetadata: {
        openai: { nested: [1, 'two', null, true], score: 0.5 },
      },
      citations: [
        {
          source: {
            type: 'source' as const,
            sourceType: 'url' as const,
            id: 'src-1',
            url: 'https://example.com',
            title: 'Example',
            providerMetadata: { openai: { rank: 1 } },
          },
          startIndex: 0,
          endIndex: 5,
          citedText: 'hello',
        },
      ],
    };

    await expect(
      validateTypes({
        schema: uiMessageChunkSchema,
        value: textEndChunk,
      }),
    ).resolves.toEqual(textEndChunk);

    const toolChunk = {
      type: 'tool-input-available' as const,
      toolCallId: 'call-1',
      toolName: 'search',
      input: { q: 'weather' },
      toolMetadata: { source: 'mcp', tags: ['a', 'b'] },
      providerMetadata: { anthropic: { cache: true } },
    };

    await expect(
      validateTypes({
        schema: uiMessageChunkSchema,
        value: toolChunk,
      }),
    ).resolves.toEqual(toolChunk);
  });

  it('rejects non-JSON values in providerMetadata and toolMetadata', async () => {
    await expect(
      validateTypes({
        schema: uiMessageChunkSchema,
        value: {
          type: 'text-start',
          id: 'txt-1',
          providerMetadata: {
            openai: { bad: Number.NaN },
          },
        },
      }),
    ).rejects.toBeInstanceOf(TypeValidationError);

    await expect(
      validateTypes({
        schema: uiMessageChunkSchema,
        value: {
          type: 'tool-input-available',
          toolCallId: 'call-1',
          toolName: 'search',
          input: {},
          toolMetadata: { bad: () => {} },
        },
      }),
    ).rejects.toBeInstanceOf(TypeValidationError);
  });
});
