import { describe, it, expect } from 'vitest';
import vm from 'node:vm';
import {
  formatInputMessages,
  formatModelMessages,
  formatOutputContent,
  formatOutputMessages,
  formatObjectOutputMessages,
  formatSystemInstructions,
  extractSystemFromPrompt,
  mapProviderName,
  mapOperationName,
} from './gen-ai-format-messages';
import type { LanguageModelV4Prompt } from '@ai-sdk/provider';

describe('mapProviderName', () => {
  it('should map known providers to well-known values', () => {
    expect({
      anthropic: mapProviderName('anthropic.messages'),
      openai: mapProviderName('openai.chat'),
      googleGemini: mapProviderName('google.generative-ai'),
      mistral: mapProviderName('mistral.chat'),
      groq: mapProviderName('groq.chat'),
      deepseek: mapProviderName('deepseek.chat'),
    }).toMatchInlineSnapshot(`
      {
        "anthropic": "anthropic",
        "deepseek": "deepseek",
        "googleGemini": "gcp.gemini",
        "groq": "groq",
        "mistral": "mistral_ai",
        "openai": "openai",
      }
    `);
  });

  it('should map google vertex provider strings', () => {
    expect({
      vertexChat: mapProviderName('google.vertex.chat'),
      vertexEmbedding: mapProviderName('google.vertex.embedding'),
      vertexImage: mapProviderName('google.vertex.image'),
      googleVertex: mapProviderName('google-vertex'),
    }).toMatchInlineSnapshot(`
      {
        "googleVertex": "gcp.vertex_ai",
        "vertexChat": "gcp.vertex_ai",
        "vertexEmbedding": "gcp.vertex_ai",
        "vertexImage": "gcp.vertex_ai",
      }
    `);
  });

  it('should map bare google prefix to gcp.gemini', () => {
    expect(mapProviderName('google.chat')).toMatchInlineSnapshot(
      `"gcp.gemini"`,
    );
  });

  it('should map bedrock provider', () => {
    expect({
      amazonBedrock: mapProviderName('amazon-bedrock.chat'),
      bedrock: mapProviderName('bedrock.chat'),
    }).toMatchInlineSnapshot(`
      {
        "amazonBedrock": "aws.bedrock",
        "bedrock": "aws.bedrock",
      }
    `);
  });

  it('should map azure providers', () => {
    expect({
      azureChat: mapProviderName('azure.chat'),
      azureOpenai: mapProviderName('azure-openai.chat'),
    }).toMatchInlineSnapshot(`
      {
        "azureChat": "azure.ai.inference",
        "azureOpenai": "azure.ai.openai",
      }
    `);
  });

  it('should return the original string for unknown providers', () => {
    expect(mapProviderName('custom-provider.chat')).toMatchInlineSnapshot(
      `"custom-provider.chat"`,
    );
  });
});

describe('mapOperationName', () => {
  it('should map generateText/streamText to invoke_agent', () => {
    expect({
      generateText: mapOperationName('ai.generateText'),
      streamText: mapOperationName('ai.streamText'),
      workflowAgent: mapOperationName('ai.workflowAgent.stream'),
      harness: mapOperationName('ai.harness'),
    }).toMatchInlineSnapshot(`
      {
        "generateText": "invoke_agent",
        "harness": "invoke_agent",
        "streamText": "invoke_agent",
        "workflowAgent": "invoke_agent",
      }
    `);
  });

  it('should map generateObject/streamObject to invoke_agent', () => {
    expect({
      generateObject: mapOperationName('ai.generateObject'),
      streamObject: mapOperationName('ai.streamObject'),
    }).toMatchInlineSnapshot(`
      {
        "generateObject": "invoke_agent",
        "streamObject": "invoke_agent",
      }
    `);
  });

  it('should map embed/embedMany to embeddings', () => {
    expect({
      embed: mapOperationName('ai.embed'),
      embedMany: mapOperationName('ai.embedMany'),
    }).toMatchInlineSnapshot(`
      {
        "embed": "embeddings",
        "embedMany": "embeddings",
      }
    `);
  });

  it('should map rerank to rerank', () => {
    expect(mapOperationName('ai.rerank')).toMatchInlineSnapshot(`"rerank"`);
  });

  it('should map batch operations to their custom operation names', () => {
    expect({
      startBatch: mapOperationName('ai.startBatch'),
      getBatchStatus: mapOperationName('ai.getBatchStatus'),
      cancelBatch: mapOperationName('ai.cancelBatch'),
      listBatches: mapOperationName('ai.listBatches'),
      getBatchResults: mapOperationName('ai.getBatchResults'),
    }).toMatchInlineSnapshot(`
      {
        "cancelBatch": "ai.cancelBatch",
        "getBatchResults": "ai.getBatchResults",
        "getBatchStatus": "ai.getBatchStatus",
        "listBatches": "ai.listBatches",
        "startBatch": "ai.startBatch",
      }
    `);
  });

  it('should return the original string for unknown operations', () => {
    expect(mapOperationName('ai.unknown')).toMatchInlineSnapshot(
      `"ai.unknown"`,
    );
  });
});

describe('formatSystemInstructions', () => {
  it('should format a system string into SemConv system instructions', () => {
    expect(formatSystemInstructions('You are a helpful assistant.'))
      .toMatchInlineSnapshot(`
      [
        {
          "content": "You are a helpful assistant.",
          "type": "text",
        },
      ]
    `);
  });
});

describe('extractSystemFromPrompt', () => {
  it('should extract system message from prompt', () => {
    const prompt: LanguageModelV4Prompt = [
      { role: 'system', content: 'Be helpful' },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hello' }],
      },
    ];
    expect(extractSystemFromPrompt(prompt)).toMatchInlineSnapshot(
      `"Be helpful"`,
    );
  });

  it('should return undefined when no system message', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hello' }],
      },
    ];
    expect(extractSystemFromPrompt(prompt)).toMatchInlineSnapshot(`undefined`);
  });
});

describe('formatInputMessages', () => {
  it('should convert user text messages', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [{ type: 'text', text: 'What is the weather?' }],
      },
    ];
    expect(formatInputMessages(prompt)).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "content": "What is the weather?",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should preserve system messages in prompt order', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [{ type: 'text', text: 'First' }],
      },
      { role: 'system', content: 'Be helpful' },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Second' }],
      },
    ];
    expect(formatInputMessages(prompt)).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "content": "First",
              "type": "text",
            },
          ],
          "role": "user",
        },
        {
          "parts": [
            {
              "content": "Be helpful",
              "type": "text",
            },
          ],
          "role": "system",
        },
        {
          "parts": [
            {
              "content": "Second",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should convert assistant messages with tool calls', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call_123',
            toolName: 'get_weather',
            input: { city: 'Paris' },
          },
        ],
      },
    ];
    expect(formatInputMessages(prompt)).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "arguments": {
                "city": "Paris",
              },
              "id": "call_123",
              "name": "get_weather",
              "type": "tool_call",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should convert tool result messages', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call_123',
            toolName: 'get_weather',
            output: { type: 'text', value: 'Sunny, 72°F' },
          },
        ],
      },
    ];
    expect(formatInputMessages(prompt)).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "id": "call_123",
              "response": "Sunny, 72°F",
              "type": "tool_call_response",
            },
          ],
          "role": "tool",
        },
      ]
    `);
  });

  it('should base64-encode binary file data in content tool result outputs', () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xff]);
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call_file',
            toolName: 'viewImage',
            output: {
              type: 'content',
              value: [
                { type: 'text', text: 'Captured image:' },
                {
                  type: 'file',
                  mediaType: 'image/png',
                  filename: 'capture.png',
                  data: { type: 'data', data: bytes },
                },
              ],
            },
          },
        ],
      },
    ];

    expect(formatInputMessages(prompt)).toEqual([
      {
        role: 'tool',
        parts: [
          {
            type: 'tool_call_response',
            id: 'call_file',
            response: {
              type: 'content',
              value: [
                { type: 'text', text: 'Captured image:' },
                {
                  type: 'file',
                  mediaType: 'image/png',
                  filename: 'capture.png',
                  data: { type: 'data', data: 'iVBOR///' },
                },
              ],
            },
          },
        ],
      },
    ]);
    expect(
      (
        (prompt[0] as Extract<LanguageModelV4Prompt[number], { role: 'tool' }>)
          .content[0] as {
          output: { value: Array<{ data?: { data?: unknown } }> };
        }
      ).output.value[1].data?.data,
    ).toBe(bytes);
  });

  it('should convert file parts to blob parts', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: { type: 'data' as const, data: 'base64data' },
            mediaType: 'image/png',
          },
        ],
      },
    ];
    expect(formatInputMessages(prompt)).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "content": "base64data",
              "mime_type": "image/png",
              "modality": "image",
              "type": "blob",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should convert URL file parts to uri parts', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'url' as const,
              url: new URL('https://example.com/image.png'),
            },
            mediaType: 'image/png',
          },
        ],
      },
    ];
    expect(formatInputMessages(prompt)).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "mime_type": "image/png",
              "modality": "image",
              "type": "uri",
              "uri": "https://example.com/image.png",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should convert reasoning parts', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'Let me think about this...',
          },
        ],
      },
    ];
    expect(formatInputMessages(prompt)).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "content": "Let me think about this...",
              "type": "reasoning",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should mark Anthropic compaction text parts in assistant messages only', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Context summary',
            providerOptions: { anthropic: { type: 'compaction' } },
          },
        ],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: 'Summary of the earlier conversation.',
            providerOptions: {
              anthropic: {
                type: 'compaction',
                signature: 'compaction-signature',
              },
            },
          },
          {
            type: 'text',
            text: 'Ordinary reply',
            providerOptions: {
              anthropic: { cacheControl: { type: 'ephemeral' } },
            },
          },
        ],
      },
    ];

    expect(formatInputMessages(prompt)).toEqual([
      {
        role: 'user',
        parts: [{ type: 'text', content: 'Context summary' }],
      },
      {
        role: 'assistant',
        parts: [
          {
            type: 'text',
            content: 'Summary of the earlier conversation.',
            providerMetadata: { anthropic: { type: 'compaction' } },
          },
          { type: 'text', content: 'Ordinary reply' },
        ],
      },
    ]);
  });
});

describe('formatOutputMessages', () => {
  it('should format text-only output', () => {
    expect(
      formatOutputMessages({
        text: 'Hello world',
        finishReason: 'stop',
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "finish_reason": "stop",
          "parts": [
            {
              "content": "Hello world",
              "type": "text",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should format output with reasoning', () => {
    expect(
      formatOutputMessages({
        text: 'The answer is 42',
        reasoning: [{ text: 'Let me think...' }],
        finishReason: 'stop',
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "finish_reason": "stop",
          "parts": [
            {
              "content": "Let me think...",
              "type": "reasoning",
            },
            {
              "content": "The answer is 42",
              "type": "text",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should format output with tool calls', () => {
    expect(
      formatOutputMessages({
        toolCalls: [
          {
            toolCallId: 'call_abc',
            toolName: 'get_weather',
            input: { city: 'Paris' },
          },
        ],
        finishReason: 'tool-calls',
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "finish_reason": "tool_call",
          "parts": [
            {
              "arguments": {
                "city": "Paris",
              },
              "id": "call_abc",
              "name": "get_weather",
              "type": "tool_call",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should format output with tool results', () => {
    expect(
      formatOutputMessages({
        toolResults: [
          {
            toolCallId: 'call_abc',
            output: { temperature: 21 },
          },
        ],
        finishReason: 'stop',
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "finish_reason": "stop",
          "parts": [
            {
              "id": "call_abc",
              "response": {
                "temperature": 21,
              },
              "type": "tool_call_response",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should format output with files', () => {
    expect(
      formatOutputMessages({
        files: [{ mediaType: 'image/png', base64: 'abc123' }],
        finishReason: 'stop',
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "finish_reason": "stop",
          "parts": [
            {
              "content": "abc123",
              "mime_type": "image/png",
              "modality": "image",
              "type": "blob",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should combine reasoning, text, tool calls, and files', () => {
    expect(
      formatOutputMessages({
        text: 'Here is the result',
        reasoning: [{ text: 'Thinking...' }],
        toolCalls: [
          {
            toolCallId: 'tc1',
            toolName: 'search',
            input: { q: 'test' },
          },
        ],
        files: [{ mediaType: 'image/jpeg', base64: 'data' }],
        finishReason: 'stop',
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "finish_reason": "stop",
          "parts": [
            {
              "content": "Thinking...",
              "type": "reasoning",
            },
            {
              "content": "Here is the result",
              "type": "text",
            },
            {
              "arguments": {
                "q": "test",
              },
              "id": "tc1",
              "name": "search",
              "type": "tool_call",
            },
            {
              "content": "data",
              "mime_type": "image/jpeg",
              "modality": "image",
              "type": "blob",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should map finish reasons correctly', () => {
    expect({
      stop: formatOutputMessages({ finishReason: 'stop' })[0].finish_reason,
      length: formatOutputMessages({ finishReason: 'length' })[0].finish_reason,
      toolCalls: formatOutputMessages({ finishReason: 'tool-calls' })[0]
        .finish_reason,
      contentFilter: formatOutputMessages({ finishReason: 'content-filter' })[0]
        .finish_reason,
    }).toMatchInlineSnapshot(`
      {
        "contentFilter": "content_filter",
        "length": "length",
        "stop": "stop",
        "toolCalls": "tool_call",
      }
    `);
  });
});

describe('formatObjectOutputMessages', () => {
  it('should format object output as text content', () => {
    expect(
      formatObjectOutputMessages({
        objectText: '{"name":"test"}',
        finishReason: 'stop',
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "finish_reason": "stop",
          "parts": [
            {
              "content": "{"name":"test"}",
              "type": "text",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });
});

describe('formatModelMessages', () => {
  it('should convert a prompt string to a user message', () => {
    expect(formatModelMessages({ prompt: 'Hello', messages: undefined }))
      .toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "content": "Hello",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should convert ModelMessage array from prompt', () => {
    expect(
      formatModelMessages({
        prompt: [
          { role: 'user', content: 'Hi there' },
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'tc1',
                toolName: 'weather',
                input: { city: 'NYC' },
              },
            ],
          },
        ],
        messages: undefined,
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "content": "Hi there",
              "type": "text",
            },
          ],
          "role": "user",
        },
        {
          "parts": [
            {
              "arguments": {
                "city": "NYC",
              },
              "id": "tc1",
              "name": "weather",
              "type": "tool_call",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should preserve system messages in message order', () => {
    expect(
      formatModelMessages({
        prompt: undefined,
        messages: [
          { role: 'user', content: 'First' },
          { role: 'system', content: 'Be helpful' },
          { role: 'user', content: 'Second' },
        ],
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "content": "First",
              "type": "text",
            },
          ],
          "role": "user",
        },
        {
          "parts": [
            {
              "content": "Be helpful",
              "type": "text",
            },
          ],
          "role": "system",
        },
        {
          "parts": [
            {
              "content": "Second",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should convert tool messages', () => {
    expect(
      formatModelMessages({
        prompt: undefined,
        messages: [
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'tc1',
                toolName: 'weather',
                output: { type: 'text', value: 'Sunny' },
              },
            ],
          },
        ],
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "id": "tc1",
              "response": "Sunny",
              "type": "tool_call_response",
            },
          ],
          "role": "tool",
        },
      ]
    `);
  });

  it('should base64-encode binary data in model tool-result content outputs', () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xff]);
    const buffer = bytes.buffer;
    const nodeBuffer = Buffer.from(bytes);
    const crossRealmBytes = vm.runInNewContext(
      'new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xff])',
    ) as Uint8Array;

    expect(
      formatModelMessages({
        prompt: undefined,
        messages: [
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'tc_bytes',
                toolName: 'viewImage',
                output: {
                  type: 'content',
                  value: [
                    {
                      type: 'file',
                      mediaType: 'image/png',
                      data: { type: 'data', data: bytes },
                    },
                    {
                      type: 'file',
                      mediaType: 'image/png',
                      data: { type: 'data', data: buffer },
                    },
                    {
                      type: 'file',
                      mediaType: 'image/png',
                      data: { type: 'data', data: nodeBuffer },
                    },
                    {
                      type: 'file',
                      mediaType: 'image/png',
                      data: { type: 'data', data: crossRealmBytes },
                    },
                    {
                      type: 'file',
                      mediaType: 'application/pdf',
                      data: {
                        type: 'url',
                        url: new URL('https://example.com/doc.pdf'),
                      },
                    },
                    {
                      type: 'image-data',
                      mediaType: 'image/png',
                      data: bytes as unknown as string,
                    },
                  ],
                },
              },
            ],
          },
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'tc_assistant',
                toolName: 'viewFile',
                output: {
                  type: 'content',
                  value: [
                    {
                      type: 'file-data',
                      mediaType: 'application/pdf',
                      filename: 'report.pdf',
                      data: bytes as unknown as string,
                    },
                  ],
                },
              },
            ],
          },
        ],
      }),
    ).toEqual([
      {
        role: 'tool',
        parts: [
          {
            type: 'tool_call_response',
            id: 'tc_bytes',
            response: {
              type: 'content',
              value: [
                {
                  type: 'file',
                  mediaType: 'image/png',
                  data: { type: 'data', data: 'iVBOR///' },
                },
                {
                  type: 'file',
                  mediaType: 'image/png',
                  data: { type: 'data', data: 'iVBOR///' },
                },
                {
                  type: 'file',
                  mediaType: 'image/png',
                  data: { type: 'data', data: 'iVBOR///' },
                },
                {
                  type: 'file',
                  mediaType: 'image/png',
                  data: { type: 'data', data: 'iVBOR///' },
                },
                {
                  type: 'file',
                  mediaType: 'application/pdf',
                  data: {
                    type: 'url',
                    url: new URL('https://example.com/doc.pdf'),
                  },
                },
                {
                  type: 'image-data',
                  mediaType: 'image/png',
                  data: 'iVBOR///',
                },
              ],
            },
          },
        ],
      },
      {
        role: 'assistant',
        parts: [
          {
            type: 'tool_call_response',
            id: 'tc_assistant',
            response: {
              type: 'content',
              value: [
                {
                  type: 'file-data',
                  mediaType: 'application/pdf',
                  filename: 'report.pdf',
                  data: 'iVBOR///',
                },
              ],
            },
          },
        ],
      },
    ]);
  });

  it('should combine prompt and messages', () => {
    expect(
      formatModelMessages({
        prompt: 'First message',
        messages: [{ role: 'user', content: 'Second message' }],
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "content": "First message",
              "type": "text",
            },
          ],
          "role": "user",
        },
        {
          "parts": [
            {
              "content": "Second message",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should return empty array when both prompt and messages are undefined', () => {
    expect(
      formatModelMessages({ prompt: undefined, messages: undefined }),
    ).toMatchInlineSnapshot(`[]`);
  });

  it('should format all assistant content parts in order', () => {
    expect(
      formatModelMessages({
        prompt: undefined,
        messages: [
          {
            role: 'assistant',
            content: [
              { type: 'text', text: 'Before' },
              { type: 'reasoning', text: 'Thinking' },
              {
                type: 'reasoning-file',
                data: 'cmVhc29u',
                mediaType: 'image/png',
              },
              { type: 'custom', kind: 'anthropic.compaction' },
              { type: 'file', data: 'aW1hZ2U=', mediaType: 'image/jpeg' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'search',
                input: { q: 'test' },
              },
              {
                type: 'tool-result',
                toolCallId: 'call-1',
                toolName: 'search',
                output: { type: 'json', value: { hits: 1 } },
              },
              {
                type: 'tool-approval-request',
                approvalId: 'approval-1',
                toolCallId: 'call-2',
              },
              { type: 'text', text: 'After' },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-approval-response',
                approvalId: 'approval-1',
                approved: false,
                reason: 'not allowed',
              },
            ],
          },
        ],
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "parts": [
            {
              "content": "Before",
              "type": "text",
            },
            {
              "content": "Thinking",
              "type": "reasoning",
            },
            {
              "content": "cmVhc29u",
              "mime_type": "image/png",
              "modality": "image",
              "type": "blob",
            },
            {
              "kind": "anthropic.compaction",
              "type": "custom",
            },
            {
              "content": "aW1hZ2U=",
              "mime_type": "image/jpeg",
              "modality": "image",
              "type": "blob",
            },
            {
              "arguments": {
                "q": "test",
              },
              "id": "call-1",
              "name": "search",
              "type": "tool_call",
            },
            {
              "id": "call-1",
              "response": {
                "hits": 1,
              },
              "type": "tool_call_response",
            },
            {
              "approval_id": "approval-1",
              "reason": undefined,
              "tool_call_id": "call-2",
              "type": "tool_approval_request",
            },
            {
              "content": "After",
              "type": "text",
            },
          ],
          "role": "assistant",
        },
        {
          "parts": [
            {
              "approval_id": "approval-1",
              "approved": false,
              "reason": "not allowed",
              "type": "tool_approval_response",
            },
          ],
          "role": "tool",
        },
      ]
    `);
  });

  it('should mark Anthropic compaction text parts in assistant messages only', () => {
    expect(
      formatModelMessages({
        prompt: undefined,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Context summary',
                providerOptions: { anthropic: { type: 'compaction' } },
              },
            ],
          },
          {
            role: 'assistant',
            content: [
              {
                type: 'text',
                text: 'Summary of the earlier conversation.',
                providerOptions: {
                  anthropic: {
                    type: 'compaction',
                    signature: 'compaction-signature',
                  },
                },
              },
              {
                type: 'text',
                text: 'Ordinary reply',
                providerOptions: {
                  anthropic: { cacheControl: { type: 'ephemeral' } },
                },
              },
              {
                type: 'custom',
                kind: 'openai.compaction',
                providerOptions: { openai: { itemId: 'cmp_1' } },
              },
            ],
          },
        ],
      }),
    ).toEqual([
      {
        role: 'user',
        parts: [{ type: 'text', content: 'Context summary' }],
      },
      {
        role: 'assistant',
        parts: [
          {
            type: 'text',
            content: 'Summary of the earlier conversation.',
            providerMetadata: { anthropic: { type: 'compaction' } },
          },
          { type: 'text', content: 'Ordinary reply' },
          { type: 'custom', kind: 'openai.compaction' },
        ],
      },
    ]);
  });
});

describe('formatOutputContent', () => {
  it('should preserve the order and boundaries of content parts', () => {
    expect(
      formatOutputContent({
        content: [
          { type: 'text', text: 'Summary of earlier work.' },
          { type: 'reasoning', text: 'I should look this up.' },
          { type: 'text', text: 'Looking it up now.' },
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'lookup',
            input: { id: 7 },
          },
        ],
        finishReason: 'tool-calls',
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "finish_reason": "tool_call",
          "parts": [
            {
              "content": "Summary of earlier work.",
              "type": "text",
            },
            {
              "content": "I should look this up.",
              "type": "reasoning",
            },
            {
              "content": "Looking it up now.",
              "type": "text",
            },
            {
              "arguments": {
                "id": 7,
              },
              "id": "call-1",
              "name": "lookup",
              "type": "tool_call",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should format all content part types', () => {
    const file = {
      base64: 'aW1hZ2U=',
      uint8Array: new Uint8Array(),
      mediaType: 'image/png',
    };
    const toolCall = {
      type: 'tool-call' as const,
      toolCallId: 'call-2',
      toolName: 'delete',
      input: {},
    };

    expect(
      formatOutputContent({
        content: [
          { type: 'reasoning', text: '' },
          { type: 'reasoning-file', file },
          { type: 'custom', kind: 'anthropic.compaction' },
          { type: 'file', file },
          {
            type: 'source',
            sourceType: 'url',
            id: 'source-1',
            url: 'https://example.com',
          },
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'search',
            input: {},
            output: { hits: 1 },
            providerExecuted: true,
          },
          {
            type: 'tool-error',
            toolCallId: 'call-3',
            toolName: 'search',
            input: {},
            error: new Error('search failed'),
          },
          {
            type: 'tool-approval-request',
            approvalId: 'approval-1',
            toolCall,
          },
          {
            type: 'tool-approval-response',
            approvalId: 'approval-1',
            toolCall,
            approved: false,
            reason: 'not allowed',
          },
        ],
        finishReason: 'stop',
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "finish_reason": "stop",
          "parts": [
            {
              "content": "",
              "type": "reasoning",
            },
            {
              "content": "aW1hZ2U=",
              "mime_type": "image/png",
              "modality": "image",
              "type": "blob",
            },
            {
              "kind": "anthropic.compaction",
              "type": "custom",
            },
            {
              "content": "aW1hZ2U=",
              "mime_type": "image/png",
              "modality": "image",
              "type": "blob",
            },
            {
              "id": "call-1",
              "response": {
                "hits": 1,
              },
              "type": "tool_call_response",
            },
            {
              "id": "call-3",
              "response": "Error: search failed",
              "type": "tool_call_response",
            },
            {
              "approval_id": "approval-1",
              "reason": undefined,
              "tool_call_id": "call-2",
              "type": "tool_approval_request",
            },
            {
              "approval_id": "approval-1",
              "approved": false,
              "reason": "not allowed",
              "type": "tool_approval_response",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should skip empty text parts without provider metadata', () => {
    expect(
      formatOutputContent({
        content: [
          { type: 'text', text: '' },
          { type: 'text', text: '', providerMetadata: { test: { a: 1 } } },
        ],
        finishReason: 'stop',
      })[0].parts,
    ).toMatchInlineSnapshot(`
      [
        {
          "content": "",
          "type": "text",
        },
      ]
    `);
  });

  it('should mark Anthropic compaction text parts', () => {
    expect(
      formatOutputContent({
        content: [
          {
            type: 'text',
            text: 'Summary of the earlier conversation.',
            providerMetadata: {
              anthropic: {
                type: 'compaction',
                signature: 'compaction-signature',
              },
            },
          },
          {
            type: 'text',
            text: 'Ordinary reply',
            providerMetadata: {
              anthropic: { cacheControl: { type: 'ephemeral' } },
            },
          },
          {
            type: 'custom',
            kind: 'openai.compaction',
            providerMetadata: { openai: { itemId: 'cmp_1' } },
          },
        ],
        finishReason: 'tool-calls',
      })[0].parts,
    ).toEqual([
      {
        type: 'text',
        content: 'Summary of the earlier conversation.',
        providerMetadata: { anthropic: { type: 'compaction' } },
      },
      { type: 'text', content: 'Ordinary reply' },
      { type: 'custom', kind: 'openai.compaction' },
    ]);
  });
});
