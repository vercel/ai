import type { LanguageModelV3FilePart } from '@ai-sdk/provider';
import { describe, expect, it, vi } from 'vitest';
import {
  convertToGoogleGenerativeAIMessages,
  SKIP_THOUGHT_SIGNATURE_VALIDATOR,
} from './convert-to-google-generative-ai-messages';

describe('system messages', () => {
  it('should store system message in system instruction', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      { role: 'system', content: 'Test' },
    ]);

    expect(result).toEqual({
      systemInstruction: { parts: [{ text: 'Test' }] },
      contents: [],
    });
  });

  it('should throw error when there was already a user message', async () => {
    expect(() =>
      convertToGoogleGenerativeAIMessages([
        { role: 'user', content: [{ type: 'text', text: 'Test' }] },
        { role: 'system', content: 'Test' },
      ]),
    ).toThrow(
      'system messages are only supported at the beginning of the conversation',
    );
  });
});

describe('thought signatures', () => {
  it.each(['google', 'vertex', 'googleVertex'])(
    'preserves standalone empty text and reasoning signatures from %s',
    namespace => {
      const result = convertToGoogleGenerativeAIMessages(
        [
          {
            role: 'assistant',
            content: [
              {
                type: 'text',
                text: '',
                providerOptions: {
                  [namespace]: { thoughtSignature: 'text-signature' },
                },
              },
              {
                type: 'reasoning',
                text: '',
                providerOptions: {
                  [namespace]: { thoughtSignature: 'reasoning-signature' },
                },
              },
            ],
          },
        ],
        { providerOptionsName: 'vertex' },
      );
      expect(result.contents).toEqual([
        {
          role: 'model',
          parts: [
            { text: '', thoughtSignature: 'text-signature' },
            {
              text: '',
              thought: true,
              thoughtSignature: 'reasoning-signature',
            },
          ],
        },
      ]);
    },
  );

  it('should preserve thought signatures in assistant messages', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: 'Regular text',
            providerOptions: { google: { thoughtSignature: 'sig1' } },
          },
          {
            type: 'reasoning',
            text: 'Reasoning text',
            providerOptions: { google: { thoughtSignature: 'sig2' } },
          },
          {
            type: 'tool-call',
            toolCallId: 'call1',
            toolName: 'test',
            input: { value: 'test' },
            providerOptions: { google: { thoughtSignature: 'sig3' } },
          },
        ],
      },
    ]);

    expect(result).toMatchInlineSnapshot(`
      {
        "contents": [
          {
            "parts": [
              {
                "text": "Regular text",
                "thoughtSignature": "sig1",
              },
              {
                "text": "Reasoning text",
                "thought": true,
                "thoughtSignature": "sig2",
              },
              {
                "functionCall": {
                  "args": {
                    "value": "test",
                  },
                  "id": "call1",
                  "name": "test",
                },
                "thoughtSignature": "sig3",
              },
            ],
            "role": "model",
          },
        ],
        "systemInstruction": undefined,
      }
    `);
  });
});

describe('thought signatures with vertex providerOptionsName', () => {
  it('should resolve thoughtSignature from google namespace when using vertex providerOptionsName', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'Regular text',
              providerOptions: { google: { thoughtSignature: 'sig1' } },
            },
            {
              type: 'reasoning',
              text: 'Reasoning text',
              providerOptions: { google: { thoughtSignature: 'sig2' } },
            },
            {
              type: 'tool-call',
              toolCallId: 'call1',
              toolName: 'getWeather',
              input: { location: 'London' },
              providerOptions: { google: { thoughtSignature: 'sig3' } },
            },
          ],
        },
      ],
      { providerOptionsName: 'vertex' },
    );

    expect(result).toMatchInlineSnapshot(`
      {
        "contents": [
          {
            "parts": [
              {
                "text": "Regular text",
                "thoughtSignature": "sig1",
              },
              {
                "text": "Reasoning text",
                "thought": true,
                "thoughtSignature": "sig2",
              },
              {
                "functionCall": {
                  "args": {
                    "location": "London",
                  },
                  "id": "call1",
                  "name": "getWeather",
                },
                "thoughtSignature": "sig3",
              },
            ],
            "role": "model",
          },
        ],
        "systemInstruction": undefined,
      }
    `);
  });

  it('should prefer vertex namespace over google namespace when both are present', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call1',
              toolName: 'getWeather',
              input: { location: 'London' },
              providerOptions: {
                vertex: { thoughtSignature: 'vertex_sig' },
                google: { thoughtSignature: 'google_sig' },
              },
            },
          ],
        },
      ],
      { providerOptionsName: 'vertex' },
    );

    expect(result.contents[0].parts[0]).toEqual({
      functionCall: {
        id: 'call1',
        name: 'getWeather',
        args: { location: 'London' },
      },
      thoughtSignature: 'vertex_sig',
    });
  });

  it('should resolve thoughtSignature from vertex namespace directly', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call1',
              toolName: 'getWeather',
              input: { location: 'London' },
              providerOptions: {
                vertex: { thoughtSignature: 'vertex_sig' },
              },
            },
          ],
        },
      ],
      { providerOptionsName: 'vertex' },
    );

    expect(result.contents[0].parts[0]).toEqual({
      functionCall: {
        id: 'call1',
        name: 'getWeather',
        args: { location: 'London' },
      },
      thoughtSignature: 'vertex_sig',
    });
  });
});

describe('thought signatures with google providerOptionsName (gateway failover)', () => {
  it('should resolve thoughtSignature from vertex namespace when using google providerOptionsName', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'Regular text',
              providerOptions: { vertex: { thoughtSignature: 'sig1' } },
            },
            {
              type: 'reasoning',
              text: 'Reasoning text',
              providerOptions: { vertex: { thoughtSignature: 'sig2' } },
            },
            {
              type: 'tool-call',
              toolCallId: 'call1',
              toolName: 'getWeather',
              input: { location: 'London' },
              providerOptions: { vertex: { thoughtSignature: 'sig3' } },
            },
          ],
        },
      ],
      { providerOptionsName: 'google' },
    );

    expect(result).toMatchInlineSnapshot(`
      {
        "contents": [
          {
            "parts": [
              {
                "text": "Regular text",
                "thoughtSignature": "sig1",
              },
              {
                "text": "Reasoning text",
                "thought": true,
                "thoughtSignature": "sig2",
              },
              {
                "functionCall": {
                  "args": {
                    "location": "London",
                  },
                  "id": "call1",
                  "name": "getWeather",
                },
                "thoughtSignature": "sig3",
              },
            ],
            "role": "model",
          },
        ],
        "systemInstruction": undefined,
      }
    `);
  });

  it('should prefer google namespace over vertex namespace when both are present', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call1',
              toolName: 'getWeather',
              input: { location: 'London' },
              providerOptions: {
                google: { thoughtSignature: 'google_sig' },
                vertex: { thoughtSignature: 'vertex_sig' },
              },
            },
          ],
        },
      ],
      { providerOptionsName: 'google' },
    );

    expect(result.contents[0].parts[0]).toEqual({
      functionCall: {
        id: 'call1',
        name: 'getWeather',
        args: { location: 'London' },
      },
      thoughtSignature: 'google_sig',
    });
  });

  it('should resolve thoughtSignature from vertex namespace when google namespace is absent (default providerOptionsName)', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call1',
            toolName: 'getWeather',
            input: { location: 'London' },
            providerOptions: {
              vertex: { thoughtSignature: 'vertex_sig' },
            },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionCall: {
        id: 'call1',
        name: 'getWeather',
        args: { location: 'London' },
      },
      thoughtSignature: 'vertex_sig',
    });
  });
});

describe('Gemma model system instructions', () => {
  it('should prepend system instruction to first user message for Gemma models', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        { role: 'system', content: 'You are a helpful assistant.' },
        { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
      ],
      { isGemmaModel: true },
    );

    expect(result).toMatchInlineSnapshot(`
      {
        "contents": [
          {
            "parts": [
              {
                "text": "You are a helpful assistant.

      ",
              },
              {
                "text": "Hello",
              },
            ],
            "role": "user",
          },
        ],
        "systemInstruction": undefined,
      }
    `);
  });

  it('should handle multiple system messages for Gemma models', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        { role: 'system', content: 'You are helpful.' },
        { role: 'system', content: 'Be concise.' },
        { role: 'user', content: [{ type: 'text', text: 'Hi' }] },
      ],
      { isGemmaModel: true },
    );

    expect(result).toMatchInlineSnapshot(`
      {
        "contents": [
          {
            "parts": [
              {
                "text": "You are helpful.

      Be concise.

      ",
              },
              {
                "text": "Hi",
              },
            ],
            "role": "user",
          },
        ],
        "systemInstruction": undefined,
      }
    `);
  });

  it('should not affect non-Gemma models', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        { role: 'system', content: 'You are helpful.' },
        { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
      ],
      { isGemmaModel: false },
    );

    expect(result).toMatchInlineSnapshot(`
      {
        "contents": [
          {
            "parts": [
              {
                "text": "Hello",
              },
            ],
            "role": "user",
          },
        ],
        "systemInstruction": {
          "parts": [
            {
              "text": "You are helpful.",
            },
          ],
        },
      }
    `);
  });

  it('should handle Gemma model with system instruction but no user messages', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [{ role: 'system', content: 'You are helpful.' }],
      { isGemmaModel: true },
    );

    expect(result).toMatchInlineSnapshot(`
      {
        "contents": [],
        "systemInstruction": undefined,
      }
    `);
  });
});

describe('user messages', () => {
  it('should preserve original Google Cloud Storage file URIs', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: new URL('gs://my-bucket/folder/My File.pdf'),
            originalUrl: 'gs://my-bucket/folder/My File.pdf',
            mediaType: 'application/pdf',
          },
        ],
      },
    ]);

    expect(result).toEqual({
      systemInstruction: undefined,
      contents: [
        {
          role: 'user',
          parts: [
            {
              fileData: {
                mimeType: 'application/pdf',
                fileUri: 'gs://my-bucket/folder/My File.pdf',
              },
            },
          ],
        },
      ],
    });
  });

  it('should add image parts', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: 'AAECAw==',
            mediaType: 'image/png',
          },
        ],
      },
    ]);

    expect(result).toEqual({
      systemInstruction: undefined,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                data: 'AAECAw==',
                mimeType: 'image/png',
              },
            },
          ],
        },
      ],
    });
  });

  it('should add file parts for base64 encoded files', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'user',
        content: [{ type: 'file', data: 'AAECAw==', mediaType: 'image/png' }],
      },
    ]);

    expect(result).toEqual({
      systemInstruction: undefined,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                data: 'AAECAw==',
                mimeType: 'image/png',
              },
            },
          ],
        },
      ],
    });
  });

  it('should include imageMetadata on base and mask image parts', () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: 'AQID',
            mediaType: 'image/png',
            providerOptions: {
              google: { imageMetadata: { referenceType: 'BASE_IMAGE' } },
            },
          },
          {
            type: 'file',
            data: 'BAUG',
            mediaType: 'image/png',
            providerOptions: {
              google: { imageMetadata: { referenceType: 'MASK' } },
            },
          },
          { type: 'text', text: 'Replace the mug inside the mask.' },
        ],
      },
    ]);

    expect(result.contents[0].parts).toEqual([
      {
        inlineData: { mimeType: 'image/png', data: 'AQID' },
        imageMetadata: { referenceType: 'BASE_IMAGE' },
      },
      {
        inlineData: { mimeType: 'image/png', data: 'BAUG' },
        imageMetadata: { referenceType: 'MASK' },
      },
      { text: 'Replace the mug inside the mask.' },
    ]);
  });

  describe('videoMetadata', () => {
    const videoMetadata = { startOffset: '0s', endOffset: '10.5s', fps: 0.5 };
    const fileUri =
      'https://generativelanguage.googleapis.com/v1beta/files/video';

    it.each<{
      name: string;
      data: LanguageModelV3FilePart['data'];
      originalUrl?: string;
      expected: object;
    }>([
      {
        name: 'YouTube URL',
        data: new URL('https://www.youtube.com/watch?v=example'),
        expected: {
          fileData: {
            mimeType: 'video/mp4',
            fileUri: 'https://www.youtube.com/watch?v=example',
          },
        },
      },
      {
        name: 'Cloud Storage URL with original casing',
        data: new URL('gs://VideoBucket/video.mp4'),
        originalUrl: 'gs://VideoBucket/video.mp4',
        expected: {
          fileData: {
            mimeType: 'video/mp4',
            fileUri: 'gs://VideoBucket/video.mp4',
          },
        },
      },
      {
        name: 'uploaded file URL',
        data: new URL(fileUri),
        expected: { fileData: { mimeType: 'video/mp4', fileUri } },
      },
      {
        name: 'base64 data',
        data: 'AAECAw==',
        expected: { inlineData: { mimeType: 'video/mp4', data: 'AAECAw==' } },
      },
      {
        name: 'binary data',
        data: new Uint8Array([0, 1, 2, 3]),
        expected: { inlineData: { mimeType: 'video/mp4', data: 'AAECAw==' } },
      },
    ])(
      'should include videoMetadata for $name',
      ({ data, originalUrl, expected }) => {
        const result = convertToGoogleGenerativeAIMessages([
          {
            role: 'user',
            content: [
              {
                type: 'file',
                data,
                originalUrl,
                mediaType: 'video/mp4',
                providerOptions: { google: { videoMetadata } },
              },
            ],
          },
        ]);

        expect(result.contents[0].parts[0]).toEqual({
          ...expected,
          videoMetadata,
        });
      },
    );

    it.each([
      { providerOptionsName: 'google', namespace: 'google' },
      {
        providerOptionsName: 'vertex',
        namespace: 'googleVertex',
      },
      { providerOptionsName: 'vertex', namespace: 'vertex' },
      { providerOptionsName: 'vertex', namespace: 'google' },
      { providerOptionsName: 'google', namespace: 'googleVertex' },
      { providerOptionsName: 'google', namespace: 'vertex' },
    ])(
      'should resolve $namespace metadata with $providerOptionsName',
      ({ providerOptionsName, namespace }) => {
        const result = convertToGoogleGenerativeAIMessages(
          [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: new URL(
                    'https://storage.googleapis.com/bucket/video.mp4',
                  ),
                  mediaType: 'video/mp4',
                  providerOptions: {
                    [namespace]: { videoMetadata: { fps: 2 } },
                  },
                },
              ],
            },
          ],
          { providerOptionsName },
        );

        expect(result.contents[0].parts[0]).toEqual({
          fileData: {
            mimeType: 'video/mp4',
            fileUri: 'https://storage.googleapis.com/bucket/video.mp4',
          },
          videoMetadata: { fps: 2 },
        });
      },
    );

    it.each([
      { providerOptionsName: 'google', expected: { fps: 1 } },
      {
        providerOptionsName: 'googleVertex',
        expected: { fps: 2 },
      },
      { providerOptionsName: 'vertex', expected: { fps: 3 } },
    ])(
      'should prefer the configured namespace $providerOptionsName',
      ({ providerOptionsName, expected }) => {
        const result = convertToGoogleGenerativeAIMessages(
          [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: new URL(fileUri),
                  mediaType: 'video/mp4',
                  providerOptions: {
                    google: { videoMetadata: { fps: 1 } },
                    googleVertex: { videoMetadata: { fps: 2 } },
                    vertex: { videoMetadata: { fps: 3 } },
                  },
                },
              ],
            },
          ],
          { providerOptionsName },
        );

        expect(result.contents[0].parts[0]).toEqual({
          fileData: { mimeType: 'video/mp4', fileUri },
          videoMetadata: expected,
        });
      },
    );

    it.each<LanguageModelV3FilePart['providerOptions']>([
      undefined,
      {},
      { google: { videoMetadata: null } },
    ])(
      'should omit videoMetadata when it is not provided (%j)',
      providerOptions => {
        const result = convertToGoogleGenerativeAIMessages([
          {
            role: 'user',
            content: [
              {
                type: 'file',
                data: 'AAECAw==',
                mediaType: 'video/mp4',
                providerOptions,
              },
            ],
          },
        ]);

        expect(result.contents[0].parts[0]).toEqual({
          inlineData: { mimeType: 'video/mp4', data: 'AAECAw==' },
        });
      },
    );
  });
});

describe('tool messages', () => {
  it('should convert tool result messages to function responses', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'testFunction',
            toolCallId: 'testCallId',
            output: { type: 'json', value: { someData: 'test result' } },
          },
        ],
      },
    ]);

    expect(result).toEqual({
      systemInstruction: undefined,
      contents: [
        {
          role: 'user',
          parts: [
            {
              functionResponse: {
                id: 'testCallId',
                name: 'testFunction',
                response: {
                  name: 'testFunction',
                  content: { someData: 'test result' },
                },
              },
            },
          ],
        },
      ],
    });
  });

  it('should serialize JSON Schema references in function response content', async () => {
    const toolResult = {
      tools: [
        {
          name: 'find_records',
          inputSchema: {
            $defs: {
              Node: {
                type: 'object',
                properties: {
                  child: { $ref: '#/$defs/Node' },
                },
              },
            },
            $ref: '#/$defs/Node',
          },
        },
      ],
    };

    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'get_schema',
            toolCallId: 'testCallId',
            output: { type: 'json', value: toolResult },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionResponse: {
        id: 'testCallId',
        name: 'get_schema',
        response: {
          name: 'get_schema',
          content: JSON.stringify(toolResult),
        },
      },
    });
  });

  it('should convert tool result content with image-data into functionResponse parts', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'imageGenerator',
            toolCallId: 'testCallId',
            output: {
              type: 'content',
              value: [
                {
                  type: 'text',
                  text: 'Here is the generated image:',
                },
                {
                  type: 'image-data',
                  data: 'base64encodedimagedata',
                  mediaType: 'image/jpeg',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result).toEqual({
      systemInstruction: undefined,
      contents: [
        {
          role: 'user',
          parts: [
            {
              functionResponse: {
                id: 'testCallId',
                name: 'imageGenerator',
                response: {
                  name: 'imageGenerator',
                  content: 'Here is the generated image:',
                },
                parts: [
                  {
                    inlineData: {
                      mimeType: 'image/jpeg',
                      data: 'base64encodedimagedata',
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
  });

  it('should convert tool result content with file-data into functionResponse parts', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'documentReader',
            toolCallId: 'testCallId',
            output: {
              type: 'content',
              value: [
                {
                  type: 'file-data',
                  data: 'base64pdfdata',
                  mediaType: 'application/pdf',
                  filename: 'report.pdf',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionResponse: {
        id: 'testCallId',
        name: 'documentReader',
        response: {
          name: 'documentReader',
          content: 'Tool executed successfully.',
        },
        parts: [
          {
            inlineData: {
              mimeType: 'application/pdf',
              data: 'base64pdfdata',
            },
          },
        ],
      },
    });
  });

  it('should convert tool result content with image-url data URL into functionResponse parts', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'imageGenerator',
            toolCallId: 'testCallId',
            output: {
              type: 'content',
              value: [
                {
                  type: 'image-url',
                  url: 'data:image/png;base64,base64pngdata',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionResponse: {
        id: 'testCallId',
        name: 'imageGenerator',
        response: {
          name: 'imageGenerator',
          content: 'Tool executed successfully.',
        },
        parts: [
          {
            inlineData: {
              mimeType: 'image/png',
              data: 'base64pngdata',
            },
          },
        ],
      },
    });
  });

  it('should convert GCS file-url tool result parts into functionResponse file data', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'imageViewer',
              toolCallId: 'testCallId',
              output: {
                type: 'content',
                value: [
                  {
                    type: 'file-url',
                    url: 'gs://example-bucket/renditions/hero.png',
                    mediaType: 'image/png',
                  },
                ],
              },
            },
          ],
        },
      ],
      {
        supportedFunctionResponseUrls: { 'image/png': [/^gs:\/\/.*$/] },
      },
    );

    expect(result.contents[0].parts[0]).toEqual({
      functionResponse: {
        id: 'testCallId',
        name: 'imageViewer',
        response: {
          name: 'imageViewer',
          content: 'Tool executed successfully.',
        },
        parts: [
          {
            fileData: {
              mimeType: 'image/png',
              fileUri: 'gs://example-bucket/renditions/hero.png',
            },
          },
        ],
      },
    });
  });

  it('should forward non-data image-url tool result parts as text content', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'imageGenerator',
            toolCallId: 'testCallId',
            output: {
              type: 'content',
              value: [
                {
                  type: 'image-url',
                  url: 'https://example.com/image.png',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionResponse: {
        id: 'testCallId',
        name: 'imageGenerator',
        response: {
          name: 'imageGenerator',
          content: '{"type":"image-url","url":"https://example.com/image.png"}',
        },
      },
    });
  });

  it('should forward non-data file-url tool result parts as text content', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'documentReader',
            toolCallId: 'testCallId',
            output: {
              type: 'content',
              value: [
                {
                  type: 'file-url',
                  url: 'https://example.com/report.pdf',
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionResponse: {
        id: 'testCallId',
        name: 'documentReader',
        response: {
          name: 'documentReader',
          content: '{"type":"file-url","url":"https://example.com/report.pdf"}',
        },
      },
    });
  });

  it('should use legacy tool-result conversion when functionResponse parts are unsupported', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'imageGenerator',
              toolCallId: 'testCallId',
              output: {
                type: 'content',
                value: [
                  {
                    type: 'text',
                    text: 'Here is the generated image:',
                  },
                  {
                    type: 'image-data',
                    data: 'base64encodedimagedata',
                    mediaType: 'image/jpeg',
                  },
                  {
                    type: 'file-data',
                    data: 'base64pdfdata',
                    mediaType: 'application/pdf',
                    filename: 'report.pdf',
                  },
                ],
              },
            },
          ],
        },
      ],
      { supportsFunctionResponseParts: false },
    );

    expect(result.contents[0].parts).toEqual([
      {
        functionResponse: {
          id: 'testCallId',
          name: 'imageGenerator',
          response: {
            name: 'imageGenerator',
            content: 'Here is the generated image:',
          },
        },
      },
      {
        inlineData: {
          mimeType: 'image/jpeg',
          data: 'base64encodedimagedata',
        },
      },
      {
        text: 'Tool executed successfully and returned this image as a response',
      },
      {
        inlineData: {
          mimeType: 'application/pdf',
          data: 'base64pdfdata',
        },
      },
      {
        text: 'Tool executed successfully and returned this file as a response',
      },
    ]);
  });

  it('issue #16072: should not serialize PDF file tool results as text on the non-Gemini-3 path', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'catalogSearch',
              toolCallId: 'testCallId',
              output: {
                type: 'content',
                value: [
                  { type: 'text', text: 'metadata' },
                  {
                    type: 'file-data',
                    data: 'JVBERi0xLjQK',
                    mediaType: 'application/pdf',
                  },
                ],
              },
            },
          ],
        },
      ],
      { supportsFunctionResponseParts: false },
    );

    const textParts = result.contents.flatMap(content =>
      content.parts
        .filter(part => 'text' in part)
        .map(part => (part as { text: string }).text),
    );

    expect(textParts).not.toEqual(
      expect.arrayContaining([expect.stringContaining('JVBERi0xLjQK')]),
    );
    expect(result.contents[0].parts).toContainEqual({
      inlineData: {
        mimeType: 'application/pdf',
        data: 'JVBERi0xLjQK',
      },
    });
  });

  it('should keep URL tool result parts on the legacy path', async () => {
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'documentReader',
              toolCallId: 'testCallId',
              output: {
                type: 'content',
                value: [
                  {
                    type: 'image-url',
                    url: 'https://example.com/image.png',
                  },
                  {
                    type: 'file-url',
                    url: 'https://example.com/report.pdf',
                  },
                ],
              },
            },
          ],
        },
      ],
      { supportsFunctionResponseParts: false },
    );

    expect(result.contents[0].parts).toEqual([
      {
        text: '{"type":"image-url","url":"https://example.com/image.png"}',
      },
      {
        text: '{"type":"file-url","url":"https://example.com/report.pdf"}',
      },
    ]);
  });
});

describe('assistant messages', () => {
  it('should add PNG image parts for base64 encoded files', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [{ type: 'file', data: 'AAECAw==', mediaType: 'image/png' }],
      },
    ]);

    expect(result).toEqual({
      systemInstruction: undefined,
      contents: [
        {
          role: 'model',
          parts: [
            {
              inlineData: {
                data: 'AAECAw==',
                mimeType: 'image/png',
              },
            },
          ],
        },
      ],
    });
  });

  it('should include thought flag on file parts when set in providerOptions', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'file',
            data: 'AAECAw==',
            mediaType: 'image/png',
            providerOptions: {
              google: { thought: true, thoughtSignature: 'sig1' },
            },
          },
          {
            type: 'file',
            data: 'BAUG',
            mediaType: 'image/jpeg',
          },
        ],
      },
    ]);

    expect(result).toEqual({
      systemInstruction: undefined,
      contents: [
        {
          role: 'model',
          parts: [
            {
              inlineData: {
                data: 'AAECAw==',
                mimeType: 'image/png',
              },
              thought: true,
              thoughtSignature: 'sig1',
            },
            {
              inlineData: {
                data: 'BAUG',
                mimeType: 'image/jpeg',
              },
              thoughtSignature: undefined,
            },
          ],
        },
      ],
    });
  });

  it('should throw error for URL file data in assistant messages', async () => {
    expect(() =>
      convertToGoogleGenerativeAIMessages([
        {
          role: 'assistant',
          content: [
            {
              type: 'file',
              data: new URL('https://example.com/image.png'),
              mediaType: 'image/png',
            },
          ],
        },
      ]),
    ).toThrow('File data URLs in assistant messages are not supported');
  });
});

describe('parallel tool calls', () => {
  it('should include thought signature on functionCall when provided', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call1',
            toolName: 'checkweather',
            input: { city: 'paris' },
            providerOptions: { google: { thoughtSignature: 'sig_parallel' } },
          },
          {
            type: 'tool-call',
            toolCallId: 'call2',
            toolName: 'checkweather',
            input: { city: 'london' },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionCall: {
        id: 'call1',
        args: { city: 'paris' },
        name: 'checkweather',
      },
      thoughtSignature: 'sig_parallel',
    });

    expect(result.contents[0].parts[1]).toEqual({
      functionCall: {
        id: 'call2',
        args: { city: 'london' },
        name: 'checkweather',
      },
      thoughtSignature: undefined,
    });
  });

  it('should parse JSON string input into args object for functionCall', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call1',
            toolName: 'checkweather',
            input: '{"city":"berlin","units":"metric"}',
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionCall: {
        id: 'call1',
        args: { city: 'berlin', units: 'metric' },
        name: 'checkweather',
      },
      thoughtSignature: undefined,
    });
  });

  it('should handle circular references in tool-result without recursion error', async () => {
    const cyclicObj: any = { status: 'ok' };
    cyclicObj.self = cyclicObj;

    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'inspectData',
            toolCallId: 'call_cycle',
            output: { type: 'json', value: cyclicObj },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionResponse: {
        id: 'call_cycle',
        name: 'inspectData',
        response: {
          name: 'inspectData',
          content: { status: 'ok', self: '[Circular]' },
        },
      },
    });
  });

  it('should handle circular references and BigInt with $ref in tool-result safely', async () => {
    const cyclicSchema: any = {
      $ref: '#/components/schemas/Item',
      count: BigInt('100'),
    };
    cyclicSchema.self = cyclicSchema;

    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'getSchema',
            toolCallId: 'call_schema',
            output: { type: 'json', value: cyclicSchema },
          },
        ],
      },
    ]);

    const content = (result.contents[0].parts[0] as any).functionResponse
      .response.content;
    expect(content).toBe(
      JSON.stringify({
        $ref: '#/components/schemas/Item',
        count: '100',
        self: '[Circular]',
      }),
    );
  });

  it('should preserve reused non-circular objects with $ref in tool-result', async () => {
    const shared: any = { id: 1 };
    const schema: any = {
      $ref: '#/components/schemas/Item',
      first: shared,
      second: shared,
    };

    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'getSchema',
            toolCallId: 'call_schema',
            output: { type: 'json', value: schema },
          },
        ],
      },
    ]);

    const content = (result.contents[0].parts[0] as any).functionResponse
      .response.content;
    expect(content).toBe(JSON.stringify(schema));
    expect(JSON.parse(content)).toEqual({
      $ref: '#/components/schemas/Item',
      first: { id: 1 },
      second: { id: 1 },
    });
  });
});

describe('tool results with thought signatures', () => {
  it('should include thought signature on functionCall but not on functionResponse', async () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call1',
            toolName: 'readdata',
            input: { userId: '123' },
            providerOptions: { google: { thoughtSignature: 'sig_original' } },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call1',
            toolName: 'readdata',
            output: {
              type: 'error-text',
              value: 'file not found',
            },
            providerOptions: { google: { thoughtSignature: 'sig_original' } },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionCall: {
        id: 'call1',
        args: { userId: '123' },
        name: 'readdata',
      },
      thoughtSignature: 'sig_original',
    });

    expect(result.contents[1].parts[0]).toEqual({
      functionResponse: {
        id: 'call1',
        name: 'readdata',
        response: {
          content: 'file not found',
          name: 'readdata',
        },
      },
    });

    expect(result.contents[1].parts[0]).not.toHaveProperty('thoughtSignature');
  });
});

describe('server tool combination round-trip', () => {
  it('should convert assistant tool-call with serverToolCallId to toolCall wire format', () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tc-1',
            toolName: 'server:GOOGLE_SEARCH_WEB',
            input: JSON.stringify({ query: 'test' }),
            providerOptions: {
              google: {
                serverToolCallId: 'server-id-1',
                serverToolType: 'GOOGLE_SEARCH_WEB',
                thoughtSignature: 'sig-abc',
              },
            },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      toolCall: {
        toolType: 'GOOGLE_SEARCH_WEB',
        args: { query: 'test' },
        id: 'server-id-1',
      },
      thoughtSignature: 'sig-abc',
    });
  });

  it('should convert assistant tool-call without serverToolCallId to functionCall wire format', () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tc-1',
            toolName: 'weather',
            input: { location: 'SF' },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      functionCall: {
        id: 'tc-1',
        name: 'weather',
        args: { location: 'SF' },
      },
      thoughtSignature: undefined,
    });
  });

  it('should convert tool result with serverToolCallId to toolResponse on last model content', () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tc-1',
            toolName: 'server:GOOGLE_SEARCH_WEB',
            input: JSON.stringify({ query: 'test' }),
            providerOptions: {
              google: {
                serverToolCallId: 'server-id-1',
                serverToolType: 'GOOGLE_SEARCH_WEB',
              },
            },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tc-1',
            toolName: 'server:GOOGLE_SEARCH_WEB',
            output: { type: 'json', value: { results: ['a'] } },
            providerOptions: {
              google: {
                serverToolCallId: 'server-id-1',
                serverToolType: 'GOOGLE_SEARCH_WEB',
                thoughtSignature: 'sig-resp',
              },
            },
          },
        ],
      },
    ]);

    expect(result.contents[0].role).toBe('model');
    expect(result.contents[0].parts).toHaveLength(2);

    expect(result.contents[0].parts[0]).toEqual({
      toolCall: {
        toolType: 'GOOGLE_SEARCH_WEB',
        args: { query: 'test' },
        id: 'server-id-1',
      },
      thoughtSignature: undefined,
    });

    expect(result.contents[0].parts[1]).toEqual({
      toolResponse: {
        toolType: 'GOOGLE_SEARCH_WEB',
        response: { results: ['a'] },
        id: 'server-id-1',
      },
      thoughtSignature: 'sig-resp',
    });
  });

  it('should parse string input for server tool call args', () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tc-1',
            toolName: 'server:GOOGLE_SEARCH_WEB',
            input: '{"query":"hello"}',
            providerOptions: {
              google: {
                serverToolCallId: 'sid-1',
                serverToolType: 'GOOGLE_SEARCH_WEB',
              },
            },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      toolCall: {
        toolType: 'GOOGLE_SEARCH_WEB',
        args: { query: 'hello' },
        id: 'sid-1',
      },
      thoughtSignature: undefined,
    });
  });

  it('should pass object input directly for server tool call args', () => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tc-1',
            toolName: 'server:GOOGLE_SEARCH_WEB',
            input: { query: 'hello' },
            providerOptions: {
              google: {
                serverToolCallId: 'sid-1',
                serverToolType: 'GOOGLE_SEARCH_WEB',
              },
            },
          },
        ],
      },
    ]);

    expect(result.contents[0].parts[0]).toEqual({
      toolCall: {
        toolType: 'GOOGLE_SEARCH_WEB',
        args: { query: 'hello' },
        id: 'sid-1',
      },
      thoughtSignature: undefined,
    });
  });
});

describe('Gemini 3 missing thoughtSignature mitigation', () => {
  const promptWithToolCallMissingSignature = [
    { role: 'user' as const, content: [{ type: 'text' as const, text: 'hi' }] },
    {
      role: 'assistant' as const,
      content: [
        {
          type: 'tool-call' as const,
          toolCallId: 'tc_1',
          toolName: 'weather',
          input: { location: 'SF' },
        },
      ],
    },
    {
      role: 'tool' as const,
      content: [
        {
          type: 'tool-result' as const,
          toolCallId: 'tc_1',
          toolName: 'weather',
          output: { type: 'json' as const, value: { temperature: 72 } },
        },
      ],
    },
  ];

  it('injects skip_thought_signature_validator and emits a warning for Gemini 3 when a tool-call has no signature', () => {
    const onWarning = vi.fn();
    const result = convertToGoogleGenerativeAIMessages(
      promptWithToolCallMissingSignature,
      { isGemini3Model: true, onWarning },
    );

    const assistant = result.contents.find(c => c.role === 'model');
    expect(assistant?.parts[0]).toMatchObject({
      functionCall: { id: 'tc_1', name: 'weather', args: { location: 'SF' } },
      thoughtSignature: SKIP_THOUGHT_SIGNATURE_VALIDATOR,
    });
    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(onWarning.mock.calls[0][0]).toMatchObject({
      type: 'other',
      message: expect.stringContaining('skip_thought_signature_validator'),
    });
    expect(onWarning.mock.calls[0][0].message).toContain('`weather`');
  });

  it('does NOT inject the sentinel or warn for unsigned parallel calls after a signed call', () => {
    const onWarning = vi.fn();
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'tc_paris',
              toolName: 'get_weather',
              input: { city: 'Paris' },
              providerOptions: {
                vertex: { thoughtSignature: 'parallel_batch_signature' },
              },
            },
            {
              type: 'tool-call',
              toolCallId: 'tc_tokyo',
              toolName: 'get_weather',
              input: { city: 'Tokyo' },
            },
            {
              type: 'tool-call',
              toolCallId: 'tc_new_york',
              toolName: 'get_weather',
              input: { city: 'New York' },
            },
          ],
        },
      ],
      {
        isGemini3Model: true,
        providerOptionsName: 'googleVertex',
        onWarning,
      },
    );

    expect(result.contents[0].parts).toStrictEqual([
      {
        functionCall: {
          id: 'tc_paris',
          name: 'get_weather',
          args: { city: 'Paris' },
        },
        thoughtSignature: 'parallel_batch_signature',
      },
      {
        functionCall: {
          id: 'tc_tokyo',
          name: 'get_weather',
          args: { city: 'Tokyo' },
        },
        thoughtSignature: undefined,
      },
      {
        functionCall: {
          id: 'tc_new_york',
          name: 'get_weather',
          args: { city: 'New York' },
        },
        thoughtSignature: undefined,
      },
    ]);
    expect(onWarning).not.toHaveBeenCalled();
  });

  it('does NOT inject the sentinel when other response parts separate parallel function calls', () => {
    const onWarning = vi.fn();
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'tc_signed',
              toolName: 'weather',
              input: { location: 'SF' },
              providerOptions: {
                google: { thoughtSignature: 'signed_batch' },
              },
            },
            {
              type: 'text',
              text: 'Checking another city in the same response.',
            },
            {
              type: 'tool-call',
              toolCallId: 'tc_unsigned',
              toolName: 'weather',
              input: { location: 'NYC' },
            },
          ],
        },
      ],
      { isGemini3Model: true, onWarning },
    );

    expect(result.contents[0].parts[2]).toStrictEqual({
      functionCall: {
        id: 'tc_unsigned',
        name: 'weather',
        args: { location: 'NYC' },
      },
      thoughtSignature: undefined,
    });
    expect(onWarning).not.toHaveBeenCalled();
  });

  it('does NOT inject the sentinel when server tool parts separate parallel function calls', () => {
    const onWarning = vi.fn();
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'signed_function_call',
              toolName: 'weather',
              input: { location: 'SF' },
              providerOptions: {
                google: { thoughtSignature: 'function_signature' },
              },
            },
            {
              type: 'tool-call',
              toolCallId: 'server_call',
              toolName: 'server:GOOGLE_SEARCH_WEB',
              input: { query: 'weather' },
              providerOptions: {
                google: {
                  serverToolCallId: 'server_call',
                  serverToolType: 'GOOGLE_SEARCH_WEB',
                  thoughtSignature: 'server_call_signature',
                },
              },
            },
            {
              type: 'tool-result',
              toolCallId: 'server_call',
              toolName: 'server:GOOGLE_SEARCH_WEB',
              output: { type: 'json', value: { results: [] } },
              providerOptions: {
                google: {
                  serverToolCallId: 'server_call',
                  serverToolType: 'GOOGLE_SEARCH_WEB',
                  thoughtSignature: 'server_response_signature',
                },
              },
            },
            {
              type: 'tool-call',
              toolCallId: 'unsigned_function_call',
              toolName: 'weather',
              input: { location: 'NYC' },
            },
          ],
        },
      ],
      { isGemini3Model: true, onWarning },
    );

    expect(result.contents[0].parts[3]).toStrictEqual({
      functionCall: {
        id: 'unsigned_function_call',
        name: 'weather',
        args: { location: 'NYC' },
      },
      thoughtSignature: undefined,
    });
    expect(onWarning).not.toHaveBeenCalled();
  });

  it('injects the sentinel when a signed server tool call precedes an unsigned function call', () => {
    const onWarning = vi.fn();
    const result = convertToGoogleGenerativeAIMessages(
      [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'server_call',
              toolName: 'server:GOOGLE_SEARCH_WEB',
              input: { query: 'weather' },
              providerOptions: {
                google: {
                  serverToolCallId: 'server_call',
                  serverToolType: 'GOOGLE_SEARCH_WEB',
                  thoughtSignature: 'server_signature',
                },
              },
            },
            {
              type: 'tool-call',
              toolCallId: 'function_call',
              toolName: 'weather',
              input: { location: 'NYC' },
            },
          ],
        },
      ],
      { isGemini3Model: true, onWarning },
    );

    expect(result.contents[0].parts).toStrictEqual([
      {
        toolCall: {
          toolType: 'GOOGLE_SEARCH_WEB',
          args: { query: 'weather' },
          id: 'server_call',
        },
        thoughtSignature: 'server_signature',
      },
      {
        functionCall: {
          id: 'function_call',
          name: 'weather',
          args: { location: 'NYC' },
        },
        thoughtSignature: SKIP_THOUGHT_SIGNATURE_VALIDATOR,
      },
    ]);
    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(onWarning.mock.calls[0][0].message).toContain('`weather`');
  });

  it('does NOT inject the sentinel for non-Gemini-3 models', () => {
    const onWarning = vi.fn();
    const result = convertToGoogleGenerativeAIMessages(
      promptWithToolCallMissingSignature,
      { isGemini3Model: false, onWarning },
    );

    const assistant = result.contents.find(c => c.role === 'model');
    expect(assistant?.parts[0]).toMatchObject({
      functionCall: { id: 'tc_1', name: 'weather', args: { location: 'SF' } },
      thoughtSignature: undefined,
    });
    expect(onWarning).not.toHaveBeenCalled();
  });

  it('does NOT inject the sentinel when a real signature is present under `google`', () => {
    const onWarning = vi.fn();
    const result = convertToGoogleGenerativeAIMessages(
      [
        { role: 'user', content: [{ type: 'text', text: 'hi' }] },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'tc_1',
              toolName: 'weather',
              input: { location: 'SF' },
              providerOptions: { google: { thoughtSignature: 'real_sig' } },
            },
          ],
        },
      ],
      { isGemini3Model: true, onWarning },
    );

    const assistant = result.contents.find(c => c.role === 'model');
    expect(assistant?.parts[0]).toMatchObject({
      thoughtSignature: 'real_sig',
    });
    expect(onWarning).not.toHaveBeenCalled();
  });

  it('does NOT inject the sentinel when a real signature is present under `vertex` (Vertex provider, gateway failover)', () => {
    const onWarning = vi.fn();
    const result = convertToGoogleGenerativeAIMessages(
      [
        { role: 'user', content: [{ type: 'text', text: 'hi' }] },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'tc_1',
              toolName: 'weather',
              input: { location: 'SF' },
              providerOptions: { vertex: { thoughtSignature: 'vertex_sig' } },
            },
          ],
        },
      ],
      {
        isGemini3Model: true,
        providerOptionsName: 'vertex',
        onWarning,
      },
    );

    const assistant = result.contents.find(c => c.role === 'model');
    expect(assistant?.parts[0]).toMatchObject({
      thoughtSignature: 'vertex_sig',
    });
    expect(onWarning).not.toHaveBeenCalled();
  });

  it('does NOT inject the sentinel when a real signature is present under `googleVertex`', () => {
    const onWarning = vi.fn();
    const result = convertToGoogleGenerativeAIMessages(
      [
        { role: 'user', content: [{ type: 'text', text: 'hi' }] },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'tc_1',
              toolName: 'weather',
              input: { location: 'SF' },
              providerOptions: {
                googleVertex: { thoughtSignature: 'google_vertex_sig' },
              },
            },
          ],
        },
      ],
      { isGemini3Model: true, onWarning },
    );

    const assistant = result.contents.find(c => c.role === 'model');
    expect(assistant?.parts[0]).toMatchObject({
      thoughtSignature: 'google_vertex_sig',
    });
    expect(onWarning).not.toHaveBeenCalled();
  });

  it('emits one warning per request listing each affected tool name (parallel calls without signatures)', () => {
    const onWarning = vi.fn();
    convertToGoogleGenerativeAIMessages(
      [
        { role: 'user', content: [{ type: 'text', text: 'hi' }] },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'tc_1',
              toolName: 'weather',
              input: { location: 'SF' },
            },
            {
              type: 'tool-call',
              toolCallId: 'tc_2',
              toolName: 'weather',
              input: { location: 'NYC' },
            },
            {
              type: 'tool-call',
              toolCallId: 'tc_3',
              toolName: 'search',
              input: { query: 'q' },
            },
          ],
        },
      ],
      { isGemini3Model: true, onWarning },
    );

    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(onWarning.mock.calls[0][0].message).toContain('3 ');
    expect(onWarning.mock.calls[0][0].message).toContain('`weather`');
    expect(onWarning.mock.calls[0][0].message).toContain('`search`');
  });
});

it.each(['{"city":', 'null'])(
  'retains malformed input or parsed null without throwing: %s',
  input => {
    const result = convertToGoogleGenerativeAIMessages([
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call1',
            toolName: 'weather',
            input,
          },
        ],
      },
    ]);
    expect((result.contents[0].parts[0] as any).functionCall.args).toBe(
      input === 'null' ? null : input,
    );
  },
);

it('keeps non-ref tool results JSON serializable with BigInt and cycles', () => {
  const value: any = { count: BigInt('42') };
  value.self = value;
  const result = convertToGoogleGenerativeAIMessages([
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call1',
          toolName: 'inspect',
          output: { type: 'json', value },
        },
      ],
    },
  ]);
  expect(
    (result.contents[0].parts[0] as any).functionResponse.response.content,
  ).toEqual({ count: '42', self: '[Circular]' });
  expect(() => JSON.stringify(result)).not.toThrow();
});

it('serializes BigInt returned by toJSON in structured tool results', () => {
  const result = convertToGoogleGenerativeAIMessages([
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call1',
          toolName: 'inspect',
          output: {
            type: 'json',
            value: { count: { toJSON: () => BigInt('42') } } as any,
          },
        },
      ],
    },
  ]);
  expect(
    (result.contents[0].parts[0] as any).functionResponse.response.content,
  ).toEqual({ count: '42' });
});
