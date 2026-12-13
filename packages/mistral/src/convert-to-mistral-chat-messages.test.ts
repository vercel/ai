import { convertToMistralChatMessages } from './convert-to-mistral-chat-messages';
import { describe, it, expect } from 'vitest';

describe('user messages', () => {
  it('should convert messages with image parts', async () => {
    const { messages: result } = convertToMistralChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Hello' },
          {
            type: 'file',
            data: { type: 'data' as const, data: 'AAECAw==' },
            mediaType: 'image/png',
          },
        ],
      },
    ]);

    expect(result).toMatchSnapshot();
  });

  it('should convert messages with image parts from Uint8Array', async () => {
    const { messages: result } = convertToMistralChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Hi' },
          {
            type: 'file',
            data: { type: 'data' as const, data: new Uint8Array([0, 1, 2, 3]) },
            mediaType: 'image/png',
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "text": "Hi",
              "type": "text",
            },
            {
              "image_url": "data:image/png;base64,AAECAw==",
              "type": "image_url",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should convert messages with PDF file parts using URL', () => {
    const { messages: result } = convertToMistralChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Please analyze this document' },
          {
            type: 'file',
            data: {
              type: 'url' as const,
              url: new URL('https://example.com/document.pdf'),
            },
            mediaType: 'application/pdf',
          },
        ],
      },
    ]);

    expect(result).toMatchSnapshot();
  });

  it('should convert messages with PDF file parts from Uint8Array', () => {
    const { messages: result } = convertToMistralChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Analyze this PDF' },
          {
            type: 'file',
            data: { type: 'data' as const, data: new Uint8Array([0, 1, 2, 3]) },
            mediaType: 'application/pdf',
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "text": "Analyze this PDF",
              "type": "text",
            },
            {
              "document_url": "data:application/pdf;base64,AAECAw==",
              "type": "document_url",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should convert messages with reasoning content', () => {
    const { messages: result } = convertToMistralChatMessages([
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Let me think about this...' },
          { type: 'text', text: 'The answer is 42.' },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "closed": true,
              "thinking": [
                {
                  "text": "Let me think about this...",
                  "type": "text",
                },
              ],
              "type": "thinking",
            },
            {
              "text": "The answer is 42.",
              "type": "text",
            },
          ],
          "prefix": true,
          "role": "assistant",
          "tool_calls": undefined,
        },
      ]
    `);
  });

  it('should preserve the ordering of interleaved reasoning and text content', () => {
    const { messages: result } = convertToMistralChatMessages([
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'First thought.' },
          { type: 'text', text: 'Partial answer.' },
          { type: 'reasoning', text: 'Second thought.' },
          { type: 'text', text: 'Final answer.' },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Continue.' }],
      },
    ]);

    expect(result[0]).toEqual({
      role: 'assistant',
      content: [
        {
          type: 'thinking',
          thinking: [{ type: 'text', text: 'First thought.' }],
          closed: true,
        },
        { type: 'text', text: 'Partial answer.' },
        {
          type: 'thinking',
          thinking: [{ type: 'text', text: 'Second thought.' }],
          closed: true,
        },
        { type: 'text', text: 'Final answer.' },
      ],
      prefix: undefined,
      tool_calls: undefined,
    });
  });
});

describe('tool calls', () => {
  it('should stringify arguments to tool calls', () => {
    const { messages: result } = convertToMistralChatMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            input: { key: 'arg-value' },
            toolCallId: 'tool-call-id-1',
            toolName: 'tool-1',
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tool-call-id-1',
            toolName: 'tool-1',
            output: { type: 'json', value: { key: 'result-value' } },
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": "",
          "prefix": undefined,
          "role": "assistant",
          "tool_calls": [
            {
              "function": {
                "arguments": "{"key":"arg-value"}",
                "name": "tool-1",
              },
              "id": "tool-call-id-1",
              "type": "function",
            },
          ],
        },
        {
          "content": "{"key":"result-value"}",
          "name": "tool-1",
          "role": "tool",
          "tool_call_id": "tool-call-id-1",
        },
      ]
    `);
  });

  it('should handle text output format', () => {
    const { messages: result } = convertToMistralChatMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            input: { query: 'test' },
            toolCallId: 'tool-call-id-2',
            toolName: 'text-tool',
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tool-call-id-2',
            toolName: 'text-tool',
            output: { type: 'text', value: 'This is a text response' },
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": "",
          "prefix": undefined,
          "role": "assistant",
          "tool_calls": [
            {
              "function": {
                "arguments": "{"query":"test"}",
                "name": "text-tool",
              },
              "id": "tool-call-id-2",
              "type": "function",
            },
          ],
        },
        {
          "content": "This is a text response",
          "name": "text-tool",
          "role": "tool",
          "tool_call_id": "tool-call-id-2",
        },
      ]
    `);
  });

  it('should handle content output format', () => {
    const { messages: result, warnings } = convertToMistralChatMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            input: { query: 'generate image' },
            toolCallId: 'tool-call-id-3',
            toolName: 'image-tool',
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tool-call-id-3',
            toolName: 'image-tool',
            output: {
              type: 'content',
              value: [
                { type: 'text', text: 'Here is the result:' },
                {
                  type: 'file',
                  data: { type: 'data', data: 'base64data' },
                  mediaType: 'image/png',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": "",
          "prefix": undefined,
          "role": "assistant",
          "tool_calls": [
            {
              "function": {
                "arguments": "{"query":"generate image"}",
                "name": "image-tool",
              },
              "id": "tool-call-id-3",
              "type": "function",
            },
          ],
        },
        {
          "content": [
            {
              "text": "Here is the result:",
              "type": "text",
            },
            {
              "image_url": "data:image/png;base64,base64data",
              "type": "image_url",
            },
          ],
          "name": "image-tool",
          "role": "tool",
          "tool_call_id": "tool-call-id-3",
        },
      ]
    `);
    expect(warnings).toEqual([]);
  });

  it('should convert PDF and image URLs and data in content tool outputs', () => {
    const { messages, warnings } = convertToMistralChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tool-call-id-pdf',
            toolName: 'read-file',
            output: {
              type: 'content',
              value: [
                {
                  type: 'file',
                  data: {
                    type: 'url',
                    url: new URL('https://example.com/document.pdf'),
                  },
                  mediaType: 'application/pdf',
                },
                {
                  type: 'file',
                  data: {
                    type: 'data',
                    data: new Uint8Array([0, 1, 2, 3]),
                  },
                  mediaType: 'application/pdf',
                },
                {
                  type: 'file',
                  data: {
                    type: 'url',
                    url: new URL('https://example.com/image.png'),
                  },
                  mediaType: 'image/png',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'tool',
        name: 'read-file',
        tool_call_id: 'tool-call-id-pdf',
        content: [
          {
            type: 'document_url',
            document_url: 'https://example.com/document.pdf',
          },
          {
            type: 'document_url',
            document_url: 'data:application/pdf;base64,AAECAw==',
          },
          {
            type: 'image_url',
            image_url: 'https://example.com/image.png',
          },
        ],
      },
    ]);
    expect(warnings).toEqual([]);
  });

  it.each(['text/plain', 'text', 'text/*', 'image'])(
    'should drop and warn for %s content output files',
    mediaType => {
      const filePart = {
        type: 'file' as const,
        data: { type: 'data' as const, data: 'aGVsbG8=' },
        mediaType,
      };

      const { messages, warnings } = convertToMistralChatMessages([
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'tool-call-id-unsupported',
              toolName: 'read-file',
              output: { type: 'content', value: [filePart] },
            },
          ],
        },
      ]);

      expect(messages).toEqual([
        {
          role: 'tool',
          name: 'read-file',
          tool_call_id: 'tool-call-id-unsupported',
          content: [],
        },
      ]);
      expect(warnings).toEqual([
        {
          type: 'other',
          message: `unsupported tool content part type: file with media type: ${mediaType}`,
        },
      ]);
    },
  );

  it('should drop and warn for reference, text file, and custom parts while preserving supported parts', () => {
    const referencePart = {
      type: 'file' as const,
      data: {
        type: 'reference' as const,
        reference: { mistral: 'file-123' },
      },
      mediaType: 'application/pdf',
    };
    const textFilePart = {
      type: 'file' as const,
      data: { type: 'text' as const, text: 'plain text content' },
      mediaType: 'text/plain',
    };
    const customPart = {
      type: 'custom' as const,
      providerOptions: { mistral: { custom: true } },
    };

    const { messages, warnings } = convertToMistralChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tool-call-id-other',
            toolName: 'read-file',
            output: {
              type: 'content',
              value: [
                { type: 'text', text: 'Kept text' },
                referencePart,
                textFilePart,
                customPart,
              ],
            },
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'tool',
        name: 'read-file',
        tool_call_id: 'tool-call-id-other',
        content: [{ type: 'text', text: 'Kept text' }],
      },
    ]);
    expect(warnings).toEqual([
      {
        type: 'other',
        message:
          'unsupported tool content part type: file with data type: reference',
      },
      {
        type: 'other',
        message:
          'unsupported tool content part type: file with data type: text',
      },
      {
        type: 'other',
        message: 'unsupported custom tool content part',
      },
    ]);
  });

  it('should handle error output format', () => {
    const { messages: result } = convertToMistralChatMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            input: { query: 'test' },
            toolCallId: 'tool-call-id-4',
            toolName: 'error-tool',
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tool-call-id-4',
            toolName: 'error-tool',
            output: { type: 'error-text', value: 'Invalid input provided' },
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "content": "",
          "prefix": undefined,
          "role": "assistant",
          "tool_calls": [
            {
              "function": {
                "arguments": "{"query":"test"}",
                "name": "error-tool",
              },
              "id": "tool-call-id-4",
              "type": "function",
            },
          ],
        },
        {
          "content": "Invalid input provided",
          "name": "error-tool",
          "role": "tool",
          "tool_call_id": "tool-call-id-4",
        },
      ]
    `);
  });
});

describe('assistant messages', () => {
  it('should add prefix true to trailing assistant messages', () => {
    const { messages: result } = convertToMistralChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hello' }],
      },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Hello!' }],
      },
    ]);

    expect(result).toMatchSnapshot();
  });
});

describe('top-level-only media type resolution', () => {
  const pngBase64 = 'iVBORw0KGgo=';

  it('passes full image/png through unchanged for inline data', () => {
    const { messages: result } = convertToMistralChatMessages([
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
    ]);

    expect((result[0].content as unknown[])[0]).toEqual({
      type: 'image_url',
      image_url: `data:image/png;base64,${pngBase64}`,
    });
  });

  it('detects image subtype from inline bytes for top-level "image"', () => {
    const { messages: result } = convertToMistralChatMessages([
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
    ]);

    expect((result[0].content as unknown[])[0]).toEqual({
      type: 'image_url',
      image_url: `data:image/png;base64,${pngBase64}`,
    });
  });

  it('throws for top-level-only application with URL source', () => {
    expect(() =>
      convertToMistralChatMessages([
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'application',
              data: {
                type: 'url',
                url: new URL('https://example.com/x.pdf'),
              },
            },
          ],
        },
      ]),
    ).toThrow('Only images and PDF file parts are supported');
  });

  it('normalizes image/* wildcard via detection', () => {
    const { messages: result } = convertToMistralChatMessages([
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
    ]);

    expect((result[0].content as unknown[])[0]).toEqual({
      type: 'image_url',
      image_url: `data:image/png;base64,${pngBase64}`,
    });
  });

  describe('tool argument and output serialization resilience', () => {
    it('preserves string tool call arguments without double-stringifying', () => {
      const { messages: result } = convertToMistralChatMessages([
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'search',
              input: '{"query":"paris","limit":5}',
            },
          ],
        },
      ]);

      expect(result[0]).toEqual({
        role: 'assistant',
        content: '',
        prefix: true,
        tool_calls: [
          {
            id: 'call-1',
            type: 'function',
            function: {
              name: 'search',
              arguments: '{"query":"paris","limit":5}',
            },
          },
        ],
      });
    });

    it.each(['{"query":', 'unparseable'])(
      'preserves malformed argument replay: %s',
      input => {
        const { messages: result } = convertToMistralChatMessages([
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'search',
                input,
              },
            ],
          },
        ]);

        expect(result[0]).toEqual({
          role: 'assistant',
          content: '',
          prefix: true,
          tool_calls: [
            {
              id: 'call-1',
              type: 'function',
              function: {
                name: 'search',
                arguments: JSON.stringify(input),
              },
            },
          ],
        });
      },
    );

    it('safely serializes BigInt and circular structures in tool call arguments', () => {
      const cyclicInput: any = { id: 12345678901234567890n };
      cyclicInput.self = cyclicInput;

      const { messages: result } = convertToMistralChatMessages([
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-2',
              toolName: 'process',
              input: cyclicInput,
            },
          ],
        },
      ]);

      const message = result[0];
      if (message.role !== 'assistant') {
        throw new Error('expected an assistant message');
      }
      const args = message.tool_calls?.[0].function.arguments;
      expect(args).toContain('"id":"12345678901234567890"');
      expect(args).toContain('"self":"[Circular]"');
    });

    it('safely serializes BigInt and circular structures in tool responses', () => {
      const cyclicOutput: any = { count: 999999999999999999n };
      cyclicOutput.self = cyclicOutput;

      const { messages: result } = convertToMistralChatMessages([
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-3',
              toolName: 'getData',
              output: {
                type: 'json',
                value: cyclicOutput,
              },
            },
          ],
        },
      ]);

      const content = result[0].content as string;
      expect(content).toContain('"count":"999999999999999999"');
      expect(content).toContain('"self":"[Circular]"');
    });

    it('preserves reused non-circular objects in tool outputs', () => {
      const shared = { city: 'Paris' };

      const { messages: result } = convertToMistralChatMessages([
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-4',
              toolName: 'getData',
              output: {
                type: 'json',
                value: { first: shared, second: shared },
              },
            },
          ],
        },
      ]);

      const content = result[0].content as string;
      expect(content).toContain('"first":{"city":"Paris"}');
      expect(content).toContain('"second":{"city":"Paris"}');
      expect(content).not.toContain('[Circular]');
    });
  });
});
