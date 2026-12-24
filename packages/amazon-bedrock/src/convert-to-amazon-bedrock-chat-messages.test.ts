import type { SharedV4Warning } from '@ai-sdk/provider';
import type { AmazonBedrockReasoningMetadata } from './amazon-bedrock-chat-language-model';
import { convertToAmazonBedrockChatMessages } from './convert-to-amazon-bedrock-chat-messages';
import { describe, it, expect } from 'vitest';

describe('foreign provider history', () => {
  it.each(['google', 'vertex', 'googleVertex'])(
    'trims prefill before empty %s signature text',
    async namespace => {
      const { messages } = await convertToAmazonBedrockChatMessages([
        {
          role: 'assistant',
          content: [
            { type: 'text', text: 'Answer  ' },
            {
              type: 'text',
              text: '',
              providerOptions: { [namespace]: { thoughtSignature: 'opaque' } },
            },
          ],
        },
      ]);
      expect(messages).toEqual([
        { role: 'assistant', content: [{ text: 'Answer' }] },
      ]);
    },
  );

  it.each(['google', 'vertex', 'googleVertex'])(
    'omits empty %s signature text when reasoning is present',
    async namespace => {
      const { messages } = await convertToAmazonBedrockChatMessages([
        {
          role: 'assistant',
          content: [
            {
              type: 'reasoning',
              text: 'Foreign reasoning',
              providerOptions: {
                [namespace]: { thoughtSignature: 'reasoning' },
              },
            },
            { type: 'text', text: 'A' },
            {
              type: 'text',
              text: '',
              providerOptions: { [namespace]: { thoughtSignature: 'opaque' } },
            },
            { type: 'text', text: 'B' },
          ],
        },
      ]);
      expect(messages).toEqual([
        { role: 'assistant', content: [{ text: 'A' }, { text: 'B' }] },
      ]);
    },
  );
});

describe('system messages', () => {
  it('should combine multiple leading system messages into a single system message', async () => {
    const { system } = await convertToAmazonBedrockChatMessages([
      { role: 'system', content: 'Hello' },
      { role: 'system', content: 'World' },
    ]);

    expect(system).toEqual([{ text: 'Hello' }, { text: 'World' }]);
  });

  it('should throw an error if a system message is provided after a non-system message', async () => {
    await expect(
      convertToAmazonBedrockChatMessages([
        { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
        { role: 'system', content: 'World' },
      ]),
    ).rejects.toThrowError();
  });

  it('should set isSystemCachePoint when system message has cache point', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'system',
        content: 'Hello',
        providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
      },
    ]);

    expect(result).toEqual({
      system: [{ text: 'Hello' }, { cachePoint: { type: 'default' } }],
      messages: [],
    });
  });

  it('should add cache point with 5m TTL to system message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'system',
        content: 'Hello',
        providerOptions: {
          bedrock: { cachePoint: { type: 'default', ttl: '5m' } },
        },
      },
    ]);

    expect(result).toEqual({
      system: [
        { text: 'Hello' },
        { cachePoint: { type: 'default', ttl: '5m' } },
      ],
      messages: [],
    });
  });

  it('should add cache point with 1h TTL to system message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'system',
        content: 'Hello',
        providerOptions: {
          bedrock: { cachePoint: { type: 'default', ttl: '1h' } },
        },
      },
    ]);

    expect(result).toEqual({
      system: [
        { text: 'Hello' },
        { cachePoint: { type: 'default', ttl: '1h' } },
      ],
      messages: [],
    });
  });
});

describe('user messages', () => {
  it('should convert messages with image parts', async () => {
    const imageData = new Uint8Array([0, 1, 2, 3]);

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Hello' },
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(imageData).toString('base64'),
            },
            mediaType: 'image/png',
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          { text: 'Hello' },
          {
            image: {
              format: 'png',
              source: { bytes: 'AAECAw==' },
            },
          },
        ],
      },
    ]);
  });

  it('should convert image parts with S3 URLs', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Describe the image' },
          {
            type: 'file',
            data: {
              type: 'url' as const,
              url: new URL('s3://my-test-bucket/path/to/image.png'),
            },
            mediaType: 'image/png',
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          { text: 'Describe the image' },
          {
            image: {
              format: 'png',
              source: {
                s3Location: {
                  uri: 's3://my-test-bucket/path/to/image.png',
                },
              },
            },
          },
        ],
      },
    ]);
  });

  it('should convert messages with video parts', async () => {
    const videoData = new Uint8Array([0, 1, 2, 3]);

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Describe the video' },
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(videoData).toString('base64'),
            },
            mediaType: 'video/mp4',
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          { text: 'Describe the video' },
          {
            video: {
              format: 'mp4',
              source: { bytes: 'AAECAw==' },
            },
          },
        ],
      },
    ]);
  });

  it('should convert video parts with S3 URLs', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Describe the video' },
          {
            type: 'file',
            data: {
              type: 'url' as const,
              url: new URL('s3://my-test-bucket/path/to/video.mp4'),
            },
            mediaType: 'video/mp4',
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          { text: 'Describe the video' },
          {
            video: {
              format: 'mp4',
              source: {
                s3Location: {
                  uri: 's3://my-test-bucket/path/to/video.mp4',
                },
              },
            },
          },
        ],
      },
    ]);
  });

  it('should throw for unsupported video mime types', async () => {
    await expect(
      convertToAmazonBedrockChatMessages([
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: {
                type: 'data' as const,
                data: 'base64data',
              },
              mediaType: 'video/unsupported',
            },
          ],
        },
      ]),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[AI_UnsupportedFunctionalityError: Unsupported video mime type: video/unsupported, expected one of: video/x-matroska, video/quicktime, video/mp4, video/webm, video/x-flv, video/mpeg, video/mpg, video/wmv, video/x-ms-wmv, video/3gpp]`,
    );
  });

  it('should convert messages with document parts', async () => {
    const fileData = new Uint8Array([0, 1, 2, 3]);

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Hello' },
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(fileData).toString('base64'),
            },
            mediaType: 'application/pdf',
          },
        ],
      },
    ]);

    expect(messages).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "text": "Hello",
            },
            {
              "document": {
                "format": "pdf",
                "name": "document-1",
                "source": {
                  "bytes": "AAECAw==",
                },
              },
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should strip file extension when filename is provided', async () => {
    const fileData = new Uint8Array([0, 1, 2, 3]);

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Hello' },
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(fileData).toString('base64'),
            },
            mediaType: 'application/pdf',
            filename: 'custom-filename.pdf',
          },
        ],
      },
    ]);

    expect(messages).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "text": "Hello",
            },
            {
              "document": {
                "format": "pdf",
                "name": "custom-filename",
                "source": {
                  "bytes": "AAECAw==",
                },
              },
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should preserve filename without extension when provided', async () => {
    const fileData = new Uint8Array([0, 1, 2, 3]);

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(fileData).toString('base64'),
            },
            mediaType: 'application/pdf',
            filename: 'custom-filename',
          },
        ],
      },
    ]);

    expect(messages).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "document": {
                "format": "pdf",
                "name": "custom-filename",
                "source": {
                  "bytes": "AAECAw==",
                },
              },
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should sanitize document filenames to Bedrock-compatible names', async () => {
    const filenames = [
      "John's report.txt",
      'invoice #123.txt',
      'a&b.txt',
      'report,2026.txt',
      'résumé.txt',
      '분기보고서.txt',
      'Report -  Final.txt',
      'a\tb.txt',
      `${'a'.repeat(201)}.txt`,
      '.txt',
      'report (final) [v2]_draft.txt',
      'Smith & Co invoice.txt',
      'notes _ draft.txt',
    ];

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: filenames.map(filename => ({
          type: 'file' as const,
          data: {
            type: 'data' as const,
            data: 'base64data',
          },
          mediaType: 'application/pdf',
          filename,
        })),
      },
    ]);

    expect(
      messages[0].content.map(content =>
        'document' in content ? content.document.name : undefined,
      ),
    ).toEqual([
      'Johns report',
      'invoice 123',
      'ab',
      'report2026',
      'rsum',
      'document-1',
      'Report - Final',
      'a b',
      'a'.repeat(200),
      'document-2',
      'report (final) [v2]draft',
      'Smith Co invoice',
      'notes draft',
    ]);
  });

  it('keeps both tool results before a text attachment in the merged Converse message', async () => {
    const ids = ['tooluse_A', 'tooluse_B'];
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'assistant',
        content: ids.map(toolCallId => ({
          type: 'tool-call' as const,
          toolCallId,
          toolName: 'lookup',
          input: {},
        })),
      },
      {
        role: 'tool',
        content: ids.map(toolCallId => ({
          type: 'tool-result' as const,
          toolCallId,
          toolName: 'lookup',
          output: { type: 'json' as const, value: { ok: true } },
        })),
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Add a quote step' },
          {
            type: 'file',
            data: { type: 'text', text: 'Quote' },
            mediaType: 'text/plain',
            filename: 'template.html',
          },
        ],
      },
    ]);

    expect(messages).toMatchObject([
      { role: 'assistant' },
      {
        role: 'user',
        content: [
          { toolResult: { toolUseId: 'tooluse_A' } },
          { toolResult: { toolUseId: 'tooluse_B' } },
          { text: 'Add a quote step' },
          {
            document: {
              format: 'txt',
              name: 'template',
              source: { bytes: 'UXVvdGU=' },
            },
          },
        ],
      },
    ]);
  });

  it('should sanitize filenames for text document data', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: { type: 'text', text: 'Hello' },
            mediaType: 'text/plain',
            filename: "John's  report.txt",
          },
        ],
      },
    ]);

    expect(messages[0].content[0]).toEqual({
      document: {
        format: 'txt',
        name: 'Johns report',
        source: { bytes: 'SGVsbG8=' },
      },
    });
  });

  it('should make duplicate document names unique', async () => {
    const filenames = [
      'invoice.pdf',
      'invoice.pdf',
      'rates.v1.pdf',
      'rates.v2.pdf',
      '/workspace/.eve/attachments/ab12/a.pdf',
      'invoice (2).pdf',
      'document-1.pdf',
      undefined,
      `${'a'.repeat(201)}.pdf`,
      `${'a'.repeat(201)}.pdf`,
    ];

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: filenames.map(filename => ({
          type: 'file' as const,
          data: { type: 'data' as const, data: 'base64data' },
          mediaType: 'application/pdf',
          filename,
        })),
      },
    ]);

    expect(
      messages[0].content.map(content =>
        'document' in content ? content.document.name : undefined,
      ),
    ).toEqual([
      'invoice',
      'invoice (2)',
      'rates',
      'rates (2)',
      'workspace',
      'invoice (2) (2)',
      'document-1',
      'document-1 (2)',
      'a'.repeat(200),
      `${'a'.repeat(196)} (2)`,
    ]);
  });

  it('should make document names unique across messages and tool results', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: { type: 'data', data: 'base64data' },
            mediaType: 'application/pdf',
            filename: 'invoice.pdf',
          },
        ],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-123',
            toolName: 'read-file',
            input: {},
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-123',
            toolName: 'read-file',
            output: {
              type: 'content',
              value: [
                {
                  type: 'file',
                  data: { type: 'data', data: 'base64data' },
                  mediaType: 'application/pdf',
                  filename: 'invoice.pdf',
                },
              ],
            },
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: { type: 'data', data: 'base64data' },
            mediaType: 'application/pdf',
            filename: 'invoice.pdf',
          },
        ],
      },
    ]);

    expect(messages[0].content[0]).toMatchObject({
      document: { name: 'invoice' },
    });
    expect(messages[2].content[0]).toMatchObject({
      toolResult: { content: [{ document: { name: 'invoice (2)' } }] },
    });
    expect(messages[2].content[1]).toMatchObject({
      document: { name: 'invoice (3)' },
    });
  });

  it('should use consistent document names for prompt cache effectiveness', async () => {
    const fileData1 = new Uint8Array([0, 1, 2, 3]);
    const fileData2 = new Uint8Array([4, 5, 6, 7]);

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(fileData1).toString('base64'),
            },
            mediaType: 'application/pdf',
          },
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(fileData2).toString('base64'),
            },
            mediaType: 'application/pdf',
          },
        ],
      },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'OK' }],
      },
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(fileData1).toString('base64'),
            },
            mediaType: 'application/pdf',
          },
        ],
      },
    ]);

    expect(messages).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "document": {
                "format": "pdf",
                "name": "document-1",
                "source": {
                  "bytes": "AAECAw==",
                },
              },
            },
            {
              "document": {
                "format": "pdf",
                "name": "document-2",
                "source": {
                  "bytes": "BAUGBw==",
                },
              },
            },
          ],
          "role": "user",
        },
        {
          "content": [
            {
              "text": "OK",
            },
          ],
          "role": "assistant",
        },
        {
          "content": [
            {
              "document": {
                "format": "pdf",
                "name": "document-3",
                "source": {
                  "bytes": "AAECAw==",
                },
              },
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should extract the system message', async () => {
    const { system } = await convertToAmazonBedrockChatMessages([
      {
        role: 'system',
        content: 'Hello',
      },
    ]);

    expect(system).toEqual([{ text: 'Hello' }]);
  });

  it('should add cache point to user message content when specified', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hello' }],
        providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Hello' }, { cachePoint: { type: 'default' } }],
        },
      ],
      system: [],
    });
  });

  it('should add cache point with 5m TTL to user message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hello' }],
        providerOptions: {
          bedrock: { cachePoint: { type: 'default', ttl: '5m' } },
        },
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [
            { text: 'Hello' },
            { cachePoint: { type: 'default', ttl: '5m' } },
          ],
        },
      ],
      system: [],
    });
  });

  it('should add cache point with 1h TTL to user message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hello' }],
        providerOptions: {
          bedrock: { cachePoint: { type: 'default', ttl: '1h' } },
        },
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [
            { text: 'Hello' },
            { cachePoint: { type: 'default', ttl: '1h' } },
          ],
        },
      ],
      system: [],
    });
  });

  it('should convert text part to guardContent when guardContent provider option is true', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Grounding text',
            providerOptions: {
              amazonBedrock: {
                guardContent: true,
              },
            },
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          {
            guardContent: {
              text: {
                text: 'Grounding text',
              },
            },
          },
        ],
      },
    ]);
  });

  it('should convert text part to guardContent with qualifiers', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Grounding text',
            providerOptions: {
              amazonBedrock: {
                guardContent: true,
                guardContentQualifiers: ['grounding_source'],
              },
            },
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          {
            guardContent: {
              text: {
                text: 'Grounding text',
                qualifiers: ['grounding_source'],
              },
            },
          },
        ],
      },
    ]);
  });

  it('should convert text part to guardContent with multiple qualifiers', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Query text',
            providerOptions: {
              amazonBedrock: {
                guardContent: true,
                guardContentQualifiers: ['grounding_source', 'query'],
              },
            },
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          {
            guardContent: {
              text: {
                text: 'Query text',
                qualifiers: ['grounding_source', 'query'],
              },
            },
          },
        ],
      },
    ]);
  });

  it('should convert text part as normal text when guardContent is false', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Normal text',
            providerOptions: {
              amazonBedrock: {
                guardContent: false,
              },
            },
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [{ text: 'Normal text' }],
      },
    ]);
  });

  it('should convert text part as normal text when no provider options', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Normal text' }],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [{ text: 'Normal text' }],
      },
    ]);
  });

  it('should convert image part to guardContent when guardContent provider option is true', async () => {
    const imageData = new Uint8Array([0, 1, 2, 3]);

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(imageData).toString('base64'),
            },
            mediaType: 'image/png',
            providerOptions: {
              amazonBedrock: {
                guardContent: true,
              },
            },
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          {
            guardContent: {
              image: {
                format: 'png',
                source: { bytes: 'AAECAw==' },
              },
            },
          },
        ],
      },
    ]);
  });

  it('should convert image part as normal image when guardContent is false', async () => {
    const imageData = new Uint8Array([0, 1, 2, 3]);

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(imageData).toString('base64'),
            },
            mediaType: 'image/png',
            providerOptions: {
              amazonBedrock: {
                guardContent: false,
              },
            },
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          {
            image: {
              format: 'png',
              source: { bytes: 'AAECAw==' },
            },
          },
        ],
      },
    ]);
  });

  it('should convert image part as normal image when no provider options', async () => {
    const imageData = new Uint8Array([0, 1, 2, 3]);

    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(imageData).toString('base64'),
            },
            mediaType: 'image/png',
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          {
            image: {
              format: 'png',
              source: { bytes: 'AAECAw==' },
            },
          },
        ],
      },
    ]);
  });

  it('should throw for file parts with provider references', async () => {
    await expect(
      convertToAmazonBedrockChatMessages([
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: {
                type: 'reference' as const,
                reference: { bedrock: 'file-ref-123' },
              },
              mediaType: 'image/png',
            },
          ],
        },
      ]),
    ).rejects.toThrow(
      "'file parts with provider references' functionality not supported",
    );
  });

  it('should add cache point to user content part when specified', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Hello' },
          {
            type: 'text',
            text: 'cached',
            providerOptions: {
              bedrock: { cachePoint: { type: 'default', ttl: '5m' } },
            },
          },
          { type: 'text', text: 'World' },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [
            { text: 'Hello' },
            { text: 'cached' },
            { cachePoint: { type: 'default', ttl: '5m' } },
            { text: 'World' },
          ],
        },
      ],
      system: [],
    });
  });
});

describe('assistant messages', () => {
  it('should preserve the order of provider-executed tool calls and results', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Add 2 and 2, then add 3 and 3.' }],
      },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Running the additions.' },
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'add',
            input: { a: 2, b: 2 },
            providerExecuted: true,
          },
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'add',
            output: { type: 'json', value: { sum: 4 } },
          },
          {
            type: 'tool-call',
            toolCallId: 'call-2',
            toolName: 'add',
            input: { a: 3, b: 3 },
            providerExecuted: true,
          },
          {
            type: 'tool-result',
            toolCallId: 'call-2',
            toolName: 'add',
            output: { type: 'json', value: { sum: 6 } },
          },
          { type: 'text', text: 'The sums are 4 and 6.' },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Now add those sums together.' }],
      },
    ]);

    expect(result).toEqual({
      system: [],
      messages: [
        {
          role: 'user',
          content: [{ text: 'Add 2 and 2, then add 3 and 3.' }],
        },
        {
          role: 'assistant',
          content: [
            { text: 'Running the additions.' },
            {
              toolUse: {
                toolUseId: 'call-1',
                name: 'add',
                input: { a: 2, b: 2 },
              },
            },
          ],
        },
        {
          role: 'user',
          content: [
            {
              toolResult: {
                toolUseId: 'call-1',
                content: [{ text: '{"sum":4}' }],
              },
            },
          ],
        },
        {
          role: 'assistant',
          content: [
            {
              toolUse: {
                toolUseId: 'call-2',
                name: 'add',
                input: { a: 3, b: 3 },
              },
            },
          ],
        },
        {
          role: 'user',
          content: [
            {
              toolResult: {
                toolUseId: 'call-2',
                content: [{ text: '{"sum":6}' }],
              },
            },
          ],
        },
        {
          role: 'assistant',
          content: [{ text: 'The sums are 4 and 6.' }],
        },
        {
          role: 'user',
          content: [{ text: 'Now add those sums together.' }],
        },
      ],
    });
  });

  it('should combine a trailing provider-executed tool result with the next user message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'add',
            input: { a: 2, b: 2 },
            providerExecuted: true,
          },
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'add',
            output: { type: 'json', value: { sum: 4 } },
          },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Now double that.' }],
      },
    ]);

    expect(result).toEqual({
      system: [],
      messages: [
        {
          role: 'assistant',
          content: [
            {
              toolUse: {
                toolUseId: 'call-1',
                name: 'add',
                input: { a: 2, b: 2 },
              },
            },
          ],
        },
        {
          role: 'user',
          content: [
            {
              toolResult: {
                toolUseId: 'call-1',
                content: [{ text: '{"sum":4}' }],
              },
            },
            { text: 'Now double that.' },
          ],
        },
      ],
    });
  });

  it('should remove trailing whitespace from last assistant message when there is no further user message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'user content' }],
      },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'assistant content  ' }],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'user content' }],
        },
        {
          role: 'assistant',
          content: [{ text: 'assistant content' }],
        },
      ],
      system: [],
    });
  });

  it('should remove trailing whitespace from last assistant message with multi-part content when there is no further user message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'user content' }],
      },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'assistant ' },
          { type: 'text', text: 'content  ' },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'user content' }],
        },
        {
          role: 'assistant',
          content: [{ text: 'assistant ' }, { text: 'content' }],
        },
      ],
      system: [],
    });
  });

  it('should keep trailing whitespace from assistant message when there is a further user message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'user content' }],
      },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'assistant content  ' }],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'user content 2' }],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'user content' }],
        },
        {
          role: 'assistant',
          content: [{ text: 'assistant content  ' }],
        },
        {
          role: 'user',
          content: [{ text: 'user content 2' }],
        },
      ],
      system: [],
    });
  });

  it('should combine multiple sequential assistant messages into a single message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      { role: 'user', content: [{ type: 'text', text: 'Hi!' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'Hello' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'World' }] },
      { role: 'assistant', content: [{ type: 'text', text: '!' }] },
    ]);

    expect(result).toEqual({
      messages: [
        { role: 'user', content: [{ text: 'Hi!' }] },
        {
          role: 'assistant',
          content: [{ text: 'Hello' }, { text: 'World' }, { text: '!' }],
        },
      ],
      system: [],
    });
  });

  it('should add cache point to assistant message content when specified', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Hello' }],
        providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'assistant',
          content: [{ text: 'Hello' }, { cachePoint: { type: 'default' } }],
        },
      ],
      system: [],
    });
  });

  it('should add cache point with 5m TTL to assistant message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Hello' }],
        providerOptions: {
          bedrock: { cachePoint: { type: 'default', ttl: '5m' } },
        },
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'assistant',
          content: [
            { text: 'Hello' },
            { cachePoint: { type: 'default', ttl: '5m' } },
          ],
        },
      ],
      system: [],
    });
  });

  it('should add cache point with 1h TTL to assistant message', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Hello' }],
        providerOptions: {
          bedrock: { cachePoint: { type: 'default', ttl: '1h' } },
        },
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'assistant',
          content: [
            { text: 'Hello' },
            { cachePoint: { type: 'default', ttl: '1h' } },
          ],
        },
      ],
      system: [],
    });
  });

  it('should add cache point to assistant content part when specified', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Hello' },
          {
            type: 'text',
            text: 'cached',
            providerOptions: {
              bedrock: { cachePoint: { type: 'default', ttl: '1h' } },
            },
          },
          { type: 'text', text: 'World' },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'assistant',
          content: [
            { text: 'Hello' },
            { text: 'cached' },
            { cachePoint: { type: 'default', ttl: '1h' } },
            { text: 'World' },
          ],
        },
      ],
      system: [],
    });
  });

  it('should warn when it removes an assistant custom part', async () => {
    const warnings: SharedV4Warning[] = [];
    const result = await convertToAmazonBedrockChatMessages(
      [
        { role: 'system', content: 'You are a helpful assistant.' },
        {
          role: 'assistant',
          content: [
            {
              type: 'custom',
              kind: 'openai.compaction',
              providerOptions: {
                openai: { itemId: 'cmp_1', encryptedContent: 'opaque' },
              },
            },
          ],
        },
        { role: 'user', content: [{ type: 'text', text: 'Continue' }] },
      ],
      false,
      warnings,
    );

    expect(result).toEqual({
      system: [{ text: 'You are a helpful assistant.' }],
      messages: [{ role: 'user', content: [{ text: 'Continue' }] }],
    });
    expect(warnings).toEqual([
      {
        type: 'unsupported',
        feature: "custom content part 'openai.compaction'",
        details:
          "Amazon Bedrock cannot replay custom content of kind 'openai.compaction'. It was removed from the assistant message.",
      },
    ]);
  });

  it('should properly convert reasoning content type', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Explain your reasoning' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'This is my step-by-step reasoning process',
            providerOptions: {
              bedrock: {
                signature: 'test-signature',
              } satisfies AmazonBedrockReasoningMetadata,
            },
          },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Explain your reasoning' }],
        },
        {
          role: 'assistant',
          content: [
            {
              reasoningContent: {
                reasoningText: {
                  text: 'This is my step-by-step reasoning process',
                  signature: 'test-signature',
                },
              },
            },
          ],
        },
      ],
      system: [],
    });
  });

  it('should properly convert redacted-reasoning content type', async () => {
    const reasoningData = 'Redacted reasoning information';
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Explain your reasoning' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: '',
            providerOptions: { bedrock: { redactedData: reasoningData } },
          },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Explain your reasoning' }],
        },
        {
          role: 'assistant',
          content: [
            {
              reasoningContent: {
                redactedReasoning: {
                  data: reasoningData,
                },
              },
            },
          ],
        },
      ],
      system: [],
    });
  });

  it('should replay reasoning redacted as `redactedContent`', async () => {
    const redactedContent = 'encrypted-reasoning-payload';
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Explain your reasoning' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: '',
            providerOptions: { bedrock: { redactedContent } },
          },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Explain your reasoning' }],
        },
        {
          role: 'assistant',
          content: [
            {
              reasoningContent: {
                redactedContent,
              },
            },
          ],
        },
      ],
      system: [],
    });
  });

  it('should omit assistant message reasoning parts signed by a foreign provider', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Explain your reasoning' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'Anthropic-signed reasoning replayed to Bedrock',
            providerOptions: {
              anthropic: { signature: 'anthropic-signature' },
            },
          },
          { type: 'text', text: 'final answer' },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Explain your reasoning' }],
        },
        {
          role: 'assistant',
          content: [{ text: 'final answer' }],
        },
      ],
      system: [],
    });
  });

  it('should preserve assistant message reasoning parts with amazonBedrock providerOptions', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Explain your reasoning' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'Bedrock-signed reasoning round-tripped to Bedrock',
            providerOptions: {
              amazonBedrock: { signature: 'bedrock-signature' },
            },
          },
          { type: 'text', text: 'final answer' },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Explain your reasoning' }],
        },
        {
          role: 'assistant',
          content: [
            {
              reasoningContent: {
                reasoningText: {
                  text: 'Bedrock-signed reasoning round-tripped to Bedrock',
                  signature: 'bedrock-signature',
                },
              },
            },
            { text: 'final answer' },
          ],
        },
      ],
      system: [],
    });
  });

  it('should not trim reasoning text when a signature is present', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Explain your reasoning' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'This is my reasoning with trailing space    ',
            providerOptions: {
              bedrock: {
                signature: 'test-signature',
              } satisfies AmazonBedrockReasoningMetadata,
            },
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": [
              {
                "text": "Explain your reasoning",
              },
            ],
            "role": "user",
          },
          {
            "content": [
              {
                "reasoningContent": {
                  "reasoningText": {
                    "signature": "test-signature",
                    "text": "This is my reasoning with trailing space    ",
                  },
                },
              },
            ],
            "role": "assistant",
          },
        ],
        "system": [],
      }
    `);
  });

  it('should omit reasoning content without signature', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Explain your reasoning' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'This is my reasoning with trailing space    ',
          },
          { type: 'text', text: 'final answer' },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": [
              {
                "text": "Explain your reasoning",
              },
            ],
            "role": "user",
          },
          {
            "content": [
              {
                "text": "final answer",
              },
            ],
            "role": "assistant",
          },
        ],
        "system": [],
      }
    `);
  });

  it('should omit an assistant message when unsigned reasoning is its only content', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Think hard then answer' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'Let me consider the options',
          },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hello?' }],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Think hard then answer' }],
        },
        {
          role: 'user',
          content: [{ text: 'Hello?' }],
        },
      ],
      system: [],
    });
  });

  it('should omit an assistant message when only a cache point remains after filtering unsigned reasoning', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Think hard then answer' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'Let me consider the options',
          },
        ],
        providerOptions: {
          bedrock: { cachePoint: { type: 'default' } },
        },
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hello?' }],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Think hard then answer' }],
        },
        {
          role: 'user',
          content: [{ text: 'Hello?' }],
        },
      ],
      system: [],
    });
  });

  it('should omit multiple reasoning parts without signatures', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Explain your reasoning' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'First reasoning with trailing space    ',
          },
          {
            type: 'reasoning',
            text: 'Second reasoning with trailing space    ',
          },
          { type: 'text', text: 'final answer' },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": [
              {
                "text": "Explain your reasoning",
              },
            ],
            "role": "user",
          },
          {
            "content": [
              {
                "text": "final answer",
              },
            ],
            "role": "assistant",
          },
        ],
        "system": [],
      }
    `);
  });

  it('should omit unsigned reasoning while preserving tool calls in multi-turn tool use', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'What is the weather?' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'I should call the weather tool.',
          },
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'getWeather',
            input: { city: 'SF' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'getWeather',
            output: { type: 'text', value: 'Sunny, 72F' },
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": [
              {
                "text": "What is the weather?",
              },
            ],
            "role": "user",
          },
          {
            "content": [
              {
                "toolUse": {
                  "input": {
                    "city": "SF",
                  },
                  "name": "getWeather",
                  "toolUseId": "call-1",
                },
              },
            ],
            "role": "assistant",
          },
          {
            "content": [
              {
                "toolResult": {
                  "content": [
                    {
                      "text": "Sunny, 72F",
                    },
                  ],
                  "toolUseId": "call-1",
                },
              },
            ],
            "role": "user",
          },
        ],
        "system": [],
      }
    `);
  });

  it('should preserve reasoning text with signature in multi-turn tool use', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'What is the weather?' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'Let me check the weather API.\n',
            providerOptions: {
              bedrock: {
                signature: 'sig-abc123',
              } satisfies AmazonBedrockReasoningMetadata,
            },
          },
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'getWeather',
            input: { city: 'SF' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'getWeather',
            output: { type: 'text', value: 'Sunny, 72F' },
          },
        ],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'The weather is sunny and warm.\n',
            providerOptions: {
              bedrock: {
                signature: 'sig-def456',
              } satisfies AmazonBedrockReasoningMetadata,
            },
          },
          { type: 'text', text: 'It is sunny and 72F in SF.' },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": [
              {
                "text": "What is the weather?",
              },
            ],
            "role": "user",
          },
          {
            "content": [
              {
                "reasoningContent": {
                  "reasoningText": {
                    "signature": "sig-abc123",
                    "text": "Let me check the weather API.
      ",
                  },
                },
              },
              {
                "toolUse": {
                  "input": {
                    "city": "SF",
                  },
                  "name": "getWeather",
                  "toolUseId": "call-1",
                },
              },
            ],
            "role": "assistant",
          },
          {
            "content": [
              {
                "toolResult": {
                  "content": [
                    {
                      "text": "Sunny, 72F",
                    },
                  ],
                  "toolUseId": "call-1",
                },
              },
            ],
            "role": "user",
          },
          {
            "content": [
              {
                "reasoningContent": {
                  "reasoningText": {
                    "signature": "sig-def456",
                    "text": "The weather is sunny and warm.
      ",
                  },
                },
              },
              {
                "text": "It is sunny and 72F in SF.",
              },
            ],
            "role": "assistant",
          },
        ],
        "system": [],
      }
    `);
  });

  it('should handle a mix of text and reasoning content types', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Explain your reasoning' }],
      },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'My answer is 42.' },
          {
            type: 'reasoning',
            text: 'I calculated this by analyzing the meaning of life',
            providerOptions: {
              bedrock: {
                signature: 'reasoning-process',
              } satisfies AmazonBedrockReasoningMetadata,
            },
          },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Explain your reasoning' }],
        },
        {
          role: 'assistant',
          content: [
            { text: 'My answer is 42.' },
            {
              reasoningContent: {
                reasoningText: {
                  text: 'I calculated this by analyzing the meaning of life',
                  signature: 'reasoning-process',
                },
              },
            },
          ],
        },
      ],
      system: [],
    });
  });

  it('should filter out empty text blocks in assistant messages', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hello' }],
      },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: '\n\n' },
          {
            type: 'tool-call',
            toolCallId: 'call-123',
            toolName: 'test',
            input: {},
          },
          { type: 'text', text: '  ' },
          { type: 'text', text: 'actual content' },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Hello' }],
        },
        {
          role: 'assistant',
          content: [
            { toolUse: { toolUseId: 'call-123', name: 'test', input: {} } },
            { text: 'actual content' },
          ],
        },
      ],
      system: [],
    });
  });

  it('should wrap non-object (invalid) tool call input in an object', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'cityAttractions',
            // malformed JSON the model produced, kept as a raw string
            input: '{ "city": "San Francisco", }',
          },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'assistant',
          content: [
            {
              toolUse: {
                toolUseId: 'call-1',
                name: 'cityAttractions',
                input: { rawInvalidInput: '{ "city": "San Francisco", }' },
              },
            },
          ],
        },
      ],
      system: [],
    });
  });

  it('should strip invalid characters from tool call names', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: '$READFILE',
            input: {},
          },
          {
            type: 'tool-call',
            toolCallId: 'call-2',
            toolName: 'exchange_delivered_order_items<|channel|>',
            input: {},
          },
          {
            type: 'tool-call',
            toolCallId: 'call-3',
            toolName: '$',
            input: {},
          },
        ],
      },
    ]);

    expect(result.messages).toEqual([
      {
        role: 'assistant',
        content: [
          {
            toolUse: {
              toolUseId: 'call-1',
              name: 'READFILE',
              input: {},
            },
          },
          {
            toolUse: {
              toolUseId: 'call-2',
              name: 'exchange_delivered_order_itemschannel',
              input: {},
            },
          },
          {
            toolUse: {
              toolUseId: 'call-3',
              name: '_',
              input: {},
            },
          },
        ],
      },
    ]);
  });

  it('should preserve empty text blocks when reasoning blocks are present', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hello' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: 'thinking...',
            providerOptions: {
              bedrock: { signature: 'sig-1' },
            },
          },
          { type: 'text', text: '' },
          {
            type: 'reasoning',
            text: 'more thinking...',
            providerOptions: {
              bedrock: { signature: 'sig-2' },
            },
          },
          { type: 'text', text: 'response text' },
          {
            type: 'tool-call',
            toolCallId: 'call-123',
            toolName: 'test',
            input: {},
          },
        ],
      },
    ]);

    expect(result).toEqual({
      messages: [
        {
          role: 'user',
          content: [{ text: 'Hello' }],
        },
        {
          role: 'assistant',
          content: [
            {
              reasoningContent: {
                reasoningText: { text: 'thinking...', signature: 'sig-1' },
              },
            },
            { text: '' },
            {
              reasoningContent: {
                reasoningText: { text: 'more thinking...', signature: 'sig-2' },
              },
            },
            { text: 'response text' },
            { toolUse: { toolUseId: 'call-123', name: 'test', input: {} } },
          ],
        },
      ],
      system: [],
    });
  });
});

describe('tool messages', () => {
  it('should convert tool result with content array containing text', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-123',
            toolName: 'calculator',
            output: {
              type: 'content',
              value: [{ type: 'text', text: 'The result is 42' }],
            },
          },
        ],
      },
    ]);

    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        {
          toolResult: {
            toolUseId: 'call-123',
            content: [{ text: 'The result is 42' }],
          },
        },
      ],
    });
  });

  it('should convert tool result with content array containing image', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-123',
            toolName: 'image-generator',
            output: {
              type: 'content',
              value: [
                {
                  type: 'file',
                  data: { type: 'data', data: 'base64data' },
                  mediaType: 'image/jpeg',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        {
          toolResult: {
            toolUseId: 'call-123',
            content: [
              {
                image: {
                  format: 'jpeg',
                  source: { bytes: 'base64data' },
                },
              },
            ],
          },
        },
      ],
    });
  });

  it('should convert tool result images with S3 URLs', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-123',
            toolName: 'image-generator',
            output: {
              type: 'content',
              value: [
                {
                  type: 'file',
                  data: {
                    type: 'url',
                    url: new URL('s3://my-test-bucket/path/to/image.png'),
                  },
                  mediaType: 'image/png',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        {
          toolResult: {
            toolUseId: 'call-123',
            content: [
              {
                image: {
                  format: 'png',
                  source: {
                    s3Location: {
                      uri: 's3://my-test-bucket/path/to/image.png',
                    },
                  },
                },
              },
            ],
          },
        },
      ],
    });
  });

  it('should convert tool result with content array containing video', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-123',
            toolName: 'video-analyzer',
            output: {
              type: 'content',
              value: [
                {
                  type: 'file',
                  data: { type: 'data', data: 'base64data' },
                  mediaType: 'video/mp4',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        {
          toolResult: {
            toolUseId: 'call-123',
            content: [
              {
                video: {
                  format: 'mp4',
                  source: { bytes: 'base64data' },
                },
              },
            ],
          },
        },
      ],
    });
  });

  it('should convert tool result videos with S3 URLs', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-123',
            toolName: 'video-analyzer',
            output: {
              type: 'content',
              value: [
                {
                  type: 'file',
                  data: {
                    type: 'url',
                    url: new URL('s3://my-test-bucket/path/to/video.mp4'),
                  },
                  mediaType: 'video/mp4',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        {
          toolResult: {
            toolUseId: 'call-123',
            content: [
              {
                video: {
                  format: 'mp4',
                  source: {
                    s3Location: {
                      uri: 's3://my-test-bucket/path/to/video.mp4',
                    },
                  },
                },
              },
            ],
          },
        },
      ],
    });
  });

  it('should convert tool result with content array containing PDF', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-123',
            toolName: 'document-reader',
            output: {
              type: 'content',
              value: [
                {
                  type: 'file',
                  data: { type: 'data', data: 'base64data' },
                  mediaType: 'application/pdf',
                  filename: "tool's  result.pdf",
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        {
          toolResult: {
            toolUseId: 'call-123',
            content: [
              {
                document: {
                  format: 'pdf',
                  name: 'tools result',
                  source: { bytes: 'base64data' },
                },
              },
            ],
          },
        },
      ],
    });
  });

  it('should throw error for unsupported image format in tool result content', async () => {
    await expect(
      convertToAmazonBedrockChatMessages([
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-123',
              toolName: 'image-generator',
              output: {
                type: 'content',
                value: [
                  {
                    type: 'file',
                    data: { type: 'data', data: 'base64data' },
                    mediaType: 'image/avif', // unsupported format
                  },
                ],
              },
            },
          ],
        },
      ]),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[AI_UnsupportedFunctionalityError: Unsupported image mime type: image/avif, expected one of: image/jpeg, image/png, image/gif, image/webp]`,
    );
  });

  it('should throw error for unsupported mime type in tool result file content', async () => {
    await expect(
      convertToAmazonBedrockChatMessages([
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-123',
              toolName: 'image-generator',
              output: {
                type: 'content',
                value: [
                  {
                    type: 'file',
                    data: { type: 'data', data: 'base64data' },
                    mediaType: 'unsupported/mime-type',
                  },
                ],
              },
            },
          ],
        },
      ]),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[AI_UnsupportedFunctionalityError: Unsupported file mime type: unsupported/mime-type, expected one of: application/pdf, text/csv, application/msword, application/vnd.openxmlformats-officedocument.wordprocessingml.document, application/vnd.ms-excel, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/html, text/plain, text/markdown]`,
    );
  });

  it('should fallback to stringified result when content is undefined', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-123',
            toolName: 'calculator',
            output: { type: 'json', value: { value: 42 } },
          },
        ],
      },
    ]);

    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        {
          toolResult: {
            toolUseId: 'call-123',
            content: [{ text: '{"value":42}' }],
          },
        },
      ],
    });
  });
});

describe('citations', () => {
  it('should handle citations enabled for PDF', async () => {
    const pdfData = new Uint8Array([0, 1, 2, 3]);

    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(pdfData).toString('base64'),
            },
            mediaType: 'application/pdf',
            providerOptions: {
              bedrock: {
                citations: {
                  enabled: true,
                },
              },
            },
          },
        ],
      },
    ]);

    expect(result.messages[0].content[0]).toEqual({
      document: {
        format: 'pdf',
        name: 'document-1',
        source: {
          bytes: 'AAECAw==',
        },
        citations: {
          enabled: true,
        },
      },
    });
  });

  it.each([
    { name: 'inline text', data: { type: 'text' as const, text: 'Größe: 30' } },
    {
      name: 'base64 data',
      data: {
        type: 'data' as const,
        data: Buffer.from('Größe: 30').toString('base64'),
      },
    },
    {
      name: 'binary data',
      data: {
        type: 'data' as const,
        data: new TextEncoder().encode('Größe: 30'),
      },
    },
  ])(
    'should send a plain text document as text when citations are enabled ($name)',
    async ({ data }) => {
      const result = await convertToAmazonBedrockChatMessages([
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data,
              mediaType: 'text/plain',
              filename: 'policy.txt',
              providerOptions: { bedrock: { citations: { enabled: true } } },
            },
          ],
        },
      ]);

      expect(result.messages[0].content[0]).toEqual({
        document: {
          format: 'txt',
          name: 'policy',
          source: { text: 'Größe: 30' },
          citations: { enabled: true },
        },
      });
    },
  );

  it('should send a plain text document as bytes when citations are not enabled', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: { type: 'text', text: 'policy' },
            mediaType: 'text/plain',
            filename: 'policy.txt',
          },
        ],
      },
    ]);

    expect(result.messages[0].content[0]).toEqual({
      document: {
        format: 'txt',
        name: 'policy',
        source: { bytes: Buffer.from('policy').toString('base64') },
      },
    });
  });

  it('should send a plain text tool result document as text when citations are enabled', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'lookup',
            output: {
              type: 'content',
              value: [
                {
                  type: 'file',
                  data: {
                    type: 'data',
                    data: Buffer.from('policy').toString('base64'),
                  },
                  mediaType: 'text/plain',
                  filename: 'policy.txt',
                  providerOptions: {
                    bedrock: { citations: { enabled: true } },
                  },
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result.messages[0].content[0]).toEqual({
      toolResult: {
        toolUseId: 'call-1',
        content: [
          {
            document: {
              format: 'txt',
              name: 'policy',
              source: { text: 'policy' },
              citations: { enabled: true },
            },
          },
        ],
      },
    });
  });

  it('should handle citations disabled for PDF', async () => {
    const pdfData = new Uint8Array([0, 1, 2, 3]);

    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(pdfData).toString('base64'),
            },
            mediaType: 'application/pdf',
            providerOptions: {
              bedrock: {
                citations: {
                  enabled: false,
                },
              },
            },
          },
        ],
      },
    ]);

    expect(result.messages[0].content[0]).toEqual({
      document: {
        format: 'pdf',
        name: 'document-1',
        source: {
          bytes: 'AAECAw==',
        },
      },
    });
  });

  it('should handle no citations specified for PDF (default)', async () => {
    const pdfData = new Uint8Array([0, 1, 2, 3]);

    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(pdfData).toString('base64'),
            },
            mediaType: 'application/pdf',
          },
        ],
      },
    ]);

    expect(result.messages[0].content[0]).toEqual({
      document: {
        format: 'pdf',
        name: 'document-1',
        source: {
          bytes: 'AAECAw==',
        },
      },
    });
  });

  it('should handle multiple PDFs with different citation settings', async () => {
    const pdfData1 = new Uint8Array([0, 1, 2, 3]);
    const pdfData2 = new Uint8Array([4, 5, 6, 7]);

    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(pdfData1).toString('base64'),
            },
            mediaType: 'application/pdf',
            providerOptions: {
              bedrock: {
                citations: {
                  enabled: true,
                },
              },
            },
          },
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(pdfData2).toString('base64'),
            },
            mediaType: 'application/pdf',
            providerOptions: {
              bedrock: {
                citations: {
                  enabled: false,
                },
              },
            },
          },
        ],
      },
    ]);

    expect(result.messages[0].content).toEqual([
      {
        document: {
          format: 'pdf',
          name: 'document-1',
          source: {
            bytes: 'AAECAw==',
          },
          citations: {
            enabled: true,
          },
        },
      },
      {
        document: {
          format: 'pdf',
          name: 'document-2',
          source: {
            bytes: 'BAUGBw==',
          },
        },
      },
    ]);
  });
});

describe('additional file format tests', () => {
  it('should throw an error for unsupported file mime type in user message content', async () => {
    await expect(
      convertToAmazonBedrockChatMessages([
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: { type: 'data' as const, data: 'base64data' },
              mediaType: 'application/rtf',
            },
          ],
        },
      ]),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[AI_UnsupportedFunctionalityError: Unsupported file mime type: application/rtf, expected one of: application/pdf, text/csv, application/msword, application/vnd.openxmlformats-officedocument.wordprocessingml.document, application/vnd.ms-excel, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/html, text/plain, text/markdown]`,
    );
  });

  it('should handle xlsx files correctly', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: { type: 'data' as const, data: 'base64data' },
            mediaType:
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": [
              {
                "document": {
                  "format": "xlsx",
                  "name": "document-1",
                  "source": {
                    "bytes": "base64data",
                  },
                },
              },
            ],
            "role": "user",
          },
        ],
        "system": [],
      }
    `);
  });

  it('should handle docx files correctly', async () => {
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: { type: 'data' as const, data: 'base64data' },
            mediaType:
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": [
              {
                "document": {
                  "format": "docx",
                  "name": "document-1",
                  "source": {
                    "bytes": "base64data",
                  },
                },
              },
            ],
            "role": "user",
          },
        ],
        "system": [],
      }
    `);
  });
});

describe('Mistral tool call ID normalization', () => {
  it('should normalize tool call IDs in tool results when isMistral is true', async () => {
    const result = await convertToAmazonBedrockChatMessages(
      [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'tooluse_bpe71yCfRu2b5i-nKGDr5g',
              toolName: 'calculator',
              output: { type: 'text', value: 'The result is 42' },
            },
          ],
        },
      ],
      true,
    );

    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        {
          toolResult: {
            toolUseId: '8eHypBDcw',
            content: [{ text: 'The result is 42' }],
          },
        },
      ],
    });
  });

  it('should normalize tool call IDs in tool calls when isMistral is true', async () => {
    const result = await convertToAmazonBedrockChatMessages(
      [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'tooluse_xyz123ABC456-def',
              toolName: 'test-tool',
              input: { query: 'test' },
            },
          ],
        },
      ],
      true,
    );

    expect(result.messages[0]).toEqual({
      role: 'assistant',
      content: [
        {
          toolUse: {
            toolUseId: 'De61BW1Dz',
            name: 'test-tool',
            input: { query: 'test' },
          },
        },
      ],
    });
  });

  it('should not normalize tool call IDs when isMistral is false', async () => {
    const originalId = 'tooluse_bpe71yCfRu2b5i-nKGDr5g';
    const result = await convertToAmazonBedrockChatMessages(
      [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: originalId,
              toolName: 'calculator',
              output: { type: 'text', value: 'The result is 42' },
            },
          ],
        },
      ],
      false,
    );

    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        {
          toolResult: {
            toolUseId: originalId,
            content: [{ text: 'The result is 42' }],
          },
        },
      ],
    });
  });

  it('should default to not normalizing when isMistral is not provided', async () => {
    const originalId = 'tooluse_bpe71yCfRu2b5i-nKGDr5g';
    const result = await convertToAmazonBedrockChatMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: originalId,
            toolName: 'calculator',
            output: { type: 'text', value: 'The result is 42' },
          },
        ],
      },
    ]);

    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [
        {
          toolResult: {
            toolUseId: originalId,
            content: [{ text: 'The result is 42' }],
          },
        },
      ],
    });
  });
});

describe('top-level-only mediaType resolution', () => {
  const PNG_BYTES = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  const PDF_BYTES = new Uint8Array([
    0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34,
  ]);
  const MP4_BYTES = new Uint8Array([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
  ]);

  it('should pass through a full image mediaType unchanged', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(PNG_BYTES).toString('base64'),
            },
            mediaType: 'image/png',
          },
        ],
      },
    ]);

    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          {
            image: {
              format: 'png',
              source: { bytes: 'iVBORw0KGgo=' },
            },
          },
        ],
      },
    ]);
  });

  it('should detect subtype from inline bytes when mediaType is top-level-only (image)', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(PNG_BYTES).toString('base64'),
            },
            mediaType: 'image',
          },
        ],
      },
    ]);

    expect(messages[0]).toEqual({
      role: 'user',
      content: [
        {
          image: {
            format: 'png',
            source: { bytes: 'iVBORw0KGgo=' },
          },
        },
      ],
    });
  });

  it('should detect subtype from inline bytes when mediaType is top-level-only (video)', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(MP4_BYTES).toString('base64'),
            },
            mediaType: 'video',
          },
        ],
      },
    ]);

    expect(messages[0]).toEqual({
      role: 'user',
      content: [
        {
          video: {
            format: 'mp4',
            source: { bytes: 'AAAAGGZ0eXA=' },
          },
        },
      ],
    });
  });

  it('should detect subtype from inline bytes when mediaType is top-level-only (application/pdf)', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: {
              type: 'data' as const,
              data: Buffer.from(PDF_BYTES).toString('base64'),
            },
            mediaType: 'application',
          },
        ],
      },
    ]);

    expect(messages[0]).toEqual({
      role: 'user',
      content: [
        {
          document: {
            format: 'pdf',
            name: 'document-1',
            source: { bytes: 'JVBERi0xLjQ=' },
          },
        },
      ],
    });
  });

  it('should route to document slot for non-image top-level type via getTopLevelMediaType', async () => {
    const { messages } = await convertToAmazonBedrockChatMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: { type: 'data' as const, data: 'base64data' },
            mediaType: 'text/plain',
          },
        ],
      },
    ]);

    expect(messages[0]).toEqual({
      role: 'user',
      content: [
        {
          document: {
            format: 'txt',
            name: 'document-1',
            source: { bytes: 'base64data' },
          },
        },
      ],
    });
  });

  it('should throw UnsupportedFunctionalityError for URL data (File URL)', async () => {
    await expect(
      convertToAmazonBedrockChatMessages([
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: {
                type: 'url' as const,
                url: new URL('https://example.com/image.png'),
              },
              mediaType: 'image',
            },
          ],
        },
      ]),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[AI_UnsupportedFunctionalityError: 'File URL data' functionality not supported.]`,
    );
  });

  it('should throw UnsupportedFunctionalityError for unsupported full image mediaType', async () => {
    await expect(
      convertToAmazonBedrockChatMessages([
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: { type: 'data' as const, data: 'base64data' },
              mediaType: 'image/avif',
            },
          ],
        },
      ]),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[AI_UnsupportedFunctionalityError: Unsupported image mime type: image/avif, expected one of: image/jpeg, image/png, image/gif, image/webp]`,
    );
  });

  it('should throw UnsupportedFunctionalityError when top-level-only bytes cannot be detected', async () => {
    await expect(
      convertToAmazonBedrockChatMessages([
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: {
                type: 'data' as const,
                data: Buffer.from(new Uint8Array([0x00, 0x01, 0x02])).toString(
                  'base64',
                ),
              },
              mediaType: 'image',
            },
          ],
        },
      ]),
    ).rejects.toThrowError(/media type "image".*could not be auto-detected/);
  });

  describe('tool input and output serialization resilience', () => {
    it('parses valid JSON string tool input into structured object', async () => {
      const { messages } = await convertToAmazonBedrockChatMessages([
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'search',
              input: '{"query":"bedrock converse","limit":5}',
            },
          ],
        },
      ]);

      expect(messages[0]).toEqual({
        role: 'assistant',
        content: [
          {
            toolUse: {
              toolUseId: 'call-1',
              name: 'search',
              input: { query: 'bedrock converse', limit: 5 },
            },
          },
        ],
      });
    });

    it('falls back to rawInvalidInput for malformed JSON string tool input', async () => {
      const { messages } = await convertToAmazonBedrockChatMessages([
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-2',
              toolName: 'search',
              input: 'not-valid-json',
            },
          ],
        },
      ]);

      expect(messages[0]).toEqual({
        role: 'assistant',
        content: [
          {
            toolUse: {
              toolUseId: 'call-2',
              name: 'search',
              input: { rawInvalidInput: 'not-valid-json' },
            },
          },
        ],
      });
    });

    it('safely serializes BigInt and circular structures in tool responses', async () => {
      const cyclicOutput: any = { count: 999999999999999999n };
      cyclicOutput.self = cyclicOutput;

      const { messages } = await convertToAmazonBedrockChatMessages([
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

      const text = (messages[0].content[0] as any).toolResult.content[0].text;
      expect(text).toContain('"count":"999999999999999999"');
      expect(text).toContain('"self":"[Circular]"');
    });

    it('preserves reused non-circular objects in tool responses', async () => {
      const shared = { city: 'Paris' };

      const { messages } = await convertToAmazonBedrockChatMessages([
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

      const text = (messages[0].content[0] as any).toolResult.content[0].text;
      expect(text).toContain('"first":{"city":"Paris"}');
      expect(text).toContain('"second":{"city":"Paris"}');
      expect(text).not.toContain('[Circular]');
    });
  });
});
