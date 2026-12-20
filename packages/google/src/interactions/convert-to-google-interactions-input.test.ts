import type { LanguageModelV4Prompt } from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';
import { convertToGoogleInteractionsInput } from './convert-to-google-interactions-input';

describe('convertToGoogleInteractionsInput', () => {
  describe('image reference types', () => {
    it('annotates base and mask images and warns on non-image parts', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: { type: 'data', data: 'AQID' },
              providerOptions: { google: { referenceType: 'base_image' } },
            },
            {
              type: 'file',
              mediaType: 'image/png',
              data: { type: 'data', data: 'BAUG' },
              providerOptions: { google: { referenceType: 'mask' } },
            },
            {
              type: 'file',
              mediaType: 'application/pdf',
              data: { type: 'data', data: 'BwgJ' },
              providerOptions: { google: { referenceType: 'mask' } },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toEqual([
        {
          type: 'user_input',
          content: [
            {
              type: 'image',
              data: 'AQID',
              mime_type: 'image/png',
              annotations: [
                { type: 'image_metadata', reference_type: 'base_image' },
              ],
            },
            {
              type: 'image',
              data: 'BAUG',
              mime_type: 'image/png',
              annotations: [{ type: 'image_metadata', reference_type: 'mask' }],
            },
            { type: 'document', data: 'BwgJ', mime_type: 'application/pdf' },
          ],
        },
      ]);
      expect(result.warnings).toEqual([
        {
          type: 'other',
          message:
            'google.interactions: referenceType applies to image parts only; ignored for "application/pdf".',
        },
      ]);
    });
  });

  describe('text-only prompts', () => {
    it('emits a single-turn array of text content blocks', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Hello, how are you?' }],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result).toMatchInlineSnapshot(`
        {
          "input": [
            {
              "content": [
                {
                  "text": "Hello, how are you?",
                  "type": "text",
                },
              ],
              "type": "user_input",
            },
          ],
          "systemInstruction": undefined,
          "warnings": [],
        }
      `);
    });

    it('extracts system messages into systemInstruction', () => {
      const prompt: LanguageModelV4Prompt = [
        { role: 'system', content: 'You are a helpful assistant.' },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Hi' }],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.systemInstruction).toBe('You are a helpful assistant.');
    });
  });

  describe('mid-conversation system instructions', () => {
    const user: LanguageModelV4Prompt[number] = {
      role: 'user',
      content: [{ type: 'text', text: 'Hello' }],
    };
    const assistant: LanguageModelV4Prompt[number] = {
      role: 'assistant',
      content: [{ type: 'text', text: 'Hi' }],
    };

    it('keeps leading instructions separate and merges consecutive updates into one system_input', () => {
      const result = convertToGoogleInteractionsInput({
        prompt: [
          { role: 'system', content: 'Baseline one' },
          { role: 'system', content: 'Baseline two' },
          user,
          assistant,
          { role: 'system', content: 'Use Spanish' },
          { role: 'system', content: 'Be brief' },
          user,
        ],
      });

      expect(result.systemInstruction).toBe('Baseline one\n\nBaseline two');
      expect(result.input).toEqual([
        { type: 'user_input', content: [{ type: 'text', text: 'Hello' }] },
        { type: 'model_output', content: [{ type: 'text', text: 'Hi' }] },
        {
          type: 'system_input',
          content: [
            { type: 'text', text: 'Use Spanish' },
            { type: 'text', text: 'Be brief' },
          ],
        },
        { type: 'user_input', content: [{ type: 'text', text: 'Hello' }] },
      ]);
      expect(result.warnings).toEqual([]);
    });

    it('supports an explicit update before the first local user message in a stateful request', () => {
      const result = convertToGoogleInteractionsInput({
        previousInteractionId: 'prior',
        prompt: [
          { role: 'system', content: 'Baseline' },
          {
            role: 'system',
            content: 'Use Spanish',
            providerOptions: { google: { systemInput: true } },
          },
          user,
        ],
      });

      expect(result.systemInstruction).toBe('Baseline');
      expect(result.input[0]).toEqual({
        type: 'system_input',
        content: [{ type: 'text', text: 'Use Spanish' }],
      });
    });

    it('does not promote an update to the baseline after compaction', () => {
      const result = convertToGoogleInteractionsInput({
        previousInteractionId: 'prior',
        prompt: [
          {
            role: 'assistant',
            content: [
              {
                type: 'text',
                text: 'Hi',
                providerOptions: { google: { interactionId: 'prior' } },
              },
            ],
          },
          { role: 'system', content: 'Use Spanish' },
          user,
        ],
      });

      expect(result.systemInstruction).toBeUndefined();
      expect(result.input.map(step => step.type)).toEqual([
        'system_input',
        'user_input',
      ]);
    });

    it('adds registered function definitions and removes tools by descriptor without requiring text', () => {
      const result = convertToGoogleInteractionsInput({
        prompt: [
          {
            role: 'system',
            content: '',
            providerOptions: {
              google: { addedTools: ['escalate'], removedTools: ['refund'] },
            },
          },
          user,
        ],
        tools: [
          {
            type: 'function',
            name: 'escalate',
            description: 'Escalate an issue',
            inputSchema: { type: 'object', properties: {} },
            providerOptions: { google: { omitFromRequestTools: true } },
          },
          {
            type: 'function',
            name: 'refund',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      });

      expect(result.systemInstruction).toBeUndefined();
      expect(result.input[0]).toEqual({
        type: 'system_input',
        content: [],
        added_tools: [
          {
            type: 'function',
            name: 'escalate',
            description: 'Escalate an issue',
            parameters: { type: 'object', properties: {} },
          },
        ],
        removed_tools: [{ type: 'function', name: 'refund' }],
      });
    });

    it.each(['addedTools', 'removedTools'])(
      'rejects missing and provider-defined tools in %s',
      option => {
        for (const tools of [
          undefined,
          [
            {
              type: 'provider' as const,
              id: 'google.google_search' as const,
              name: 'search',
              args: {},
            },
          ],
        ]) {
          expect(() =>
            convertToGoogleInteractionsInput({
              prompt: [
                {
                  role: 'system',
                  content: '',
                  providerOptions: { google: { [option]: ['search'] } },
                },
                user,
              ],
              tools,
            }),
          ).toThrow('only registered, active function tools');
        }
      },
    );

    it.each<LanguageModelV4Prompt>([
      [user, { role: 'system', content: 'Use Spanish' }],
      [user, { role: 'system', content: 'Use Spanish' }, assistant],
      [
        user,
        { role: 'system', content: 'Use Spanish' },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call',
              toolName: 'test',
              output: { type: 'text', value: 'result' },
            },
          ],
        },
      ],
    ])(
      'rejects an update without an immediately following user message: %j',
      (...prompt) => {
        expect(() => convertToGoogleInteractionsInput({ prompt })).toThrow(
          'must be followed directly by a user message',
        );
      },
    );

    it('rejects empty updates and empty following user messages', () => {
      for (const prompt of [
        [user, { role: 'system' as const, content: '' }, user],
        [
          user,
          { role: 'system' as const, content: 'Use Spanish' },
          { role: 'user' as const, content: [] },
        ],
      ]) {
        expect(() => convertToGoogleInteractionsInput({ prompt })).toThrow(
          'requires text or tool updates',
        );
      }
    });
  });

  describe('image file parts', () => {
    it('maps a base64 / Uint8Array data part to an inline image block', () => {
      const bytes = new Uint8Array([1, 2, 3, 4]);
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Describe this' },
            {
              type: 'file',
              mediaType: 'image/png',
              data: { type: 'data', data: bytes },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result).toMatchInlineSnapshot(`
        {
          "input": [
            {
              "content": [
                {
                  "text": "Describe this",
                  "type": "text",
                },
                {
                  "data": "AQIDBA==",
                  "mime_type": "image/png",
                  "type": "image",
                },
              ],
              "type": "user_input",
            },
          ],
          "systemInstruction": undefined,
          "warnings": [],
        }
      `);
    });

    it('passes a base64-string data part through untouched', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'image/jpeg',
              data: { type: 'data', data: 'SGVsbG8=' },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "data": "SGVsbG8=",
                "mime_type": "image/jpeg",
                "type": "image",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('maps a url data part to an image block with `uri` (URL passthrough)', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Describe this' },
            {
              type: 'file',
              mediaType: 'image/png',
              data: {
                type: 'url',
                url: new URL('https://example.com/cat.png'),
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result).toMatchInlineSnapshot(`
        {
          "input": [
            {
              "content": [
                {
                  "text": "Describe this",
                  "type": "text",
                },
                {
                  "mime_type": "image/png",
                  "type": "image",
                  "uri": "https://example.com/cat.png",
                },
              ],
              "type": "user_input",
            },
          ],
          "systemInstruction": undefined,
          "warnings": [],
        }
      `);
    });

    it('omits mime_type for url parts when only a top-level mediaType is given', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'image',
              data: {
                type: 'url',
                url: new URL('https://example.com/cat.png'),
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "type": "image",
                "uri": "https://example.com/cat.png",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('maps a reference data part to an image block with the resolved Files API URI', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Describe this' },
            {
              type: 'file',
              mediaType: 'image/png',
              data: {
                type: 'reference',
                reference: {
                  google:
                    'https://generativelanguage.googleapis.com/v1beta/files/abc123',
                },
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result).toMatchInlineSnapshot(`
        {
          "input": [
            {
              "content": [
                {
                  "text": "Describe this",
                  "type": "text",
                },
                {
                  "mime_type": "image/png",
                  "type": "image",
                  "uri": "https://generativelanguage.googleapis.com/v1beta/files/abc123",
                },
              ],
              "type": "user_input",
            },
          ],
          "systemInstruction": undefined,
          "warnings": [],
        }
      `);
    });

    it('throws when a reference does not contain a `google` entry', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: {
                type: 'reference',
                reference: { openai: 'file-abc' },
              },
            },
          ],
        },
      ];

      expect(() => convertToGoogleInteractionsInput({ prompt })).toThrow();
    });

    it('threads mediaResolution onto inline image blocks', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: { type: 'data', data: 'SGVsbG8=' },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({
        prompt,
        mediaResolution: 'high',
      });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "data": "SGVsbG8=",
                "mime_type": "image/png",
                "resolution": "high",
                "type": "image",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });
  });

  describe('document file parts', () => {
    it('maps an application/pdf data part to a document block', () => {
      const bytes = new Uint8Array([1, 2, 3]);
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'application/pdf',
              data: { type: 'data', data: bytes },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "data": "AQID",
                "mime_type": "application/pdf",
                "type": "document",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('passes a base64-string PDF data part through as a document block', () => {
      const prompt: LanguageModelV4Prompt = [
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
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "data": "JVBERi0=",
                "mime_type": "application/pdf",
                "type": "document",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('maps a url PDF data part to a document block with `uri` (URL passthrough)', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Summarize this' },
            {
              type: 'file',
              mediaType: 'application/pdf',
              data: {
                type: 'url',
                url: new URL('https://example.com/paper.pdf'),
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result).toMatchInlineSnapshot(`
        {
          "input": [
            {
              "content": [
                {
                  "text": "Summarize this",
                  "type": "text",
                },
                {
                  "mime_type": "application/pdf",
                  "type": "document",
                  "uri": "https://example.com/paper.pdf",
                },
              ],
              "type": "user_input",
            },
          ],
          "systemInstruction": undefined,
          "warnings": [],
        }
      `);
    });

    it('maps a reference PDF data part to a document block with the resolved Files API URI', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'application/pdf',
              data: {
                type: 'reference',
                reference: {
                  google:
                    'https://generativelanguage.googleapis.com/v1beta/files/doc-xyz',
                },
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "mime_type": "application/pdf",
                "type": "document",
                "uri": "https://generativelanguage.googleapis.com/v1beta/files/doc-xyz",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('collapses a text-data document part to an inline text block (no text+data on the wire)', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'application/pdf',
              data: { type: 'text', text: 'extracted PDF body' },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "extracted PDF body",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });
  });

  describe('video file parts', () => {
    it('passes a YouTube URL through as a video block with `uri`', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Summarize this video' },
            {
              type: 'file',
              mediaType: 'video/*',
              data: {
                type: 'url',
                url: new URL('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result).toMatchInlineSnapshot(`
        {
          "input": [
            {
              "content": [
                {
                  "text": "Summarize this video",
                  "type": "text",
                },
                {
                  "type": "video",
                  "uri": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                },
              ],
              "type": "user_input",
            },
          ],
          "systemInstruction": undefined,
          "warnings": [],
        }
      `);
    });

    it('passes a youtu.be short URL through as a video block', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'video/mp4',
              data: {
                type: 'url',
                url: new URL('https://youtu.be/abc123'),
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "mime_type": "video/mp4",
                "type": "video",
                "uri": "https://youtu.be/abc123",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('maps a video data part to an inline video block', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'video/mp4',
              data: { type: 'data', data: new Uint8Array([5, 6, 7]) },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "data": "BQYH",
                "mime_type": "video/mp4",
                "type": "video",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('maps a video reference part to a video block with the resolved Files API URI', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'video/mp4',
              data: {
                type: 'reference',
                reference: {
                  google:
                    'https://generativelanguage.googleapis.com/v1beta/files/vid-xyz',
                },
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "mime_type": "video/mp4",
                "type": "video",
                "uri": "https://generativelanguage.googleapis.com/v1beta/files/vid-xyz",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it.each(['agentic', 'auto'])(
      'maps per-file %s processing onto a video block',
      processing => {
        const prompt: LanguageModelV4Prompt = [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'video',
                data: {
                  type: 'url',
                  url: new URL('https://www.youtube.com/watch?v=abc123'),
                },
                providerOptions: {
                  google: { processing },
                },
              },
            ],
          },
        ];

        const result = convertToGoogleInteractionsInput({ prompt });

        expect(result.input).toEqual([
          {
            type: 'user_input',
            content: [
              {
                type: 'video',
                uri: 'https://www.youtube.com/watch?v=abc123',
                processing,
              },
            ],
          },
        ]);
      },
    );

    it('maps static processing offsets to Google duration strings', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'video/mp4',
              data: { type: 'data', data: 'AAAA' },
              providerOptions: {
                google: {
                  processing: {
                    type: 'static',
                    startOffset: 0,
                    endOffset: 10.5,
                    fps: 0.5,
                  },
                },
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toEqual([
        {
          type: 'user_input',
          content: [
            {
              type: 'video',
              data: 'AAAA',
              mime_type: 'video/mp4',
              processing: {
                type: 'static',
                start_offset: '0s',
                end_offset: '10.5s',
                fps: 0.5,
              },
            },
          ],
        },
      ]);
    });
  });

  describe('text file parts', () => {
    it('collapses a text-data file part into an inline text block', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'text/plain',
              data: { type: 'text', text: 'inline text content' },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "inline text content",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('merges an inline text-data file part with an adjacent text part', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Please review:' },
            {
              type: 'file',
              mediaType: 'text/plain',
              data: { type: 'text', text: 'inline body' },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "Please review:

        inline body",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('does not merge a text part across a non-text part', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'before' },
            {
              type: 'file',
              mediaType: 'image/png',
              data: { type: 'data', data: 'AQID' },
            },
            {
              type: 'file',
              mediaType: 'text/plain',
              data: { type: 'text', text: 'after' },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "before",
                "type": "text",
              },
              {
                "data": "AQID",
                "mime_type": "image/png",
                "type": "image",
              },
              {
                "text": "after",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('merges three adjacent text-derived parts into one', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'a' },
            { type: 'text', text: 'b' },
            {
              type: 'file',
              mediaType: 'text/markdown',
              data: { type: 'text', text: 'c' },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "a

        b

        c",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });
  });

  describe('assistant tool-call parts', () => {
    it('emits a function_call content block from an assistant tool-call part with object input', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: "What's the weather in NYC?" }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_abc',
              toolName: 'getWeather',
              input: { location: 'New York' },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "What's the weather in NYC?",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
          {
            "arguments": {
              "location": "New York",
            },
            "id": "call_abc",
            "name": "getWeather",
            "type": "function_call",
          },
        ]
      `);
    });

    it('parses a stringified tool-call input safely', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Hi' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_abc',
              toolName: 'getWeather',
              input: '{"location":"Boston"}',
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });
      const steps = result.input as Array<{
        type: string;
        arguments?: Record<string, unknown>;
      }>;
      const fnCall = steps.find(step => step.type === 'function_call');
      expect(fnCall?.arguments).toEqual({ location: 'Boston' });
    });

    it('rejects prototype-polluting stringified tool-call input', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Hi' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_abc',
              toolName: 'getWeather',
              input: '{"__proto__":{"polluted":true}}',
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });
      const steps = result.input as Array<{
        type: string;
        arguments?: Record<string, unknown>;
      }>;
      const fnCall = steps.find(step => step.type === 'function_call');

      expect(fnCall?.arguments).toEqual({
        value: '{"__proto__":{"polluted":true}}',
      });
    });

    it('round-trips a function_call signature via providerMetadata.google.signature', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Hi' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_abc',
              toolName: 'getWeather',
              input: { location: 'NYC' },
              providerOptions: {
                google: { signature: 'sig-xyz' },
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });
      const steps = result.input as Array<{
        type: string;
        signature?: string;
      }>;
      const fnCall = steps.find(step => step.type === 'function_call');
      expect(fnCall?.signature).toBe('sig-xyz');
    });

    it('round-trips custom video processing parts', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'assistant',
          content: [
            {
              type: 'custom',
              kind: 'google.processing_call',
              providerOptions: {
                google: {
                  processingId: 'processing-1',
                  signature: 'call-signature',
                },
              },
            },
            {
              type: 'custom',
              kind: 'google.processing_result',
              providerOptions: {
                google: {
                  processingCallId: 'processing-1',
                  signature: 'result-signature',
                },
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toEqual([
        {
          type: 'processing_call',
          id: 'processing-1',
          signature: 'call-signature',
        },
        {
          type: 'processing_result',
          call_id: 'processing-1',
          signature: 'result-signature',
        },
      ]);
    });
  });

  describe('assistant file parts', () => {
    it('emits an image content block from an assistant inline-data file part (round-trips a generated image)', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'generate a cat' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: { type: 'data', data: 'base64data' },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'now make it red' }],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.warnings).toEqual([]);
      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "generate a cat",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
          {
            "content": [
              {
                "data": "base64data",
                "mime_type": "image/png",
                "type": "image",
              },
            ],
            "type": "model_output",
          },
          {
            "content": [
              {
                "text": "now make it red",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('emits an image content block from an assistant url-data file part', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'assistant',
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: {
                type: 'url',
                url: new URL('https://example.com/cat.png'),
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });
      const turns = result.input as Array<{ content: Array<unknown> }>;
      expect(turns[0].content[0]).toEqual({
        type: 'image',
        uri: 'https://example.com/cat.png',
        mime_type: 'image/png',
      });
    });
  });

  describe('tool-result messages', () => {
    it('maps a text tool result to a top-level function_result input', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'What is the weather?' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_abc',
              toolName: 'getWeather',
              input: { location: 'NYC' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_abc',
              toolName: 'getWeather',
              output: { type: 'text', value: 'It is sunny.' },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "What is the weather?",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
          {
            "arguments": {
              "location": "NYC",
            },
            "id": "call_abc",
            "name": "getWeather",
            "type": "function_call",
          },
          {
            "call_id": "call_abc",
            "name": "getWeather",
            "result": "It is sunny.",
            "type": "function_result",
          },
        ]
      `);
    });

    it('serializes a json tool result to a stringified payload', () => {
      const prompt: LanguageModelV4Prompt = [
        { role: 'user', content: [{ type: 'text', text: 'q' }] },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_x',
              toolName: 'getWeather',
              input: {},
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_x',
              toolName: 'getWeather',
              output: {
                type: 'json',
                value: { temperature: 72, condition: 'sunny' },
              },
            },
          ],
        },
      ];
      const result = convertToGoogleInteractionsInput({ prompt });
      const turns = result.input;
      const fr = turns[2] as { result: unknown };
      expect(fr.result).toBe('{"temperature":72,"condition":"sunny"}');
    });

    it('maps an error-text tool result to is_error: true', () => {
      const prompt: LanguageModelV4Prompt = [
        { role: 'user', content: [{ type: 'text', text: 'q' }] },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_x',
              toolName: 'getWeather',
              input: {},
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_x',
              toolName: 'getWeather',
              output: { type: 'error-text', value: 'API timeout' },
            },
          ],
        },
      ];
      const result = convertToGoogleInteractionsInput({ prompt });
      const turns = result.input;
      expect(turns[2]).toEqual({
        type: 'function_result',
        call_id: 'call_x',
        name: 'getWeather',
        is_error: true,
        result: 'API timeout',
      });
    });

    it('maps a content output with mixed text and image parts to an array result', () => {
      const prompt: LanguageModelV4Prompt = [
        { role: 'user', content: [{ type: 'text', text: 'q' }] },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_x',
              toolName: 'lookup',
              input: {},
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_x',
              toolName: 'lookup',
              output: {
                type: 'content',
                value: [
                  { type: 'text', text: 'Here is the result:' },
                  {
                    type: 'file',
                    mediaType: 'image/png',
                    data: { type: 'data', data: 'AQID' },
                  },
                ],
              },
            },
          ],
        },
      ];
      const result = convertToGoogleInteractionsInput({ prompt });
      const turns = result.input;
      expect(turns[2]).toMatchInlineSnapshot(`
        {
          "call_id": "call_x",
          "name": "lookup",
          "result": [
            {
              "text": "Here is the result:",
              "type": "text",
            },
            {
              "data": "AQID",
              "mime_type": "image/png",
              "type": "image",
            },
          ],
          "type": "function_result",
        }
      `);
    });

    it('nests a document inside its top-level function result', () => {
      const prompt: LanguageModelV4Prompt = [
        { role: 'user', content: [{ type: 'text', text: 'q' }] },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_x',
              toolName: 'lookup',
              input: {},
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_x',
              toolName: 'lookup',
              output: {
                type: 'content',
                value: [
                  {
                    type: 'file',
                    mediaType: 'application/pdf',
                    data: { type: 'data', data: 'AQID' },
                  },
                ],
              },
            },
          ],
        },
      ];
      const result = convertToGoogleInteractionsInput({ prompt });
      expect(result.warnings).toEqual([]);
      expect(result.input[2]).toEqual({
        type: 'function_result',
        call_id: 'call_x',
        name: 'lookup',
        result: [
          { type: 'document', data: 'AQID', mime_type: 'application/pdf' },
        ],
      });
    });
  });

  it.each([false, true])(
    'keeps mixed file content inside its tool result (compact: %s)',
    compact => {
      const fileUri =
        'https://generativelanguage.googleapis.com/v1beta/files/report';
      const result = convertToGoogleInteractionsInput({
        previousInteractionId: compact ? 'stored-interaction' : undefined,
        prompt: [
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'first-call',
                toolName: 'viewFile',
                input: {},
                providerOptions: {
                  google: { interactionId: 'stored-interaction' },
                },
              },
            ],
          },
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'second-call',
                toolName: 'viewFile',
                input: {},
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'first-call',
                toolName: 'viewFile',
                providerOptions: { google: { signature: 'first-signature' } },
                output: {
                  type: 'content',
                  value: [
                    { type: 'text', text: 'First selection' },
                    {
                      type: 'file',
                      mediaType: 'application/pdf',
                      data: { type: 'data', data: 'AQID' },
                      providerOptions: {
                        google: {
                          resolution: 'high',
                          processing: {
                            type: 'static',
                            pageOptions: { startPage: 1, endPage: 1 },
                          },
                        },
                      },
                    },
                    {
                      type: 'file',
                      mediaType: 'image/png',
                      data: { type: 'data', data: 'BAUG' },
                    },
                    {
                      type: 'file',
                      mediaType: 'audio/mpeg',
                      data: {
                        type: 'reference',
                        reference: { google: fileUri },
                      },
                      providerOptions: {
                        google: {
                          processing: {
                            type: 'static',
                            startOffset: 0,
                            endOffset: 10,
                          },
                        },
                      },
                    },
                    {
                      type: 'file',
                      mediaType: 'video/mp4',
                      data: { type: 'url', url: new URL(fileUri) },
                    },
                  ],
                },
              },
              {
                type: 'tool-result',
                toolCallId: 'second-call',
                toolName: 'viewFile',
                providerOptions: { google: { signature: 'second-signature' } },
                output: {
                  type: 'content',
                  value: [
                    {
                      type: 'file',
                      mediaType: 'application/pdf',
                      data: {
                        type: 'reference',
                        reference: { google: fileUri },
                      },
                      providerOptions: {
                        google: {
                          processing: {
                            type: 'static',
                            pageOptions: { startPage: 2, endPage: 2 },
                          },
                        },
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      });

      const firstResult = {
        type: 'function_result',
        call_id: 'first-call',
        name: 'viewFile',
        signature: 'first-signature',
        result: [
          { type: 'text', text: 'First selection' },
          {
            type: 'document',
            data: 'AQID',
            mime_type: 'application/pdf',
            resolution: 'high',
            processing: {
              type: 'static',
              page_options: { start_page: 1, end_page: 1 },
            },
          },
          { type: 'image', data: 'BAUG', mime_type: 'image/png' },
          {
            type: 'audio',
            uri: fileUri,
            mime_type: 'audio/mpeg',
            processing: {
              type: 'static',
              start_offset: '0s',
              end_offset: '10s',
            },
          },
          { type: 'video', uri: fileUri, mime_type: 'video/mp4' },
        ],
      };
      expect(
        result.input.filter(step => step.type === 'function_result'),
      ).toEqual([
        ...(compact ? [] : [firstResult]),
        {
          type: 'function_result',
          call_id: 'second-call',
          name: 'viewFile',
          signature: 'second-signature',
          result: [
            {
              type: 'document',
              uri: fileUri,
              mime_type: 'application/pdf',
              processing: {
                type: 'static',
                page_options: { start_page: 2, end_page: 2 },
              },
            },
          ],
        },
      ]);
      expect(result.warnings).toEqual([]);
    },
  );

  describe('compaction (previousInteractionId)', () => {
    const PREV_ID = 'v1_prev-interaction-abc';

    it('drops an assistant turn whose parts carry the matching interactionId', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'first user input' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'old answer',
              providerOptions: {
                google: { interactionId: PREV_ID },
              },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'follow-up user input' }],
        },
      ];
      const result = convertToGoogleInteractionsInput({
        prompt,
        previousInteractionId: PREV_ID,
      });
      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "first user input",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
          {
            "content": [
              {
                "text": "follow-up user input",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('keeps an assistant turn from a different interaction', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'first user input' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'unrelated old answer',
              providerOptions: {
                google: { interactionId: 'some-other-interaction' },
              },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'follow-up user input' }],
        },
      ];
      const result = convertToGoogleInteractionsInput({
        prompt,
        previousInteractionId: PREV_ID,
      });
      const steps = result.input as Array<{
        type: string;
        content?: Array<unknown>;
      }>;
      expect(steps).toHaveLength(3);
      // After compaction, the surviving 3 steps are: user_input (q1),
      // model_output (the assistant turn from a different interaction —
      // kept), and user_input (follow-up).
      expect(steps[1].type).toBe('model_output');
    });

    it('drops the matching assistant tool-call turn AND its paired tool-result message', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'q1' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_old',
              toolName: 'getWeather',
              input: { location: 'Boston' },
              providerOptions: {
                google: { interactionId: PREV_ID },
              },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_old',
              toolName: 'getWeather',
              output: { type: 'text', value: 'sunny' },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'q2' }],
        },
      ];
      const result = convertToGoogleInteractionsInput({
        prompt,
        previousInteractionId: PREV_ID,
      });
      const steps = result.input as Array<{
        type: string;
        content: Array<{ type: string; text?: string }>;
      }>;
      expect(steps.map(s => s.type)).toEqual(['user_input', 'user_input']);
      expect(steps[0].content[0]).toMatchObject({
        type: 'text',
        text: 'q1',
      });
      expect(steps[1].content[0]).toMatchObject({
        type: 'text',
        text: 'q2',
      });
    });

    it('does not compact when store=false (incoherent combo) and emits a warning', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'q1' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'old answer',
              providerOptions: {
                google: { interactionId: PREV_ID },
              },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'q2' }],
        },
      ];
      const result = convertToGoogleInteractionsInput({
        prompt,
        previousInteractionId: PREV_ID,
        store: false,
      });
      const steps = result.input as Array<{ type: string }>;
      expect(steps).toHaveLength(3);
      expect(result.warnings).toMatchInlineSnapshot(`
        [
          {
            "message": "google.interactions: providerOptions.google.previousInteractionId was set together with store: false. These are incoherent (the prior interaction cannot be referenced when nothing was stored on the server); the full history will be sent and previous_interaction_id will still be emitted.",
            "type": "other",
          },
        ]
      `);
    });

    it('reduces a stateful turn-2 wire body to only the new user message', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'first user input' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'reasoning',
              text: '',
              providerOptions: {
                google: { interactionId: PREV_ID, signature: 'sig-1' },
              },
            },
            {
              type: 'text',
              text: 'first model answer',
              providerOptions: {
                google: { interactionId: PREV_ID },
              },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'follow-up' }],
        },
      ];
      const result = convertToGoogleInteractionsInput({
        prompt,
        previousInteractionId: PREV_ID,
      });
      // After compaction, only "first user input" + "follow-up" remain. The
      // single-turn fast-path doesn't kick in because two user turns survive,
      // so we still get the Array<Turn> shape — but no model turn.
      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "first user input",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
          {
            "content": [
              {
                "text": "follow-up",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
    });

    it('round-trips a thought signature on a turn-1 reasoning output back onto the turn-2 wire block', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'q' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'reasoning',
              text: '',
              providerOptions: {
                google: { signature: 'thought-sig-XYZ' },
              },
            },
            {
              type: 'text',
              text: 'a',
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'q2' }],
        },
      ];
      const result = convertToGoogleInteractionsInput({ prompt });
      const steps = result.input as Array<{
        type: string;
        signature?: string;
      }>;
      // Assistant content fans out into discrete steps: a `thought` step
      // (carrying the signature) followed by a `model_output` step.
      const thoughtStep = steps.find(step => step.type === 'thought');
      expect(thoughtStep).toMatchObject({
        type: 'thought',
        signature: 'thought-sig-XYZ',
      });
    });
  });

  describe('stateless multi-turn (store: false, no previousInteractionId)', () => {
    it('forwards full history verbatim and emits no warnings', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'What are the three largest cities in Spain?',
            },
          ],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'Madrid, Barcelona, Valencia.',
            },
          ],
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'What is the most famous landmark in the second one?',
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({
        prompt,
        store: false,
      });

      expect(result.warnings).toEqual([]);
      const steps = result.input as Array<{
        type: string;
        content: Array<{ type: string; text?: string }>;
      }>;
      expect(steps).toHaveLength(3);
      expect(steps.map(s => s.type)).toEqual([
        'user_input',
        'model_output',
        'user_input',
      ]);
      expect(steps[0].content[0]).toMatchObject({
        type: 'text',
        text: 'What are the three largest cities in Spain?',
      });
      expect(steps[1].content[0]).toMatchObject({
        type: 'text',
        text: 'Madrid, Barcelona, Valencia.',
      });
      expect(steps[2].content[0]).toMatchObject({
        type: 'text',
        text: 'What is the most famous landmark in the second one?',
      });
    });

    it('does not compact assistant turns even when they carry a stale interactionId', () => {
      const STALE_ID = 'v1_stale-interaction';
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'q1' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'a1',
              providerOptions: {
                google: { interactionId: STALE_ID },
              },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'q2' }],
        },
      ];

      const result = convertToGoogleInteractionsInput({
        prompt,
        store: false,
      });

      expect(result.warnings).toEqual([]);
      const steps = result.input as Array<{ type: string }>;
      expect(steps).toHaveLength(3);
      expect(steps.map(s => s.type)).toEqual([
        'user_input',
        'model_output',
        'user_input',
      ]);
    });
  });

  describe('unsupported file media types', () => {
    it('emits a warning and drops the part when media type is unrecognized', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Hi' },
            {
              type: 'file',
              mediaType: 'unknown/blob',
              data: { type: 'data', data: 'AQID' },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toMatchInlineSnapshot(`
        [
          {
            "content": [
              {
                "text": "Hi",
                "type": "text",
              },
            ],
            "type": "user_input",
          },
        ]
      `);
      expect(result.warnings).toMatchInlineSnapshot(`
        [
          {
            "message": "google.interactions: unsupported file media type "unknown/blob"; part dropped.",
            "type": "other",
          },
        ]
      `);
    });
  });

  describe('provider-executed built-in tool replay', () => {
    it('replays mixed google_search and client function_call without unmatched function calls or warnings', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Latest zod version?' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'search-1',
              toolName: 'google_search',
              input: { queries: ['zod npm latest'] },
              providerExecuted: true,
              providerOptions: {
                google: {
                  signature: 'search-call-sig',
                  searchType: 'web_search',
                },
              },
            },
            {
              type: 'tool-call',
              toolCallId: 'fn-1',
              toolName: 'fetch_package_info',
              input: { packageName: 'zod' },
            },
            {
              type: 'tool-result',
              toolCallId: 'search-1',
              toolName: 'google_search',
              output: {
                type: 'json',
                value: [{ url: 'https://zod.dev', title: 'Zod' }],
              },
              providerOptions: {
                google: {
                  signature: 'search-result-sig',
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
              toolCallId: 'fn-1',
              toolName: 'fetch_package_info',
              output: {
                type: 'json',
                value: { latestVersion: '4.3.6' },
              },
            },
          ],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.warnings).toEqual([]);
      expect(result.input).toEqual([
        {
          type: 'user_input',
          content: [{ type: 'text', text: 'Latest zod version?' }],
        },
        {
          type: 'google_search_call',
          id: 'search-1',
          arguments: { queries: ['zod npm latest'] },
          search_type: 'web_search',
          signature: 'search-call-sig',
        },
        {
          type: 'function_call',
          id: 'fn-1',
          name: 'fetch_package_info',
          arguments: { packageName: 'zod' },
        },
        {
          type: 'google_search_result',
          call_id: 'search-1',
          result: [{ url: 'https://zod.dev', title: 'Zod' }],
          signature: 'search-result-sig',
        },
        {
          type: 'function_result',
          call_id: 'fn-1',
          name: 'fetch_package_info',
          result: '{"latestVersion":"4.3.6"}',
        },
      ]);
    });

    it('replays code_execution, url_context, file_search, google_maps, and mcp_server_tool steps', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Run tools' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'code-1',
              toolName: 'code_execution',
              input: { language: 'python', code: 'print(2 + 2)' },
              providerExecuted: true,
              providerOptions: { google: { signature: 'code-sig' } },
            },
            {
              type: 'tool-result',
              toolCallId: 'code-1',
              toolName: 'code_execution',
              output: { type: 'text', value: '4\n' },
            },
            {
              type: 'tool-call',
              toolCallId: 'url-1',
              toolName: 'url_context',
              input: { urls: ['https://example.com'] },
              providerExecuted: true,
            },
            {
              type: 'tool-result',
              toolCallId: 'url-1',
              toolName: 'url_context',
              output: {
                type: 'json',
                value: [{ url: 'https://example.com', status: 'success' }],
              },
            },
            {
              type: 'tool-call',
              toolCallId: 'file-1',
              toolName: 'file_search',
              input: {},
              providerExecuted: true,
            },
            {
              type: 'tool-result',
              toolCallId: 'file-1',
              toolName: 'file_search',
              output: { type: 'json', value: [{ file: 'doc.pdf' }] },
            },
            {
              type: 'tool-call',
              toolCallId: 'maps-1',
              toolName: 'google_maps',
              input: { queries: ['coffee near me'] },
              providerExecuted: true,
            },
            {
              type: 'tool-result',
              toolCallId: 'maps-1',
              toolName: 'google_maps',
              output: {
                type: 'json',
                value: [{ places: [{ name: 'Blue Bottle' }] }],
              },
            },
            {
              type: 'tool-call',
              toolCallId: 'mcp-1',
              toolName: 'lookup_ticket',
              input: { id: 'T-1' },
              providerExecuted: true,
              providerOptions: {
                google: { serverName: 'tickets', signature: 'mcp-call-sig' },
              },
            },
            {
              type: 'tool-result',
              toolCallId: 'mcp-1',
              toolName: 'lookup_ticket',
              output: { type: 'error-json', value: { error: 'not found' } },
              providerOptions: {
                google: { signature: 'mcp-res-sig' },
              },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue' }],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.warnings).toEqual([]);
      expect(result.input).toEqual([
        { type: 'user_input', content: [{ type: 'text', text: 'Run tools' }] },
        {
          type: 'code_execution_call',
          id: 'code-1',
          arguments: { language: 'python', code: 'print(2 + 2)' },
          signature: 'code-sig',
        },
        {
          type: 'code_execution_result',
          call_id: 'code-1',
          result: '4\n',
        },
        {
          type: 'url_context_call',
          id: 'url-1',
          arguments: { urls: ['https://example.com'] },
        },
        {
          type: 'url_context_result',
          call_id: 'url-1',
          result: [{ url: 'https://example.com', status: 'success' }],
        },
        {
          type: 'file_search_call',
          id: 'file-1',
        },
        {
          type: 'file_search_result',
          call_id: 'file-1',
          result: [{ file: 'doc.pdf' }],
        },
        {
          type: 'google_maps_call',
          id: 'maps-1',
          arguments: { queries: ['coffee near me'] },
        },
        {
          type: 'google_maps_result',
          call_id: 'maps-1',
          result: [{ places: [{ name: 'Blue Bottle' }] }],
        },
        {
          type: 'mcp_server_tool_call',
          id: 'mcp-1',
          name: 'lookup_ticket',
          server_name: 'tickets',
          arguments: { id: 'T-1' },
          signature: 'mcp-call-sig',
        },
        {
          type: 'mcp_server_tool_result',
          call_id: 'mcp-1',
          name: 'lookup_ticket',
          server_name: 'tickets',
          result: { error: 'not found' },
          is_error: true,
          signature: 'mcp-res-sig',
        },
        { type: 'user_input', content: [{ type: 'text', text: 'Continue' }] },
      ]);
    });

    it('replays MCP tools whose name collides with a built-in Google tool as mcp_server_tool steps', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Search docs' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'mcp-collision-1',
              toolName: 'file_search',
              input: { query: 'readme' },
              providerExecuted: true,
              providerOptions: {
                google: { serverName: 'docs', signature: 'mcp-call-sig' },
              },
            },
            {
              type: 'tool-result',
              toolCallId: 'mcp-collision-1',
              toolName: 'file_search',
              output: { type: 'json', value: { matches: ['README.md'] } },
              providerOptions: {
                google: { signature: 'mcp-res-sig' },
              },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Continue' }],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.warnings).toEqual([]);
      expect(result.input).toEqual([
        {
          type: 'user_input',
          content: [{ type: 'text', text: 'Search docs' }],
        },
        {
          type: 'mcp_server_tool_call',
          id: 'mcp-collision-1',
          name: 'file_search',
          server_name: 'docs',
          arguments: { query: 'readme' },
          signature: 'mcp-call-sig',
        },
        {
          type: 'mcp_server_tool_result',
          call_id: 'mcp-collision-1',
          name: 'file_search',
          server_name: 'docs',
          result: { matches: ['README.md'] },
          signature: 'mcp-res-sig',
        },
        {
          type: 'user_input',
          content: [{ type: 'text', text: 'Continue' }],
        },
      ]);
    });

    it('drops unrecognized provider-executed tool calls and assistant tool results with warnings', () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Hello' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'unknown-1',
              toolName: 'some_other_provider_tool',
              input: { foo: 'bar' },
              providerExecuted: true,
            },
            {
              type: 'tool-result',
              toolCallId: 'unknown-1',
              toolName: 'some_other_provider_tool',
              output: { type: 'text', value: 'ok' },
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Next' }],
        },
      ];

      const result = convertToGoogleInteractionsInput({ prompt });

      expect(result.input).toEqual([
        { type: 'user_input', content: [{ type: 'text', text: 'Hello' }] },
        { type: 'user_input', content: [{ type: 'text', text: 'Next' }] },
      ]);
      expect(result.warnings).toEqual([
        {
          type: 'other',
          message:
            'google.interactions: unsupported provider-executed tool call "some_other_provider_tool"; part dropped.',
        },
        {
          type: 'other',
          message:
            'google.interactions: unsupported assistant tool-result "some_other_provider_tool"; part dropped.',
        },
      ]);
    });
  });
});
