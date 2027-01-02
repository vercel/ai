import { TypeValidationError } from '@ai-sdk/provider';
import { tool } from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type {
  InferUITool,
  TextUIPart,
  ToolUIPart,
  UIMessage,
} from './ui-messages';
import {
  safeValidateUIMessages,
  validateUIMessages,
  validateUIMessagesForAgent,
} from './validate-ui-messages';
import {
  afterEach,
  beforeEach,
  describe,
  it,
  expect,
  expectTypeOf,
  vi,
} from 'vitest';

describe('validateUIMessages', () => {
  beforeEach(() => {
    globalThis.AI_SDK_LOG_WARNINGS = false;
  });

  afterEach(() => {
    delete globalThis.AI_SDK_LOG_WARNINGS;
  });

  describe('parameter validation', () => {
    it.each([
      {},
      { type: 'unknown' },
      { type: 'text' },
      {
        type: 'dynamic-tool',
        toolName: 'foo',
        toolCallId: '1',
        state: 'input-available',
        input: {},
      },
      {
        type: 'tool-foo',
        toolCallId: '1',
        state: 'input-available',
        input: {},
      },
    ])(
      'should avoid union fan-out for malformed metadata in %j',
      async part => {
        const callProviderMetadata = Object.fromEntries(
          Array.from({ length: 100 }, (_, index) => [`key${index}`, 1]),
        );
        const result = await safeValidateUIMessages({
          messages: [
            {
              id: '1',
              role: 'user',
              parts: [{ ...part, callProviderMetadata }],
            },
          ],
        });

        expect(result.success).toBe(false);
        if (result.success) throw new Error('Expected validation failure');
        expect(TypeValidationError.isInstance(result.error)).toBe(true);
        expect(result.error.message.length).toBeLessThan(40_000);
      },
    );

    it.each([
      [
        'parts',
        [{ id: '1', role: 'user', parts: Array(100).fill({}) }],
        [0, 'parts', 0, 'type'],
      ],
      [
        'messages',
        Array(100).fill({ id: '1', role: 'user', parts: [{}] }),
        [0, 'parts', 0, 'type'],
      ],
      [
        'steering parts',
        [
          {
            id: '1',
            role: 'assistant',
            parts: [
              { type: 'steering-message', id: '2', parts: Array(100).fill({}) },
            ],
          },
        ],
        [0, 'parts', 0, 'parts', 0, 'type'],
      ],
    ])(
      'should stop accumulating structural errors across invalid %s',
      async (_, messages, expectedPath) => {
        const result = await safeValidateUIMessages({ messages });

        expect(result.success).toBe(false);
        if (result.success) throw new Error('Expected validation failure');
        expect(TypeValidationError.isInstance(result.error)).toBe(true);
        expect(result.error.message.length).toBeLessThan(40_000);
        expect((result.error.cause as z.ZodError).issues).toHaveLength(1);
        expect((result.error.cause as z.ZodError).issues[0].path).toEqual(
          expectedPath,
        );
      },
    );

    it.each(['runningToolResults', 'lateToolCallIds'])(
      'stops at the first invalid %s entry',
      async field => {
        const result = await safeValidateUIMessages({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [{ type: 'step-start', [field]: Array(100).fill(null) }],
            },
          ],
        });
        if (result.success) throw new Error('Expected validation failure');
        expect((result.error.cause as z.ZodError).issues).toMatchObject([
          { path: [0, 'parts', 0, field, 0] },
        ]);
      },
    );

    it('should preserve the index of the first invalid part', async () => {
      const result = await safeValidateUIMessages({
        messages: [
          {
            id: '1',
            role: 'user',
            parts: [{ type: 'text', text: 'hello' }, {}],
          },
        ],
      });

      expect(result.success).toBe(false);
      if (result.success) throw new Error('Expected validation failure');
      expect((result.error.cause as z.ZodError).issues[0].path).toEqual([
        0,
        'parts',
        1,
        'type',
      ]);
    });

    it('should not validate parts after the first invalid part', async () => {
      const readType = vi.fn(() => 'text');
      const messages = [
        {
          id: '1',
          role: 'user',
          parts: [
            {},
            {
              get type() {
                return readType();
              },
              text: 'hello',
            },
          ],
        },
      ];

      const result = await safeValidateUIMessages({ messages });

      expect(result.success).toBe(false);
      // TypeValidationError serializes the input once, but validation must not
      // read the later part for each alternative of the part union.
      expect(readType).toHaveBeenCalledTimes(1);
    });

    it('should continue to accept large valid part arrays', async () => {
      const messages = [
        {
          id: '1',
          role: 'user',
          parts: Array(2500).fill({ type: 'text', text: 'hello' }),
        },
      ];

      expect(await validateUIMessages({ messages })).toEqual(messages);
    });

    it('should throw InvalidArgumentError when messages parameter is null', async () => {
      await expect(
        validateUIMessages({
          messages: null,
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_InvalidArgumentError: Invalid argument for parameter messages: messages parameter must be provided]
      `);
    });

    it('should throw InvalidArgumentError when messages parameter is undefined', async () => {
      await expect(
        validateUIMessages({
          messages: undefined,
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_InvalidArgumentError: Invalid argument for parameter messages: messages parameter must be provided]
      `);
    });

    it('should throw TypeValidationError when messages array is empty', async () => {
      await expect(
        validateUIMessages({
          messages: [],
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed: Value: [].
        Error message: [
          {
            "origin": "array",
            "code": "too_small",
            "minimum": 1,
            "inclusive": true,
            "path": [],
            "message": "Messages array must not be empty"
          }
        ]]
      `);
    });

    it('should throw TypeValidationError when message has empty parts array', async () => {
      await expect(
        validateUIMessages({
          messages: [
            {
              id: '1',
              role: 'user',
              parts: [],
            },
          ],
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed: Value: [{"id":"1","role":"user","parts":[]}].
        Error message: [
          {
            "origin": "array",
            "code": "too_small",
            "minimum": 1,
            "inclusive": true,
            "path": [
              0,
              "parts"
            ],
            "message": "Message must contain at least one part"
          }
        ]]
      `);
    });

    it('should validate chat ending with assistant message with empty parts array', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'user',
            parts: [{ type: 'text', text: 'Hello' }],
          },
          {
            id: '2',
            role: 'assistant',
            parts: [],
          },
        ],
      });

      expect(messages).toEqual([
        {
          id: '1',
          role: 'user',
          parts: [{ type: 'text', text: 'Hello' }],
        },
        {
          id: '2',
          role: 'assistant',
          parts: [],
        },
      ]);
    });
  });

  describe('metadata', () => {
    it('should validate a user message with metadata when no metadata schema is provided', async () => {
      type TestMessage = UIMessage<{ foo: string }>;

      const messages = await validateUIMessages<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'user',
            metadata: {
              foo: 'bar',
            },
            parts: [{ type: 'text', text: 'Hello, world!' }],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<TestMessage>>();

      expect(messages).toMatchInlineSnapshot(`
          [
            {
              "id": "1",
              "metadata": {
                "foo": "bar",
              },
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ]
        `);
    });

    it('should validate a user message with metadata', async () => {
      type TestMessage = UIMessage<{ foo: string }>;

      const messages = await validateUIMessages<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'user',
            metadata: {
              foo: 'bar',
            },
            parts: [{ type: 'text', text: 'Hello, world!' }],
          },
        ],
        metadataSchema: z.object({
          foo: z.string(),
        }),
      });

      expectTypeOf(messages).toEqualTypeOf<Array<TestMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "metadata": {
              "foo": "bar",
            },
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ]
      `);
    });

    it('should return parsed metadata', async () => {
      type TestMessage = UIMessage<{ attempts: number; label: string }>;
      const input = [
        {
          id: '1',
          role: 'user',
          metadata: { label: 'ready' },
          parts: [{ type: 'text', text: 'Hello, world!' }],
        },
      ];

      const messages = await validateUIMessages<TestMessage>({
        messages: input,
        metadataSchema: z.object({
          attempts: z.number().default(0),
          label: z.string().transform(async value => value.toUpperCase()),
        }),
      });

      expect(messages[0].metadata).toEqual({
        attempts: 0,
        label: 'READY',
      });
      expect(input[0].metadata).toEqual({ label: 'ready' });
    });

    it('should throw type validation error when metadata is invalid ', async () => {
      await expect(
        validateUIMessages<UIMessage<{ foo: string }>>({
          messages: [
            {
              id: '1',
              role: 'user',
              metadata: { foo: 123 },
              parts: [{ type: 'text', text: 'Hello, world!' }],
            },
          ],
          metadataSchema: z.object({
            foo: z.string(),
          }),
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed for messages[0].metadata (id: "1"): Value: {"foo":123}.
        Error message: [
          {
            "expected": "string",
            "code": "invalid_type",
            "path": [
              "foo"
            ],
            "message": "Invalid input: expected string, received number"
          }
        ]]
      `);
    });

    it('should validate text part with provider metadata', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'user',
            parts: [
              {
                type: 'text',
                text: 'Hello, world!',
                providerMetadata: {
                  someProvider: {
                    custom: 'metadata',
                  },
                },
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "providerMetadata": {
                  "someProvider": {
                    "custom": "metadata",
                  },
                },
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ]
      `);
    });
  });

  describe('text parts', () => {
    it('should validate a user message with a text part', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'user',
            parts: [{ type: 'text', text: 'Hello, world!' }],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ]
      `);
    });
  });

  describe('custom parts', () => {
    it('should validate an assistant message with a custom part', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'custom',
                kind: 'test-provider.compaction',
                providerMetadata: {
                  openai: { itemId: 'cmp_123' },
                },
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "kind": "test-provider.compaction",
                "providerMetadata": {
                  "openai": {
                    "itemId": "cmp_123",
                  },
                },
                "type": "custom",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate an assistant message with a custom part without providerMetadata', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [{ type: 'custom', kind: 'openai.compaction' }],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "kind": "openai.compaction",
                "type": "custom",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });
  });

  describe('reasoning parts', () => {
    it('should validate an assistant message with a reasoning part', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'reasoning',
                id: 'reasoning-1',
                text: 'Hello, world!',
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "id": "reasoning-1",
                "text": "Hello, world!",
                "type": "reasoning",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });
  });

  describe('source url parts', () => {
    it('should validate an assistant message with a source url part', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'source-url',
                sourceId: '1',
                url: 'https://example.com',
                title: 'Example',
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "sourceId": "1",
                "title": "Example",
                "type": "source-url",
                "url": "https://example.com",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });
  });

  describe('source document parts', () => {
    it('should validate an assistant message with a source document part', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'source-document',
                sourceId: '1',
                mediaType: 'text/plain',
                title: 'Example',
                filename: 'example.txt',
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "filename": "example.txt",
                "mediaType": "text/plain",
                "sourceId": "1",
                "title": "Example",
                "type": "source-document",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });
  });

  describe('steering message parts', () => {
    it('should validate an assistant message with a steering message part', async () => {
      const message: UIMessage = {
        id: '1',
        role: 'assistant',
        parts: [
          {
            type: 'steering-message',
            id: 'steer-1',
            parts: [
              { type: 'text', text: 'I meant Paris, Texas.' },
              {
                type: 'file',
                mediaType: 'application/pdf',
                url: '',
                providerReference: { openai: 'file-1' },
              },
            ],
          },
          { type: 'step-start' },
        ],
      };

      expect(await validateUIMessages({ messages: [message] })).toEqual([
        message,
      ]);
    });

    it('should reject a steering message part without an id', async () => {
      const result = await safeValidateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'steering-message',
                parts: [{ type: 'text', text: 'I meant Paris, Texas.' }],
              },
            ],
          },
        ],
      });

      expect(result.success).toBe(false);
    });
  });

  describe('file parts', () => {
    it('should validate an assistant message with a file part', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'file',
                mediaType: 'text/plain',
                url: 'https://example.com',
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "mediaType": "text/plain",
                "type": "file",
                "url": "https://example.com",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should preserve provider references on file parts', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'user',
            parts: [
              {
                type: 'file',
                mediaType: 'text/csv',
                filename: 'sample.csv',
                url: 'data:text/csv;base64,bW9udGgscmV2ZW51ZQ==',
                providerReference: {
                  anthropic: 'file_abc123',
                },
                providerMetadata: {
                  anthropic: {
                    containerUpload: true,
                  },
                },
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "filename": "sample.csv",
                "mediaType": "text/csv",
                "providerMetadata": {
                  "anthropic": {
                    "containerUpload": true,
                  },
                },
                "providerReference": {
                  "anthropic": "file_abc123",
                },
                "type": "file",
                "url": "data:text/csv;base64,bW9udGgscmV2ZW51ZQ==",
              },
            ],
            "role": "user",
          },
        ]
      `);
    });
  });

  describe('step start parts', () => {
    it('should validate an assistant message with a step start part', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [{ type: 'step-start' }],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "type": "step-start",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });
  });

  describe('data parts', () => {
    it('should validate an assistant message with two data parts', async () => {
      type TestMessage = UIMessage<
        never,
        {
          foo: { foo: string };
          bar: { bar: number };
        },
        never
      >;

      const messages = await validateUIMessages<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              { type: 'data-foo', data: { foo: 'bar' } },
              { type: 'data-bar', data: { bar: 123 } },
            ],
          },
        ],
        dataSchemas: {
          foo: z.object({ foo: z.string() }),
          bar: z.object({ bar: z.number() }),
        },
      });

      expectTypeOf(messages).toEqualTypeOf<Array<TestMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "data": {
                  "foo": "bar",
                },
                "type": "data-foo",
              },
              {
                "data": {
                  "bar": 123,
                },
                "type": "data-bar",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should return parsed data', async () => {
      type TestMessage = UIMessage<never, { counter: { count: number } }>;

      const messages = await validateUIMessages<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [{ type: 'data-counter', data: { count: '12' } }],
          },
        ],
        dataSchemas: {
          counter: z.object({ count: z.coerce.number() }),
        },
      });

      const part = messages[0].parts[0];
      expect(part.type).toBe('data-counter');
      if (part.type === 'data-counter') {
        expect(part.data).toEqual({ count: 12 });
        expect(part.data.count.toFixed(0)).toBe('12');
      }
    });

    it('should throw type validation error when data is invalid', async () => {
      await expect(
        validateUIMessages<UIMessage<never, { foo: { foo: string } }>>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [{ type: 'data-foo', data: { foo: 123 } }],
            },
          ],
          dataSchemas: {
            foo: z.object({ foo: z.string() }),
          },
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed for messages[0].parts[0].data (foo): Value: {"foo":123}.
        Error message: [
          {
            "expected": "string",
            "code": "invalid_type",
            "path": [
              "foo"
            ],
            "message": "Invalid input: expected string, received number"
          }
        ]]
      `);
    });

    it('should throw type validation error when there is no data schema for a data part', async () => {
      await expect(
        validateUIMessages<UIMessage<never, { foo: { foo: string } }>>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [{ type: 'data-bar', data: { foo: 'bar' } }],
            },
          ],
          dataSchemas: {
            foo: z.object({ foo: z.string() }),
          },
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed for messages[0].parts[0].data (bar): Value: {"foo":"bar"}.
        Error message: No data schema found for data part bar]
      `);
    });
  });

  describe('dynamic tool parts', () => {
    it('should preserve titles on static and dynamic tool parts in every state', async () => {
      const stateDetails = {
        'input-streaming': { input: { value: 'test' } },
        'input-available': { input: { value: 'test' } },
        'approval-requested': {
          input: { value: 'test' },
          approval: { id: 'approval-requested' },
        },
        'approval-responded': {
          input: { value: 'test' },
          approval: { id: 'approval-responded', approved: true },
        },
        'output-available': {
          input: { value: 'test' },
          output: { result: 'success' },
        },
        'output-error': {
          input: { value: 'test' },
          errorText: 'Tool execution failed',
        },
        'output-denied': {
          input: { value: 'test' },
          approval: { id: 'output-denied', approved: false },
        },
      };
      const parts = Object.entries(stateDetails).flatMap(([state, details]) => [
        {
          type: 'tool-foo',
          toolCallId: `static-${state}`,
          title: 'Example tool',
          state,
          ...details,
        },
        {
          type: 'dynamic-tool',
          toolName: 'foo',
          toolCallId: `dynamic-${state}`,
          title: 'Example tool',
          state,
          ...details,
        },
      ]);

      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts,
          },
        ],
      });

      expect(messages[0].parts).toEqual(parts);
    });

    it('should validate an assistant message with a dynamic tool part in input-streaming state', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'dynamic-tool',
                toolName: 'foo',
                toolCallId: '1',
                state: 'input-streaming',
                input: { foo: 'bar' },
                rawInput: '{"foo":"bar',
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "input": {
                  "foo": "bar",
                },
                "rawInput": "{"foo":"bar",
                "state": "input-streaming",
                "toolCallId": "1",
                "toolName": "foo",
                "type": "dynamic-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate an assistant message with a dynamic tool part in input-available state', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'dynamic-tool',
                toolName: 'foo',
                toolCallId: '1',
                state: 'input-available',
                input: { foo: 'bar' },
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "input": {
                  "foo": "bar",
                },
                "state": "input-available",
                "toolCallId": "1",
                "toolName": "foo",
                "type": "dynamic-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate an assistant message with a dynamic tool part in output-available state', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'dynamic-tool',
                toolName: 'foo',
                toolCallId: '1',
                state: 'output-available',
                input: { foo: 'bar' },
                output: { result: 'success' },
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "input": {
                  "foo": "bar",
                },
                "output": {
                  "result": "success",
                },
                "state": "output-available",
                "toolCallId": "1",
                "toolName": "foo",
                "type": "dynamic-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate an assistant message with a dynamic tool part in output-error state', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'dynamic-tool',
                toolName: 'foo',
                toolCallId: '1',
                state: 'output-error',
                input: { foo: 'bar' },
                errorText: 'Tool execution failed',
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "errorText": "Tool execution failed",
                "input": {
                  "foo": "bar",
                },
                "state": "output-error",
                "toolCallId": "1",
                "toolName": "foo",
                "type": "dynamic-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate a dynamic tool part in output-error state when input key is absent', async () => {
      const warningLogger = vi.fn();
      globalThis.AI_SDK_LOG_WARNINGS = warningLogger;

      const messages = [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'dynamic-tool',
              toolName: 'foo',
              toolCallId: '1',
              state: 'output-error',
              rawInput: { foo: 'bar' },
              errorText: 'Tool execution failed',
            },
          ],
        },
      ];

      const result = await validateUIMessages({ messages });

      expectTypeOf(result).toEqualTypeOf<Array<UIMessage>>();
      expect(result).toEqual(messages);
      expect(warningLogger).toHaveBeenCalledOnce();
      expect(warningLogger).toHaveBeenCalledWith({
        warnings: [
          {
            type: 'deprecated',
            setting: 'rawInput in output-error UI message parts',
            message:
              'Use the "input" field instead. The "rawInput" field will be removed in the next major version.',
          },
        ],
      });
    });

    it('should validate a dynamic tool part when the tool is registered and the input is invalid', async () => {
      await expect(
        validateUIMessages({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'dynamic-tool',
                  toolName: 'foo',
                  toolCallId: '1',
                  state: 'input-available',
                  input: { foo: 123 },
                },
              ],
            },
          ],
          tools: {
            foo: {
              inputSchema: z.object({ foo: z.string() }),
              outputSchema: z.object({ result: z.string() }),
            },
          },
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed for messages[0].parts[0].input (foo, id: "1"): Value: {"foo":123}.
        Error message: [
          {
            "expected": "string",
            "code": "invalid_type",
            "path": [
              "foo"
            ],
            "message": "Invalid input: expected string, received number"
          }
        ]]
      `);
    });

    it('should skip schema validation for a dynamic tool part that is not registered', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'dynamic-tool',
                toolName: 'unknown-tool',
                toolCallId: '1',
                state: 'input-available',
                input: { anything: 'goes' },
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();
      expect(messages[0].parts[0]).toMatchInlineSnapshot(`
        {
          "input": {
            "anything": "goes",
          },
          "state": "input-available",
          "toolCallId": "1",
          "toolName": "unknown-tool",
          "type": "dynamic-tool",
        }
      `);
    });

    it('should validate a registered dynamic tool output in output-available state', async () => {
      await expect(
        validateUIMessages({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'dynamic-tool',
                  toolName: 'foo',
                  toolCallId: '1',
                  state: 'output-available',
                  input: { foo: 'bar' },
                  output: { result: 123 },
                },
              ],
            },
          ],
          tools: {
            foo: {
              inputSchema: z.object({ foo: z.string() }),
              outputSchema: z.object({ result: z.string() }),
            },
          },
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed for messages[0].parts[0].output (foo, id: "1"): Value: {"result":123}.
        Error message: [
          {
            "expected": "string",
            "code": "invalid_type",
            "path": [
              "result"
            ],
            "message": "Invalid input: expected string, received number"
          }
        ]]
      `);
    });
  });

  describe('tool parts', () => {
    const testTool = {
      name: 'foo',
      inputSchema: z.object({ foo: z.string() }),
      outputSchema: z.object({ result: z.string() }),
    };

    type TestMessage = UIMessage<
      never,
      never,
      { foo: InferUITool<typeof testTool> }
    >;

    it('should validate an assistant message with a tool part in input-streaming state', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'input-streaming',
                input: { foo: 'bar' },
                providerExecuted: true,
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "input": {
                  "foo": "bar",
                },
                "providerExecuted": true,
                "state": "input-streaming",
                "toolCallId": "1",
                "type": "tool-foo",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate an assistant message with a tool part in input-available state', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'input-available',
                input: { foo: 'bar' },
                providerExecuted: true,
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "input": {
                  "foo": "bar",
                },
                "providerExecuted": true,
                "state": "input-available",
                "toolCallId": "1",
                "type": "tool-foo",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate an assistant message with a tool part in output-available state', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'output-available',
                input: { foo: 'bar' },
                output: { result: 'success' },
                providerExecuted: true,
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "input": {
                  "foo": "bar",
                },
                "output": {
                  "result": "success",
                },
                "providerExecuted": true,
                "state": "output-available",
                "toolCallId": "1",
                "type": "tool-foo",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate an assistant message with a tool part in output-error state', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'output-error',
                input: { foo: 'bar' },
                errorText: 'Tool execution failed',
                providerExecuted: true,
              },
            ],
          },
        ],
      });

      expectTypeOf(messages).toEqualTypeOf<Array<UIMessage>>();

      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "errorText": "Tool execution failed",
                "input": {
                  "foo": "bar",
                },
                "providerExecuted": true,
                "state": "output-error",
                "toolCallId": "1",
                "type": "tool-foo",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate tool input when state is input-available', async () => {
      const messages = await validateUIMessages<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'input-available',
                input: { foo: 'bar' },
                providerExecuted: true,
              },
            ],
          },
        ],
        tools: {
          foo: testTool,
        },
      });

      expectTypeOf(messages).toEqualTypeOf<Array<TestMessage>>();
      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "input": {
                  "foo": "bar",
                },
                "providerExecuted": true,
                "state": "input-available",
                "toolCallId": "1",
                "type": "tool-foo",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate tool input when state is output-available', async () => {
      await expect(
        validateUIMessages<TestMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-foo',
                  toolCallId: '1',
                  state: 'output-available',
                  input: { foo: 123 } as unknown as { foo: string },
                  output: { result: 'success' },
                },
              ],
            },
          ],
          tools: {
            foo: testTool,
          },
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed for messages[0].parts[0].input (foo, id: "1"): Value: {"foo":123}.
        Error message: [
          {
            "expected": "string",
            "code": "invalid_type",
            "path": [
              "foo"
            ],
            "message": "Invalid input: expected string, received number"
          }
        ]]
      `);
    });

    describe.each([
      'approval-requested',
      'approval-responded',
      'output-available',
      'output-denied',
      'output-error',
    ] as const)('transformed approval input in %s state', state => {
      const tools = {
        count: {
          inputSchema: z.object({ count: z.string().transform(Number) }),
        },
      };

      function createMessages(input: unknown) {
        return [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-count',
                toolCallId: '1',
                state,
                input,
                ...(state === 'output-available' ? { output: 'ok' } : {}),
                ...(state === 'output-error' ? { errorText: 'failed' } : {}),
                approval: {
                  id: 'approval-1',
                  inputSchemaInput: { count: '3' },
                  ...(state === 'approval-requested'
                    ? {}
                    : { approved: state !== 'output-denied' }),
                },
              },
            ],
          },
        ];
      }

      it('should preserve input matching the reconstructed schema output', async () => {
        const messages = createMessages({ count: 3 });

        expect(await validateUIMessages({ messages, tools })).toEqual(messages);
      });

      it.each([{ count: 4 }, { count: 'not-a-number' }])(
        'should not expose mismatched input %j as a validated static tool part',
        async input => {
          const messages = createMessages(input);

          if (state === 'output-error') {
            const result = await validateUIMessages({ messages, tools });
            expect(result[0].parts[0]).toMatchObject({
              type: 'dynamic-tool',
              toolName: 'count',
              input,
            });
          } else {
            await expect(
              validateUIMessages({ messages, tools }),
            ).rejects.toThrow(/does not match the output reconstructed/);
          }

          expect(messages[0].parts[0].input).toEqual(input);
        },
      );
    });

    it('should validate tool input when state is approval-requested', async () => {
      await expect(
        validateUIMessages<TestMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-foo',
                  toolCallId: '1',
                  state: 'approval-requested',
                  input: { foo: 123 } as unknown as { foo: string },
                  approval: {
                    id: 'approval-1',
                  },
                },
              ],
            },
          ],
          tools: {
            foo: testTool,
          },
        }),
      ).rejects.toThrowError(
        'Type validation failed for messages[0].parts[0].input',
      );
    });

    it('should validate tool input when state is approval-responded', async () => {
      await expect(
        validateUIMessages<TestMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-foo',
                  toolCallId: '1',
                  state: 'approval-responded',
                  input: { foo: 123 } as unknown as { foo: string },
                  approval: {
                    id: 'approval-1',
                    approved: true,
                  },
                },
              ],
            },
          ],
          tools: {
            foo: testTool,
          },
        }),
      ).rejects.toThrowError(
        'Type validation failed for messages[0].parts[0].input',
      );
    });

    it('should reject transformed approval input that does not match its schema input', async () => {
      const transformedTool = {
        inputSchema: z.object({
          count: z.string().transform(Number),
        }),
      };
      type TransformedMessage = UIMessage<
        never,
        never,
        { count: InferUITool<typeof transformedTool> }
      >;

      await expect(
        validateUIMessages<TransformedMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-count',
                  toolCallId: 'call-1',
                  state: 'approval-responded',
                  input: { count: 4 },
                  approval: {
                    id: 'approval-1',
                    approved: true,
                    inputSchemaInput: { count: '3' },
                  },
                },
              ],
            },
          ],
          tools: {
            count: transformedTool,
          },
        }),
      ).rejects.toThrowError(
        'Tool input does not match the output reconstructed from inputSchemaInput.',
      );
    });

    it('should compare transformed approval input after applying input refinement', async () => {
      const refinedTool = {
        inputSchema: z.object({
          value: z.string(),
        }),
      };
      type RefinedMessage = UIMessage<
        never,
        never,
        { refined: InferUITool<typeof refinedTool> }
      >;

      const messages = await validateUIMessages<RefinedMessage>({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-refined',
                toolCallId: 'call-1',
                state: 'approval-responded',
                input: { value: 'trimmed' },
                approval: {
                  id: 'approval-1',
                  approved: true,
                  inputSchemaInput: { value: ' trimmed ' },
                },
              },
            ],
          },
        ],
        tools: {
          refined: refinedTool,
        },
        experimental_refineToolInput: {
          refined: input => ({ value: input.value.trim() }),
        },
      });

      expect(messages[0].parts[0]).toMatchObject({
        input: { value: 'trimmed' },
      });
    });

    it('should validate tool input when state is output-denied', async () => {
      await expect(
        validateUIMessages<TestMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-foo',
                  toolCallId: '1',
                  state: 'output-denied',
                  input: { foo: 123 } as unknown as { foo: string },
                  approval: {
                    id: 'approval-1',
                    approved: false,
                  },
                },
              ],
            },
          ],
          tools: {
            foo: testTool,
          },
        }),
      ).rejects.toThrowError(
        'Type validation failed for messages[0].parts[0].input',
      );
    });

    it('should normalize persisted aborted tool history from issue #18425', async () => {
      const createArtifactTool = tool({
        inputSchema: z.object({
          identifier: z.string(),
          type: z.enum(['application/vnd.react', 'text/html']),
          language: z.string(),
          code: z.string(),
        }),
        execute: async () => 'ok',
      });

      type CreateArtifactMessage = UIMessage<
        never,
        never,
        {
          create_artifact: InferUITool<typeof createArtifactTool>;
        }
      >;

      const messages = await validateUIMessages<CreateArtifactMessage>({
        messages: [
          {
            id: 'u1',
            role: 'user',
            parts: [{ type: 'text', text: 'make me a chart' }],
          },
          {
            id: 'a1',
            role: 'assistant',
            parts: [
              { type: 'step-start' },
              {
                type: 'tool-create_artifact',
                toolCallId: 'toolu_demo_aborted',
                state: 'output-available',
                input: {} as InferUITool<typeof createArtifactTool>['input'],
                output: '{"error":"Tool was aborted by the user."}',
              },
            ],
          },
          {
            id: 'u2',
            role: 'user',
            parts: [{ type: 'text', text: 'are you working?' }],
          },
        ],
        tools: { create_artifact: createArtifactTool },
      });

      expect(messages[1].parts[1]).toEqual({
        type: 'dynamic-tool',
        dynamic: false,
        toolName: 'create_artifact',
        toolCallId: 'toolu_demo_aborted',
        state: 'output-available',
        input: {},
        output: '{"error":"Tool was aborted by the user."}',
      });
      expect(messages[2]).toEqual({
        id: 'u2',
        role: 'user',
        parts: [{ type: 'text', text: 'are you working?' }],
      });
    });

    it('should validate output when an output-available tool call has empty input', async () => {
      const noArgumentTool = {
        inputSchema: z.object({}),
        outputSchema: z.object({ result: z.string() }),
      };
      type NoArgumentMessage = UIMessage<
        never,
        never,
        { noArgument: InferUITool<typeof noArgumentTool> }
      >;

      await expect(
        validateUIMessages<NoArgumentMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-noArgument',
                  toolCallId: '1',
                  state: 'output-available',
                  input: {},
                  output: {} as { result: string },
                },
              ],
            },
          ],
          tools: {
            noArgument: noArgumentTool,
          },
        }),
      ).rejects.toThrowError(
        'Type validation failed for messages[0].parts[0].output',
      );
    });

    it('should validate tool output when state is output-available', async () => {
      await expect(
        validateUIMessages<TestMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-foo',
                  toolCallId: '1',
                  state: 'output-available',
                  input: { foo: 'bar' },
                  output: {} as { result: string },
                },
              ],
            },
          ],
          tools: {
            foo: testTool,
          },
        }),
      ).rejects.toThrowError(
        'Type validation failed for messages[0].parts[0].output',
      );
    });

    it('should preserve result provider metadata when state is output-available', async () => {
      const messages = await validateUIMessages<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'output-available',
                input: { foo: 'bar' },
                output: { result: 'success' },
                resultProviderMetadata: {
                  testProvider: { itemId: 'result-item' },
                },
              },
            ],
          },
        ],
        tools: {
          foo: testTool,
        },
      });

      expect(messages[0].parts[0]).toMatchObject({
        type: 'tool-foo',
        state: 'output-available',
        resultProviderMetadata: {
          testProvider: { itemId: 'result-item' },
        },
      });
    });

    it('should represent schema-incompatible output-error input as a dynamic tool part', async () => {
      // A tool call that failed with an invalid-input error keeps its (invalid)
      // input. The history must stay loadable without exposing that input under
      // the current static tool type.
      const messages = await validateUIMessages<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'output-error',
                input: { foo: 123 } as unknown as { foo: string },
                errorText: 'AI_InvalidToolInputError',
                providerExecuted: false,
              },
            ],
          },
        ],
        tools: {
          foo: testTool,
        },
      });

      expect(messages).toEqual([
        {
          id: '1',
          parts: [
            {
              errorText: 'AI_InvalidToolInputError',
              dynamic: false,
              input: {
                foo: 123,
              },
              providerExecuted: false,
              state: 'output-error',
              toolCallId: '1',
              toolName: 'foo',
              type: 'dynamic-tool',
            },
          ],
          role: 'assistant',
        },
      ]);
    });

    it('should preserve result provider metadata when state is output-error', async () => {
      const messages = await validateUIMessages<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'output-error',
                input: { foo: 'bar' },
                errorText: 'Tool execution failed',
                providerExecuted: true,
                resultProviderMetadata: {
                  testProvider: { itemId: 'result-item' },
                },
              },
            ],
          },
        ],
        tools: {
          foo: testTool,
        },
      });

      expect(messages[0].parts[0]).toMatchObject({
        type: 'tool-foo',
        state: 'output-error',
        resultProviderMetadata: {
          testProvider: { itemId: 'result-item' },
        },
      });
    });

    it('should skip tool input validation when state is output-error and there is no input', async () => {
      const messages = await validateUIMessages<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'output-error',
                input: undefined,
                errorText: 'Tool input validation failed',
                providerExecuted: false,
              },
            ],
          },
        ],
        tools: {
          foo: testTool,
        },
      });

      expectTypeOf(messages).toEqualTypeOf<Array<TestMessage>>();
      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "errorText": "Tool input validation failed",
                "input": undefined,
                "providerExecuted": false,
                "state": "output-error",
                "toolCallId": "1",
                "type": "tool-foo",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should validate a tool part in output-error state when input key is absent', async () => {
      const messages = [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-foo',
              toolCallId: '1',
              state: 'output-error',
              rawInput: { foo: 'bar' },
              errorText: 'Tool input validation failed',
            },
          ],
        },
      ];

      const result = await validateUIMessages<TestMessage>({ messages });

      expectTypeOf(result).toEqualTypeOf<Array<TestMessage>>();
      expect(result).toEqual(messages);
    });

    it('should preserve rawInput when state is output-error', async () => {
      const warningLogger = vi.fn();
      globalThis.AI_SDK_LOG_WARNINGS = warningLogger;

      const inputMessages = [
        {
          id: '1',
          role: 'assistant' as const,
          parts: [
            {
              type: 'tool-foo' as const,
              toolCallId: '1',
              state: 'output-error' as const,
              input: undefined,
              rawInput: { foo: 'bar' },
              errorText: 'Tool input validation failed',
              providerExecuted: false,
            },
          ],
        },
      ];

      const result = await validateUIMessages<TestMessage>({
        messages: inputMessages,
        tools: {
          foo: testTool,
        },
      });

      expect(result).toEqual(inputMessages);
      expect(warningLogger).toHaveBeenCalledOnce();
      expect(warningLogger).toHaveBeenCalledWith({
        warnings: [
          {
            type: 'deprecated',
            setting: 'rawInput in output-error UI message parts',
            message:
              'Use the "input" field instead. The "rawInput" field will be removed in the next major version.',
          },
        ],
      });
    });

    it('should throw error when no tool schema is found', async () => {
      await expect(
        validateUIMessages<TestMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-bar',
                  toolCallId: '1',
                  state: 'input-available',
                  input: { foo: 'bar' },
                  providerExecuted: true,
                },
              ],
            },
          ],
          tools: {
            foo: testTool,
          },
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed for messages[0].parts[0].input (bar, id: "1"): Value: {"foo":"bar"}.
        Error message: No tool schema found for tool part bar]
      `);
    });

    it('should represent terminal calls from missing tools as dynamic tool parts', async () => {
      const inputMessages: TestMessage[] = [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-bar' as 'tool-foo',
              toolCallId: '1',
              state: 'output-available',
              input: { foo: 'bar' },
              output: { result: 'success' },
              providerExecuted: true,
            },
            {
              type: 'tool-bar' as 'tool-foo',
              toolCallId: '2',
              state: 'output-error',
              input: { foo: 'bar' },
              errorText: 'Tool execution failed',
              providerExecuted: true,
            },
            {
              type: 'tool-bar' as 'tool-foo',
              toolCallId: '3',
              state: 'output-denied',
              input: { foo: 'bar' },
              approval: {
                id: 'approval-1',
                approved: false,
              },
            },
          ],
        },
      ];

      const messages = await validateUIMessages<TestMessage>({
        messages: inputMessages,
        tools: {
          foo: testTool,
        },
      });

      expect(messages).toEqual([
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'dynamic-tool',
              dynamic: false,
              toolName: 'bar',
              toolCallId: '1',
              state: 'output-available',
              input: { foo: 'bar' },
              output: { result: 'success' },
              providerExecuted: true,
            },
            {
              type: 'dynamic-tool',
              dynamic: false,
              toolName: 'bar',
              toolCallId: '2',
              state: 'output-error',
              input: { foo: 'bar' },
              errorText: 'Tool execution failed',
              providerExecuted: true,
            },
            {
              type: 'dynamic-tool',
              dynamic: false,
              toolName: 'bar',
              toolCallId: '3',
              state: 'output-denied',
              input: { foo: 'bar' },
              approval: {
                id: 'approval-1',
                approved: false,
              },
            },
          ],
        },
      ]);
    });

    it('should represent terminal calls from unavailable agent tools as dynamic tool parts', async () => {
      const inputMessages: TestMessage[] = [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-bar' as 'tool-foo',
              toolCallId: '1',
              state: 'output-available',
              input: {} as { foo: string },
              output: { result: 'success' },
            },
            {
              type: 'tool-bar' as 'tool-foo',
              toolCallId: '2',
              state: 'output-error',
              input: undefined,
              errorText: 'Tool execution failed',
            },
            {
              type: 'tool-bar' as 'tool-foo',
              toolCallId: '3',
              state: 'output-denied',
              input: {} as { foo: string },
              approval: {
                id: 'approval-1',
                approved: false,
              },
            },
          ],
        },
      ];

      const messages = await validateUIMessagesForAgent<TestMessage>({
        messages: inputMessages,
        tools: {
          foo: testTool,
        },
      });

      expect(messages).toEqual([
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'dynamic-tool',
              dynamic: false,
              toolName: 'bar',
              toolCallId: '1',
              state: 'output-available',
              input: {},
              output: { result: 'success' },
            },
            {
              type: 'dynamic-tool',
              dynamic: false,
              toolName: 'bar',
              toolCallId: '2',
              state: 'output-error',
              input: undefined,
              errorText: 'Tool execution failed',
            },
            {
              type: 'dynamic-tool',
              dynamic: false,
              toolName: 'bar',
              toolCallId: '3',
              state: 'output-denied',
              input: {},
              approval: {
                id: 'approval-1',
                approved: false,
              },
            },
          ],
        },
      ]);
    });

    it('should represent terminal calls as dynamic tool parts when agent tools are omitted', async () => {
      const messages = await validateUIMessagesForAgent<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-bar' as 'tool-foo',
                toolCallId: '1',
                state: 'output-available',
                input: { previous: 'value' } as never,
                output: { result: 'success' },
              },
            ],
          },
        ],
      });

      expect(messages[0].parts[0]).toEqual({
        type: 'dynamic-tool',
        dynamic: false,
        toolName: 'bar',
        toolCallId: '1',
        state: 'output-available',
        input: { previous: 'value' },
        output: { result: 'success' },
      });
    });

    it('should reject stale terminal input for an available agent tool', async () => {
      await expect(
        validateUIMessagesForAgent<TestMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-foo',
                  toolCallId: '1',
                  state: 'output-available',
                  input: { foo: 123 } as unknown as { foo: string },
                  output: { result: 'success' },
                },
              ],
            },
          ],
          tools: {
            foo: testTool,
          },
        }),
      ).rejects.toThrowError(
        'Type validation failed for messages[0].parts[0].input',
      );
    });

    it('should validate automatic approval reasons on output parts', async () => {
      const inputMessages: TestMessage[] = [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-foo',
              toolCallId: '1',
              state: 'output-available',
              input: { foo: 'bar' },
              output: { result: 'ok' },
              approval: {
                id: 'approval-1',
                approved: true,
                isAutomatic: true,
                reason: 'trusted internal tool',
              },
            },
          ],
        },
      ];

      const result = await validateUIMessages<TestMessage>({
        messages: inputMessages,
        tools: {
          foo: testTool,
        },
      });

      expect(result).toEqual(inputMessages);
    });

    it('should validate request and response reasons throughout approval', async () => {
      const inputMessages: TestMessage[] = [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-foo',
              toolCallId: '1',
              state: 'approval-requested',
              input: { foo: 'bar' },
              approval: {
                id: 'approval-1',
                requestReason: 'requires operator review',
              },
            },
            {
              type: 'tool-foo',
              toolCallId: '2',
              state: 'approval-responded',
              input: { foo: 'baz' },
              approval: {
                id: 'approval-2',
                approved: true,
                requestReason: 'requires security review',
                reason: 'approved by operator',
              },
            },
          ],
        },
      ];

      const result = await validateUIMessages<TestMessage>({
        messages: inputMessages,
        tools: {
          foo: testTool,
        },
      });

      expect(result).toEqual(inputMessages);
    });

    it('should preserve approval descriptors', async () => {
      const descriptor = {
        action: 'deleteAccount',
        permissions: ['account:delete'],
        risk: 'high',
      };
      const inputMessages: TestMessage[] = [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-foo',
              toolCallId: '1',
              state: 'approval-requested',
              input: { foo: 'bar' },
              approval: {
                id: 'approval-1',
                descriptor,
              },
            },
            {
              type: 'tool-foo',
              toolCallId: '2',
              state: 'approval-responded',
              input: { foo: 'baz' },
              approval: {
                id: 'approval-2',
                approved: true,
                descriptor,
              },
            },
          ],
        },
      ];

      const result = await validateUIMessages<TestMessage>({
        messages: inputMessages,
        tools: {
          foo: testTool,
        },
      });

      expect(result).toEqual(inputMessages);
    });

    it('should throw error when tool input validation fails', async () => {
      await expect(
        validateUIMessages<TestMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-foo',
                  toolCallId: '1',
                  state: 'input-available',
                  input: { foo: 123 }, // wrong type
                  providerExecuted: true,
                },
              ],
            },
          ],
          tools: {
            foo: testTool,
          },
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed for messages[0].parts[0].input (foo, id: "1"): Value: {"foo":123}.
        Error message: [
          {
            "expected": "string",
            "code": "invalid_type",
            "path": [
              "foo"
            ],
            "message": "Invalid input: expected string, received number"
          }
        ]]
      `);
    });

    it('should throw error when tool output validation fails', async () => {
      await expect(
        validateUIMessages<TestMessage>({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-foo',
                  toolCallId: '1',
                  state: 'output-available',
                  providerExecuted: true,
                  input: { foo: 'bar' },
                  output: { result: 123 }, // wrong type
                },
              ],
            },
          ],
          tools: {
            foo: testTool,
          },
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed for messages[0].parts[0].output (foo, id: "1"): Value: {"result":123}.
        Error message: [
          {
            "expected": "string",
            "code": "invalid_type",
            "path": [
              "result"
            ],
            "message": "Invalid input: expected string, received number"
          }
        ]]
      `);
    });

    it('should not validate input in input-streaming state', async () => {
      const messages = await validateUIMessages<TestMessage>({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'input-streaming',
                input: { foo: 123 }, // wrong type but should not be validated
                rawInput: '{"foo":123',
                providerExecuted: true,
              },
            ],
          },
        ],
        tools: {
          foo: testTool,
        },
      });

      expectTypeOf(messages).toEqualTypeOf<Array<TestMessage>>();
      expect(messages).toMatchInlineSnapshot(`
        [
          {
            "id": "1",
            "parts": [
              {
                "input": {
                  "foo": 123,
                },
                "providerExecuted": true,
                "rawInput": "{"foo":123",
                "state": "input-streaming",
                "toolCallId": "1",
                "type": "tool-foo",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });
  });

  describe('invalid messages and parts', () => {
    it('should only report the issues of the schema for the part type', async () => {
      await expect(
        validateUIMessages({
          messages: [{ id: '1', role: 'user', parts: [{ type: 'text' }] }],
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed: Value: [{"id":"1","role":"user","parts":[{"type":"text"}]}].
        Error message: [
          {
            "expected": "string",
            "code": "invalid_type",
            "path": [
              0,
              "parts",
              0,
              "text"
            ],
            "message": "Invalid input: expected string, received undefined"
          }
        ]]
      `);
    });

    it('should report a part with an unknown type', async () => {
      await expect(
        validateUIMessages({
          messages: [{ id: '1', role: 'user', parts: [{ type: 'unknown' }] }],
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed: Value: [{"id":"1","role":"user","parts":[{"type":"unknown"}]}].
        Error message: [
          {
            "code": "invalid_union",
            "errors": [],
            "note": "No matching discriminator",
            "discriminator": "type",
            "options": [
              "text",
              "reasoning",
              "custom",
              "source-url",
              "source-document",
              "file",
              "reasoning-file",
              "steering-message",
              "step-start"
            ],
            "path": [
              0,
              "parts",
              0,
              "type"
            ],
            "message": "Invalid UI message part type. Expected a known part type (for example \\"text\\" or \\"dynamic-tool\\") or a type starting with \\"data-\\" or \\"tool-\\"."
          }
        ]]
      `);
    });

    it('should report a tool part with an unknown state', async () => {
      await expect(
        validateUIMessages({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [{ type: 'tool-foo', toolCallId: '1', state: 'unknown' }],
            },
          ],
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed: Value: [{"id":"1","role":"assistant","parts":[{"type":"tool-foo","toolCallId":"1","state":"unknown"}]}].
        Error message: [
          {
            "code": "invalid_union",
            "errors": [],
            "note": "No matching discriminator",
            "discriminator": "state",
            "options": [
              "input-streaming",
              "input-available",
              "approval-requested",
              "approval-responded",
              "output-available",
              "output-error",
              "output-denied"
            ],
            "path": [
              0,
              "parts",
              0,
              "state"
            ],
            "message": "Invalid discriminator value. Expected 'input-streaming' | 'input-available' | 'approval-requested' | 'approval-responded' | 'output-available' | 'output-error' | 'output-denied'"
          }
        ]]
      `);
    });

    it('should stop at the first invalid message', async () => {
      const result = await safeValidateUIMessages({
        messages: [
          { id: '1', role: 'user', parts: [{ type: 'text', text: 'valid' }] },
          {},
          {},
        ],
      });

      expectToBe(result.success, false);
      expect(getIssuePaths(result.error)).toEqual([
        [1, 'id'],
        [1, 'role'],
        [1, 'parts'],
      ]);
    });

    it('should stop at the first invalid part', async () => {
      const result = await safeValidateUIMessages({
        messages: [
          {
            id: '1',
            role: 'user',
            parts: [{ type: 'text', text: 'valid' }, {}, {}],
          },
        ],
      });

      expectToBe(result.success, false);
      expect(getIssuePaths(result.error)).toEqual([[0, 'parts', 1, 'type']]);
    });

    it('should stop at the first invalid steering message part', async () => {
      const result = await safeValidateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'steering-message',
                id: 'steer-1',
                parts: [{ type: 'text', text: 'valid' }, {}, {}],
              },
            ],
          },
        ],
      });

      expectToBe(result.success, false);
      expect(getIssuePaths(result.error)).toEqual([
        [0, 'parts', 0, 'parts', 1, 'type'],
      ]);
    });

    it('should stop at the first invalid citation', async () => {
      const result = await safeValidateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [{ type: 'text', text: 'valid', citations: [{}, {}] }],
          },
        ],
      });

      expectToBe(result.success, false);
      expect(getIssuePaths(result.error)).toEqual([
        [0, 'parts', 0, 'citations', 0, 'source'],
      ]);
    });

    it('should not grow the error with the number of invalid parts', async () => {
      const messages = [
        {
          id: '1',
          role: 'user',
          parts: Array.from({ length: 2500 }, () => ({})),
        },
      ];

      const result = await safeValidateUIMessages({ messages });

      expectToBe(result.success, false);
      expect(getIssuePaths(result.error)).toEqual([[0, 'parts', 0, 'type']]);
      // the error message contains the validated value once:
      expect(result.error.message.length).toBeLessThan(
        JSON.stringify(messages).length + 1000,
      );
    });
  });

  describe('valid JSON values in metadata', () => {
    // Validating a JSON value with a recursive union schema needs several
    // times the memory of the value. The values are validated in place instead.
    function createNestedArrays(): unknown[] {
      return Array.from({ length: 20 }, () =>
        JSON.parse(`${'['.repeat(100)}[]${']'.repeat(100)}`),
      );
    }

    it('should not copy JSON values in provider metadata', async () => {
      const value = createNestedArrays();

      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'text',
                text: 'Hello',
                providerMetadata: { provider: { key: value } },
              },
            ],
          },
        ],
      });

      expect(messages[0].parts[0]).toStrictEqual({
        type: 'text',
        text: 'Hello',
        providerMetadata: { provider: { key: value } },
      });
      expect(
        (messages[0].parts[0] as TextUIPart).providerMetadata?.provider.key,
      ).toBe(value);
    });

    it('should not copy JSON values in tool part metadata', async () => {
      const callValue = createNestedArrays();
      const resultValue = createNestedArrays();
      const toolValue = createNestedArrays();

      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'output-available',
                input: {},
                output: 'result',
                callProviderMetadata: { provider: { key: callValue } },
                resultProviderMetadata: { provider: { key: resultValue } },
                toolMetadata: { key: toolValue },
              },
            ],
          },
        ],
      });

      const part = messages[0].parts[0] as ToolUIPart & {
        state: 'output-available';
      };
      expect(part.callProviderMetadata?.provider.key).toBe(callValue);
      expect(part.resultProviderMetadata?.provider.key).toBe(resultValue);
      expect(part.toolMetadata?.key).toBe(toolValue);
    });

    it('should not copy JSON values in citation provider metadata', async () => {
      const value = createNestedArrays();

      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'text',
                text: 'Hello',
                citations: [
                  {
                    source: {
                      type: 'source',
                      sourceType: 'url',
                      id: 'source-1',
                      url: 'https://example.com',
                      providerMetadata: { provider: { key: value } },
                    },
                  },
                ],
              },
            ],
          },
        ],
      });

      expect(
        (messages[0].parts[0] as TextUIPart).citations?.[0].source
          .providerMetadata?.provider.key,
      ).toBe(value);
    });

    it('should read JSON values in provider metadata once', async () => {
      let readCount = 0;

      await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-foo',
                toolCallId: '1',
                state: 'input-available',
                input: {},
                callProviderMetadata: {
                  provider: {
                    key: {
                      get nested() {
                        readCount++;
                        return createNestedArrays();
                      },
                    },
                  },
                },
              },
            ],
          },
        ],
      });

      expect(readCount).toBe(1);
    });

    it('should remove __proto__ keys from JSON values in provider metadata', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'text',
                text: 'Hello',
                providerMetadata: JSON.parse(
                  '{"provider":{"key":[{"__proto__":{"polluted":true},"a":1}]}}',
                ),
              },
            ],
          },
        ],
      });

      const value = (messages[0].parts[0] as TextUIPart).providerMetadata
        ?.provider.key as Array<Record<string, unknown>>;
      expect(value).toStrictEqual([{ a: 1 }]);
      expect(Object.keys(value[0])).toEqual(['a']);
      expect(value[0].polluted).toBeUndefined();
    });

    it('should accept undefined properties in provider metadata', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'text',
                text: 'Hello',
                providerMetadata: {
                  provider: { key: undefined, nested: { key: undefined } },
                },
              },
            ],
          },
        ],
      });

      expect(messages[0].parts[0]).toStrictEqual({
        type: 'text',
        text: 'Hello',
        providerMetadata: {
          provider: { key: undefined, nested: { key: undefined } },
        },
      });
    });

    it.each([
      ['an array', []],
      ['a provider without an object', { provider: 'value' }],
      ['an undefined provider', { provider: undefined }],
    ])(
      'should reject provider metadata that is %s',
      async (_, providerMetadata) => {
        const result = await safeValidateUIMessages({
          messages: [
            {
              id: '1',
              role: 'assistant',
              parts: [{ type: 'text', text: 'Hello', providerMetadata }],
            },
          ],
        });

        expectToBe(result.success, false);
        expect(
          (result.error.cause as z.ZodError).issues.map(issue => issue.code),
        ).toEqual(['invalid_type']);
      },
    );

    it('should reject tool metadata that is not an object', async () => {
      const result = await safeValidateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'dynamic-tool',
                toolName: 'foo',
                toolCallId: '1',
                state: 'input-available',
                input: {},
                toolMetadata: ['value'],
              },
            ],
          },
        ],
      });

      expectToBe(result.success, false);
      expect(getIssuePaths(result.error)).toEqual([
        [0, 'parts', 0, 'toolMetadata'],
      ]);
    });
  });

  describe('invalid JSON values in metadata', () => {
    // JSON.parse returns Infinity for numbers that are out of range:
    const nonFiniteNumber: number = JSON.parse('1e999');

    function nestInArrays(value: unknown, depth: number) {
      let nested = value;
      for (let i = 0; i < depth; i++) {
        nested = [nested];
      }
      return nested;
    }

    it('should report an invalid JSON value in provider metadata', async () => {
      await expect(
        validateUIMessages({
          messages: [
            {
              id: '1',
              role: 'user',
              parts: [
                {
                  type: 'text',
                  text: 'Hello',
                  providerMetadata: { provider: { key: [nonFiniteNumber] } },
                },
              ],
            },
          ],
        }),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`
        [AI_TypeValidationError: Type validation failed: Value: [{"id":"1","role":"user","parts":[{"type":"text","text":"Hello","providerMetadata":{"provider":{"key":[null]}}}]}].
        Error message: [
          {
            "code": "custom",
            "message": "Invalid JSON value. Expected null, a string, a finite number, a boolean, an array, or an object.",
            "path": [
              0,
              "parts",
              0,
              "providerMetadata",
              "provider",
              "key",
              0
            ]
          }
        ]]
      `);
    });

    it('should report a single issue for a deeply nested invalid JSON value', async () => {
      const result = await safeValidateUIMessages({
        messages: [
          {
            id: '1',
            role: 'user',
            parts: [
              {
                type: 'text',
                text: 'Hello',
                providerMetadata: {
                  provider: { key: nestInArrays(nonFiniteNumber, 300) },
                },
              },
            ],
          },
        ],
      });

      expectToBe(result.success, false);
      expect(getIssuePaths(result.error)).toEqual([
        [
          0,
          'parts',
          0,
          'providerMetadata',
          'provider',
          'key',
          ...Array.from({ length: 300 }, () => 0),
        ],
      ]);
      expect(result.error.message.length).toBeLessThan(10_000);
    });

    it('should report a single issue for many invalid JSON values', async () => {
      const messages = [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-foo',
              toolCallId: '1',
              state: 'input-available',
              input: {},
              callProviderMetadata: {
                provider: {
                  key: nestInArrays(
                    Array.from({ length: 1000 }, () => nonFiniteNumber),
                    100,
                  ),
                },
              },
            },
          ],
        },
      ];

      const result = await safeValidateUIMessages({ messages });

      expectToBe(result.success, false);
      expect(getIssuePaths(result.error)).toHaveLength(1);
      expect(result.error.message.length).toBeLessThan(
        JSON.stringify(messages).length + 5000,
      );
    });

    it('should report an invalid JSON value in tool metadata', async () => {
      const result = await safeValidateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'dynamic-tool',
                toolName: 'foo',
                toolCallId: '1',
                state: 'input-available',
                input: {},
                toolMetadata: { key: [[nonFiniteNumber]] },
              },
            ],
          },
        ],
      });

      expectToBe(result.success, false);
      expect(getIssuePaths(result.error)).toEqual([
        [0, 'parts', 0, 'toolMetadata', 'key', 0, 0],
      ]);
    });

    it('should report an invalid JSON value in citation provider metadata', async () => {
      const result = await safeValidateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'text',
                text: 'Hello',
                citations: [
                  {
                    source: {
                      type: 'source',
                      sourceType: 'url',
                      id: 'source-1',
                      url: 'https://example.com',
                      providerMetadata: {
                        provider: { key: [nonFiniteNumber] },
                      },
                    },
                  },
                ],
              },
            ],
          },
        ],
      });

      expectToBe(result.success, false);
      expect(getIssuePaths(result.error)).toEqual([
        [
          0,
          'parts',
          0,
          'citations',
          0,
          'source',
          'providerMetadata',
          'provider',
          'key',
          0,
        ],
      ]);
    });

    it('should keep ignoring unknown properties with invalid JSON values', async () => {
      const messages = await validateUIMessages({
        messages: [
          {
            id: '1',
            role: 'assistant',
            parts: [
              {
                type: 'text',
                text: 'Hello',
                unknown: nonFiniteNumber,
                citations: [
                  {
                    source: {
                      type: 'source',
                      sourceType: 'url',
                      id: 'source-1',
                      url: 'https://example.com',
                    },
                    unknown: nonFiniteNumber,
                  },
                ],
              },
            ],
          },
        ],
      });

      expect(messages).toEqual([
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'text',
              text: 'Hello',
              citations: [
                {
                  source: {
                    type: 'source',
                    sourceType: 'url',
                    id: 'source-1',
                    url: 'https://example.com',
                  },
                },
              ],
            },
          ],
        },
      ]);
    });
  });
});

function getIssuePaths(error: Error) {
  return (error.cause as z.ZodError).issues.map(issue => issue.path);
}

export function expectToBe<T extends boolean>(
  value: boolean,
  expected: T,
): asserts value is T {
  expect(value).toBe(expected);
}

describe('safeValidateUIMessages', () => {
  it('should return success result for valid messages', async () => {
    const result = await safeValidateUIMessages({
      messages: [
        {
          id: '1',
          role: 'user',
          parts: [{ type: 'text', text: 'Hello, world!' }],
        },
      ],
    });

    expectToBe(result.success, true);
    expect(result.data).toMatchInlineSnapshot(`
      [
        {
          "id": "1",
          "parts": [
            {
              "text": "Hello, world!",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should return parsed metadata and data', async () => {
    type TestMessage = UIMessage<
      { attempts: number },
      { counter: { count: number } }
    >;

    const result = await safeValidateUIMessages<TestMessage>({
      messages: [
        {
          id: '1',
          role: 'assistant',
          metadata: {},
          parts: [{ type: 'data-counter', data: { count: '12' } }],
        },
      ],
      metadataSchema: z.object({
        attempts: z.number().default(0),
      }),
      dataSchemas: {
        counter: z.object({ count: z.coerce.number() }),
      },
    });

    expectToBe(result.success, true);
    expect(result.data[0]).toEqual({
      id: '1',
      role: 'assistant',
      metadata: { attempts: 0 },
      parts: [{ type: 'data-counter', data: { count: 12 } }],
    });
  });

  it('should return failure result when messages parameter is null', async () => {
    const result = await safeValidateUIMessages({
      messages: null,
    });

    expectToBe(result.success, false);
    expect(result.error.name).toBe('AI_InvalidArgumentError');
    expect(result.error.message).toBe(
      'Invalid argument for parameter messages: messages parameter must be provided',
    );
  });

  it('should return failure result when messages array is empty', async () => {
    const result = await safeValidateUIMessages({
      messages: [],
    });

    expectToBe(result.success, false);
    expect(result.error.name).toBe('AI_TypeValidationError');
    expect(result.error.message).toContain('Type validation failed');
    expect(result.error.message).toContain('Messages array must not be empty');
    expect(result.error.cause).toBeInstanceOf(z.ZodError);
  });

  it('should return failure result when message has empty parts array', async () => {
    const result = await safeValidateUIMessages({
      messages: [
        {
          id: '1',
          role: 'user',
          parts: [],
        },
      ],
    });

    expectToBe(result.success, false);
    expect(result.error.name).toBe('AI_TypeValidationError');
    expect(result.error.message).toContain('Type validation failed');
  });

  it('should return success result for chat ending with assistant message with empty parts array', async () => {
    const result = await safeValidateUIMessages({
      messages: [
        {
          id: '1',
          role: 'user',
          parts: [{ type: 'text', text: 'Hello' }],
        },
        {
          id: '2',
          role: 'assistant',
          parts: [],
        },
      ],
    });

    expectToBe(result.success, true);
    expect(result.data).toEqual([
      {
        id: '1',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      },
      {
        id: '2',
        role: 'assistant',
        parts: [],
      },
    ]);
  });

  it('should return failure result when metadata validation fails', async () => {
    const result = await safeValidateUIMessages<UIMessage<{ foo: string }>>({
      messages: [
        {
          id: '1',
          role: 'user',
          metadata: { foo: 123 },
          parts: [{ type: 'text', text: 'Hello, world!' }],
        },
      ],
      metadataSchema: z.object({ foo: z.string() }),
    });

    expectToBe(result.success, false);
    expect(result.error.name).toBe('AI_TypeValidationError');
    expect(result.error.message).toContain('Type validation failed');
  });

  it('should return failure result when tool input validation fails', async () => {
    const testTool = {
      name: 'foo',
      inputSchema: z.object({ foo: z.string() }),
      outputSchema: z.object({ result: z.string() }),
    };

    const result = await safeValidateUIMessages({
      messages: [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-foo',
              toolCallId: '1',
              state: 'input-available',
              input: { foo: 123 },
              providerExecuted: true,
            },
          ],
        },
      ],
      tools: { foo: testTool },
    });

    expectToBe(result.success, false);
    expect(result.error.name).toBe('AI_TypeValidationError');
    expect(result.error.message).toContain('Type validation failed');
  });

  it('should return completed empty input as a dynamic tool part when it no longer matches the tool schema', async () => {
    const testTool = {
      inputSchema: z.object({ foo: z.string() }),
      outputSchema: z.object({ result: z.string() }),
    };

    const result = await safeValidateUIMessages({
      messages: [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-foo',
              toolCallId: '1',
              state: 'output-available',
              input: {},
              output: { result: 'success' },
            },
          ],
        },
      ],
      tools: { foo: testTool },
    });

    expectToBe(result.success, true);
    expect(result.data[0].parts[0]).toEqual({
      type: 'dynamic-tool',
      dynamic: false,
      toolName: 'foo',
      toolCallId: '1',
      state: 'output-available',
      input: {},
      output: { result: 'success' },
    });
  });

  it('should return unavailable terminal tools as dynamic tool parts', async () => {
    const result = await safeValidateUIMessages({
      messages: [
        {
          id: '1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-removed',
              toolCallId: '1',
              state: 'output-error',
              input: { previous: 'value' },
              errorText: 'Tool execution failed',
            },
          ],
        },
      ],
      tools: {
        current: {
          inputSchema: z.object({ current: z.string() }),
          outputSchema: z.object({ result: z.string() }),
        },
      },
    });

    expectToBe(result.success, true);
    expect(result.data[0].parts[0]).toEqual({
      type: 'dynamic-tool',
      dynamic: false,
      toolName: 'removed',
      toolCallId: '1',
      state: 'output-error',
      input: { previous: 'value' },
      errorText: 'Tool execution failed',
    });
  });

  it('should return failure result when data schema is missing', async () => {
    const result = await safeValidateUIMessages({
      messages: [
        {
          id: '1',
          role: 'assistant',
          parts: [{ type: 'data-bar', data: { foo: 'bar' } }],
        },
      ],
      dataSchemas: {
        foo: z.object({ foo: z.string() }),
      },
    });

    expectToBe(result.success, false);
    expect(result.error.name).toBe('AI_TypeValidationError');
    expect(result.error.message).toContain(
      'No data schema found for data part bar',
    );
  });

  it('should return failure result for invalid message structure', async () => {
    const result = await safeValidateUIMessages({
      messages: [
        {
          role: 'user',
        },
      ],
    });

    expectToBe(result.success, false);
    expect(result.error.name).toBe('AI_TypeValidationError');
  });
});
