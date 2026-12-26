import {
  type JSONSchema7,
  type LanguageModelV4Prompt,
  type LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import {
  isProviderStreamError,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import {
  GoogleLanguageModel,
  getGroundingMetadataSchema,
  getUrlContextMetadataSchema,
} from './google-language-model';

import type {
  GoogleGroundingMetadata,
  GoogleUrlContextMetadata,
} from './google-prompt';
import { createGoogle } from './google-provider';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'fs';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const TEST_PROMPT: LanguageModelV4Prompt = [
  { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
];

function readContinuationGroundingResponses() {
  return [1, 2].map(index =>
    JSON.parse(
      fs.readFileSync(
        `src/__fixtures__/google-continuation-grounding-${index}.json`,
        'utf8',
      ),
    ),
  );
}

const SAFETY_RATINGS = [
  {
    category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
    probability: 'NEGLIGIBLE',
  },
  {
    category: 'HARM_CATEGORY_HATE_SPEECH',
    probability: 'NEGLIGIBLE',
  },
  {
    category: 'HARM_CATEGORY_HARASSMENT',
    probability: 'NEGLIGIBLE',
  },
  {
    category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
    probability: 'NEGLIGIBLE',
  },
];

const COMPLETE_USAGE_METADATA = {
  promptTokenCount: 12,
  cachedContentTokenCount: 4,
  candidatesTokenCount: 71,
  toolUsePromptTokenCount: 65,
  thoughtsTokenCount: 89,
  totalTokenCount: 237,
  promptTokensDetails: [
    { modality: 'TEXT', tokenCount: 12, nestedSentinel: 'prompt' },
  ],
  cacheTokensDetails: [
    { modality: 'TEXT', tokenCount: 4, nestedSentinel: 'cache' },
  ],
  candidatesTokensDetails: [
    { modality: 'TEXT', tokenCount: 71, nestedSentinel: 'candidate' },
  ],
  toolUsePromptTokensDetails: [
    { modality: 'TEXT', tokenCount: 65, nestedSentinel: 'tool' },
  ],
  serviceTier: 'standard',
  topLevelSentinel: 'preserve-me',
};

const provider = createGoogle({
  apiKey: 'test-api-key',
  generateId: () => 'test-id',
});
const model = provider.chat('gemini-pro');

describe('completed function call and text stream order', () => {
  // These are synthetic protocol cases, not recorded provider responses.
  const signature = 'c3ludGhldGljLXNpZ25hdHVyZS8rPQ==';
  const input = { query: 'example', options: { limit: 0, enabled: false } };
  const firstCall = {
    functionCall: { id: 'call-1', name: 'lookup', args: input },
    thoughtSignature: signature,
  };
  const secondCall = {
    functionCall: { id: 'call-2', name: 'read_theme' },
  };
  const call1 = `call:call-1:lookup:${JSON.stringify(input)}`;
  const call2 = 'call:call-2:read_theme:{}';
  const a = { text: 'A' };
  const b = { text: 'B' };
  const c = { text: 'C' };

  const cases = [
    {
      name: 'one event, call between text',
      groups: [[a, firstCall, b]],
      expected: ['text:A', call1, 'text:B'],
    },
    {
      name: 'separate events, call between text',
      groups: [[a], [firstCall], [b]],
      expected: ['text:A', call1, 'text:B'],
    },
    {
      name: 'call before text',
      groups: [[firstCall, a]],
      expected: [call1, 'text:A'],
    },
    {
      name: 'call after text',
      groups: [[a, firstCall]],
      expected: ['text:A', call1],
    },
    {
      name: 'multiple calls within one event',
      groups: [[a, firstCall, b, secondCall, c]],
      expected: ['text:A', call1, 'text:B', call2, 'text:C'],
    },
    {
      name: 'multiple calls over events',
      groups: [[firstCall], [a, secondCall], [b]],
      expected: [call1, 'text:A', call2, 'text:B'],
    },
    {
      name: 'adjacent calls including a no-args call',
      groups: [[firstCall, secondCall]],
      expected: [call1, call2],
    },
    {
      name: 'no-args call between text',
      groups: [[a, secondCall, b]],
      expected: ['text:A', call2, 'text:B'],
    },
    {
      name: 'adjacent text within and across events',
      groups: [[a, b], [c]],
      expected: ['text:ABC'],
    },
  ];

  function projectContent(
    parts: Array<{
      type: string;
      text?: string;
      toolCallId?: string;
      toolName?: string;
      input?: unknown;
      delta?: string;
    }>,
  ) {
    const result: string[] = [];
    for (const part of parts) {
      if (part.type === 'text' || part.type === 'text-delta') {
        const text = part.text ?? part.delta ?? '';
        const previous = result.at(-1);
        if (previous?.startsWith('text:')) {
          result[result.length - 1] = previous + text;
        } else {
          result.push(`text:${text}`);
        }
      } else if (part.type === 'tool-call') {
        result.push(
          `call:${part.toolCallId}:${part.toolName}:${typeof part.input === 'string' ? part.input : JSON.stringify(part.input)}`,
        );
      }
    }
    return result;
  }

  function createOrderModel(
    providerName: string,
    groups: Record<string, unknown>[][],
  ) {
    const sse = groups
      .map(
        (parts, index) =>
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { role: 'model', parts },
                index: 0,
                ...(index === groups.length - 1
                  ? { finishReason: 'STOP' }
                  : {}),
              },
            ],
          })}\n\n`,
      )
      .join('');

    return new GoogleLanguageModel('gemini-2.5-flash', {
      provider: providerName,
      baseURL: 'https://synthetic.invalid/v1beta',
      headers: { 'x-goog-api-key': 'dummy-key' },
      generateId: () => 'generated-call-id',
      fetch: async () =>
        new Response(sse, { headers: { 'content-type': 'text/event-stream' } }),
    });
  }

  for (const providerName of ['google.generative-ai', 'google.vertex.chat']) {
    describe(providerName, () => {
      it.each(cases)('$name', async ({ groups, expected }) => {
        const { stream } = await createOrderModel(
          providerName,
          groups,
        ).doStream({ prompt: TEST_PROMPT });
        const events = await convertReadableStreamToArray(stream);

        expect(events.filter(event => event.type === 'error')).toEqual([]);
        expect(projectContent(events)).toEqual(expected);

        // A completed call is a content boundary, so the text part must close.
        let openTextId: string | undefined;
        const textIds: string[] = [];
        for (const event of events) {
          if (event.type === 'text-start') {
            expect(openTextId).toBeUndefined();
            openTextId = event.id;
            textIds.push(event.id);
          } else if (event.type === 'text-delta') {
            expect(event.id).toBe(openTextId);
          } else if (event.type === 'text-end') {
            expect(event.id).toBe(openTextId);
            openTextId = undefined;
          } else if (event.type === 'tool-call') {
            expect(openTextId).toBeUndefined();
          }
        }
        expect(openTextId).toBeUndefined();
        expect(new Set(textIds).size).toBe(textIds.length);

        const completed = events.filter(event => event.type === 'tool-call');
        const first = completed.find(event => event.toolCallId === 'call-1');
        if (first != null) {
          expect(first.input).toBe(JSON.stringify(input));
          expect(
            first.providerMetadata?.[
              providerName.includes('vertex') ? 'vertex' : 'google'
            ]?.thoughtSignature,
          ).toBe(signature);
        }
      });

      it('preserves a completed call without a provider ID', async () => {
        const { stream } = await createOrderModel(providerName, [
          [a, { functionCall: { name: 'read_theme' } }, b],
        ]).doStream({ prompt: TEST_PROMPT });
        const events = await convertReadableStreamToArray(stream);
        expect(projectContent(events)).toEqual([
          'text:A',
          'call:generated-call-id:read_theme:{}',
          'text:B',
        ]);
      });

      it('does not discard an opaque signature on empty text after a completed call', async () => {
        const { stream } = await createOrderModel(providerName, [
          [a, secondCall, { text: '', thoughtSignature: signature }],
        ]).doStream({ prompt: TEST_PROMPT });
        const events = await convertReadableStreamToArray(stream);
        const metadataKey = providerName.includes('vertex')
          ? 'vertex'
          : 'google';
        expect(events.filter(event => event.type === 'error')).toEqual([]);
        const callIndex = events.findIndex(event => event.type === 'tool-call');
        const signatureBlock = events.slice(callIndex + 1, callIndex + 4);
        expect(signatureBlock.map(event => event.type)).toEqual([
          'text-start',
          'text-delta',
          'text-end',
        ]);
        expect(signatureBlock[0]).toMatchObject({
          id: '1',
          providerMetadata: { [metadataKey]: { thoughtSignature: signature } },
        });
        expect(signatureBlock[1]).toMatchObject({ id: '1', delta: '' });
        expect(signatureBlock[2]).toMatchObject({ id: '1' });
        expect(events[callIndex]).toMatchObject({
          toolCallId: 'call-2',
          input: '{}',
        });
        expect(
          events.some(
            event =>
              'providerMetadata' in event &&
              event.providerMetadata?.[metadataKey]?.thoughtSignature ===
                signature,
          ),
        ).toBe(true);
      });

      it('keeps non-streaming text and call content order', async () => {
        const orderModel = new GoogleLanguageModel('gemini-2.5-flash', {
          provider: providerName,
          baseURL: 'https://synthetic.invalid/v1beta',
          headers: { 'x-goog-api-key': 'dummy-key' },
          generateId: () => 'generated-call-id',
          fetch: async () =>
            Response.json({
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [a, firstCall, b, secondCall, c],
                  },
                  finishReason: 'STOP',
                  index: 0,
                },
              ],
            }),
        });
        const result = await orderModel.doGenerate({ prompt: TEST_PROMPT });
        expect(projectContent(result.content)).toEqual([
          'text:A',
          call1,
          'text:B',
          call2,
          'text:C',
        ]);
      });

      if (providerName.includes('vertex')) {
        it('preserves text order around a terminal partialArgs function call', async () => {
          const { stream } = await createOrderModel(providerName, [
            [
              a,
              {
                functionCall: {
                  id: 'partial-complete',
                  name: 'lookup',
                  partialArgs: [
                    { jsonPath: '$.query', stringValue: 'example' },
                  ],
                  willContinue: false,
                },
                thoughtSignature: signature,
              },
              b,
            ],
          ]).doStream({ prompt: TEST_PROMPT });
          const events = await convertReadableStreamToArray(stream);
          expect(events.filter(event => event.type === 'error')).toEqual([]);
          const callIndex = events.findIndex(
            event => event.type === 'tool-call',
          );
          expect(
            events.slice(0, callIndex).some(event => event.type === 'text-end'),
          ).toBe(true);
          expect(
            events
              .filter(event => event.type === 'text-start')
              .map(event => event.id),
          ).toEqual(['0', '1']);
          expect(projectContent(events)).toEqual([
            'text:A',
            'call:partial-complete:lookup:{"query":"example"}',
            'text:B',
          ]);
        });
      }

      it('preserves streamed content order and opaque signature in a follow-up request', async () => {
        const { stream } = await createOrderModel(providerName, [
          [a, firstCall, b],
        ]).doStream({ prompt: TEST_PROMPT });
        const events: LanguageModelV4StreamPart[] =
          await convertReadableStreamToArray(stream);
        const assistantContent: Extract<
          LanguageModelV4Prompt[number],
          { role: 'assistant' }
        >['content'] = [];
        for (const event of events) {
          if (event.type === 'text-delta') {
            assistantContent.push({ type: 'text', text: event.delta });
          } else if (event.type === 'tool-call') {
            assistantContent.push({
              type: 'tool-call',
              toolCallId: event.toolCallId,
              toolName: event.toolName,
              input: JSON.parse(event.input),
              providerOptions: event.providerMetadata,
            });
          }
        }

        let requestBody:
          | {
              contents: Array<{
                role: string;
                parts: Record<string, unknown>[];
              }>;
            }
          | undefined;
        const followUpModel = new GoogleLanguageModel('gemini-2.5-flash', {
          provider: providerName,
          baseURL: 'https://synthetic.invalid/v1beta',
          headers: { 'x-goog-api-key': 'dummy-key' },
          generateId: () => 'generated-call-id',
          fetch: async (_url, init) => {
            requestBody = JSON.parse(init?.body as string);
            return Response.json({
              candidates: [
                {
                  content: { role: 'model', parts: [{ text: 'Done' }] },
                  finishReason: 'STOP',
                  index: 0,
                },
              ],
            });
          },
        });
        await followUpModel.doGenerate({
          prompt: [
            ...TEST_PROMPT,
            { role: 'assistant', content: assistantContent },
            {
              role: 'tool',
              content: [
                {
                  type: 'tool-result',
                  toolCallId: 'call-1',
                  toolName: 'lookup',
                  output: { type: 'json', value: { answer: 'example' } },
                },
              ],
            },
            { role: 'user', content: [{ type: 'text', text: 'Continue' }] },
          ],
        });

        expect(requestBody?.contents[1]).toEqual({
          role: 'model',
          parts: [
            a,
            {
              functionCall: {
                ...(providerName.includes('vertex') ? {} : { id: 'call-1' }),
                name: 'lookup',
                args: input,
              },
              thoughtSignature: signature,
            },
            b,
          ],
        });
        expect(requestBody?.contents.at(-1)).toEqual({
          role: 'user',
          parts: [{ text: 'Continue' }],
        });
      });
    });
  }
});

const groundingMetadataSchema = getGroundingMetadataSchema();
const urlContextMetadataSchema = getUrlContextMetadataSchema();

const FILE_SEARCH_GROUNDING_METADATA = {
  groundingChunks: [
    {
      retrievedContext: {
        title: 'I, Claudius',
        text: 'A historical novel about the Roman emperor Claudius.',
        fileSearchStore: 'fileSearchStores/test-store',
        customMetadata: [
          { key: 'author', stringValue: 'Robert Graves' },
          { key: 'year', numericValue: 1934 },
          {
            key: 'genres',
            stringListValue: { values: ['historical fiction', 'novel'] },
          },
          { key: 'page', numericValue: 0 },
          { key: 'description', stringValue: '' },
          { key: 'tags', stringListValue: { values: [] } },
        ],
      },
    },
  ],
};

describe('groundingMetadataSchema', () => {
  it('preserves custom metadata on retrieved context chunks', () => {
    expect(
      groundingMetadataSchema.parse(FILE_SEARCH_GROUNDING_METADATA),
    ).toEqual(FILE_SEARCH_GROUNDING_METADATA);
  });

  it.each([
    { name: 'missing', customMetadata: undefined },
    { name: 'null', customMetadata: null },
    { name: 'empty', customMetadata: [] },
  ])('accepts $name custom metadata', ({ customMetadata }) => {
    const metadata = {
      groundingChunks: [{ retrievedContext: { customMetadata } }],
    };

    expect(groundingMetadataSchema.parse(metadata)).toEqual(metadata);
  });

  it('accepts nullish custom metadata values', () => {
    const metadata = {
      groundingChunks: [
        {
          retrievedContext: {
            customMetadata: [
              { key: 'missing' },
              {
                key: 'null',
                stringValue: null,
                numericValue: null,
                stringListValue: null,
              },
              { key: 'missing-list', stringListValue: {} },
              { key: 'null-list', stringListValue: { values: null } },
            ],
          },
        },
      ],
    };

    expect(groundingMetadataSchema.parse(metadata)).toEqual(metadata);
  });

  it('validates complete grounding metadata with web search results', () => {
    const metadata = {
      webSearchQueries: ["What's the weather in Chicago this weekend?"],
      searchEntryPoint: {
        renderedContent: 'Sample rendered content for search results',
      },
      groundingChunks: [
        {
          web: {
            uri: 'https://example.com/weather',
            title: 'Chicago Weather Forecast',
          },
        },
      ],
      groundingSupports: [
        {
          segment: {
            startIndex: 0,
            endIndex: 65,
            text: 'Chicago weather changes rapidly, so layers let you adjust easily.',
          },
          groundingChunkIndices: [0],
          confidenceScores: [0.99],
        },
      ],
      retrievalMetadata: {
        webDynamicRetrievalScore: 0.96879,
      },
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates groundingChunks[].web with missing title', () => {
    const metadata = {
      groundingChunks: [
        {
          web: {
            // Missing `title`
            uri: 'https://example.com/weather',
          },
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates complete grounding metadata with Vertex AI Search results', () => {
    const metadata = {
      retrievalQueries: ['How to make appointment to renew driving license?'],
      groundingChunks: [
        {
          retrievedContext: {
            uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AXiHM.....QTN92V5ePQ==',
            title: 'dmv',
          },
        },
      ],
      groundingSupports: [
        {
          segment: {
            startIndex: 25,
            endIndex: 147,
          },
          segment_text: 'ipsum lorem ...',
          supportChunkIndices: [1, 2],
          confidenceScore: [0.9541752, 0.97726375],
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates groundingChunks[].retrievedContext with missing title', () => {
    const metadata = {
      groundingChunks: [
        {
          retrievedContext: {
            // Missing `title`
            uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AXiHM.....QTN92V5ePQ==',
          },
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates groundingChunks[].retrievedContext with fileSearchStore (new format)', () => {
    const metadata = {
      groundingChunks: [
        {
          retrievedContext: {
            text: 'Sample content for testing...',
            fileSearchStore: 'fileSearchStores/test-store-xyz',
            title: 'Test Document',
          },
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates groundingChunks[].retrievedContext with fileSearchStore and missing uri', () => {
    const metadata = {
      groundingChunks: [
        {
          retrievedContext: {
            text: 'Content without uri field',
            fileSearchStore: 'fileSearchStores/store-abc',
            // Missing `uri` - should still be valid
          },
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates groundingChunks[].image', () => {
    const metadata = {
      imageSearchQueries: ['Super Bowl halftime show in space'],
      groundingChunks: [
        {
          image: {
            sourceUri: 'https://example.com/article',
            imageUri: 'https://example.com/image.jpg',
            title: 'Image Title',
            domain: 'example.com',
          },
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates groundingChunks[].image with missing optional fields', () => {
    const metadata = {
      groundingChunks: [
        {
          image: {
            sourceUri: 'https://example.com/article',
            imageUri: 'https://example.com/image.jpg',
          },
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates partial grounding metadata', () => {
    const metadata = {
      webSearchQueries: ['sample query'],
      // Missing other optional fields
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates empty grounding metadata', () => {
    const metadata = {};

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates grounding metadata with maps chunks', () => {
    const metadata = {
      groundingChunks: [
        {
          maps: {
            uri: 'https://maps.google.com/maps?cid=12345',
            title: 'Best Italian Restaurant',
            text: 'A great Italian restaurant',
            placeId: 'ChIJ12345',
          },
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates groundingChunks[].maps with missing optional fields', () => {
    const metadata = {
      groundingChunks: [
        {
          maps: {
            uri: 'https://maps.google.com/maps?cid=12345',
          },
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates metadata with empty retrievalMetadata', () => {
    const metadata = {
      webSearchQueries: ['sample query'],
      retrievalMetadata: {},
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('validates groundingSupports with missing segment', () => {
    const metadata = {
      groundingSupports: [
        {
          // Missing `segment`
          groundingChunkIndices: [0],
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(true);
  });

  it('rejects invalid data types', () => {
    const metadata = {
      webSearchQueries: 'not an array', // Should be an array
      groundingSupports: [
        {
          confidenceScores: 'not an array', // Should be an array of numbers
        },
      ],
    };

    const result = groundingMetadataSchema.safeParse(metadata);
    expect(result.success).toBe(false);
  });
});

describe('urlContextMetadata', () => {
  it('validates complete url context output', () => {
    const output = {
      urlMetadata: [
        {
          retrievedUrl: 'https://example.com/weather',
          urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS',
        },
      ],
    };

    const result = urlContextMetadataSchema.safeParse(output);
    expect(result.success).toBe(true);
  });

  it('validates empty url context output', () => {
    const output = {
      urlMetadata: [],
    };

    const result = urlContextMetadataSchema.safeParse(output);
    expect(result.success).toBe(true);
  });

  it('validates empty object without urlMetadata key', () => {
    const output = {};

    const result = urlContextMetadataSchema.safeParse(output);
    expect(result.success).toBe(true);
  });

  it('validates url context output without urlRetrievalStatus', () => {
    const output = {
      urlMetadata: [
        {
          retrievedUrl: 'https://example.com/weather',
        },
      ],
    };

    const result = urlContextMetadataSchema.safeParse(output);
    expect(result.success).toBe(true);
    expect(result.data).toEqual(output);
  });

  it('validates url context output with null urlRetrievalStatus', () => {
    const output = {
      urlMetadata: [
        {
          retrievedUrl: 'https://example.com/weather',
          urlRetrievalStatus: null,
        },
      ],
    };

    const result = urlContextMetadataSchema.safeParse(output);
    expect(result.success).toBe(true);
    expect(result.data).toEqual(output);
  });
});

describe('doGenerate', () => {
  it('should use the custom code execution tool name for generated and streamed results', async () => {
    const response = {
      candidates: [
        {
          content: {
            parts: [
              {
                executableCode: {
                  language: 'PYTHON',
                  code: "print('ok')\nprint(1/0)",
                },
              },
              {
                codeExecutionResult: {
                  outcome: 'OUTCOME_OK',
                  output: 'ok\n',
                },
              },
              {
                codeExecutionResult: {
                  outcome: 'OUTCOME_FAILED',
                  output: 'ZeroDivisionError: division by zero\n',
                },
              },
            ],
            role: 'model',
          },
          finishReason: 'STOP',
        },
      ],
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(response), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(`data: ${JSON.stringify(response)}\n\n`, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        }),
      );
    const testProvider = createGoogle({
      apiKey: 'test-api-key',
      fetch,
      generateId: () => 'test-id',
    });

    const { content } = await testProvider
      .languageModel('gemini-2.0-pro')
      .doGenerate({
        tools: [
          {
            type: 'provider',
            id: 'google.code_execution',
            name: 'CodeExecutionTool',
            args: {},
          },
        ],
        prompt: TEST_PROMPT,
      });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(content).toMatchInlineSnapshot(`
      [
        {
          "input": "{"language":"PYTHON","code":"print('ok')\\nprint(1/0)"}",
          "providerExecuted": true,
          "toolCallId": "test-id",
          "toolName": "CodeExecutionTool",
          "type": "tool-call",
        },
        {
          "result": {
            "outcome": "OUTCOME_OK",
            "output": "ok
      ",
          },
          "toolCallId": "test-id",
          "toolName": "CodeExecutionTool",
          "type": "tool-result",
        },
        {
          "result": {
            "outcome": "OUTCOME_FAILED",
            "output": "ZeroDivisionError: division by zero
      ",
          },
          "toolCallId": "test-id",
          "toolName": "CodeExecutionTool",
          "type": "tool-result",
        },
      ]
    `);

    const { stream } = await testProvider
      .languageModel('gemini-2.0-pro')
      .doStream({
        tools: [
          {
            type: 'provider',
            id: 'google.code_execution',
            name: 'CodeExecutionTool',
            args: {},
          },
        ],
        prompt: TEST_PROMPT,
      });

    const events = await convertReadableStreamToArray(stream);
    const toolEvents = events.filter(
      event => event.type === 'tool-call' || event.type === 'tool-result',
    );

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(toolEvents).toMatchInlineSnapshot(`
      [
        {
          "input": "{"language":"PYTHON","code":"print('ok')\\nprint(1/0)"}",
          "providerExecuted": true,
          "toolCallId": "test-id",
          "toolName": "CodeExecutionTool",
          "type": "tool-call",
        },
        {
          "result": {
            "outcome": "OUTCOME_OK",
            "output": "ok
      ",
          },
          "toolCallId": "test-id",
          "toolName": "CodeExecutionTool",
          "type": "tool-result",
        },
        {
          "result": {
            "outcome": "OUTCOME_FAILED",
            "output": "ZeroDivisionError: division by zero
      ",
          },
          "toolCallId": "test-id",
          "toolName": "CodeExecutionTool",
          "type": "tool-result",
        },
      ]
    `);
  });

  const TEST_URL_GEMINI_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent';

  const TEST_URL_GEMINI_2_0_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-pro:generateContent';

  const TEST_URL_GEMINI_2_0_FLASH_EXP =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent';

  const TEST_URL_GEMINI_1_0_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.0-pro:generateContent';

  const TEST_URL_GEMINI_1_5_FLASH =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent';

  const TEST_URL_GEMINI_3_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-preview:generateContent';

  const TEST_URL_GEMINI_3_1_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-pro-preview:generateContent';

  const TEST_URL_GEMINI_3_7_FLASH =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.7-flash:generateContent';

  const TEST_URL_GEMINI_4_HYDROGEN =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent';

  const TEST_URL_GEMINI_99_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-99-pro-preview:generateContent';

  const TEST_URL_GEMINI_2_5_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent';

  const TEST_URL_GEMINI_2_5_FLASH =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

  const TEST_URL_GEMINI_2_5_FLASH_LITE =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent';

  const TEST_TOOL_RESULT_FILE_URL = 'https://example.com/tool-result-image.jpg';

  const server = createTestServer({
    [TEST_URL_GEMINI_PRO]: {},
    [TEST_URL_GEMINI_2_0_PRO]: {},
    [TEST_URL_GEMINI_2_0_FLASH_EXP]: {},
    [TEST_URL_GEMINI_1_0_PRO]: {},
    [TEST_URL_GEMINI_1_5_FLASH]: {},
    [TEST_URL_GEMINI_3_PRO]: {},
    [TEST_URL_GEMINI_3_1_PRO]: {},
    [TEST_URL_GEMINI_3_7_FLASH]: {},
    [TEST_URL_GEMINI_4_HYDROGEN]: {},
    [TEST_URL_GEMINI_99_PRO]: {},
    [TEST_URL_GEMINI_2_5_PRO]: {},
    [TEST_URL_GEMINI_2_5_FLASH_LITE]: {},
    [TEST_URL_GEMINI_2_5_FLASH]: {},
    [TEST_TOOL_RESULT_FILE_URL]: {},
  });

  function prepareJsonFixtureResponse(
    filename: string,
    {
      headers,
      url = TEST_URL_GEMINI_PRO,
    }: {
      headers?: Record<string, string>;
      url?:
        | typeof TEST_URL_GEMINI_PRO
        | typeof TEST_URL_GEMINI_2_0_PRO
        | typeof TEST_URL_GEMINI_2_0_FLASH_EXP
        | typeof TEST_URL_GEMINI_1_0_PRO
        | typeof TEST_URL_GEMINI_1_5_FLASH
        | typeof TEST_URL_GEMINI_2_5_PRO
        | typeof TEST_URL_GEMINI_2_5_FLASH
        | typeof TEST_URL_GEMINI_2_5_FLASH_LITE;
    } = {},
  ) {
    server.urls[url].response = {
      type: 'json-value',
      headers,
      body: JSON.parse(
        fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
      ),
    };
  }

  const prepareJsonResponse = ({
    content = '',
    usage = {
      promptTokenCount: 1,
      candidatesTokenCount: 2,
      totalTokenCount: 3,
    },
    headers,
    groundingMetadata,
    url = TEST_URL_GEMINI_PRO,
  }: {
    content?: string;
    usage?: {
      promptTokenCount: number;
      candidatesTokenCount: number;
      totalTokenCount: number;
    };
    headers?: Record<string, string>;
    groundingMetadata?: GoogleGroundingMetadata;
    url?:
      | typeof TEST_URL_GEMINI_PRO
      | typeof TEST_URL_GEMINI_2_0_PRO
      | typeof TEST_URL_GEMINI_2_0_FLASH_EXP
      | typeof TEST_URL_GEMINI_1_0_PRO
      | typeof TEST_URL_GEMINI_1_5_FLASH;
  }) => {
    server.urls[url].response = {
      type: 'json-value',
      headers,
      body: {
        candidates: [
          {
            content: {
              parts: [{ text: content }],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
            ...(groundingMetadata && { groundingMetadata }),
          },
        ],
        promptFeedback: { safetyRatings: SAFETY_RATINGS },
        usageMetadata: usage,
      },
    };
  };

  it('should send videoMetadata on video file parts', async () => {
    prepareJsonResponse({ content: 'done' });

    const videoMetadata = { startOffset: '0s', endOffset: '10.5s', fps: 0.5 };
    await model.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: {
                type: 'url',
                url: new URL('https://www.youtube.com/watch?v=example'),
              },
              mediaType: 'video/mp4',
              providerOptions: { google: { videoMetadata } },
            },
          ],
        },
      ],
    });

    expect((await server.calls[0].requestBodyJson).contents).toEqual([
      {
        role: 'user',
        parts: [
          {
            fileData: {
              mimeType: 'video/mp4',
              fileUri: 'https://www.youtube.com/watch?v=example',
            },
            videoMetadata,
          },
        ],
      },
    ]);
  });

  it('should send mediaProcessing on video file parts', async () => {
    prepareJsonResponse({ content: 'done' });

    await model.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: {
                type: 'url',
                url: new URL('https://www.youtube.com/watch?v=example'),
              },
              mediaType: 'video/mp4',
              providerOptions: { google: { mediaProcessing: 'AGENTIC' } },
            },
          ],
        },
      ],
    });

    expect((await server.calls[0].requestBodyJson).contents).toEqual([
      {
        role: 'user',
        parts: [
          {
            fileData: {
              mimeType: 'video/mp4',
              fileUri: 'https://www.youtube.com/watch?v=example',
            },
            mediaProcessing: 'AGENTIC',
          },
        ],
      },
    ]);
  });

  it('should omit function call IDs from Vertex requests', async () => {
    prepareJsonResponse({ content: 'done' });

    const vertexModel = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await vertexModel.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Look up the answer.' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_repro_1',
              toolName: 'lookup',
              input: { query: 'vertex function id repro' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_repro_1',
              toolName: 'lookup',
              output: {
                type: 'json',
                value: { answer: 'known' },
              },
            },
          ],
        },
      ],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.contents[1].parts[0].functionCall).toEqual({
      name: 'lookup',
      args: { query: 'vertex function id repro' },
    });
    expect(requestBody.contents[2].parts[0].functionResponse).toEqual({
      name: 'lookup',
      response: {
        name: 'lookup',
        content: { answer: 'known' },
      },
    });
  });

  it('should forward supported Vertex tool result URLs as function response file data', async () => {
    server.urls[TEST_URL_GEMINI_3_7_FLASH].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [{ text: 'done' }],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    };

    const vertexModel = new GoogleLanguageModel('gemini-3.7-flash', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
      downloadToolResultFiles: {
        maxBytes: 7 * 1024 * 1024,
        supportsGoogleCloudStorageUrls: true,
      },
    });

    await vertexModel.doGenerate({
      prompt: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'testCallId',
              toolName: 'viewFiles',
              output: {
                type: 'content',
                value: [
                  { type: 'text', text: 'hero.png activated' },
                  {
                    type: 'file',
                    data: {
                      type: 'url',
                      url: new URL('gs://example-bucket/renditions/hero.png'),
                    },
                    mediaType: 'image/png',
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect((await server.calls[0].requestBodyJson).contents[0]).toEqual({
      role: 'user',
      parts: [
        {
          functionResponse: {
            name: 'viewFiles',
            response: {
              name: 'viewFiles',
              content: 'hero.png activated',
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
        },
      ],
    });
  });

  it.each([
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/pdf',
    'text/plain',
  ])(
    'should forward supported Vertex %s tool result URLs as function response file data',
    async mediaType => {
      server.urls[TEST_URL_GEMINI_3_7_FLASH].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: {
                parts: [{ text: 'done' }],
                role: 'model',
              },
              finishReason: 'STOP',
              index: 0,
            },
          ],
        },
      };

      const vertexModel = new GoogleLanguageModel('gemini-3.7-flash', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
        downloadToolResultFiles: {
          maxBytes: 7 * 1024 * 1024,
          supportsGoogleCloudStorageUrls: true,
        },
      });

      await vertexModel.doGenerate({
        prompt: [
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'testCallId',
                toolName: 'viewFiles',
                output: {
                  type: 'content',
                  value: [
                    {
                      type: 'file',
                      data: {
                        type: 'url',
                        url: new URL('gs://example-bucket/result'),
                      },
                      mediaType,
                    },
                  ],
                },
              },
            ],
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.contents[0].parts[0].functionResponse.parts).toEqual([
        {
          fileData: {
            mimeType: mediaType,
            fileUri: 'gs://example-bucket/result',
          },
        },
      ]);
    },
  );

  it.each([
    'video/mp4',
    'image/png-not-supported',
    'application/pdf-not-supported',
  ])(
    'should not forward unsupported Vertex %s tool result URLs',
    async mediaType => {
      const vertexModel = new GoogleLanguageModel('gemini-3.7-flash', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
        downloadToolResultFiles: {
          maxBytes: 7 * 1024 * 1024,
          supportsGoogleCloudStorageUrls: true,
        },
      });

      await expect(
        vertexModel.doGenerate({
          prompt: [
            {
              role: 'tool',
              content: [
                {
                  type: 'tool-result',
                  toolCallId: 'testCallId',
                  toolName: 'viewFiles',
                  output: {
                    type: 'content',
                    value: [
                      {
                        type: 'file',
                        data: {
                          type: 'url',
                          url: new URL('gs://example-bucket/result'),
                        },
                        mediaType,
                      },
                    ],
                  },
                },
              ],
            },
          ],
        }),
      ).rejects.toThrow('URL scheme must be http, https, or data, got gs:');

      expect(server.calls).toHaveLength(0);
    },
  );

  it('should preserve Vertex tool result URL handling across workflow serialization', async () => {
    server.urls[TEST_TOOL_RESULT_FILE_URL].response = {
      type: 'binary',
      headers: { 'content-type': 'image/jpeg' },
      body: Buffer.from([0xff, 0xd8, 0xff]),
    };
    server.urls[TEST_URL_GEMINI_3_7_FLASH].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [{ text: 'done' }],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    };

    const originalModel = new GoogleLanguageModel('gemini-3.7-flash', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
      downloadToolResultFiles: {
        maxBytes: 7 * 1024 * 1024,
        supportsGoogleCloudStorageUrls: true,
      },
    });

    const serialized = GoogleLanguageModel[WORKFLOW_SERIALIZE](originalModel);

    expect(serialized.config.downloadToolResultFiles).toEqual({
      maxBytes: 7 * 1024 * 1024,
      supportsGoogleCloudStorageUrls: true,
    });

    const restoredModel = GoogleLanguageModel[WORKFLOW_DESERIALIZE](
      serialized as never,
    );

    await restoredModel.doGenerate({
      prompt: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'testCallId',
              toolName: 'viewFiles',
              output: {
                type: 'content',
                value: [
                  {
                    type: 'file',
                    data: {
                      type: 'url',
                      url: new URL('gs://example-bucket/result.png'),
                    },
                    mediaType: 'image/png',
                  },
                  {
                    type: 'file',
                    data: {
                      type: 'url',
                      url: new URL(TEST_TOOL_RESULT_FILE_URL),
                    },
                    mediaType: 'image/jpeg',
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(server.calls.map(call => call.requestUrl)).toEqual([
      TEST_TOOL_RESULT_FILE_URL,
      TEST_URL_GEMINI_3_7_FLASH,
    ]);
    expect(await server.calls[1].requestBodyJson).toMatchObject({
      contents: [
        {
          parts: [
            {
              functionResponse: {
                parts: [
                  {
                    fileData: {
                      mimeType: 'image/png',
                      fileUri: 'gs://example-bucket/result.png',
                    },
                  },
                  {
                    inlineData: {
                      mimeType: 'image/jpeg',
                      data: '/9j/',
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

  it('should send PDF tool result data as inlineData for Gemini 2.5 legacy tool results', async () => {
    server.urls[TEST_URL_GEMINI_2_5_FLASH_LITE].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [{ text: 'done' }],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    };

    const model = provider.chat('gemini-2.5-flash-lite');

    await model.doGenerate({
      prompt: [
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
                    type: 'file',
                    data: { type: 'data', data: 'JVBERi0xLjQK' },
                    mediaType: 'application/pdf',
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    const parts = requestBody.contents[0].parts;
    const textParts = parts
      .filter((part: any) => part.text != null)
      .map((part: any) => part.text);

    expect(textParts).not.toEqual(
      expect.arrayContaining([expect.stringContaining('JVBERi0xLjQK')]),
    );
    expect(parts).toEqual([
      {
        functionResponse: {
          id: 'testCallId',
          name: 'catalogSearch',
          response: {
            name: 'catalogSearch',
            content: 'metadata',
          },
        },
      },
      {
        inlineData: {
          mimeType: 'application/pdf',
          data: 'JVBERi0xLjQK',
        },
      },
      {
        text: 'Tool executed successfully and returned this file as a response',
      },
    ]);
  });

  it('should use newest request behavior for an unknown future Gemini model', async () => {
    server.urls[TEST_URL_GEMINI_99_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [{ text: 'done' }],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    };

    const model = provider.chat('gemini-99-pro-preview');

    await model.doGenerate({
      reasoning: 'high',
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Create a weather chart.' }],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolName: 'createWeatherChart',
              toolCallId: 'testCallId',
              input: { location: 'San Francisco' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'createWeatherChart',
              toolCallId: 'testCallId',
              output: {
                type: 'content',
                value: [
                  { type: 'text', text: 'Weather chart' },
                  {
                    type: 'file',
                    data: { type: 'data', data: 'iVBORw0KGgo=' },
                    mediaType: 'image/png',
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.generationConfig.thinkingConfig).toEqual({
      thinkingLevel: 'high',
    });
    expect(requestBody.contents[1].parts[0]).toMatchObject({
      functionCall: {
        id: 'testCallId',
        name: 'createWeatherChart',
        args: { location: 'San Francisco' },
      },
      thoughtSignature: 'skip_thought_signature_validator',
    });
    expect(requestBody.contents[2].parts).toEqual([
      {
        functionResponse: {
          id: 'testCallId',
          name: 'createWeatherChart',
          response: {
            name: 'createWeatherChart',
            content: 'Weather chart',
          },
          parts: [
            {
              inlineData: {
                mimeType: 'image/png',
                data: 'iVBORw0KGgo=',
              },
            },
          ],
        },
      },
    ]);
  });

  describe('text', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('google-text');
    });

    it('should extract text response', async () => {
      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result).toMatchSnapshot();
    });

    it('should extract usage', async () => {
      const { usage } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(usage).toMatchSnapshot();
    });

    it('should preserve complete raw usage metadata', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: { parts: [{ text: 'Blue.' }], role: 'model' },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: COMPLETE_USAGE_METADATA,
        },
      };

      const { usage } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(usage).toEqual({
        inputTokens: {
          total: 77,
          noCache: 73,
          cacheRead: 4,
          cacheWrite: undefined,
        },
        outputTokens: {
          total: 160,
          text: 71,
          reasoning: 89,
        },
        raw: COMPLETE_USAGE_METADATA,
      });
    });

    it('should send additional response information', async () => {
      const { response } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect({
        id: response?.id,
        timestamp: response?.timestamp,
        modelId: response?.modelId,
      }).toMatchInlineSnapshot(`
        {
          "id": "Un6LacrVMcjUxs0PmJfWoQc",
          "modelId": undefined,
          "timestamp": undefined,
        }
      `);
    });
  });

  it.each([
    { toolUsePromptTokenCount: '65' },
    {
      cacheTokensDetails: [{ modality: 'TEXT', tokenCount: '4' }],
    },
    {
      toolUsePromptTokensDetails: [{ modality: 1, tokenCount: 65 }],
    },
  ])('should reject invalid usage metadata values: %j', async invalidUsage => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Blue.' }], role: 'model' },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: {
          promptTokenCount: 12,
          ...invalidUsage,
        },
      },
    };

    await expect(
      model.doGenerate({
        prompt: TEST_PROMPT,
      }),
    ).rejects.toThrow();
  });

  it('should handle MALFORMED_FUNCTION_CALL finish reason and empty content object', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {},
            finishReason: 'MALFORMED_FUNCTION_CALL',
          },
        ],
        usageMetadata: {
          promptTokenCount: 9056,
          totalTokenCount: 9056,
          promptTokensDetails: [
            {
              modality: 'TEXT',
              tokenCount: 9056,
            },
          ],
        },
        modelVersion: 'gemini-2.0-flash-lite',
      },
    };

    const { content, finishReason } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`[]`);
    expect(finishReason).toMatchInlineSnapshot(`
      {
        "raw": "MALFORMED_FUNCTION_CALL",
        "unified": "error",
      }
    `);
  });

  it('should expose finishMessage in provider metadata', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {},
            finishReason: 'MALFORMED_FUNCTION_CALL',
            finishMessage:
              "Malformed function call: print(default_api.create(name='test'))",
          },
        ],
        usageMetadata: {
          promptTokenCount: 130,
          totalTokenCount: 130,
          promptTokensDetails: [
            {
              modality: 'TEXT',
              tokenCount: 130,
            },
          ],
        },
      },
    };

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.google.finishMessage).toBe(
      "Malformed function call: print(default_api.create(name='test'))",
    );
  });

  it('should expose null finishMessage in provider metadata when not present', async () => {
    prepareJsonResponse({ content: 'test response' });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.google.finishMessage).toBeNull();
  });

  it('should send serviceTier in request body when specified', async () => {
    prepareJsonResponse({ content: 'test response' });

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          serviceTier: 'flex',
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      serviceTier: 'flex',
    });
  });

  it('should not send serviceTier in request body when not specified', async () => {
    prepareJsonResponse({ content: 'test response' });

    await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    const body = await server.calls[0].requestBodyJson;
    expect(body).not.toHaveProperty('serviceTier');
  });

  it('should send cacheControl in request body when specified', async () => {
    prepareJsonResponse({ content: 'test response' });

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          cacheControl: { mode: 'OFF' },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      cacheControl: { mode: 'OFF' },
    });
  });

  it('should not send cacheControl in request body when not specified', async () => {
    prepareJsonResponse({ content: 'test response' });

    await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    const body = await server.calls[0].requestBodyJson;
    expect(body).not.toHaveProperty('cacheControl');
  });

  it.each(['googleVertex', 'vertex', 'google'] as const)(
    'should send cacheControl in request body on Vertex using %s providerOptions',
    async namespace => {
      prepareJsonResponse({ content: 'test response' });

      const vertexModel = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      await vertexModel.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          [namespace]: {
            cacheControl: { mode: 'OFF' },
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        cacheControl: { mode: 'OFF' },
      });
    },
  );

  it.each(['off', 'invalid'])(
    'should reject invalid cacheControl mode %s',
    async mode => {
      await expect(
        model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            google: {
              cacheControl: { mode },
            },
          },
        }),
      ).rejects.toThrow();
    },
  );

  it('should send sharedRequestType as X-Vertex-AI-LLM-Shared-Request-Type header on Vertex', async () => {
    prepareJsonResponse({ content: 'test response' });

    const vertexModel = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await vertexModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          sharedRequestType: 'flex',
        },
      },
    });

    expect(server.calls[0].requestHeaders).toMatchObject({
      'x-vertex-ai-llm-shared-request-type': 'flex',
    });
    expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
      'serviceTier',
    );
  });

  it('should send requestType as X-Vertex-AI-LLM-Request-Type header on Vertex', async () => {
    prepareJsonResponse({ content: 'test response' });

    const vertexModel = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await vertexModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          sharedRequestType: 'priority',
          requestType: 'shared',
        },
      },
    });

    expect(server.calls[0].requestHeaders).toMatchObject({
      'x-vertex-ai-llm-shared-request-type': 'priority',
      'x-vertex-ai-llm-request-type': 'shared',
    });
  });

  it('should warn and drop serviceTier on Vertex provider', async () => {
    prepareJsonResponse({ content: 'test response' });

    const vertexModel = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    const { warnings } = await vertexModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          serviceTier: 'priority',
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
      'serviceTier',
    );
    expect(server.calls[0].requestHeaders).not.toHaveProperty(
      'x-vertex-ai-llm-shared-request-type',
    );
    expect(warnings).toContainEqual(
      expect.objectContaining({
        type: 'other',
        message: expect.stringContaining(
          "'serviceTier' is a Gemini API option",
        ),
      }),
    );
  });

  it('should warn when sharedRequestType is set on a non-Vertex provider', async () => {
    prepareJsonResponse({ content: 'test response' });

    const { warnings } = await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          sharedRequestType: 'priority',
        },
      },
    });

    expect(server.calls[0].requestHeaders).not.toHaveProperty(
      'x-vertex-ai-llm-shared-request-type',
    );
    expect(warnings).toContainEqual(
      expect.objectContaining({
        type: 'other',
        message: expect.stringContaining(
          "'sharedRequestType' and 'requestType'",
        ),
      }),
    );
  });

  it('should read serviceTier from usageMetadata.serviceTier', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      headers: { 'x-gemini-service-tier': 'standard' },
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Blue.' }], role: 'model' },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        promptFeedback: { safetyRatings: SAFETY_RATINGS },
        usageMetadata: {
          promptTokenCount: 1,
          candidatesTokenCount: 2,
          totalTokenCount: 3,
          serviceTier: 'priority',
        },
      },
    };

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.google.serviceTier).toBe('priority');
  });

  it.each(['flex', 'priority'])(
    'should read serviceTier %s from the response header when absent from usageMetadata',
    async serviceTier => {
      prepareJsonResponse({
        content: 'test response',
        headers: { 'x-gemini-service-tier': serviceTier },
      });

      const { providerMetadata } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(providerMetadata?.google.serviceTier).toBe(serviceTier);
    },
  );

  it('should expose null serviceTier in provider metadata when not present', async () => {
    prepareJsonResponse({ content: 'test response' });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.google.serviceTier).toBeNull();
  });

  it('should send providerOptions.google.continuationToken as a top-level body field', async () => {
    prepareJsonResponse({ content: 'test response' });

    await model.doGenerate({
      prompt: TEST_PROMPT,
      maxOutputTokens: 600,
      providerOptions: { google: { continuationToken: 'token-1' } },
    });

    const body = (await server.calls[0].requestBodyJson) as Record<string, any>;
    expect(body.continuationToken).toBe('token-1');
    expect(body.generationConfig.maxOutputTokens).toBe(600);
  });

  it('should omit continuationToken from the request body when not set', async () => {
    prepareJsonResponse({ content: 'test response' });

    await model.doGenerate({ prompt: TEST_PROMPT });

    const body = (await server.calls[0].requestBodyJson) as Record<
      string,
      unknown
    >;
    expect(body).not.toHaveProperty('continuationToken');
  });

  it('should expose the candidate continuationToken on a MAX_TOKENS response', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Partial' }], role: 'model' },
            finishReason: 'MAX_TOKENS',
            index: 0,
            continuationToken: 'token-2',
          },
        ],
        usageMetadata: {
          promptTokenCount: 1,
          candidatesTokenCount: 2,
          totalTokenCount: 3,
        },
      },
    };

    const { providerMetadata, finishReason } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(finishReason).toEqual({ unified: 'length', raw: 'MAX_TOKENS' });
    expect(providerMetadata?.google.continuationToken).toBe('token-2');
  });

  it('should not expose continuationToken in provider metadata when absent', async () => {
    prepareJsonResponse({ content: 'test response' });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.google).not.toHaveProperty('continuationToken');
  });

  describe('long decode continuation', () => {
    it.each([false, true])(
      'preserves grounding per request (terminal grounding: %s)',
      async terminalGrounding => {
        const [first, last] = readContinuationGroundingResponses();
        if (terminalGrounding) {
          last.candidates[0].groundingMetadata =
            first.candidates[0].groundingMetadata;
        }
        server.urls[TEST_URL_GEMINI_PRO].response = [first, last].map(body => ({
          type: 'json-value',
          body,
        }));

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          maxOutputTokens: 33_280,
        });

        expect(server.calls).toHaveLength(2);
        expect(
          result.providerMetadata?.google.groundingMetadataPerRequest,
        ).toEqual([
          first.candidates[0].groundingMetadata,
          last.candidates[0].groundingMetadata ?? null,
        ]);
        expect(result.providerMetadata?.google.groundingMetadata).toEqual(
          last.candidates[0].groundingMetadata ?? null,
        );
        expect(result.usage.inputTokens.total).toBe(33_246);
        expect(result.usage.outputTokens.total).toBe(33_306);
      },
    );

    const continuationResponse = {
      type: 'json-value' as const,
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Hello' }], role: 'model' },
            finishReason: 'CONTINUATION',
            index: 0,
            continuationToken: 'token-1',
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 5,
          thoughtsTokenCount: 20,
          totalTokenCount: 35,
        },
      },
    };

    it('should resend the same request with the continuation token on CONTINUATION', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = [
        continuationResponse,
        {
          type: 'json-value',
          body: {
            candidates: [
              {
                content: { parts: [{ text: ', world' }], role: 'model' },
                finishReason: 'STOP',
                index: 0,
              },
            ],
            usageMetadata: {
              promptTokenCount: 35,
              candidatesTokenCount: 7,
              totalTokenCount: 42,
            },
          },
        },
      ];

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        maxOutputTokens: 100_000,
      });

      expect(server.calls.length).toBe(2);
      const firstBody = (await server.calls[0].requestBodyJson) as Record<
        string,
        any
      >;
      const secondBody = (await server.calls[1].requestBodyJson) as Record<
        string,
        any
      >;
      expect(firstBody).not.toHaveProperty('continuationToken');
      expect(secondBody).toEqual({
        ...firstBody,
        continuationToken: 'token-1',
      });
      expect(secondBody.generationConfig.maxOutputTokens).toBe(100_000);

      expect(result.content).toMatchObject([
        { type: 'text', text: 'Hello' },
        { type: 'text', text: ', world' },
      ]);
      expect(result.finishReason).toEqual({ unified: 'stop', raw: 'STOP' });
      expect(result.usage.inputTokens.total).toBe(45);
      expect(result.usage.outputTokens).toMatchObject({
        total: 32,
        text: 12,
        reasoning: 20,
      });
      expect(result.providerMetadata?.google).not.toHaveProperty(
        'continuationToken',
      );
      expect(result.providerMetadata?.google.initialPromptTokenCount).toBe(10);
    });

    it('should return the continuation token when the budget is used up after continuing', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = [
        continuationResponse,
        {
          type: 'json-value',
          body: {
            candidates: [
              {
                content: { parts: [{ text: ', wor' }], role: 'model' },
                finishReason: 'MAX_TOKENS',
                index: 0,
                continuationToken: 'token-2',
              },
            ],
          },
        },
      ];

      const result = await model.doGenerate({ prompt: TEST_PROMPT });

      expect(server.calls.length).toBe(2);
      expect(result.finishReason).toEqual({
        unified: 'length',
        raw: 'MAX_TOKENS',
      });
      expect(result.providerMetadata?.google.continuationToken).toBe('token-2');
    });
  });

  describe('tool-call', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('google-tool-call');
    });

    it('should extract tool calls', async () => {
      const result = await model.doGenerate({
        tools: [
          {
            type: 'function',
            name: 'weather',
            inputSchema: {
              type: 'object',
              properties: { location: { type: 'string' } },
              required: ['location'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        ],
        prompt: TEST_PROMPT,
      });

      expect(result).toMatchSnapshot();
    });
  });

  describe('reasoning-gemini3', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('google-reasoning-gemini3');
    });

    it('should extract reasoning with thoughtSignature', async () => {
      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result).toMatchSnapshot();
    });
  });

  describe('tool-call-gemini3', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('google-tool-call-gemini3');
    });

    it('should extract tool call with thoughtSignature', async () => {
      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result).toMatchSnapshot();
    });
  });

  describe('no-args tool call (unary)', () => {
    it('should extract a no-args tool call with thoughtSignature as input "{}"', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    functionCall: { name: 'read_theme' },
                    thoughtSignature: 'sig-no-args-unary',
                  },
                ],
              },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 2,
            totalTokenCount: 3,
          },
        },
      };

      const result = await model.doGenerate({ prompt: TEST_PROMPT });

      const toolCalls = result.content.filter(c => c.type === 'tool-call');
      expect(toolCalls).toEqual([
        {
          type: 'tool-call',
          toolCallId: 'test-id',
          toolName: 'read_theme',
          input: '{}',
          providerMetadata: {
            google: { thoughtSignature: 'sig-no-args-unary' },
          },
        },
      ]);
    });

    it('should generate an ID when the function call ID is empty', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    functionCall: { id: '', name: 'read_theme', args: {} },
                  },
                ],
              },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 2,
            totalTokenCount: 3,
          },
        },
      };

      const result = await model.doGenerate({ prompt: TEST_PROMPT });

      expect(result.content).toContainEqual({
        type: 'tool-call',
        toolCallId: 'test-id',
        toolName: 'read_theme',
        input: '{}',
        providerMetadata: undefined,
      });
    });
  });

  it('should expose the raw response headers', async () => {
    prepareJsonFixtureResponse('google-text', {
      headers: { 'test-header': 'test-value' },
    });

    const { response } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(response?.headers).toMatchInlineSnapshot(`
      {
        "content-length": "549",
        "content-type": "application/json",
        "test-header": "test-value",
      }
    `);
  });

  it('should pass the model, messages, and options', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: [
        { role: 'system', content: 'test system instruction' },
        { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
      ],
      seed: 123,
      temperature: 0.5,
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {
          "seed": 123,
          "temperature": 0.5,
        },
        "systemInstruction": {
          "parts": [
            {
              "text": "test system instruction",
            },
          ],
        },
      }
    `);
  });

  it.each([
    ['frequencyPenalty', 'gemini-2.5-pro', TEST_URL_GEMINI_2_5_PRO],
    ['presencePenalty', 'gemini-2.5-pro', TEST_URL_GEMINI_2_5_PRO],
    ['frequencyPenalty', 'gemini-2.5-flash', TEST_URL_GEMINI_2_5_FLASH],
    ['presencePenalty', 'gemini-2.5-flash', TEST_URL_GEMINI_2_5_FLASH],
    [
      'frequencyPenalty',
      'gemini-2.5-flash-lite',
      TEST_URL_GEMINI_2_5_FLASH_LITE,
    ],
    [
      'presencePenalty',
      'gemini-2.5-flash-lite',
      TEST_URL_GEMINI_2_5_FLASH_LITE,
    ],
  ] as const)(
    'should omit unsupported %s for %s',
    async (penalty, modelId, url) => {
      prepareJsonFixtureResponse('google-text', { url });

      const result = await provider.languageModel(modelId).doGenerate({
        prompt: TEST_PROMPT,
        [penalty]: 0.5,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.generationConfig).toEqual({});
      expect(result.warnings).toEqual([
        {
          type: 'unsupported',
          feature: penalty,
        },
      ]);
    },
  );

  it('should pass penalty settings for Gemini 2.0 models', async () => {
    prepareJsonFixtureResponse('google-text', {
      url: TEST_URL_GEMINI_2_0_PRO,
    });

    const result = await provider.languageModel('gemini-2.0-pro').doGenerate({
      prompt: TEST_PROMPT,
      frequencyPenalty: 0.5,
      presencePenalty: 0.5,
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        frequencyPenalty: 0.5,
        presencePenalty: 0.5,
      },
    });
    expect(result.warnings).toEqual([]);
  });

  it('should pass penalty settings for Vertex Gemini 2.5 models', async () => {
    prepareJsonFixtureResponse('google-text', {
      url: TEST_URL_GEMINI_2_5_FLASH,
    });

    const vertexModel = new GoogleLanguageModel('gemini-2.5-flash', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    const result = await vertexModel.doGenerate({
      prompt: TEST_PROMPT,
      frequencyPenalty: 0.5,
      presencePenalty: 0.5,
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        frequencyPenalty: 0.5,
        presencePenalty: 0.5,
      },
    });
    expect(result.warnings).toEqual([]);
  });

  it('should only pass valid provider options', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: [
        { role: 'system', content: 'test system instruction' },
        { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
      ],
      seed: 123,
      temperature: 0.5,
      providerOptions: {
        google: { foo: 'bar', responseModalities: ['TEXT', 'IMAGE'] },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {
          "responseModalities": [
            "TEXT",
            "IMAGE",
          ],
          "seed": 123,
          "temperature": 0.5,
        },
        "systemInstruction": {
          "parts": [
            {
              "text": "test system instruction",
            },
          ],
        },
      }
    `);
  });

  it('should expand standalone threshold provider option into safetySettings', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          threshold: 'BLOCK_NONE',
        },
      },
    });

    const expectedSafetySettings = [
      {
        category: 'HARM_CATEGORY_HATE_SPEECH',
        threshold: 'BLOCK_NONE',
      },
      {
        category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
        threshold: 'BLOCK_NONE',
      },
      {
        category: 'HARM_CATEGORY_HARASSMENT',
        threshold: 'BLOCK_NONE',
      },
      {
        category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
        threshold: 'BLOCK_NONE',
      },
    ];
    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.safetySettings).toEqual(
      expect.arrayContaining(expectedSafetySettings),
    );
    expect(requestBody.safetySettings).toHaveLength(
      expectedSafetySettings.length,
    );
  });

  it('should let safetySettings take precedence over standalone threshold provider option', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          threshold: 'BLOCK_NONE',
          safetySettings: [
            {
              category: 'HARM_CATEGORY_HATE_SPEECH',
              threshold: 'BLOCK_ONLY_HIGH',
            },
          ],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.safetySettings).toEqual([
      {
        category: 'HARM_CATEGORY_HATE_SPEECH',
        threshold: 'BLOCK_ONLY_HIGH',
      },
    ]);
  });

  it.each([
    'HARM_CATEGORY_IMAGE_HATE',
    'HARM_CATEGORY_IMAGE_DANGEROUS_CONTENT',
    'HARM_CATEGORY_IMAGE_HARASSMENT',
    'HARM_CATEGORY_IMAGE_SEXUALLY_EXPLICIT',
    'HARM_CATEGORY_JAILBREAK',
  ] as const)('should pass the %s safety category', async category => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          safetySettings: [
            {
              category,
              threshold: 'BLOCK_ONLY_HIGH',
            },
          ],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.safetySettings).toEqual([
      {
        category,
        threshold: 'BLOCK_ONLY_HIGH',
      },
    ]);
  });

  it('should pass tools and toolChoice', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      tools: [
        {
          type: 'function',
          name: 'test-tool',
          inputSchema: {
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
      toolChoice: {
        type: 'tool',
        toolName: 'test-tool',
      },
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {},
        "toolConfig": {
          "functionCallingConfig": {
            "allowedFunctionNames": [
              "test-tool",
            ],
            "mode": "ANY",
          },
        },
        "tools": [
          {
            "functionDeclarations": [
              {
                "description": "",
                "name": "test-tool",
                "parametersJsonSchema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "value": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "value",
                  ],
                  "type": "object",
                },
              },
            ],
          },
        ],
      }
    `);
  });

  it.each([
    {
      name: 'Gemini Developer API',
      createModel: () => model,
    },
    {
      name: 'Vertex AI',
      createModel: () =>
        new GoogleLanguageModel('gemini-pro', {
          provider: 'google.vertex.chat',
          baseURL: 'https://generativelanguage.googleapis.com/v1beta',
          headers: { 'x-goog-api-key': 'test-api-key' },
          generateId: () => 'test-id',
        }),
    },
  ])(
    'should preserve local JSON Schema references in $name tool requests',
    async ({ createModel }) => {
      prepareJsonFixtureResponse('google-text');

      await createModel().doGenerate({
        tools: [
          {
            type: 'function',
            name: 'format-date',
            description: 'Format a date',
            inputSchema: {
              type: 'object',
              properties: {
                locale: {
                  $ref: '#/$defs/Locale',
                  description: 'Locale for formatting',
                },
              },
              required: ['locale'],
              additionalProperties: false,
              $defs: {
                Locale: { type: 'string', enum: ['de', 'en'] },
              },
            },
          },
        ],
        prompt: TEST_PROMPT,
      });

      expect(
        (await server.calls[0].requestBodyJson).tools[0].functionDeclarations[0]
          .parametersJsonSchema,
      ).toEqual({
        type: 'object',
        properties: {
          locale: {
            $ref: '#/$defs/Locale',
            description: 'Locale for formatting',
          },
        },
        required: ['locale'],
        additionalProperties: false,
        $defs: {
          Locale: { type: 'string', enum: ['de', 'en'] },
        },
      });
    },
  );

  it('should send recursive tool schemas as JSON Schema', async () => {
    prepareJsonFixtureResponse('google-text');

    const inputSchema = {
      type: 'object',
      properties: {
        condition: { $ref: '#/$defs/Condition' },
      },
      required: ['condition'],
      $defs: {
        Condition: {
          type: 'object',
          properties: {
            children: {
              type: 'array',
              items: { $ref: '#/$defs/Condition' },
            },
          },
        },
      },
    } as JSONSchema7;

    await model.doGenerate({
      tools: [
        {
          type: 'function',
          name: 'search',
          description: 'Search with a condition tree',
          inputSchema,
        },
      ],
      prompt: TEST_PROMPT,
    });

    expect(server.calls).toHaveLength(1);
    expect(
      (await server.calls[0].requestBodyJson).tools[0].functionDeclarations[0],
    ).toEqual({
      name: 'search',
      description: 'Search with a condition tree',
      parametersJsonSchema: inputSchema,
    });
  });

  it('should set response mime type with responseFormat', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { location: { type: 'string' } },
        },
      },
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {
          "responseJsonSchema": {
            "properties": {
              "location": {
                "type": "string",
              },
            },
            "type": "object",
          },
          "responseMimeType": "application/json",
        },
      }
    `);
  });

  it('should pass array length constraints in response schemas', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            elements: {
              type: 'array',
              items: { type: 'string' },
              minItems: 2,
              maxItems: 4,
            },
          },
          required: ['elements'],
        },
      },
      prompt: TEST_PROMPT,
    });

    expect(
      (await server.calls[0].requestBodyJson).generationConfig
        .responseJsonSchema,
    ).toEqual({
      type: 'object',
      properties: {
        elements: {
          type: 'array',
          items: { type: 'string' },
          minItems: 2,
          maxItems: 4,
        },
      },
      required: ['elements'],
    });
  });

  it('should pass propertyOrdering in response schemas', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            zebra: { type: 'string', const: 'striped' },
            apple: {
              type: 'object',
              properties: {
                yellow: { type: 'string' },
                banana: { type: 'string' },
              },
              propertyOrdering: ['banana', 'yellow'],
            },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  tango: { type: 'string' },
                  alpha: { type: 'number' },
                },
                propertyOrdering: ['alpha', 'tango'],
              },
            },
          },
          propertyOrdering: ['apple', 'items', 'zebra'],
        } as JSONSchema7,
      },
      prompt: TEST_PROMPT,
    });

    expect(
      (await server.calls[0].requestBodyJson).generationConfig
        .responseJsonSchema,
    ).toEqual({
      type: 'object',
      properties: {
        zebra: { type: 'string', enum: ['striped'] },
        apple: {
          type: 'object',
          properties: {
            yellow: { type: 'string' },
            banana: { type: 'string' },
          },
          propertyOrdering: ['banana', 'yellow'],
        },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              tango: { type: 'string' },
              alpha: { type: 'number' },
            },
            propertyOrdering: ['alpha', 'tango'],
          },
        },
      },
      propertyOrdering: ['apple', 'items', 'zebra'],
    });
  });

  it('should preserve local JSON Schema references in response schemas', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            locale: { $ref: '#/$defs/Locale' },
          },
          required: ['locale'],
          $defs: {
            Locale: { type: 'string', enum: ['de', 'en'] },
          },
        },
      },
      prompt: TEST_PROMPT,
    });

    expect(
      (await server.calls[0].requestBodyJson).generationConfig
        .responseJsonSchema,
    ).toEqual({
      type: 'object',
      properties: {
        locale: { $ref: '#/$defs/Locale' },
      },
      required: ['locale'],
      $defs: {
        Locale: { type: 'string', enum: ['de', 'en'] },
      },
    });
  });

  it('should pass specification with responseFormat and structuredOutputs = true (default)', async () => {
    prepareJsonFixtureResponse('google-text');

    await provider.languageModel('gemini-pro').doGenerate({
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            property1: { type: 'string' },
            property2: { type: 'number' },
          },
          required: ['property1', 'property2'],
          additionalProperties: false,
        },
      },
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {
          "responseJsonSchema": {
            "additionalProperties": false,
            "properties": {
              "property1": {
                "type": "string",
              },
              "property2": {
                "type": "number",
              },
            },
            "required": [
              "property1",
              "property2",
            ],
            "type": "object",
          },
          "responseMimeType": "application/json",
        },
      }
    `);
  });

  it('should not pass specification with responseFormat and structuredOutputs = false', async () => {
    prepareJsonFixtureResponse('google-text');

    await provider.languageModel('gemini-pro').doGenerate({
      providerOptions: {
        google: {
          structuredOutputs: false,
        },
      },
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            property1: { type: 'string' },
            property2: { type: 'number' },
          },
          required: ['property1', 'property2'],
          additionalProperties: false,
        },
      },
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {
          "responseMimeType": "application/json",
        },
      }
    `);
  });

  it('should pass tools and toolChoice', async () => {
    prepareJsonFixtureResponse('google-text');

    await provider.languageModel('gemini-pro').doGenerate({
      tools: [
        {
          name: 'test-tool',
          type: 'function',
          inputSchema: {
            type: 'object',
            properties: {
              property1: { type: 'string' },
              property2: { type: 'number' },
            },
            required: ['property1', 'property2'],
            additionalProperties: false,
          },
        },
      ],
      toolChoice: { type: 'required' },
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {},
        "toolConfig": {
          "functionCallingConfig": {
            "mode": "ANY",
          },
        },
        "tools": [
          {
            "functionDeclarations": [
              {
                "description": "",
                "name": "test-tool",
                "parametersJsonSchema": {
                  "additionalProperties": false,
                  "properties": {
                    "property1": {
                      "type": "string",
                    },
                    "property2": {
                      "type": "number",
                    },
                  },
                  "required": [
                    "property1",
                    "property2",
                  ],
                  "type": "object",
                },
              },
            ],
          },
        ],
      }
    `);
  });

  it('should pass headers', async () => {
    prepareJsonFixtureResponse('google-text');

    const provider = createGoogle({
      apiKey: 'test-api-key',
      headers: {
        'Custom-Provider-Header': 'provider-header-value',
      },
    });

    await provider.chat('gemini-pro').doGenerate({
      prompt: TEST_PROMPT,
      headers: {
        'Custom-Request-Header': 'request-header-value',
      },
    });

    const requestHeaders = server.calls[0].requestHeaders;

    expect(requestHeaders).toMatchInlineSnapshot(`
      {
        "content-type": "application/json",
        "custom-provider-header": "provider-header-value",
        "custom-request-header": "request-header-value",
        "x-goog-api-key": "test-api-key",
      }
    `);
    expect(server.calls[0].requestUserAgent).toContain(
      `ai-sdk-google/0.0.0-test`,
    );
  });

  it('should pass response format', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            text: { type: 'string' },
          },
          required: ['text'],
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {
          "responseJsonSchema": {
            "properties": {
              "text": {
                "type": "string",
              },
            },
            "required": [
              "text",
            ],
            "type": "object",
          },
          "responseMimeType": "application/json",
        },
      }
    `);
  });

  it('should send request body', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {},
      }
    `);
  });

  it('should extract sources from grounding metadata', async () => {
    prepareJsonResponse({
      content: 'test response',
      groundingMetadata: {
        groundingChunks: [
          {
            web: { uri: 'https://source.example.com', title: 'Source Title' },
          },
        ],
      },
    });

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "test response",
          "type": "text",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "Source Title",
          "type": "source",
          "url": "https://source.example.com",
        },
      ]
    `);
  });

  it('should extract sources from RAG retrievedContext chunks', async () => {
    prepareJsonResponse({
      content: 'test response with RAG',
      groundingMetadata: {
        groundingChunks: [
          {
            web: { uri: 'https://web.example.com', title: 'Web Source' },
          },
          {
            retrievedContext: {
              uri: 'gs://rag-corpus/document.pdf',
              title: 'RAG Document',
              text: 'Retrieved context...',
            },
          },
          {
            retrievedContext: {
              uri: 'https://external-rag-source.com/page',
              title: 'External RAG Source',
              text: 'External retrieved context...',
            },
          },
        ],
      },
    });

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "test response with RAG",
          "type": "text",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "Web Source",
          "type": "source",
          "url": "https://web.example.com",
        },
        {
          "filename": "document.pdf",
          "id": "test-id",
          "mediaType": "application/pdf",
          "sourceType": "document",
          "title": "RAG Document",
          "type": "source",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "External RAG Source",
          "type": "source",
          "url": "https://external-rag-source.com/page",
        },
      ]
    `);
  });

  it('should extract sources from File Search retrievedContext (new format)', async () => {
    prepareJsonResponse({
      content: 'test response with File Search',
      groundingMetadata: {
        groundingChunks: [
          {
            retrievedContext: {
              text: 'Sample content for testing...',
              fileSearchStore: 'fileSearchStores/test-store-xyz',
              title: 'Test Document',
            },
          },
          {
            retrievedContext: {
              text: 'Another document content...',
              fileSearchStore: 'fileSearchStores/another-store-abc',
              // Missing title - should default to 'Unknown Document'
            },
          },
        ],
      },
    });

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "test response with File Search",
          "type": "text",
        },
        {
          "filename": "test-store-xyz",
          "id": "test-id",
          "mediaType": "application/octet-stream",
          "sourceType": "document",
          "title": "Test Document",
          "type": "source",
        },
        {
          "filename": "another-store-abc",
          "id": "test-id",
          "mediaType": "application/octet-stream",
          "sourceType": "document",
          "title": "Unknown Document",
          "type": "source",
        },
      ]
    `);
  });

  it('should handle URL sources with undefined title correctly', async () => {
    prepareJsonResponse({
      content: 'test response with URLs',
      groundingMetadata: {
        groundingChunks: [
          {
            web: {
              uri: 'https://example.com/page1',
              // No title provided
            },
          },
          {
            retrievedContext: {
              uri: 'https://example.com/page2',
              // No title provided
            },
          },
        ],
      },
    });

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "test response with URLs",
          "type": "text",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": undefined,
          "type": "source",
          "url": "https://example.com/page1",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": undefined,
          "type": "source",
          "url": "https://example.com/page2",
        },
      ]
    `);
  });

  it('should extract sources from maps grounding metadata', async () => {
    prepareJsonResponse({
      content: 'test response with Maps',
      groundingMetadata: {
        groundingChunks: [
          {
            maps: {
              uri: 'https://maps.google.com/maps?cid=12345',
              title: 'Best Italian Restaurant',
              placeId: 'ChIJ12345',
            },
          },
          {
            maps: {
              uri: 'https://maps.google.com/maps?cid=67890',
            },
          },
        ],
      },
    });

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "test response with Maps",
          "type": "text",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "Best Italian Restaurant",
          "type": "source",
          "url": "https://maps.google.com/maps?cid=12345",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": undefined,
          "type": "source",
          "url": "https://maps.google.com/maps?cid=67890",
        },
      ]
    `);
  });

  it('should extract sources from image grounding metadata', async () => {
    prepareJsonResponse({
      content: 'test response with image search',
      groundingMetadata: {
        groundingChunks: [
          {
            image: {
              sourceUri: 'https://example.com/article',
              imageUri: 'https://example.com/image.jpg',
              title: 'Image Result',
              domain: 'example.com',
            },
          },
          {
            image: {
              sourceUri: 'https://other.example.com/page',
              imageUri: 'https://other.example.com/photo.png',
            },
          },
        ],
      },
    });

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "test response with image search",
          "type": "text",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "Image Result",
          "type": "source",
          "url": "https://example.com/article",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": undefined,
          "type": "source",
          "url": "https://other.example.com/page",
        },
      ]
    `);
  });

  it('should handle mixed source types with correct title defaults', async () => {
    prepareJsonResponse({
      content: 'test response with mixed sources',
      groundingMetadata: {
        groundingChunks: [
          {
            web: { uri: 'https://web.example.com' },
          },
          {
            retrievedContext: {
              uri: 'https://external.example.com',
            },
          },
          {
            retrievedContext: {
              uri: 'gs://bucket/document.pdf',
            },
          },
          {
            retrievedContext: {
              fileSearchStore: 'fileSearchStores/store-123',
            },
          },
        ],
      },
    });

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "test response with mixed sources",
          "type": "text",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": undefined,
          "type": "source",
          "url": "https://web.example.com",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": undefined,
          "type": "source",
          "url": "https://external.example.com",
        },
        {
          "filename": "document.pdf",
          "id": "test-id",
          "mediaType": "application/pdf",
          "sourceType": "document",
          "title": "Unknown Document",
          "type": "source",
        },
        {
          "filename": "store-123",
          "id": "test-id",
          "mediaType": "application/octet-stream",
          "sourceType": "document",
          "title": "Unknown Document",
          "type": "source",
        },
      ]
    `);
  });

  describe('async headers handling', () => {
    it('merges async config headers with sync request headers', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: {
                parts: [{ text: '' }],
                role: 'model',
              },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          promptFeedback: { safetyRatings: SAFETY_RATINGS },
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 2,
            totalTokenCount: 3,
          },
        },
      };

      const model = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.generative-ai',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: async () => ({
          'X-Async-Config': 'async-config-value',
          'X-Common': 'config-value',
        }),
        generateId: () => 'test-id',
        supportedUrls: () => ({
          '*': [/^https?:\/\/.*$/],
        }),
      });

      await model.doGenerate({
        prompt: TEST_PROMPT,
        headers: {
          'X-Sync-Request': 'sync-request-value',
          'X-Common': 'request-value', // Should override config value
        },
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "content-type": "application/json",
          "x-async-config": "async-config-value",
          "x-common": "request-value",
          "x-sync-request": "sync-request-value",
        }
      `);
    });

    it('handles Promise-based headers', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: {
                parts: [{ text: '' }],
                role: 'model',
              },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          promptFeedback: { safetyRatings: SAFETY_RATINGS },
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 2,
            totalTokenCount: 3,
          },
        },
      };

      const model = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.generative-ai',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: async () => ({
          'X-Promise-Header': 'promise-value',
        }),
        generateId: () => 'test-id',
      });

      await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "content-type": "application/json",
          "x-promise-header": "promise-value",
        }
      `);
    });

    it('handles async function headers from config', async () => {
      prepareJsonFixtureResponse('google-text');
      const model = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.generative-ai',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: async () => ({
          'X-Async-Header': 'async-value',
        }),
        generateId: () => 'test-id',
      });

      await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "content-type": "application/json",
          "x-async-header": "async-value",
        }
      `);
    });
  });

  it('should expose safety ratings in provider metadata', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [{ text: 'test response' }],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: [
              {
                category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
                probability: 'NEGLIGIBLE',
                probabilityScore: 0.1,
                severity: 'LOW',
                severityScore: 0.2,
                blocked: false,
              },
            ],
          },
        ],
        promptFeedback: { safetyRatings: SAFETY_RATINGS },
      },
    };

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.google.safetyRatings).toMatchInlineSnapshot(`
      [
        {
          "blocked": false,
          "category": "HARM_CATEGORY_DANGEROUS_CONTENT",
          "probability": "NEGLIGIBLE",
          "probabilityScore": 0.1,
          "severity": "LOW",
          "severityScore": 0.2,
        },
      ]
    `);
  });

  it('should expose PromptFeedback in provider metadata', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'No' }], role: 'model' },
            finishReason: 'SAFETY',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        promptFeedback: {
          blockReason: 'SAFETY',
          safetyRatings: SAFETY_RATINGS,
        },
      },
    };

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.google.promptFeedback).toMatchInlineSnapshot(`
      {
        "blockReason": "SAFETY",
        "safetyRatings": [
          {
            "category": "HARM_CATEGORY_SEXUALLY_EXPLICIT",
            "probability": "NEGLIGIBLE",
          },
          {
            "category": "HARM_CATEGORY_HATE_SPEECH",
            "probability": "NEGLIGIBLE",
          },
          {
            "category": "HARM_CATEGORY_HARASSMENT",
            "probability": "NEGLIGIBLE",
          },
          {
            "category": "HARM_CATEGORY_DANGEROUS_CONTENT",
            "probability": "NEGLIGIBLE",
          },
        ],
      }
    `);
  });

  it('should surface prompt-level blocks without candidates', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        promptFeedback: {
          blockReason: 'PROHIBITED_CONTENT',
        },
        usageMetadata: {
          promptTokenCount: 9,
          totalTokenCount: 9,
          serviceTier: 'standard',
        },
        responseId: 'blocked-response-id',
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.content).toEqual([]);
    expect(result.finishReason).toEqual({
      unified: 'content-filter',
      raw: 'PROHIBITED_CONTENT',
    });
    expect(result.providerMetadata?.google).toMatchObject({
      promptFeedback: {
        blockReason: 'PROHIBITED_CONTENT',
      },
      groundingMetadata: null,
      urlContextMetadata: null,
      safetyRatings: null,
      usageMetadata: {
        promptTokenCount: 9,
        totalTokenCount: 9,
        serviceTier: 'standard',
      },
      finishMessage: null,
      serviceTier: 'standard',
    });
    expect(result.response?.id).toBe('blocked-response-id');
  });

  it('should include the prompt block reason message in provider metadata', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        promptFeedback: {
          blockReason: 'PROHIBITED_CONTENT',
          blockReasonMessage:
            'The prompt is blocked due to prohibited contents',
        },
        usageMetadata: {
          promptTokenCount: 9,
          totalTokenCount: 9,
        },
      },
    };

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.google.promptFeedback).toEqual({
      blockReason: 'PROHIBITED_CONTENT',
      blockReasonMessage: 'The prompt is blocked due to prohibited contents',
    });
  });

  it.each(['', 'BLOCK_REASON_UNSPECIFIED', 'BLOCKED_REASON_UNSPECIFIED'])(
    'should not classify the default prompt block reason %j as a content filter',
    async blockReason => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [],
          promptFeedback: { blockReason },
          usageMetadata: {
            promptTokenCount: 9,
            totalTokenCount: 9,
          },
        },
      };

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result.content).toEqual([]);
      expect(result.finishReason).toEqual({
        unified: 'other',
        raw: undefined,
      });
      expect(result.providerMetadata?.google.promptFeedback).toEqual({
        blockReason,
      });
    },
  );

  it('should preserve File Search custom metadata in provider metadata', async () => {
    prepareJsonResponse({
      content: 'test response',
      groundingMetadata: FILE_SEARCH_GROUNDING_METADATA,
    });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.google.groundingMetadata).toEqual(
      FILE_SEARCH_GROUNDING_METADATA,
    );
  });

  it('should expose grounding metadata in provider metadata', async () => {
    prepareJsonResponse({
      content: 'test response',
      groundingMetadata: {
        webSearchQueries: ["What's the weather in Chicago this weekend?"],
        searchEntryPoint: {
          renderedContent: 'Sample rendered content for search results',
        },
        groundingChunks: [
          {
            web: {
              uri: 'https://example.com/weather',
              title: 'Chicago Weather Forecast',
            },
          },
        ],
        groundingSupports: [
          {
            segment: {
              startIndex: 0,
              endIndex: 65,
              text: 'Chicago weather changes rapidly, so layers let you adjust easily.',
            },
            groundingChunkIndices: [0],
            confidenceScores: [0.99],
          },
        ],
        retrievalMetadata: {
          webDynamicRetrievalScore: 0.96879,
        },
      },
    });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.google.groundingMetadata).toMatchInlineSnapshot(`
      {
        "groundingChunks": [
          {
            "web": {
              "title": "Chicago Weather Forecast",
              "uri": "https://example.com/weather",
            },
          },
        ],
        "groundingSupports": [
          {
            "confidenceScores": [
              0.99,
            ],
            "groundingChunkIndices": [
              0,
            ],
            "segment": {
              "endIndex": 65,
              "startIndex": 0,
              "text": "Chicago weather changes rapidly, so layers let you adjust easily.",
            },
          },
        ],
        "retrievalMetadata": {
          "webDynamicRetrievalScore": 0.96879,
        },
        "searchEntryPoint": {
          "renderedContent": "Sample rendered content for search results",
        },
        "webSearchQueries": [
          "What's the weather in Chicago this weekend?",
        ],
      }
    `);
  });

  it('should handle code execution tool calls', async () => {
    server.urls[TEST_URL_GEMINI_2_0_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  executableCode: {
                    language: 'PYTHON',
                    code: 'print(1+1)',
                  },
                },
                {
                  codeExecutionResult: {
                    outcome: 'OUTCOME_OK',
                    output: '2',
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
      },
    };

    const model = provider.languageModel('gemini-2.0-pro');
    const { content } = await model.doGenerate({
      tools: [
        {
          type: 'provider',
          id: 'google.code_execution',
          name: 'code_execution',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.tools).toEqual([{ codeExecution: {} }]);

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "input": "{"language":"PYTHON","code":"print(1+1)"}",
          "providerExecuted": true,
          "toolCallId": "test-id",
          "toolName": "code_execution",
          "type": "tool-call",
        },
        {
          "result": {
            "outcome": "OUTCOME_OK",
            "output": "2",
          },
          "toolCallId": "test-id",
          "toolName": "code_execution",
          "type": "tool-result",
        },
      ]
    `);
  });

  it('should handle code execution result with missing output field', async () => {
    server.urls[TEST_URL_GEMINI_2_0_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  executableCode: {
                    language: 'PYTHON',
                    code: "import PIL.Image\nimg = PIL.Image.open('input.png')\nimg.save('output.png')\n",
                  },
                },
                {
                  codeExecutionResult: {
                    outcome: 'OUTCOME_OK',
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
      },
    };

    const model = provider.languageModel('gemini-2.0-pro');
    const { content } = await model.doGenerate({
      tools: [
        {
          type: 'provider',
          id: 'google.code_execution',
          name: 'code_execution',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "input": "{"language":"PYTHON","code":"import PIL.Image\\nimg = PIL.Image.open('input.png')\\nimg.save('output.png')\\n"}",
          "providerExecuted": true,
          "toolCallId": "test-id",
          "toolName": "code_execution",
          "type": "tool-call",
        },
        {
          "result": {
            "outcome": "OUTCOME_OK",
            "output": "",
          },
          "toolCallId": "test-id",
          "toolName": "code_execution",
          "type": "tool-result",
        },
      ]
    `);
  });

  it('should return stop finish reason for code execution (provider-executed tool)', async () => {
    server.urls[TEST_URL_GEMINI_2_0_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  executableCode: {
                    language: 'PYTHON',
                    code: 'print(1+1)',
                  },
                },
                {
                  codeExecutionResult: {
                    outcome: 'OUTCOME_OK',
                    output: '2',
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
      },
    };

    const model = provider.languageModel('gemini-2.0-pro');
    const { finishReason } = await model.doGenerate({
      tools: [
        {
          type: 'provider',
          id: 'google.code_execution',
          name: 'code_execution',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    // Provider-executed tools should not trigger 'tool-calls' finish reason
    // since they don't require SDK iteration
    expect(finishReason).toMatchInlineSnapshot(`
      {
        "raw": "STOP",
        "unified": "stop",
      }
    `);
  });

  it('should return stop finish reason for code execution with text response (structured output scenario)', async () => {
    server.urls[TEST_URL_GEMINI_2_0_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  executableCode: {
                    language: 'PYTHON',
                    code: 'primes = [2, 3, 5, 7, 11]\nprint(sum(primes))',
                  },
                },
                {
                  codeExecutionResult: {
                    outcome: 'OUTCOME_OK',
                    output: '28',
                  },
                },
                {
                  text: '{"answer": 28, "explanation": "Sum of first 5 primes"}',
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
      },
    };

    const model = provider.languageModel('gemini-2.0-pro');
    const { finishReason, content } = await model.doGenerate({
      tools: [
        {
          type: 'provider',
          id: 'google.code_execution',
          name: 'code_execution',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    // Should return 'stop' so structured output can be parsed
    expect(finishReason).toMatchInlineSnapshot(`
      {
        "raw": "STOP",
        "unified": "stop",
      }
    `);

    // Verify text content is included
    const textPart = content.find(part => part.type === 'text');
    expect(textPart).toBeDefined();
    expect((textPart as { type: 'text'; text: string }).text).toBe(
      '{"answer": 28, "explanation": "Sum of first 5 primes"}',
    );
  });

  it('should return tool-calls finish reason when code execution is combined with function tools', async () => {
    server.urls[TEST_URL_GEMINI_2_0_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  executableCode: {
                    language: 'PYTHON',
                    code: 'print(1+1)',
                  },
                },
                {
                  codeExecutionResult: {
                    outcome: 'OUTCOME_OK',
                    output: '2',
                  },
                },
                {
                  functionCall: {
                    name: 'test-tool',
                    args: { value: 'test' },
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
      },
    };

    const model = provider.languageModel('gemini-2.0-pro');
    const { finishReason } = await model.doGenerate({
      tools: [
        {
          type: 'provider',
          id: 'google.code_execution',
          name: 'code_execution',
          args: {},
        },
        {
          type: 'function',
          name: 'test-tool',
          inputSchema: {
            type: 'object',
            properties: { value: { type: 'string' } },
          },
        },
      ],
      prompt: TEST_PROMPT,
    });

    // Should return 'tool-calls' because there's a client-executed function tool
    expect(finishReason).toMatchInlineSnapshot(`
      {
        "raw": "STOP",
        "unified": "tool-calls",
      }
    `);
  });

  it('should handle server-side toolCall and toolResponse parts (tool combination)', async () => {
    server.urls[TEST_URL_GEMINI_3_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  toolCall: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    args: { query: 'San Francisco weather' },
                    id: 'server-call-1',
                  },
                  thoughtSignature: 'sig-abc',
                },
                {
                  toolResponse: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    response: {
                      results: [{ title: 'Weather in SF' }],
                    },
                    id: 'server-call-1',
                  },
                  thoughtSignature: 'sig-def',
                },
                {
                  text: 'The weather in San Francisco is sunny.',
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30,
        },
      },
    };

    const model = provider.languageModel('gemini-3-pro-preview');
    const { content, finishReason } = await model.doGenerate({
      tools: [
        {
          type: 'provider',
          id: 'google.google_search',
          name: 'google_search',
          args: {},
        },
        {
          type: 'function',
          name: 'weather',
          inputSchema: {
            type: 'object',
            properties: { location: { type: 'string' } },
          },
        },
      ],
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "dynamic": true,
          "input": "{"query":"San Francisco weather"}",
          "providerExecuted": true,
          "providerMetadata": {
            "google": {
              "serverToolCallId": "server-call-1",
              "serverToolType": "GOOGLE_SEARCH_WEB",
              "thoughtSignature": "sig-abc",
            },
          },
          "toolCallId": "server-call-1",
          "toolName": "server:GOOGLE_SEARCH_WEB",
          "type": "tool-call",
        },
        {
          "providerMetadata": {
            "google": {
              "serverToolCallId": "server-call-1",
              "serverToolType": "GOOGLE_SEARCH_WEB",
              "thoughtSignature": "sig-def",
            },
          },
          "result": {
            "results": [
              {
                "title": "Weather in SF",
              },
            ],
          },
          "toolCallId": "server-call-1",
          "toolName": "server:GOOGLE_SEARCH_WEB",
          "type": "tool-result",
        },
        {
          "providerMetadata": undefined,
          "text": "The weather in San Francisco is sunny.",
          "type": "text",
        },
      ]
    `);

    expect(finishReason).toMatchInlineSnapshot(`
      {
        "raw": "STOP",
        "unified": "stop",
      }
    `);
  });

  it('should preserve distinct toolResponse.id for parallel server-side tool calls', async () => {
    server.urls[TEST_URL_GEMINI_3_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  toolCall: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    args: { query: 'Tokyo population' },
                    id: 'call-a1',
                  },
                  thoughtSignature: 'sig-a1',
                },
                {
                  toolCall: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    args: { query: 'Lisbon population' },
                    id: 'call-b1',
                  },
                  thoughtSignature: 'sig-b1',
                },
                {
                  toolResponse: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    response: { results: [{ title: 'Tokyo' }] },
                    id: 'call-a1',
                  },
                },
                {
                  toolResponse: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    response: { results: [{ title: 'Lisbon' }] },
                    id: 'call-b1',
                  },
                },
                {
                  toolCall: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    args: { query: 'Reykjavik population' },
                    id: 'call-a2',
                  },
                  thoughtSignature: 'sig-a2',
                },
                {
                  toolCall: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    args: { query: 'Oslo population' },
                    id: 'call-b2',
                  },
                  thoughtSignature: 'sig-b2',
                },
                {
                  toolResponse: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    response: { results: [{ title: 'Reykjavik' }] },
                    id: 'call-a2',
                  },
                },
                {
                  toolResponse: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    response: { results: [{ title: 'Oslo' }] },
                    id: 'call-b2',
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30,
        },
      },
    };

    const model = provider.languageModel('gemini-3-pro-preview');
    const { content } = await model.doGenerate({
      tools: [
        {
          type: 'provider',
          id: 'google.google_search',
          name: 'google_search',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    const toolCalls = content.filter(p => p.type === 'tool-call');
    const toolResults = content.filter(p => p.type === 'tool-result');

    expect(toolCalls.map(p => p.toolCallId)).toEqual([
      'call-a1',
      'call-b1',
      'call-a2',
      'call-b2',
    ]);
    expect(toolResults.map(p => p.toolCallId)).toEqual([
      'call-a1',
      'call-b1',
      'call-a2',
      'call-b2',
    ]);
    expect(
      toolResults.map(p => p.providerMetadata?.google?.serverToolCallId),
    ).toEqual(['call-a1', 'call-b1', 'call-a2', 'call-b2']);
  });

  it('should return stop finish reason for server tool calls (provider-executed)', async () => {
    server.urls[TEST_URL_GEMINI_3_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  toolCall: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    args: {},
                    id: 'sc-1',
                  },
                },
                {
                  toolResponse: {
                    toolType: 'GOOGLE_SEARCH_WEB',
                    response: { results: [] },
                    id: 'sc-1',
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: {
          promptTokenCount: 5,
          candidatesTokenCount: 10,
          totalTokenCount: 15,
        },
      },
    };

    const model = provider.languageModel('gemini-3-pro-preview');
    const { finishReason } = await model.doGenerate({
      tools: [
        {
          type: 'provider',
          id: 'google.google_search',
          name: 'google_search',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    expect(finishReason).toMatchInlineSnapshot(`
      {
        "raw": "STOP",
        "unified": "stop",
      }
    `);
  });

  describe('search tool selection', () => {
    const provider = createGoogle({
      apiKey: 'test-api-key',
      generateId: () => 'test-id',
    });

    it('should use googleSearch for gemini-2.0-pro', async () => {
      prepareJsonFixtureResponse('google-text', {
        url: TEST_URL_GEMINI_2_0_PRO,
      });

      const gemini2Pro = provider.languageModel('gemini-2.0-pro');
      await gemini2Pro.doGenerate({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'provider',
            id: 'google.google_search',
            name: 'google_search',
            args: {},
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        tools: [{ googleSearch: {} }],
      });
    });

    it('should use googleSearch for gemini-2.0-flash-exp', async () => {
      prepareJsonFixtureResponse('google-text', {
        url: TEST_URL_GEMINI_2_0_FLASH_EXP,
      });

      const gemini2Flash = provider.languageModel('gemini-2.0-flash-exp');
      await gemini2Flash.doGenerate({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'provider',
            id: 'google.google_search',
            name: 'google_search',
            args: {},
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        tools: [{ googleSearch: {} }],
      });
    });

    it('should warn for google search on non-gemini-2 models', async () => {
      prepareJsonFixtureResponse('google-text', {
        url: TEST_URL_GEMINI_1_0_PRO,
      });

      const geminiPro = provider.languageModel('gemini-1.0-pro');
      const result = await geminiPro.doGenerate({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'provider',
            id: 'google.google_search',
            name: 'google_search',
            args: {},
          },
        ],
      });

      expect(result.warnings).toMatchInlineSnapshot(`
        [
          {
            "details": "Google Search requires Gemini 2.0 or newer.",
            "feature": "provider-defined tool google.google_search",
            "type": "unsupported",
          },
        ]
      `);
    });

    it('should use urlContextTool for gemini-2.0-pro', async () => {
      prepareJsonFixtureResponse('google-text', {
        url: TEST_URL_GEMINI_2_0_PRO,
      });

      const gemini2Pro = provider.languageModel('gemini-2.0-pro');
      await gemini2Pro.doGenerate({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'provider',
            id: 'google.url_context',
            name: 'url_context',
            args: {},
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        tools: [{ urlContext: {} }],
      });
    });

    it('should parse urlContextMetadata when urlRetrievalStatus is omitted', async () => {
      server.urls[TEST_URL_GEMINI_2_0_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: 'Unable to retrieve the page.' }],
              },
              finishReason: 'STOP',
              urlContextMetadata: {
                urlMetadata: [
                  {
                    retrievedUrl: 'https://example.com/weather',
                  },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 5,
            totalTokenCount: 15,
          },
        },
      };

      const gemini2Pro = provider.languageModel('gemini-2.0-pro');
      const result = await gemini2Pro.doGenerate({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'provider',
            id: 'google.url_context',
            name: 'url_context',
            args: {},
          },
        ],
      });

      expect(result.content).toEqual([
        { type: 'text', text: 'Unable to retrieve the page.' },
      ]);
      expect(result.providerMetadata?.google.urlContextMetadata).toEqual({
        urlMetadata: [
          {
            retrievedUrl: 'https://example.com/weather',
          },
        ],
      });
    });
    it('should use vertexRagStore for gemini-2.0-pro', async () => {
      prepareJsonFixtureResponse('google-text', {
        url: TEST_URL_GEMINI_2_0_PRO,
      });

      const gemini2Pro = provider.languageModel('gemini-2.0-pro');
      await gemini2Pro.doGenerate({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'provider',
            id: 'google.vertex_rag_store',
            name: 'vertex_rag_store',
            args: {
              ragCorpus:
                'projects/my-project/locations/us-central1/ragCorpora/my-rag-corpus',
              topK: 5,
            },
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        tools: [
          {
            retrieval: {
              vertex_rag_store: {
                rag_resources: {
                  rag_corpus:
                    'projects/my-project/locations/us-central1/ragCorpora/my-rag-corpus',
                },
                similarity_top_k: 5,
              },
            },
          },
        ],
      });
    });
  });

  it('should extract image file outputs', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                { text: 'Here is an image:' },
                {
                  inlineData: {
                    mimeType: 'image/jpeg',
                    data: 'base64encodedimagedata',
                  },
                },
                { text: 'And another image:' },
                {
                  inlineData: {
                    mimeType: 'image/png',
                    data: 'anotherbase64encodedimagedata',
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        promptFeedback: { safetyRatings: SAFETY_RATINGS },
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30,
        },
      },
    };

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "Here is an image:",
          "type": "text",
        },
        {
          "data": {
            "data": "base64encodedimagedata",
            "type": "data",
          },
          "mediaType": "image/jpeg",
          "providerMetadata": undefined,
          "type": "file",
        },
        {
          "providerMetadata": undefined,
          "text": "And another image:",
          "type": "text",
        },
        {
          "data": {
            "data": "anotherbase64encodedimagedata",
            "type": "data",
          },
          "mediaType": "image/png",
          "providerMetadata": undefined,
          "type": "file",
        },
      ]
    `);
  });

  it('should handle responses with only images and no text', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'image/jpeg',
                    data: 'imagedata1',
                  },
                },
                {
                  inlineData: {
                    mimeType: 'image/png',
                    data: 'imagedata2',
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        promptFeedback: { safetyRatings: SAFETY_RATINGS },
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30,
        },
      },
    };

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "data": {
            "data": "imagedata1",
            "type": "data",
          },
          "mediaType": "image/jpeg",
          "providerMetadata": undefined,
          "type": "file",
        },
        {
          "data": {
            "data": "imagedata2",
            "type": "data",
          },
          "mediaType": "image/png",
          "providerMetadata": undefined,
          "type": "file",
        },
      ]
    `);
  });

  it('should preserve thought flag on file parts in providerMetadata', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'image/png',
                    data: 'thoughtimagedata',
                  },
                  thought: true,
                  thoughtSignature: 'img_sig1',
                },
                {
                  inlineData: {
                    mimeType: 'image/jpeg',
                    data: 'regularimagedata',
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30,
        },
      },
    };

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "data": {
            "data": "thoughtimagedata",
            "type": "data",
          },
          "mediaType": "image/png",
          "providerMetadata": {
            "google": {
              "thoughtSignature": "img_sig1",
            },
          },
          "type": "reasoning-file",
        },
        {
          "data": {
            "data": "regularimagedata",
            "type": "data",
          },
          "mediaType": "image/jpeg",
          "providerMetadata": undefined,
          "type": "file",
        },
      ]
    `);
  });

  it('should pass responseModalities in provider options', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          responseModalities: ['TEXT', 'IMAGE'],
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
      },
    });
  });

  it('should pass AUDIO responseModalities in provider options', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          responseModalities: ['TEXT', 'AUDIO'],
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        responseModalities: ['TEXT', 'AUDIO'],
      },
    });
  });

  it('should pass mediaResolution in provider options', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          mediaResolution: 'MEDIA_RESOLUTION_LOW',
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        mediaResolution: 'MEDIA_RESOLUTION_LOW',
      },
    });
  });

  it('should pass imageConfig.aspectRatio in provider options', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          imageConfig: {
            aspectRatio: '16:9',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        imageConfig: {
          aspectRatio: '16:9',
        },
      },
    });
  });

  it('should pass imageConfig.imageSize in provider options', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          imageConfig: {
            imageSize: '4K',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        imageConfig: {
          imageSize: '4K',
        },
      },
    });
  });

  it('should pass imageConfig.background, imageConfig.task and an 8K imageSize', async () => {
    prepareJsonFixtureResponse('google-text');

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          imageConfig: {
            imageSize: '8K',
            background: 'TRANSPARENT',
            task: 'UPSCALE',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        imageConfig: {
          imageSize: '8K',
          background: 'TRANSPARENT',
          task: 'UPSCALE',
        },
      },
    });
    expect(result.warnings).toEqual([]);
  });

  it('should pass imageConfig with both aspectRatio and imageSize', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          imageConfig: {
            aspectRatio: '16:9',
            imageSize: '2K',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        imageConfig: {
          aspectRatio: '16:9',
          imageSize: '2K',
        },
      },
    });
  });

  it('should pass imageConfig.personGeneration, imageConfig.prominentPeople and imageConfig.imageOutputOptions on Vertex', async () => {
    prepareJsonFixtureResponse('google-text');

    const vertexModel = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    const { warnings } = await vertexModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          imageConfig: {
            aspectRatio: '16:9',
            personGeneration: 'ALLOW_ADULT',
            prominentPeople: 'BLOCK_PROMINENT_PEOPLE',
            imageOutputOptions: {
              mimeType: 'image/jpeg',
              compressionQuality: 75,
            },
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        imageConfig: {
          aspectRatio: '16:9',
          personGeneration: 'ALLOW_ADULT',
          prominentPeople: 'BLOCK_PROMINENT_PEOPLE',
          imageOutputOptions: {
            mimeType: 'image/jpeg',
            compressionQuality: 75,
          },
        },
      },
    });
    expect(warnings).toEqual([]);
  });

  it('should warn and drop Vertex-only imageConfig fields on the Gemini API', async () => {
    prepareJsonFixtureResponse('google-text');

    const { warnings } = await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          imageConfig: {
            aspectRatio: '16:9',
            prominentPeople: 'BLOCK_PROMINENT_PEOPLE',
          },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.generationConfig.imageConfig).toEqual({
      aspectRatio: '16:9',
    });
    expect(warnings).toEqual([
      {
        type: 'other',
        message:
          "'imageConfig.prominentPeople' is a Vertex AI option and is " +
          'ignored with the current Google provider (google.generative-ai).',
      },
    ]);
  });

  it('should pass retrievalConfig in provider options', async () => {
    prepareJsonFixtureResponse('google-text', {
      url: TEST_URL_GEMINI_2_0_FLASH_EXP,
    });

    const gemini2Model = provider.chat('gemini-2.0-flash-exp');

    await gemini2Model.doGenerate({
      prompt: TEST_PROMPT,
      tools: [
        {
          type: 'provider',
          id: 'google.google_maps',
          name: 'google_maps',
          args: {},
        },
      ],
      providerOptions: {
        google: {
          retrievalConfig: {
            latLng: {
              latitude: 34.090199,
              longitude: -117.881081,
            },
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      tools: [{ googleMaps: {} }],
      toolConfig: {
        retrievalConfig: {
          latLng: {
            latitude: 34.090199,
            longitude: -117.881081,
          },
        },
      },
    });
  });

  it('should include non-image inlineData parts', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                { text: 'Here is content:' },
                {
                  inlineData: {
                    mimeType: 'image/jpeg',
                    data: 'validimagedata',
                  },
                },
                {
                  inlineData: {
                    mimeType: 'application/pdf',
                    data: 'pdfdata',
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        promptFeedback: { safetyRatings: SAFETY_RATINGS },
      },
    };

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "Here is content:",
          "type": "text",
        },
        {
          "data": {
            "data": "validimagedata",
            "type": "data",
          },
          "mediaType": "image/jpeg",
          "providerMetadata": undefined,
          "type": "file",
        },
        {
          "data": {
            "data": "pdfdata",
            "type": "data",
          },
          "mediaType": "application/pdf",
          "providerMetadata": undefined,
          "type": "file",
        },
      ]
    `);
  });

  it('should include audio inlineData parts', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                { text: 'Here is audio:' },
                {
                  inlineData: {
                    mimeType: 'audio/wav',
                    data: 'audiodata',
                  },
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        promptFeedback: { safetyRatings: SAFETY_RATINGS },
      },
    };

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "Here is audio:",
          "type": "text",
        },
        {
          "data": {
            "data": "audiodata",
            "type": "data",
          },
          "mediaType": "audio/wav",
          "providerMetadata": undefined,
          "type": "file",
        },
      ]
    `);
  });

  it('should correctly parse and separate reasoning parts from text output', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                { text: 'Visible text part 1. ' },
                { text: 'This is a thought process.', thought: true },
                { text: 'Visible text part 2.' },
                { text: 'Another internal thought.', thought: true },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30,
        },
      },
    };

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": undefined,
          "text": "Visible text part 1. ",
          "type": "text",
        },
        {
          "providerMetadata": undefined,
          "text": "This is a thought process.",
          "type": "reasoning",
        },
        {
          "providerMetadata": undefined,
          "text": "Visible text part 2.",
          "type": "text",
        },
        {
          "providerMetadata": undefined,
          "text": "Another internal thought.",
          "type": "reasoning",
        },
      ]
    `);
  });

  it('should correctly parse thought signatures with reasoning parts', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                { text: 'Visible text part 1. ', thoughtSignature: 'sig1' },
                {
                  text: 'This is a thought process.',
                  thought: true,
                  thoughtSignature: 'sig2',
                },
                { text: 'Visible text part 2.', thoughtSignature: 'sig3' },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30,
        },
      },
    };

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": {
            "google": {
              "thoughtSignature": "sig1",
            },
          },
          "text": "Visible text part 1. ",
          "type": "text",
        },
        {
          "providerMetadata": {
            "google": {
              "thoughtSignature": "sig2",
            },
          },
          "text": "This is a thought process.",
          "type": "reasoning",
        },
        {
          "providerMetadata": {
            "google": {
              "thoughtSignature": "sig3",
            },
          },
          "text": "Visible text part 2.",
          "type": "text",
        },
      ]
    `);
  });

  it('should correctly parse thought signatures with function calls', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  functionCall: {
                    name: 'test-tool',
                    args: { value: 'test' },
                  },
                  thoughtSignature: 'func_sig1',
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30,
        },
      },
    };

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "input": "{"value":"test"}",
          "providerMetadata": {
            "google": {
              "thoughtSignature": "func_sig1",
            },
          },
          "toolCallId": "test-id",
          "toolName": "test-tool",
          "type": "tool-call",
        },
      ]
    `);
  });

  it('should support includeThoughts with google generative ai provider', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: 'let me think about this problem',
                  thought: true,
                  thoughtSignature: 'reasoning_sig',
                },
                { text: 'the answer is 42' },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 15,
          totalTokenCount: 25,
          thoughtsTokenCount: 8,
        },
      },
    };

    const { content, usage } = await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          thinkingConfig: {
            includeThoughts: true,
            thinkingBudget: 1024,
          },
        },
      },
    });

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": {
            "google": {
              "thoughtSignature": "reasoning_sig",
            },
          },
          "text": "let me think about this problem",
          "type": "reasoning",
        },
        {
          "providerMetadata": undefined,
          "text": "the answer is 42",
          "type": "text",
        },
      ]
    `);

    expect(usage).toMatchInlineSnapshot(`
      {
        "inputTokens": {
          "cacheRead": 0,
          "cacheWrite": undefined,
          "noCache": 10,
          "total": 10,
        },
        "outputTokens": {
          "reasoning": 8,
          "text": 15,
          "total": 23,
        },
        "raw": {
          "candidatesTokenCount": 15,
          "promptTokenCount": 10,
          "thoughtsTokenCount": 8,
          "totalTokenCount": 25,
        },
      }
    `);
  });

  it('should pass thinkingLevel in provider options', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          thinkingConfig: {
            thinkingLevel: 'high',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        thinkingConfig: {
          thinkingLevel: 'high',
        },
      },
    });
  });

  it('should pass thinkingLevel "minimal" in provider options', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          thinkingConfig: {
            thinkingLevel: 'minimal',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        thinkingConfig: {
          thinkingLevel: 'minimal',
        },
      },
    });
  });

  it('should pass thinkingLevel "medium" in provider options', async () => {
    prepareJsonFixtureResponse('google-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          thinkingConfig: {
            thinkingLevel: 'medium',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      generationConfig: {
        thinkingConfig: {
          thinkingLevel: 'medium',
        },
      },
    });
  });

  describe('top-level reasoning option', () => {
    const simpleResponseBody = {
      candidates: [
        {
          content: { parts: [{ text: 'response' }], role: 'model' },
          finishReason: 'STOP',
          safetyRatings: SAFETY_RATINGS,
        },
      ],
      usageMetadata: {
        promptTokenCount: 1,
        candidatesTokenCount: 2,
        totalTokenCount: 3,
      },
    };

    describe('Gemini 4 Hydrogen', () => {
      beforeEach(() => {
        server.urls[TEST_URL_GEMINI_4_HYDROGEN].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };
      });

      it.each(['low', 'medium', 'high', 'xhigh'] as const)(
        'passes reasoning "%s" without a compatibility warning',
        async reasoning => {
          const result = await provider('gemini-4-hydrogen').doGenerate({
            prompt: TEST_PROMPT,
            reasoning,
          });

          expect(await server.calls[0].requestBodyJson).toMatchObject({
            generationConfig: {
              thinkingConfig: { thinkingLevel: reasoning },
            },
          });
          expect(result.warnings).toEqual([]);
        },
      );

      it('passes an explicit xhigh thinking level instead of portable reasoning', async () => {
        const result = await provider('gemini-4-hydrogen').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'low',
          providerOptions: {
            google: { thinkingConfig: { thinkingLevel: 'xhigh' } },
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'xhigh' },
          },
        });
        expect(result.warnings).toEqual([]);
      });

      it('leaves the thinking level unset for the API default', async () => {
        await provider('gemini-4-hydrogen').doGenerate({
          prompt: TEST_PROMPT,
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.generationConfig?.thinkingConfig).toBeUndefined();
      });
    });

    describe('Gemini 3 models (thinkingLevel)', () => {
      const gemini3Model = provider.chat('gemini-3-pro-preview');
      const gemini37FlashModel = provider.chat('gemini-3.7-flash');

      it('should map reasoning "minimal" to thinkingLevel "low"', async () => {
        server.urls[TEST_URL_GEMINI_3_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini3Model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'minimal',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'low' },
          },
        });
      });

      it('should map reasoning "low" to thinkingLevel "low"', async () => {
        server.urls[TEST_URL_GEMINI_3_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini3Model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'low',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'low' },
          },
        });
      });

      it('should map reasoning "medium" to thinkingLevel "medium"', async () => {
        server.urls[TEST_URL_GEMINI_3_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini3Model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'medium',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'medium' },
          },
        });
      });

      it('should map reasoning "high" to thinkingLevel "high"', async () => {
        server.urls[TEST_URL_GEMINI_3_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini3Model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'high' },
          },
        });
      });

      it('should map reasoning "none" to thinkingLevel "low" with compatibility warning', async () => {
        server.urls[TEST_URL_GEMINI_3_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        const { warnings } = await gemini3Model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'none',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'low' },
          },
        });
        expect(warnings).toContainEqual({
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "none" is not directly supported by this model. mapped to effort "low".',
        });
      });

      it('should coerce reasoning "xhigh" to "high" with compatibility warning', async () => {
        server.urls[TEST_URL_GEMINI_3_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        const result = await gemini3Model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'xhigh',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'high' },
          },
        });

        expect(result.warnings).toContainEqual({
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "xhigh" is not directly supported by this model. mapped to effort "high".',
        });
      });

      it('should coerce reasoning "max" to "high" with compatibility warning', async () => {
        server.urls[TEST_URL_GEMINI_3_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        const result = await gemini3Model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'max',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'high' },
          },
        });
        expect(result.warnings).toContainEqual({
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "max" is not directly supported by this model. mapped to effort "high".',
        });
      });

      it('should coerce reasoning "minimal" to thinkingLevel "low" for Gemini 3.7 Flash', async () => {
        server.urls[TEST_URL_GEMINI_3_7_FLASH].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        const result = await gemini37FlashModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'minimal',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'low' },
          },
        });

        expect(result.warnings).toContainEqual({
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "minimal" is not directly supported by this model. mapped to effort "low".',
        });
      });

      it('should coerce reasoning "none" to thinkingLevel "low" for Gemini 3.7 Flash', async () => {
        server.urls[TEST_URL_GEMINI_3_7_FLASH].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini37FlashModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'none',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'low' },
          },
        });
      });

      it.each([
        {
          modelId: 'gemini-4-hydrogen-001',
          reasoning: 'xhigh' as const,
          expectedThinkingLevel: 'xhigh',
        },
        {
          modelId: 'models/gemini-4-hydrogen-001',
          reasoning: 'xhigh' as const,
          expectedThinkingLevel: 'xhigh',
        },
        {
          modelId: 'gemini-4-hydrogen',
          reasoning: 'max' as const,
          expectedThinkingLevel: 'xhigh',
        },
        {
          modelId: 'gemini-4-hydrogen',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-4-neon',
          reasoning: 'xhigh' as const,
          expectedThinkingLevel: 'xhigh',
        },
        {
          modelId: 'gemini-4-neon',
          reasoning: 'max' as const,
          expectedThinkingLevel: 'xhigh',
        },
        {
          modelId: 'gemini-4-neon',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-4-argon',
          reasoning: 'xhigh' as const,
          expectedThinkingLevel: 'high',
        },
        {
          modelId: 'gemini-4-argon',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-4-carbon',
          reasoning: 'none' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-nano-banana-2.1',
          reasoning: 'low' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'gemini-nano-banana-3',
          reasoning: 'low' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'gemini-nano-banana-3',
          reasoning: 'none' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'gemini-nano-banana-3',
          reasoning: 'xhigh' as const,
          expectedThinkingLevel: 'high',
        },
        {
          modelId: 'gemini-3.1-flash-image-preview',
          reasoning: 'medium' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'gemini-4-carbon',
          reasoning: 'xhigh' as const,
          expectedThinkingLevel: 'high',
        },
        {
          modelId: 'gemini-4-hydrogenous',
          reasoning: 'xhigh' as const,
          expectedThinkingLevel: 'high',
        },
        {
          modelId: 'gemini-3.7-flash-preview',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-3.7-flash-preview',
          reasoning: 'none' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-flash-latest',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-flash-latest',
          reasoning: 'none' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'models/gemini-3.7-flash',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-3.8-flash',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-3.10-flash-preview',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-4.0-flash',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-3-flash-preview',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'gemini-3.6-flash',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'gemini-3.7-flash-lite',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'gemini-3.10-flash-lite-preview',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'gemini-flash-lite-latest',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'au.gemini-3.5-flash',
          reasoning: 'none' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'eu.gemini-3.5-flash',
          reasoning: 'none' as const,
          expectedThinkingLevel: 'minimal',
        },
        {
          modelId: 'us.gemini-3.1-pro',
          reasoning: 'none' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-3.5-pro',
          reasoning: 'none' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-3.5-pro',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-3.1-pro',
          reasoning: 'none' as const,
          expectedThinkingLevel: 'low',
        },
        {
          modelId: 'gemini-3.1-pro',
          reasoning: 'minimal' as const,
          expectedThinkingLevel: 'low',
        },
      ])(
        'should map reasoning "$reasoning" to thinkingLevel "$expectedThinkingLevel" for $modelId',
        async ({ modelId, reasoning, expectedThinkingLevel }) => {
          let requestBody:
            | {
                generationConfig?: {
                  thinkingConfig?: { thinkingLevel?: string };
                };
              }
            | undefined;

          const testProvider = createGoogle({
            apiKey: 'test-api-key',
            generateId: () => 'test-id',
            fetch: async (_input, init) => {
              if (typeof init?.body !== 'string') {
                throw new Error('Expected a JSON request body');
              }

              requestBody = JSON.parse(init.body);

              return new Response(JSON.stringify(simpleResponseBody), {
                status: 200,
                headers: { 'content-type': 'application/json' },
              });
            },
          });

          await testProvider.chat(modelId).doGenerate({
            prompt: TEST_PROMPT,
            reasoning,
          });

          expect(
            requestBody?.generationConfig?.thinkingConfig?.thinkingLevel,
          ).toBe(expectedThinkingLevel);
        },
      );

      it('should also detect gemini-3.1 models as Gemini 3', async () => {
        const gemini31Model = provider.chat('gemini-3.1-pro-preview');

        server.urls[TEST_URL_GEMINI_3_1_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini31Model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'medium',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'medium' },
          },
        });
      });
    });

    describe('Gemini 2.5 models (thinkingBudget)', () => {
      const gemini25ProModel = provider.chat('gemini-2.5-pro');
      const gemini25FlashLiteModel = provider.chat('gemini-2.5-flash-lite');

      it('should map reasoning "none" to the minimum thinkingBudget for Gemini 2.5 Pro', async () => {
        server.urls[TEST_URL_GEMINI_2_5_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        const { warnings } = await gemini25ProModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'none',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingBudget: 128 },
          },
        });
        expect(warnings).toContainEqual({
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "none" is not supported by this model. mapped to the minimum reasoning budget of 128 tokens.',
        });
      });

      it('should map reasoning "none" to thinkingBudget 0 for models that can disable thinking', async () => {
        server.urls[TEST_URL_GEMINI_2_5_FLASH_LITE].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini25FlashLiteModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'none',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingBudget: 0 },
          },
        });
      });

      it('should map reasoning "minimal" to ~2% of maxOutputTokens', async () => {
        server.urls[TEST_URL_GEMINI_2_5_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini25ProModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'minimal',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingBudget: Math.round(65536 * 0.02) },
          },
        });
      });

      it('should map reasoning "low" to ~10% of maxOutputTokens', async () => {
        server.urls[TEST_URL_GEMINI_2_5_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini25ProModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'low',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingBudget: Math.round(65536 * 0.1) },
          },
        });
      });

      it('should map reasoning "medium" to ~30% of maxOutputTokens', async () => {
        server.urls[TEST_URL_GEMINI_2_5_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini25ProModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'medium',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingBudget: Math.round(65536 * 0.3) },
          },
        });
      });

      it('should map reasoning "high" to ~60% of maxOutputTokens', async () => {
        server.urls[TEST_URL_GEMINI_2_5_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini25ProModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingBudget: 32768 },
          },
        });
      });

      it('should map reasoning "xhigh" to ~90% of maxOutputTokens', async () => {
        server.urls[TEST_URL_GEMINI_2_5_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini25ProModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'xhigh',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingBudget: 32768 },
          },
        });
      });

      it('should use lower maxOutputTokens for flash-lite models', async () => {
        server.urls[TEST_URL_GEMINI_2_5_FLASH_LITE].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini25FlashLiteModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'medium',
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          generationConfig: {
            thinkingConfig: { thinkingBudget: Math.round(65536 * 0.3) },
          },
        });
      });
    });

    describe('providerOptions precedence', () => {
      it('should not combine a resolved thinkingLevel with an explicit thinkingBudget', async () => {
        const gemini3Model = provider.chat('gemini-3-pro-preview');
        server.urls[TEST_URL_GEMINI_3_PRO].response = {
          type: 'json-value',
          body: simpleResponseBody,
        };

        await gemini3Model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
          providerOptions: {
            google: {
              thinkingConfig: {
                thinkingBudget: 999,
              },
            },
          },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.generationConfig.thinkingConfig).toEqual({
          thinkingBudget: 999,
        });
      });

      it('should not set thinkingConfig when neither reasoning nor providerOptions are set', async () => {
        prepareJsonFixtureResponse('google-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.generationConfig.thinkingConfig).toBeUndefined();
      });

      it('should not set thinkingConfig when reasoning is "provider-default"', async () => {
        prepareJsonFixtureResponse('google-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'provider-default',
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.generationConfig.thinkingConfig).toBeUndefined();
      });
    });
  });

  describe('providerMetadata key based on provider string', () => {
    it('should use "vertex" as providerMetadata key when provider includes "vertex"', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: { parts: [{ text: 'Hello!' }], role: 'model' },
              finishReason: 'STOP',
              safetyRatings: SAFETY_RATINGS,
              groundingMetadata: {
                webSearchQueries: ['test query'],
              },
            },
          ],
          promptFeedback: { safetyRatings: SAFETY_RATINGS },
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 2,
            totalTokenCount: 3,
          },
        },
      };

      const model = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { providerMetadata } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(providerMetadata).toHaveProperty('vertex');
      expect(providerMetadata).not.toHaveProperty('google');
      expect(providerMetadata?.vertex).toMatchObject({
        promptFeedback: expect.any(Object),
        groundingMetadata: expect.any(Object),
        safetyRatings: expect.any(Array),
      });
    });

    it('should use "google" as providerMetadata key when provider does not include "vertex"', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: { parts: [{ text: 'Hello!' }], role: 'model' },
              finishReason: 'STOP',
              safetyRatings: SAFETY_RATINGS,
              groundingMetadata: {
                webSearchQueries: ['test query'],
              },
            },
          ],
          promptFeedback: { safetyRatings: SAFETY_RATINGS },
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 2,
            totalTokenCount: 3,
          },
        },
      };

      const model = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.generative-ai',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
        //should default to 'google'
      });

      const { providerMetadata } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(providerMetadata).toHaveProperty('google');
      expect(providerMetadata).not.toHaveProperty('vertex');
      expect(providerMetadata?.google).toMatchObject({
        promptFeedback: expect.any(Object),
        groundingMetadata: expect.any(Object),
        safetyRatings: expect.any(Array),
      });
    });

    it('should use "vertex" as providerMetadata key in thoughtSignature content when provider includes "vertex"', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'thinking...',
                    thought: true,
                    thoughtSignature: 'sig123',
                  },
                  { text: 'Final answer' },
                ],
                role: 'model',
              },
              finishReason: 'STOP',
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          promptFeedback: { safetyRatings: SAFETY_RATINGS },
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 2,
            totalTokenCount: 3,
          },
        },
      };

      const model = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { content } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      const reasoningPart = content.find(part => part.type === 'reasoning');
      expect(reasoningPart?.providerMetadata).toHaveProperty('vertex');
      expect(reasoningPart?.providerMetadata).not.toHaveProperty('google');
      expect(reasoningPart?.providerMetadata?.vertex).toMatchObject({
        thoughtSignature: 'sig123',
      });
    });

    it('should use "vertex" as providerMetadata key in tool call content when provider includes "vertex"', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'json-value',
        body: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: 'test-tool',
                      args: { value: 'test' },
                    },
                    thoughtSignature: 'tool_sig',
                  },
                ],
                role: 'model',
              },
              finishReason: 'STOP',
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          promptFeedback: { safetyRatings: SAFETY_RATINGS },
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 2,
            totalTokenCount: 3,
          },
        },
      };

      const model = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { content } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      const toolCallPart = content.find(part => part.type === 'tool-call');
      expect(toolCallPart?.providerMetadata).toHaveProperty('vertex');
      expect(toolCallPart?.providerMetadata).not.toHaveProperty('google');
      expect(toolCallPart?.providerMetadata?.vertex).toMatchObject({
        thoughtSignature: 'tool_sig',
      });
    });
  });
});

describe('doStream', () => {
  const TEST_URL_GEMINI_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:streamGenerateContent';

  const TEST_URL_GEMINI_2_0_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-pro:streamGenerateContent';

  const TEST_URL_GEMINI_2_0_FLASH_EXP =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:streamGenerateContent';

  const TEST_URL_GEMINI_1_0_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.0-pro:streamGenerateContent';

  const TEST_URL_GEMINI_1_5_FLASH =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:streamGenerateContent';

  const TEST_URL_GEMINI_3_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-preview:streamGenerateContent';

  const server = createTestServer({
    [TEST_URL_GEMINI_PRO]: {},
    [TEST_URL_GEMINI_2_0_PRO]: {},
    [TEST_URL_GEMINI_2_0_FLASH_EXP]: {},
    [TEST_URL_GEMINI_1_0_PRO]: {},
    [TEST_URL_GEMINI_1_5_FLASH]: {},
    [TEST_URL_GEMINI_3_PRO]: {},
  });

  function prepareChunksFixtureResponse(
    filename: string,
    {
      headers,
      url = TEST_URL_GEMINI_PRO,
    }: {
      headers?: Record<string, string>;
      url?:
        | typeof TEST_URL_GEMINI_PRO
        | typeof TEST_URL_GEMINI_2_0_PRO
        | typeof TEST_URL_GEMINI_2_0_FLASH_EXP
        | typeof TEST_URL_GEMINI_1_0_PRO
        | typeof TEST_URL_GEMINI_1_5_FLASH;
    } = {},
  ) {
    const chunks = fs
      .readFileSync(`src/__fixtures__/${filename}.chunks.txt`, 'utf8')
      .split('\n')
      .filter(line => line.trim().length > 0)
      .map(line => `data: ${line}\n\n`);

    server.urls[url].response = {
      type: 'stream-chunks',
      headers,
      chunks,
    };
  }

  const prepareStreamResponse = ({
    content,
    headers,
    groundingMetadata,
    urlContextMetadata,
    url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:streamGenerateContent',
  }: {
    content: string[];
    headers?: Record<string, string>;
    groundingMetadata?: GoogleGroundingMetadata;
    urlContextMetadata?: GoogleUrlContextMetadata;
    url?:
      | typeof TEST_URL_GEMINI_PRO
      | typeof TEST_URL_GEMINI_2_0_PRO
      | typeof TEST_URL_GEMINI_2_0_FLASH_EXP
      | typeof TEST_URL_GEMINI_1_0_PRO
      | typeof TEST_URL_GEMINI_1_5_FLASH;
  }) => {
    server.urls[url].response = {
      headers,
      type: 'stream-chunks',
      chunks: content.map(
        (text, index) =>
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text }], role: 'model' },
                finishReason: 'STOP',
                index: 0,
                safetyRatings: SAFETY_RATINGS,
                ...(groundingMetadata && { groundingMetadata }),
                ...(urlContextMetadata && { urlContextMetadata }),
              },
            ],
            // Include usage metadata only in the last chunk
            ...(index === content.length - 1 && {
              usageMetadata: {
                promptTokenCount: 294,
                candidatesTokenCount: 233,
                totalTokenCount: 527,
              },
            }),
          })}\n\n`,
      ),
    };
  };

  it('should send videoMetadata on video file parts', async () => {
    prepareStreamResponse({ content: ['done'] });

    const videoMetadata = { startOffset: '0s', endOffset: '10.5s', fps: 0.5 };
    const result = await model.doStream({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: {
                type: 'url',
                url: new URL('https://www.youtube.com/watch?v=example'),
              },
              mediaType: 'video/mp4',
              providerOptions: { google: { videoMetadata } },
            },
          ],
        },
      ],
    });
    await convertReadableStreamToArray(result.stream);

    expect((await server.calls[0].requestBodyJson).contents).toEqual([
      {
        role: 'user',
        parts: [
          {
            fileData: {
              mimeType: 'video/mp4',
              fileUri: 'https://www.youtube.com/watch?v=example',
            },
            videoMetadata,
          },
        ],
      },
    ]);
  });

  it('should send mediaProcessing on video file parts', async () => {
    prepareStreamResponse({ content: ['done'] });

    const result = await model.doStream({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: {
                type: 'url',
                url: new URL('https://www.youtube.com/watch?v=example'),
              },
              mediaType: 'video/mp4',
              providerOptions: { google: { mediaProcessing: 'AGENTIC' } },
            },
          ],
        },
      ],
    });
    await convertReadableStreamToArray(result.stream);

    expect((await server.calls[0].requestBodyJson).contents).toEqual([
      {
        role: 'user',
        parts: [
          {
            fileData: {
              mimeType: 'video/mp4',
              fileUri: 'https://www.youtube.com/watch?v=example',
            },
            mediaProcessing: 'AGENTIC',
          },
        ],
      },
    ]);
  });

  it('should send cacheControl in stream request body when specified', async () => {
    prepareStreamResponse({ content: ['done'] });

    const result = await model.doStream({
      prompt: TEST_PROMPT,
      providerOptions: {
        google: {
          cacheControl: { mode: 'OFF' },
        },
      },
    });
    await convertReadableStreamToArray(result.stream);

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      cacheControl: { mode: 'OFF' },
    });
  });

  describe('in-stream errors', () => {
    it.each([
      {
        partialText: false,
        code: 503,
        status: 'UNAVAILABLE',
        isRetryable: true,
      },
      {
        partialText: true,
        code: 503,
        status: 'UNAVAILABLE',
        isRetryable: true,
      },
      {
        partialText: false,
        code: 400,
        status: 'INVALID_ARGUMENT',
        isRetryable: false,
      },
      {
        partialText: false,
        code: null,
        status: 'CANCELLED',
        statusCode: 499,
        isRetryable: false,
      },
      {
        partialText: false,
        code: null,
        status: 'ABORTED',
        statusCode: 409,
        isRetryable: true,
      },
      {
        partialText: false,
        code: null,
        status: 'UNAVAILABLE',
        statusCode: 503,
        isRetryable: true,
      },
      {
        partialText: true,
        code: null,
        status: 'RESOURCE_EXHAUSTED',
        statusCode: 429,
        isRetryable: true,
      },
      {
        partialText: false,
        code: null,
        status: 'DEADLINE_EXCEEDED',
        statusCode: 504,
        isRetryable: true,
      },
      {
        partialText: false,
        code: null,
        status: 'PERMISSION_DENIED',
        statusCode: 403,
        isRetryable: false,
      },
      {
        partialText: false,
        code: null,
        status: 'UNKNOWN',
        statusCode: 500,
        isRetryable: true,
      },
      {
        partialText: false,
        code: null,
        status: 'FUTURE_STATUS',
        isRetryable: false,
      },
      {
        partialText: false,
        code: 400,
        status: 'UNAVAILABLE',
        isRetryable: false,
      },
    ])(
      'should surface $status with code $code and finish with error (partial text: $partialText)',
      async ({ partialText, code, status, statusCode, isRetryable }) => {
        const error = {
          code,
          message: 'Provider error',
          status,
          details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo' }],
        };
        server.urls[TEST_URL_GEMINI_PRO].response = {
          type: 'stream-chunks',
          chunks: [
            ...(partialText
              ? [
                  {
                    candidates: [
                      { content: { parts: [{ text: 'Partial answer' }] } },
                    ],
                    usageMetadata: {
                      promptTokenCount: 10,
                      candidatesTokenCount: 2,
                      totalTokenCount: 12,
                    },
                  },
                ]
              : []),
            { error },
          ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`),
        };

        const { stream } = await model.doStream({ prompt: TEST_PROMPT });
        const events = await convertReadableStreamToArray(stream);

        expect(events.map(event => event.type)).toEqual([
          'stream-start',
          ...(partialText ? ['text-start', 'text-delta'] : []),
          'error',
          ...(partialText ? ['text-end'] : []),
          'finish',
        ]);
        const errorEvent = events.find(event => event.type === 'error');
        expect(errorEvent).toEqual({
          type: 'error',
          error: {
            message: error.message,
            type: status,
            code: code ?? undefined,
            statusCode: code ?? statusCode,
            isRetryable,
            data: error,
          },
        });
        expect(isProviderStreamError(errorEvent?.error)).toBe(true);
        expect(events.at(-1)).toMatchObject({
          type: 'finish',
          finishReason: { unified: 'error', raw: undefined },
          ...(partialText && {
            usage: {
              inputTokens: { total: 10 },
              outputTokens: { total: 2 },
            },
          }),
        });
      },
    );
  });

  describe('text', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('google-text');
    });

    it('should stream text deltas', async () => {
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
    });

    it('should include raw chunks when includeRawChunks is enabled', async () => {
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: true,
      });

      const chunks = await convertReadableStreamToArray(stream);

      expect(chunks.filter(chunk => chunk.type === 'raw')).toMatchSnapshot();
    });

    it('should not include raw chunks when includeRawChunks is false', async () => {
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      const chunks = await convertReadableStreamToArray(stream);

      expect(chunks.filter(chunk => chunk.type === 'raw')).toHaveLength(0);
    });

    it('should emit response-metadata with the provider responseId', async () => {
      // Gemini repeats `responseId` on every chunk; the provider emits a single
      // response-metadata part carrying it (see google-text.chunks.txt fixture).
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      const responseMetadata = (
        await convertReadableStreamToArray(stream)
      ).filter(chunk => chunk.type === 'response-metadata');

      expect(responseMetadata).toMatchInlineSnapshot(`
        [
          {
            "id": "bH6LaZW8Fp_3nsEPqtaSwQ4",
            "type": "response-metadata",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": undefined,
                "noCache": 9,
                "total": 9,
              },
              "outputTokens": {
                "reasoning": 185,
                "text": 5,
                "total": 190,
              },
              "raw": {
                "candidatesTokenCount": 5,
                "promptTokenCount": 9,
                "promptTokensDetails": [
                  {
                    "modality": "TEXT",
                    "tokenCount": 9,
                  },
                ],
                "thoughtsTokenCount": 185,
                "totalTokenCount": 199,
              },
            },
          },
        ]
      `);
    });

    it.each([
      undefined,
      { trafficType: 'ON_DEMAND' },
      { promptTokenCount: null },
    ])(
      'should omit provisional usage when initial token counts are unavailable (%j)',
      async usageMetadata => {
        server.urls[TEST_URL_GEMINI_PRO].response = {
          type: 'stream-chunks',
          chunks: [
            `data: ${JSON.stringify({
              candidates: [
                { content: { parts: [{ text: 'Hello' }], role: 'model' } },
              ],
              responseId: 'response-id',
              usageMetadata,
            })}\n\n`,
            `data: ${JSON.stringify({
              candidates: [
                {
                  content: { parts: [{ text: ' world' }], role: 'model' },
                  finishReason: 'STOP',
                },
              ],
              usageMetadata: {
                promptTokenCount: 9,
                candidatesTokenCount: 2,
                totalTokenCount: 11,
              },
              responseId: 'response-id',
            })}\n\n`,
          ],
        };

        const { stream } = await model.doStream({ prompt: TEST_PROMPT });
        const events = await convertReadableStreamToArray(stream);

        expect(
          events.filter(event => event.type === 'response-metadata'),
        ).toEqual([{ type: 'response-metadata', id: 'response-id' }]);
        expect(
          events.find(event => event.type === 'response-metadata'),
        ).not.toHaveProperty('usage');
      },
    );

    it('should retain known zero provisional input counts', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            responseId: 'zero-input',
            usageMetadata: {
              promptTokenCount: 0,
              candidatesTokenCount: 0,
              totalTokenCount: 0,
            },
            candidates: [
              {
                content: { parts: [{ text: 'OK' }], role: 'model' },
                finishReason: 'STOP',
              },
            ],
          })}\n\n`,
        ],
      };
      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const events = await convertReadableStreamToArray(stream);
      expect(
        events.find(event => event.type === 'response-metadata'),
      ).toMatchObject({
        usage: { inputTokens: { total: 0 }, outputTokens: { total: 0 } },
      });
    });

    it('should expose the raw response headers', async () => {
      prepareChunksFixtureResponse('google-text', {
        headers: { 'test-header': 'test-value' },
      });

      const { response } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(response?.headers).toMatchInlineSnapshot(`
        {
          "cache-control": "no-cache",
          "connection": "keep-alive",
          "content-type": "text/event-stream",
          "test-header": "test-value",
        }
      `);
    });
  });

  describe('tool-call', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('google-tool-call');
    });

    it('should stream tool call', async () => {
      const { stream } = await model.doStream({
        tools: [
          {
            type: 'function',
            name: 'weather',
            inputSchema: {
              type: 'object',
              properties: { location: { type: 'string' } },
              required: ['location'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        ],
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
    });
  });

  describe('reasoning', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('google-reasoning');
    });

    it('should stream reasoning and text parts', async () => {
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
    });
  });

  describe('reasoning-gemini3', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('google-reasoning-gemini3');
    });

    it('should stream reasoning with thoughtSignature', async () => {
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
    });
  });

  describe('tool-call-gemini3', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('google-tool-call-gemini3');
    });

    it('should stream tool call with thoughtSignature', async () => {
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
    });
  });

  describe('streaming-tool-call-arguments', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('google-stream-tool-call-arguments');
    });

    it('should stream partial function call arguments with parallel tool calls', async () => {
      const vertexModel = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { stream } = await vertexModel.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
        tools: [
          {
            type: 'function',
            name: 'getWeather',
            inputSchema: {
              type: 'object',
              properties: { location: { type: 'string' } },
              required: ['location'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        ],
      });

      expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
    });
  });

  describe('streaming-tool-call-array-arguments', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse(
        'google-stream-tool-call-array-arguments-missing-terminal-function-call',
      );
    });

    it('should finalize streamed function call arguments when the final partialArgs chunk omits willContinue', async () => {
      const vertexModel = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { stream } = await vertexModel.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
        tools: [
          {
            type: 'function',
            name: 'writeItems',
            inputSchema: {
              type: 'object',
              properties: {
                operations: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      action: { type: 'string' },
                      description: { type: 'string' },
                      itemid: { type: 'string' },
                      price: { type: 'number' },
                    },
                    required: ['action', 'description', 'itemid', 'price'],
                    additionalProperties: false,
                  },
                },
              },
              required: ['operations'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        ],
        providerOptions: {
          vertex: {
            streamFunctionCallArguments: true,
          },
        },
      });

      const events = await convertReadableStreamToArray(stream);
      const inputDeltas = events.filter(e => e.type === 'tool-input-delta');
      const toolCalls = events.filter(e => e.type === 'tool-call');
      const finish = events.find(e => e.type === 'finish');

      expect(inputDeltas.map(e => e.delta).join('')).toMatchInlineSnapshot(
        `"{"operations":[{"action":"add","description":"Fresh red apple","itemid":"apple_001","price":0.5},{"action":"add","description":"Ripe yellow banana","itemid":"banana_001","price":0.3}]}"`,
      );
      expect(toolCalls.map(c => ({ toolName: c.toolName, input: c.input })))
        .toMatchInlineSnapshot(`
        [
          {
            "input": "{"operations":[{"action":"add","description":"Fresh red apple","itemid":"apple_001","price":0.5},{"action":"add","description":"Ripe yellow banana","itemid":"banana_001","price":0.3}]}",
            "toolName": "writeItems",
          },
        ]
      `);
      expect(finish?.finishReason.unified).toBe('tool-calls');
    });
  });

  describe('streaming-tool-call-empty-container-arguments', () => {
    it('should keep empty arrays and objects in streamed function call arguments', async () => {
      const functionCallChunk = (functionCall: Record<string, unknown>) => ({
        candidates: [{ content: { role: 'model', parts: [{ functionCall }] } }],
      });

      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'stream-chunks',
        chunks: [
          functionCallChunk({ name: 't', willContinue: true }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.id', stringValue: 'x' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.emptyArr[]' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.emptyObj' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.nested.tags[]' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.zero', numberValue: 0 }],
          }),
          {
            candidates: [
              {
                content: { role: 'model', parts: [{ text: '' }] },
                finishReason: 'STOP',
              },
            ],
          },
        ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`),
      };

      const vertexModel = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { stream } = await vertexModel.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
        tools: [
          {
            type: 'function',
            name: 't',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        providerOptions: {
          vertex: {
            streamFunctionCallArguments: true,
          },
        },
      });

      const events = await convertReadableStreamToArray(stream);
      const inputDeltas = events.filter(e => e.type === 'tool-input-delta');
      const toolCalls = events.filter(e => e.type === 'tool-call');

      const expectedInput =
        '{"id":"x","emptyArr":[],"emptyObj":{},"nested":{"tags":[]},"zero":0}';
      expect(inputDeltas.map(e => e.delta).join('')).toBe(expectedInput);
      expect(toolCalls.map(c => c.input)).toEqual([expectedInput]);
    });

    it('should treat trailing {} object terminators in streamed function call arguments as end of object', async () => {
      const functionCallChunk = (functionCall: Record<string, unknown>) => ({
        candidates: [{ content: { role: 'model', parts: [{ functionCall }] } }],
      });

      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'stream-chunks',
        chunks: [
          functionCallChunk({ name: 't', willContinue: true }),
          functionCallChunk({
            partialArgs: [
              {
                jsonPath: '$.destination.to',
                stringValue: 'board',
                willContinue: true,
              },
            ],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.destination.to', stringValue: '' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.destination{}' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [
              {
                jsonPath: '$.items[0].name',
                stringValue: 'a',
                willContinue: true,
              },
            ],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.items[0].name', stringValue: '' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.items[0]{}' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.options{}' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [
              {
                jsonPath: '$.prompt',
                stringValue: 'a fox',
                willContinue: true,
              },
            ],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.prompt', stringValue: '' }],
          }),
          {
            candidates: [
              {
                content: { role: 'model', parts: [{ text: '' }] },
                finishReason: 'STOP',
              },
            ],
          },
        ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`),
      };

      const vertexModel = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { stream } = await vertexModel.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
        tools: [
          {
            type: 'function',
            name: 't',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        providerOptions: {
          vertex: {
            streamFunctionCallArguments: true,
          },
        },
      });

      const events = await convertReadableStreamToArray(stream);
      const inputDeltas = events.filter(e => e.type === 'tool-input-delta');
      const toolCalls = events.filter(e => e.type === 'tool-call');

      const expectedInput =
        '{"destination":{"to":"board"},"items":[{"name":"a"}],"options":{},"prompt":"a fox"}';
      expect(inputDeltas.map(e => e.delta).join('')).toBe(expectedInput);
      expect(toolCalls.map(c => c.input)).toEqual([expectedInput]);
    });
  });

  describe('streaming-tool-call-sparse-array-arguments', () => {
    it('should skip streamed array indexes that leave a gap', async () => {
      const functionCallChunk = (functionCall: Record<string, unknown>) => ({
        candidates: [{ content: { role: 'model', parts: [{ functionCall }] } }],
      });

      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'stream-chunks',
        chunks: [
          functionCallChunk({ name: 't', willContinue: true }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.items[0]', stringValue: 'a' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.items[20000000]', stringValue: 'b' }],
            willContinue: true,
          }),
          functionCallChunk({
            partialArgs: [{ jsonPath: '$.items[1]', stringValue: 'c' }],
          }),
          {
            candidates: [
              {
                content: { role: 'model', parts: [{ text: '' }] },
                finishReason: 'STOP',
              },
            ],
          },
        ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`),
      };

      const vertexModel = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { stream } = await vertexModel.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
        tools: [
          {
            type: 'function',
            name: 't',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        providerOptions: {
          vertex: {
            streamFunctionCallArguments: true,
          },
        },
      });

      const events = await convertReadableStreamToArray(stream);
      const input = events
        .filter(e => e.type === 'tool-input-delta')
        .map(e => e.delta)
        .join('');
      const toolCalls = events.filter(e => e.type === 'tool-call');

      const expectedInput = '{"items":["a","c"]}';
      expect(toolCalls.map(c => c.input.length)).toEqual([
        expectedInput.length,
      ]);
      expect(toolCalls.map(c => c.input)).toEqual([expectedInput]);
      expect(input).toBe(expectedInput);
    });
  });

  describe('streaming-no-args-tool-call', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('google-stream-no-args-tool-call');
    });

    it('should emit no-args function calls and preserve thoughtSignature alongside streamed-args calls', async () => {
      const vertexModel = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { stream } = await vertexModel.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
        tools: [
          {
            type: 'function',
            name: 'read_theme',
            inputSchema: {
              type: 'object',
              properties: {},
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
          {
            type: 'function',
            name: 'read_screen',
            inputSchema: {
              type: 'object',
              properties: { id: { type: 'string' } },
              required: ['id'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        ],
        providerOptions: {
          vertex: {
            streamFunctionCallArguments: true,
          },
        },
      });

      const events = await convertReadableStreamToArray(stream);

      // The fixture is a real Vertex recording where the model picked the
      // no-args `read_theme` first (carrying the response's only
      // thoughtSignature), then streamed three parallel `read_screen` calls
      // for A, B, C. Pre-fix the read_theme call and its signature were
      // dropped entirely.
      const toolCalls = events.filter(e => e.type === 'tool-call');
      expect(
        toolCalls.map(c => ({ toolName: c.toolName, input: c.input })),
      ).toEqual([
        { toolName: 'read_theme', input: '{}' },
        { toolName: 'read_screen', input: '{"id":"A"}' },
        { toolName: 'read_screen', input: '{"id":"B"}' },
        { toolName: 'read_screen', input: '{"id":"C"}' },
      ]);

      const readThemeCall = toolCalls.find(c => c.toolName === 'read_theme')!;
      const signature =
        readThemeCall.providerMetadata?.vertex?.thoughtSignature;
      expect(typeof signature).toBe('string');
      expect((signature as string).length).toBeGreaterThan(100);
      expect(
        readThemeCall.providerMetadata?.googleVertex?.thoughtSignature,
      ).toBe(signature);

      // The no-args call must emit start/end framing too, so the signature
      // is exposed at every stage downstream consumers might inspect.
      const toolInputStarts = events.filter(e => e.type === 'tool-input-start');
      const noArgsStart = toolInputStarts.find(
        e => e.toolName === 'read_theme',
      );
      expect(noArgsStart?.providerMetadata?.vertex?.thoughtSignature).toBe(
        signature,
      );

      const toolInputEnds = events.filter(e => e.type === 'tool-input-end');
      const noArgsEnd = toolInputEnds.find(
        e => e.providerMetadata?.vertex?.thoughtSignature === signature,
      );
      expect(noArgsEnd).toBeDefined();

      // The no-args branch must not emit any tool-input-delta events.
      const deltas = events.filter(e => e.type === 'tool-input-delta');
      expect(
        deltas.every(
          e => e.providerMetadata?.vertex?.thoughtSignature !== signature,
        ),
      ).toBe(true);
    });
  });

  describe('streaming-tool-call-arguments-nested', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse(
        'google-vertex-stream-tool-call-arguments-nested.1',
      );
    });

    it('should stream nested partial function call arguments into proper nested JSON', async () => {
      const vertexModel = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { stream } = await vertexModel.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
        tools: [
          {
            type: 'function',
            name: 'cookRecipe',
            inputSchema: {
              type: 'object',
              properties: {
                recipe: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    ingredients: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          name: { type: 'string' },
                          amount: { type: 'string' },
                        },
                      },
                    },
                    steps: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
        ],
      });

      expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
    });
  });

  it('should preserve File Search custom metadata in provider metadata on finish', async () => {
    prepareStreamResponse({
      content: ['test'],
      groundingMetadata: FILE_SEARCH_GROUNDING_METADATA,
    });

    const { stream } = await model.doStream({ prompt: TEST_PROMPT });
    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(finishEvent?.providerMetadata?.google.groundingMetadata).toEqual(
      FILE_SEARCH_GROUNDING_METADATA,
    );
  });

  it('should expose grounding metadata in provider metadata on finish', async () => {
    prepareStreamResponse({
      content: ['test'],
      groundingMetadata: {
        webSearchQueries: ["What's the weather in Chicago this weekend?"],
        searchEntryPoint: {
          renderedContent: 'Sample rendered content for search results',
        },
        groundingChunks: [
          {
            web: {
              uri: 'https://example.com/weather',
              title: 'Chicago Weather Forecast',
            },
          },
        ],
        groundingSupports: [
          {
            segment: {
              startIndex: 0,
              endIndex: 65,
              text: 'Chicago weather changes rapidly, so layers let you adjust easily.',
            },
            groundingChunkIndices: [0],
            confidenceScores: [0.99],
          },
        ],
        retrievalMetadata: {
          webDynamicRetrievalScore: 0.96879,
        },
      },
    });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.groundingMetadata,
    ).toMatchInlineSnapshot(`
      {
        "groundingChunks": [
          {
            "web": {
              "title": "Chicago Weather Forecast",
              "uri": "https://example.com/weather",
            },
          },
        ],
        "groundingSupports": [
          {
            "confidenceScores": [
              0.99,
            ],
            "groundingChunkIndices": [
              0,
            ],
            "segment": {
              "endIndex": 65,
              "startIndex": 0,
              "text": "Chicago weather changes rapidly, so layers let you adjust easily.",
            },
          },
        ],
        "retrievalMetadata": {
          "webDynamicRetrievalScore": 0.96879,
        },
        "searchEntryPoint": {
          "renderedContent": "Sample rendered content for search results",
        },
        "webSearchQueries": [
          "What's the weather in Chicago this weekend?",
        ],
      }
    `);
  });

  it('should preserve grounding metadata when it arrives before the finishReason chunk', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'hello' }], role: 'model' },
              index: 0,
              groundingMetadata: {
                webSearchQueries: ['super bowl 2026 halftime show'],
                groundingChunks: [
                  {
                    web: {
                      uri: 'https://example.com/superbowl',
                      title: 'Super Bowl 2026',
                    },
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: ' world' }], role: 'model' },
              finishReason: 'STOP',
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: 38,
            candidatesTokenCount: 1335,
            totalTokenCount: 1890,
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.groundingMetadata,
    ).toEqual({
      webSearchQueries: ['super bowl 2026 halftime show'],
      groundingChunks: [
        {
          web: {
            uri: 'https://example.com/superbowl',
            title: 'Super Bowl 2026',
          },
        },
      ],
    });

    expect(events.filter(e => e.type === 'source')).toHaveLength(1);
  });

  it('should preserve url context metadata when it arrives before the finishReason chunk', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'hello' }], role: 'model' },
              index: 0,
              urlContextMetadata: {
                urlMetadata: [
                  {
                    retrievedUrl: 'https://example.com/page',
                    urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS',
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: ' world' }], role: 'model' },
              finishReason: 'STOP',
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 5,
            totalTokenCount: 15,
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.urlContextMetadata,
    ).toEqual({
      urlMetadata: [
        {
          retrievedUrl: 'https://example.com/page',
          urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS',
        },
      ],
    });
  });

  it('should expose url context metadata in provider metadata on finish', async () => {
    prepareStreamResponse({
      content: ['test'],
      urlContextMetadata: {
        urlMetadata: [
          {
            retrievedUrl: 'https://example.com/weather',
            urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS',
          },
        ],
      },
    });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.urlContextMetadata,
    ).toMatchInlineSnapshot(`
      {
        "urlMetadata": [
          {
            "retrievedUrl": "https://example.com/weather",
            "urlRetrievalStatus": "URL_RETRIEVAL_STATUS_SUCCESS",
          },
        ],
      }
    `);
  });

  it('should expose url context metadata when urlRetrievalStatus is omitted', async () => {
    prepareStreamResponse({
      content: ['test'],
      urlContextMetadata: {
        urlMetadata: [
          {
            retrievedUrl: 'https://example.com/weather',
          },
        ],
      },
    });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.urlContextMetadata,
    ).toEqual({
      urlMetadata: [
        {
          retrievedUrl: 'https://example.com/weather',
        },
      ],
    });
  });

  it('should expose safety ratings in provider metadata on finish', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: {"candidates": [{"content": {"parts": [{"text": "test"}],"role": "model"},` +
          `"finishReason": "STOP","index": 0,"safetyRatings": [` +
          `{"category": "HARM_CATEGORY_DANGEROUS_CONTENT","probability": "NEGLIGIBLE",` +
          `"probabilityScore": 0.1,"severity": "LOW","severityScore": 0.2,"blocked": false}]}]}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.safetyRatings,
    ).toMatchInlineSnapshot(`
      [
        {
          "blocked": false,
          "category": "HARM_CATEGORY_DANGEROUS_CONTENT",
          "probability": "NEGLIGIBLE",
          "probabilityScore": 0.1,
          "severity": "LOW",
          "severityScore": 0.2,
        },
      ]
    `);
  });

  it('should expose PromptFeedback in provider metadata on finish', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: {"candidates": [{"content": {"parts": [{"text": "No"}],"role": "model"},` +
          `"finishReason": "PROHIBITED_CONTENT","index": 0}],` +
          `"promptFeedback": {"blockReason": "PROHIBITED_CONTENT","safetyRatings": [` +
          `{"category": "HARM_CATEGORY_SEXUALLY_EXPLICIT","probability": "NEGLIGIBLE"},` +
          `{"category": "HARM_CATEGORY_HATE_SPEECH","probability": "NEGLIGIBLE"},` +
          `{"category": "HARM_CATEGORY_HARASSMENT","probability": "NEGLIGIBLE"},` +
          `{"category": "HARM_CATEGORY_DANGEROUS_CONTENT","probability": "NEGLIGIBLE"}]}}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.promptFeedback,
    ).toMatchInlineSnapshot(`
      {
        "blockReason": "PROHIBITED_CONTENT",
        "safetyRatings": [
          {
            "category": "HARM_CATEGORY_SEXUALLY_EXPLICIT",
            "probability": "NEGLIGIBLE",
          },
          {
            "category": "HARM_CATEGORY_HATE_SPEECH",
            "probability": "NEGLIGIBLE",
          },
          {
            "category": "HARM_CATEGORY_HARASSMENT",
            "probability": "NEGLIGIBLE",
          },
          {
            "category": "HARM_CATEGORY_DANGEROUS_CONTENT",
            "probability": "NEGLIGIBLE",
          },
        ],
      }
    `);
  });

  it('should surface streamed prompt-level blocks without candidates', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          promptFeedback: {
            blockReason: 'PROHIBITED_CONTENT',
          },
          usageMetadata: {
            promptTokenCount: 9,
            totalTokenCount: 9,
            serviceTier: 'standard',
          },
          responseId: 'blocked-response-id',
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);

    expect(events).toContainEqual({
      type: 'response-metadata',
      id: 'blocked-response-id',
      usage: {
        inputTokens: {
          total: 9,
          noCache: 9,
          cacheRead: 0,
          cacheWrite: undefined,
        },
        outputTokens: { total: 0, text: 0, reasoning: 0 },
        raw: {
          promptTokenCount: 9,
          totalTokenCount: 9,
          serviceTier: 'standard',
        },
      },
    });
    expect(events.find(event => event.type === 'finish')).toMatchObject({
      type: 'finish',
      finishReason: {
        unified: 'content-filter',
        raw: 'PROHIBITED_CONTENT',
      },
      providerMetadata: {
        google: {
          promptFeedback: {
            blockReason: 'PROHIBITED_CONTENT',
          },
          groundingMetadata: null,
          urlContextMetadata: null,
          safetyRatings: null,
          usageMetadata: {
            promptTokenCount: 9,
            totalTokenCount: 9,
            serviceTier: 'standard',
          },
          finishMessage: null,
          serviceTier: 'standard',
        },
      },
    });
  });

  it('should include the streamed prompt block reason message in provider metadata', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          promptFeedback: {
            blockReason: 'PROHIBITED_CONTENT',
            blockReasonMessage:
              'The prompt is blocked due to prohibited contents',
          },
          usageMetadata: {
            promptTokenCount: 9,
            totalTokenCount: 9,
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.promptFeedback,
    ).toEqual({
      blockReason: 'PROHIBITED_CONTENT',
      blockReasonMessage: 'The prompt is blocked due to prohibited contents',
    });
  });

  it.each(['', 'BLOCK_REASON_UNSPECIFIED', 'BLOCKED_REASON_UNSPECIFIED'])(
    'should not classify the default prompt block reason %j as a content filter',
    async blockReason => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            candidates: [],
            promptFeedback: { blockReason },
            usageMetadata: {
              promptTokenCount: 9,
              totalTokenCount: 9,
            },
          })}\n\n`,
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const finishEvent = (await convertReadableStreamToArray(stream)).find(
        event => event.type === 'finish',
      );

      expect(finishEvent?.finishReason).toEqual({
        unified: 'interrupted',
        raw: undefined,
      });
    },
  );

  it('should preserve prompt feedback and trailing usage from separate chunks', async () => {
    const promptFeedback = {
      blockReason: 'BLOCK_REASON_UNSPECIFIED',
      safetyRatings: [],
    };
    const usageMetadata = {
      promptTokenCount: 10,
      candidatesTokenCount: 3,
      totalTokenCount: 13,
    };

    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({ promptFeedback })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: 'Fixture text.' }],
              },
              finishReason: 'STOP',
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({ usageMetadata })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const finishEvent = (await convertReadableStreamToArray(stream)).find(
      event => event.type === 'finish',
    );

    expect(finishEvent).toMatchObject({
      type: 'finish',
      finishReason: {
        unified: 'stop',
        raw: 'STOP',
      },
      usage: {
        outputTokens: {
          total: 3,
        },
      },
      providerMetadata: {
        google: {
          promptFeedback,
          usageMetadata,
        },
      },
    });
  });

  it('should keep a confirmed prompt block terminal across later chunks', async () => {
    const usageMetadata = {
      promptTokenCount: 10,
      candidatesTokenCount: 0,
      totalTokenCount: 10,
    };

    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          promptFeedback: { blockReason: 'SAFETY' },
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: 'Fixture text.' }],
              },
              finishReason: 'STOP',
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          promptFeedback: {
            blockReason: 'BLOCK_REASON_UNSPECIFIED',
          },
          usageMetadata,
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);

    expect(events.filter(event => event.type === 'text-delta')).toEqual([]);
    expect(events.find(event => event.type === 'finish')).toMatchObject({
      type: 'finish',
      finishReason: {
        unified: 'content-filter',
        raw: 'SAFETY',
      },
      providerMetadata: {
        google: {
          promptFeedback: { blockReason: 'SAFETY' },
          usageMetadata,
        },
      },
    });
  });

  it('should expose finishMessage in provider metadata on finish', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {},
              finishReason: 'MALFORMED_FUNCTION_CALL',
              finishMessage:
                "Malformed function call: print(default_api.create(name='test'))",
            },
          ],
          usageMetadata: {
            promptTokenCount: 130,
            totalTokenCount: 130,
            promptTokensDetails: [{ modality: 'TEXT', tokenCount: 130 }],
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.finishMessage,
    ).toBe("Malformed function call: print(default_api.create(name='test'))");
  });

  it('should expose null finishMessage in provider metadata on finish when not present', async () => {
    prepareStreamResponse({ content: ['test'] });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.finishMessage,
    ).toBeNull();
  });

  it('should read serviceTier from chunk usageMetadata', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      headers: { 'x-gemini-service-tier': 'standard' },
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Blue' }], role: 'model' },
              finishReason: 'STOP',
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 1,
            totalTokenCount: 11,
            serviceTier: 'priority',
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.serviceTier,
    ).toBe('priority');
  });

  it.each(['flex', 'priority'])(
    'should read serviceTier %s from the stream response header when absent from usageMetadata',
    async serviceTier => {
      prepareStreamResponse({
        content: ['test'],
        headers: { 'x-gemini-service-tier': serviceTier },
      });

      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const events = await convertReadableStreamToArray(stream);
      const finishEvent = events.find(event => event.type === 'finish');

      expect(
        finishEvent?.type === 'finish' &&
          finishEvent.providerMetadata?.google.serviceTier,
      ).toBe(serviceTier);
    },
  );

  it('should expose the continuationToken from the final chunk on finish', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Partial' }], role: 'model' },
              index: 0,
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: '' }], role: 'model' },
              finishReason: 'MAX_TOKENS',
              index: 0,
              continuationToken: 'token-3',
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 300,
            totalTokenCount: 310,
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      providerOptions: { google: { continuationToken: 'token-prev' } },
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(finishEvent?.type === 'finish' && finishEvent.finishReason).toEqual({
      unified: 'length',
      raw: 'MAX_TOKENS',
    });
    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.continuationToken,
    ).toBe('token-3');

    const body = (await server.calls[0].requestBodyJson) as Record<
      string,
      unknown
    >;
    expect(body.continuationToken).toBe('token-prev');
  });

  it('should not expose continuationToken on finish when absent', async () => {
    prepareStreamResponse({ content: ['Hello'] });

    const { stream } = await model.doStream({ prompt: TEST_PROMPT });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' && finishEvent.providerMetadata?.google,
    ).not.toHaveProperty('continuationToken');
  });

  it.each([false, true])(
    'preserves grounding per streamed request (terminal grounding: %s)',
    async terminalGrounding => {
      const [first, last] = readContinuationGroundingResponses();
      if (terminalGrounding) {
        last.candidates[0].groundingMetadata =
          first.candidates[0].groundingMetadata;
      }
      server.urls[TEST_URL_GEMINI_PRO].response = [first, last].map(body => ({
        type: 'stream-chunks',
        chunks: [`data: ${JSON.stringify(body)}\n\n`],
      }));

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        maxOutputTokens: 33_280,
      });
      const events = await convertReadableStreamToArray(stream);
      const finish = events.find(event => event.type === 'finish');

      expect(server.calls).toHaveLength(2);
      expect(
        finish?.providerMetadata?.google.groundingMetadataPerRequest,
      ).toEqual([
        first.candidates[0].groundingMetadata,
        last.candidates[0].groundingMetadata ?? null,
      ]);
      expect(finish?.usage.inputTokens.total).toBe(33_246);
      expect(finish?.usage.outputTokens.total).toBe(33_306);
    },
  );

  it.each([
    [undefined, 'interrupted'],
    ['STOP', 'stop'],
    ['MAX_TOKENS', 'length'],
    ['SAFETY', 'content-filter'],
    ['unknown_reason', 'other'],
  ] as const)(
    'maps a stream ending with finishReason %j to %s',
    async (raw, unified) => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { role: 'model', parts: [{ text: 'Partial answer' }] },
                index: 0,
                finishReason: raw,
              },
            ],
          })}\n\n`,
        ],
      };
      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const parts = await convertReadableStreamToArray(stream);
      expect(parts).toContainEqual(
        expect.objectContaining({
          type: 'text-delta',
          delta: 'Partial answer',
        }),
      );
      expect(parts.filter(part => part.type === 'error')).toEqual([]);
      expect(parts.filter(part => part.type === 'finish')).toEqual([
        expect.objectContaining({ finishReason: { unified, raw } }),
      ]);
    },
  );

  it('reports interruption when an automatically continued stream ends without a finish reason', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = [
      {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Hello' }] }, finishReason: 'CONTINUATION', continuationToken: 'token-1' }] })}\n\n`,
        ],
      },
      {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: ', partial' }] } }] })}\n\n`,
        ],
      },
    ];
    const { stream } = await model.doStream({ prompt: TEST_PROMPT });
    const parts = await convertReadableStreamToArray(stream);
    expect(server.calls).toHaveLength(2);
    expect(
      parts.filter(part => part.type === 'text-delta').map(part => part.delta),
    ).toEqual(['Hello', ', partial']);
    expect(parts.filter(part => part.type === 'error')).toEqual([]);
    expect(parts.filter(part => part.type === 'finish')).toEqual([
      expect.objectContaining({
        finishReason: { unified: 'interrupted', raw: undefined },
      }),
    ]);
  });

  it.each(['empty', 'partial', 'complete', 'request-error'] as const)(
    'tracks a %s continuation in stream order under backpressure',
    async ending => {
      const firstChunk = {
        candidates: [
          {
            content: { parts: [{ text: 'Hello' }] },
            finishReason: 'CONTINUATION',
            continuationToken: 'token-1',
          },
        ],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      };
      const continuedChunks =
        ending === 'empty' || ending === 'request-error'
          ? []
          : [
              {
                candidates: [
                  {
                    content: { parts: [{ text: ', world' }] },
                    ...(ending === 'complete' ? { finishReason: 'STOP' } : {}),
                  },
                ],
                usageMetadata: {
                  promptTokenCount: 20,
                  candidatesTokenCount: 2,
                },
              },
            ];
      server.urls[TEST_URL_GEMINI_PRO].response = [
        {
          type: 'stream-chunks',
          chunks: [`data: ${JSON.stringify(firstChunk)}\n\n`],
        },
        ending === 'request-error'
          ? {
              type: 'error',
              status: 400,
              body: JSON.stringify({
                error: { code: 400, message: 'Invalid continuation token' },
              }),
            }
          : {
              type: 'stream-chunks',
              chunks: continuedChunks.map(
                chunk => `data: ${JSON.stringify(chunk)}\n\n`,
              ),
            },
      ];

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: true,
      });

      // Leave output unread until the continuation starts. The first response's
      // CONTINUATION chunk is still buffered ahead of the new response.
      await vi.waitFor(() => expect(server.calls).toHaveLength(2));

      const parts = await convertReadableStreamToArray(stream);
      expect(
        parts
          .filter(part => part.type === 'text-delta')
          .map(part => part.delta),
      ).toEqual(continuedChunks.length > 0 ? ['Hello', ', world'] : ['Hello']);
      expect(parts.filter(part => part.type === 'error')).toHaveLength(
        ending === 'request-error' ? 1 : 0,
      );
      expect(
        parts
          .filter(part => part.type === 'raw' && part.rawValue != null)
          .map(part => part.type === 'raw' && part.rawValue),
      ).toEqual([firstChunk, ...continuedChunks]);
      const finish = parts.find(part => part.type === 'finish');
      expect(finish?.finishReason).toEqual(
        ending === 'complete'
          ? { unified: 'stop', raw: 'STOP' }
          : ending === 'request-error'
            ? { unified: 'length', raw: 'CONTINUATION' }
            : { unified: 'interrupted', raw: undefined },
      );
      expect(finish?.usage.inputTokens.total).toBe(
        continuedChunks.length > 0 ? 30 : 10,
      );
      expect(finish?.usage.outputTokens.total).toBe(
        continuedChunks.length > 0 ? 7 : 5,
      );
      if (ending === 'request-error') {
        expect(finish?.providerMetadata?.google.continuationToken).toBe(
          'token-1',
        );
      }
    },
  );

  it('should continue the stream automatically on CONTINUATION', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = [
      {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            responseId: 'initial-response',
            usageMetadata: {
              promptTokenCount: 10,
              candidatesTokenCount: 1,
              totalTokenCount: 11,
            },
            candidates: [
              {
                content: { parts: [{ text: 'Hello' }], role: 'model' },
                index: 0,
              },
            ],
          })}\n\n`,
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: '' }], role: 'model' },
                index: 0,
                continuationToken: 'checkpoint-1',
              },
            ],
          })}\n\n`,
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: '' }], role: 'model' },
                finishReason: 'CONTINUATION',
                index: 0,
                continuationToken: 'token-1',
              },
            ],
            usageMetadata: {
              promptTokenCount: 10,
              candidatesTokenCount: 5,
              thoughtsTokenCount: 20,
              totalTokenCount: 35,
            },
          })}\n\n`,
        ],
      },
      {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: ', world' }], role: 'model' },
                finishReason: 'STOP',
                index: 0,
              },
            ],
            usageMetadata: {
              promptTokenCount: 35,
              candidatesTokenCount: 7,
              totalTokenCount: 42,
            },
          })}\n\n`,
        ],
      },
    ];

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      maxOutputTokens: 100_000,
    });

    const events = await convertReadableStreamToArray(stream);

    const metadata = events.filter(event => event.type === 'response-metadata');
    expect(metadata).toHaveLength(1);
    expect(metadata[0]).toMatchObject({
      id: 'initial-response',
      usage: { inputTokens: { total: 10 }, outputTokens: { total: 1 } },
    });
    expect(server.calls.length).toBe(2);
    const firstBody = (await server.calls[0].requestBodyJson) as Record<
      string,
      unknown
    >;
    expect(await server.calls[1].requestBodyJson).toEqual({
      ...firstBody,
      continuationToken: 'token-1',
    });

    expect(
      events
        .filter(event => event.type === 'text-delta')
        .map(event => event.delta),
    ).toEqual(['Hello', ', world']);
    expect(events.filter(event => event.type === 'text-start')).toHaveLength(1);

    const finishEvent = events.find(event => event.type === 'finish');
    expect(finishEvent?.type === 'finish' && finishEvent.finishReason).toEqual({
      unified: 'stop',
      raw: 'STOP',
    });
    expect(
      finishEvent?.type === 'finish' && finishEvent.usage.inputTokens.total,
    ).toBe(45);
    expect(
      finishEvent?.type === 'finish' && finishEvent.usage.outputTokens.total,
    ).toBe(32);
    expect(
      finishEvent?.type === 'finish' && finishEvent.providerMetadata?.google,
    ).toMatchObject({ initialPromptTokenCount: 10 });
    expect(
      finishEvent?.type === 'finish' && finishEvent.providerMetadata?.google,
    ).not.toHaveProperty('continuationToken');
  });

  it('should not expose checkpoint tokens or initialPromptTokenCount on a stream that finishes in one request', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Hello' }], role: 'model' },
              index: 0,
              continuationToken: 'checkpoint-1',
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: ', world' }], role: 'model' },
              finishReason: 'STOP',
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 40_000,
            totalTokenCount: 40_010,
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({ prompt: TEST_PROMPT });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');
    const metadata =
      finishEvent?.type === 'finish' && finishEvent.providerMetadata?.google;

    expect(metadata).not.toHaveProperty('continuationToken');
    expect(metadata).not.toHaveProperty('initialPromptTokenCount');
  });

  it('should finish with the last continuation token when continuing the stream fails', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = [
      {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: 'Hello' }], role: 'model' },
                finishReason: 'CONTINUATION',
                index: 0,
                continuationToken: 'token-1',
              },
            ],
          })}\n\n`,
        ],
      },
      {
        type: 'error',
        status: 400,
        body: JSON.stringify({
          error: {
            code: 400,
            message: 'Invalid continuation token',
            status: 'INVALID_ARGUMENT',
          },
        }),
      },
    ];

    const { stream } = await model.doStream({ prompt: TEST_PROMPT });

    const events = await convertReadableStreamToArray(stream);

    expect(events.some(event => event.type === 'error')).toBe(true);
    const finishEvent = events.find(event => event.type === 'finish');
    expect(finishEvent?.type === 'finish' && finishEvent.finishReason).toEqual({
      unified: 'length',
      raw: 'CONTINUATION',
    });
    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.continuationToken,
    ).toBe('token-1');
  });

  it('should preserve the final complete raw usage metadata', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Blue' }], role: 'model' },
            },
          ],
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 1,
            totalTokenCount: 2,
          },
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: '.' }], role: 'model' },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: COMPLETE_USAGE_METADATA,
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const finishEvent = (await convertReadableStreamToArray(stream)).find(
      event => event.type === 'finish',
    );

    expect(finishEvent?.usage).toEqual({
      inputTokens: {
        total: 77,
        noCache: 73,
        cacheRead: 4,
        cacheWrite: undefined,
      },
      outputTokens: {
        total: 160,
        text: 71,
        reasoning: 89,
      },
      raw: COMPLETE_USAGE_METADATA,
    });
  });

  it('should expose null serviceTier in provider metadata on finish when not present', async () => {
    prepareStreamResponse({ content: ['test'] });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(
      finishEvent?.type === 'finish' &&
        finishEvent.providerMetadata?.google.serviceTier,
    ).toBeNull();
  });

  it('should stream code execution tool calls and results', async () => {
    server.urls[TEST_URL_GEMINI_2_0_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    executableCode: {
                      language: 'PYTHON',
                      code: 'print("hello")',
                    },
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    codeExecutionResult: {
                      outcome: 'OUTCOME_OK',
                      output: 'hello\n',
                    },
                  },
                ],
              },
              finishReason: 'STOP',
            },
          ],
        })}\n\n`,
      ],
    };

    const model = provider.languageModel('gemini-2.0-pro');
    const { stream } = await model.doStream({
      tools: [
        {
          type: 'provider',
          id: 'google.code_execution',
          name: 'code_execution',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);

    const toolEvents = events.filter(
      e => e.type === 'tool-call' || e.type === 'tool-result',
    );

    expect(toolEvents).toMatchInlineSnapshot(`
      [
        {
          "input": "{"language":"PYTHON","code":"print(\\"hello\\")"}",
          "providerExecuted": true,
          "toolCallId": "test-id",
          "toolName": "code_execution",
          "type": "tool-call",
        },
        {
          "result": {
            "outcome": "OUTCOME_OK",
            "output": "hello
      ",
          },
          "toolCallId": "test-id",
          "toolName": "code_execution",
          "type": "tool-result",
        },
      ]
    `);
  });

  it('should stream code execution result with missing output field', async () => {
    server.urls[TEST_URL_GEMINI_2_0_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    executableCode: {
                      language: 'PYTHON',
                      code: "img = PIL.Image.open('input.png')\nimg.save('output.png')\n",
                    },
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    codeExecutionResult: {
                      outcome: 'OUTCOME_OK',
                    },
                  },
                ],
              },
              finishReason: 'STOP',
            },
          ],
        })}\n\n`,
      ],
    };

    const model = provider.languageModel('gemini-2.0-pro');
    const { stream } = await model.doStream({
      tools: [
        {
          type: 'provider',
          id: 'google.code_execution',
          name: 'code_execution',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);

    const toolEvents = events.filter(
      e => e.type === 'tool-call' || e.type === 'tool-result',
    );

    expect(toolEvents).toMatchInlineSnapshot(`
      [
        {
          "input": "{"language":"PYTHON","code":"img = PIL.Image.open('input.png')\\nimg.save('output.png')\\n"}",
          "providerExecuted": true,
          "toolCallId": "test-id",
          "toolName": "code_execution",
          "type": "tool-call",
        },
        {
          "result": {
            "outcome": "OUTCOME_OK",
            "output": "",
          },
          "toolCallId": "test-id",
          "toolName": "code_execution",
          "type": "tool-result",
        },
      ]
    `);
  });

  it('should return stop finish reason for streamed code execution (provider-executed tool)', async () => {
    server.urls[TEST_URL_GEMINI_2_0_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    executableCode: {
                      language: 'PYTHON',
                      code: 'print("hello")',
                    },
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    codeExecutionResult: {
                      outcome: 'OUTCOME_OK',
                      output: 'hello\n',
                    },
                  },
                  {
                    text: '{"result": "hello"}',
                  },
                ],
              },
              finishReason: 'STOP',
            },
          ],
        })}\n\n`,
      ],
    };

    const model = provider.languageModel('gemini-2.0-pro');
    const { stream } = await model.doStream({
      tools: [
        {
          type: 'provider',
          id: 'google.code_execution',
          name: 'code_execution',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);

    const finishEvent = events.find(e => e.type === 'finish');

    // Provider-executed tools should not trigger 'tool-calls' finish reason
    // since they don't require SDK iteration - allows structured output to work
    expect(finishEvent).toMatchObject({
      type: 'finish',
      finishReason: {
        raw: 'STOP',
        unified: 'stop',
      },
    });
  });

  it('should stream server-side toolCall and toolResponse parts (tool combination)', async () => {
    server.urls[TEST_URL_GEMINI_3_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    toolCall: {
                      toolType: 'GOOGLE_SEARCH_WEB',
                      args: { query: 'SF weather' },
                      id: 'sc-1',
                    },
                    thoughtSignature: 'sig-1',
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    toolResponse: {
                      toolType: 'GOOGLE_SEARCH_WEB',
                      response: { results: [{ title: 'Weather' }] },
                      id: 'sc-1',
                    },
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'It is sunny.' }],
              },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 20,
            totalTokenCount: 30,
          },
        })}\n\n`,
      ],
    };

    const model = provider.languageModel('gemini-3-pro-preview');
    const { stream } = await model.doStream({
      tools: [
        {
          type: 'provider',
          id: 'google.google_search',
          name: 'google_search',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);

    const toolEvents = events.filter(
      e => e.type === 'tool-call' || e.type === 'tool-result',
    );

    expect(toolEvents).toMatchInlineSnapshot(`
      [
        {
          "dynamic": true,
          "input": "{"query":"SF weather"}",
          "providerExecuted": true,
          "providerMetadata": {
            "google": {
              "serverToolCallId": "sc-1",
              "serverToolType": "GOOGLE_SEARCH_WEB",
              "thoughtSignature": "sig-1",
            },
          },
          "toolCallId": "sc-1",
          "toolName": "server:GOOGLE_SEARCH_WEB",
          "type": "tool-call",
        },
        {
          "providerMetadata": {
            "google": {
              "serverToolCallId": "sc-1",
              "serverToolType": "GOOGLE_SEARCH_WEB",
            },
          },
          "result": {
            "results": [
              {
                "title": "Weather",
              },
            ],
          },
          "toolCallId": "sc-1",
          "toolName": "server:GOOGLE_SEARCH_WEB",
          "type": "tool-result",
        },
      ]
    `);

    const textEvents = events.filter(e => e.type === 'text-delta');
    expect(textEvents).toMatchInlineSnapshot(`
      [
        {
          "delta": "It is sunny.",
          "id": "0",
          "providerMetadata": undefined,
          "type": "text-delta",
        },
      ]
    `);

    const finishEvent = events.find(e => e.type === 'finish');
    expect(finishEvent).toMatchObject({
      type: 'finish',
      finishReason: {
        raw: 'STOP',
        unified: 'stop',
      },
    });
  });

  it('should preserve distinct toolResponse.id when streaming parallel server-side tool calls', async () => {
    server.urls[TEST_URL_GEMINI_3_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    toolCall: {
                      toolType: 'GOOGLE_SEARCH_WEB',
                      args: { query: 'Tokyo population' },
                      id: 'sc-a1',
                    },
                    thoughtSignature: 'sig-a1',
                  },
                  {
                    toolCall: {
                      toolType: 'GOOGLE_SEARCH_WEB',
                      args: { query: 'Lisbon population' },
                      id: 'sc-b1',
                    },
                    thoughtSignature: 'sig-b1',
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    toolResponse: {
                      toolType: 'GOOGLE_SEARCH_WEB',
                      response: { results: [{ title: 'Tokyo' }] },
                      id: 'sc-a1',
                    },
                  },
                  {
                    toolResponse: {
                      toolType: 'GOOGLE_SEARCH_WEB',
                      response: { results: [{ title: 'Lisbon' }] },
                      id: 'sc-b1',
                    },
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'Done.' }],
              },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 20,
            totalTokenCount: 30,
          },
        })}\n\n`,
      ],
    };

    const model = provider.languageModel('gemini-3-pro-preview');
    const { stream } = await model.doStream({
      tools: [
        {
          type: 'provider',
          id: 'google.google_search',
          name: 'google_search',
          args: {},
        },
      ],
      prompt: TEST_PROMPT,
    });

    const events = await convertReadableStreamToArray(stream);
    const toolCalls = events.filter(e => e.type === 'tool-call');
    const toolResults = events.filter(e => e.type === 'tool-result');

    expect(toolCalls.map(e => e.toolCallId)).toEqual(['sc-a1', 'sc-b1']);
    expect(toolResults.map(e => e.toolCallId)).toEqual(['sc-a1', 'sc-b1']);
    expect(
      toolResults.map(e => e.providerMetadata?.google?.serverToolCallId),
    ).toEqual(['sc-a1', 'sc-b1']);
  });

  describe('search tool selection', () => {
    const provider = createGoogle({
      apiKey: 'test-api-key',
      generateId: () => 'test-id',
    });

    it('should use googleSearch for gemini-2.0-pro', async () => {
      prepareStreamResponse({
        content: [''],
        url: TEST_URL_GEMINI_2_0_PRO,
      });

      const gemini2Pro = provider.languageModel('gemini-2.0-pro');
      await gemini2Pro.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
        tools: [
          {
            type: 'provider',
            id: 'google.google_search',
            name: 'google_search',
            args: {},
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        tools: [{ googleSearch: {} }],
      });
    });

    it('should use googleSearch for gemini-2.0-flash-exp', async () => {
      prepareStreamResponse({
        content: [''],
        url: TEST_URL_GEMINI_2_0_FLASH_EXP,
      });

      const gemini2Flash = provider.languageModel('gemini-2.0-flash-exp');

      await gemini2Flash.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
        tools: [
          {
            type: 'provider',
            id: 'google.google_search',
            name: 'google_search',
            args: {},
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        tools: [{ googleSearch: {} }],
      });
    });

    it('should warn for google search on non-gemini-2 models', async () => {
      prepareStreamResponse({
        content: [''],
        url: TEST_URL_GEMINI_1_0_PRO,
      });

      const geminiPro = provider.languageModel('gemini-1.0-pro');
      const { stream } = await geminiPro.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
        tools: [
          {
            type: 'provider',
            id: 'google.google_search',
            name: 'google_search',
            args: {},
          },
        ],
      });

      const events = await convertReadableStreamToArray(stream);

      expect(events[0]).toMatchInlineSnapshot(`
        {
          "type": "stream-start",
          "warnings": [
            {
              "details": "Google Search requires Gemini 2.0 or newer.",
              "feature": "provider-defined tool google.google_search",
              "type": "unsupported",
            },
          ],
        }
      `);
    });
  });

  it('should stream source events', async () => {
    prepareStreamResponse({
      content: ['Some initial text'],
      groundingMetadata: {
        groundingChunks: [
          {
            web: {
              uri: 'https://source.example.com',
              title: 'Source Title',
            },
          },
        ],
      },
    });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const sourceEvents = events.filter(event => event.type === 'source');

    expect(sourceEvents).toMatchInlineSnapshot(`
      [
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "Source Title",
          "type": "source",
          "url": "https://source.example.com",
        },
      ]
    `);
  });

  it('should stream source events from image grounding metadata', async () => {
    prepareStreamResponse({
      content: ['image search response'],
      groundingMetadata: {
        groundingChunks: [
          {
            image: {
              sourceUri: 'https://example.com/article',
              imageUri: 'https://example.com/image.jpg',
              title: 'Image Source',
              domain: 'example.com',
            },
          },
        ],
      },
    });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const sourceEvents = events.filter(event => event.type === 'source');

    expect(sourceEvents).toMatchInlineSnapshot(`
      [
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "Image Source",
          "type": "source",
          "url": "https://example.com/article",
        },
      ]
    `);
  });

  it('should stream sources during intermediate chunks', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'text' }], role: 'model' },
              index: 0,
              safetyRatings: SAFETY_RATINGS,
              groundingMetadata: {
                groundingChunks: [
                  { web: { uri: 'https://a.com', title: 'A' } },
                  { web: { uri: 'https://b.com', title: 'B' } },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'more' }], role: 'model' },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
            },
          ],
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const sourceEvents = events.filter(event => event.type === 'source');

    expect(sourceEvents).toMatchInlineSnapshot(`
      [
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "A",
          "type": "source",
          "url": "https://a.com",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "B",
          "type": "source",
          "url": "https://b.com",
        },
      ]
    `);
  });

  it('should deduplicate sources across chunks', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'first chunk' }], role: 'model' },
              index: 0,
              safetyRatings: SAFETY_RATINGS,
              groundingMetadata: {
                groundingChunks: [
                  { web: { uri: 'https://example.com', title: 'Example' } },
                  { web: { uri: 'https://unique.com', title: 'Unique' } },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'second chunk' }], role: 'model' },
              index: 0,
              safetyRatings: SAFETY_RATINGS,
              groundingMetadata: {
                groundingChunks: [
                  {
                    web: {
                      uri: 'https://example.com',
                      title: 'Example Duplicate',
                    },
                  },
                  { web: { uri: 'https://another.com', title: 'Another' } },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'final chunk' }], role: 'model' },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
            },
          ],
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const sourceEvents = events.filter(event => event.type === 'source');

    expect(sourceEvents).toMatchInlineSnapshot(`
      [
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "Example",
          "type": "source",
          "url": "https://example.com",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "Unique",
          "type": "source",
          "url": "https://unique.com",
        },
        {
          "id": "test-id",
          "sourceType": "url",
          "title": "Another",
          "type": "source",
          "url": "https://another.com",
        },
      ]
    `);
  });

  it('should stream document sources from File Search and RAG retrievedContext', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'The total is $42.' }],
                role: 'model',
              },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
              groundingMetadata: {
                groundingChunks: [
                  {
                    retrievedContext: {
                      text: 'Invoice total is $42.',
                      fileSearchStore: 'fileSearchStores/invoices-store',
                      title: 'invoice-2026.pdf',
                    },
                  },
                  {
                    retrievedContext: {
                      uri: 'gs://bucket/reports/annual.pdf',
                      title: 'Annual report',
                      text: 'Revenue grew.',
                    },
                  },
                ],
              },
            },
          ],
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const sourceEvents = events.filter(event => event.type === 'source');

    expect(sourceEvents).toMatchInlineSnapshot(`
      [
        {
          "filename": "invoices-store",
          "id": "test-id",
          "mediaType": "application/octet-stream",
          "sourceType": "document",
          "title": "invoice-2026.pdf",
          "type": "source",
        },
        {
          "filename": "annual.pdf",
          "id": "test-id",
          "mediaType": "application/pdf",
          "sourceType": "document",
          "title": "Annual report",
          "type": "source",
        },
      ]
    `);
  });

  it('should deduplicate document sources across chunks', async () => {
    const groundingMetadata = {
      groundingChunks: [
        {
          retrievedContext: {
            text: 'Invoice total is $42.',
            fileSearchStore: 'fileSearchStores/invoices-store',
            title: 'invoice-2026.pdf',
          },
        },
      ],
    };

    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'first chunk' }], role: 'model' },
              index: 0,
              safetyRatings: SAFETY_RATINGS,
              groundingMetadata,
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'final chunk' }], role: 'model' },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
              groundingMetadata,
            },
          ],
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const sourceEvents = events.filter(event => event.type === 'source');

    expect(sourceEvents).toHaveLength(1);
  });

  it.each([
    {
      name: 'different RAG paths with the same title and filename',
      retrievedContexts: [
        { uri: 'gs://bucket/2025/annual.pdf', title: 'Annual report' },
        { uri: 'gs://bucket/2026/annual.pdf', title: 'Annual report' },
      ],
      expectedSourceCount: 2,
    },
    {
      name: 'the same RAG URI with different titles',
      retrievedContexts: [
        { uri: 'gs://bucket/annual.pdf', title: 'Annual report' },
        { uri: 'gs://bucket/annual.pdf', title: 'Updated report' },
      ],
      expectedSourceCount: 1,
    },
    {
      name: 'different File Search stores with the same basename',
      retrievedContexts: [
        {
          fileSearchStore: 'projects/a/fileSearchStores/invoices',
          title: 'Invoice',
        },
        {
          fileSearchStore: 'projects/b/fileSearchStores/invoices',
          title: 'Invoice',
        },
      ],
      expectedSourceCount: 2,
    },
    {
      name: 'File Search store names and titles containing colons',
      retrievedContexts: [
        {
          fileSearchStore: 'fileSearchStores/invoices',
          title: 'Report:2026',
        },
        {
          fileSearchStore: 'fileSearchStores/2026:invoices',
          title: 'Report',
        },
      ],
      expectedSourceCount: 2,
    },
    {
      name: 'different document titles in the same File Search store',
      retrievedContexts: [
        { fileSearchStore: 'fileSearchStores/invoices', title: 'Invoice A' },
        { fileSearchStore: 'fileSearchStores/invoices', title: 'Invoice B' },
      ],
      expectedSourceCount: 2,
    },
    {
      name: 'RAG and File Search documents with the same title and filename',
      retrievedContexts: [
        { uri: 'gs://bucket/annual.pdf', title: 'Annual report' },
        {
          fileSearchStore: 'fileSearchStores/annual.pdf',
          title: 'Annual report',
        },
      ],
      expectedSourceCount: 2,
    },
  ])(
    'should preserve document source identities: $name',
    async ({ retrievedContexts, expectedSourceCount }) => {
      prepareStreamResponse({
        content: ['first chunk', 'final chunk'],
        groundingMetadata: {
          groundingChunks: retrievedContexts.map(retrievedContext => ({
            retrievedContext,
          })),
        },
      });

      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const events = await convertReadableStreamToArray(stream);
      const sourceEvents = events.filter(event => event.type === 'source');

      expect(sourceEvents).toHaveLength(expectedSourceCount);
      expect(
        sourceEvents.every(source => source.sourceType === 'document'),
      ).toBe(true);
    },
  );

  it('should stream files', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: {"candidates": [{"content": {"parts": [{"inlineData": {"data": "test","mimeType": "text/plain"}}]` +
          `,"role": "model"},` +
          `"finishReason": "STOP","index": 0,"safetyRatings": [` +
          `{"category": "HARM_CATEGORY_SEXUALLY_EXPLICIT","probability": "NEGLIGIBLE"},` +
          `{"category": "HARM_CATEGORY_HATE_SPEECH","probability": "NEGLIGIBLE"},` +
          `{"category": "HARM_CATEGORY_HARASSMENT","probability": "NEGLIGIBLE"},` +
          `{"category": "HARM_CATEGORY_DANGEROUS_CONTENT","probability": "NEGLIGIBLE"}]}]}\n\n`,
        `data: {"usageMetadata": {"promptTokenCount": 294,"candidatesTokenCount": 233,"totalTokenCount": 527}}\n\n`,
      ],
    };
    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);

    expect(events).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "data": {
            "data": "test",
            "type": "data",
          },
          "mediaType": "text/plain",
          "providerMetadata": undefined,
          "type": "file",
        },
        {
          "finishReason": {
            "raw": "STOP",
            "unified": "stop",
          },
          "providerMetadata": {
            "google": {
              "finishMessage": null,
              "groundingMetadata": null,
              "promptFeedback": null,
              "safetyRatings": [
                {
                  "category": "HARM_CATEGORY_SEXUALLY_EXPLICIT",
                  "probability": "NEGLIGIBLE",
                },
                {
                  "category": "HARM_CATEGORY_HATE_SPEECH",
                  "probability": "NEGLIGIBLE",
                },
                {
                  "category": "HARM_CATEGORY_HARASSMENT",
                  "probability": "NEGLIGIBLE",
                },
                {
                  "category": "HARM_CATEGORY_DANGEROUS_CONTENT",
                  "probability": "NEGLIGIBLE",
                },
              ],
              "serviceTier": null,
              "urlContextMetadata": null,
              "usageMetadata": {
                "candidatesTokenCount": 233,
                "promptTokenCount": 294,
                "totalTokenCount": 527,
              },
            },
          },
          "type": "finish",
          "usage": {
            "inputTokens": {
              "cacheRead": 0,
              "cacheWrite": undefined,
              "noCache": 294,
              "total": 294,
            },
            "outputTokens": {
              "reasoning": 0,
              "text": 233,
              "total": 233,
            },
            "raw": {
              "candidatesTokenCount": 233,
              "promptTokenCount": 294,
              "totalTokenCount": 527,
            },
          },
        },
      ]
    `);
  });

  it('should stream file parts with thought flag in providerMetadata', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: { data: 'thoughtimg', mimeType: 'image/png' },
                    thought: true,
                    thoughtSignature: 'stream_sig',
                  },
                  {
                    inlineData: {
                      data: 'regularimg',
                      mimeType: 'image/jpeg',
                    },
                  },
                ],
                role: 'model',
              },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 20,
            totalTokenCount: 30,
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);

    const fileEvents = events.filter(
      e => e.type === 'file' || e.type === 'reasoning-file',
    );
    expect(fileEvents).toMatchInlineSnapshot(`
      [
        {
          "data": {
            "data": "thoughtimg",
            "type": "data",
          },
          "mediaType": "image/png",
          "providerMetadata": {
            "google": {
              "thoughtSignature": "stream_sig",
            },
          },
          "type": "reasoning-file",
        },
        {
          "data": {
            "data": "regularimg",
            "type": "data",
          },
          "mediaType": "image/jpeg",
          "providerMetadata": undefined,
          "type": "file",
        },
      ]
    `);
  });

  it('should stream text and files in correct order', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: 'Step 1: ' },
                  { inlineData: { data: 'image1', mimeType: 'image/png' } },
                  { text: ' Step 2: ' },
                  { inlineData: { data: 'image2', mimeType: 'image/jpeg' } },
                  { text: ' Done' },
                ],
                role: 'model',
              },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 20,
            totalTokenCount: 30,
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);

    // Filter to content events only (excluding metadata)
    const contentEvents = events.filter(
      event =>
        event.type === 'text-start' ||
        event.type === 'text-delta' ||
        event.type === 'text-end' ||
        event.type === 'file',
    );

    // Verify that text and file parts are interleaved in the correct order
    expect(contentEvents).toMatchInlineSnapshot(`
      [
        {
          "id": "0",
          "providerMetadata": undefined,
          "type": "text-start",
        },
        {
          "delta": "Step 1: ",
          "id": "0",
          "providerMetadata": undefined,
          "type": "text-delta",
        },
        {
          "id": "0",
          "type": "text-end",
        },
        {
          "data": {
            "data": "image1",
            "type": "data",
          },
          "mediaType": "image/png",
          "providerMetadata": undefined,
          "type": "file",
        },
        {
          "id": "1",
          "providerMetadata": undefined,
          "type": "text-start",
        },
        {
          "delta": " Step 2: ",
          "id": "1",
          "providerMetadata": undefined,
          "type": "text-delta",
        },
        {
          "id": "1",
          "type": "text-end",
        },
        {
          "data": {
            "data": "image2",
            "type": "data",
          },
          "mediaType": "image/jpeg",
          "providerMetadata": undefined,
          "type": "file",
        },
        {
          "id": "2",
          "providerMetadata": undefined,
          "type": "text-start",
        },
        {
          "delta": " Done",
          "id": "2",
          "providerMetadata": undefined,
          "type": "text-delta",
        },
        {
          "id": "2",
          "type": "text-end",
        },
      ]
    `);
  });

  it('should set finishReason to tool-calls when chunk contains functionCall', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'Initial text response' }],
                role: 'model',
              },
              index: 0,
              safetyRatings: SAFETY_RATINGS,
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: 'test-tool',
                      args: { value: 'example value' },
                    },
                  },
                ],
                role: 'model',
              },
              finishReason: 'STOP',
              index: 0,
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 20,
            totalTokenCount: 30,
          },
        })}\n\n`,
      ],
    };
    const { stream } = await model.doStream({
      tools: [
        {
          type: 'function',
          name: 'test-tool',
          inputSchema: {
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const events = await convertReadableStreamToArray(stream);
    const finishEvent = events.find(event => event.type === 'finish');

    expect(finishEvent?.finishReason).toMatchInlineSnapshot(`
      {
        "raw": "STOP",
        "unified": "tool-calls",
      }
    `);
  });

  it('should omit server-side tool invocation flag for Vertex Gemini 3', async () => {
    server.urls[TEST_URL_GEMINI_3_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Hello' }], role: 'model' },
              finishReason: 'STOP',
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 1,
            totalTokenCount: 2,
          },
        })}\n\n`,
      ],
    };

    const vertexModel = new GoogleLanguageModel('gemini-3-pro-preview', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    const { stream } = await vertexModel.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      tools: [
        {
          type: 'function',
          name: 'test-tool',
          inputSchema: {
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
        {
          type: 'provider',
          id: 'google.google_search',
          name: 'google_search',
          args: {},
        },
      ],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect({
      toolConfig: requestBody.toolConfig,
      tools: requestBody.tools,
    }).toMatchInlineSnapshot(`
      {
        "toolConfig": {
          "functionCallingConfig": {
            "mode": "VALIDATED",
          },
        },
        "tools": [
          {
            "googleSearch": {},
          },
          {
            "functionDeclarations": [
              {
                "description": "",
                "name": "test-tool",
                "parametersJsonSchema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "value": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "value",
                  ],
                  "type": "object",
                },
              },
            ],
          },
        ],
      }
    `);

    const events = await convertReadableStreamToArray(stream);
    expect(events[0]).toMatchInlineSnapshot(`
      {
        "type": "stream-start",
        "warnings": [],
      }
    `);
  });

  it('should send streamFunctionCallArguments in toolConfig when provider option is set with Vertex provider', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Hello' }], role: 'model' },
              finishReason: 'STOP',
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 1,
            totalTokenCount: 2,
          },
        })}\n\n`,
      ],
    };

    const vertexModel = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await vertexModel.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      tools: [
        {
          type: 'function',
          name: 'test-tool',
          inputSchema: {
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
      providerOptions: {
        vertex: {
          streamFunctionCallArguments: true,
        },
      },
    });

    expect((await server.calls[0].requestBodyJson).toolConfig)
      .toMatchInlineSnapshot(`
      {
        "functionCallingConfig": {
          "streamFunctionCallArguments": true,
        },
      }
    `);
  });

  it('should emit warning and not send streamFunctionCallArguments when using non-Vertex provider', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Hello' }], role: 'model' },
              finishReason: 'STOP',
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 1,
            totalTokenCount: 2,
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      tools: [
        {
          type: 'function',
          name: 'test-tool',
          inputSchema: {
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
      providerOptions: {
        google: {
          streamFunctionCallArguments: true,
        },
      },
    });

    const events = await convertReadableStreamToArray(stream);

    expect(events).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [
            {
              "message": "'streamFunctionCallArguments' is only supported on the Vertex AI API and will be ignored with the current Google provider (google.generative-ai). See https://docs.cloud.google.com/vertex-ai/generative-ai/docs/multimodal/function-calling#streaming-fc",
              "type": "other",
            },
          ],
        },
        {
          "id": "0",
          "providerMetadata": undefined,
          "type": "text-start",
        },
        {
          "delta": "Hello",
          "id": "0",
          "providerMetadata": undefined,
          "type": "text-delta",
        },
        {
          "id": "0",
          "type": "text-end",
        },
        {
          "finishReason": {
            "raw": "STOP",
            "unified": "stop",
          },
          "providerMetadata": {
            "google": {
              "finishMessage": null,
              "groundingMetadata": null,
              "promptFeedback": null,
              "safetyRatings": [
                {
                  "category": "HARM_CATEGORY_SEXUALLY_EXPLICIT",
                  "probability": "NEGLIGIBLE",
                },
                {
                  "category": "HARM_CATEGORY_HATE_SPEECH",
                  "probability": "NEGLIGIBLE",
                },
                {
                  "category": "HARM_CATEGORY_HARASSMENT",
                  "probability": "NEGLIGIBLE",
                },
                {
                  "category": "HARM_CATEGORY_DANGEROUS_CONTENT",
                  "probability": "NEGLIGIBLE",
                },
              ],
              "serviceTier": null,
              "urlContextMetadata": null,
              "usageMetadata": {
                "candidatesTokenCount": 1,
                "promptTokenCount": 1,
                "totalTokenCount": 2,
              },
            },
          },
          "type": "finish",
          "usage": {
            "inputTokens": {
              "cacheRead": 0,
              "cacheWrite": undefined,
              "noCache": 1,
              "total": 1,
            },
            "outputTokens": {
              "reasoning": 0,
              "text": 1,
              "total": 1,
            },
            "raw": {
              "candidatesTokenCount": 1,
              "promptTokenCount": 1,
              "totalTokenCount": 2,
            },
          },
        },
      ]
    `);

    expect(
      (await server.calls[0].requestBodyJson).toolConfig?.functionCallingConfig
        ?.streamFunctionCallArguments,
    ).toMatchInlineSnapshot(`undefined`);
  });

  it('should default streamFunctionCallArguments to false for Vertex provider without provider option', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Hello' }], role: 'model' },
              finishReason: 'STOP',
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 1,
            totalTokenCount: 2,
          },
        })}\n\n`,
      ],
    };

    const vertexModel = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await vertexModel.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      tools: [
        {
          type: 'function',
          name: 'test-tool',
          inputSchema: {
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
    });

    expect(
      (await server.calls[0].requestBodyJson).toolConfig?.functionCallingConfig
        ?.streamFunctionCallArguments,
    ).toMatchInlineSnapshot(`undefined`);
  });

  it('should allow Vertex provider to opt out of streamFunctionCallArguments by setting it to false', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Hello' }], role: 'model' },
              finishReason: 'STOP',
              safetyRatings: SAFETY_RATINGS,
            },
          ],
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 1,
            totalTokenCount: 2,
          },
        })}\n\n`,
      ],
    };

    const vertexModel = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await vertexModel.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      tools: [
        {
          type: 'function',
          name: 'test-tool',
          inputSchema: {
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
      providerOptions: {
        vertex: {
          streamFunctionCallArguments: false,
        },
      },
    });

    expect(
      (await server.calls[0].requestBodyJson).toolConfig?.functionCallingConfig
        ?.streamFunctionCallArguments,
    ).toBeUndefined();
  });

  it('should not send streamFunctionCallArguments for Vertex provider doGenerate (unary API)', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Hello' }], role: 'model' },
            finishReason: 'STOP',
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        usageMetadata: {
          promptTokenCount: 1,
          candidatesTokenCount: 1,
          totalTokenCount: 2,
        },
      },
    };

    const vertexModel = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await vertexModel.doGenerate({
      prompt: TEST_PROMPT,
      tools: [
        {
          type: 'function',
          name: 'test-tool',
          inputSchema: {
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {},
        "tools": [
          {
            "functionDeclarations": [
              {
                "description": "",
                "name": "test-tool",
                "parametersJsonSchema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "value": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "value",
                  ],
                  "type": "object",
                },
              },
            ],
          },
        ],
      }
    `);
  });

  it('should not send streamFunctionCallArguments for Vertex provider doGenerate even when explicitly set', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Hello' }], role: 'model' },
            finishReason: 'STOP',
            safetyRatings: SAFETY_RATINGS,
          },
        ],
        usageMetadata: {
          promptTokenCount: 1,
          candidatesTokenCount: 1,
          totalTokenCount: 2,
        },
      },
    };

    const vertexModel = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.vertex.chat',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await vertexModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        vertex: {
          streamFunctionCallArguments: true,
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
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
        "generationConfig": {},
      }
    `);
  });

  it('should only pass valid provider options', async () => {
    prepareChunksFixtureResponse('google-text');

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {
        google: { foo: 'bar', responseModalities: ['TEXT', 'IMAGE'] },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      contents: [
        {
          role: 'user',
          parts: [{ text: 'Hello' }],
        },
      ],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
      },
    });
  });

  it('should only pass valid provider options with AUDIO responseModalities', async () => {
    prepareChunksFixtureResponse('google-text');

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {
        google: { foo: 'bar', responseModalities: ['TEXT', 'AUDIO'] },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      contents: [
        {
          role: 'user',
          parts: [{ text: 'Hello' }],
        },
      ],
      generationConfig: {
        responseModalities: ['TEXT', 'AUDIO'],
      },
    });
  });

  it('should stream reasoning parts separately from text parts', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'I need to think about this carefully. The user wants a simple explanation.',
                    thought: true,
                  },
                ],
                role: 'model',
              },
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: 14,
            totalTokenCount: 84,
            thoughtsTokenCount: 70,
          },
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'Let me organize my thoughts and provide a clear answer.',
                    thought: true,
                  },
                ],
                role: 'model',
              },
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: 14,
            totalTokenCount: 156,
            thoughtsTokenCount: 142,
          },
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'Here is a simple explanation: ',
                  },
                ],
                role: 'model',
              },
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: 14,
            candidatesTokenCount: 8,
            totalTokenCount: 164,
            thoughtsTokenCount: 142,
          },
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'The concept works because of basic principles.',
                  },
                ],
                role: 'model',
              },
              finishReason: 'STOP',
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: 14,
            candidatesTokenCount: 18,
            totalTokenCount: 174,
            thoughtsTokenCount: 142,
          },
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const allEvents = await convertReadableStreamToArray(stream);

    expect(allEvents).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": "0",
          "providerMetadata": undefined,
          "type": "reasoning-start",
        },
        {
          "delta": "I need to think about this carefully. The user wants a simple explanation.",
          "id": "0",
          "providerMetadata": undefined,
          "type": "reasoning-delta",
        },
        {
          "delta": "Let me organize my thoughts and provide a clear answer.",
          "id": "0",
          "providerMetadata": undefined,
          "type": "reasoning-delta",
        },
        {
          "id": "0",
          "type": "reasoning-end",
        },
        {
          "id": "1",
          "providerMetadata": undefined,
          "type": "text-start",
        },
        {
          "delta": "Here is a simple explanation: ",
          "id": "1",
          "providerMetadata": undefined,
          "type": "text-delta",
        },
        {
          "delta": "The concept works because of basic principles.",
          "id": "1",
          "providerMetadata": undefined,
          "type": "text-delta",
        },
        {
          "id": "1",
          "type": "text-end",
        },
        {
          "finishReason": {
            "raw": "STOP",
            "unified": "stop",
          },
          "providerMetadata": {
            "google": {
              "finishMessage": null,
              "groundingMetadata": null,
              "promptFeedback": null,
              "safetyRatings": null,
              "serviceTier": null,
              "urlContextMetadata": null,
              "usageMetadata": {
                "candidatesTokenCount": 18,
                "promptTokenCount": 14,
                "thoughtsTokenCount": 142,
                "totalTokenCount": 174,
              },
            },
          },
          "type": "finish",
          "usage": {
            "inputTokens": {
              "cacheRead": 0,
              "cacheWrite": undefined,
              "noCache": 14,
              "total": 14,
            },
            "outputTokens": {
              "reasoning": 142,
              "text": 18,
              "total": 160,
            },
            "raw": {
              "candidatesTokenCount": 18,
              "promptTokenCount": 14,
              "thoughtsTokenCount": 142,
              "totalTokenCount": 174,
            },
          },
        },
      ]
    `);
  });

  it('should stream thought signatures with reasoning and text parts', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'I need to think about this.',
                    thought: true,
                    thoughtSignature: 'reasoning_sig1',
                  },
                ],
                role: 'model',
              },
              index: 0,
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'Here is the answer.',
                    thoughtSignature: 'text_sig1',
                  },
                ],
                role: 'model',
              },
              index: 0,
              finishReason: 'STOP',
              safetyRatings: SAFETY_RATINGS,
            },
          ],
        })}\n\n`,
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const chunks = await convertReadableStreamToArray(stream);

    expect(chunks).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": "0",
          "providerMetadata": {
            "google": {
              "thoughtSignature": "reasoning_sig1",
            },
          },
          "type": "reasoning-start",
        },
        {
          "delta": "I need to think about this.",
          "id": "0",
          "providerMetadata": {
            "google": {
              "thoughtSignature": "reasoning_sig1",
            },
          },
          "type": "reasoning-delta",
        },
        {
          "id": "0",
          "type": "reasoning-end",
        },
        {
          "id": "1",
          "providerMetadata": {
            "google": {
              "thoughtSignature": "text_sig1",
            },
          },
          "type": "text-start",
        },
        {
          "delta": "Here is the answer.",
          "id": "1",
          "providerMetadata": {
            "google": {
              "thoughtSignature": "text_sig1",
            },
          },
          "type": "text-delta",
        },
        {
          "id": "1",
          "type": "text-end",
        },
        {
          "finishReason": {
            "raw": "STOP",
            "unified": "stop",
          },
          "providerMetadata": {
            "google": {
              "finishMessage": null,
              "groundingMetadata": null,
              "promptFeedback": null,
              "safetyRatings": [
                {
                  "category": "HARM_CATEGORY_SEXUALLY_EXPLICIT",
                  "probability": "NEGLIGIBLE",
                },
                {
                  "category": "HARM_CATEGORY_HATE_SPEECH",
                  "probability": "NEGLIGIBLE",
                },
                {
                  "category": "HARM_CATEGORY_HARASSMENT",
                  "probability": "NEGLIGIBLE",
                },
                {
                  "category": "HARM_CATEGORY_DANGEROUS_CONTENT",
                  "probability": "NEGLIGIBLE",
                },
              ],
              "serviceTier": null,
              "urlContextMetadata": null,
              "usageMetadata": null,
            },
          },
          "type": "finish",
          "usage": {
            "inputTokens": {
              "cacheRead": undefined,
              "cacheWrite": undefined,
              "noCache": undefined,
              "total": undefined,
            },
            "outputTokens": {
              "reasoning": undefined,
              "text": undefined,
              "total": undefined,
            },
            "raw": undefined,
          },
        },
      ]
    `);
  });

  describe('providerMetadata key based on provider string', () => {
    it('should use "vertex" as providerMetadata key in finish event when provider includes "vertex"', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: 'Hello' }], role: 'model' },
              },
            ],
          })}\n\n`,
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: ' World!' }], role: 'model' },
                finishReason: 'STOP',
                safetyRatings: SAFETY_RATINGS,
                groundingMetadata: {
                  webSearchQueries: ['test query'],
                },
              },
            ],
            usageMetadata: {
              promptTokenCount: 1,
              candidatesTokenCount: 2,
              totalTokenCount: 3,
            },
          })}\n\n`,
        ],
      };

      const model = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const events = await convertReadableStreamToArray(stream);
      const finishEvent = events.find(event => event.type === 'finish');

      expect(finishEvent?.type === 'finish').toBe(true);
      if (finishEvent?.type === 'finish') {
        expect(finishEvent.providerMetadata).toHaveProperty('vertex');
        expect(finishEvent.providerMetadata?.vertex).toMatchObject({
          promptFeedback: null,
          groundingMetadata: expect.any(Object),
          safetyRatings: expect.any(Array),
        });
      }
    });

    it('should use "google" as providerMetadata key in finish event when provider does not include "vertex"', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: 'Hello' }], role: 'model' },
              },
            ],
          })}\n\n`,
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: ' World!' }], role: 'model' },
                finishReason: 'STOP',
                safetyRatings: SAFETY_RATINGS,
                groundingMetadata: {
                  webSearchQueries: ['test query'],
                },
              },
            ],
            usageMetadata: {
              promptTokenCount: 1,
              candidatesTokenCount: 2,
              totalTokenCount: 3,
            },
          })}\n\n`,
        ],
      };

      const model = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.generative-ai',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const events = await convertReadableStreamToArray(stream);
      const finishEvent = events.find(event => event.type === 'finish');

      expect(finishEvent?.type === 'finish').toBe(true);
      if (finishEvent?.type === 'finish') {
        expect(finishEvent.providerMetadata).toHaveProperty('google');
        expect(finishEvent.providerMetadata).not.toHaveProperty('vertex');
        expect(finishEvent.providerMetadata?.google).toMatchObject({
          promptFeedback: null,
          groundingMetadata: expect.any(Object),
          safetyRatings: expect.any(Array),
        });
      }
    });

    it('should use "vertex" as providerMetadata key in streaming reasoning events when provider includes "vertex"', async () => {
      server.urls[TEST_URL_GEMINI_PRO].response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: 'thinking...',
                      thought: true,
                      thoughtSignature: 'stream_sig',
                    },
                  ],
                  role: 'model',
                },
              },
            ],
          })}\n\n`,
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: 'Final answer' }], role: 'model' },
                finishReason: 'STOP',
                safetyRatings: SAFETY_RATINGS,
              },
            ],
            usageMetadata: {
              promptTokenCount: 1,
              candidatesTokenCount: 2,
              totalTokenCount: 3,
            },
          })}\n\n`,
        ],
      };

      const model = new GoogleLanguageModel('gemini-pro', {
        provider: 'google.vertex.chat',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: { 'x-goog-api-key': 'test-api-key' },
        generateId: () => 'test-id',
      });

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const events = await convertReadableStreamToArray(stream);

      const reasoningStartEvent = events.find(
        event => event.type === 'reasoning-start',
      );
      expect(reasoningStartEvent?.type === 'reasoning-start').toBe(true);
      if (reasoningStartEvent?.type === 'reasoning-start') {
        expect(reasoningStartEvent.providerMetadata).toHaveProperty('vertex');
        expect(reasoningStartEvent.providerMetadata).not.toHaveProperty(
          'google',
        );
        expect(reasoningStartEvent.providerMetadata?.vertex).toMatchObject({
          thoughtSignature: 'stream_sig',
        });
      }

      const reasoningDeltaEvent = events.find(
        event => event.type === 'reasoning-delta',
      );
      expect(reasoningDeltaEvent?.type === 'reasoning-delta').toBe(true);
      if (reasoningDeltaEvent?.type === 'reasoning-delta') {
        expect(reasoningDeltaEvent.providerMetadata).toHaveProperty('vertex');
        expect(reasoningDeltaEvent.providerMetadata).not.toHaveProperty(
          'google',
        );
      }
    });
  });
});

describe('GEMMA Model System Instruction Fix', () => {
  const TEST_PROMPT_WITH_SYSTEM: LanguageModelV4Prompt = [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
  ];

  const TEST_URL_GEMMA_3_12B_IT =
    'https://generativelanguage.googleapis.com/v1beta/models/gemma-3-12b-it:generateContent';

  const TEST_URL_GEMMA_3_27B_IT =
    'https://generativelanguage.googleapis.com/v1beta/models/gemma-3-27b-it:generateContent';

  const TEST_URL_GEMINI_PRO =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent';

  const server = createTestServer({
    [TEST_URL_GEMMA_3_12B_IT]: {},
    [TEST_URL_GEMMA_3_27B_IT]: {},
    [TEST_URL_GEMINI_PRO]: {},
  });

  it('should NOT send systemInstruction for GEMMA-3-12b-it model', async () => {
    server.urls[TEST_URL_GEMMA_3_12B_IT].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Hello!' }], role: 'model' },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    };

    const model = new GoogleLanguageModel('gemma-3-12b-it', {
      provider: 'google.generative-ai',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await model.doGenerate({
      prompt: TEST_PROMPT_WITH_SYSTEM,
    });

    // Verify that systemInstruction was NOT sent for GEMMA model
    const lastCall = server.calls[server.calls.length - 1];
    const requestBody = await lastCall.requestBodyJson;

    expect(requestBody).not.toHaveProperty('systemInstruction');
  });

  it('should NOT send systemInstruction for GEMMA-3-27b-it model', async () => {
    server.urls[TEST_URL_GEMMA_3_27B_IT].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Hello!' }], role: 'model' },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    };

    const model = new GoogleLanguageModel('gemma-3-27b-it', {
      provider: 'google.generative-ai',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await model.doGenerate({
      prompt: TEST_PROMPT_WITH_SYSTEM,
    });

    const lastCall = server.calls[server.calls.length - 1];
    const requestBody = await lastCall.requestBodyJson;

    expect(requestBody).not.toHaveProperty('systemInstruction');
  });

  it('should still send systemInstruction for Gemini models (regression test)', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Hello!' }], role: 'model' },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    };

    const model = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.generative-ai',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await model.doGenerate({
      prompt: TEST_PROMPT_WITH_SYSTEM,
    });

    const lastCall = server.calls[server.calls.length - 1];
    const requestBody = await lastCall.requestBodyJson;

    expect(requestBody).toHaveProperty('systemInstruction');
    expect(requestBody.systemInstruction).toEqual({
      parts: [{ text: 'You are a helpful assistant.' }],
    });
  });

  it('should NOT generate warning when GEMMA model is used without system instructions', async () => {
    server.urls[TEST_URL_GEMMA_3_12B_IT].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Hello!' }], role: 'model' },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    };

    const model = new GoogleLanguageModel('gemma-3-12b-it', {
      provider: 'google.generative-ai',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    const TEST_PROMPT_WITHOUT_SYSTEM: LanguageModelV4Prompt = [
      { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
    ];

    const { warnings } = await model.doGenerate({
      prompt: TEST_PROMPT_WITHOUT_SYSTEM,
    });

    expect(warnings).toHaveLength(0);
  });

  it('should NOT generate warning when Gemini model is used with system instructions', async () => {
    server.urls[TEST_URL_GEMINI_PRO].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Hello!' }], role: 'model' },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    };

    const model = new GoogleLanguageModel('gemini-pro', {
      provider: 'google.generative-ai',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    const { warnings } = await model.doGenerate({
      prompt: TEST_PROMPT_WITH_SYSTEM,
    });

    expect(warnings).toHaveLength(0);
  });

  it('should prepend system instruction to first user message for GEMMA models', async () => {
    server.urls[TEST_URL_GEMMA_3_12B_IT].response = {
      type: 'json-value',
      body: {
        candidates: [
          {
            content: { parts: [{ text: 'Hello!' }], role: 'model' },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    };

    const model = new GoogleLanguageModel('gemma-3-12b-it', {
      provider: 'google.generative-ai',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      headers: { 'x-goog-api-key': 'test-api-key' },
      generateId: () => 'test-id',
    });

    await model.doGenerate({
      prompt: TEST_PROMPT_WITH_SYSTEM,
    });

    const lastCall = server.calls[server.calls.length - 1];
    const requestBody = await lastCall.requestBodyJson;

    expect(requestBody).toMatchInlineSnapshot(`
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
        "generationConfig": {},
      }
    `);
  });
});
