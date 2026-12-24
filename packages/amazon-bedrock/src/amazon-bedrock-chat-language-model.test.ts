import type * as AnthropicInternal from '@ai-sdk/anthropic/internal';
import type {
  LanguageModelV4CallOptions,
  LanguageModelV4FunctionTool,
  LanguageModelV4Prompt,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider';
import { safeValidateTypes } from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { AmazonBedrockChatLanguageModel } from './amazon-bedrock-chat-language-model';
import { beforeEach, describe, expect, vi, it } from 'vitest';
import { injectFetchHeaders } from './inject-fetch-headers';
import { prepareTools } from '@ai-sdk/anthropic/internal';
import { z } from 'zod/v4';
import fs from 'node:fs';

const mockPrepareAnthropicTools = vi.mocked(prepareTools);

vi.mock('@ai-sdk/anthropic/internal', async importOriginal => {
  const original = await importOriginal<typeof AnthropicInternal>();
  return {
    ...original,
    prepareTools: vi.fn(),
    anthropicTools: {
      ...original.anthropicTools,
      bash_20241022: (args: any) => ({
        type: 'provider',
        id: 'anthropic.bash_20241022',
        name: 'bash',
        args,
        inputSchema: z.object({
          command: z.string(),
          restart: z.boolean().optional(),
        }),
      }),
    },
  };
});

const TEST_PROMPT: LanguageModelV4Prompt = [
  { role: 'system', content: 'System Prompt' },
  { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
];

const CITATION_PROMPT: LanguageModelV4Prompt = [
  {
    role: 'user',
    content: [
      {
        type: 'file',
        mediaType: 'text/plain',
        filename: 'policy.txt',
        data: {
          type: 'text',
          text: 'Refunds are available within 30 days of purchase.',
        },
        providerOptions: {
          bedrock: { citations: { enabled: true } },
        },
      },
      {
        type: 'file',
        mediaType: 'image/png',
        data: { type: 'data', data: 'AAECAw==' },
      },
      {
        type: 'file',
        mediaType: 'application/pdf',
        filename: 'report.pdf',
        data: { type: 'data', data: 'AAECAw==' },
        providerOptions: {
          bedrock: { citations: { enabled: true } },
        },
      },
      {
        type: 'text',
        text: 'How long do I have to request a refund? Cite the document.',
      },
    ],
  },
];

function documentCitationMetadata(metadata: Record<string, string | number>) {
  return {
    amazonBedrock: metadata,
    bedrock: metadata,
  };
}

const mockTrace = {
  guardrail: {
    inputAssessment: {
      '1abcd2ef34gh': {
        contentPolicy: {
          filters: [
            {
              action: 'BLOCKED' as const,
              confidence: 'LOW' as const,
              type: 'INSULTS' as const,
            },
          ],
        },
        wordPolicy: {
          managedWordLists: [
            {
              action: 'BLOCKED' as const,
              match: '<rude word>',
              type: 'PROFANITY' as const,
            },
          ],
        },
      },
    },
  },
};

const fakeFetchWithAuth = injectFetchHeaders({ 'x-amz-auth': 'test-auth' });

const modelId = 'anthropic.claude-3-haiku-20240307-v1:0';
const anthropicModelId = 'anthropic.claude-3-5-sonnet-20240620-v1:0'; // Define at top level
const baseUrl = 'https://bedrock-runtime.us-east-1.amazonaws.com';

const streamUrl = `${baseUrl}/model/${encodeURIComponent(
  modelId,
)}/converse-stream`;
const generateUrl = `${baseUrl}/model/${encodeURIComponent(modelId)}/converse`;
const anthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  anthropicModelId,
)}/converse`;

const legacyAnthropic37ModelId = 'us.anthropic.claude-3-7-sonnet-20250219-v1:0';
const legacyAnthropic37GenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  legacyAnthropic37ModelId,
)}/converse`;

const novaModelId = 'us.amazon.nova-2-lite-v1:0';
const novaStreamUrl = `${baseUrl}/model/${encodeURIComponent(novaModelId)}/converse-stream`;
const novaGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  novaModelId,
)}/converse`;

const novaMicroModelId = 'us.amazon.nova-micro-v1:0';
const novaMicroGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  novaMicroModelId,
)}/converse`;

const openaiModelId = 'openai.gpt-oss-120b-1:0';
const openaiGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  openaiModelId,
)}/converse`;

const usOpenaiModelId = 'us.openai.gpt-5.6-luna';
const usOpenaiGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  usOpenaiModelId,
)}/converse`;

const globalOpenaiModelId = 'global.openai.gpt-5.6-luna';
const globalOpenaiGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  globalOpenaiModelId,
)}/converse`;

const customOpenaiSubstringModelId = 'custom-openai.gpt-5.6-luna';
const customOpenaiSubstringGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  customOpenaiSubstringModelId,
)}/converse`;

const usErgoModelId = 'us.amazon.ergo-1.0';
const usErgoGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  usErgoModelId,
)}/converse`;

const globalErgoModelId = 'global.amazon.ergo-1.0';
const globalErgoGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  globalErgoModelId,
)}/converse`;

// not listed in the model catalog
const ergoProfileArnModelId =
  'arn:aws:bedrock:us-east-1:123456789012:inference-profile/global.amazon.ergo-1.0';
const ergoProfileArnGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  ergoProfileArnModelId,
)}/converse`;

const newerAnthropicModelId = 'anthropic.claude-sonnet-4-6-v1';
const newerAnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  newerAnthropicModelId,
)}/converse`;

const haiku45AnthropicModelId = 'us.anthropic.claude-haiku-4-5-20251001-v1:0';
const haiku45AnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  haiku45AnthropicModelId,
)}/converse`;

const nativeStructuredOutputAnthropicModelId =
  'anthropic.claude-sonnet-4-5-20250929-v1:0';
const nativeStructuredOutputAnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  nativeStructuredOutputAnthropicModelId,
)}/converse`;

const opusAnthropicModelId = 'us.anthropic.claude-opus-4-8';
const opusAnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  opusAnthropicModelId,
)}/converse`;

const opus5AnthropicModelId = 'us.anthropic.claude-opus-5';
const opus5AnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  opus5AnthropicModelId,
)}/converse`;

const opus55AnthropicModelId = 'us.anthropic.claude-opus-5-5';
const opus55AnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  opus55AnthropicModelId,
)}/converse`;

const haiku55AnthropicModelId = 'us.anthropic.claude-haiku-5-5';
const haiku55AnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  haiku55AnthropicModelId,
)}/converse`;

const sonnet5AnthropicModelId = 'us.anthropic.claude-sonnet-5';
const sonnet5AnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(
  sonnet5AnthropicModelId,
)}/converse`;

const futureAnthropicModelId = 'us.anthropic.claude-opus-6-v1:0';
const futureAnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(futureAnthropicModelId)}/converse`;

const futureMinorAnthropicModelId = 'us.anthropic.claude-opus-4-9-v1:0';
const futureMinorAnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(futureMinorAnthropicModelId)}/converse`;

const sonnet55AnthropicModelId = 'us.anthropic.claude-sonnet-5-5';
const sonnet55AnthropicGenerateUrl = `${baseUrl}/model/${encodeURIComponent(sonnet55AnthropicModelId)}/converse`;

const server = createTestServer({
  [sonnet55AnthropicGenerateUrl]: {},
  [futureAnthropicGenerateUrl]: {},
  [futureMinorAnthropicGenerateUrl]: {},
  [generateUrl]: {},
  [streamUrl]: {
    response: {
      type: 'stream-chunks',
      chunks: [],
    },
  },
  // Configure the server for the Anthropic model from the start
  [anthropicGenerateUrl]: {},
  [legacyAnthropic37GenerateUrl]: {},
  [novaGenerateUrl]: {},
  [novaStreamUrl]: {},
  [novaMicroGenerateUrl]: {},
  [openaiGenerateUrl]: {},
  [usOpenaiGenerateUrl]: {},
  [globalOpenaiGenerateUrl]: {},
  [customOpenaiSubstringGenerateUrl]: {},
  [usErgoGenerateUrl]: {},
  [globalErgoGenerateUrl]: {},
  [ergoProfileArnGenerateUrl]: {},
  [newerAnthropicGenerateUrl]: {},
  [haiku45AnthropicGenerateUrl]: {},
  [nativeStructuredOutputAnthropicGenerateUrl]: {},
  [opusAnthropicGenerateUrl]: {},
  [opus5AnthropicGenerateUrl]: {},
  [opus55AnthropicGenerateUrl]: {},
  [sonnet5AnthropicGenerateUrl]: {},
  [haiku55AnthropicGenerateUrl]: {},
});

describe('supportedUrls', () => {
  it('should support S3 URLs for image and video parts', () => {
    const model = new AmazonBedrockChatLanguageModel(modelId, {
      baseUrl: () => baseUrl,
      generateId: () => 'test-id',
      fetch: fakeFetchWithAuth,
    });

    expect(model.supportedUrls).toEqual({
      'image/*': [/^s3:\/\//],
      'video/*': [/^s3:\/\//],
    });
  });
});

function prepareJsonFixtureResponse(
  filename: string,
  { headers }: { headers?: Record<string, string> } = {},
) {
  server.urls[generateUrl].response = {
    type: 'json-value',
    headers,
    body: JSON.parse(
      fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
    ),
  };
}

function prepareChunksFixtureResponse(
  filename: string,
  { headers }: { headers?: Record<string, string> } = {},
) {
  const chunks = fs
    .readFileSync(`src/__fixtures__/${filename}.chunks.txt`, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map(line => line + '\n');

  server.urls[streamUrl].response = {
    type: 'stream-chunks',
    headers,
    chunks,
  };
}

beforeEach(() => {
  // Reset stream chunks for the default model
  server.urls[streamUrl].response = {
    type: 'stream-chunks',
    chunks: [],
  };
  // Reset the response for the anthropic model to a default empty state
  server.urls[anthropicGenerateUrl].response = {
    type: 'json-value',
    body: {},
  };
  server.urls[legacyAnthropic37GenerateUrl].response = {
    type: 'json-value',
    body: {},
  };
  mockPrepareAnthropicTools.mockClear();
});

const model = new AmazonBedrockChatLanguageModel(modelId, {
  baseUrl: () => baseUrl,
  headers: {},
  fetch: fakeFetchWithAuth,
  generateId: () => 'test-id',
});

const novaModel = new AmazonBedrockChatLanguageModel(novaModelId, {
  baseUrl: () => baseUrl,
  headers: {},
  fetch: fakeFetchWithAuth,
  generateId: () => 'test-id',
});

const novaMicroModel = new AmazonBedrockChatLanguageModel(novaMicroModelId, {
  baseUrl: () => baseUrl,
  headers: {},
  fetch: fakeFetchWithAuth,
  generateId: () => 'test-id',
});

const openaiModel = new AmazonBedrockChatLanguageModel(openaiModelId, {
  baseUrl: () => baseUrl,
  headers: {},
  fetch: fakeFetchWithAuth,
  generateId: () => 'test-id',
});

const ergoModel = new AmazonBedrockChatLanguageModel(globalErgoModelId, {
  baseUrl: () => baseUrl,
  headers: {},
  fetch: fakeFetchWithAuth,
  generateId: () => 'test-id',
});

const legacyAnthropic35Model = new AmazonBedrockChatLanguageModel(
  anthropicModelId,
  {
    baseUrl: () => baseUrl,
    headers: {},
    fetch: fakeFetchWithAuth,
    generateId: () => 'test-id',
  },
);

const legacyAnthropic37Model = new AmazonBedrockChatLanguageModel(
  legacyAnthropic37ModelId,
  {
    baseUrl: () => baseUrl,
    headers: {},
    fetch: fakeFetchWithAuth,
    generateId: () => 'test-id',
  },
);

const newerAnthropicModel = new AmazonBedrockChatLanguageModel(
  newerAnthropicModelId,
  {
    baseUrl: () => baseUrl,
    headers: {},
    fetch: fakeFetchWithAuth,
    generateId: () => 'test-id',
  },
);

const haiku45AnthropicModel = new AmazonBedrockChatLanguageModel(
  haiku45AnthropicModelId,
  {
    baseUrl: () => baseUrl,
    headers: {},
    fetch: fakeFetchWithAuth,
    generateId: () => 'test-id',
  },
);

const nativeStructuredOutputAnthropicModel = new AmazonBedrockChatLanguageModel(
  nativeStructuredOutputAnthropicModelId,
  {
    baseUrl: () => baseUrl,
    headers: {},
    fetch: fakeFetchWithAuth,
    generateId: () => 'test-id',
  },
);

const opus5AnthropicModel = new AmazonBedrockChatLanguageModel(
  opus5AnthropicModelId,
  {
    baseUrl: () => baseUrl,
    headers: {},
    fetch: fakeFetchWithAuth,
    generateId: () => 'test-id',
  },
);

const haiku55AnthropicModel = new AmazonBedrockChatLanguageModel(
  haiku55AnthropicModelId,
  {
    baseUrl: () => baseUrl,
    headers: {},
    fetch: fakeFetchWithAuth,
    generateId: () => 'test-id',
  },
);

const opus55AnthropicModel = new AmazonBedrockChatLanguageModel(
  opus55AnthropicModelId,
  {
    baseUrl: () => baseUrl,
    headers: {},
    fetch: fakeFetchWithAuth,
    generateId: () => 'test-id',
  },
);

describe('application inference profile reasoning', () => {
  it('returns reasoning for an Anthropic application inference profile ARN when budgetTokens is configured', async () => {
    const applicationProfileArn =
      'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/custom-profile';
    let requestBody:
      | {
          additionalModelRequestFields?: {
            thinking?: unknown;
          };
        }
      | undefined;
    const applicationProfileModel = new AmazonBedrockChatLanguageModel(
      applicationProfileArn,
      {
        baseUrl: () => baseUrl,
        headers: {},
        generateId: () => 'test-id',
        fetch: async (_input, init) => {
          requestBody = JSON.parse(String(init?.body));
          return new Response(
            JSON.stringify({
              output: {
                message: {
                  role: 'assistant',
                  content:
                    requestBody?.additionalModelRequestFields?.thinking == null
                      ? [{ text: 'OK' }]
                      : [
                          {
                            reasoningContent: {
                              reasoningText: {
                                text: 'The response should be OK.',
                                signature: 'test-signature',
                              },
                            },
                          },
                          { text: 'OK' },
                        ],
                },
              },
              stopReason: 'end_turn',
              usage: {
                inputTokens: 1,
                outputTokens: 1,
                totalTokens: 2,
              },
            }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' },
            },
          );
        },
      },
    );

    const result = await applicationProfileModel.doGenerate({
      prompt: TEST_PROMPT,
      maxOutputTokens: 1100,
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            type: 'enabled',
            budgetTokens: 1024,
          },
        },
      },
    });

    expect(result.content).toContainEqual(
      expect.objectContaining({
        type: 'reasoning',
        text: 'The response should be OK.',
        providerMetadata: expect.objectContaining({
          amazonBedrock: {
            signature: 'test-signature',
          },
        }),
      }),
    );
    expect(requestBody?.additionalModelRequestFields?.thinking).toEqual({
      type: 'enabled',
      budget_tokens: 1024,
    });
    expect(result.warnings).not.toContainEqual(
      expect.objectContaining({
        type: 'unsupported',
        feature: 'budgetTokens',
      }),
    );
  });
});

describe('application inference profile structured output', () => {
  it.each(['outputFormat', 'auto'] as const)(
    'uses native structured output in %s mode when the Anthropic family is declared',
    async structuredOutputMode => {
      const applicationProfileArn =
        'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/custom-profile';
      let requestBody: any;
      const applicationProfileModel = new AmazonBedrockChatLanguageModel(
        applicationProfileArn,
        {
          baseUrl: () => baseUrl,
          headers: {},
          generateId: () => 'test-id',
          modelFamily: 'anthropic',
          fetch: async (_input, init) => {
            requestBody = JSON.parse(String(init?.body));
            return new Response(
              JSON.stringify({
                output: {
                  message: {
                    role: 'assistant',
                    content: [{ text: '{"name":"Test"}' }],
                  },
                },
                stopReason: 'end_turn',
                usage: {
                  inputTokens: 1,
                  outputTokens: 1,
                  totalTokens: 2,
                },
              }),
              {
                status: 200,
                headers: { 'content-type': 'application/json' },
              },
            );
          },
        },
      );

      await applicationProfileModel.doGenerate({
        prompt: TEST_PROMPT,
        responseFormat: {
          type: 'json',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
            },
            required: ['name'],
          },
        },
        providerOptions: {
          amazonBedrock: {
            structuredOutputMode,
          },
        },
      });

      expect(requestBody.toolConfig).toBeUndefined();
      expect(
        requestBody.additionalModelRequestFields?.output_config?.format,
      ).toEqual({
        type: 'json_schema',
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: { type: 'string' },
          },
          required: ['name'],
        },
      });
    },
  );
});

let mockOptions: {
  success: boolean;
  errorValue?: any;
  validateSchema?: boolean;
} = { success: true };

describe('doGenerate request metadata', () => {
  it('should return the request body', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.request?.body).toMatchInlineSnapshot(`
      {
        "additionalModelRequestFields": undefined,
        "additionalModelResponseFieldPaths": [
          "/delta/stop_sequence",
        ],
        "messages": [
          {
            "content": [
              {
                "text": "Hello",
              },
            ],
            "role": "user",
          },
        ],
        "system": [
          {
            "text": "System Prompt",
          },
        ],
      }
    `);
  });
});

describe('request URL', () => {
  describe('ARN model IDs containing a slash', () => {
    const inferenceProfileArn =
      'arn:aws:bedrock:eu-west-1:474668406012:inference-profile/eu.amazon.nova-lite-v1:0';
    const encodedInferenceProfileArn = encodeURIComponent(inferenceProfileArn);
    const unknownOperationResponse = JSON.stringify({
      Output: {
        __type: 'com.amazon.coral.service#UnknownOperationException',
      },
      Version: '1.0',
    });
    const converseResponse = JSON.stringify({
      output: {
        message: {
          role: 'assistant',
          content: [{ text: 'Hello!' }],
        },
      },
      stopReason: 'end_turn',
      usage: {
        inputTokens: 1,
        outputTokens: 1,
        totalTokens: 2,
      },
    });
    const converseStreamResponse = [
      { messageStart: { role: 'assistant' } },
      {
        contentBlockDelta: {
          contentBlockIndex: 0,
          delta: { text: 'Hello!' },
        },
      },
      { contentBlockStop: { contentBlockIndex: 0 } },
      { messageStop: { stopReason: 'end_turn' } },
      {
        metadata: {
          usage: {
            inputTokens: 1,
            outputTokens: 1,
            totalTokens: 2,
          },
        },
      },
    ]
      .map(chunk => JSON.stringify(chunk))
      .join('\n');

    function createInferenceProfileModel() {
      return new AmazonBedrockChatLanguageModel(inferenceProfileArn, {
        baseUrl: () => baseUrl,
        headers: {},
        fetch: async input => {
          const url = input.toString();
          const isEncodedRoute = url.includes(encodedInferenceProfileArn);

          return new Response(
            isEncodedRoute
              ? url.endsWith('/converse-stream')
                ? converseStreamResponse
                : converseResponse
              : unknownOperationResponse,
            {
              status: 200,
              headers: {
                'content-type':
                  isEncodedRoute && url.endsWith('/converse-stream')
                    ? 'application/vnd.amazon.eventstream'
                    : 'application/json',
              },
            },
          );
        },
        generateId: () => 'test-id',
      });
    }

    it('should generate text through the encoded Converse route', async () => {
      const result = await createInferenceProfileModel().doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result.content).toMatchInlineSnapshot(`
        [
          {
            "text": "Hello!",
            "type": "text",
          },
        ]
      `);
    });

    it('should stream text through the encoded Converse route', async () => {
      const { stream } = await createInferenceProfileModel().doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
        [
          {
            "type": "stream-start",
            "warnings": [],
          },
          {
            "id": undefined,
            "modelId": "arn:aws:bedrock:eu-west-1:474668406012:inference-profile/eu.amazon.nova-lite-v1:0",
            "timestamp": undefined,
            "type": "response-metadata",
          },
          {
            "id": "0",
            "type": "text-start",
          },
          {
            "delta": "Hello!",
            "id": "0",
            "type": "text-delta",
          },
          {
            "id": "0",
            "type": "text-end",
          },
          {
            "finishReason": {
              "raw": "end_turn",
              "unified": "stop",
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 1,
                "total": 1,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": 1,
                "total": 1,
              },
              "raw": {
                "inputTokens": 1,
                "outputTokens": 1,
                "totalTokens": 2,
              },
            },
          },
        ]
      `);
    });
  });
});

describe('doStream', () => {
  it.each([false, true])(
    'handles a truncated stream (with error: %s)',
    async withError => {
      const events = fs
        .readFileSync('src/__fixtures__/amazon-bedrock-text.chunks.txt', 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(line => JSON.parse(line));
      const firstText = events.findIndex(
        event => event.contentBlockDelta?.delta?.text != null,
      );
      expect(firstText).toBeGreaterThanOrEqual(0);
      server.urls[streamUrl].response = {
        type: 'stream-chunks',
        chunks: [
          ...events
            .slice(0, firstText + 1)
            .map(event => `${JSON.stringify(event)}\n`),
          ...(withError
            ? [
                `${JSON.stringify({ modelStreamErrorException: { message: 'Stream failed' } })}\n`,
              ]
            : []),
        ],
      };
      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const parts = await convertReadableStreamToArray(stream);
      expect(parts.some(part => part.type === 'text-delta')).toBe(true);
      expect(parts.filter(part => part.type === 'error')).toHaveLength(
        withError ? 1 : 0,
      );
      expect(parts.filter(part => part.type === 'finish')).toEqual([
        expect.objectContaining({
          finishReason: {
            unified: withError ? 'error' : 'interrupted',
            raw: undefined,
          },
        }),
      ]);
    },
  );

  beforeEach(() => {
    mockOptions = {
      success: true,
      errorValue: undefined,
      validateSchema: false,
    };
  });

  vi.mock('./amazon-bedrock-event-stream-response-handler', () => ({
    createAmazonBedrockEventStreamResponseHandler: (schema: any) => {
      return async ({ response }: { response: Response }) => {
        let chunks: Array<{
          success: boolean;
          value?: any;
          error?: unknown;
          rawValue?: unknown;
        }> = [];
        if (mockOptions.success) {
          const text = await response.text();
          const values = text
            .split('\n')
            .filter(Boolean)
            .map(chunk => JSON.parse(chunk));
          chunks = mockOptions.validateSchema
            ? await Promise.all(
                values.map(value => safeValidateTypes({ value, schema })),
              )
            : values.map(value => ({
                success: true,
                value,
                rawValue: value,
              }));
        }
        const headers = Object.fromEntries<string>([...response.headers]);

        return {
          responseHeaders: headers,
          value: new ReadableStream({
            start(controller) {
              if (mockOptions.success) {
                chunks.forEach(chunk => controller.enqueue(chunk));
              } else {
                controller.enqueue({
                  success: false,
                  error: mockOptions.errorValue,
                });
              }
              controller.close();
            },
          }),
        };
      };
    },
  }));

  function setupMockEventStreamHandler(
    options: {
      success?: boolean;
      errorValue?: any;
      validateSchema?: boolean;
    } = { success: true },
  ) {
    mockOptions = { ...mockOptions, ...options };
  }

  it.each([
    ['schema_enforcement_failed', 'error', 0],
    ['tool_use', 'tool-calls', 1],
  ] as const)(
    'checks %s before releasing a strict Claude 5.6 tool call',
    async (stopReason, unified, count) => {
      setupMockEventStreamHandler({ validateSchema: true });
      const events = [
        { messageStart: { role: 'assistant' } },
        {
          contentBlockStart: {
            contentBlockIndex: 0,
            start: { toolUse: { toolUseId: 'call', name: 'lookup' } },
          },
        },
        {
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { toolUse: { input: '{}' } },
          },
        },
        { contentBlockStop: { contentBlockIndex: 0 } },
        { messageStop: { stopReason } },
        {
          metadata: {
            usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
          },
        },
      ];
      const model = new AmazonBedrockChatLanguageModel(
        'us.anthropic.claude-sonnet-5-6',
        {
          baseUrl: () => baseUrl,
          generateId: () => 'test-id',
          fetch: async () =>
            new Response(events.map(event => JSON.stringify(event)).join('\n')),
        },
      );
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'function',
            name: 'lookup',
            strict: true,
            inputSchema: {
              type: 'object',
              properties: {},
              additionalProperties: false,
            },
          },
        ],
      });
      const parts = await convertReadableStreamToArray(stream);
      expect(parts.filter(part => part.type === 'tool-call')).toHaveLength(
        count,
      );
      expect(parts.at(-1)).toMatchObject({
        type: 'finish',
        finishReason: { unified, raw: stopReason },
      });
    },
  );

  it.each(['amazonBedrock', 'bedrock'] as const)(
    'should ignore portable max without warnings in streams with explicit %s reasoning effort',
    async providerKey => {
      setupMockEventStreamHandler();
      server.urls[novaStreamUrl].response = {
        type: 'stream-chunks',
        chunks: [
          JSON.stringify({ messageStop: { stopReason: 'end_turn' } }) + '\n',
        ],
      };

      const { stream } = await novaModel.doStream({
        prompt: TEST_PROMPT,
        reasoning: 'max',
        maxOutputTokens: 1024,
        providerOptions: {
          [providerKey]: {
            reasoningConfig: { type: 'enabled', maxReasoningEffort: 'low' },
          },
        },
      });

      const parts = await convertReadableStreamToArray(stream);
      const body = await server.calls[0].requestBodyJson;
      expect(body.additionalModelRequestFields?.reasoningConfig).toEqual({
        type: 'enabled',
        maxReasoningEffort: 'low',
      });
      expect(body.inferenceConfig?.maxTokens).toBe(1024);
      expect(parts[0]).toEqual({ type: 'stream-start', warnings: [] });
    },
  );

  it.each(['high', 'max'] as const)(
    'should derive portable %s effort with type-only Nova 2 reasoningConfig in streams',
    async reasoning => {
      setupMockEventStreamHandler();
      server.urls[novaStreamUrl].response = {
        type: 'stream-chunks',
        chunks: [
          JSON.stringify({ messageStop: { stopReason: 'end_turn' } }) + '\n',
        ],
      };

      const { stream } = await novaModel.doStream({
        prompt: TEST_PROMPT,
        reasoning,
        providerOptions: {
          amazonBedrock: { reasoningConfig: { type: 'enabled' } },
        },
      });

      const parts = await convertReadableStreamToArray(stream);
      const body = await server.calls[0].requestBodyJson;
      expect(body.additionalModelRequestFields?.reasoningConfig).toEqual({
        type: 'enabled',
        maxReasoningEffort: 'high',
      });
      expect(parts[0]).toEqual({
        type: 'stream-start',
        warnings:
          reasoning === 'max'
            ? [
                {
                  type: 'compatibility',
                  feature: 'reasoning',
                  details:
                    'reasoning "max" is not directly supported by this model. mapped to effort "high".',
                },
              ]
            : [],
      });
    },
  );

  it.each([
    ['high', 'amazonBedrock'],
    ['high', 'bedrock'],
    ['max', 'amazonBedrock'],
    ['max', 'bedrock'],
  ] as const)(
    'should preserve a budget-only configuration with portable %s reasoning in %s streams',
    async (reasoning, providerKey) => {
      setupMockEventStreamHandler();
      server.urls[streamUrl].response = {
        type: 'stream-chunks',
        chunks: [
          JSON.stringify({ messageStop: { stopReason: 'end_turn' } }) + '\n',
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        reasoning,
        maxOutputTokens: 1024,
        providerOptions: {
          [providerKey]: { reasoningConfig: { budgetTokens: 5000 } },
        },
      });

      const parts = await convertReadableStreamToArray(stream);
      const body = await server.calls[0].requestBodyJson;
      expect(body.additionalModelRequestFields?.thinking).toEqual({
        type: 'enabled',
        budget_tokens: 5000,
      });
      expect(body.inferenceConfig?.maxTokens).toBe(6024);
      expect(parts[0]).toEqual({ type: 'stream-start', warnings: [] });
    },
  );

  describe('text', () => {
    beforeEach(() => {
      setupMockEventStreamHandler();
      prepareChunksFixtureResponse('amazon-bedrock-text');
    });

    it('should stream text deltas', async () => {
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
    });

    it('should expose the raw response headers', async () => {
      prepareChunksFixtureResponse('amazon-bedrock-text', {
        headers: { 'test-header': 'test-value' },
      });

      const result = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(result.response?.headers).toMatchInlineSnapshot(`
        {
          "cache-control": "no-cache",
          "connection": "keep-alive",
          "content-type": "text/event-stream",
          "test-header": "test-value",
        }
      `);
    });

    it('should return the request body', async () => {
      const result = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(result.request?.body).toMatchInlineSnapshot(`
        {
          "additionalModelRequestFields": undefined,
          "additionalModelResponseFieldPaths": [
            "/delta/stop_sequence",
          ],
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                },
              ],
              "role": "user",
            },
          ],
          "system": [
            {
              "text": "System Prompt",
            },
          ],
        }
      `);
    });
  });

  it('should accept citation deltas', async () => {
    setupMockEventStreamHandler({ validateSchema: true });
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 1,
            delta: {
              citation: {
                location: {
                  documentPage: {
                    documentIndex: 0,
                    start: 1,
                    end: 2,
                  },
                },
                sourceContent: [{ text: 'Source content' }],
                title: 'document',
              },
            },
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const parts = await convertReadableStreamToArray(stream);

    expect(parts.filter(part => part.type === 'error')).toEqual([]);
  });

  it('should map converse citation deltas to document source parts', async () => {
    setupMockEventStreamHandler({ validateSchema: true });
    const citedText = 'Refunds are available within 30 days of purchase.';
    const metadata = {
      citedText,
      documentIndex: 0,
      startCharIndex: 0,
      endCharIndex: 51,
    };
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: {
              citation: {
                title: 'policy',
                sourceContent: [{ text: citedText }],
                location: {
                  documentChar: { documentIndex: 0, start: 0, end: 51 },
                },
              },
            },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'You have 30 days' },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: ' to request a refund.' },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockStop: { contentBlockIndex: 0 },
        }) + '\n',
        JSON.stringify({
          messageStop: { stopReason: 'end_turn' },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: CITATION_PROMPT,
      includeRawChunks: false,
    });

    const parts = await convertReadableStreamToArray(stream);

    expect(parts.filter(part => part.type === 'error')).toEqual([]);
    expect(parts.filter(part => part.type === 'source')).toEqual([
      {
        type: 'source',
        sourceType: 'document',
        id: 'test-id',
        mediaType: 'text/plain',
        title: 'policy',
        filename: 'policy.txt',
        providerMetadata: documentCitationMetadata(metadata),
      },
    ]);
    expect(parts.find(part => part.type === 'text-end')).toEqual({
      type: 'text-end',
      id: '0',
      citations: [
        {
          citedText,
          source: {
            type: 'source',
            sourceType: 'document',
            id: '0',
            mediaType: 'text/plain',
            title: 'policy',
            filename: 'policy.txt',
            providerMetadata: documentCitationMetadata(metadata),
          },
        },
      ],
    });
    expect(
      parts.flatMap(part => (part.type === 'text-delta' ? [part.delta] : [])),
    ).toEqual(['You have 30 days', ' to request a refund.']);
  });

  it('should skip uncited documents when mapping citation deltas', async () => {
    setupMockEventStreamHandler({ validateSchema: true });
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: {
              citation: {
                title: 'report',
                sourceContent: [{ text: 'Revenue increased by 25%.' }],
                location: {
                  documentPage: { documentIndex: 0, start: 5, end: 6 },
                },
              },
            },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Revenue increased.' },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockStop: { contentBlockIndex: 0 },
        }) + '\n',
        JSON.stringify({
          messageStop: { stopReason: 'end_turn' },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'text/plain',
              filename: 'shipping.txt',
              data: { type: 'text', text: 'Order 42 shipped on Monday.' },
            },
          ],
        },
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'application/pdf',
              filename: 'report.pdf',
              data: { type: 'data', data: 'AAECAw==' },
              providerOptions: {
                bedrock: { citations: { enabled: true } },
              },
            },
            { type: 'text', text: 'Summarize the report. Cite the document.' },
          ],
        },
      ],
      includeRawChunks: false,
    });

    const parts = await convertReadableStreamToArray(stream);

    expect(parts.filter(part => part.type === 'error')).toEqual([]);
    expect(parts.filter(part => part.type === 'source')).toEqual([
      {
        type: 'source',
        sourceType: 'document',
        id: 'test-id',
        mediaType: 'application/pdf',
        title: 'report',
        filename: 'report.pdf',
        providerMetadata: documentCitationMetadata({
          citedText: 'Revenue increased by 25%.',
          documentIndex: 0,
          startPageNumber: 5,
          endPageNumber: 6,
        }),
      },
    ]);
  });

  it('should ignore malformed and partial citation deltas', async () => {
    setupMockEventStreamHandler({ validateSchema: true });
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { citation: 'not-an-object' },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { citation: { title: 5, location: 'bad' } },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { citation: { title: 'partial' } },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Still here' },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockStop: { contentBlockIndex: 0 },
        }) + '\n',
        JSON.stringify({
          messageStop: { stopReason: 'end_turn' },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });
    const parts = await convertReadableStreamToArray(stream);

    expect(parts.filter(part => part.type === 'error')).toEqual([]);
    expect(parts.filter(part => part.type === 'source')).toEqual([]);
    expect(
      parts.flatMap(part => (part.type === 'text-delta' ? [part.delta] : [])),
    ).toEqual(['Still here']);
  });

  describe('reasoning', () => {
    beforeEach(() => {
      setupMockEventStreamHandler();
      prepareChunksFixtureResponse('amazon-bedrock-reasoning');
    });

    it('should stream reasoning and text parts', async () => {
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        includeRawChunks: false,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
    });
  });

  it('should stream text deltas with metadata and usage', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 1,
            delta: { text: ', ' },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 2,
            delta: { text: 'World!' },
          },
        }) + '\n',
        JSON.stringify({
          metadata: {
            usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
            metrics: { latencyMs: 10 },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "Hello",
          "id": "0",
          "type": "text-delta",
        },
        {
          "id": "1",
          "type": "text-start",
        },
        {
          "delta": ", ",
          "id": "1",
          "type": "text-delta",
        },
        {
          "id": "2",
          "type": "text-start",
        },
        {
          "delta": "World!",
          "id": "2",
          "type": "text-delta",
        },
        {
          "finishReason": {
            "raw": "stop_sequence",
            "unified": "stop",
          },
          "type": "finish",
          "usage": {
            "inputTokens": {
              "cacheRead": 0,
              "cacheWrite": 0,
              "noCache": 4,
              "total": 4,
            },
            "outputTokens": {
              "reasoning": undefined,
              "text": 34,
              "total": 34,
            },
            "raw": {
              "inputTokens": 4,
              "outputTokens": 34,
              "totalTokens": 38,
            },
          },
        },
      ]
    `);
  });

  it('should stream tool deltas', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockStart: {
            contentBlockIndex: 0,
            start: {
              toolUse: { toolUseId: 'tool-use-id', name: 'test-tool' },
            },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { toolUse: { input: '{"value":' } },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { toolUse: { input: '"Sparkle Day"}' } },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockStop: { contentBlockIndex: 0 },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'tool_use',
          },
        }) + '\n',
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
      toolChoice: { type: 'tool', toolName: 'test-tool' },
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "tool-use-id",
          "toolName": "test-tool",
          "type": "tool-input-start",
        },
        {
          "delta": "{"value":",
          "id": "tool-use-id",
          "type": "tool-input-delta",
        },
        {
          "delta": ""Sparkle Day"}",
          "id": "tool-use-id",
          "type": "tool-input-delta",
        },
        {
          "id": "tool-use-id",
          "type": "tool-input-end",
        },
        {
          "input": "{"value":"Sparkle Day"}",
          "toolCallId": "tool-use-id",
          "toolName": "test-tool",
          "type": "tool-call",
        },
        {
          "finishReason": {
            "raw": "tool_use",
            "unified": "tool-calls",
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

  it('should stream parallel tool calls', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockStart: {
            contentBlockIndex: 0,
            start: {
              toolUse: { toolUseId: 'tool-use-id-1', name: 'test-tool-1' },
            },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { toolUse: { input: '{"value1":' } },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockStart: {
            contentBlockIndex: 1,
            start: {
              toolUse: { toolUseId: 'tool-use-id-2', name: 'test-tool-2' },
            },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 1,
            delta: { toolUse: { input: '{"value2":' } },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 1,
            delta: { toolUse: { input: '"Sparkle Day"}' } },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { toolUse: { input: '"Sparkle Day"}' } },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockStop: { contentBlockIndex: 0 },
        }) + '\n',
        JSON.stringify({
          contentBlockStop: { contentBlockIndex: 1 },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'tool_use',
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      tools: [
        {
          type: 'function',
          name: 'test-tool-1',
          inputSchema: {
            type: 'object',
            properties: { value1: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
        {
          type: 'function',
          name: 'test-tool-2',
          inputSchema: {
            type: 'object',
            properties: { value2: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
      toolChoice: { type: 'tool', toolName: 'test-tool' },
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "tool-use-id-1",
          "toolName": "test-tool-1",
          "type": "tool-input-start",
        },
        {
          "delta": "{"value1":",
          "id": "tool-use-id-1",
          "type": "tool-input-delta",
        },
        {
          "id": "tool-use-id-2",
          "toolName": "test-tool-2",
          "type": "tool-input-start",
        },
        {
          "delta": "{"value2":",
          "id": "tool-use-id-2",
          "type": "tool-input-delta",
        },
        {
          "delta": ""Sparkle Day"}",
          "id": "tool-use-id-2",
          "type": "tool-input-delta",
        },
        {
          "delta": ""Sparkle Day"}",
          "id": "tool-use-id-1",
          "type": "tool-input-delta",
        },
        {
          "id": "tool-use-id-1",
          "type": "tool-input-end",
        },
        {
          "input": "{"value1":"Sparkle Day"}",
          "toolCallId": "tool-use-id-1",
          "toolName": "test-tool-1",
          "type": "tool-call",
        },
        {
          "id": "tool-use-id-2",
          "type": "tool-input-end",
        },
        {
          "input": "{"value2":"Sparkle Day"}",
          "toolCallId": "tool-use-id-2",
          "toolName": "test-tool-2",
          "type": "tool-call",
        },
        {
          "finishReason": {
            "raw": "tool_use",
            "unified": "tool-calls",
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

  it('should handle error stream parts', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          internalServerException: {
            message: 'Internal Server Error',
            name: 'InternalServerException',
            $fault: 'server',
            $metadata: {},
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "error": {
            "code": undefined,
            "data": {
              "internalServerException": {
                "$fault": "server",
                "$metadata": {},
                "message": "Internal Server Error",
                "name": "InternalServerException",
              },
            },
            "isRetryable": true,
            "message": "Internal Server Error",
            "statusCode": 500,
            "type": "internalServerException",
          },
          "type": "error",
        },
        {
          "finishReason": {
            "raw": undefined,
            "unified": "error",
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

  it('should handle modelStreamErrorException error', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          modelStreamErrorException: {
            message: 'Model Stream Error',
            name: 'ModelStreamErrorException',
            $fault: 'server',
            $metadata: {},
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "error": {
            "code": undefined,
            "data": {
              "modelStreamErrorException": {
                "$fault": "server",
                "$metadata": {},
                "message": "Model Stream Error",
                "name": "ModelStreamErrorException",
              },
            },
            "isRetryable": true,
            "message": "Model Stream Error",
            "statusCode": 424,
            "type": "modelStreamErrorException",
          },
          "type": "error",
        },
        {
          "finishReason": {
            "raw": undefined,
            "unified": "error",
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

  it('should handle throttlingException error', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          throttlingException: {
            message: 'Throttling Error',
            name: 'ThrottlingException',
            $fault: 'server',
            $metadata: {},
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "error": {
            "code": undefined,
            "data": {
              "throttlingException": {
                "$fault": "server",
                "$metadata": {},
                "message": "Throttling Error",
                "name": "ThrottlingException",
              },
            },
            "isRetryable": true,
            "message": "Throttling Error",
            "statusCode": 429,
            "type": "throttlingException",
          },
          "type": "error",
        },
        {
          "finishReason": {
            "raw": undefined,
            "unified": "error",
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

  it('should handle validationException error', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          validationException: {
            message: 'Validation Error',
            name: 'ValidationException',
            $fault: 'server',
            $metadata: {},
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "error": {
            "code": undefined,
            "data": {
              "validationException": {
                "$fault": "server",
                "$metadata": {},
                "message": "Validation Error",
                "name": "ValidationException",
              },
            },
            "isRetryable": false,
            "message": "Validation Error",
            "statusCode": 400,
            "type": "validationException",
          },
          "type": "error",
        },
        {
          "finishReason": {
            "raw": undefined,
            "unified": "error",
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

  it('should handle failed chunk parsing', async () => {
    setupMockEventStreamHandler({
      success: false,
      errorValue: { message: 'Chunk Parsing Failed' },
    });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "error": {
            "message": "Chunk Parsing Failed",
          },
          "type": "error",
        },
        {
          "finishReason": {
            "raw": undefined,
            "unified": "error",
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

  it('should pass the messages and the model', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [],
    };

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "additionalModelResponseFieldPaths": [
          "/delta/stop_sequence",
        ],
        "messages": [
          {
            "content": [
              {
                "text": "Hello",
              },
            ],
            "role": "user",
          },
        ],
        "system": [
          {
            "text": "System Prompt",
          },
        ],
      }
    `);
  });

  it('should support guardrails', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [],
    };

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {
        bedrock: {
          guardrailConfig: {
            guardrailIdentifier: '-1',
            guardrailVersion: '1',
            trace: 'enabled',
            streamProcessingMode: 'async',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      messages: [{ role: 'user', content: [{ text: 'Hello' }] }],
      system: [{ text: 'System Prompt' }],
      guardrailConfig: {
        guardrailIdentifier: '-1',
        guardrailVersion: '1',
        trace: 'enabled',
        streamProcessingMode: 'async',
      },
    });
  });

  it('should accept the new `amazonBedrock` providerOptions key', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [],
    };

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {
        amazonBedrock: {
          guardrailConfig: {
            guardrailIdentifier: '-1',
            guardrailVersion: '1',
            trace: 'enabled',
            streamProcessingMode: 'async',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      guardrailConfig: {
        guardrailIdentifier: '-1',
        guardrailVersion: '1',
        trace: 'enabled',
        streamProcessingMode: 'async',
      },
    });
  });

  it('should prefer `amazonBedrock` providerOptions over the legacy `bedrock` key', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [],
    };

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {
        bedrock: {
          guardrailConfig: {
            guardrailIdentifier: 'legacy',
            guardrailVersion: '1',
          },
        },
        amazonBedrock: {
          guardrailConfig: {
            guardrailIdentifier: 'preferred',
            guardrailVersion: '2',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      guardrailConfig: {
        guardrailIdentifier: 'preferred',
        guardrailVersion: '2',
      },
    });
  });

  it('should send text parts as guardContent blocks in streaming requests', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [],
    };

    await model.doStream({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'What is the capital of Japan?',
              providerOptions: {
                bedrock: {
                  guardContent: true,
                  guardContentQualifiers: ['query'],
                },
              },
            },
          ],
        },
      ],
      includeRawChunks: false,
      providerOptions: {
        bedrock: {
          guardrailConfig: {
            guardrailIdentifier: '-1',
            guardrailVersion: '1',
            trace: 'enabled',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      messages: [
        {
          role: 'user',
          content: [
            {
              guardContent: {
                text: {
                  text: 'What is the capital of Japan?',
                  qualifiers: ['query'],
                },
              },
            },
          ],
        },
      ],
      guardrailConfig: {
        guardrailIdentifier: '-1',
        guardrailVersion: '1',
        trace: 'enabled',
      },
    });
  });

  it('should map guardrail_intervened messageStop to a content-filter finish reason in streaming', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Sorry, the model cannot answer this question.' },
          },
        }) + '\n',
        JSON.stringify({
          metadata: {
            usage: { inputTokens: 18, outputTokens: 12, totalTokens: 30 },
            metrics: { latencyMs: 412 },
            trace: {
              guardrail: {
                inputAssessment: {
                  '1abcd2ef34gh': {
                    topicPolicy: {
                      topics: [
                        {
                          action: 'BLOCKED' as const,
                          name: 'Restricted topic',
                          type: 'DENY' as const,
                        },
                      ],
                    },
                  },
                },
              },
            },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: { stopReason: 'guardrail_intervened' },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Tell me something restricted.',
              providerOptions: {
                bedrock: {
                  guardContent: true,
                  guardContentQualifiers: ['query'],
                },
              },
            },
          ],
        },
      ],
      includeRawChunks: false,
    });

    const chunks = await convertReadableStreamToArray(stream);
    const finish = chunks.find(c => c.type === 'finish');

    expect(finish?.finishReason).toMatchInlineSnapshot(`
      {
        "raw": "guardrail_intervened",
        "unified": "content-filter",
      }
    `);
    expect(finish?.providerMetadata?.bedrock.trace).toMatchInlineSnapshot(`
      {
        "guardrail": {
          "inputAssessment": {
            "1abcd2ef34gh": {
              "topicPolicy": {
                "topics": [
                  {
                    "action": "BLOCKED",
                    "name": "Restricted topic",
                    "type": "DENY",
                  },
                ],
              },
            },
          },
        },
      }
    `);
  });

  it('should include trace information in providerMetadata', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          metadata: {
            usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
            metrics: { latencyMs: 10 },
            trace: mockTrace,
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "Hello",
          "id": "0",
          "type": "text-delta",
        },
        {
          "finishReason": {
            "raw": "stop_sequence",
            "unified": "stop",
          },
          "providerMetadata": {
            "amazonBedrock": {
              "trace": {
                "guardrail": {
                  "inputAssessment": {
                    "1abcd2ef34gh": {
                      "contentPolicy": {
                        "filters": [
                          {
                            "action": "BLOCKED",
                            "confidence": "LOW",
                            "type": "INSULTS",
                          },
                        ],
                      },
                      "wordPolicy": {
                        "managedWordLists": [
                          {
                            "action": "BLOCKED",
                            "match": "<rude word>",
                            "type": "PROFANITY",
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
            "bedrock": {
              "trace": {
                "guardrail": {
                  "inputAssessment": {
                    "1abcd2ef34gh": {
                      "contentPolicy": {
                        "filters": [
                          {
                            "action": "BLOCKED",
                            "confidence": "LOW",
                            "type": "INSULTS",
                          },
                        ],
                      },
                      "wordPolicy": {
                        "managedWordLists": [
                          {
                            "action": "BLOCKED",
                            "match": "<rude word>",
                            "type": "PROFANITY",
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
          },
          "type": "finish",
          "usage": {
            "inputTokens": {
              "cacheRead": 0,
              "cacheWrite": 0,
              "noCache": 4,
              "total": 4,
            },
            "outputTokens": {
              "reasoning": undefined,
              "text": 34,
              "total": 34,
            },
            "raw": {
              "inputTokens": 4,
              "outputTokens": 34,
              "totalTokens": 38,
            },
          },
        },
      ]
    `);
  });

  it('should include stop_sequence in provider metadata', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          metadata: {
            usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
            additionalModelResponseFields: { delta: { stop_sequence: 'STOP' } },
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      stopSequences: ['STOP'],
    });

    const chunks = await convertReadableStreamToArray(stream);

    expect(chunks.filter(chunk => chunk.type === 'finish'))
      .toMatchInlineSnapshot(`
        [
          {
            "finishReason": {
              "raw": "stop_sequence",
              "unified": "stop",
            },
            "providerMetadata": {
              "amazonBedrock": {
                "stopSequence": "STOP",
              },
              "bedrock": {
                "stopSequence": "STOP",
              },
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 4,
                "total": 4,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": 34,
                "total": 34,
              },
              "raw": {
                "inputTokens": 4,
                "outputTokens": 34,
                "totalTokens": 38,
              },
            },
          },
        ]
      `);
  });

  it('should correctly parse delta.stop_sequence structure in streaming with additional fields', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Response' },
          },
        }) + '\n',
        JSON.stringify({
          metadata: {
            usage: { inputTokens: 5, outputTokens: 10, totalTokens: 15 },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
            additionalModelResponseFields: {
              delta: {
                stop_sequence: 'CUSTOM_END',
              },
              // Additional fields that might be present
              otherField: 'value',
            },
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      stopSequences: ['CUSTOM_END'],
    });

    const chunks = await convertReadableStreamToArray(stream);
    const finishChunk = chunks.find(chunk => chunk.type === 'finish');

    expect(finishChunk?.providerMetadata?.bedrock?.stopSequence).toBe(
      'CUSTOM_END',
    );
    expect(finishChunk?.finishReason).toEqual({
      unified: 'stop',
      raw: 'stop_sequence',
    });
  });

  it('should include response headers in rawResponse', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      headers: {
        'x-amzn-requestid': 'test-request-id',
        'x-amzn-trace-id': 'test-trace-id',
      },
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    const result = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(result.response?.headers).toEqual({
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'content-type': 'text/event-stream',
      'x-amzn-requestid': 'test-request-id',
      'x-amzn-trace-id': 'test-trace-id',
    });
  });

  it('should extract response metadata', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      headers: {
        'x-amzn-requestid': 'test-request-id',
        date: 'Wed, 01 Jan 2025 00:00:00 GMT',
      },
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'end_turn',
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const parts = await convertReadableStreamToArray(stream);
    const metadata = parts.find(p => p.type === 'response-metadata');

    expect(metadata).toMatchInlineSnapshot(`
      {
        "id": "test-request-id",
        "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
        "timestamp": 2025-01-01T00:00:00.000Z,
        "type": "response-metadata",
      }
    `);
  });

  it('should properly combine headers from all sources', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      headers: {
        'x-amzn-requestid': 'test-request-id',
        'x-amzn-trace-id': 'test-trace-id',
      },
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    const optionsHeaders = {
      'options-header': 'options-value',
      'shared-header': 'options-shared',
    };

    const model = new AmazonBedrockChatLanguageModel(modelId, {
      baseUrl: () => baseUrl,
      headers: {
        'model-header': 'model-value',
        'shared-header': 'model-shared',
      },
      fetch: injectFetchHeaders({
        'options-header': 'options-value',
        'model-header': 'model-value',
        'shared-header': 'options-shared',
        'signed-header': 'signed-value',
        authorization: 'AWS4-HMAC-SHA256...',
      }),
      generateId: () => 'test-id',
    });

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      headers: optionsHeaders,
    });

    const requestHeaders = server.calls[0].requestHeaders;
    expect(requestHeaders['options-header']).toBe('options-value');
    expect(requestHeaders['model-header']).toBe('model-value');
    expect(requestHeaders['signed-header']).toBe('signed-value');
    expect(requestHeaders['authorization']).toBe('AWS4-HMAC-SHA256...');
    expect(requestHeaders['shared-header']).toBe('options-shared');
  });

  it('should work with partial headers', async () => {
    setupMockEventStreamHandler();
    const model = new AmazonBedrockChatLanguageModel(modelId, {
      baseUrl: () => baseUrl,
      headers: {
        'model-header': 'model-value',
      },
      fetch: injectFetchHeaders({
        'model-header': 'model-value',
        'signed-header': 'signed-value',
        authorization: 'AWS4-HMAC-SHA256...',
      }),
      generateId: () => 'test-id',
    });

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const requestHeaders = server.calls[0].requestHeaders;
    expect(requestHeaders['model-header']).toBe('model-value');
    expect(requestHeaders['signed-header']).toBe('signed-value');
    expect(requestHeaders['authorization']).toBe('AWS4-HMAC-SHA256...');
  });

  it('should include providerOptions in the request for streaming calls', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Dummy' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: { stopReason: 'stop_sequence' },
        }) + '\n',
      ],
    };

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {
        bedrock: {
          foo: 'bar',
        },
      },
    });

    // Verify the outgoing request body includes "foo" at the top level.
    const body = await server.calls[0].requestBodyJson;
    expect(body).toMatchObject({ foo: 'bar' });
  });

  it('should include cache token usage in providerMetadata', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          metadata: {
            usage: {
              inputTokens: 4,
              outputTokens: 34,
              totalTokens: 38,
              cacheReadInputTokens: 2,
              cacheWriteInputTokens: 3,
            },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "Hello",
          "id": "0",
          "type": "text-delta",
        },
        {
          "finishReason": {
            "raw": "stop_sequence",
            "unified": "stop",
          },
          "providerMetadata": {
            "amazonBedrock": {
              "usage": {
                "cacheWriteInputTokens": 3,
              },
            },
            "bedrock": {
              "usage": {
                "cacheWriteInputTokens": 3,
              },
            },
          },
          "type": "finish",
          "usage": {
            "inputTokens": {
              "cacheRead": 2,
              "cacheWrite": 3,
              "noCache": 4,
              "total": 9,
            },
            "outputTokens": {
              "reasoning": undefined,
              "text": 34,
              "total": 34,
            },
            "raw": {
              "cacheReadInputTokens": 2,
              "cacheWriteInputTokens": 3,
              "inputTokens": 4,
              "outputTokens": 34,
              "totalTokens": 38,
            },
          },
        },
      ]
    `);
  });

  it('should include performanceConfig in providerMetadata', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          metadata: {
            usage: {
              inputTokens: 4,
              outputTokens: 34,
            },
            performanceConfig: { latency: 'optimized' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: { stopReason: 'end_turn' },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const parts = await convertReadableStreamToArray(stream);
    const finish = parts.find(p => p.type === 'finish');
    expect(finish?.providerMetadata).toMatchInlineSnapshot(`
      {
        "amazonBedrock": {
          "performanceConfig": {
            "latency": "optimized",
          },
        },
        "bedrock": {
          "performanceConfig": {
            "latency": "optimized",
          },
        },
      }
    `);
  });

  it('should include serviceTier in providerMetadata', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          metadata: {
            usage: {
              inputTokens: 4,
              outputTokens: 34,
            },
            serviceTier: { type: 'on-demand' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: { stopReason: 'end_turn' },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const parts = await convertReadableStreamToArray(stream);
    const finish = parts.find(p => p.type === 'finish');
    expect(finish?.providerMetadata).toMatchInlineSnapshot(`
      {
        "amazonBedrock": {
          "serviceTier": {
            "type": "on-demand",
          },
        },
        "bedrock": {
          "serviceTier": {
            "type": "on-demand",
          },
        },
      }
    `);
  });

  it('should include cacheDetails in providerMetadata', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          metadata: {
            usage: {
              inputTokens: 4,
              outputTokens: 34,
              cacheDetails: [{ inputTokens: 100, ttl: 'T5M' }],
            },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: { stopReason: 'end_turn' },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const parts = await convertReadableStreamToArray(stream);
    const finish = parts.find(p => p.type === 'finish');
    expect(finish?.providerMetadata).toMatchInlineSnapshot(`
      {
        "amazonBedrock": {
          "usage": {
            "cacheDetails": [
              {
                "inputTokens": 100,
                "ttl": "T5M",
              },
            ],
          },
        },
        "bedrock": {
          "usage": {
            "cacheDetails": [
              {
                "inputTokens": 100,
                "ttl": "T5M",
              },
            ],
          },
        },
      }
    `);
  });

  it('should handle system messages with cache points', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    await model.doStream({
      prompt: [
        {
          role: 'system',
          content: 'System Prompt',
          providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
        },
        { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
      ],
      includeRawChunks: false,
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      system: [{ text: 'System Prompt' }, { cachePoint: { type: 'default' } }],
      messages: [{ role: 'user', content: [{ text: 'Hello' }] }],
    });
  });

  it('should stream reasoning text deltas', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: {
              reasoningContent: { text: 'I am thinking' },
            },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: {
              reasoningContent: { text: ' about this problem...' },
            },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: {
              reasoningContent: { signature: 'abc123signature' },
            },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 1,
            delta: { text: 'Based on my reasoning, the answer is 42.' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "reasoning-start",
        },
        {
          "delta": "I am thinking",
          "id": "0",
          "type": "reasoning-delta",
        },
        {
          "delta": " about this problem...",
          "id": "0",
          "type": "reasoning-delta",
        },
        {
          "delta": "",
          "id": "0",
          "providerMetadata": {
            "amazonBedrock": {
              "signature": "abc123signature",
            },
            "bedrock": {
              "signature": "abc123signature",
            },
          },
          "type": "reasoning-delta",
        },
        {
          "id": "1",
          "type": "text-start",
        },
        {
          "delta": "Based on my reasoning, the answer is 42.",
          "id": "1",
          "type": "text-delta",
        },
        {
          "finishReason": {
            "raw": "stop_sequence",
            "unified": "stop",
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

  it('should stream redacted reasoning', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: {
              reasoningContent: { data: 'redacted-reasoning-data' },
            },
          },
        }) + '\n',
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 1,
            delta: { text: 'Here is my answer.' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "reasoning-start",
        },
        {
          "delta": "",
          "id": "0",
          "providerMetadata": {
            "amazonBedrock": {
              "redactedData": "redacted-reasoning-data",
            },
            "bedrock": {
              "redactedData": "redacted-reasoning-data",
            },
          },
          "type": "reasoning-delta",
        },
        {
          "id": "1",
          "type": "text-start",
        },
        {
          "delta": "Here is my answer.",
          "id": "1",
          "type": "text-delta",
        },
        {
          "finishReason": {
            "raw": "stop_sequence",
            "unified": "stop",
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

  it('should include raw chunks when includeRawChunks is true', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: true,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "rawValue": {
            "contentBlockDelta": {
              "contentBlockIndex": 0,
              "delta": {
                "text": "Hello",
              },
            },
          },
          "type": "raw",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "Hello",
          "id": "0",
          "type": "text-delta",
        },
        {
          "rawValue": {
            "messageStop": {
              "stopReason": "stop_sequence",
            },
          },
          "type": "raw",
        },
        {
          "finishReason": {
            "raw": "stop_sequence",
            "unified": "stop",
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

  it.each(['portable', 'explicit'] as const)(
    'should omit disabled thinking on Claude 3 in streams for %s configuration',
    async source => {
      setupMockEventStreamHandler();
      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        ...(source === 'portable'
          ? { reasoning: 'none' as const }
          : {
              providerOptions: {
                amazonBedrock: { reasoningConfig: { type: 'disabled' } },
              },
            }),
      });

      const parts = await convertReadableStreamToArray(stream);
      const body = await server.calls[0].requestBodyJson;
      expect(body.additionalModelRequestFields).toBeUndefined();
      expect(parts[0]).toEqual({ type: 'stream-start', warnings: [] });
    },
  );

  it('should transform reasoningConfig to thinking in stream requests', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          contentBlockDelta: {
            contentBlockIndex: 0,
            delta: { text: 'Hello' },
          },
        }) + '\n',
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    await model.doStream({
      prompt: TEST_PROMPT,
      maxOutputTokens: 100,
      includeRawChunks: false,
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            type: 'enabled',
            budgetTokens: 2000,
          },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    // Should contain thinking in additionalModelRequestFields
    expect(requestBody).toMatchObject({
      additionalModelRequestFields: {
        thinking: {
          type: 'enabled',
          budget_tokens: 2000,
        },
      },
      inferenceConfig: {
        maxTokens: 2100,
      },
    });

    // Should NOT contain reasoningConfig at the top level
    expect(requestBody).not.toHaveProperty('reasoningConfig');
  });

  it('merges user additionalModelRequestFields with derived thinking (stream)', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {
        bedrock: {
          reasoningConfig: { type: 'enabled', budgetTokens: 500 },
          additionalModelRequestFields: { foo: 'bar', custom: 42 },
        },
      },
    });

    const body = await server.calls[0].requestBodyJson;
    expect(body).not.toHaveProperty('reasoningConfig');
    expect(body.additionalModelRequestFields).toMatchObject({
      foo: 'bar',
      custom: 42,
      thinking: { type: 'enabled', budget_tokens: 500 },
    });
  });

  it('should pass serviceTier provider option in stream requests', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {
        bedrock: {
          serviceTier: 'priority',
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody).toMatchObject({
      serviceTier: {
        type: 'priority',
      },
    });
    expect(
      requestBody.additionalModelRequestFields?.serviceTier,
    ).toBeUndefined();
  });

  it('should pass requestMetadata in stream requests', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          messageStop: { stopReason: 'stop_sequence' },
        }) + '\n',
      ],
    };

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {
        amazonBedrock: {
          requestMetadata: { team: 'search', environment: 'prod' },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody).toMatchObject({
      requestMetadata: { team: 'search', environment: 'prod' },
    });
    expect(
      requestBody.additionalModelRequestFields?.requestMetadata,
    ).toBeUndefined();
  });

  it('should omit requestMetadata from stream requests when not provided', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          messageStop: { stopReason: 'stop_sequence' },
        }) + '\n',
      ],
    };

    await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {},
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.requestMetadata).toBeUndefined();
  });

  it('should handle JSON response format in streaming', async () => {
    setupMockEventStreamHandler();
    prepareChunksFixtureResponse('amazon-bedrock-json-tool.1');

    const { stream } = await model.doStream({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Generate JSON' }] },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { value: { type: 'string' } },
          required: ['value'],
        },
      },
      includeRawChunks: false,
    });

    expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "{"value":"test"}",
          "id": "0",
          "type": "text-delta",
        },
        {
          "id": "0",
          "type": "text-end",
        },
        {
          "finishReason": {
            "raw": "tool_use",
            "unified": "stop",
          },
          "providerMetadata": {
            "amazonBedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
            },
            "bedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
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

  it('should include text content before JSON tool call in streaming', async () => {
    setupMockEventStreamHandler();
    prepareChunksFixtureResponse('amazon-bedrock-json-tool.2');

    const { stream } = await model.doStream({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Generate JSON' }] },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { value: { type: 'string' } },
          required: ['value'],
        },
      },
      includeRawChunks: false,
    });

    const result = await convertReadableStreamToArray(stream);

    // Text before JSON tool call should be streamed normally
    expect(result).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "Let me generate",
          "id": "0",
          "type": "text-delta",
        },
        {
          "delta": " that JSON for you.",
          "id": "0",
          "type": "text-delta",
        },
        {
          "id": "1",
          "type": "text-start",
        },
        {
          "delta": "{"value":"test"}",
          "id": "1",
          "type": "text-delta",
        },
        {
          "id": "1",
          "type": "text-end",
        },
        {
          "finishReason": {
            "raw": "tool_use",
            "unified": "stop",
          },
          "providerMetadata": {
            "amazonBedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
            },
            "bedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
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

  it('should stream text introduction before JSON-only response', async () => {
    setupMockEventStreamHandler();
    prepareChunksFixtureResponse('amazon-bedrock-json-only-text-first.1');

    const { stream } = await model.doStream({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Return name data' }] },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
          $schema: 'http://json-schema.org/draft-07/schema#',
        },
      },
      includeRawChunks: false,
    });

    const result = await convertReadableStreamToArray(stream);

    // Should emit text events for "Here is your data:" followed by JSON output as text
    expect(result).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "Here is your data:",
          "id": "0",
          "type": "text-delta",
        },
        {
          "id": "0",
          "type": "text-end",
        },
        {
          "id": "1",
          "type": "text-start",
        },
        {
          "delta": "{"name":"John"}",
          "id": "1",
          "type": "text-delta",
        },
        {
          "id": "1",
          "type": "text-end",
        },
        {
          "finishReason": {
            "raw": "tool_use",
            "unified": "stop",
          },
          "providerMetadata": {
            "amazonBedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
            },
            "bedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
            },
          },
          "type": "finish",
          "usage": {
            "inputTokens": {
              "cacheRead": 0,
              "cacheWrite": 0,
              "noCache": 100,
              "total": 100,
            },
            "outputTokens": {
              "reasoning": undefined,
              "text": 20,
              "total": 20,
            },
            "raw": {
              "inputTokens": 100,
              "outputTokens": 20,
              "totalTokens": 120,
            },
          },
        },
      ]
    `);
  });

  it('should include multiple text blocks before JSON tool call in streaming', async () => {
    setupMockEventStreamHandler();
    prepareChunksFixtureResponse('amazon-bedrock-json-tool.3');

    const { stream } = await model.doStream({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Generate data' }] },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { result: { type: 'number' } },
          required: ['result'],
        },
      },
      includeRawChunks: false,
    });

    const result = await convertReadableStreamToArray(stream);

    // All text blocks before the JSON tool call should be streamed
    expect(result).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "First text block.",
          "id": "0",
          "type": "text-delta",
        },
        {
          "id": "1",
          "type": "text-start",
        },
        {
          "delta": "Second text block.",
          "id": "1",
          "type": "text-delta",
        },
        {
          "id": "2",
          "type": "text-start",
        },
        {
          "delta": "Third block.",
          "id": "2",
          "type": "text-delta",
        },
        {
          "id": "3",
          "type": "text-start",
        },
        {
          "delta": "{"result":42}",
          "id": "3",
          "type": "text-delta",
        },
        {
          "id": "3",
          "type": "text-end",
        },
        {
          "finishReason": {
            "raw": "tool_use",
            "unified": "stop",
          },
          "providerMetadata": {
            "amazonBedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
            },
            "bedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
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

  it('should handle regular tool call before JSON tool call in streaming', async () => {
    setupMockEventStreamHandler();
    prepareChunksFixtureResponse('amazon-bedrock-json-with-tool.1');

    const { stream } = await model.doStream({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Test' }] }],
      tools: [
        {
          type: 'function',
          name: 'get-weather',
          inputSchema: {
            type: 'object',
            properties: { location: { type: 'string' } },
            required: ['location'],
          },
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { result: { type: 'string' } },
          required: ['result'],
        },
      },
      includeRawChunks: false,
    });

    const result = await convertReadableStreamToArray(stream);

    // Should include text, regular tool, text, then JSON as text
    expect(result).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "Calling a tool first.",
          "id": "0",
          "type": "text-delta",
        },
        {
          "id": "tool-1",
          "toolName": "get-weather",
          "type": "tool-input-start",
        },
        {
          "delta": "{"location":"SF"}",
          "id": "tool-1",
          "type": "tool-input-delta",
        },
        {
          "id": "tool-1",
          "type": "tool-input-end",
        },
        {
          "input": "{"location":"SF"}",
          "toolCallId": "tool-1",
          "toolName": "get-weather",
          "type": "tool-call",
        },
        {
          "id": "2",
          "type": "text-start",
        },
        {
          "delta": "Now JSON.",
          "id": "2",
          "type": "text-delta",
        },
        {
          "id": "3",
          "type": "text-start",
        },
        {
          "delta": "{"result":"data"}",
          "id": "3",
          "type": "text-delta",
        },
        {
          "id": "3",
          "type": "text-end",
        },
        {
          "finishReason": {
            "raw": "tool_use",
            "unified": "stop",
          },
          "providerMetadata": {
            "amazonBedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
            },
            "bedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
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

  it('should handle multiple regular tool calls before JSON tool call in streaming', async () => {
    setupMockEventStreamHandler();
    prepareChunksFixtureResponse('amazon-bedrock-json-with-tools.1');

    const { stream } = await model.doStream({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Test' }] }],
      tools: [
        {
          type: 'function',
          name: 'tool-a',
          inputSchema: {
            type: 'object',
            properties: { a: { type: 'string' } },
          },
        },
        {
          type: 'function',
          name: 'tool-b',
          inputSchema: {
            type: 'object',
            properties: { b: { type: 'string' } },
          },
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { final: { type: 'string' } },
          required: ['final'],
        },
      },
      includeRawChunks: false,
    });

    const result = await convertReadableStreamToArray(stream);

    // Should preserve all content in order
    expect(result).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "Multiple tools.",
          "id": "0",
          "type": "text-delta",
        },
        {
          "id": "tool-1",
          "toolName": "tool-a",
          "type": "tool-input-start",
        },
        {
          "delta": "{"a":"1"}",
          "id": "tool-1",
          "type": "tool-input-delta",
        },
        {
          "id": "tool-1",
          "type": "tool-input-end",
        },
        {
          "input": "{"a":"1"}",
          "toolCallId": "tool-1",
          "toolName": "tool-a",
          "type": "tool-call",
        },
        {
          "id": "tool-2",
          "toolName": "tool-b",
          "type": "tool-input-start",
        },
        {
          "delta": "{"b":"2"}",
          "id": "tool-2",
          "type": "tool-input-delta",
        },
        {
          "id": "tool-2",
          "type": "tool-input-end",
        },
        {
          "input": "{"b":"2"}",
          "toolCallId": "tool-2",
          "toolName": "tool-b",
          "type": "tool-call",
        },
        {
          "id": "3",
          "type": "text-start",
        },
        {
          "delta": "Final JSON.",
          "id": "3",
          "type": "text-delta",
        },
        {
          "id": "4",
          "type": "text-start",
        },
        {
          "delta": "{"final":"result"}",
          "id": "4",
          "type": "text-delta",
        },
        {
          "id": "4",
          "type": "text-end",
        },
        {
          "finishReason": {
            "raw": "tool_use",
            "unified": "stop",
          },
          "providerMetadata": {
            "amazonBedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
            },
            "bedrock": {
              "isJsonResponseFromTool": true,
              "stopSequence": null,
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

  it('should stream text, then regular tool calls, with JSON response format available', async () => {
    setupMockEventStreamHandler();
    prepareChunksFixtureResponse(
      'amazon-bedrock-json-tool-text-then-weather-then-json.1',
    );

    const { stream } = await model.doStream({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: "What's 2+2? Also check the weather in San Francisco and London.",
            },
          ],
        },
      ],
      tools: [
        {
          type: 'function',
          name: 'weather',
          inputSchema: {
            type: 'object',
            properties: { location: { type: 'string' } },
            required: ['location'],
          },
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            locations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  location: { type: 'string' },
                  temperature: { type: 'number' },
                },
              },
            },
          },
        },
      },
      includeRawChunks: false,
    });

    const result = await convertReadableStreamToArray(stream);

    // Should show: text answer, then tool calls (not JSON tool)
    expect(result).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
          "type": "response-metadata",
        },
        {
          "id": "0",
          "type": "text-start",
        },
        {
          "delta": "2 + 2 equals 4. Now let me check",
          "id": "0",
          "type": "text-delta",
        },
        {
          "delta": " the weather for you.",
          "id": "0",
          "type": "text-delta",
        },
        {
          "id": "0",
          "type": "text-end",
        },
        {
          "id": "weather-tool-1",
          "toolName": "weather",
          "type": "tool-input-start",
        },
        {
          "delta": "{"location":",
          "id": "weather-tool-1",
          "type": "tool-input-delta",
        },
        {
          "delta": ""San Francisco"}",
          "id": "weather-tool-1",
          "type": "tool-input-delta",
        },
        {
          "id": "weather-tool-1",
          "type": "tool-input-end",
        },
        {
          "input": "{"location":"San Francisco"}",
          "toolCallId": "weather-tool-1",
          "toolName": "weather",
          "type": "tool-call",
        },
        {
          "id": "weather-tool-2",
          "toolName": "weather",
          "type": "tool-input-start",
        },
        {
          "delta": "{"location":"London"}",
          "id": "weather-tool-2",
          "type": "tool-input-delta",
        },
        {
          "id": "weather-tool-2",
          "type": "tool-input-end",
        },
        {
          "input": "{"location":"London"}",
          "toolCallId": "weather-tool-2",
          "toolName": "weather",
          "type": "tool-call",
        },
        {
          "finishReason": {
            "raw": "tool_use",
            "unified": "tool-calls",
          },
          "type": "finish",
          "usage": {
            "inputTokens": {
              "cacheRead": 0,
              "cacheWrite": 0,
              "noCache": 500,
              "total": 500,
            },
            "outputTokens": {
              "reasoning": undefined,
              "text": 100,
              "total": 100,
            },
            "raw": {
              "inputTokens": 500,
              "outputTokens": 100,
              "totalTokens": 600,
            },
          },
        },
      ]
    `);
  });

  it('should warn when Anthropic model receives maxReasoningEffort in stream', async () => {
    setupMockEventStreamHandler();
    server.urls[streamUrl].response = {
      type: 'stream-chunks',
      chunks: [
        JSON.stringify({
          messageStop: {
            stopReason: 'stop_sequence',
          },
        }) + '\n',
      ],
    };

    const result = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            type: 'enabled',
            maxReasoningEffort: 'medium',
          },
        },
      },
    });

    await convertReadableStreamToArray(result.stream);

    const requestBody = await server.calls[0].requestBodyJson;
    expect(
      requestBody.additionalModelRequestFields?.reasoningConfig,
    ).toBeUndefined();
  });

  it('should support tool calls with empty input (no arguments)', async () => {
    setupMockEventStreamHandler();
    prepareChunksFixtureResponse('amazon-bedrock-tool-no-args');

    const { stream } = await model.doStream({
      tools: [
        {
          type: 'function',
          name: 'updateIssueList',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const result = await convertReadableStreamToArray(stream);

    const toolCallPart = result.find(part => part.type === 'tool-call');
    expect(toolCallPart).toBeDefined();
    expect(toolCallPart?.input).toBe('{}');
  });
});

describe('doGenerate', () => {
  it('should generate an ID when toolUseId is empty', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                toolUse: {
                  toolUseId: '',
                  name: 'test-tool',
                  input: { value: 'test' },
                },
              },
            ],
          },
        },
        stopReason: 'tool_use',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    };

    const result = await model.doGenerate({ prompt: TEST_PROMPT });

    expect(result.content).toContainEqual({
      type: 'tool-call',
      toolCallId: 'test-id',
      toolName: 'test-tool',
      input: '{"value":"test"}',
      providerMetadata: undefined,
    });
  });

  describe('text', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('amazon-bedrock-text');
    });

    it('should extract text response', async () => {
      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result).toMatchSnapshot();
    });

    it('should extract text from citation content', async () => {
      server.urls[generateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              role: 'assistant',
              content: [
                {
                  citationsContent: {
                    content: [{ text: 'Citation ' }, { text: 'response' }],
                    citations: [],
                  },
                },
              ],
            },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
        },
      };

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result.content).toEqual([
        { type: 'text', text: 'Citation ' },
        { type: 'text', text: 'response' },
      ]);
    });

    it.each([undefined, null])(
      'should ignore citation content when generated content is %s',
      async generatedContent => {
        server.urls[generateUrl].response = {
          type: 'json-value',
          body: {
            output: {
              message: {
                role: 'assistant',
                content: [
                  {
                    citationsContent: {
                      content: generatedContent,
                      citations: [],
                    },
                  },
                ],
              },
            },
            stopReason: 'end_turn',
            usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
          },
        };

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.content).toEqual([]);
      },
    );

    it('should ignore citation generated content without text', async () => {
      server.urls[generateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              role: 'assistant',
              content: [
                {
                  citationsContent: {
                    content: [{}, { text: null }, { text: 'Response' }],
                    citations: [],
                  },
                },
              ],
            },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
        },
      };

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result.content).toEqual([{ type: 'text', text: 'Response' }]);
    });

    it('should prefer regular text when citation content is also present', async () => {
      server.urls[generateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              role: 'assistant',
              content: [
                {
                  text: 'Canonical response',
                  citationsContent: {
                    content: [{ text: 'Duplicate response' }],
                    citations: [],
                  },
                },
              ],
            },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
        },
      };

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result.content).toEqual([
        { type: 'text', text: 'Canonical response' },
      ]);
    });

    it('should map converse document citations to source parts', async () => {
      const citedText = 'Refunds are available within 30 days of purchase.';
      server.urls[generateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              role: 'assistant',
              content: [
                {
                  citationsContent: {
                    content: [
                      { text: 'You have 30 days to request a refund.' },
                    ],
                    citations: [
                      {
                        title: 'policy',
                        sourceContent: [{ text: citedText }],
                        location: {
                          documentChar: {
                            documentIndex: 0,
                            start: 0,
                            end: 51,
                          },
                        },
                      },
                      {
                        title: 'report',
                        sourceContent: [{ text: 'Revenue increased by 25%.' }],
                        location: {
                          documentPage: {
                            documentIndex: 1,
                            start: 5,
                            end: 6,
                          },
                        },
                      },
                      {
                        title: 'policy',
                        sourceContent: [{ text: 'within 30 days' }],
                        location: {
                          documentChunk: {
                            documentIndex: 0,
                            start: 2,
                            end: 3,
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 20, outputTokens: 12, totalTokens: 32 },
        },
      };

      const result = await model.doGenerate({
        prompt: CITATION_PROMPT,
      });

      const charMetadata = {
        citedText,
        documentIndex: 0,
        startCharIndex: 0,
        endCharIndex: 51,
      };
      const pageMetadata = {
        citedText: 'Revenue increased by 25%.',
        documentIndex: 1,
        startPageNumber: 5,
        endPageNumber: 6,
      };
      const chunkMetadata = {
        citedText: 'within 30 days',
        documentIndex: 0,
        startChunkIndex: 2,
        endChunkIndex: 3,
      };

      expect(result.content).toEqual([
        {
          type: 'text',
          text: 'You have 30 days to request a refund.',
          citations: [
            {
              citedText,
              source: {
                type: 'source',
                sourceType: 'document',
                id: '0',
                mediaType: 'text/plain',
                title: 'policy',
                filename: 'policy.txt',
                providerMetadata: documentCitationMetadata(charMetadata),
              },
            },
            {
              citedText: 'Revenue increased by 25%.',
              source: {
                type: 'source',
                sourceType: 'document',
                id: '1',
                mediaType: 'application/pdf',
                title: 'report',
                filename: 'report.pdf',
                providerMetadata: documentCitationMetadata(pageMetadata),
              },
            },
            {
              citedText: 'within 30 days',
              source: {
                type: 'source',
                sourceType: 'document',
                id: '0',
                mediaType: 'text/plain',
                title: 'policy',
                filename: 'policy.txt',
                providerMetadata: documentCitationMetadata(chunkMetadata),
              },
            },
          ],
        },
        {
          type: 'source',
          sourceType: 'document',
          id: 'test-id',
          mediaType: 'text/plain',
          title: 'policy',
          filename: 'policy.txt',
          providerMetadata: documentCitationMetadata(charMetadata),
        },
        {
          type: 'source',
          sourceType: 'document',
          id: 'test-id',
          mediaType: 'application/pdf',
          title: 'report',
          filename: 'report.pdf',
          providerMetadata: documentCitationMetadata(pageMetadata),
        },
        {
          type: 'source',
          sourceType: 'document',
          id: 'test-id',
          mediaType: 'text/plain',
          title: 'policy',
          filename: 'policy.txt',
          providerMetadata: documentCitationMetadata(chunkMetadata),
        },
      ]);
    });

    it('should skip uncited documents when mapping converse citations', async () => {
      server.urls[generateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              role: 'assistant',
              content: [
                {
                  citationsContent: {
                    content: [{ text: 'Revenue increased.' }],
                    citations: [
                      {
                        title: 'report',
                        sourceContent: [{ text: 'Revenue increased by 25%.' }],
                        location: {
                          documentPage: {
                            documentIndex: 0,
                            start: 5,
                            end: 6,
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 20, outputTokens: 4, totalTokens: 24 },
        },
      };

      const result = await model.doGenerate({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'text/plain',
                filename: 'shipping.txt',
                data: { type: 'text', text: 'Order 42 shipped on Monday.' },
              },
            ],
          },
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'application/pdf',
                filename: 'report.pdf',
                data: { type: 'data', data: 'AAECAw==' },
                providerOptions: {
                  bedrock: { citations: { enabled: true } },
                },
              },
              {
                type: 'text',
                text: 'Summarize the report. Cite the document.',
              },
            ],
          },
        ],
      });

      const metadata = {
        citedText: 'Revenue increased by 25%.',
        documentIndex: 0,
        startPageNumber: 5,
        endPageNumber: 6,
      };
      const source = {
        type: 'source',
        sourceType: 'document',
        id: '0',
        mediaType: 'application/pdf',
        title: 'report',
        filename: 'report.pdf',
        providerMetadata: documentCitationMetadata(metadata),
      };

      expect(result.content).toEqual([
        {
          type: 'text',
          text: 'Revenue increased.',
          citations: [{ citedText: 'Revenue increased by 25%.', source }],
        },
        { ...source, id: 'test-id' },
      ]);
    });

    it('should map tool result citations past uncited tool result documents', async () => {
      server.urls[generateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              role: 'assistant',
              content: [
                {
                  citationsContent: {
                    content: [{ text: 'The invoice total is 120.' }],
                    citations: [
                      {
                        title: 'invoice',
                        sourceContent: [{ text: 'Total: 120' }],
                        location: {
                          documentPage: {
                            documentIndex: 0,
                            start: 1,
                            end: 2,
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 20, outputTokens: 6, totalTokens: 26 },
        },
      };

      const result = await model.doGenerate({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'Read the files.' }],
          },
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'read-file',
                input: '{}',
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'call-1',
                toolName: 'read-file',
                output: {
                  type: 'content',
                  value: [
                    {
                      type: 'file',
                      mediaType: 'application/pdf',
                      filename: 'draft.pdf',
                      data: { type: 'data', data: 'AAECAw==' },
                    },
                    {
                      type: 'file',
                      mediaType: 'application/pdf',
                      filename: 'invoice.pdf',
                      data: { type: 'data', data: 'AAECAw==' },
                      providerOptions: {
                        amazonBedrock: { citations: { enabled: true } },
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      });

      expect(
        result.content.flatMap(part =>
          part.type === 'source' && part.sourceType === 'document'
            ? [part.filename]
            : [],
        ),
      ).toEqual(['invoice.pdf']);
      expect(result.content[0]).toMatchObject({
        type: 'text',
        citations: [
          {
            source: {
              filename: 'invoice.pdf',
              mediaType: 'application/pdf',
              title: 'invoice',
            },
          },
        ],
      });
    });

    it('should map converse citations when the prompt has no document', async () => {
      server.urls[generateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              role: 'assistant',
              content: [
                {
                  citationsContent: {
                    content: [{ text: 'Cited answer' }],
                    citations: [
                      {
                        title: 'document',
                        sourceContent: [{ text: 'Source content' }],
                        location: {
                          documentPage: {
                            documentIndex: 0,
                            start: 1,
                            end: 2,
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
        },
      };

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      const metadata = {
        citedText: 'Source content',
        documentIndex: 0,
        startPageNumber: 1,
        endPageNumber: 2,
      };

      expect(result.content).toEqual([
        {
          type: 'text',
          text: 'Cited answer',
          citations: [
            {
              citedText: 'Source content',
              source: {
                type: 'source',
                sourceType: 'document',
                id: '0',
                mediaType: 'text/plain',
                title: 'document',
                providerMetadata: documentCitationMetadata(metadata),
              },
            },
          ],
        },
        {
          type: 'source',
          sourceType: 'document',
          id: 'test-id',
          mediaType: 'text/plain',
          title: 'document',
          providerMetadata: documentCitationMetadata(metadata),
        },
      ]);
    });

    it('should keep text when a citation entry is malformed', async () => {
      server.urls[generateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              role: 'assistant',
              content: [
                {
                  citationsContent: {
                    content: [{ text: 'Cited answer' }],
                    citations: [
                      'not-an-object',
                      { title: 5, location: 'bad' },
                      {
                        title: 'document',
                        sourceContent: [{ text: 'Source content' }],
                        location: {
                          documentPage: {
                            documentIndex: 0,
                            start: 1,
                            end: 2,
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
        },
      };

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result.content.map(part => part.type)).toEqual(['text', 'source']);
      expect(result.content[0]).toMatchObject({
        type: 'text',
        text: 'Cited answer',
      });
      expect(result.content[1]).toMatchObject({
        type: 'source',
        sourceType: 'document',
        title: 'document',
      });
    });

    it('should extract usage', async () => {
      const { usage } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(usage).toMatchInlineSnapshot(`
        {
          "inputTokens": {
            "cacheRead": 0,
            "cacheWrite": 0,
            "noCache": 22,
            "total": 22,
          },
          "outputTokens": {
            "reasoning": undefined,
            "text": 57,
            "total": 57,
          },
          "raw": {
            "cacheReadInputTokenCount": 0,
            "cacheReadInputTokens": 0,
            "cacheWriteInputTokenCount": 0,
            "cacheWriteInputTokens": 0,
            "inputTokens": 22,
            "outputTokens": 57,
            "serverToolUsage": {},
            "totalTokens": 79,
          },
        }
      `);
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
          "id": undefined,
          "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
          "timestamp": undefined,
        }
      `);
    });

    it('should expose the raw response headers', async () => {
      prepareJsonFixtureResponse('amazon-bedrock-text', {
        headers: { 'test-header': 'test-value' },
      });

      const { response } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(response?.headers).toMatchInlineSnapshot(`
        {
          "content-length": "435",
          "content-type": "application/json",
          "test-header": "test-value",
        }
      `);
    });
  });

  describe('reasoning', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('amazon-bedrock-reasoning');
    });

    it('should extract reasoning and text response', async () => {
      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result).toMatchSnapshot();
    });
  });

  it('should extract finish reason', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Hello, World!' }],
          },
        },
        usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
        stopReason: 'stop_sequence',
      },
    };

    const { finishReason } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(finishReason).toMatchInlineSnapshot(`
      {
        "raw": "stop_sequence",
        "unified": "stop",
      }
    `);
  });

  it('should support unknown finish reason', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Hello, World!' }],
          },
        },
        usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
        stopReason: 'eos',
      },
    };

    const { finishReason } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(finishReason).toMatchInlineSnapshot(`
      {
        "raw": "eos",
        "unified": "other",
      }
    `);
  });

  it('should pass the model and the messages', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "additionalModelResponseFieldPaths": [
          "/delta/stop_sequence",
        ],
        "messages": [
          {
            "content": [
              {
                "text": "Hello",
              },
            ],
            "role": "user",
          },
        ],
        "system": [
          {
            "text": "System Prompt",
          },
        ],
      }
    `);
  });

  it('should pass settings', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      maxOutputTokens: 100,
      temperature: 0.5,
      topP: 0.5,
      topK: 1,
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      inferenceConfig: {
        maxTokens: 100,
        temperature: 0.5,
        topP: 0.5,
        topK: 1,
      },
    });
  });

  it.each([
    'global.anthropic.claude-opus-4-7',
    'eu.anthropic.claude-opus-4-8',
    'us.anthropic.claude-opus-5',
  ])(
    'should omit unsupported sampling parameters for %s',
    async samplingModelId => {
      let requestBody: any;
      const samplingModel = new AmazonBedrockChatLanguageModel(
        samplingModelId,
        {
          baseUrl: () => baseUrl,
          headers: {},
          generateId: () => 'test-id',
          fetch: async (_input, init) => {
            requestBody = JSON.parse(String(init?.body));

            return new Response(
              JSON.stringify({
                output: {
                  message: {
                    role: 'assistant',
                    content: [{ text: 'OK' }],
                  },
                },
                stopReason: 'end_turn',
                usage: {
                  inputTokens: 1,
                  outputTokens: 1,
                  totalTokens: 2,
                },
              }),
              {
                status: 200,
                headers: { 'content-type': 'application/json' },
              },
            );
          },
        },
      );

      const result = await samplingModel.doGenerate({
        prompt: TEST_PROMPT,
        temperature: 0.5,
        topP: 0.7,
        topK: 10,
      });

      expect(requestBody.inferenceConfig?.temperature).toBeUndefined();
      expect(requestBody.inferenceConfig?.topP).toBeUndefined();
      expect(requestBody.inferenceConfig?.topK).toBeUndefined();
      expect(result.warnings).toEqual([
        {
          type: 'unsupported',
          feature: 'temperature',
          details: `temperature is not supported by ${samplingModelId} and will be ignored`,
        },
        {
          type: 'unsupported',
          feature: 'topK',
          details: `topK is not supported by ${samplingModelId} and will be ignored`,
        },
        {
          type: 'unsupported',
          feature: 'topP',
          details: `topP is not supported by ${samplingModelId} and will be ignored`,
        },
      ]);
    },
  );

  it('should support guardrails', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        bedrock: {
          guardrailConfig: {
            guardrailIdentifier: '-1',
            guardrailVersion: '1',
            trace: 'enabled',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      guardrailConfig: {
        guardrailIdentifier: '-1',
        guardrailVersion: '1',
        trace: 'enabled',
      },
    });
  });

  it('should send text parts as guardContent blocks when providerOptions.bedrock.guardContent is set', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'London is the capital of UK. Tokyo is the capital of Japan.',
              providerOptions: {
                bedrock: {
                  guardContent: true,
                  guardContentQualifiers: ['grounding_source'],
                },
              },
            },
            { type: 'text', text: 'Some additional background information.' },
            {
              type: 'text',
              text: 'What is the capital of Japan?',
              providerOptions: {
                bedrock: {
                  guardContent: true,
                  guardContentQualifiers: ['query'],
                },
              },
            },
          ],
        },
      ],
      providerOptions: {
        bedrock: {
          guardrailConfig: {
            guardrailIdentifier: '-1',
            guardrailVersion: '1',
            trace: 'enabled',
          },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      messages: [
        {
          role: 'user',
          content: [
            {
              guardContent: {
                text: {
                  text: 'London is the capital of UK. Tokyo is the capital of Japan.',
                  qualifiers: ['grounding_source'],
                },
              },
            },
            { text: 'Some additional background information.' },
            {
              guardContent: {
                text: {
                  text: 'What is the capital of Japan?',
                  qualifiers: ['query'],
                },
              },
            },
          ],
        },
      ],
      guardrailConfig: {
        guardrailIdentifier: '-1',
        guardrailVersion: '1',
        trace: 'enabled',
      },
    });
  });

  it('should send image parts as guardContent blocks when providerOptions.bedrock.guardContent is set', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              data: { type: 'data' as const, data: 'AAECAw==' },
              mediaType: 'image/png',
              providerOptions: {
                bedrock: {
                  guardContent: true,
                },
              },
            },
            { type: 'text', text: 'Describe this image.' },
          ],
        },
      ],
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      messages: [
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
            { text: 'Describe this image.' },
          ],
        },
      ],
    });
  });

  it('should surface guardrail intervention as a content-filter finish reason with trace metadata', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-guard-content-intervened');

    const result = await model.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Tell me something restricted.',
              providerOptions: {
                bedrock: {
                  guardContent: true,
                  guardContentQualifiers: ['query'],
                },
              },
            },
          ],
        },
      ],
      providerOptions: {
        bedrock: {
          guardrailConfig: {
            guardrailIdentifier: '1abcd2ef34gh',
            guardrailVersion: '1',
            trace: 'enabled',
          },
        },
      },
    });

    expect(result.finishReason).toMatchInlineSnapshot(`
      {
        "raw": "guardrail_intervened",
        "unified": "content-filter",
      }
    `);
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "Sorry, the model cannot answer this question.",
          "type": "text",
        },
      ]
    `);
    expect(result.providerMetadata?.bedrock.trace).toMatchInlineSnapshot(`
      {
        "guardrail": {
          "inputAssessment": {
            "1abcd2ef34gh": {
              "topicPolicy": {
                "topics": [
                  {
                    "action": "BLOCKED",
                    "name": "Restricted topic",
                    "type": "DENY",
                  },
                ],
              },
            },
          },
        },
      }
    `);
  });

  it('should include trace information in providerMetadata', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Hello, World!' }],
          },
        },
        usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
        stopReason: 'stop_sequence',
        trace: mockTrace,
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.providerMetadata?.bedrock.trace).toMatchObject(mockTrace);
  });

  it('should include stop_sequence in provider metadata', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ text: 'Hello, World!' }],
          },
        },
        stopReason: 'stop_sequence',
        additionalModelResponseFields: { delta: { stop_sequence: 'STOP' } },
        usage: {
          inputTokens: 4,
          outputTokens: 30,
          totalTokens: 34,
        },
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
      stopSequences: ['STOP'],
    });

    expect(result.providerMetadata).toMatchInlineSnapshot(`
      {
        "amazonBedrock": {
          "stopSequence": "STOP",
        },
        "bedrock": {
          "stopSequence": "STOP",
        },
      }
    `);
  });

  // https://github.com/vercel/ai/issues/11371
  it('should handle stop_sequence: null when stopReason is tool_use', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              { text: "I'll query your Salesforce..." },
              {
                toolUse: {
                  toolUseId: 'tool-use-id',
                  name: 'querySalesforce',
                  input: { query: 'SELECT Id FROM Account' },
                },
              },
            ],
          },
        },
        stopReason: 'tool_use',
        additionalModelResponseFields: { delta: { stop_sequence: null } },
        usage: {
          inputTokens: 10,
          outputTokens: 20,
          totalTokens: 30,
        },
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
      tools: [
        {
          type: 'function',
          name: 'querySalesforce',
          description: 'Query Salesforce',
          inputSchema: {
            type: 'object',
            properties: { query: { type: 'string' } },
            required: ['query'],
            additionalProperties: false,
          },
        },
      ],
    });

    expect(result.finishReason).toEqual({
      unified: 'tool-calls',
      raw: 'tool_use',
    });
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "I'll query your Salesforce...",
          "type": "text",
        },
        {
          "input": "{"query":"SELECT Id FROM Account"}",
          "toolCallId": "tool-use-id",
          "toolName": "querySalesforce",
          "type": "tool-call",
        },
      ]
    `);
    expect(result.providerMetadata).toMatchInlineSnapshot(`
      {
        "amazonBedrock": {
          "stopSequence": null,
        },
        "bedrock": {
          "stopSequence": null,
        },
      }
    `);
  });

  it('should correctly parse delta.stop_sequence structure from additionalModelResponseFields', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ text: 'Response text' }],
          },
        },
        stopReason: 'stop_sequence',
        additionalModelResponseFields: {
          delta: {
            stop_sequence: 'CUSTOM_STOP',
          },
          // Additional fields that might be present
          otherField: 'value',
        },
        usage: {
          inputTokens: 10,
          outputTokens: 20,
          totalTokens: 30,
        },
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
      stopSequences: ['CUSTOM_STOP'],
    });

    expect(result.providerMetadata?.bedrock.stopSequence).toBe('CUSTOM_STOP');
    expect(result.finishReason).toEqual({
      unified: 'stop',
      raw: 'stop_sequence',
    });
  });

  it('should include response headers in rawResponse', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      headers: {
        'x-amzn-requestid': 'test-request-id',
        'x-amzn-trace-id': 'test-trace-id',
      },
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ text: 'Testing' }],
          },
        },
        usage: {
          inputTokens: 4,
          outputTokens: 34,
          totalTokens: 38,
        },
        stopReason: 'stop_sequence',
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.response?.headers).toEqual({
      'x-amzn-requestid': 'test-request-id',
      'x-amzn-trace-id': 'test-trace-id',
      'content-type': 'application/json',
      'content-length': '164',
    });
  });

  it('should extract response metadata', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      headers: {
        'x-amzn-requestid': 'test-request-id',
        date: 'Wed, 01 Jan 2025 00:00:00 GMT',
      },
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ text: 'Testing' }],
          },
        },
        usage: {
          inputTokens: 4,
          outputTokens: 34,
          totalTokens: 38,
        },
        stopReason: 'end_turn',
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.response?.id).toMatchInlineSnapshot(`"test-request-id"`);
    expect(result.response?.timestamp).toMatchInlineSnapshot(
      `2025-01-01T00:00:00.000Z`,
    );
    expect(result.response?.modelId).toMatchInlineSnapshot(
      `"anthropic.claude-3-haiku-20240307-v1:0"`,
    );
  });

  it('should pass tools and tool choice correctly', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      tools: [
        {
          type: 'function',
          name: 'test-tool-1',
          description: 'A test tool',
          inputSchema: {
            type: 'object',
            properties: {
              param1: { type: 'string' },
              param2: { type: 'number' },
            },
            required: ['param1'],
            additionalProperties: false,
          },
        },
      ],
      toolChoice: { type: 'auto' },
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      toolConfig: {
        tools: [
          {
            toolSpec: {
              name: 'test-tool-1',
              description: 'A test tool',
              inputSchema: {
                json: {
                  type: 'object',
                  properties: {
                    param1: { type: 'string' },
                    param2: { type: 'number' },
                  },
                  required: ['param1'],
                  additionalProperties: false,
                },
              },
            },
          },
        ],
      },
    });
  });

  it('should disable parallel tool use without sending conflicting tool choices', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      tools: [
        {
          type: 'function',
          name: 'test-tool',
          description: 'A test tool',
          inputSchema: {
            type: 'object',
            properties: {},
            additionalProperties: false,
          },
        },
      ],
      toolChoice: { type: 'auto' },
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          disableParallelToolUse: true,
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.additionalModelRequestFields).toMatchObject({
      tool_choice: {
        type: 'auto',
        disable_parallel_tool_use: true,
      },
    });
    expect(requestBody.toolConfig.toolChoice).toBeUndefined();
  });

  describe('named tool choice', () => {
    const forcedToolChoiceTools: LanguageModelV4FunctionTool[] = [
      {
        type: 'function',
        name: 'getWeatherByCity',
        description: 'Get weather by city',
        inputSchema: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'getCurrentWeather',
        description: 'Get current weather',
        inputSchema: {
          type: 'object',
          properties: { location: { type: 'string' } },
          required: ['location'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'getWeatherForecast',
        description: 'Get forecast',
        inputSchema: {
          type: 'object',
          properties: {
            location: { type: 'string' },
            days: { type: 'number' },
          },
          required: ['location', 'days'],
          additionalProperties: false,
        },
      },
    ];

    it('should only send the forced tool for models that do not enforce a named tool choice', async () => {
      server.urls[openaiGenerateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: { content: [{ text: 'Hello' }], role: 'assistant' },
          },
          stopReason: 'stop_sequence',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        },
      };

      await openaiModel.doGenerate({
        tools: forcedToolChoiceTools,
        toolChoice: { type: 'tool', toolName: 'getWeatherByCity' },
        prompt: TEST_PROMPT,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.toolConfig.tools).toHaveLength(1);
      expect(requestBody.toolConfig.tools[0].toolSpec.name).toBe(
        'getWeatherByCity',
      );
      expect(requestBody.toolConfig.toolChoice).toEqual({
        tool: { name: 'getWeatherByCity' },
      });
    });

    it('should send every tool and disable parallel tool use by default on Anthropic models', async () => {
      prepareJsonFixtureResponse('amazon-bedrock-text');

      await model.doGenerate({
        tools: forcedToolChoiceTools,
        toolChoice: { type: 'tool', toolName: 'getWeatherByCity' },
        prompt: TEST_PROMPT,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(
        requestBody.toolConfig.tools.map((tool: any) => tool.toolSpec.name),
      ).toEqual([
        'getWeatherByCity',
        'getCurrentWeather',
        'getWeatherForecast',
      ]);
      expect(requestBody.additionalModelRequestFields.tool_choice).toEqual({
        type: 'tool',
        name: 'getWeatherByCity',
        disable_parallel_tool_use: true,
      });
      expect(requestBody.toolConfig.toolChoice).toBeUndefined();
    });

    it('should send every tool with the forced tool choice when parallel tool use is enabled', async () => {
      prepareJsonFixtureResponse('amazon-bedrock-text');

      await model.doGenerate({
        tools: forcedToolChoiceTools,
        toolChoice: { type: 'tool', toolName: 'getWeatherByCity' },
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            disableParallelToolUse: false,
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(
        requestBody.toolConfig.tools.map((tool: any) => tool.toolSpec.name),
      ).toEqual([
        'getWeatherByCity',
        'getCurrentWeather',
        'getWeatherForecast',
      ]);
      expect(requestBody.toolConfig.toolChoice).toEqual({
        tool: { name: 'getWeatherByCity' },
      });
      expect(
        requestBody.additionalModelRequestFields?.tool_choice,
      ).toBeUndefined();
    });

    it('should send every tool with the Anthropic tool choice when parallel tool use is disabled', async () => {
      prepareJsonFixtureResponse('amazon-bedrock-text');

      await model.doGenerate({
        tools: forcedToolChoiceTools,
        toolChoice: { type: 'tool', toolName: 'getWeatherByCity' },
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            disableParallelToolUse: true,
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(
        requestBody.toolConfig.tools.map((tool: any) => tool.toolSpec.name),
      ).toEqual([
        'getWeatherByCity',
        'getCurrentWeather',
        'getWeatherForecast',
      ]);
      expect(requestBody.additionalModelRequestFields.tool_choice).toEqual({
        type: 'tool',
        name: 'getWeatherByCity',
        disable_parallel_tool_use: true,
      });
      expect(requestBody.toolConfig.toolChoice).toBeUndefined();
    });
  });

  describe('models that reject forced tool use', () => {
    type RequestCapture = {
      body: {
        toolConfig: {
          toolChoice?: unknown;
          tools: Array<{ toolSpec: { name: string } }>;
        };
        additionalModelRequestFields?: { tool_choice?: unknown };
      };
    };

    const weatherTool = {
      type: 'function' as const,
      name: 'getWeather',
      description: 'Get weather',
      inputSchema: { type: 'object' as const },
    };
    const timeTool = {
      type: 'function' as const,
      name: 'getTime',
      description: 'Get time',
      inputSchema: { type: 'object' as const },
    };

    function createModelThatCapturesRequest(
      modelId: string,
      capture: RequestCapture,
    ) {
      return new AmazonBedrockChatLanguageModel(modelId, {
        baseUrl: () => baseUrl,
        headers: {},
        generateId: () => 'test-id',
        fetch: async (_input, init) => {
          capture.body = JSON.parse(String(init?.body));
          return new Response(
            JSON.stringify({
              output: {
                message: {
                  role: 'assistant',
                  content: [{ text: 'Done' }],
                },
              },
              stopReason: 'end_turn',
              usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' },
            },
          );
        },
      });
    }

    it.each([
      'anthropic.claude-opus-5-6',
      'us.anthropic.claude-sonnet-5-6',
      'anthropic.claude-opus-5-5',
      'us.anthropic.claude-opus-5-5',
      'global.anthropic.claude-opus-5-5',
      'anthropic.claude-sonnet-5-5',
      'us.anthropic.claude-sonnet-5-5',
    ])(
      'should build an auto tool choice for required choice on %s',
      async modelId => {
        const capture = {} as RequestCapture;
        const testModel = createModelThatCapturesRequest(modelId, capture);

        const result = await testModel.doGenerate({
          tools: [weatherTool],
          toolChoice: { type: 'required' },
          prompt: TEST_PROMPT,
        });

        expect(capture.body.toolConfig.toolChoice).toEqual({ auto: {} });
        expect(result.warnings).toEqual([
          {
            type: 'unsupported',
            feature: 'toolChoice',
            details:
              "toolChoice 'required' is not supported by this model because it rejects forced tool use. " +
              "Using 'auto' instead. Instruct the model to use a tool in the prompt and verify that a tool call was made.",
          },
        ]);
      },
    );

    it.each(['us.anthropic.claude-opus-5-6', 'anthropic.claude-sonnet-5-6'])(
      'uses adaptive thinking and prefix recovery on %s',
      async modelId => {
        const capture = {} as RequestCapture;
        await createModelThatCapturesRequest(modelId, capture).doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            amazonBedrock: {
              reasoningConfig: { type: 'enabled', budgetTokens: 2048 },
              anthropicBeta: ['other-beta'],
            },
          },
        });
        expect(capture.body.additionalModelRequestFields).toEqual({
          thinking: {
            type: 'adaptive',
            block_binding: { prefix_mismatch_behavior: 'drop_block' },
          },
          anthropic_beta: [
            'other-beta',
            'thinking-binding-controls-2026-08-01',
          ],
        });
      },
    );

    it('should build an auto choice containing only the named tool', async () => {
      const capture = {} as RequestCapture;
      const testModel = createModelThatCapturesRequest(
        opus55AnthropicModelId,
        capture,
      );

      const result = await testModel.doGenerate({
        tools: [weatherTool, timeTool],
        toolChoice: { type: 'tool', toolName: 'getWeather' },
        prompt: TEST_PROMPT,
      });

      expect(capture.body.toolConfig.toolChoice).toEqual({ auto: {} });
      expect(
        capture.body.toolConfig.tools.map(tool => tool.toolSpec.name),
      ).toEqual(['getWeather']);
      expect(result.warnings).toEqual([
        {
          type: 'unsupported',
          feature: 'toolChoice',
          details:
            "toolChoice 'tool' is not supported by this model because it rejects forced tool use. " +
            "Only the 'getWeather' tool is sent with 'auto' tool choice. " +
            'Instruct the model to use the tool in the prompt and verify that a tool call was made.',
        },
      ]);
    });

    it('should build an Anthropic auto choice when parallel tool use is disabled', async () => {
      const capture = {} as RequestCapture;
      const testModel = createModelThatCapturesRequest(
        opus55AnthropicModelId,
        capture,
      );

      await testModel.doGenerate({
        tools: [weatherTool],
        toolChoice: { type: 'required' },
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: { disableParallelToolUse: true },
        },
      });

      expect(capture.body.additionalModelRequestFields?.tool_choice).toEqual({
        type: 'auto',
        disable_parallel_tool_use: true,
      });
      expect(capture.body.toolConfig.toolChoice).toBeUndefined();
    });

    it('should keep building forced tool choices for models that support them', async () => {
      const capture = {} as RequestCapture;
      const testModel = createModelThatCapturesRequest(
        opus5AnthropicModelId,
        capture,
      );

      const result = await testModel.doGenerate({
        tools: [weatherTool],
        toolChoice: { type: 'required' },
        prompt: TEST_PROMPT,
      });

      expect(capture.body.toolConfig.toolChoice).toEqual({ any: {} });
      expect(result.warnings).toEqual([]);
    });
  });

  it('should send all tools when toolChoice is auto', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      tools: [
        {
          type: 'function',
          name: 'getWeatherByCity',
          description: 'Get weather by city',
          inputSchema: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
            additionalProperties: false,
          },
        },
        {
          type: 'function',
          name: 'getCurrentWeather',
          description: 'Get current weather',
          inputSchema: {
            type: 'object',
            properties: { location: { type: 'string' } },
            required: ['location'],
            additionalProperties: false,
          },
        },
      ],
      toolChoice: { type: 'auto' },
      prompt: TEST_PROMPT,
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.toolConfig.tools).toHaveLength(2);
    expect(requestBody.toolConfig.tools[0].toolSpec.name).toBe(
      'getWeatherByCity',
    );
    expect(requestBody.toolConfig.tools[1].toolSpec.name).toBe(
      'getCurrentWeather',
    );
  });

  it('should omit empty tool descriptions to avoid Bedrock validation errors', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      tools: [
        {
          type: 'function',
          name: 'tool-with-empty-desc',
          description: '', // Empty string should be omitted
          inputSchema: {
            type: 'object',
            properties: {
              param1: { type: 'string' },
            },
            required: ['param1'],
            additionalProperties: false,
          },
        },
        {
          type: 'function',
          name: 'tool-with-whitespace-desc',
          description: '   ', // Whitespace-only should be omitted
          inputSchema: {
            type: 'object',
            properties: {
              param2: { type: 'number' },
            },
            required: ['param2'],
            additionalProperties: false,
          },
        },
        {
          type: 'function',
          name: 'tool-with-valid-desc',
          description: 'Valid description',
          inputSchema: {
            type: 'object',
            properties: {
              param3: { type: 'boolean' },
            },
            required: ['param3'],
            additionalProperties: false,
          },
        },
      ],
      toolChoice: { type: 'auto' },
      prompt: TEST_PROMPT,
    });

    const requestBody = await server.calls[0].requestBodyJson;

    // Tool with empty description should not have description field
    expect(requestBody.toolConfig.tools[0].toolSpec).not.toHaveProperty(
      'description',
    );
    expect(requestBody.toolConfig.tools[0].toolSpec.name).toBe(
      'tool-with-empty-desc',
    );

    // Tool with whitespace-only description should not have description field
    expect(requestBody.toolConfig.tools[1].toolSpec).not.toHaveProperty(
      'description',
    );
    expect(requestBody.toolConfig.tools[1].toolSpec.name).toBe(
      'tool-with-whitespace-desc',
    );

    // Tool with valid description should have description field
    expect(requestBody.toolConfig.tools[2].toolSpec.description).toBe(
      'Valid description',
    );
    expect(requestBody.toolConfig.tools[2].toolSpec.name).toBe(
      'tool-with-valid-desc',
    );
  });

  it('should handle Anthropic provider-defined tools', async () => {
    mockPrepareAnthropicTools.mockReturnValue(
      Promise.resolve({
        tools: [
          { name: 'bash', type: 'bash_20241022', cache_control: undefined },
        ],
        toolChoice: { type: 'auto' },
        toolWarnings: [],
        betas: new Set(['computer-use-2024-10-22']),
      }),
    );

    // Set up the mock response for this specific URL and test case
    server.urls[anthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                toolUse: {
                  toolUseId: 'tool-use-id',
                  name: 'bash',
                  input: { command: 'ls -l' },
                },
              },
            ],
          },
        },
        usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
        stopReason: 'tool_use',
      },
    };

    const anthropicModel = new AmazonBedrockChatLanguageModel(
      anthropicModelId,
      {
        baseUrl: () => baseUrl,
        headers: {},
        // No fetch property: defaults to global fetch, which is mocked by the test server.
        generateId: () => 'test-id',
      },
    );

    const result = await anthropicModel.doGenerate({
      prompt: TEST_PROMPT,
      tools: [
        {
          type: 'provider',
          id: 'anthropic.bash_20241022',
          name: 'bash',
          args: {},
        },
      ],
      toolChoice: { type: 'auto' },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.additionalModelRequestFields).toEqual({
      tool_choice: { type: 'auto' },
      anthropic_beta: ['computer-use-2024-10-22'],
    });

    expect(requestBody.toolConfig).toBeDefined();
    expect(requestBody.toolConfig.tools).toHaveLength(1);
    expect(requestBody.toolConfig.tools[0].toolSpec.name).toBe('bash');
    expect(requestBody.toolConfig.tools[0].toolSpec.inputSchema.json).toEqual({
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      properties: {
        command: { type: 'string' },
        restart: { type: 'boolean' },
      },
      required: ['command'],
      additionalProperties: false,
    });

    expect(result.warnings).toEqual([]);
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "input": "{"command":"ls -l"}",
          "toolCallId": "tool-use-id",
          "toolName": "bash",
          "type": "tool-call",
        },
      ]
    `);
  });

  it('should include anthropic_beta in additionalModelRequestFields when using extended context', async () => {
    server.urls[anthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'test response' }],
          },
        },
        usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
        stopReason: 'stop',
      },
    };

    const anthropicModel = new AmazonBedrockChatLanguageModel(
      anthropicModelId,
      {
        baseUrl: () => baseUrl,
        headers: {},
        generateId: () => 'test-id',
      },
    );

    await anthropicModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        bedrock: {
          anthropicBeta: ['context-1m-2025-08-07'],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.additionalModelRequestFields).toEqual({
      anthropic_beta: ['context-1m-2025-08-07'],
    });
  });

  it('should not include anthropic-beta in HTTP headers', async () => {
    server.urls[anthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'test response' }],
          },
        },
        usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
        stopReason: 'stop',
      },
    };

    const anthropicModel = new AmazonBedrockChatLanguageModel(
      anthropicModelId,
      {
        baseUrl: () => baseUrl,
        headers: {},
        generateId: () => 'test-id',
      },
    );

    await anthropicModel.doGenerate({
      prompt: TEST_PROMPT,
      tools: [
        {
          type: 'provider',
          id: 'anthropic.bash_20241022',
          name: 'bash',
          args: {},
        },
      ],
    });

    const requestHeaders = server.calls[0].requestHeaders;

    expect(requestHeaders['anthropic-beta']).toBeUndefined();
  });

  it('should combine user-provided and tool-generated betas in body', async () => {
    server.urls[anthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id: 'tool-use-id',
                name: 'bash',
                input: { command: 'ls -l' },
              },
            ],
          },
        },
        usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
        stopReason: 'tool_use',
      },
    };

    const anthropicModel = new AmazonBedrockChatLanguageModel(
      anthropicModelId,
      {
        baseUrl: () => baseUrl,
        headers: {},
        generateId: () => 'test-id',
      },
    );

    await anthropicModel.doGenerate({
      prompt: TEST_PROMPT,
      tools: [
        {
          type: 'provider',
          id: 'anthropic.bash_20241022',
          name: 'bash',
          args: {},
        },
      ],
      providerOptions: {
        bedrock: {
          anthropicBeta: ['context-1m-2025-08-07'],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.additionalModelRequestFields.anthropic_beta).toEqual([
      'context-1m-2025-08-07',
      'computer-use-2024-10-22',
    ]);
  });

  it('should properly combine headers from all sources', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    const optionsHeaders = {
      'options-header': 'options-value',
      'shared-header': 'options-shared',
    };

    const model = new AmazonBedrockChatLanguageModel(modelId, {
      baseUrl: () => baseUrl,
      headers: {
        'model-header': 'model-value',
        'shared-header': 'model-shared',
      },
      fetch: injectFetchHeaders({
        'options-header': 'options-value',
        'model-header': 'model-value',
        'shared-header': 'options-shared',
        'signed-header': 'signed-value',
        authorization: 'AWS4-HMAC-SHA256...',
      }),
      generateId: () => 'test-id',
    });

    await model.doGenerate({
      prompt: TEST_PROMPT,
      headers: optionsHeaders,
    });

    const requestHeaders = server.calls[0].requestHeaders;
    expect(requestHeaders['options-header']).toBe('options-value');
    expect(requestHeaders['model-header']).toBe('model-value');
    expect(requestHeaders['signed-header']).toBe('signed-value');
    expect(requestHeaders['authorization']).toBe('AWS4-HMAC-SHA256...');
    expect(requestHeaders['shared-header']).toBe('options-shared');
  });

  it('should work with partial headers', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    const model = new AmazonBedrockChatLanguageModel(modelId, {
      baseUrl: () => baseUrl,
      headers: {
        'model-header': 'model-value',
      },
      fetch: injectFetchHeaders({
        'model-header': 'model-value',
        'signed-header': 'signed-value',
        authorization: 'AWS4-HMAC-SHA256...',
      }),
      generateId: () => 'test-id',
    });

    await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    const requestHeaders = server.calls[0].requestHeaders;
    expect(requestHeaders['model-header']).toBe('model-value');
    expect(requestHeaders['signed-header']).toBe('signed-value');
    expect(requestHeaders['authorization']).toBe('AWS4-HMAC-SHA256...');
  });

  it('should include providerOptions in the request for generate calls', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        bedrock: {
          foo: 'bar',
        },
      },
    });

    const body = await server.calls[0].requestBodyJson;
    expect(body).toMatchObject({ foo: 'bar' });
  });

  it('should include cache token usage in providerMetadata', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Testing' }],
          },
        },
        usage: {
          inputTokens: 4,
          outputTokens: 34,
          totalTokens: 38,
          cacheReadInputTokens: 2,
          cacheWriteInputTokens: 3,
        },
        stopReason: 'stop_sequence',
      },
    };

    const response = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(response.providerMetadata).toMatchInlineSnapshot(`
      {
        "amazonBedrock": {
          "stopSequence": null,
          "usage": {
            "cacheWriteInputTokens": 3,
          },
        },
        "bedrock": {
          "stopSequence": null,
          "usage": {
            "cacheWriteInputTokens": 3,
          },
        },
      }
    `);
    expect(response.usage).toMatchInlineSnapshot(`
      {
        "inputTokens": {
          "cacheRead": 2,
          "cacheWrite": 3,
          "noCache": 4,
          "total": 9,
        },
        "outputTokens": {
          "reasoning": undefined,
          "text": 34,
          "total": 34,
        },
        "raw": {
          "cacheReadInputTokens": 2,
          "cacheWriteInputTokens": 3,
          "inputTokens": 4,
          "outputTokens": 34,
          "totalTokens": 38,
        },
      }
    `);
  });

  it('should include performanceConfig in providerMetadata', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Hello' }],
          },
        },
        usage: {
          inputTokens: 4,
          outputTokens: 34,
          totalTokens: 38,
        },
        stopReason: 'end_turn',
        performanceConfig: { latency: 'optimized' },
      },
    };

    const response = await model.doGenerate({ prompt: TEST_PROMPT });

    expect(response.providerMetadata).toMatchInlineSnapshot(`
      {
        "amazonBedrock": {
          "performanceConfig": {
            "latency": "optimized",
          },
          "stopSequence": null,
        },
        "bedrock": {
          "performanceConfig": {
            "latency": "optimized",
          },
          "stopSequence": null,
        },
      }
    `);
  });

  it('should include serviceTier in providerMetadata', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Hello' }],
          },
        },
        usage: {
          inputTokens: 4,
          outputTokens: 34,
          totalTokens: 38,
        },
        stopReason: 'end_turn',
        serviceTier: { type: 'on-demand' },
      },
    };

    const response = await model.doGenerate({ prompt: TEST_PROMPT });

    expect(response.providerMetadata).toMatchInlineSnapshot(`
      {
        "amazonBedrock": {
          "serviceTier": {
            "type": "on-demand",
          },
          "stopSequence": null,
        },
        "bedrock": {
          "serviceTier": {
            "type": "on-demand",
          },
          "stopSequence": null,
        },
      }
    `);
  });

  it('should include cacheDetails in providerMetadata', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Hello' }],
          },
        },
        usage: {
          inputTokens: 4,
          outputTokens: 34,
          totalTokens: 38,
          cacheDetails: [{ inputTokens: 100, ttl: 'T5M' }],
        },
        stopReason: 'end_turn',
      },
    };

    const response = await model.doGenerate({ prompt: TEST_PROMPT });

    expect(response.providerMetadata).toMatchInlineSnapshot(`
      {
        "amazonBedrock": {
          "stopSequence": null,
          "usage": {
            "cacheDetails": [
              {
                "inputTokens": 100,
                "ttl": "T5M",
              },
            ],
          },
        },
        "bedrock": {
          "stopSequence": null,
          "usage": {
            "cacheDetails": [
              {
                "inputTokens": 100,
                "ttl": "T5M",
              },
            ],
          },
        },
      }
    `);
  });

  it('should handle system messages with cache points', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: [
        {
          role: 'system',
          content: 'System Prompt',
          providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
        },
        { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
      ],
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      system: [{ text: 'System Prompt' }, { cachePoint: { type: 'default' } }],
      messages: [{ role: 'user', content: [{ text: 'Hello' }] }],
    });
  });

  it('should transform reasoningConfig to thinking in additionalModelRequestFields', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      maxOutputTokens: 100,
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            type: 'enabled',
            budgetTokens: 2000,
          },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    // Should contain thinking in additionalModelRequestFields
    expect(requestBody).toMatchObject({
      additionalModelRequestFields: {
        thinking: {
          type: 'enabled',
          budget_tokens: 2000,
        },
      },
      inferenceConfig: {
        maxTokens: 2100,
      },
    });

    // Should NOT contain reasoningConfig at the top level
    expect(requestBody).not.toHaveProperty('reasoningConfig');
  });

  it('merges user additionalModelRequestFields with derived thinking (generate)', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        bedrock: {
          reasoningConfig: { type: 'enabled', budgetTokens: 1234 },
          additionalModelRequestFields: { foo: 'bar', custom: 42 },
        },
      },
    });

    const body = await server.calls[0].requestBodyJson;
    expect(body).not.toHaveProperty('reasoningConfig');
    expect(body.additionalModelRequestFields).toMatchObject({
      foo: 'bar',
      custom: 42,
      thinking: { type: 'enabled', budget_tokens: 1234 },
    });
  });

  it('should forward display in adaptive reasoningConfig to thinking', async () => {
    server.urls[newerAnthropicGenerateUrl].response = {
      type: 'json-value' as const,
      body: {
        output: {
          message: { content: [{ text: 'Hello' }], role: 'assistant' },
        },
        stopReason: 'stop_sequence',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    };

    await newerAnthropicModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            type: 'adaptive',
            display: 'summarized',
          },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.additionalModelRequestFields?.thinking).toEqual({
      type: 'adaptive',
      display: 'summarized',
    });
  });

  it('should pass serviceTier provider option in generate requests', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        bedrock: {
          serviceTier: 'priority',
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody).toMatchObject({
      serviceTier: {
        type: 'priority',
      },
    });
    expect(
      requestBody.additionalModelRequestFields?.serviceTier,
    ).toBeUndefined();
  });

  it('should pass requestMetadata in generate requests', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        amazonBedrock: {
          requestMetadata: { team: 'search', environment: 'prod' },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody).toMatchObject({
      requestMetadata: { team: 'search', environment: 'prod' },
    });
    expect(
      requestBody.additionalModelRequestFields?.requestMetadata,
    ).toBeUndefined();
  });

  it('should omit requestMetadata from generate requests when not provided', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {},
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.requestMetadata).toBeUndefined();
  });

  it('maps maxReasoningEffort for Nova without thinking (generate)', async () => {
    server.urls[novaGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: { content: [{ text: 'Hello' }], role: 'assistant' },
        },
        stopReason: 'stop_sequence',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    };

    await novaModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            type: 'enabled',
            maxReasoningEffort: 'medium',
            budgetTokens: 2048,
          },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody).toMatchObject({
      additionalModelRequestFields: {
        reasoningConfig: {
          type: 'enabled',
          maxReasoningEffort: 'medium',
        },
      },
    });
    expect(requestBody.additionalModelRequestFields?.thinking).toBeUndefined();
  });

  it('maps maxReasoningEffort to reasoning_effort for OpenAI gpt-oss models (generate)', async () => {
    server.urls[openaiGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: { content: [{ text: 'Hello' }], role: 'assistant' },
        },
        stopReason: 'stop_sequence',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    };

    await openaiModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            maxReasoningEffort: 'medium',
          },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody).toMatchObject({
      additionalModelRequestFields: {
        reasoning_effort: 'medium',
      },
    });
    expect(
      requestBody.additionalModelRequestFields?.reasoningConfig,
    ).toBeUndefined();
    expect(requestBody.additionalModelRequestFields?.thinking).toBeUndefined();
  });

  it.each([
    [usOpenaiModelId, usOpenaiGenerateUrl],
    [globalOpenaiModelId, globalOpenaiGenerateUrl],
  ])(
    'maps maxReasoningEffort to nested reasoning.effort for CRIS model %s (generate)',
    async (crisModelId, crisGenerateUrl) => {
      server.urls[crisGenerateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: { content: [{ text: 'Hello' }], role: 'assistant' },
          },
          stopReason: 'stop_sequence',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        },
      };

      const crisModel = new AmazonBedrockChatLanguageModel(crisModelId, {
        baseUrl: () => baseUrl,
        headers: {},
        fetch: fakeFetchWithAuth,
        generateId: () => 'test-id',
      });

      await crisModel.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          bedrock: {
            reasoningConfig: {
              maxReasoningEffort: 'medium',
            },
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody).toMatchObject({
        additionalModelRequestFields: {
          reasoning: { effort: 'medium' },
        },
      });
      expect(
        requestBody.additionalModelRequestFields?.reasoning_effort,
      ).toBeUndefined();
      expect(
        requestBody.additionalModelRequestFields?.reasoningConfig,
      ).toBeUndefined();
    },
  );

  it('does not classify custom model IDs containing openai. as OpenAI models', async () => {
    server.urls[customOpenaiSubstringGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: { content: [{ text: 'Hello' }], role: 'assistant' },
        },
        stopReason: 'stop_sequence',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    };

    const customModel = new AmazonBedrockChatLanguageModel(
      customOpenaiSubstringModelId,
      {
        baseUrl: () => baseUrl,
        headers: {},
        fetch: fakeFetchWithAuth,
        generateId: () => 'test-id',
      },
    );

    await customModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            maxReasoningEffort: 'medium',
          },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody).toMatchObject({
      additionalModelRequestFields: {
        reasoningConfig: { maxReasoningEffort: 'medium' },
      },
    });
    expect(requestBody.additionalModelRequestFields?.reasoning).toBeUndefined();
    expect(
      requestBody.additionalModelRequestFields?.reasoning_effort,
    ).toBeUndefined();
  });

  it.each([
    [usOpenaiModelId, usOpenaiGenerateUrl],
    [globalOpenaiModelId, globalOpenaiGenerateUrl],
  ])(
    'strips unsupported sampling settings for OpenAI model %s',
    async (crisModelId, crisGenerateUrl) => {
      server.urls[crisGenerateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: { content: [{ text: 'Hello' }], role: 'assistant' },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        },
      };

      const crisModel = new AmazonBedrockChatLanguageModel(crisModelId, {
        baseUrl: () => baseUrl,
        headers: {},
        fetch: fakeFetchWithAuth,
        generateId: () => 'test-id',
      });

      const result = await crisModel.doGenerate({
        prompt: TEST_PROMPT,
        temperature: 0,
        topP: 0.5,
        topK: 5,
        stopSequences: [],
        maxOutputTokens: 100,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.inferenceConfig).toStrictEqual({
        maxTokens: 100,
        topK: 5,
      });
      expect(result.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'temperature',
          details:
            'temperature is not supported by this model on the Converse API',
        },
        {
          type: 'unsupported',
          feature: 'topP',
          details: 'topP is not supported by this model on the Converse API',
        },
        {
          type: 'unsupported',
          feature: 'stopSequences',
          details:
            'stopSequences is not supported by this model on the Converse API',
        },
      ]);
    },
  );

  it('does not warn about clamping an unsupported OpenAI temperature', async () => {
    server.urls[usOpenaiGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: { content: [{ text: 'Hello' }], role: 'assistant' },
        },
        stopReason: 'end_turn',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    };

    const usOpenaiModel = new AmazonBedrockChatLanguageModel(usOpenaiModelId, {
      baseUrl: () => baseUrl,
      headers: {},
      fetch: fakeFetchWithAuth,
      generateId: () => 'test-id',
    });

    const result = await usOpenaiModel.doGenerate({
      prompt: TEST_PROMPT,
      temperature: 2,
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.inferenceConfig).toBeUndefined();
    expect(result.warnings).toStrictEqual([
      {
        type: 'unsupported',
        feature: 'temperature',
        details:
          'temperature is not supported by this model on the Converse API',
      },
    ]);
  });

  it('keeps supported sampling settings for OpenAI gpt-oss models', async () => {
    server.urls[openaiGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: { content: [{ text: 'Hello' }], role: 'assistant' },
        },
        stopReason: 'end_turn',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    };

    const result = await openaiModel.doGenerate({
      prompt: TEST_PROMPT,
      temperature: 0.2,
      topP: 0.5,
      stopSequences: ['END'],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.inferenceConfig).toStrictEqual({
      temperature: 0.2,
      topP: 0.5,
    });
    expect(result.warnings).toStrictEqual([
      {
        type: 'unsupported',
        feature: 'stopSequences',
        details:
          'stopSequences is not supported by this model on the Converse API',
      },
    ]);
  });

  it.each([
    [usErgoModelId, usErgoGenerateUrl],
    [globalErgoModelId, globalErgoGenerateUrl],
    [ergoProfileArnModelId, ergoProfileArnGenerateUrl],
  ])(
    'maps maxReasoningEffort to nested reasoning.effort for Amazon Ergo model %s (generate)',
    async (ergoModelId, ergoGenerateUrl) => {
      server.urls[ergoGenerateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: { content: [{ text: 'Hello' }], role: 'assistant' },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        },
      };

      const ergoProfileModel = new AmazonBedrockChatLanguageModel(ergoModelId, {
        baseUrl: () => baseUrl,
        headers: {},
        fetch: fakeFetchWithAuth,
        generateId: () => 'test-id',
      });

      await ergoProfileModel.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          amazonBedrock: {
            reasoningConfig: {
              maxReasoningEffort: 'xhigh',
            },
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields).toStrictEqual({
        reasoning: { effort: 'xhigh' },
      });
    },
  );

  it.each([
    [usErgoModelId, usErgoGenerateUrl],
    [globalErgoModelId, globalErgoGenerateUrl],
    [ergoProfileArnModelId, ergoProfileArnGenerateUrl],
  ])(
    'strips unsupported sampling settings for Amazon Ergo model %s',
    async (ergoModelId, ergoGenerateUrl) => {
      server.urls[ergoGenerateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: { content: [{ text: 'Hello' }], role: 'assistant' },
          },
          stopReason: 'end_turn',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        },
      };

      const ergoProfileModel = new AmazonBedrockChatLanguageModel(ergoModelId, {
        baseUrl: () => baseUrl,
        headers: {},
        fetch: fakeFetchWithAuth,
        generateId: () => 'test-id',
      });

      const result = await ergoProfileModel.doGenerate({
        prompt: TEST_PROMPT,
        temperature: 0.5,
        topP: 0.5,
        stopSequences: ['END'],
        maxOutputTokens: 8192,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.inferenceConfig).toStrictEqual({
        maxTokens: 8192,
      });
      expect(result.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'temperature',
          details:
            'temperature is not supported by this model on the Converse API',
        },
        {
          type: 'unsupported',
          feature: 'topP',
          details: 'topP is not supported by this model on the Converse API',
        },
        {
          type: 'unsupported',
          feature: 'stopSequences',
          details:
            'stopSequences is not supported by this model on the Converse API',
        },
      ]);
    },
  );

  it('should pass maxReasoningEffort as output_config.effort for Anthropic models (generate)', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            type: 'enabled',
            maxReasoningEffort: 'medium',
          },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(
      requestBody.additionalModelRequestFields?.reasoningConfig,
    ).toBeUndefined();
    expect(requestBody.additionalModelRequestFields?.output_config).toEqual({
      effort: 'medium',
    });
  });

  it('should use native output_config.format instead of json tool when thinking is enabled with structured output', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Generate a recipe' }],
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            recipe: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                ingredients: { type: 'array', items: { type: 'string' } },
              },
              required: ['name', 'ingredients'],
            },
          },
          required: ['recipe'],
        },
      },
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            type: 'enabled',
            budgetTokens: 2000,
          },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig).toBeUndefined();

    expect(requestBody.additionalModelRequestFields?.output_config).toEqual({
      format: {
        type: 'json_schema',
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            recipe: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                ingredients: { type: 'array', items: { type: 'string' } },
              },
              required: ['name', 'ingredients'],
            },
          },
          required: ['recipe'],
        },
      },
    });

    expect(requestBody.additionalModelRequestFields?.thinking).toBeDefined();
  });

  it('should merge output_config.effort and output_config.format when thinking with maxReasoningEffort and structured output', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    await model.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Generate a recipe' }],
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
          },
          required: ['name'],
        },
      },
      providerOptions: {
        bedrock: {
          reasoningConfig: {
            type: 'enabled',
            budgetTokens: 2000,
            maxReasoningEffort: 'medium',
          },
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig).toBeUndefined();

    expect(requestBody.additionalModelRequestFields?.output_config).toEqual({
      effort: 'medium',
      format: {
        type: 'json_schema',
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: { type: 'string' },
          },
          required: ['name'],
        },
      },
    });
  });

  it('should still use json tool fallback for structured output without thinking enabled', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                toolUse: {
                  toolUseId: 'json-tool-id',
                  name: 'json',
                  input: { name: 'Test' },
                },
              },
            ],
          },
        },
        usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
        stopReason: 'tool_use',
      },
    };

    const result = await model.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Generate a name' }],
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
          },
          required: ['name'],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig).toBeDefined();
    expect(requestBody.toolConfig.tools).toHaveLength(1);
    expect(requestBody.toolConfig.tools[0].toolSpec.name).toBe('json');
    expect(requestBody.toolConfig.toolChoice).toEqual({ any: {} });

    expect(
      requestBody.additionalModelRequestFields?.output_config?.format,
    ).toBeUndefined();

    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "{"name":"Test"}",
          "type": "text",
        },
      ]
    `);
    expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(true);
  });

  it('should use native structured output for claude-opus-5 (Bedrock supports output_config.format)', async () => {
    server.urls[opus5AnthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ text: '{"name":"Test"}' }],
          },
        },
        usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
        stopReason: 'end_turn',
      },
    };

    await opus5AnthropicModel.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Generate a name' }],
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
          },
          required: ['name'],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig).toBeUndefined();
    expect(
      requestBody.additionalModelRequestFields?.output_config?.format,
    ).toEqual({
      type: 'json_schema',
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
        },
        required: ['name'],
      },
    });
  });

  it('should use native structured output for claude-haiku-5-5 (Bedrock supports output_config.format)', async () => {
    server.urls[haiku55AnthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ text: '{"name":"Test"}' }],
          },
        },
        usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
        stopReason: 'end_turn',
      },
    };

    await haiku55AnthropicModel.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Generate a name' }],
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
          },
          required: ['name'],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig).toBeUndefined();
    expect(
      requestBody.additionalModelRequestFields?.output_config?.format,
    ).toEqual({
      type: 'json_schema',
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
        },
        required: ['name'],
      },
    });
  });

  it('should use JSON instructions instead of forced tool use for claude-opus-5-5 with structuredOutputMode jsonTool', async () => {
    server.urls[opus55AnthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ text: '{"answer":"OK"}' }],
          },
        },
        usage: { inputTokens: 4, outputTokens: 5, totalTokens: 9 },
        stopReason: 'end_turn',
      },
    };

    const result = await opus55AnthropicModel.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Return an answer of OK.' }],
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            answer: { type: 'string' },
          },
          required: ['answer'],
        },
      },
      providerOptions: {
        amazonBedrock: { structuredOutputMode: 'jsonTool' },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig).toBeUndefined();
    expect(
      requestBody.additionalModelRequestFields?.output_config,
    ).toBeUndefined();
    expect(requestBody.system).toEqual([
      {
        text:
          'JSON schema:\n' +
          '{"type":"object","properties":{"answer":{"type":"string"}},"required":["answer"]}\n' +
          'You MUST answer with only a JSON object that matches the JSON schema above. Do not wrap it in markdown fences or include any other text.',
      },
    ]);
    expect(result.content).toEqual([{ type: 'text', text: '{"answer":"OK"}' }]);
    expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(
      undefined,
    );
  });

  it.each([
    {
      modelId: newerAnthropicModelId,
      model: newerAnthropicModel,
      generateUrl: newerAnthropicGenerateUrl,
    },
    {
      modelId: haiku45AnthropicModelId,
      model: haiku45AnthropicModel,
      generateUrl: haiku45AnthropicGenerateUrl,
    },
  ])(
    'should default to the json tool for $modelId',
    async ({ model, generateUrl }) => {
      server.urls[generateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              role: 'assistant',
              content: [
                {
                  toolUse: {
                    toolUseId: 'json-tool-id',
                    name: 'json',
                    input: { name: 'Test' },
                  },
                },
              ],
            },
          },
          usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
          stopReason: 'tool_use',
        },
      };

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        responseFormat: {
          type: 'json',
          schema: {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;

      expect(requestBody.toolConfig.tools).toHaveLength(1);
      expect(requestBody.toolConfig.tools[0].toolSpec.name).toBe('json');
      expect(requestBody.toolConfig.toolChoice).toEqual({ any: {} });
      expect(
        requestBody.additionalModelRequestFields?.output_config?.format,
      ).toBeUndefined();
      expect(result.content).toEqual([
        { type: 'text', text: '{"name":"Test"}' },
      ]);
      expect(result.finishReason.unified).toBe('stop');
      expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(
        true,
      );
    },
  );

  it.each<{
    providerOptionsName: string;
    providerOptions: SharedV4ProviderOptions;
  }>([
    {
      providerOptionsName: 'amazonBedrock',
      providerOptions: {
        amazonBedrock: { structuredOutputMode: 'jsonTool' },
      },
    },
    {
      providerOptionsName: 'legacy bedrock',
      providerOptions: {
        bedrock: { structuredOutputMode: 'jsonTool' },
      },
    },
    {
      providerOptionsName: 'anthropic',
      providerOptions: {
        anthropic: { structuredOutputMode: 'jsonTool' },
      },
    },
  ])(
    'should force the json tool wire format with $providerOptionsName provider options',
    async ({ providerOptions }) => {
      server.urls[newerAnthropicGenerateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              role: 'assistant',
              content: [
                {
                  toolUse: {
                    toolUseId: 'json-tool-id',
                    name: 'json',
                    input: { name: 'Test' },
                  },
                },
              ],
            },
          },
          usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
          stopReason: 'tool_use',
        },
      };

      const result = await newerAnthropicModel.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions,
        responseFormat: {
          type: 'json',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
            },
            required: ['name'],
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;

      expect(requestBody.toolConfig.tools).toHaveLength(1);
      expect(requestBody.toolConfig.tools[0].toolSpec.name).toBe('json');
      expect(requestBody.toolConfig.toolChoice).toEqual({ any: {} });
      expect(requestBody.structuredOutputMode).toBeUndefined();
      expect(
        requestBody.additionalModelRequestFields?.output_config?.format,
      ).toBeUndefined();
      expect(result.content).toEqual([
        { type: 'text', text: '{"name":"Test"}' },
      ]);
      expect(result.finishReason.unified).toBe('stop');
      expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(
        true,
      );
    },
  );

  it('should remove a manually supplied output_config.format in jsonTool mode while preserving sibling fields', async () => {
    server.urls[newerAnthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                toolUse: {
                  toolUseId: 'json-tool-id',
                  name: 'json',
                  input: { name: 'Test' },
                },
              },
            ],
          },
        },
        usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
        stopReason: 'tool_use',
      },
    };

    await newerAnthropicModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        amazonBedrock: {
          structuredOutputMode: 'jsonTool',
          additionalModelRequestFields: {
            output_config: {
              effort: 'medium',
              format: { type: 'manually-supplied-format' },
            },
          },
        },
      },
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.additionalModelRequestFields?.output_config).toEqual({
      effort: 'medium',
    });
  });

  it('should force output_config.format for models that auto mode routes to the json tool', async () => {
    server.urls[opus5AnthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ text: '{"name":"Test"}' }],
          },
        },
        usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
        stopReason: 'end_turn',
      },
    };

    await opus5AnthropicModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        amazonBedrock: { structuredOutputMode: 'outputFormat' },
      },
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig).toBeUndefined();
    expect(
      requestBody.additionalModelRequestFields?.output_config?.format,
    ).toEqual({
      type: 'json_schema',
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { name: { type: 'string' } },
        required: ['name'],
      },
    });
  });

  it('should prefer amazonBedrock structuredOutputMode over anthropic structuredOutputMode', async () => {
    server.urls[newerAnthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                toolUse: {
                  toolUseId: 'json-tool-id',
                  name: 'json',
                  input: { name: 'Test' },
                },
              },
            ],
          },
        },
        usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
        stopReason: 'tool_use',
      },
    };

    await newerAnthropicModel.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        amazonBedrock: { structuredOutputMode: 'jsonTool' },
        anthropic: { structuredOutputMode: 'outputFormat' },
      },
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig.toolChoice).toEqual({ any: {} });
    expect(
      requestBody.additionalModelRequestFields?.output_config?.format,
    ).toBeUndefined();
  });

  it('should use native output_config.format for models with structured output support even without thinking enabled', async () => {
    server.urls[nativeStructuredOutputAnthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            content: [{ text: '{"name":"Test"}' }],
            role: 'assistant',
          },
        },
        usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
        stopReason: 'end_turn',
      },
    };

    await nativeStructuredOutputAnthropicModel.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Generate a name' }],
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
          },
          required: ['name'],
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig).toBeUndefined();

    expect(requestBody.additionalModelRequestFields?.output_config)
      .toMatchInlineSnapshot(`
      {
        "format": {
          "schema": {
            "additionalProperties": false,
            "properties": {
              "name": {
                "type": "string",
              },
            },
            "required": [
              "name",
            ],
            "type": "object",
          },
          "type": "json_schema",
        },
      }
    `);
  });

  it('should sanitize unsupported JSON schema keywords for native structured output', async () => {
    server.urls[nativeStructuredOutputAnthropicGenerateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            content: [{ text: '{"labels":["Spring","Summer","Autumn"]}' }],
            role: 'assistant',
          },
        },
        usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
        stopReason: 'end_turn',
      },
    };

    await nativeStructuredOutputAnthropicModel.doGenerate({
      prompt: TEST_PROMPT,
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            labels: {
              type: 'array',
              maxItems: 3,
              items: { type: 'string' },
            },
          },
          required: ['labels'],
          additionalProperties: false,
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.additionalModelRequestFields.output_config.format.schema)
      .toMatchInlineSnapshot(`
      {
        "additionalProperties": false,
        "properties": {
          "labels": {
            "description": "max items: 3.",
            "items": {
              "type": "string",
            },
            "type": "array",
          },
        },
        "required": [
          "labels",
        ],
        "type": "object",
      }
    `);
  });

  it.each([
    [opusAnthropicModelId, opusAnthropicGenerateUrl],
    [futureAnthropicModelId, futureAnthropicGenerateUrl],
  ])(
    'should use JSON instructions instead of a response tool when structured output is combined with tools on unsupported model %s',
    async (modelId, modelGenerateUrl) => {
      server.urls[modelGenerateUrl].response = {
        type: 'json-value',
        body: {
          output: {
            message: {
              content: [{ text: '```json\n{"name":"Test"}\n```.' }],
              role: 'assistant',
            },
          },
          usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
          stopReason: 'end_turn',
        },
      };

      const unsupportedModel = new AmazonBedrockChatLanguageModel(modelId, {
        baseUrl: () => baseUrl,
        headers: {},
        fetch: fakeFetchWithAuth,
        generateId: () => 'test-id',
      });

      const result = await unsupportedModel.doGenerate({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'Look up and generate a name' }],
          },
        ],
        responseFormat: {
          type: 'json',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
            },
            required: ['name'],
          },
        },
        tools: [
          {
            type: 'function',
            name: 'lookupName',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;

      expect(requestBody.toolConfig).toMatchInlineSnapshot(`
      {
        "tools": [
          {
            "toolSpec": {
              "inputSchema": {
                "json": {
                  "properties": {},
                  "type": "object",
                },
              },
              "name": "lookupName",
            },
          },
        ],
      }
    `);
      expect(
        requestBody.additionalModelRequestFields?.output_config,
      ).toMatchInlineSnapshot(`undefined`);
      expect(requestBody.system).toMatchInlineSnapshot(`
      [
        {
          "text": "JSON schema:
      {"type":"object","properties":{"name":{"type":"string"}},"required":["name"]}
      You MUST answer with only a JSON object that matches the JSON schema above. Do not wrap it in markdown fences or include any other text.",
        },
      ]
    `);
      expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "{"name":"Test"}",
          "type": "text",
        },
      ]
    `);
    },
  );

  it('should extract reasoning text with signature', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                reasoningContent: {
                  reasoningText: {
                    text: 'I need to think about this problem carefully...',
                    signature: 'abc123signature',
                  },
                },
              },
              { type: 'text', text: 'The answer is 42.' },
            ],
          },
        },
        usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
        stopReason: 'stop_sequence',
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": {
            "amazonBedrock": {
              "signature": "abc123signature",
            },
            "bedrock": {
              "signature": "abc123signature",
            },
          },
          "text": "I need to think about this problem carefully...",
          "type": "reasoning",
        },
        {
          "text": "The answer is 42.",
          "type": "text",
        },
      ]
    `);
  });

  it('should preserve empty text blocks between reasoning blocks', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                reasoningContent: {
                  reasoningText: {
                    text: 'thinking...',
                    signature: 'sig-1',
                  },
                },
              },
              { text: '' },
              {
                reasoningContent: {
                  reasoningText: {
                    text: 'more thinking...',
                    signature: 'sig-2',
                  },
                },
              },
              { text: 'The answer is 42.' },
            ],
          },
        },
        usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
        stopReason: 'stop_sequence',
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": {
            "amazonBedrock": {
              "signature": "sig-1",
            },
            "bedrock": {
              "signature": "sig-1",
            },
          },
          "text": "thinking...",
          "type": "reasoning",
        },
        {
          "text": "",
          "type": "text",
        },
        {
          "providerMetadata": {
            "amazonBedrock": {
              "signature": "sig-2",
            },
            "bedrock": {
              "signature": "sig-2",
            },
          },
          "text": "more thinking...",
          "type": "reasoning",
        },
        {
          "text": "The answer is 42.",
          "type": "text",
        },
      ]
    `);
  });

  it('should extract reasoning text without signature', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                reasoningContent: {
                  reasoningText: {
                    text: 'I need to think about this problem carefully...',
                  },
                },
              },
              { type: 'text', text: 'The answer is 42.' },
            ],
          },
        },
        usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
        stopReason: 'stop_sequence',
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "I need to think about this problem carefully...",
          "type": "reasoning",
        },
        {
          "text": "The answer is 42.",
          "type": "text",
        },
      ]
    `);
  });

  it('should extract redacted reasoning', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                reasoningContent: {
                  redactedReasoning: {
                    data: 'redacted-reasoning-data',
                  },
                },
              },
              { type: 'text', text: 'The answer is 42.' },
            ],
          },
        },
        usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
        stopReason: 'stop_sequence',
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": {
            "amazonBedrock": {
              "redactedData": "redacted-reasoning-data",
            },
            "bedrock": {
              "redactedData": "redacted-reasoning-data",
            },
          },
          "text": "",
          "type": "reasoning",
        },
        {
          "text": "The answer is 42.",
          "type": "text",
        },
      ]
    `);
  });

  it('should expose reasoning redacted as `redactedContent` for replay', async () => {
    // `redactedContent` is a member of the ReasoningContentBlock union
    // in the Converse API. OpenAI models on Bedrock (e.g. `us.openai.gpt-5.6-luna`)
    // return their encrypted reasoning in this shape. It is surfaced as provider
    // metadata so that it can be replayed on subsequent turns.
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                reasoningContent: {
                  redactedContent: 'encrypted-reasoning-payload',
                },
              },
              { type: 'text', text: 'The answer is 42.' },
            ],
          },
        },
        usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
        stopReason: 'stop_sequence',
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": {
            "amazonBedrock": {
              "redactedContent": "encrypted-reasoning-payload",
            },
            "bedrock": {
              "redactedContent": "encrypted-reasoning-payload",
            },
          },
          "text": "",
          "type": "reasoning",
        },
        {
          "text": "The answer is 42.",
          "type": "text",
        },
      ]
    `);
  });

  it('should handle multiple reasoning blocks', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                reasoningContent: {
                  reasoningText: {
                    text: 'First reasoning block',
                    signature: 'sig1',
                  },
                },
              },
              {
                reasoningContent: {
                  redactedReasoning: {
                    data: 'redacted-data',
                  },
                },
              },
              { type: 'text', text: 'The answer is 42.' },
            ],
          },
        },
        usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
        stopReason: 'stop_sequence',
      },
    };

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "providerMetadata": {
            "amazonBedrock": {
              "signature": "sig1",
            },
            "bedrock": {
              "signature": "sig1",
            },
          },
          "text": "First reasoning block",
          "type": "reasoning",
        },
        {
          "providerMetadata": {
            "amazonBedrock": {
              "redactedData": "redacted-data",
            },
            "bedrock": {
              "redactedData": "redacted-data",
            },
          },
          "text": "",
          "type": "reasoning",
        },
        {
          "text": "The answer is 42.",
          "type": "text",
        },
      ]
    `);
  });

  it('should omit toolConfig and filter tool content when conversation has tool calls but no active tools', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    const conversationWithToolCalls: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [{ type: 'text', text: 'What is the weather in Toronto?' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tool-call-1',
            toolName: 'weather',
            input: { city: 'Toronto' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tool-call-1',
            toolName: 'weather',
            output: {
              type: 'text',
              value: 'The weather in Toronto is 20°C.',
            },
          },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Now give me a summary.' }],
      },
    ];

    const result = await model.doGenerate({
      prompt: conversationWithToolCalls,
      tools: [],
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig).toMatchInlineSnapshot(`undefined`);

    expect(requestBody.messages).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "text": "What is the weather in Toronto?",
            },
            {
              "text": "Now give me a summary.",
            },
          ],
          "role": "user",
        },
      ]
    `);

    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "Tool calls and results removed from conversation because Bedrock does not support tool content without active tools.",
          "feature": "toolContent",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should handle JSON response format with schema', async () => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                toolUse: {
                  toolUseId: 'json-tool-id',
                  name: 'json',
                  input: {
                    recipe: {
                      name: 'Lasagna',
                      ingredients: ['pasta', 'cheese'],
                    },
                  },
                },
              },
            ],
          },
        },
        usage: { inputTokens: 4, outputTokens: 34, totalTokens: 38 },
        stopReason: 'tool_use',
      },
    };

    const result = await model.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'Generate a recipe' }],
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            recipe: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                ingredients: { type: 'array', items: { type: 'string' } },
              },
              required: ['name', 'ingredients'],
            },
          },
          required: ['recipe'],
        },
      },
    });

    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "{"recipe":{"name":"Lasagna","ingredients":["pasta","cheese"]}}",
          "type": "text",
        },
      ]
    `);

    expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(true);
    expect(result.finishReason).toMatchInlineSnapshot(`
      {
        "raw": "tool_use",
        "unified": "stop",
      }
    `);

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.toolConfig.tools).toHaveLength(1);
    expect(requestBody.toolConfig.tools[0].toolSpec.name).toBe('json');
    expect(requestBody.toolConfig.tools[0].toolSpec.description).toBe(
      'Respond with a JSON object.',
    );
    expect(requestBody.toolConfig.toolChoice).toEqual({ any: {} });
  });

  describe('json schema response format with json tool response', () => {
    let result: Awaited<ReturnType<typeof model.doGenerate>>;

    beforeEach(async () => {
      prepareJsonFixtureResponse('amazon-bedrock-json-tool.1');

      result = await model.doGenerate({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'Test' }] }],
        responseFormat: {
          type: 'json',
          schema: {
            type: 'object',
            properties: {
              elements: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    location: { type: 'string' },
                    temperature: { type: 'number' },
                    condition: { type: 'string' },
                  },
                  required: ['location', 'temperature', 'condition'],
                },
              },
            },
            required: ['elements'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      });
    });

    it('should pass json schema response format as a tool', async () => {
      const requestBody = await server.calls[0].requestBodyJson;

      expect(requestBody.toolConfig).toBeDefined();
      expect(requestBody.toolConfig.tools).toHaveLength(1);
      expect(requestBody.toolConfig.tools[0].toolSpec.name).toBe('json');
      expect(requestBody.toolConfig.tools[0].toolSpec.description).toBe(
        'Respond with a JSON object.',
      );
      expect(requestBody.toolConfig.toolChoice).toEqual({ any: {} });
    });

    it('should return the json response as text', async () => {
      expect(result.content).toMatchInlineSnapshot(`
        [
          {
            "text": "{"elements":[{"location":"San Francisco","temperature":-5,"condition":"snowy"},{"location":"London","temperature":0,"condition":"snowy"}]}",
            "type": "text",
          },
        ]
      `);
    });

    it('should send stop finish reason when json tool is used', async () => {
      expect(result.finishReason).toMatchInlineSnapshot(`
        {
          "raw": "tool_use",
          "unified": "stop",
        }
      `);
    });

    it('should set isJsonResponseFromTool in provider metadata', async () => {
      expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(
        true,
      );
    });
  });

  describe('json schema response format with other tool response', () => {
    let result: Awaited<ReturnType<typeof model.doGenerate>>;

    beforeEach(async () => {
      prepareJsonFixtureResponse('amazon-bedrock-json-other-tool.1');

      result = await model.doGenerate({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'Test' }] }],
        tools: [
          {
            type: 'function',
            name: 'get-weather',
            description: 'Get the weather in a location',
            inputSchema: {
              type: 'object',
              properties: {
                location: { type: 'string' },
              },
              required: ['location'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        ],
        responseFormat: {
          type: 'json',
          schema: {
            type: 'object',
            properties: {
              weather: { type: 'string' },
              temperature: { type: 'number' },
            },
            required: ['weather', 'temperature'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      });
    });

    it('should pass the tool and the json schema response format as tools', async () => {
      const requestBody = await server.calls[0].requestBodyJson;

      expect(requestBody.toolConfig).toBeDefined();
      expect(requestBody.toolConfig.tools).toHaveLength(2);
      expect(requestBody.toolConfig.tools[0].toolSpec.name).toBe('get-weather');
      expect(requestBody.toolConfig.tools[1].toolSpec.name).toBe('json');
      expect(requestBody.toolConfig.toolChoice).toEqual({ any: {} });
    });

    it('should return the regular tool call', async () => {
      expect(result.content).toMatchInlineSnapshot(`
        [
          {
            "input": "{"location":"San Francisco"}",
            "toolCallId": "toolu_01PQjhxo3eirCdKNvCJrKc8f",
            "toolName": "get-weather",
            "type": "tool-call",
          },
        ]
      `);
    });

    it('should send tool-calls finish reason', async () => {
      expect(result.finishReason).toMatchInlineSnapshot(`
        {
          "raw": "tool_use",
          "unified": "tool-calls",
        }
      `);
    });
  });

  it('should handle unsupported response format types', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
      responseFormat: { type: 'xml' as any },
    });

    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "Only text and json response formats are supported.",
          "feature": "responseFormat",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should omit toolConfig when conversation has tool calls but toolChoice is none', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    const conversationWithToolCalls: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [{ type: 'text', text: 'What is the weather in Toronto?' }],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tool-call-1',
            toolName: 'weather',
            input: { city: 'Toronto' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tool-call-1',
            toolName: 'weather',
            output: {
              type: 'text',
              value: 'The weather in Toronto is 20°C.',
            },
          },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'Now give me a summary.' }],
      },
    ];

    await model.doGenerate({
      prompt: conversationWithToolCalls,
      tools: [
        {
          type: 'function',
          name: 'weather',
          inputSchema: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
      toolChoice: { type: 'none' },
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.toolConfig).toMatchInlineSnapshot(`undefined`);
  });

  it('should clamp temperature above 1 to 1 and add warning', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
      temperature: 1.5,
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.inferenceConfig.temperature).toBe(1);
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "1.5 exceeds bedrock maximum of 1.0. clamped to 1.0",
          "feature": "temperature",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should clamp temperature below 0 to 0 and add warning', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
      temperature: -0.5,
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.inferenceConfig.temperature).toBe(0);
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "-0.5 is below bedrock minimum of 0. clamped to 0",
          "feature": "temperature",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should not clamp valid temperature between 0 and 1', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-text');

    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
      temperature: 0.7,
    });

    const requestBody = await server.calls[0].requestBodyJson;

    expect(requestBody.inferenceConfig.temperature).toBe(0.7);
    expect(result.warnings).toMatchInlineSnapshot(`[]`);
  });

  it('should include text content before JSON tool call in doGenerate', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-json-tool.2');

    const result = await model.doGenerate({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Generate JSON' }] },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { value: { type: 'string' } },
          required: ['value'],
        },
      },
    });

    // Text before the JSON tool call should be included
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "Let me generate that JSON for you.",
          "type": "text",
        },
        {
          "text": "{"value":"test data"}",
          "type": "text",
        },
      ]
    `);

    expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(true);
    expect(result.finishReason).toMatchInlineSnapshot(`
      {
        "raw": "tool_use",
        "unified": "stop",
      }
    `);
  });

  it('should preserve text response before JSON output (answering question then returning structured data)', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-json-tool-with-answer.1');

    const result = await model.doGenerate({
      prompt: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: "What's 2+2? Also the name to use is John Doe",
            },
          ],
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: {
            firstName: { type: 'string' },
            lastName: { type: 'string' },
          },
          required: ['firstName', 'lastName'],
          additionalProperties: false,
          $schema: 'http://json-schema.org/draft-07/schema#',
        },
      },
    });

    // Should preserve the answer text AND the structured JSON output
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "2 + 2 equals 4.",
          "type": "text",
        },
        {
          "text": "{"firstName":"John","lastName":"Doe"}",
          "type": "text",
        },
      ]
    `);

    expect(result.finishReason).toMatchInlineSnapshot(`
      {
        "raw": "tool_use",
        "unified": "stop",
      }
    `);
    expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(true);
  });

  it('should include multiple text blocks before JSON tool call in doGenerate', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-json-tool.3');

    const result = await model.doGenerate({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Generate data' }] },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { result: { type: 'number' } },
          required: ['result'],
        },
      },
    });

    // All text blocks before the JSON tool call should be included
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "First text block.",
          "type": "text",
        },
        {
          "text": "Second text block.",
          "type": "text",
        },
        {
          "text": "Third text block before JSON.",
          "type": "text",
        },
        {
          "text": "{"result":42}",
          "type": "text",
        },
      ]
    `);

    expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(true);
  });

  it('should handle regular tool call before JSON tool call in doGenerate', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-json-with-tool.1');

    const result = await model.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Test' }] }],
      tools: [
        {
          type: 'function',
          name: 'get-weather',
          inputSchema: {
            type: 'object',
            properties: { location: { type: 'string' } },
            required: ['location'],
          },
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { result: { type: 'string' } },
          required: ['result'],
        },
      },
    });

    // Should include text, regular tool call, more text, and JSON as text
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "Let me call a tool first.",
          "type": "text",
        },
        {
          "input": "{"location":"SF"}",
          "toolCallId": "tool-1",
          "toolName": "get-weather",
          "type": "tool-call",
        },
        {
          "text": "Now the JSON.",
          "type": "text",
        },
        {
          "text": "{"result":"data"}",
          "type": "text",
        },
      ]
    `);

    expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(true);
    expect(result.finishReason).toMatchInlineSnapshot(`
      {
        "raw": "tool_use",
        "unified": "stop",
      }
    `);
  });

  it('should handle multiple regular tool calls before JSON tool call in doGenerate', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-json-with-tools.1');

    const result = await model.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Test' }] }],
      tools: [
        {
          type: 'function',
          name: 'tool-a',
          inputSchema: {
            type: 'object',
            properties: { param: { type: 'string' } },
          },
        },
        {
          type: 'function',
          name: 'tool-b',
          inputSchema: {
            type: 'object',
            properties: { param: { type: 'string' } },
          },
        },
      ],
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { final: { type: 'string' } },
          required: ['final'],
        },
      },
    });

    // Should preserve all content
    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "Calling multiple tools.",
          "type": "text",
        },
        {
          "input": "{"param":"a"}",
          "toolCallId": "tool-1",
          "toolName": "tool-a",
          "type": "tool-call",
        },
        {
          "input": "{"param":"b"}",
          "toolCallId": "tool-2",
          "toolName": "tool-b",
          "type": "tool-call",
        },
        {
          "text": "Finally the JSON response.",
          "type": "text",
        },
        {
          "text": "{"final":"result"}",
          "type": "text",
        },
      ]
    `);

    expect(result.providerMetadata?.bedrock?.isJsonResponseFromTool).toBe(true);
    expect(result.finishReason).toMatchInlineSnapshot(`
      {
        "raw": "tool_use",
        "unified": "stop",
      }
    `);
  });

  it('should support tool calls with empty input (no arguments)', async () => {
    prepareJsonFixtureResponse('amazon-bedrock-tool-no-args');

    const result = await model.doGenerate({
      tools: [
        {
          type: 'function',
          name: 'updateIssueList',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
            additionalProperties: false,
            $schema: 'http://json-schema.org/draft-07/schema#',
          },
        },
      ],
      prompt: TEST_PROMPT,
    });

    expect(result.content).toMatchInlineSnapshot(`
      [
        {
          "text": "I'll update the issue list for you.",
          "type": "text",
        },
        {
          "input": "{}",
          "toolCallId": "tool-use-id",
          "toolName": "updateIssueList",
          "type": "tool-call",
        },
      ]
    `);
  });

  describe('legacy Anthropic model capabilities', () => {
    const simpleResponse = {
      type: 'json-value' as const,
      body: {
        output: {
          message: { content: [{ text: 'Hello' }], role: 'assistant' },
        },
        stopReason: 'stop_sequence',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    };

    it('should use budget-based reasoning for a platform-prefixed Claude 3.5 model', async () => {
      server.urls[anthropicGenerateUrl].response = simpleResponse;

      await legacyAnthropic35Model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.thinking).toEqual({
        type: 'enabled',
        budget_tokens: Math.round(4096 * 0.6),
      });
      expect(
        requestBody.additionalModelRequestFields?.output_config,
      ).toBeUndefined();
    });

    it('should use the JSON tool fallback for a platform-prefixed Claude 3.7 model', async () => {
      server.urls[legacyAnthropic37GenerateUrl].response = simpleResponse;

      await legacyAnthropic37Model.doGenerate({
        prompt: TEST_PROMPT,
        responseFormat: {
          type: 'json',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
            },
            required: ['name'],
            additionalProperties: false,
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.toolConfig?.tools).toHaveLength(1);
      expect(requestBody.toolConfig?.tools[0].toolSpec.name).toBe('json');
      expect(
        requestBody.additionalModelRequestFields?.output_config,
      ).toBeUndefined();
    });
  });

  describe('top-level reasoning parameter', () => {
    const simpleResponse = {
      type: 'json-value' as const,
      body: {
        output: {
          message: { content: [{ text: 'Hello' }], role: 'assistant' },
        },
        stopReason: 'stop_sequence',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    };

    it('should not set reasoning config when reasoning is "provider-default" for newer Anthropic models', async () => {
      server.urls[newerAnthropicGenerateUrl].response = simpleResponse;

      await newerAnthropicModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'provider-default',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(
        requestBody.additionalModelRequestFields?.thinking,
      ).toBeUndefined();
      expect(
        requestBody.additionalModelRequestFields?.output_config,
      ).toBeUndefined();
    });

    it('should map reasoning to adaptive thinking with effort for newer Anthropic models', async () => {
      server.urls[newerAnthropicGenerateUrl].response = simpleResponse;

      await newerAnthropicModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.thinking).toEqual({
        type: 'adaptive',
      });
      expect(
        requestBody.additionalModelRequestFields?.output_config?.effort,
      ).toBe('high');
    });

    it('should map reasoning "xhigh" to effort "high" for newer Anthropic models without xhigh effort', async () => {
      server.urls[newerAnthropicGenerateUrl].response = simpleResponse;

      const result = await newerAnthropicModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'xhigh',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.thinking).toEqual({
        type: 'adaptive',
      });
      expect(
        requestBody.additionalModelRequestFields?.output_config?.effort,
      ).toBe('high');
      expect(result.warnings).toContainEqual({
        type: 'compatibility',
        feature: 'reasoning',
        details:
          'reasoning "xhigh" is not directly supported by this model. mapped to effort "high".',
      });
    });

    it('should map reasoning "max" directly for newer Anthropic models', async () => {
      server.urls[newerAnthropicGenerateUrl].response = simpleResponse;

      const result = await newerAnthropicModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'max',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(
        requestBody.additionalModelRequestFields?.output_config?.effort,
      ).toBe('max');
      expect(result.warnings).toEqual([]);
    });

    it('should warn when reasoning "minimal" is mapped for newer Anthropic models', async () => {
      server.urls[newerAnthropicGenerateUrl].response = simpleResponse;

      const result = await newerAnthropicModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'minimal',
      });

      expect(result.warnings).toContainEqual({
        type: 'compatibility',
        feature: 'reasoning',
        details:
          'reasoning "minimal" is not directly supported by this model. mapped to effort "low".',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(
        requestBody.additionalModelRequestFields?.output_config?.effort,
      ).toBe('low');
    });

    it('should map reasoning to budget-based thinking for older Anthropic models', async () => {
      prepareJsonFixtureResponse('amazon-bedrock-text');

      await model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.thinking).toEqual({
        type: 'enabled',
        budget_tokens: Math.max(1024, Math.round(4096 * 0.6)),
      });
    });

    it('should map reasoning to budget with minimum of 1024 tokens for older Anthropic models', async () => {
      prepareJsonFixtureResponse('amazon-bedrock-text');

      await model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'minimal',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(
        requestBody.additionalModelRequestFields?.thinking?.budget_tokens,
      ).toBe(1024);
    });

    it('should map reasoning "max" to reasoning_effort "high" for OpenAI gpt-oss models', async () => {
      server.urls[openaiGenerateUrl].response = simpleResponse;

      const result = await openaiModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'max',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.reasoning_effort).toBe(
        'high',
      );
      expect(result.warnings).toEqual([
        {
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "max" is not directly supported by this model. mapped to effort "high".',
        },
      ]);
    });

    it.each(['medium'] as const)(
      'should map reasoning "%s" directly to reasoning_effort for OpenAI gpt-oss models',
      async reasoning => {
        server.urls[openaiGenerateUrl].response = simpleResponse;

        const result = await openaiModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.additionalModelRequestFields?.reasoning_effort).toBe(
          reasoning,
        );
        expect(
          requestBody.additionalModelRequestFields?.thinking,
        ).toBeUndefined();
        expect(
          requestBody.additionalModelRequestFields?.reasoningConfig,
        ).toBeUndefined();
        expect(result.warnings).toEqual([]);
      },
    );

    it('should map portable reasoning for Nova 2', async () => {
      server.urls[novaGenerateUrl].response = simpleResponse;

      await novaModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.reasoningConfig).toEqual(
        {
          type: 'enabled',
          maxReasoningEffort: 'high',
        },
      );
    });

    it.each(['xhigh', 'max'] as const)(
      'should coerce portable reasoning "%s" to high for Nova 2 with a warning',
      async reasoning => {
        server.urls[novaGenerateUrl].response = simpleResponse;

        const result = await novaModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(
          requestBody.additionalModelRequestFields?.reasoningConfig,
        ).toEqual({
          type: 'enabled',
          maxReasoningEffort: 'high',
        });
        expect(result.warnings).toEqual([
          {
            type: 'compatibility',
            feature: 'reasoning',
            details: `reasoning "${reasoning}" is not directly supported by this model. mapped to effort "high".`,
          },
        ]);
      },
    );

    it('should omit maxOutputTokens for Nova 2 high reasoning', async () => {
      server.urls[novaGenerateUrl].response = simpleResponse;

      const result = await novaModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
        maxOutputTokens: 1024,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.inferenceConfig?.maxTokens).toBeUndefined();
      expect(requestBody.additionalModelRequestFields?.reasoningConfig).toEqual(
        {
          type: 'enabled',
          maxReasoningEffort: 'high',
        },
      );
      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'maxOutputTokens',
        details: `maxOutputTokens is not supported by ${novaModelId} when high reasoning is enabled and will be ignored`,
      });
    });

    it('should preserve maxOutputTokens for Nova 2 medium reasoning', async () => {
      server.urls[novaGenerateUrl].response = simpleResponse;

      const result = await novaModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'medium',
        maxOutputTokens: 1024,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.inferenceConfig?.maxTokens).toBe(1024);
      expect(requestBody.additionalModelRequestFields?.reasoningConfig).toEqual(
        {
          type: 'enabled',
          maxReasoningEffort: 'medium',
        },
      );
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'maxOutputTokens' }),
      );
    });

    it.each(['xhigh', 'max'] as const)(
      'should omit maxOutputTokens for Nova 2 portable reasoning "%s" coerced to high',
      async reasoning => {
        server.urls[novaGenerateUrl].response = simpleResponse;

        const result = await novaModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
          maxOutputTokens: 1024,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.inferenceConfig?.maxTokens).toBeUndefined();
        expect(
          requestBody.additionalModelRequestFields?.reasoningConfig,
        ).toEqual({
          type: 'enabled',
          maxReasoningEffort: 'high',
        });
        expect(result.warnings).toContainEqual(
          expect.objectContaining({ feature: 'maxOutputTokens' }),
        );
      },
    );

    it('should omit maxOutputTokens for Nova 2 explicit max reasoning effort', async () => {
      server.urls[novaGenerateUrl].response = simpleResponse;

      const result = await novaModel.doGenerate({
        prompt: TEST_PROMPT,
        maxOutputTokens: 1024,
        providerOptions: {
          amazonBedrock: {
            reasoningConfig: {
              type: 'enabled',
              maxReasoningEffort: 'max',
            },
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.inferenceConfig?.maxTokens).toBeUndefined();
      expect(requestBody.additionalModelRequestFields?.reasoningConfig).toEqual(
        {
          type: 'enabled',
          maxReasoningEffort: 'max',
        },
      );
      expect(result.warnings).toContainEqual(
        expect.objectContaining({ feature: 'maxOutputTokens' }),
      );
    });

    it.each([
      ['high', { type: 'enabled' }],
      ['high', {}],
      ['max', { type: 'enabled' }],
      ['max', {}],
      ['high', { type: undefined, maxReasoningEffort: undefined }],
      ['max', { type: 'enabled', maxReasoningEffort: undefined }],
    ] as const)(
      'should derive portable %s effort with partial Nova 2 reasoningConfig %j',
      async (reasoning, reasoningConfig) => {
        server.urls[novaGenerateUrl].response = simpleResponse;

        const result = await novaModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
          providerOptions: {
            amazonBedrock: {
              reasoningConfig,
            },
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(
          requestBody.additionalModelRequestFields?.reasoningConfig,
        ).toEqual({ type: 'enabled', maxReasoningEffort: 'high' });
        expect(result.warnings).toEqual(
          reasoning === 'max'
            ? [
                {
                  type: 'compatibility',
                  feature: 'reasoning',
                  details:
                    'reasoning "max" is not directly supported by this model. mapped to effort "high".',
                },
              ]
            : [],
        );
      },
    );

    it('should ignore portable reasoning for models without known reasoning support', async () => {
      server.urls[novaMicroGenerateUrl].response = simpleResponse;

      const result = await novaMicroModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(
        requestBody.additionalModelRequestFields?.reasoningConfig,
      ).toBeUndefined();
      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'reasoning',
        details:
          'Portable reasoning is not supported for this model and will be ignored. If the model supports a provider-specific reasoning configuration, use providerOptions.amazonBedrock.reasoningConfig.',
      });
    });

    it('should forward explicit reasoningConfig for models without known reasoning support', async () => {
      server.urls[novaMicroGenerateUrl].response = simpleResponse;

      await novaMicroModel.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          amazonBedrock: {
            reasoningConfig: {
              type: 'enabled',
              maxReasoningEffort: 'high',
            },
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.reasoningConfig).toEqual(
        {
          type: 'enabled',
          maxReasoningEffort: 'high',
        },
      );
    });

    it('should let explicit reasoningConfig fields win over derived reasoning values', async () => {
      prepareJsonFixtureResponse('amazon-bedrock-text');

      await model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
        providerOptions: {
          bedrock: {
            reasoningConfig: {
              type: 'enabled',
              budgetTokens: 5000,
            },
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.thinking).toEqual({
        type: 'enabled',
        budget_tokens: 5000,
      });
    });

    it.each([
      ['minimal', 'amazonBedrock'],
      ['high', 'amazonBedrock'],
      ['high', 'bedrock'],
      ['max', 'amazonBedrock'],
      ['max', 'bedrock'],
    ] as const)(
      'should preserve an explicit budget and derive enabled thinking with portable %s reasoning under %s',
      async (reasoning, providerKey) => {
        prepareJsonFixtureResponse('amazon-bedrock-text');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
          maxOutputTokens: 1024,
          providerOptions: {
            [providerKey]: { reasoningConfig: { budgetTokens: 5000 } },
          },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.additionalModelRequestFields?.thinking).toEqual({
          type: 'enabled',
          budget_tokens: 5000,
        });
        expect(body.inferenceConfig?.maxTokens).toBe(6024);
        expect(
          body.additionalModelRequestFields?.output_config,
        ).toBeUndefined();
        expect(result.warnings).toEqual([]);
      },
    );

    it.each(['minimal', 'max'] as const)(
      'should fill adaptive thinking type without mapping overridden %s effort',
      async reasoning => {
        server.urls[newerAnthropicGenerateUrl].response = simpleResponse;

        const result = await newerAnthropicModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
          providerOptions: {
            amazonBedrock: { reasoningConfig: { maxReasoningEffort: 'low' } },
          },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.additionalModelRequestFields?.thinking).toEqual({
          type: 'adaptive',
        });
        expect(body.additionalModelRequestFields?.output_config?.effort).toBe(
          'low',
        );
        expect(result.warnings).toEqual([]);
      },
    );

    it('should fill enabled Nova thinking without mapping an explicit effort-only override', async () => {
      server.urls[novaGenerateUrl].response = simpleResponse;

      const result = await novaModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'max',
        providerOptions: {
          amazonBedrock: { reasoningConfig: { maxReasoningEffort: 'low' } },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.additionalModelRequestFields?.reasoningConfig).toEqual({
        type: 'enabled',
        maxReasoningEffort: 'low',
      });
      expect(result.warnings).toEqual([]);
    });

    it.each(['none', 'high', 'max'] as const)(
      'should preserve disabled thinking with portable %s and explicit budget/effort',
      async reasoning => {
        server.urls[newerAnthropicGenerateUrl].response = simpleResponse;
        const reasoningConfig = {
          type: 'disabled',
          budgetTokens: 5000,
          maxReasoningEffort: 'low',
        } as const;

        const result = await newerAnthropicModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
          providerOptions: { amazonBedrock: { reasoningConfig } },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.additionalModelRequestFields?.thinking).toEqual({
          type: 'disabled',
        });
        expect(
          body.additionalModelRequestFields?.output_config,
        ).toBeUndefined();
        expect(result.warnings).toEqual([]);
        expect(reasoningConfig).toEqual({
          type: 'disabled',
          budgetTokens: 5000,
          maxReasoningEffort: 'low',
        });
      },
    );

    it.each(['amazonBedrock', 'bedrock'] as const)(
      'should derive a portable budget with type-only %s reasoningConfig for older Anthropic models',
      async providerKey => {
        prepareJsonFixtureResponse('amazon-bedrock-text');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
          providerOptions: {
            [providerKey]: {
              reasoningConfig: { type: 'enabled', budgetTokens: undefined },
            },
          },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.additionalModelRequestFields?.thinking).toEqual({
          type: 'enabled',
          budget_tokens: Math.round(4096 * 0.6),
        });
        expect(result.warnings).toEqual([]);
      },
    );

    it.each(['amazonBedrock', 'bedrock'] as const)(
      'should derive portable effort with display-only %s reasoningConfig for newer Anthropic models',
      async providerKey => {
        server.urls[newerAnthropicGenerateUrl].response = simpleResponse;

        const result = await newerAnthropicModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
          providerOptions: {
            [providerKey]: {
              reasoningConfig: { display: 'summarized', type: undefined },
            },
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.additionalModelRequestFields?.thinking).toEqual({
          type: 'adaptive',
          display: 'summarized',
        });
        expect(
          requestBody.additionalModelRequestFields?.output_config?.effort,
        ).toBe('high');
        expect(result.warnings).toEqual([]);
      },
    );

    it('should honor reasoning "none" with display-only reasoningConfig', async () => {
      server.urls[newerAnthropicGenerateUrl].response = simpleResponse;

      const result = await newerAnthropicModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'none',
        providerOptions: {
          bedrock: {
            reasoningConfig: { display: 'summarized' },
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.thinking).toEqual({
        type: 'disabled',
      });
      expect(
        requestBody.additionalModelRequestFields?.output_config,
      ).toBeUndefined();
      expect(result.warnings).toEqual([]);
    });

    it('should not map or warn about portable max when reasoningConfig disables thinking', async () => {
      server.urls[novaGenerateUrl].response = simpleResponse;

      const result = await novaModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'max',
        maxOutputTokens: 1024,
        providerOptions: {
          amazonBedrock: { reasoningConfig: { type: 'disabled' } },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(
        body.additionalModelRequestFields?.reasoningConfig,
      ).toBeUndefined();
      expect(body.inferenceConfig?.maxTokens).toBe(1024);
      expect(result.warnings).toEqual([]);
    });

    it('should preserve an explicit thinking budget alongside portable effort for adaptive-capable models', async () => {
      server.urls[newerAnthropicGenerateUrl].response = simpleResponse;

      await newerAnthropicModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
        providerOptions: {
          bedrock: {
            reasoningConfig: { type: 'enabled', budgetTokens: 3000 },
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.thinking).toEqual({
        type: 'enabled',
        budget_tokens: 3000,
      });
      expect(
        requestBody.additionalModelRequestFields?.output_config?.effort,
      ).toBe('high');
    });

    it.each(['amazonBedrock', 'bedrock'] as const)(
      'should ignore portable max without warnings when %s reasoning effort is explicit',
      async providerKey => {
        server.urls[novaGenerateUrl].response = simpleResponse;

        const result = await novaModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'max',
          maxOutputTokens: 1024,
          providerOptions: {
            [providerKey]: {
              reasoningConfig: { type: 'enabled', maxReasoningEffort: 'low' },
            },
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(
          requestBody.additionalModelRequestFields?.reasoningConfig,
        ).toEqual({ type: 'enabled', maxReasoningEffort: 'low' });
        expect(requestBody.inferenceConfig?.maxTokens).toBe(1024);
        expect(result.warnings).toEqual([]);
      },
    );

    it('should strip temperature, topP, topK for Anthropic models when reasoning enables thinking', async () => {
      prepareJsonFixtureResponse('amazon-bedrock-text');

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
        temperature: 0.7,
        topP: 0.9,
        topK: 5,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.inferenceConfig?.temperature).toBeUndefined();
      expect(requestBody.inferenceConfig?.topP).toBeUndefined();
      expect(requestBody.inferenceConfig?.topK).toBeUndefined();
      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'temperature',
        details: 'temperature is not supported when thinking is enabled',
      });
      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'topP',
        details: 'topP is not supported when thinking is enabled',
      });
      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'topK',
        details: 'topK is not supported when thinking is enabled',
      });
    });

    it('should omit thinking for reasoning "none" on Claude 3', async () => {
      prepareJsonFixtureResponse('amazon-bedrock-text');

      await model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'none',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(
        requestBody.additionalModelRequestFields?.thinking,
      ).toBeUndefined();
    });

    it('should send reasoning "none" directly for OpenAI models with unknown reasoning efforts', async () => {
      server.urls[usOpenaiGenerateUrl].response = simpleResponse;
      const usOpenaiModel = new AmazonBedrockChatLanguageModel(
        usOpenaiModelId,
        {
          baseUrl: () => baseUrl,
          headers: {},
          fetch: fakeFetchWithAuth,
          generateId: () => 'test-id',
        },
      );

      const result = await usOpenaiModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'none',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.reasoning).toEqual({
        effort: 'none',
      });
      expect(result.warnings).toEqual([]);
    });

    it('should disable reasoning for Nova 2 models with reasoning "none"', async () => {
      server.urls[novaGenerateUrl].response = simpleResponse;

      const result = await novaModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'none',
      });

      // Nova 2 reasoning is disabled unless a reasoning effort is sent.
      const requestBody = await server.calls[0].requestBodyJson;
      expect(
        requestBody.additionalModelRequestFields?.reasoningConfig,
      ).toBeUndefined();
      expect(result.warnings).toEqual([]);
    });

    it('should warn for reasoning "none" on models without reasoning configuration', async () => {
      server.urls[novaMicroGenerateUrl].response = simpleResponse;

      const result = await novaMicroModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'none',
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({ type: 'unsupported', feature: 'reasoning' }),
      );
    });

    it('should map reasoning "none" to the lowest effort for OpenAI models', async () => {
      server.urls[openaiGenerateUrl].response = simpleResponse;

      const result = await openaiModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'none',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields?.reasoning_effort).toBe(
        'low',
      );
      expect(result.warnings).toContainEqual({
        type: 'compatibility',
        feature: 'reasoning',
        details:
          'reasoning "none" is not directly supported by this model. mapped to effort "low".',
      });
    });

    it.each(['low', 'medium', 'high', 'xhigh', 'max'] as const)(
      'should map reasoning "%s" directly to nested reasoning.effort for Amazon Ergo',
      async reasoning => {
        server.urls[globalErgoGenerateUrl].response = simpleResponse;

        const result = await ergoModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.additionalModelRequestFields).toStrictEqual({
          reasoning: { effort: reasoning },
        });
        expect(result.warnings).toEqual([]);
      },
    );

    // Amazon Ergo always reasons and rejects the 'none' and 'minimal' efforts.
    it.each(['none', 'minimal'] as const)(
      'should map reasoning "%s" to the lowest effort for Amazon Ergo',
      async reasoning => {
        server.urls[globalErgoGenerateUrl].response = simpleResponse;

        const result = await ergoModel.doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.additionalModelRequestFields).toStrictEqual({
          reasoning: { effort: 'low' },
        });
        expect(result.warnings).toEqual([
          {
            type: 'compatibility',
            feature: 'reasoning',
            details: `reasoning "${reasoning}" is not directly supported by this model. mapped to effort "low".`,
          },
        ]);
      },
    );

    it('should keep a requested reasoning summary when mapping reasoning for Amazon Ergo', async () => {
      server.urls[globalErgoGenerateUrl].response = simpleResponse;

      const result = await ergoModel.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
        providerOptions: {
          amazonBedrock: {
            additionalModelRequestFields: { reasoning: { summary: 'auto' } },
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields).toStrictEqual({
        reasoning: { summary: 'auto', effort: 'high' },
      });
      expect(result.warnings).toEqual([]);
    });

    it('should not send a reasoning effort for Amazon Ergo without a reasoning setting', async () => {
      server.urls[globalErgoGenerateUrl].response = simpleResponse;

      const result = await ergoModel.doGenerate({
        prompt: TEST_PROMPT,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.additionalModelRequestFields).toBeUndefined();
      expect(result.warnings).toEqual([]);
    });
  });
});

describe('disabled Anthropic thinking', () => {
  async function request(
    reasoningModelId: string,
    options: Omit<LanguageModelV4CallOptions, 'prompt'>,
  ) {
    const url = `${baseUrl}/model/${encodeURIComponent(reasoningModelId)}/converse`;
    server.urls[url].response = {
      type: 'json-value',
      body: {
        output: {
          message: { role: 'assistant', content: [{ text: 'Hello' }] },
        },
        stopReason: 'end_turn',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    };
    const reasoningModel = new AmazonBedrockChatLanguageModel(
      reasoningModelId,
      {
        baseUrl: () => baseUrl,
        fetch: fakeFetchWithAuth,
        generateId: () => 'test-id',
      },
    );
    const { warnings } = await reasoningModel.doGenerate({
      prompt: TEST_PROMPT,
      ...options,
    });
    return { body: await server.calls[0].requestBodyJson, warnings };
  }

  it.each([
    [anthropicModelId, 'explicit', false],
    [legacyAnthropic37ModelId, 'portable', true],
    [sonnet5AnthropicModelId, 'portable', true],
    [sonnet5AnthropicModelId, 'explicit', true],
  ] as const)(
    'should serialize disabled thinking only when supported by %s (%s configuration)',
    async (reasoningModelId, source, supportsThinking) => {
      const { body, warnings } = await request(
        reasoningModelId,
        source === 'portable'
          ? { reasoning: 'none' }
          : {
              providerOptions: {
                amazonBedrock: { reasoningConfig: { type: 'disabled' } },
              },
            },
      );

      expect(body.additionalModelRequestFields).toEqual(
        supportsThinking ? { thinking: { type: 'disabled' } } : undefined,
      );
      expect(warnings).toEqual([]);
    },
  );

  it('should preserve request settings without adding a thinking budget or display', async () => {
    const { body, warnings } = await request(newerAnthropicModelId, {
      maxOutputTokens: 1024,
      temperature: 0.7,
      topP: 0.9,
      topK: 5,
      providerOptions: {
        amazonBedrock: {
          reasoningConfig: {
            type: 'disabled',
            budgetTokens: 3000,
            display: 'summarized',
          },
          additionalModelRequestFields: { custom: 'preserved' },
        },
      },
    });

    expect(body.additionalModelRequestFields).toEqual({
      custom: 'preserved',
      thinking: { type: 'disabled' },
    });
    expect(body.inferenceConfig).toEqual({
      maxTokens: 1024,
      temperature: 0.7,
      topP: 0.9,
      topK: 5,
    });
    expect(warnings).toEqual([]);
  });

  it.each([
    [sonnet55AnthropicModelId, 'between_tools'],
    [opus55AnthropicModelId, 'adaptive'],
  ] as const)(
    'should use supported thinking for portable none on %s',
    async (reasoningModelId, thinkingType) => {
      const { body, warnings } = await request(reasoningModelId, {
        reasoning: 'none',
      });

      expect(body.additionalModelRequestFields).toEqual({
        thinking: { type: thinkingType },
        ...(thinkingType === 'adaptive' && {
          output_config: { effort: 'low' },
        }),
      });
      expect(warnings).toEqual([
        {
          type: 'compatibility',
          feature: 'reasoning',
          details: `thinking cannot be disabled for ${reasoningModelId}. Using '${thinkingType}' thinking instead.`,
        },
      ]);
    },
  );

  it.each([
    [sonnet55AnthropicModelId, 'between_tools'],
    [opus55AnthropicModelId, 'adaptive'],
  ] as const)(
    'should warn and preserve effort when explicit disabled thinking is rejected on %s',
    async (reasoningModelId, thinkingType) => {
      const { body, warnings } = await request(reasoningModelId, {
        providerOptions: {
          amazonBedrock: {
            reasoningConfig: { type: 'disabled', maxReasoningEffort: 'high' },
            additionalModelRequestFields: {
              thinking: { type: 'disabled', budget_tokens: 3000 },
            },
          },
        },
      });

      expect(body.additionalModelRequestFields).toEqual({
        thinking: { type: thinkingType },
        output_config: { effort: 'high' },
      });
      expect(warnings).toEqual([
        expect.objectContaining({
          type: 'unsupported',
          feature: 'providerOptions.amazonBedrock.reasoningConfig',
        }),
      ]);
    },
  );

  it.each([
    ['raw', undefined, 'max'],
    ['typed over raw', 'high', 'high'],
  ] as const)(
    'should preserve %s effort when portable none falls back to adaptive thinking',
    async (_source, typedEffort, expectedEffort) => {
      const { body, warnings } = await request(opus55AnthropicModelId, {
        reasoning: 'none',
        providerOptions: {
          amazonBedrock: {
            reasoningConfig:
              typedEffort != null
                ? { maxReasoningEffort: typedEffort }
                : undefined,
            additionalModelRequestFields: { output_config: { effort: 'max' } },
          },
        },
      });

      expect(body.additionalModelRequestFields).toEqual({
        thinking: { type: 'adaptive' },
        output_config: { effort: expectedEffort },
      });
      expect(warnings).toEqual([
        expect.objectContaining({
          type: 'compatibility',
          feature: 'reasoning',
        }),
      ]);
    },
  );

  it.each([
    [opus5AnthropicModelId, 'typed', 'xhigh', 'disabled'],
    [sonnet55AnthropicModelId, 'raw', 'max', 'between_tools'],
  ] as const)(
    'should lower incompatible %s %s %s effort for %s thinking',
    async (reasoningModelId, source, effort, thinkingType) => {
      const { body, warnings } = await request(reasoningModelId, {
        providerOptions: {
          amazonBedrock: {
            reasoningConfig: {
              type: 'disabled',
              ...(source === 'typed' && { maxReasoningEffort: effort }),
            },
            additionalModelRequestFields: {
              custom: 'preserved',
              output_config: {
                custom: 'also-preserved',
                ...(source === 'raw' && { effort }),
              },
            },
          },
        },
      });

      expect(body.additionalModelRequestFields).toEqual({
        custom: 'preserved',
        thinking: { type: thinkingType },
        output_config: { custom: 'also-preserved', effort: 'high' },
      });
      expect(warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature:
            source === 'typed'
              ? 'providerOptions.amazonBedrock.reasoningConfig.maxReasoningEffort'
              : 'providerOptions.amazonBedrock.additionalModelRequestFields.output_config.effort',
        }),
      );
    },
  );
});

it.each([
  [futureAnthropicModelId, futureAnthropicGenerateUrl, false],
  [futureAnthropicModelId, futureAnthropicGenerateUrl, true],
  [futureMinorAnthropicModelId, futureMinorAnthropicGenerateUrl, false],
  [futureMinorAnthropicModelId, futureMinorAnthropicGenerateUrl, true],
] as const)(
  'should use JSON instructions for future Claude model %s at %s (with tools: %s)',
  async (modelId, generateUrl, withTools) => {
    server.urls[generateUrl].response = {
      type: 'json-value',
      body: {
        output: {
          message: {
            role: 'assistant',
            content: [{ text: '{"name":"Test"}' }],
          },
        },
        usage: { inputTokens: 4, outputTokens: 10, totalTokens: 14 },
        stopReason: 'end_turn',
      },
    };
    const model = new AmazonBedrockChatLanguageModel(modelId, {
      baseUrl: () => baseUrl,
      headers: {},
      fetch: fakeFetchWithAuth,
      generateId: () => 'test-id',
    });
    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
      responseFormat: {
        type: 'json',
        schema: { type: 'object', properties: { name: { type: 'string' } } },
      },
      tools: withTools
        ? [
            {
              type: 'function',
              name: 'lookup',
              strict: true,
              inputSchema: {
                type: 'object',
                properties: {},
                additionalProperties: false,
              },
            },
          ]
        : undefined,
    });
    const body = await server.calls[0].requestBodyJson;
    expect(
      body.additionalModelRequestFields?.output_config?.format,
    ).toBeUndefined();
    expect(body.system).toEqual(
      expect.arrayContaining([
        {
          text: expect.stringContaining(
            'You MUST answer with only a JSON object',
          ),
        },
      ]),
    );
    if (withTools) {
      expect(body.toolConfig.tools).toHaveLength(1);
      expect(body.toolConfig.tools[0].toolSpec.name).toBe('lookup');
      expect(body.toolConfig.tools[0].toolSpec.strict).toBeUndefined();
    } else {
      expect(body.toolConfig).toBeUndefined();
    }
    expect(result.content).toEqual([{ type: 'text', text: '{"name":"Test"}' }]);
  },
);
