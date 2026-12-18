import type { LanguageModelV4FilePart } from '@ai-sdk/provider';
import { describe, it, expect } from 'vitest';
import { convertToAlibabaChatMessages } from './convert-to-alibaba-chat-messages';
import { CacheControlValidator } from './get-cache-control';

describe('convertToAlibabaChatMessages', () => {
  it('should use array format for single text user message', () => {
    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Hello' }],
        },
      ],
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "text": "Hello",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should use array format for multi-part user message with image', () => {
    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is in this image?' },
            {
              type: 'file',
              data: {
                type: 'data' as const,
                data: new Uint8Array([0, 1, 2, 3]),
              },
              mediaType: 'image/png',
            },
          ],
        },
      ],
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "text": "What is in this image?",
              "type": "text",
            },
            {
              "image_url": {
                "url": "data:image/png;base64,AAECAw==",
              },
              "type": "image_url",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should convert assistant message with tool calls', () => {
    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'get_weather',
              input: { location: 'San Francisco' },
            },
          ],
        },
      ],
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": null,
          "role": "assistant",
          "tool_calls": [
            {
              "function": {
                "arguments": "{"location":"San Francisco"}",
                "name": "get_weather",
              },
              "id": "call-1",
              "type": "function",
            },
          ],
        },
      ]
    `);
  });

  it('should omit prior-round reasoning from assistant message content by default', () => {
    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'Hidden reasoning.' },
            { type: 'text', text: 'Visible answer.' },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue.' }],
        },
      ],
    });

    expect(result).toEqual([
      {
        role: 'assistant',
        content: 'Visible answer.',
        tool_calls: undefined,
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Continue.' }],
      },
    ]);
  });

  it('should omit an assistant message when reasoning is its only content', () => {
    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Think before answering.' }],
        },
        {
          role: 'assistant',
          content: [{ type: 'reasoning', text: 'Hidden reasoning.' }],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue.' }],
        },
      ],
    });

    expect(result).toEqual([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Think before answering.' }],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Continue.' }],
      },
    ]);
  });

  describe('preserveThinking', () => {
    it('should omit prior-round reasoning when preserveThinking is explicitly false', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Hidden reasoning.' },
              { type: 'text', text: 'Visible answer.' },
            ],
          },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Continue.' }],
          },
        ],
        preserveThinking: false,
      });

      expect(result).toEqual([
        {
          role: 'assistant',
          content: 'Visible answer.',
          tool_calls: undefined,
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue.' }],
        },
      ]);
    });

    it('should emit prior-round reasoning as reasoning_content when preserveThinking is true', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Hidden reasoning.' },
              { type: 'text', text: 'Visible answer.' },
            ],
          },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Continue.' }],
          },
        ],
        preserveThinking: true,
      });

      expect(result).toEqual([
        {
          role: 'assistant',
          content: 'Visible answer.',
          reasoning_content: 'Hidden reasoning.',
          tool_calls: undefined,
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue.' }],
        },
      ]);
    });

    it('should concatenate multiple reasoning parts in order', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'First thought. ' },
              { type: 'reasoning', text: 'Second thought.' },
              { type: 'text', text: 'Visible answer.' },
            ],
          },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Continue.' }],
          },
        ],
        preserveThinking: true,
      });

      expect(result).toEqual([
        {
          role: 'assistant',
          content: 'Visible answer.',
          reasoning_content: 'First thought. Second thought.',
          tool_calls: undefined,
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue.' }],
        },
      ]);
    });

    it('should emit reasoning_content alongside tool calls', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Need to check the weather.' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'get_weather',
                input: { location: 'San Francisco' },
              },
            ],
          },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Continue.' }],
          },
        ],
        preserveThinking: true,
      });

      expect(result).toEqual([
        {
          role: 'assistant',
          content: null,
          reasoning_content: 'Need to check the weather.',
          tool_calls: [
            {
              id: 'call-1',
              type: 'function',
              function: {
                name: 'get_weather',
                arguments: '{"location":"San Francisco"}',
              },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue.' }],
        },
      ]);
    });

    it('should retain a reasoning-only assistant message when preserveThinking is true', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'Think before answering.' }],
          },
          {
            role: 'assistant',
            content: [{ type: 'reasoning', text: 'Hidden reasoning.' }],
          },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Continue.' }],
          },
        ],
        preserveThinking: true,
      });

      expect(result).toEqual([
        {
          role: 'user',
          content: [{ type: 'text', text: 'Think before answering.' }],
        },
        {
          role: 'assistant',
          content: null,
          reasoning_content: 'Hidden reasoning.',
          tool_calls: undefined,
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue.' }],
        },
      ]);
    });

    it('should omit a reasoning-only assistant message when preserveThinking is false', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'Think before answering.' }],
          },
          {
            role: 'assistant',
            content: [{ type: 'reasoning', text: 'Hidden reasoning.' }],
          },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Continue.' }],
          },
        ],
        preserveThinking: false,
      });

      expect(result).toEqual([
        {
          role: 'user',
          content: [{ type: 'text', text: 'Think before answering.' }],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue.' }],
        },
      ]);
    });

    it('should emit content null for a preserved reasoning-only message with message-level cache control', () => {
      const validator = new CacheControlValidator();

      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'assistant',
            content: [{ type: 'reasoning', text: 'Hidden reasoning.' }],
            providerOptions: {
              alibaba: {
                cacheControl: { type: 'ephemeral' },
              },
            },
          },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Continue.' }],
          },
        ],
        cacheControlValidator: validator,
        preserveThinking: true,
      });

      expect(result).toEqual([
        {
          role: 'assistant',
          content: null,
          reasoning_content: 'Hidden reasoning.',
          tool_calls: undefined,
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue.' }],
        },
      ]);
    });

    it('should retain the cached content block for a tool-call-only message with message-level cache control', () => {
      const validator = new CacheControlValidator();

      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'get_weather',
                input: { location: 'San Francisco' },
              },
            ],
            providerOptions: {
              alibaba: {
                cacheControl: { type: 'ephemeral' },
              },
            },
          },
        ],
        cacheControlValidator: validator,
        preserveThinking: true,
      });

      expect(result).toEqual([
        {
          role: 'assistant',
          content: [
            { type: 'text', text: '', cache_control: { type: 'ephemeral' } },
          ],
          tool_calls: [
            {
              id: 'call-1',
              type: 'function',
              function: {
                name: 'get_weather',
                arguments: '{"location":"San Francisco"}',
              },
            },
          ],
        },
      ]);
    });

    describe('same-round reasoning', () => {
      it('should keep reasoning with tool calls after the last user message even when preserveThinking is false', () => {
        const result = convertToAlibabaChatMessages({
          prompt: [
            {
              role: 'user',
              content: [{ type: 'text', text: 'Weather in San Francisco?' }],
            },
            {
              role: 'assistant',
              content: [
                { type: 'reasoning', text: 'Need to check the weather.' },
                {
                  type: 'tool-call',
                  toolCallId: 'call-1',
                  toolName: 'get_weather',
                  input: { location: 'San Francisco' },
                },
              ],
            },
            {
              role: 'tool',
              content: [
                {
                  type: 'tool-result',
                  toolCallId: 'call-1',
                  toolName: 'get_weather',
                  output: { type: 'text', value: 'Sunny, 72F.' },
                },
              ],
            },
          ],
          preserveThinking: false,
        });

        expect(result).toEqual([
          {
            role: 'user',
            content: [{ type: 'text', text: 'Weather in San Francisco?' }],
          },
          {
            role: 'assistant',
            content: null,
            reasoning_content: 'Need to check the weather.',
            tool_calls: [
              {
                id: 'call-1',
                type: 'function',
                function: {
                  name: 'get_weather',
                  arguments: '{"location":"San Francisco"}',
                },
              },
            ],
          },
          {
            role: 'tool',
            tool_call_id: 'call-1',
            content: 'Sunny, 72F.',
          },
        ]);
      });

      it('should retain a reasoning-only assistant message after the last user message by default', () => {
        const result = convertToAlibabaChatMessages({
          prompt: [
            {
              role: 'user',
              content: [{ type: 'text', text: 'Think before answering.' }],
            },
            {
              role: 'assistant',
              content: [{ type: 'reasoning', text: 'Hidden reasoning.' }],
            },
          ],
        });

        expect(result).toEqual([
          {
            role: 'user',
            content: [{ type: 'text', text: 'Think before answering.' }],
          },
          {
            role: 'assistant',
            content: null,
            reasoning_content: 'Hidden reasoning.',
            tool_calls: undefined,
          },
        ]);
      });
    });
  });

  it('should convert tool results', () => {
    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'get_weather',
              output: {
                type: 'json',
                value: { temperature: 72, condition: 'sunny' },
              },
            },
          ],
        },
      ],
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": "{"temperature":72,"condition":"sunny"}",
          "role": "tool",
          "tool_call_id": "call-1",
        },
      ]
    `);
  });

  it('should inject cache control into system message content block', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'system',
          content: 'You are a helpful assistant.',
          providerOptions: {
            alibaba: {
              cacheControl: { type: 'ephemeral' },
            },
          },
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "text": "You are a helpful assistant.",
              "type": "text",
            },
          ],
          "role": "system",
        },
      ]
    `);
  });

  it('should inject cache control into single text user message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Hello' }],
          providerOptions: {
            alibaba: {
              cacheControl: { type: 'ephemeral' },
            },
          },
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "text": "Hello",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should use part-level cache control for single-part user message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Hello',
              providerOptions: {
                alibaba: {
                  cacheControl: { type: 'ephemeral' },
                },
              },
            },
          ],
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "text": "Hello",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should prefer part-level over message-level cache control for single-part user message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Hello',
              providerOptions: {
                alibaba: {
                  cacheControl: { type: 'ephemeral' },
                },
              },
            },
          ],
          providerOptions: {
            alibaba: {
              cacheControl: { type: 'should-not-use' },
            },
          },
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "text": "Hello",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should use part-level cache control for multi-part user message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is in this image?' },
            {
              type: 'file',
              data: {
                type: 'data' as const,
                data: new Uint8Array([0, 1, 2, 3]),
              },
              mediaType: 'image/png',
              providerOptions: {
                alibaba: {
                  cacheControl: { type: 'ephemeral' },
                },
              },
            },
          ],
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "text": "What is in this image?",
              "type": "text",
            },
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "image_url": {
                "url": "data:image/png;base64,AAECAw==",
              },
              "type": "image_url",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should apply message-level cache control to last part of multi-part user message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is in this image?' },
            {
              type: 'file',
              data: {
                type: 'data' as const,
                data: new Uint8Array([0, 1, 2, 3]),
              },
              mediaType: 'image/png',
            },
          ],
          providerOptions: {
            alibaba: {
              cacheControl: { type: 'ephemeral' },
            },
          },
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "text": "What is in this image?",
              "type": "text",
            },
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "image_url": {
                "url": "data:image/png;base64,AAECAw==",
              },
              "type": "image_url",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should inject cache control into assistant message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'assistant',
          content: [{ type: 'text', text: 'Hello, how can I help?' }],
          providerOptions: {
            alibaba: {
              cacheControl: { type: 'ephemeral' },
            },
          },
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "text": "Hello, how can I help?",
              "type": "text",
            },
          ],
          "role": "assistant",
          "tool_calls": undefined,
        },
      ]
    `);
  });

  it('should inject cache control into single-part tool message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'get_weather',
              output: {
                type: 'json',
                value: { temperature: 72, condition: 'sunny' },
              },
            },
          ],
          providerOptions: {
            alibaba: {
              cacheControl: { type: 'ephemeral' },
            },
          },
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "text": "{"temperature":72,"condition":"sunny"}",
              "type": "text",
            },
          ],
          "role": "tool",
          "tool_call_id": "call-1",
        },
      ]
    `);
  });

  it('should use part-level cache control for single-part tool message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'get_weather',
              output: {
                type: 'json',
                value: { temperature: 72, condition: 'sunny' },
              },
              providerOptions: {
                alibaba: {
                  cacheControl: { type: 'ephemeral' },
                },
              },
            },
          ],
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "text": "{"temperature":72,"condition":"sunny"}",
              "type": "text",
            },
          ],
          "role": "tool",
          "tool_call_id": "call-1",
        },
      ]
    `);
  });

  it('should prefer part-level over message-level cache control for single-part tool message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'get_weather',
              output: {
                type: 'json',
                value: { temperature: 72, condition: 'sunny' },
              },
              providerOptions: {
                alibaba: {
                  cacheControl: { type: 'ephemeral' },
                },
              },
            },
          ],
          providerOptions: {
            alibaba: {
              cacheControl: { type: 'should-not-use' },
            },
          },
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "text": "{"temperature":72,"condition":"sunny"}",
              "type": "text",
            },
          ],
          "role": "tool",
          "tool_call_id": "call-1",
        },
      ]
    `);
  });

  it('should apply message-level cache control to last part of multi-part tool message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'get_weather',
              output: {
                type: 'json',
                value: { temperature: 72, condition: 'sunny' },
              },
            },
            {
              type: 'tool-result',
              toolCallId: 'call-2',
              toolName: 'get_time',
              output: {
                type: 'text',
                value: '2:30 PM',
              },
            },
          ],
          providerOptions: {
            alibaba: {
              cacheControl: { type: 'ephemeral' },
            },
          },
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": "{"temperature":72,"condition":"sunny"}",
          "role": "tool",
          "tool_call_id": "call-1",
        },
        {
          "content": [
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "text": "2:30 PM",
              "type": "text",
            },
          ],
          "role": "tool",
          "tool_call_id": "call-2",
        },
      ]
    `);
  });

  it('should use part-level cache control for multi-part tool message', () => {
    const validator = new CacheControlValidator();

    const result = convertToAlibabaChatMessages({
      prompt: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'get_weather',
              output: {
                type: 'json',
                value: { temperature: 72, condition: 'sunny' },
              },
            },
            {
              type: 'tool-result',
              toolCallId: 'call-2',
              toolName: 'get_time',
              output: {
                type: 'text',
                value: '2:30 PM',
              },
              providerOptions: {
                alibaba: {
                  cacheControl: { type: 'ephemeral' },
                },
              },
            },
          ],
        },
      ],
      cacheControlValidator: validator,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": "{"temperature":72,"condition":"sunny"}",
          "role": "tool",
          "tool_call_id": "call-1",
        },
        {
          "content": [
            {
              "cache_control": {
                "type": "ephemeral",
              },
              "text": "2:30 PM",
              "type": "text",
            },
          ],
          "role": "tool",
          "tool_call_id": "call-2",
        },
      ]
    `);
  });

  it('should throw for file parts with provider references', () => {
    expect(() =>
      convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                data: {
                  type: 'reference' as const,
                  reference: { alibaba: 'file-ref-123' },
                },
                mediaType: 'image/png',
              },
            ],
          },
        ],
      }),
    ).toThrow(
      "'file parts with provider references' functionality not supported",
    );
  });

  describe('video file parts', () => {
    it('should send a video URL as video_url', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'video/mp4',
                data: {
                  type: 'url',
                  url: new URL('https://example.com/clip.mp4'),
                },
              },
            ],
          },
        ],
      });

      expect((result[0].content as unknown[])[0]).toEqual({
        type: 'video_url',
        video_url: { url: 'https://example.com/clip.mp4' },
      });
    });

    it('should send inline video data as a base64 data URL', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'video/mp4',
                data: { type: 'data', data: 'AAAAGGZ0eXA=' },
              },
            ],
          },
        ],
      });

      expect((result[0].content as unknown[])[0]).toEqual({
        type: 'video_url',
        video_url: { url: 'data:video/mp4;base64,AAAAGGZ0eXA=' },
      });
    });

    it('should throw for file types other than image, audio, and video', () => {
      expect(() =>
        convertToAlibabaChatMessages({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  mediaType: 'application/pdf',
                  data: { type: 'data', data: 'JVBERi0=' },
                },
              ],
            },
          ],
        }),
      ).toThrow(
        "'Only image, audio, and video file parts are supported' functionality not supported",
      );
    });
  });

  describe('audio file parts', () => {
    function convertAudioPart(
      part: Omit<LanguageModelV4FilePart, 'type'>,
    ): unknown {
      const result = convertToAlibabaChatMessages({
        prompt: [{ role: 'user', content: [{ type: 'file', ...part }] }],
      });
      return (result[0].content as unknown[])[0];
    }

    it('should send an audio URL as input_audio', () => {
      expect(
        convertAudioPart({
          mediaType: 'audio/wav',
          data: { type: 'url', url: new URL('https://example.com/speech.wav') },
        }),
      ).toEqual({
        type: 'input_audio',
        input_audio: { data: 'https://example.com/speech.wav', format: 'wav' },
      });
    });

    it('should send inline audio as a data URL without a media type', () => {
      expect(
        convertAudioPart({
          mediaType: 'audio/wav',
          data: { type: 'data', data: 'UklGRg==' },
        }),
      ).toEqual({
        type: 'input_audio',
        input_audio: { data: 'data:;base64,UklGRg==', format: 'wav' },
      });
    });

    it('should map audio/mpeg to the mp3 format', () => {
      expect(
        convertAudioPart({
          mediaType: 'audio/mpeg',
          data: { type: 'url', url: new URL('https://example.com/speech.mp3') },
        }),
      ).toMatchObject({ input_audio: { format: 'mp3' } });
    });

    it('should detect the format of inline audio with a wildcard media type', () => {
      expect(
        convertAudioPart({
          mediaType: 'audio/*',
          data: { type: 'data', data: '//uQAA==' },
        }),
      ).toMatchObject({ input_audio: { format: 'mp3' } });
    });
  });

  describe('top-level-only media type resolution', () => {
    const pngBase64 = 'iVBORw0KGgo=';

    it('passes full image/png through unchanged for inline data', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'image/png',
                data: { type: 'data', data: pngBase64 },
              },
            ],
          },
        ],
      });

      expect((result[0].content as unknown[])[0]).toEqual({
        type: 'image_url',
        image_url: { url: `data:image/png;base64,${pngBase64}` },
      });
    });

    it('detects image subtype from inline bytes for top-level "image"', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'image',
                data: { type: 'data', data: pngBase64 },
              },
            ],
          },
        ],
      });

      expect((result[0].content as unknown[])[0]).toEqual({
        type: 'image_url',
        image_url: { url: `data:image/png;base64,${pngBase64}` },
      });
    });

    it('passes through URL source for top-level-only image', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'image',
                data: {
                  type: 'url',
                  url: new URL('https://example.com/x.png'),
                },
              },
            ],
          },
        ],
      });

      expect((result[0].content as unknown[])[0]).toEqual({
        type: 'image_url',
        image_url: { url: 'https://example.com/x.png' },
      });
    });

    it('normalizes image/* wildcard via detection', () => {
      const result = convertToAlibabaChatMessages({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'image/*',
                data: { type: 'data', data: pngBase64 },
              },
            ],
          },
        ],
      });

      expect((result[0].content as unknown[])[0]).toEqual({
        type: 'image_url',
        image_url: { url: `data:image/png;base64,${pngBase64}` },
      });
    });
  });
});
