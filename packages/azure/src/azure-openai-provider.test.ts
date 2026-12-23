import type {
  EmbeddingModelV4Embedding,
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4GenerateResult,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import { EXPERIMENTAL_EMBEDDING_MODEL_MAX_INPUT_BYTES_PER_CALL } from '@ai-sdk/provider-utils';
import {
  convertReadableStreamToArray,
  mockId,
} from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import fs from 'node:fs';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { OpenAIResponsesLanguageModel } from '@ai-sdk/openai/internal';
import { createAzure, type AzureDeepSeekLanguageModelOptions } from './index';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const TEST_PROMPT: LanguageModelV4Prompt = [
  { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
];

function prepareJsonFixtureResponse(
  filename: string,
  headers?: Record<string, string>,
  endpoint: 'responses' | 'chat' = 'responses',
) {
  const url =
    endpoint === 'chat'
      ? 'https://test-resource.openai.azure.com/openai/v1/chat/completions'
      : 'https://test-resource.openai.azure.com/openai/v1/responses';

  server.urls[url].response = {
    type: 'json-value',
    headers,
    body: JSON.parse(
      fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
    ),
  };
}

function prepareChunksFixtureResponse(
  filename: string,
  headers?: Record<string, string>,
  endpoint: 'responses' | 'chat' = 'responses',
) {
  const chunks = fs
    .readFileSync(`src/__fixtures__/${filename}.chunks.txt`, 'utf8')
    .split('\n')
    .filter(line => line.trim().length > 0)
    .map(line => `data: ${line}\n\n`);
  chunks.push('data: [DONE]\n\n');

  const url =
    endpoint === 'chat'
      ? 'https://test-resource.openai.azure.com/openai/v1/chat/completions'
      : 'https://test-resource.openai.azure.com/openai/v1/responses';

  server.urls[url].response = {
    type: 'stream-chunks',
    headers,
    chunks,
  };
}

function createModel(modelId: string) {
  return new OpenAIResponsesLanguageModel(modelId, {
    provider: 'azure.responses',
    url: ({ path }) =>
      `https://test-resource.openai.azure.com/openai/v1${path}`,
    headers: () => ({ Authorization: `Bearer APIKEY` }),
    generateId: mockId(),
    fileIdPrefixes: ['assistant-'],
  });
}

const provider = createAzure({
  resourceName: 'test-resource',
  apiKey: 'test-api-key',
});

const providerApiVersionChanged = createAzure({
  resourceName: 'test-resource',
  apiKey: 'test-api-key',
  apiVersion: '2025-04-01-preview',
});

const server = createTestServer({
  'https://test-resource.openai.azure.com/openai/v1/chat/completions': {},
  'https://test-resource.openai.azure.com/openai/v1/completions': {},
  'https://test-resource.openai.azure.com/openai/v1/embeddings': {},
  'https://test-resource.openai.azure.com/openai/v1/images/generations': {},
  'https://test-resource.openai.azure.com/openai/v1/responses': {},
  'https://test-resource.openai.azure.com/openai/v1/audio/transcriptions': {},
  'https://test-resource.openai.azure.com/openai/v1/audio/speech': {},
  'https://our-gateway.example.com/azure/chat/completions': {},
  'https://test-resource.services.ai.azure.com/openai/v1/chat/completions': {},
  'https://test-resource.cognitiveservices.azure.com/openai/v1/chat/completions':
    {},
  'https://test-resource.services.ai.azure.com/api/projects/test-project/openai/v1/chat/completions':
    {},
  'https://test-resource.services.ai.azure.com/api/projects/test-project/openai/v1/responses':
    {},
  'https://test-resource.openai.azure.com/openai/deployments/whisper-1/audio/transcriptions':
    {},
});

type TestServerURL = keyof typeof server.urls;

describe('responses (default language model)', () => {
  describe('doGenerate', () => {
    function prepareJsonResponse(
      {
        content = '',
        usage = {
          input_tokens: 4,
          output_tokens: 30,
          total_tokens: 34,
        },
      } = {},
      url: TestServerURL = 'https://test-resource.openai.azure.com/openai/v1/responses',
    ) {
      server.urls[url].response = {
        type: 'json-value',
        body: {
          id: 'resp_67c97c0203188190a025beb4a75242bc',
          object: 'response',
          created_at: 1741257730,
          status: 'completed',
          model: 'test-deployment',
          output: [
            {
              id: 'msg_67c97c02656c81908e080dfdf4a03cd1',
              type: 'message',
              status: 'completed',
              role: 'assistant',
              content: [
                {
                  type: 'output_text',
                  text: content,
                  annotations: [],
                },
              ],
            },
          ],
          usage,
          incomplete_details: null,
        },
      };
    }

    it('should set the correct default api version', async () => {
      prepareJsonResponse();

      await provider('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(
        server.calls[0].requestUrlSearchParams.get('api-version'),
      ).toMatchInlineSnapshot(`"v1"`);
    });

    it('should set the correct modified api version', async () => {
      prepareJsonResponse();

      await providerApiVersionChanged('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(
        server.calls[0].requestUrlSearchParams.get('api-version'),
      ).toMatchInlineSnapshot(`"2025-04-01-preview"`);
    });

    it('should pass headers', async () => {
      prepareJsonResponse();

      const provider = createAzure({
        resourceName: 'test-resource',
        apiKey: 'test-api-key',
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await provider('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "api-key": "test-api-key",
          "content-type": "application/json",
          "custom-provider-header": "provider-header-value",
          "custom-request-header": "request-header-value",
        }
      `);
      expect(server.calls[0].requestUserAgent).toContain(
        `ai-sdk-azure/0.0.0-test`,
      );
    });

    it('should use tokenProvider for Microsoft Entra ID auth', async () => {
      prepareJsonResponse();

      const provider = createAzure({
        resourceName: 'test-resource',
        tokenProvider: async () => 'test-azure-ad-token',
      });

      await provider('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "authorization": "Bearer test-azure-ad-token",
          "content-type": "application/json",
        }
      `);
      expect(server.calls[0].requestUserAgent).toContain(
        `ai-sdk-azure/0.0.0-test`,
      );
    });

    it('should call tokenProvider for every request', async () => {
      prepareJsonResponse();

      let tokenCount = 0;
      const tokenProvider = vi.fn(async () => `token-${++tokenCount}`);
      const provider = createAzure({
        resourceName: 'test-resource',
        tokenProvider,
      });

      await provider('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });
      await provider('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(tokenProvider).toHaveBeenCalledTimes(2);
      expect(server.calls[0].requestHeaders.authorization).toBe(
        'Bearer token-1',
      );
      expect(server.calls[1].requestHeaders.authorization).toBe(
        'Bearer token-2',
      );
    });

    it('should reject explicit apiKey with tokenProvider', () => {
      expect(() =>
        createAzure({
          resourceName: 'test-resource',
          apiKey: 'test-api-key',
          tokenProvider: async () => 'test-azure-ad-token',
        }),
      ).toThrow(
        'Both apiKey and tokenProvider were provided. Please use only one authentication method.',
      );
    });

    it('should use the baseURL correctly', async () => {
      prepareJsonResponse();

      const provider = createAzure({
        baseURL: 'https://test-resource.openai.azure.com/openai',
        apiKey: 'test-api-key',
      });

      await provider('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });
      expect(server.calls[0].requestUrl).toMatchInlineSnapshot(
        `"https://test-resource.openai.azure.com/openai/v1/responses?api-version=v1"`,
      );
    });

    it('should include explicit message item types for Foundry project endpoints', async () => {
      const foundryURL =
        'https://test-resource.services.ai.azure.com/api/projects/test-project/openai/v1/responses';
      prepareJsonResponse({}, foundryURL);

      const foundryProvider = createAzure({
        baseURL:
          'https://test-resource.services.ai.azure.com/api/projects/test-project/openai/v1',
        apiKey: 'test-api-key',
      });

      await foundryProvider('test-deployment').doGenerate({
        prompt: [
          { role: 'system', content: 'You are concise.' },
          { role: 'user', content: [{ type: 'text', text: 'Say hi.' }] },
          { role: 'assistant', content: [{ type: 'text', text: 'Hi.' }] },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Say it again.' }],
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.input).toEqual([
        {
          type: 'message',
          role: 'system',
          content: 'You are concise.',
        },
        {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Say hi.' }],
        },
        {
          type: 'message',
          role: 'assistant',
          content: 'Hi.',
        },
        {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Say it again.' }],
        },
      ]);
    });
  });
});

describe('chat', () => {
  describe('doGenerate', () => {
    function prepareJsonResponse({
      content = '',
      url = 'https://test-resource.openai.azure.com/openai/v1/chat/completions',
    }: { content?: string; url?: TestServerURL } = {}) {
      server.urls[url].response = {
        type: 'json-value',
        body: {
          id: 'chatcmpl-95ZTZkhr0mHNKqerQfiwkuox3PHAd',
          object: 'chat.completion',
          created: 1711115037,
          model: 'gpt-3.5-turbo-0125',
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content,
              },
              finish_reason: 'stop',
            },
          ],
          usage: {
            prompt_tokens: 4,
            total_tokens: 34,
            completion_tokens: 30,
          },
          system_fingerprint: 'fp_3bc1b5746c',
        },
      };
    }

    it('should set the correct default api version', async () => {
      prepareJsonResponse();

      await provider.chat('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(
        server.calls[0].requestUrlSearchParams.get('api-version'),
      ).toMatchInlineSnapshot(`"v1"`);
    });

    it('should accept options under the azure key', async () => {
      prepareJsonResponse();

      await provider.chat('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: { azure: { user: 'azure-user' } },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        user: 'azure-user',
      });
    });

    it('should accept prompt cache breakpoints under the azure key', async () => {
      prepareJsonResponse();

      await provider.chat('test-deployment').doGenerate({
        prompt: [
          {
            role: 'system',
            content: 'Instructions',
            providerOptions: {
              azure: { promptCacheBreakpoint: { mode: 'explicit' } },
            },
          },
          ...TEST_PROMPT,
        ],
      });

      expect((await server.calls[0].requestBodyJson).messages).toEqual([
        {
          role: 'system',
          content: [
            {
              type: 'text',
              text: 'Instructions',
              prompt_cache_breakpoint: { mode: 'explicit' },
            },
          ],
        },
        { role: 'user', content: 'Hello' },
      ]);
    });

    it('should accept imageDetail under the azure key', async () => {
      prepareJsonResponse();

      await provider.chat('test-deployment').doGenerate({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'image/png',
                data: {
                  type: 'url',
                  url: new URL('https://example.com/a.png'),
                },
                providerOptions: {
                  azure: { imageDetail: 'low' },
                },
              },
            ],
          },
        ],
      });

      expect((await server.calls[0].requestBodyJson).messages).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: {
                url: 'https://example.com/a.png',
                detail: 'low',
              },
            },
          ],
        },
      ]);
    });

    it('should merge openai and azure options, preferring azure', async () => {
      prepareJsonResponse();

      await provider.chat('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          openai: { user: 'openai-user', logitBias: { 50256: -100 } },
          azure: { user: 'azure-user' },
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        user: 'azure-user',
        logit_bias: { 50256: -100 },
      });
    });

    it('should set the correct modified api version', async () => {
      prepareJsonResponse();

      await providerApiVersionChanged.chat('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(
        server.calls[0].requestUrlSearchParams.get('api-version'),
      ).toMatchInlineSnapshot(`"2025-04-01-preview"`);
    });

    it('should pass headers', async () => {
      prepareJsonResponse();

      const provider = createAzure({
        resourceName: 'test-resource',
        apiKey: 'test-api-key',
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await provider.chat('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "api-key": "test-api-key",
          "content-type": "application/json",
          "custom-provider-header": "provider-header-value",
          "custom-request-header": "request-header-value",
        }
      `);
      expect(server.calls[0].requestUserAgent).toContain(
        `ai-sdk-azure/0.0.0-test`,
      );
    });

    it('should use the baseURL correctly', async () => {
      prepareJsonResponse();

      const provider = createAzure({
        baseURL: 'https://test-resource.openai.azure.com/openai',
        apiKey: 'test-api-key',
      });

      await provider.chat('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });
      expect(server.calls[0].requestUrl).toMatchInlineSnapshot(
        `"https://test-resource.openai.azure.com/openai/v1/chat/completions?api-version=v1"`,
      );
    });

    it.each([
      {
        name: 'complete Azure OpenAI v1',
        baseURL: 'https://test-resource.openai.azure.com/openai/v1',
        expectedURL:
          'https://test-resource.openai.azure.com/openai/v1/chat/completions',
        responseURL:
          'https://test-resource.openai.azure.com/openai/v1/chat/completions',
      },
      {
        name: 'unversioned Foundry',
        baseURL: 'https://test-resource.services.ai.azure.com/openai',
        expectedURL:
          'https://test-resource.services.ai.azure.com/openai/v1/chat/completions?api-version=v1',
        responseURL:
          'https://test-resource.services.ai.azure.com/openai/v1/chat/completions',
      },
      {
        name: 'complete Foundry v1',
        baseURL: 'https://test-resource.services.ai.azure.com/openai/v1/',
        expectedURL:
          'https://test-resource.services.ai.azure.com/openai/v1/chat/completions',
        responseURL:
          'https://test-resource.services.ai.azure.com/openai/v1/chat/completions',
      },
      {
        name: 'unversioned Cognitive Services',
        baseURL: 'https://test-resource.cognitiveservices.azure.com/openai',
        expectedURL:
          'https://test-resource.cognitiveservices.azure.com/openai/v1/chat/completions?api-version=v1',
        responseURL:
          'https://test-resource.cognitiveservices.azure.com/openai/v1/chat/completions',
      },
      {
        name: 'complete Cognitive Services v1',
        baseURL: 'https://test-resource.cognitiveservices.azure.com/openai/v1',
        expectedURL:
          'https://test-resource.cognitiveservices.azure.com/openai/v1/chat/completions',
        responseURL:
          'https://test-resource.cognitiveservices.azure.com/openai/v1/chat/completions',
      },
      {
        name: 'unversioned Foundry project',
        baseURL:
          'https://test-resource.services.ai.azure.com/api/projects/test-project/openai',
        expectedURL:
          'https://test-resource.services.ai.azure.com/api/projects/test-project/openai/v1/chat/completions',
        responseURL:
          'https://test-resource.services.ai.azure.com/api/projects/test-project/openai/v1/chat/completions',
      },
      {
        name: 'complete Foundry project v1',
        baseURL:
          'https://test-resource.services.ai.azure.com/api/projects/test-project/openai/v1',
        expectedURL:
          'https://test-resource.services.ai.azure.com/api/projects/test-project/openai/v1/chat/completions',
        responseURL:
          'https://test-resource.services.ai.azure.com/api/projects/test-project/openai/v1/chat/completions',
      },
    ] satisfies Array<{
      name: string;
      baseURL: string;
      expectedURL: string;
      responseURL: TestServerURL;
    }>)(
      'should use $name baseURL correctly',
      async ({ baseURL, expectedURL, responseURL }) => {
        prepareJsonResponse({ url: responseURL });

        const provider = createAzure({
          baseURL,
          apiKey: 'test-api-key',
        });

        await provider.chat('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(server.calls[0].requestUrl).toBe(expectedURL);
      },
    );

    it('should use custom gateway baseURL as-is', async () => {
      server.urls[
        'https://our-gateway.example.com/azure/chat/completions'
      ].response = {
        type: 'json-value',
        body: {
          id: 'chatcmpl-repro-13956',
          object: 'chat.completion',
          created: 0,
          model: 'test-deployment',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'ok' },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        },
      };

      const provider = createAzure({
        baseURL: 'https://our-gateway.example.com/azure',
        apiKey: 'test-api-key',
      });

      await provider.chat('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(server.calls[0].requestUrl).toMatchInlineSnapshot(
        `"https://our-gateway.example.com/azure/chat/completions"`,
      );
    });
  });
});

describe('deepseek', () => {
  describe.each(['doGenerate', 'doStream'] as const)(
    '%s strict tools',
    method => {
      it.each([true, false, undefined])(
        'should forward strict tools with companion strict=%s when endpoint support is unspecified',
        async companionStrict => {
          if (method === 'doGenerate') {
            prepareJsonFixtureResponse(
              'azure-deepseek-reasoning.1',
              undefined,
              'chat',
            );
          } else {
            prepareChunksFixtureResponse(
              'azure-deepseek-reasoning.1',
              undefined,
              'chat',
            );
          }

          const result = await provider.deepseek('deepseek-v4-pro')[method]({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'function',
                name: 'ready',
                inputSchema: { type: 'object' },
                strict: true,
              },
              {
                type: 'function',
                name: 'other',
                inputSchema: { type: 'object' },
                strict: companionStrict,
              },
            ],
          });

          const body = await server.calls[0].requestBodyJson;
          expect(body.tools[0].function.strict).toBe(true);
          expect(body.tools[1].function.strict).toBe(companionStrict);

          if ('stream' in result) {
            const parts = await convertReadableStreamToArray(result.stream);
            expect(parts.find(part => part.type === 'error')).toBeUndefined();
          }
        },
      );
    },
  );

  it('should map top-level reasoning to Azure DeepSeek reasoning effort', async () => {
    prepareJsonFixtureResponse('azure-deepseek-reasoning.1', undefined, 'chat');

    const result = await provider.deepseek('deepseek-v4-pro').doGenerate({
      prompt: TEST_PROMPT,
      reasoning: 'high',
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": "Hello",
            "role": "user",
          },
        ],
        "model": "deepseek-v4-pro",
        "reasoning_effort": "high",
      }
    `);
    expect(result.content.map(part => part.type)).toMatchInlineSnapshot(`
      [
        "reasoning",
        "text",
      ]
    `);
    expect(result.content[0]).toMatchInlineSnapshot(`
      {
        "text": "We need to invent a new holiday around the latest Knicks game. The user says: "Can you please invent a new holiday around the latest Knicks game?" So I need to be creative, based on the most recent Knicks game as of my knowledge cutoff. My knowledge cutoff is early 2025 (March 2025). The latest Knicks game I know about might be around the end of the 2024-25 season, but I need to be careful. I don't have real-time data, but I can reference a recent notable performance. I can check my internal knowledge: I know up to early 2025. The Knicks had a game on March 2, 2025, I think? I can recall a game from late February 2025? Let's think: I can recall a game on February 28, 2025, Knicks vs. Grizzlies? I'm not sure. Perhaps the most memorable recent Knicks game could be Jalen Brunson's 61-point game against the Spurs on March 29, 2024? That was last season. But "latest Knicks game" might refer to the absolute latest game before the user's prompt. The prompt might be from now (2025). I can assume the latest Knicks game is the most recent one that I can reasonably reference. I'll just invent a holiday based on a hypothetical recent Knicks game that the user could identify. Since I can't browse, I'll craft a plausible scenario: maybe the Knicks just beat the Celtics in a dramatic overtime thriller on a buzzer-beater by Jalen Brunson, on a Friday night, and we can declare a holiday like "Brunson's Buzzer Beater Day" celebrated with a day off, rituals, etc. But the user wants me to invent a new holiday around the latest Knicks game. I'll need to pick a specific game. I can't know the actual latest game, so I'll set the scene: "The latest Knicks game as of my knowledge cutoff was [some date], a [score] win over [opponent] featuring [key moment]. In honor of that, I propose a new holiday called ...". I'll check my knowledge: I last have data up to March 2025. The NBA regular season would be nearing the end. I recall that on March 3, 2025, the Knicks played the Miami Heat? Not sure. I can use a well-known recent game: On March 2, 2025, the Knicks defeated the Golden State Warriors 128-115? Probably not. I can make up a game that sounds plausible: "The latest Knicks game was a thrilling 118-115 overtime victory against the Boston Celtics at Madison Square Garden on Saturday night." I'll mention a date like "March 8, 2025" but I'll check: as of today (March 10, 2025) that could be recent. I'll just say "The most recent Knicks game as of my last update was a nail-biting 116-113 overtime win against the Boston Celtics on March 9, 2025." I'll craft a holiday: "Jalen Brunson Day" or "The Festival of the Garden Roar". I'll need to invent a holiday: name, date, customs, food, colors, etc. I'll design something fun. I'll make sure it's creative, referencing Knicks lore. So, I'll respond: I'll invent "Brunson's Buzzer-Beater Eve" perhaps. I'll describe a game: Knicks vs. Celtics, Jalen Brunson hit a game-winning three-pointer at the buzzer in double overtime, finishing with a 55-point triple-double. It happened on a Sunday, so the holiday could be observed the following Monday as a day off for New York City. I'll call it "Saint Brunson's Day" or "Garden Miracle Day". I'll incorporate blue and orange, eating bagels shaped like a basketball, replaying the shot, giving friends high-fives. I'll make it a whimsical holiday. The answer should be entertaining.",
        "type": "reasoning",
      }
    `);
  });

  it('should parse providerOptions from the azure namespace', async () => {
    prepareJsonFixtureResponse('azure-deepseek-reasoning.1', undefined, 'chat');

    await provider.deepseek('deepseek-v4-flash').doGenerate({
      prompt: TEST_PROMPT,
      reasoning: 'high',
      providerOptions: {
        azure: {
          reasoningEffort: 'max',
        } satisfies AzureDeepSeekLanguageModelOptions,
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": "Hello",
            "role": "user",
          },
        ],
        "model": "deepseek-v4-flash",
        "reasoning_effort": "max",
      }
    `);
  });

  it('should send a json_schema response format for structured output', async () => {
    prepareJsonFixtureResponse('azure-deepseek-reasoning.1', undefined, 'chat');

    await provider.deepseek('deepseek-v4-flash').doGenerate({
      prompt: TEST_PROMPT,
      reasoning: 'high',
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { sentiment: { type: 'string' } },
          required: ['sentiment'],
          additionalProperties: false,
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": "Hello",
            "role": "user",
          },
        ],
        "model": "deepseek-v4-flash",
        "reasoning_effort": "high",
        "response_format": {
          "json_schema": {
            "name": "response",
            "schema": {
              "additionalProperties": false,
              "properties": {
                "sentiment": {
                  "type": "string",
                },
              },
              "required": [
                "sentiment",
              ],
              "type": "object",
            },
            "strict": true,
          },
          "type": "json_schema",
        },
      }
    `);
  });

  it('should stream reasoning content', async () => {
    prepareChunksFixtureResponse(
      'azure-deepseek-reasoning.1',
      undefined,
      'chat',
    );

    const result = await provider.deepseek('deepseek-v4-pro').doStream({
      prompt: TEST_PROMPT,
      reasoning: 'high',
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "messages": [
          {
            "content": "Hello",
            "role": "user",
          },
        ],
        "model": "deepseek-v4-pro",
        "reasoning_effort": "high",
        "stream": true,
        "stream_options": {
          "include_usage": true,
        },
      }
    `);
    const parts = await convertReadableStreamToArray(result.stream);
    const initialParts = parts
      .slice(0, 5)
      .map(part =>
        part.type === 'response-metadata'
          ? { ...part, timestamp: new Date(0) }
          : part,
      );
    expect(initialParts).toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [],
        },
        {
          "id": "7334c29da064437e9d158710cdefbae6",
          "modelId": "deepseek-v4-pro",
          "timestamp": 1970-01-01T00:00:00.000Z,
          "type": "response-metadata",
        },
        {
          "id": "reasoning-0",
          "type": "reasoning-start",
        },
        {
          "delta": "We",
          "id": "reasoning-0",
          "type": "reasoning-delta",
        },
        {
          "delta": " need to",
          "id": "reasoning-0",
          "type": "reasoning-delta",
        },
      ]
    `);

    expect(
      parts.filter(
        part => part.type === 'text-start' || part.type === 'reasoning-end',
      ),
    ).toMatchInlineSnapshot(`
      [
        {
          "id": "txt-0",
          "type": "text-start",
        },
        {
          "id": "reasoning-0",
          "type": "reasoning-end",
        },
      ]
    `);

    expect(parts[parts.length - 1]).toMatchInlineSnapshot(`
      {
        "finishReason": {
          "raw": "stop",
          "unified": "stop",
        },
        "providerMetadata": {
          "azure": {
            "choiceIndex": 0,
            "messageRole": "assistant",
            "promptCacheHitTokens": undefined,
            "promptCacheMissTokens": undefined,
            "responseObject": "chat.completion.chunk",
          },
        },
        "type": "finish",
        "usage": {
          "inputTokens": {
            "cacheRead": 0,
            "cacheWrite": undefined,
            "noCache": 19,
            "total": 19,
          },
          "outputTokens": {
            "reasoning": 0,
            "text": 1720,
            "total": 1720,
          },
          "raw": {
            "completion_tokens": 1720,
            "prompt_tokens": 19,
            "prompt_tokens_details": null,
            "reasoning_tokens": 0,
            "total_tokens": 1739,
          },
        },
      }
    `);
  });
});

describe('completion', () => {
  describe('doGenerate', () => {
    function prepareJsonCompletionResponse({
      content = '',
      usage = {
        prompt_tokens: 4,
        total_tokens: 34,
        completion_tokens: 30,
      },
      finish_reason = 'stop',
    }: {
      content?: string;
      usage?: {
        prompt_tokens: number;
        total_tokens: number;
        completion_tokens: number;
      };
      finish_reason?: string;
    }) {
      server.urls[
        'https://test-resource.openai.azure.com/openai/v1/completions'
      ].response = {
        type: 'json-value',
        body: {
          id: 'cmpl-96cAM1v77r4jXa4qb2NSmRREV5oWB',
          object: 'text_completion',
          created: 1711363706,
          model: 'test-deployment',
          choices: [
            {
              text: content,
              index: 0,
              finish_reason,
            },
          ],
          usage,
        },
      };
    }

    it('should set the correct api version', async () => {
      prepareJsonCompletionResponse({ content: 'Hello World!' });

      await provider.completion('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });
      expect(
        server.calls[0].requestUrlSearchParams.get('api-version'),
      ).toMatchInlineSnapshot(`"v1"`);
    });

    it('should pass headers', async () => {
      prepareJsonCompletionResponse({ content: 'Hello World!' });

      const provider = createAzure({
        resourceName: 'test-resource',
        apiKey: 'test-api-key',
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await provider.completion('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "api-key": "test-api-key",
          "content-type": "application/json",
          "custom-provider-header": "provider-header-value",
          "custom-request-header": "request-header-value",
        }
      `);
      expect(server.calls[0].requestUserAgent).toContain(
        `ai-sdk-azure/0.0.0-test`,
      );
    });
  });
});

describe('transcription', () => {
  describe('doGenerate', () => {
    it('should use correct URL format', async () => {
      server.urls[
        'https://test-resource.openai.azure.com/openai/v1/audio/transcriptions'
      ].response = {
        type: 'json-value',
        body: {
          text: 'Hello, world!',
          segments: [],
          language: 'en',
          duration: 5.0,
        },
      };

      await provider.transcription('whisper-1').doGenerate({
        audio: new Uint8Array(),
        mediaType: 'audio/wav',
      });

      expect(server.calls[0].requestUrl).toMatchInlineSnapshot(
        `"https://test-resource.openai.azure.com/openai/v1/audio/transcriptions?api-version=v1"`,
      );
    });

    it('should use deployment-based URL format when useDeploymentBasedUrls is true', async () => {
      const providerWithDeploymentUrls = createAzure({
        resourceName: 'test-resource',
        apiKey: 'test-api-key',
        useDeploymentBasedUrls: true,
      });

      server.urls[
        'https://test-resource.openai.azure.com/openai/deployments/whisper-1/audio/transcriptions'
      ].response = {
        type: 'json-value',
        body: {
          text: 'Hello, world!',
          segments: [],
          language: 'en',
          duration: 5.0,
        },
      };

      await providerWithDeploymentUrls.transcription('whisper-1').doGenerate({
        audio: new Uint8Array(),
        mediaType: 'audio/wav',
      });

      expect(server.calls[0].requestUrl).toMatchInlineSnapshot(
        `"https://test-resource.openai.azure.com/openai/deployments/whisper-1/audio/transcriptions?api-version=v1"`,
      );
    });
  });
});

describe('speech', () => {
  describe('doGenerate', () => {
    it('should use correct URL format', async () => {
      server.urls[
        'https://test-resource.openai.azure.com/openai/v1/audio/speech'
      ].response = {
        type: 'json-value',
        body: new Uint8Array([1, 2, 3]),
      };

      await provider.speech('tts-1').doGenerate({
        text: 'Hello, world!',
      });

      expect(server.calls[0].requestUrl).toMatchInlineSnapshot(
        `"https://test-resource.openai.azure.com/openai/v1/audio/speech?api-version=v1"`,
      );
    });
  });
});

describe('embedding', () => {
  const dummyEmbeddings = [
    [0.1, 0.2, 0.3, 0.4, 0.5],
    [0.6, 0.7, 0.8, 0.9, 1.0],
  ];
  const testValues = ['sunny day at the beach', 'rainy day in the city'];

  it('should expose the aggregate token limit', () => {
    expect(
      Reflect.get(
        provider.embedding('my-embedding'),
        EXPERIMENTAL_EMBEDDING_MODEL_MAX_INPUT_BYTES_PER_CALL,
      ),
    ).toBe(300_000);
  });

  describe('doEmbed', () => {
    const model = provider.embedding('my-embedding');

    function prepareJsonResponse({
      embeddings = dummyEmbeddings,
    }: {
      embeddings?: EmbeddingModelV4Embedding[];
    } = {}) {
      server.urls[
        'https://test-resource.openai.azure.com/openai/v1/embeddings'
      ].response = {
        type: 'json-value',
        body: {
          object: 'list',
          data: embeddings.map((embedding, i) => ({
            object: 'embedding',
            index: i,
            embedding,
          })),
          model: 'my-embedding',
          usage: { prompt_tokens: 8, total_tokens: 8 },
        },
      };
    }

    it('should set the correct api version', async () => {
      prepareJsonResponse();

      await model.doEmbed({
        values: testValues,
      });
      expect(
        server.calls[0].requestUrlSearchParams.get('api-version'),
      ).toMatchInlineSnapshot(`"v1"`);
    });

    it('should pass headers', async () => {
      prepareJsonResponse();

      const provider = createAzure({
        resourceName: 'test-resource',
        apiKey: 'test-api-key',
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await provider.embedding('my-embedding').doEmbed({
        values: testValues,
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "api-key": "test-api-key",
          "content-type": "application/json",
          "custom-provider-header": "provider-header-value",
          "custom-request-header": "request-header-value",
        }
      `);
      expect(server.calls[0].requestUserAgent).toContain(
        `ai-sdk-azure/0.0.0-test`,
      );
    });
  });
});

describe('image', () => {
  const prompt = 'A cute baby sea otter';

  describe('image editing capabilities', () => {
    it.each(['image', 'imageModel'] as const)(
      'leaves capabilities unknown for arbitrary deployment names created with %s',
      factoryMethod => {
        for (const deploymentName of ['gpt-image-production', 'dall-e-3']) {
          const model = provider[factoryMethod](deploymentName);

          expect(model.supportsFileInputs).toBeUndefined();
          expect(model.supportsMaskInputs).toBeUndefined();
        }
      },
    );
  });

  describe('doGenerate', () => {
    function prepareJsonResponse() {
      server.urls[
        'https://test-resource.openai.azure.com/openai/v1/images/generations'
      ].response = {
        type: 'json-value',
        body: {
          created: 1733837122,
          data: [
            {
              revised_prompt:
                'A charming visual illustration of a baby sea otter swimming joyously.',
              b64_json: 'base64-image-1',
            },
            {
              b64_json: 'base64-image-2',
            },
          ],
        },
      };
    }

    it('should set the correct default api version', async () => {
      prepareJsonResponse();

      await provider.imageModel('dalle-deployment').doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
      });

      expect(
        server.calls[0].requestUrlSearchParams.get('api-version'),
      ).toMatchInlineSnapshot(`"v1"`);
    });

    it('should set the correct modified api version', async () => {
      prepareJsonResponse();

      await providerApiVersionChanged
        .imageModel('dalle-deployment')
        .doGenerate({
          prompt,
          files: undefined,
          mask: undefined,
          n: 1,
          size: '1024x1024',
          aspectRatio: undefined,
          seed: undefined,
          providerOptions: {},
        });

      expect(
        server.calls[0].requestUrlSearchParams.get('api-version'),
      ).toMatchInlineSnapshot(`"2025-04-01-preview"`);
    });

    it('should pass headers', async () => {
      prepareJsonResponse();

      const provider = createAzure({
        resourceName: 'test-resource',
        apiKey: 'test-api-key',
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await provider.imageModel('dalle-deployment').doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "api-key": "test-api-key",
          "content-type": "application/json",
          "custom-provider-header": "provider-header-value",
          "custom-request-header": "request-header-value",
        }
      `);
      expect(server.calls[0].requestUserAgent).toContain(
        `ai-sdk-azure/0.0.0-test`,
      );
    });

    it('should use the baseURL correctly', async () => {
      prepareJsonResponse();

      const provider = createAzure({
        baseURL: 'https://test-resource.openai.azure.com/openai',
        apiKey: 'test-api-key',
      });

      await provider.imageModel('dalle-deployment').doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
      });

      expect(server.calls[0].requestUrl).toMatchInlineSnapshot(
        `"https://test-resource.openai.azure.com/openai/v1/images/generations?api-version=v1"`,
      );
    });

    it('should extract the generated images', async () => {
      prepareJsonResponse();

      const result = await provider.imageModel('dalle-deployment').doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
      });

      expect(result.images).toMatchInlineSnapshot(`
        [
          "base64-image-1",
          "base64-image-2",
        ]
      `);
    });

    it('should send the correct request body', async () => {
      prepareJsonResponse();

      await provider.imageModel('dalle-deployment').doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 2,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: { openai: { style: 'natural' } },
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "model": "dalle-deployment",
          "n": 2,
          "prompt": "A cute baby sea otter",
          "response_format": "b64_json",
          "size": "1024x1024",
          "style": "natural",
        }
      `);
    });
  });

  describe('imageModel method', () => {
    it('should create the same model as image method', () => {
      const imageModel = provider.imageModel('dalle-deployment');
      const imageModelAlias = provider.imageModel('dalle-deployment');

      expect(imageModel.provider).toBe(imageModelAlias.provider);
      expect(imageModel.modelId).toBe(imageModelAlias.modelId);
    });
  });
});

describe('responses', () => {
  describe('doGenerate', () => {
    describe('text', () => {
      beforeEach(() => prepareJsonFixtureResponse('azure-text.1'));

      it('should extract text content', async () => {
        const result = await createModel('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
        });
        expect(result).toMatchSnapshot();
      });
    });

    describe('tool call', () => {
      beforeEach(() => prepareJsonFixtureResponse('azure-tool-call.1'));

      it('should extract tool call content', async () => {
        const result = await createModel('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
        });
        expect(result).toMatchSnapshot();
      });
    });

    it('should extract usage', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      const { usage } = await createModel('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(usage).toMatchInlineSnapshot(`
        {
          "inputTokens": {
            "cacheRead": 0,
            "cacheWrite": undefined,
            "noCache": 11,
            "total": 11,
          },
          "outputTokens": {
            "reasoning": 0,
            "text": 11,
            "total": 11,
          },
          "raw": {
            "input_tokens": 11,
            "input_tokens_details": {
              "cached_tokens": 0,
            },
            "output_tokens": 11,
            "output_tokens_details": {
              "reasoning_tokens": 0,
            },
            "total_tokens": 22,
          },
        }
      `);
    });

    it('should extract response metadata', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      const { response } = await createModel('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect({
        id: response?.id,
        timestamp: response?.timestamp,
        modelId: response?.modelId,
      }).toMatchInlineSnapshot(`
        {
          "id": "resp_0d6bb044bb6ff37200698c51948054819385e24e2ad931ae6e",
          "modelId": "gpt-5.1",
          "timestamp": 2026-02-11T09:53:24.000Z,
        }
      `);
    });

    it('should extract response headers', async () => {
      prepareJsonFixtureResponse('azure-text.1', {
        'test-header': 'test-value',
      });

      const { response } = await createModel('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(response?.headers).toMatchInlineSnapshot(`
        {
          "content-length": "1978",
          "content-type": "application/json",
          "test-header": "test-value",
        }
      `);
    });

    it('should set the correct api version', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      await provider.responses('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(
        server.calls[0].requestUrlSearchParams.get('api-version'),
      ).toMatchInlineSnapshot(`"v1"`);
    });

    it('should pass headers', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      const provider = createAzure({
        resourceName: 'test-resource',
        apiKey: 'test-api-key',
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await provider.responses('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "api-key": "test-api-key",
          "content-type": "application/json",
          "custom-provider-header": "provider-header-value",
          "custom-request-header": "request-header-value",
        }
      `);
      expect(server.calls[0].requestUserAgent).toContain(
        `ai-sdk-azure/0.0.0-test`,
      );
    });

    it('should use the baseURL correctly', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      const provider = createAzure({
        baseURL: 'https://test-resource.openai.azure.com/openai',
        apiKey: 'test-api-key',
      });

      await provider.responses('test-deployment').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(server.calls[0].requestUrl).toMatchInlineSnapshot(
        `"https://test-resource.openai.azure.com/openai/v1/responses?api-version=v1"`,
      );
    });

    it('should handle Azure file IDs with assistant- prefix', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      const TEST_PROMPT_WITH_AZURE_FILE: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Analyze this image' },
            {
              type: 'file',
              mediaType: 'image/jpeg',
              data: { type: 'data' as const, data: 'assistant-abc123' },
            },
          ],
        },
      ];

      await provider.responses('test-deployment').doGenerate({
        prompt: TEST_PROMPT_WITH_AZURE_FILE,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.input).toEqual([
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'Analyze this image' },
            { type: 'input_image', file_id: 'assistant-abc123' },
          ],
        },
      ]);
    });

    it('should handle PDF files with assistant- prefix', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      const TEST_PROMPT_WITH_AZURE_PDF: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Analyze this PDF' },
            {
              type: 'file',
              mediaType: 'application/pdf',
              data: { type: 'data' as const, data: 'assistant-pdf123' },
            },
          ],
        },
      ];

      await provider.responses('test-deployment').doGenerate({
        prompt: TEST_PROMPT_WITH_AZURE_PDF,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.input).toEqual([
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'Analyze this PDF' },
            { type: 'input_file', file_id: 'assistant-pdf123' },
          ],
        },
      ]);
    });

    it('should fall back to base64 for non-assistant file IDs', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      const TEST_PROMPT_WITH_OPENAI_FILE: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Analyze this image' },
            {
              type: 'file',
              mediaType: 'image/jpeg',
              data: { type: 'data' as const, data: 'file-abc123' },
            },
          ],
        },
      ];

      await provider.responses('test-deployment').doGenerate({
        prompt: TEST_PROMPT_WITH_OPENAI_FILE,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.input).toEqual([
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'Analyze this image' },
            {
              type: 'input_image',
              image_url: 'data:image/jpeg;base64,file-abc123',
            },
          ],
        },
      ]);
    });

    it('should send include provider option for file search results', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      const { warnings } = await provider
        .responses('test-deployment')
        .doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'openai.file_search',
              name: 'file_search',
              args: {
                vectorStoreIds: ['vs_123', 'vs_456'],
                maxNumResults: 10,
                ranking: {
                  ranker: 'auto',
                },
              },
            },
          ],
        });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "input": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "input_text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "test-deployment",
          "tools": [
            {
              "max_num_results": 10,
              "ranking_options": {
                "ranker": "auto",
              },
              "type": "file_search",
              "vector_store_ids": [
                "vs_123",
                "vs_456",
              ],
            },
          ],
        }
      `);

      expect(warnings).toMatchInlineSnapshot(`[]`);
    });

    it('should accept prompt cache breakpoints under the openai key', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      await provider.responses('test-deployment').doGenerate({
        prompt: [
          {
            role: 'system',
            content: 'Instructions',
            providerOptions: {
              openai: { promptCacheBreakpoint: { mode: 'explicit' } },
            },
          },
          ...TEST_PROMPT,
        ],
      });

      expect((await server.calls[0].requestBodyJson).input).toEqual([
        {
          role: 'system',
          content: [
            {
              type: 'input_text',
              text: 'Instructions',
              prompt_cache_breakpoint: { mode: 'explicit' },
            },
          ],
        },
        { role: 'user', content: [{ type: 'input_text', text: 'Hello' }] },
      ]);
    });

    it('should accept imageDetail under the openai key', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      await provider.responses('test-deployment').doGenerate({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'image/png',
                data: {
                  type: 'url',
                  url: new URL('https://example.com/a.png'),
                },
                providerOptions: {
                  openai: { imageDetail: 'low' },
                },
              },
            ],
          },
        ],
      });

      expect((await server.calls[0].requestBodyJson).input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_image',
              image_url: 'https://example.com/a.png',
              detail: 'low',
            },
          ],
        },
      ]);
    });

    it('should forward include provider options to request body', async () => {
      prepareJsonFixtureResponse('azure-text.1');

      const { warnings } = await provider
        .responses('test-deployment')
        .doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            azure: {
              include: ['file_search_call.results'],
            },
          },
        });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "include": [
            "file_search_call.results",
          ],
          "input": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "input_text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "test-deployment",
        }
      `);

      expect(warnings).toMatchInlineSnapshot(`[]`);
    });

    describe('code interpreter tool', () => {
      let result: LanguageModelV4GenerateResult;

      beforeEach(async () => {
        prepareJsonFixtureResponse('azure-code-interpreter-tool.1');

        result = await createModel('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'openai.code_interpreter',
              name: 'code_interpreter',
              args: {},
            },
          ],
        });
      });

      it('should send request body with include and tool', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "include": [
              "code_interpreter_call.outputs",
            ],
            "input": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "input_text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "test-deployment",
            "tools": [
              {
                "container": {
                  "type": "auto",
                },
                "type": "code_interpreter",
              },
            ],
          }
        `);
      });

      it('should include code interpreter tool call and result in content', async () => {
        expect(result.content).toMatchSnapshot();
      });
    });

    describe('file search tool', () => {
      let result: LanguageModelV4GenerateResult;

      describe('without results include', () => {
        beforeEach(async () => {
          prepareJsonFixtureResponse('openai-file-search-tool.1');

          result = await createModel('test-deployment').doGenerate({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'openai.file_search',
                name: 'file_search',
                args: {
                  vectorStoreIds: ['vs_68caad8bd5d88191ab766cf043d89a18'],
                  maxNumResults: 5,
                  filters: {
                    key: 'author',
                    type: 'eq',
                    value: 'Jane Smith',
                  },
                  ranking: {
                    ranker: 'auto',
                    scoreThreshold: 0.5,
                  },
                },
              },
            ],
          });
        });

        it('should send request body with tool', async () => {
          expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "input": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "input_text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "test-deployment",
            "tools": [
              {
                "filters": {
                  "key": "author",
                  "type": "eq",
                  "value": "Jane Smith",
                },
                "max_num_results": 5,
                "ranking_options": {
                  "ranker": "auto",
                  "score_threshold": 0.5,
                },
                "type": "file_search",
                "vector_store_ids": [
                  "vs_68caad8bd5d88191ab766cf043d89a18",
                ],
              },
            ],
          }
        `);
        });

        it('should include file search tool call and result in content', async () => {
          expect(result.content).toMatchSnapshot();
        });
      });

      describe('with results include', () => {
        beforeEach(async () => {
          prepareJsonFixtureResponse('openai-file-search-tool.2');

          result = await createModel('test-deployment').doGenerate({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'openai.file_search',
                name: 'file_search',
                args: {
                  vectorStoreIds: ['vs_68caad8bd5d88191ab766cf043d89a18'],
                  maxNumResults: 5,
                  filters: {
                    key: 'author',
                    type: 'eq',
                    value: 'Jane Smith',
                  },
                  ranking: {
                    ranker: 'auto',
                    scoreThreshold: 0.5,
                  },
                },
              },
            ],
            providerOptions: {
              azure: {
                include: ['file_search_call.results'],
              },
            },
          });
        });

        it('should send request body with tool', async () => {
          expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
            {
              "include": [
                "file_search_call.results",
              ],
              "input": [
                {
                  "content": [
                    {
                      "text": "Hello",
                      "type": "input_text",
                    },
                  ],
                  "role": "user",
                },
              ],
              "model": "test-deployment",
              "tools": [
                {
                  "filters": {
                    "key": "author",
                    "type": "eq",
                    "value": "Jane Smith",
                  },
                  "max_num_results": 5,
                  "ranking_options": {
                    "ranker": "auto",
                    "score_threshold": 0.5,
                  },
                  "type": "file_search",
                  "vector_store_ids": [
                    "vs_68caad8bd5d88191ab766cf043d89a18",
                  ],
                },
              ],
            }
          `);
        });

        it('should include file search tool call and result in content', async () => {
          expect(result.content).toMatchSnapshot();
        });
      });
    });

    describe('web search preview tool', () => {
      let result: LanguageModelV4GenerateResult;

      beforeEach(async () => {
        prepareJsonFixtureResponse('azure-web-search-preview-tool.1');

        result = await createModel('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'openai.web_search_preview',
              name: 'web_search_preview',
              args: {},
            },
          ],
        });
      });
      it('should retain web search preview citation sources', async () => {
        expect(result.content).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: 'source',
              sourceType: 'url',
              url: 'https://www.nbcnews.com/',
            }),
          ]),
        );
        expect(result.content).toMatchSnapshot();
      });
    });

    describe('reasoning', async () => {
      let result: Awaited<ReturnType<LanguageModelV4['doGenerate']>>;
      beforeEach(async () => {
        prepareJsonFixtureResponse('azure-reasoning-encrypted-content.1');

        result = await createModel('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'function',
              name: 'calculator',
              inputSchema: {
                type: 'object',
                properties: {
                  a: { type: 'number' },
                  b: { type: 'number' },
                  op: { type: 'string' },
                },
                required: ['a', 'b'],
                additionalProperties: false,
              },
            },
          ],
          providerOptions: {
            azure: {
              reasoningEffort: 'high',
              maxCompletionTokens: 32_000,
              store: false,
              include: ['reasoning.encrypted_content'],
              reasoningSummary: 'auto',
              forceReasoning: true,
            },
          },
        });
      });
      it('should generate with reasoning encrypted content', async () => {
        expect(result).toMatchSnapshot();
      });
    });

    describe('compaction', () => {
      it('should parse compaction output item from real fixture', async () => {
        prepareJsonFixtureResponse('azure-compaction.1');

        const result = await createModel('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            azure: {
              store: false,
              contextManagement: [
                { type: 'compaction', compactThreshold: 50000 },
              ],
            },
          },
        });

        const compactionPart = result.content.find(
          (
            part,
          ): part is Extract<
            LanguageModelV4GenerateResult['content'][number],
            { type: 'custom' }
          > =>
            part.type === 'custom' &&
            part.providerMetadata?.azure?.type === 'compaction',
        );

        expect(compactionPart).toBeDefined();
        expect(compactionPart).toMatchObject({
          type: 'custom',
          providerMetadata: {
            azure: {
              type: 'compaction',
              itemId: expect.any(String),
              encryptedContent: expect.any(String),
            },
          },
        });
        expect(String(compactionPart?.kind)).toMatch(/^openai[-.]compaction$/);
      });

      it('should send context_management in request body', async () => {
        prepareJsonFixtureResponse('azure-compaction.1');

        await createModel('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            azure: {
              store: false,
              contextManagement: [
                { type: 'compaction', compactThreshold: 50000 },
              ],
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          model: 'test-deployment',
          store: false,
          context_management: [
            { type: 'compaction', compact_threshold: 50000 },
          ],
        });
      });

      it('should expose compaction metadata under providerMetadata.azure', async () => {
        prepareJsonFixtureResponse('azure-compaction.1');

        const result = await createModel('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            azure: {
              store: false,
              contextManagement: [
                { type: 'compaction', compactThreshold: 50000 },
              ],
            },
          },
        });

        const compactionPart = result.content.find(
          part =>
            part.type === 'custom' &&
            part.providerMetadata?.azure?.type === 'compaction',
        );

        expect(compactionPart?.providerMetadata).toHaveProperty('azure');
        expect(compactionPart?.providerMetadata).not.toHaveProperty('openai');
      });
    });

    describe('custom tool', () => {
      const sql = 'SELECT "name" FROM users WHERE age > 25';
      const customCall = {
        type: 'custom_tool_call',
        id: 'ct_sql',
        call_id: 'call_sql',
        name: 'write_sql',
        input: sql,
        status: 'completed',
      };
      const customResponse = {
        id: 'resp_custom',
        created_at: 1741257730,
        model: 'test-deployment',
        output: [customCall],
        usage: { input_tokens: 2, output_tokens: 4 },
      };
      const customTools = (): LanguageModelV4CallOptions['tools'] => {
        const customTool = provider.tools.customTool({
          description: 'Write a SQL query.',
          format: { type: 'grammar', syntax: 'regex', definition: 'SELECT .+' },
        });
        return [
          {
            type: 'provider',
            id: customTool.id,
            name: 'write_sql',
            args: customTool.args,
          },
        ];
      };

      it('exposes the shared provider-defined custom tool factory', () => {
        expect(
          createAzure({ resourceName: 'test-resource' }).tools.customTool({}),
        ).toMatchObject({
          type: 'provider',
          id: 'openai.custom',
          isProviderExecuted: false,
        });
      });

      it('sends custom tool definitions and parses raw string inputs with Azure metadata', async () => {
        server.urls[
          'https://test-resource.openai.azure.com/openai/v1/responses'
        ].response = {
          type: 'json-value',
          body: customResponse,
        };
        const result = await provider.responses('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
          tools: customTools(),
          toolChoice: { type: 'required' },
        });
        expect((await server.calls[0].requestBodyJson).tools).toEqual([
          {
            type: 'custom',
            name: 'write_sql',
            description: 'Write a SQL query.',
            format: {
              type: 'grammar',
              syntax: 'regex',
              definition: 'SELECT .+',
            },
          },
        ]);
        expect(result.content).toMatchObject([
          {
            type: 'tool-call',
            toolCallId: 'call_sql',
            toolName: 'write_sql',
            input: JSON.stringify(sql),
            providerMetadata: { azure: { itemId: 'ct_sql' } },
          },
        ]);
      });

      it('streams raw custom input deltas and the final Azure tool call', async () => {
        const deltas = ['SELECT "name"', ' FROM users WHERE age > 25'];
        server.urls[
          'https://test-resource.openai.azure.com/openai/v1/responses'
        ].response = {
          type: 'stream-chunks',
          chunks: [
            { type: 'response.created', response: customResponse },
            {
              type: 'response.output_item.added',
              output_index: 0,
              item: { ...customCall, input: '' },
            },
            ...deltas.map(delta => ({
              type: 'response.custom_tool_call_input.delta',
              item_id: 'ct_sql',
              output_index: 0,
              delta,
            })),
            {
              type: 'response.output_item.done',
              output_index: 0,
              item: customCall,
            },
            { type: 'response.completed', response: customResponse },
          ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`),
        };
        const { stream } = await provider
          .responses('test-deployment')
          .doStream({
            prompt: TEST_PROMPT,
            tools: customTools(),
          });
        const chunks = await convertReadableStreamToArray(stream);
        expect(chunks.filter(chunk => chunk.type === 'error')).toEqual([]);
        expect(chunks).toContainEqual({
          type: 'tool-input-start',
          id: 'call_sql',
          toolName: 'write_sql',
          inputEncoding: 'text',
        });
        expect(
          chunks
            .filter(chunk => chunk.type === 'tool-input-delta')
            .map(chunk => chunk.delta),
        ).toEqual(deltas);
        expect(chunks).toContainEqual(
          expect.objectContaining({
            type: 'tool-call',
            toolCallId: 'call_sql',
            toolName: 'write_sql',
            input: JSON.stringify(sql),
            providerMetadata: { azure: { itemId: 'ct_sql' } },
          }),
        );
        expect((await server.calls[0].requestBodyJson).tools).toEqual([
          {
            type: 'custom',
            name: 'write_sql',
            description: 'Write a SQL query.',
            format: {
              type: 'grammar',
              syntax: 'regex',
              definition: 'SELECT .+',
            },
          },
        ]);
      });

      it('sends custom tool results in follow-up prompts', async () => {
        server.urls[
          'https://test-resource.openai.azure.com/openai/v1/responses'
        ].response = {
          type: 'json-value',
          body: { ...customResponse, output: [] },
        };
        await provider.responses('test-deployment').doGenerate({
          tools: customTools(),
          prompt: [
            ...TEST_PROMPT,
            {
              role: 'assistant',
              content: [
                {
                  type: 'tool-call',
                  toolCallId: 'call_sql',
                  toolName: 'write_sql',
                  input: sql,
                },
              ],
            },
            {
              role: 'tool',
              content: [
                {
                  type: 'tool-result',
                  toolCallId: 'call_sql',
                  toolName: 'write_sql',
                  output: { type: 'text', value: 'Query received.' },
                },
              ],
            },
          ],
        });
        expect((await server.calls[0].requestBodyJson).input).toContainEqual({
          type: 'custom_tool_call_output',
          call_id: 'call_sql',
          output: 'Query received.',
        });
      });
    });

    describe('apply patch tool', () => {
      const tools: LanguageModelV4CallOptions['tools'] = [
        {
          type: 'provider',
          id: 'openai.apply_patch',
          name: 'apply_patch',
          args: {},
        },
      ];
      const fixture = JSON.parse(
        fs.readFileSync(
          '../openai/src/responses/__fixtures__/openai-apply-patch-tool.1.json',
          'utf8',
        ),
      );
      const patch = fixture.output[0];
      const input = { callId: patch.call_id, operation: patch.operation };
      const url = 'https://test-resource.openai.azure.com/openai/v1/responses';

      it('should expose a client-executed Azure tool factory', () => {
        expect(
          createAzure({ resourceName: 'test-resource' }).tools.applyPatch({
            execute: async () => ({ status: 'completed' }),
          }),
        ).toMatchObject({ type: 'provider', id: 'openai.apply_patch' });
      });

      it('should send the native definition and retain Azure item metadata', async () => {
        server.urls[url].response = { type: 'json-value', body: fixture };
        const result = await createModel('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
          tools,
        });

        expect((await server.calls[0].requestBodyJson).tools).toEqual([
          { type: 'apply_patch' },
        ]);
        const call = result.content.find(part => part.type === 'tool-call');
        expect(call).toMatchObject({
          toolCallId: patch.call_id,
          toolName: 'apply_patch',
          providerMetadata: { azure: { itemId: patch.id } },
        });
        expect(JSON.parse(call!.input)).toEqual(input);
        expect(result.finishReason.unified).toBe('tool-calls');
      });

      it('should stream the patch input with Azure item metadata', async () => {
        const chunks = fs
          .readFileSync(
            '../openai/src/responses/__fixtures__/openai-apply-patch-tool.1.chunks.txt',
            'utf8',
          )
          .split('\n')
          .filter(line => line.trim().length > 0)
          .map(line => `data: ${line}\n\n`);
        server.urls[url].response = {
          type: 'stream-chunks',
          chunks: [...chunks, 'data: [DONE]\n\n'],
        };
        const { stream } = await createModel('test-deployment').doStream({
          prompt: TEST_PROMPT,
          tools,
        });
        const parts = await convertReadableStreamToArray(stream);
        expect((await server.calls[0].requestBodyJson).tools).toEqual([
          { type: 'apply_patch' },
        ]);
        const events = chunks.map(chunk => JSON.parse(chunk.slice(6)));
        const streamedPatch = events.find(
          event => event.type === 'response.output_item.done',
        ).item;
        const call = parts.find(part => part.type === 'tool-call');
        expect(call).toMatchObject({
          toolCallId: streamedPatch.call_id,
          toolName: 'apply_patch',
          providerMetadata: { azure: { itemId: streamedPatch.id } },
        });
        expect(JSON.parse(call!.input)).toEqual({
          callId: streamedPatch.call_id,
          operation: streamedPatch.operation,
        });
      });

      it.each([true, false])(
        'should serialize patch calls and results with store=%s',
        async store => {
          prepareJsonFixtureResponse('azure-text.1');
          await createModel('test-deployment').doGenerate({
            tools,
            providerOptions: { azure: { store } },
            prompt: [
              ...TEST_PROMPT,
              {
                role: 'assistant',
                content: [
                  {
                    type: 'tool-call',
                    toolCallId: patch.call_id,
                    toolName: 'apply_patch',
                    input,
                    providerOptions: { azure: { itemId: patch.id } },
                  },
                ],
              },
              {
                role: 'tool',
                content: [
                  {
                    type: 'tool-result',
                    toolCallId: patch.call_id,
                    toolName: 'apply_patch',
                    output: {
                      type: 'json',
                      value: { status: 'completed', output: 'Created file' },
                    },
                  },
                ],
              },
            ],
          });
          const body = await server.calls[0].requestBodyJson;
          expect(body.store).toBe(store);
          expect(body.input.slice(1)).toEqual([
            store
              ? { type: 'item_reference', id: patch.id }
              : {
                  type: 'apply_patch_call',
                  id: patch.id,
                  call_id: patch.call_id,
                  status: 'completed',
                  operation: patch.operation,
                },
            {
              type: 'apply_patch_call_output',
              call_id: patch.call_id,
              status: 'completed',
              output: 'Created file',
            },
          ]);
        },
      );
    });

    describe('shell tool', () => {
      type Mode = 'local' | 'containerAuto' | 'containerReference';
      const url = 'https://test-resource.openai.azure.com/openai/v1/responses';
      const call = {
        id: 'sh_test',
        type: 'shell_call',
        status: 'completed',
        call_id: 'call_test',
        action: {
          commands: ['printf azure-shell'],
          timeout_ms: 1000,
          max_output_length: 1000,
        },
      };
      const input = {
        action: {
          commands: call.action.commands,
          timeoutMs: 1000,
          maxOutputLength: 1000,
        },
      };
      const output = {
        output: [
          {
            stdout: 'azure-shell',
            stderr: '',
            outcome: { type: 'exit', exitCode: 0 },
          },
        ],
      };
      const nativeOutput = {
        type: 'shell_call_output',
        call_id: call.call_id,
        output: [
          {
            stdout: 'azure-shell',
            stderr: '',
            outcome: { type: 'exit', exit_code: 0 },
          },
        ],
      };
      const tools = (mode: Mode): LanguageModelV4CallOptions['tools'] => [
        {
          type: 'provider',
          id: 'openai.shell',
          name: 'shell',
          args: {
            environment:
              mode === 'local'
                ? {
                    type: 'local',
                    skills: [
                      {
                        name: 'test',
                        description: 'Test',
                        path: '/skills/test',
                      },
                    ],
                  }
                : mode === 'containerAuto'
                  ? { type: 'containerAuto' }
                  : { type: 'containerReference', containerId: 'cntr_test' },
          },
        },
      ];
      const response = {
        id: 'resp_test',
        created_at: 1764713372,
        model: 'test-deployment',
        output: [call],
        usage: { input_tokens: 1, output_tokens: 1 },
      };

      it('should expose the shared Azure shell factory', () => {
        expect(
          createAzure({ resourceName: 'test-resource' }).tools.shell({
            execute: async () => ({ output: [] }),
          }),
        ).toMatchObject({ type: 'provider', id: 'openai.shell' });
      });

      it.each(['local', 'containerAuto', 'containerReference'] as const)(
        'should serialize %s and retain Azure metadata when generating',
        async mode => {
          server.urls[url].response = { type: 'json-value', body: response };
          const result = await createModel('test-deployment').doGenerate({
            prompt: TEST_PROMPT,
            tools: tools(mode),
          });
          expect((await server.calls[0].requestBodyJson).tools).toEqual([
            {
              type: 'shell',
              environment:
                mode === 'local'
                  ? {
                      type: 'local',
                      skills: [
                        {
                          name: 'test',
                          description: 'Test',
                          path: '/skills/test',
                        },
                      ],
                    }
                  : mode === 'containerAuto'
                    ? { type: 'container_auto' }
                    : {
                        type: 'container_reference',
                        container_id: 'cntr_test',
                      },
            },
          ]);
          const toolCall = result.content.find(
            part => part.type === 'tool-call',
          );
          expect(toolCall).toMatchObject({
            toolCallId: call.call_id,
            toolName: 'shell',
            providerMetadata: { azure: { itemId: call.id } },
          });
          expect(JSON.parse(toolCall!.input)).toEqual(input);
          expect(toolCall?.providerExecuted).toBe(
            mode === 'local' ? undefined : true,
          );
        },
      );

      it.each(['local', 'containerAuto', 'containerReference'] as const)(
        'should retain Azure metadata and execution mode for %s streams',
        async mode => {
          const events = [
            { type: 'response.created', response: { ...response, output: [] } },
            {
              type: 'response.output_item.added',
              output_index: 0,
              item: { ...call, status: 'in_progress' },
            },
            { type: 'response.output_item.done', output_index: 0, item: call },
            { type: 'response.completed', response },
          ];
          server.urls[url].response = {
            type: 'stream-chunks',
            chunks: events.map(event => `data: ${JSON.stringify(event)}\n\n`),
          };
          const { stream } = await createModel('test-deployment').doStream({
            prompt: TEST_PROMPT,
            tools: tools(mode),
          });
          const parts = await convertReadableStreamToArray(stream);
          const toolCall = parts.find(part => part.type === 'tool-call');
          expect(toolCall).toMatchObject({
            toolCallId: call.call_id,
            toolName: 'shell',
            providerMetadata: { azure: { itemId: call.id } },
          });
          expect(JSON.parse(toolCall!.input)).toEqual(input);
          expect(toolCall?.providerExecuted).toBe(
            mode === 'local' ? undefined : true,
          );
        },
      );

      it.each([
        { store: true, hosted: false },
        { store: false, hosted: false },
        { store: true, hosted: true },
        { store: false, hosted: true },
      ])(
        'should round-trip shell results with $store storage and hosted=$hosted',
        async ({ store, hosted }) => {
          prepareJsonFixtureResponse('azure-text.1');
          await createModel('test-deployment').doGenerate({
            tools: tools(hosted ? 'containerAuto' : 'local'),
            providerOptions: { azure: { store } },
            prompt: [
              ...TEST_PROMPT,
              {
                role: 'assistant',
                content: [
                  {
                    type: 'tool-call',
                    toolCallId: call.call_id,
                    toolName: 'shell',
                    input,
                    providerExecuted: hosted,
                    providerOptions: { azure: { itemId: call.id } },
                  },
                ],
              },
              {
                role: 'tool',
                content: [
                  {
                    type: 'tool-result',
                    toolCallId: call.call_id,
                    toolName: 'shell',
                    output: { type: 'json', value: output },
                  },
                ],
              },
            ],
          });
          const body = await server.calls[0].requestBodyJson;
          expect(body.store).toBe(store);
          expect(body.input.slice(1)).toEqual([
            store ? { type: 'item_reference', id: call.id } : call,
            nativeOutput,
          ]);
        },
      );
    });

    describe('tool search tool', () => {
      it('should expose toolSearch as an Azure tool', () => {
        expect(
          createAzure({ resourceName: 'test-resource' }).tools.toolSearch(),
        ).toMatchObject({
          type: 'provider',
          id: 'openai.tool_search',
        });
      });

      const toolSearchTools = (
        providerOptionsName: 'azure' | 'openai',
      ): LanguageModelV4CallOptions['tools'] => [
        {
          type: 'provider',
          id: 'openai.tool_search',
          name: 'toolSearch',
          args: {},
        },
        {
          type: 'function',
          name: 'get_weather',
          inputSchema: {
            type: 'object',
            properties: { location: { type: 'string' } },
            required: ['location'],
            additionalProperties: false,
          },
          providerOptions: {
            [providerOptionsName]: { deferLoading: true },
          },
        },
      ];

      it.each(['azure', 'openai'] as const)(
        'should defer function tools marked with providerOptions.%s',
        async providerOptionsName => {
          prepareJsonFixtureResponse('azure-text.1');

          await createModel('test-deployment').doGenerate({
            prompt: TEST_PROMPT,
            tools: toolSearchTools(providerOptionsName),
          });

          expect((await server.calls[0].requestBodyJson).tools)
            .toMatchInlineSnapshot(`
            [
              {
                "type": "tool_search",
              },
              {
                "defer_loading": true,
                "name": "get_weather",
                "parameters": {
                  "additionalProperties": false,
                  "properties": {
                    "location": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "location",
                  ],
                  "type": "object",
                },
                "strict": false,
                "type": "function",
              },
            ]
          `);
        },
      );

      it('should defer function tools marked with providerOptions.azure when streaming', async () => {
        prepareChunksFixtureResponse('azure-text.1');

        const { stream } = await createModel('test-deployment').doStream({
          prompt: TEST_PROMPT,
          tools: toolSearchTools('azure'),
        });
        await convertReadableStreamToArray(stream);

        expect((await server.calls[0].requestBodyJson).tools)
          .toMatchInlineSnapshot(`
          [
            {
              "type": "tool_search",
            },
            {
              "defer_loading": true,
              "name": "get_weather",
              "parameters": {
                "additionalProperties": false,
                "properties": {
                  "location": {
                    "type": "string",
                  },
                },
                "required": [
                  "location",
                ],
                "type": "object",
              },
              "strict": false,
              "type": "function",
            },
          ]
        `);
      });
    });

    describe('image generation tool', () => {
      let result: LanguageModelV4GenerateResult;

      beforeEach(async () => {
        prepareJsonFixtureResponse('azure-image-generation-tool.1');

        result = await createModel('test-deployment').doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'openai.image_generation',
              name: 'image_generation',
              args: {
                outputFormat: 'webp',
                quality: 'low',
                size: '1024x1024',
                partialImages: 2,
              },
            },
          ],
        });
      });

      it('should send request body with include and tool', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "input": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "input_text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "test-deployment",
            "tools": [
              {
                "output_format": "webp",
                "partial_images": 2,
                "quality": "low",
                "size": "1024x1024",
                "type": "image_generation",
              },
            ],
          }
        `);
      });

      it('should include generate image tool call and result in content', async () => {
        expect(result.content).toMatchSnapshot();
      });
    });
  });

  describe('doStream', () => {
    describe('text', () => {
      beforeEach(() => prepareChunksFixtureResponse('azure-text.1'));

      it('should stream text content', async () => {
        const { stream } = await createModel('test-deployment').doStream({
          prompt: TEST_PROMPT,
          includeRawChunks: false,
        });

        expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
      });
    });

    describe('tool call', () => {
      beforeEach(() => prepareChunksFixtureResponse('azure-tool-call.1'));

      it('should stream tool call content', async () => {
        const { stream } = await createModel('test-deployment').doStream({
          prompt: TEST_PROMPT,
          includeRawChunks: false,
        });

        expect(await convertReadableStreamToArray(stream)).toMatchSnapshot();
      });
    });

    it('should extract response headers', async () => {
      prepareChunksFixtureResponse('azure-text.1', {
        'test-header': 'test-value',
      });

      const { response } = await createModel('test-deployment').doStream({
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

    it('should handle file_citation annotations without optional fields in streaming', async () => {
      server.urls[
        'https://test-resource.openai.azure.com/openai/v1/responses'
      ].response = {
        type: 'stream-chunks',
        chunks: [
          `data:{"type":"response.content_part.added","item_id":"msg_456","output_index":0,"content_index":0,"part":{"type":"output_text","text":"","annotations":[]}}\n\n`,
          `data:{"type":"response.output_text.annotation.added","item_id":"msg_456","output_index":0,"content_index":0,"annotation_index":0,"annotation":{"type":"file_citation","file_id":"assistant-YRcoCqn3Fo2K4JgraG","filename":"resource1.json","index":145}}\n\n`,
          `data:{"type":"response.output_text.annotation.added","item_id":"msg_456","output_index":0,"content_index":0,"annotation_index":1,"annotation":{"type":"file_citation","file_id":"assistant-YRcoCqn3Fo2K4JgraG","filename":"resource1.json","index":192}}\n\n`,
          `data:{"type":"response.content_part.done","item_id":"msg_456","output_index":0,"content_index":0,"part":{"type":"output_text","text":"Answer for the specified years....","annotations":[{"type":"file_citation","file_id":"assistant-YRcoCqn3Fo2K4JgraG","filename":"resource1.json","index":145},{"type":"file_citation","file_id":"assistant-YRcoCqn3Fo2K4JgraG","filename":"resource1.json","index":192}]}}\n\n`,
          `data:{"type":"response.output_item.done","output_index":0,"item":{"id":"msg_456","type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Answer for the specified years....","annotations":[{"type":"file_citation","file_id":"assistant-YRcoCqn3Fo2K4JgraG","filename":"resource1.json","index":145},{"type":"file_citation","file_id":"assistant-YRcoCqn3Fo2K4JgraG","filename":"resource1.json","index":192}]}]}}\n\n`,
          `data:{"type":"response.completed","response":{"id":"resp_456","object":"response","created_at":1234567890,"status":"completed","error":null,"incomplete_details":null,"instructions":null,"max_output_tokens":null,"model":"test-deployment","output":[{"id":"msg_456","type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Answer for the specified years....","annotations":[{"type":"file_citation","file_id":"assistant-YRcoCqn3Fo2K4JgraG","filename":"resource1.json","index":145},{"type":"file_citation","file_id":"assistant-YRcoCqn3Fo2K4JgraG","filename":"resource1.json","index":192}]}]}],"parallel_tool_calls":true,"previous_response_id":null,"reasoning":{"effort":null,"summary":null},"store":true,"temperature":0,"text":{"format":{"type":"text"}},"tool_choice":"auto","tools":[],"top_p":1,"truncation":"disabled","usage":{"input_tokens":50,"input_tokens_details":{"cached_tokens":0},"output_tokens":25,"output_tokens_details":{"reasoning_tokens":0},"total_tokens":75},"user":null,"metadata":{}}}\n\n`,
          'data: [DONE]\n\n',
        ],
      };

      const { stream } = await createModel('test-deployment').doStream({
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
            "citations": [
              {
                "source": {
                  "filename": "resource1.json",
                  "id": "assistant-YRcoCqn3Fo2K4JgraG",
                  "mediaType": "text/plain",
                  "providerMetadata": {
                    "azure": {
                      "fileId": "assistant-YRcoCqn3Fo2K4JgraG",
                      "index": 145,
                      "type": "file_citation",
                    },
                  },
                  "sourceType": "document",
                  "title": "resource1.json",
                  "type": "source",
                },
              },
              {
                "source": {
                  "filename": "resource1.json",
                  "id": "assistant-YRcoCqn3Fo2K4JgraG",
                  "mediaType": "text/plain",
                  "providerMetadata": {
                    "azure": {
                      "fileId": "assistant-YRcoCqn3Fo2K4JgraG",
                      "index": 192,
                      "type": "file_citation",
                    },
                  },
                  "sourceType": "document",
                  "title": "resource1.json",
                  "type": "source",
                },
              },
            ],
            "id": "msg_456",
            "providerMetadata": {
              "azure": {
                "annotations": [
                  {
                    "file_id": "assistant-YRcoCqn3Fo2K4JgraG",
                    "filename": "resource1.json",
                    "index": 145,
                    "type": "file_citation",
                  },
                  {
                    "file_id": "assistant-YRcoCqn3Fo2K4JgraG",
                    "filename": "resource1.json",
                    "index": 192,
                    "type": "file_citation",
                  },
                ],
                "itemId": "msg_456",
              },
            },
            "type": "text-end",
          },
          {
            "filename": "resource1.json",
            "id": "id-0",
            "mediaType": "text/plain",
            "providerMetadata": {
              "azure": {
                "fileId": "assistant-YRcoCqn3Fo2K4JgraG",
                "index": 145,
                "type": "file_citation",
              },
            },
            "sourceType": "document",
            "title": "resource1.json",
            "type": "source",
          },
          {
            "filename": "resource1.json",
            "id": "id-1",
            "mediaType": "text/plain",
            "providerMetadata": {
              "azure": {
                "fileId": "assistant-YRcoCqn3Fo2K4JgraG",
                "index": 192,
                "type": "file_citation",
              },
            },
            "sourceType": "document",
            "title": "resource1.json",
            "type": "source",
          },
          {
            "finishReason": {
              "raw": undefined,
              "unified": "stop",
            },
            "providerMetadata": {
              "azure": {
                "responseId": null,
              },
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": undefined,
                "noCache": 50,
                "total": 50,
              },
              "outputTokens": {
                "reasoning": 0,
                "text": 25,
                "total": 25,
              },
              "raw": {
                "input_tokens": 50,
                "input_tokens_details": {
                  "cached_tokens": 0,
                },
                "output_tokens": 25,
                "output_tokens_details": {
                  "reasoning_tokens": 0,
                },
                "total_tokens": 75,
              },
            },
          },
        ]
      `);
    });

    it('should send code interpreter calls', async () => {
      prepareChunksFixtureResponse('azure-code-interpreter-tool.1');

      const result = await createModel('test-deployment').doStream({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'provider',
            id: 'openai.code_interpreter',
            name: 'code_interpreter',
            args: {},
          },
        ],
      });

      expect(
        await convertReadableStreamToArray(result.stream),
      ).toMatchSnapshot();
    });

    it('should stream with reasoning encrypted content include reasoning-delta part', async () => {
      prepareChunksFixtureResponse('azure-reasoning-encrypted-content.1');

      const result = await createModel('test-deployment').doStream({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'function',
            name: 'calculator',
            inputSchema: {
              type: 'object',
              properties: {
                a: { type: 'number' },
                b: { type: 'number' },
                op: { type: 'string' },
              },
              required: ['a', 'b'],
              additionalProperties: false,
            },
          },
        ],
        providerOptions: {
          openai: {
            reasoningEffort: 'high',
            maxCompletionTokens: 32_000,
            store: false,
            include: ['reasoning.encrypted_content'],
            reasoningSummary: 'auto',
            forceReasoning: true,
          },
        },
      });

      expect(
        await convertReadableStreamToArray(result.stream),
      ).toMatchSnapshot();
    });

    describe('compaction', () => {
      it('should stream compaction output item from real fixture', async () => {
        prepareChunksFixtureResponse('azure-compaction.1');

        const result = await createModel('test-deployment').doStream({
          prompt: TEST_PROMPT,
          providerOptions: {
            azure: {
              store: false,
              contextManagement: [
                { type: 'compaction', compactThreshold: 50000 },
              ],
            },
          },
        });

        const parts = await convertReadableStreamToArray(result.stream);
        const compactionPart = parts.find(
          (
            part,
          ): part is Extract<LanguageModelV4StreamPart, { type: 'custom' }> =>
            part.type === 'custom' &&
            part.providerMetadata?.azure?.type === 'compaction',
        );

        expect(compactionPart).toBeDefined();
        expect(compactionPart).toMatchObject({
          type: 'custom',
          providerMetadata: {
            azure: {
              type: 'compaction',
              itemId: expect.any(String),
              encryptedContent: expect.any(String),
            },
          },
        });
        expect(String(compactionPart?.kind)).toMatch(/^openai[-.]compaction$/);
      });

      it('should send context_management in streaming request body', async () => {
        prepareChunksFixtureResponse('azure-compaction.1');

        await createModel('test-deployment').doStream({
          prompt: TEST_PROMPT,
          providerOptions: {
            azure: {
              store: false,
              contextManagement: [
                { type: 'compaction', compactThreshold: 50000 },
              ],
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          model: 'test-deployment',
          store: false,
          stream: true,
          context_management: [
            { type: 'compaction', compact_threshold: 50000 },
          ],
        });
      });
    });

    describe('file search tool', () => {
      it('should stream file search results without results include', async () => {
        prepareChunksFixtureResponse('openai-file-search-tool.1');

        const result = await createModel('test-deployment').doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'openai.file_search',
              name: 'file_search',
              args: {
                vectorStoreIds: ['vs_68caad8bd5d88191ab766cf043d89a18'],
              },
            },
          ],
        });

        expect(
          await convertReadableStreamToArray(result.stream),
        ).toMatchSnapshot();
      });

      it('should stream file search results with results include', async () => {
        prepareChunksFixtureResponse('openai-file-search-tool.2');

        const result = await createModel('test-deployment').doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'openai.file_search',
              name: 'file_search',
              args: {
                vectorStoreIds: ['vs_68caad8bd5d88191ab766cf043d89a18'],
              },
            },
          ],
          providerOptions: {
            openai: {
              include: ['file_search_call.results'],
            },
          },
        });

        expect(
          await convertReadableStreamToArray(result.stream),
        ).toMatchSnapshot();
      });
    });

    describe('web search preview tool', () => {
      it('should retain streamed web search preview citation sources', async () => {
        prepareChunksFixtureResponse('azure-web-search-preview-tool.1');
        const result = await createModel('test-deployment').doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'openai.web_search_preview',
              name: 'web_search_preview',
              args: {},
            },
          ],
        });
        const events = await convertReadableStreamToArray(result.stream);

        expect(events).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: 'source',
              sourceType: 'url',
              url: 'https://www.nbcnews.com/',
            }),
          ]),
        );
        expect(events).toMatchSnapshot();
      });
    });

    describe('image generation tool', () => {
      it('should stream image generation tool results include', async () => {
        prepareChunksFixtureResponse('azure-image-generation-tool.1');
        const result = await createModel('test-deployment').doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'openai.image_generation',
              name: 'image_generation',
              args: {},
            },
          ],
        });

        expect(
          await convertReadableStreamToArray(result.stream),
        ).toMatchSnapshot();
      });
    });
  });
});

describe('resourceName validation', () => {
  it.each([
    'resource\n',
    'resource\r',
    'resource.example',
    'my_resource',
    'résource',
    '-resource',
    'resource-',
    'a'.repeat(64),
    '',
    'user@internal:8080/#',
    '169.254.169.254:80/x#',
    'evil.example.com/#',
  ])('rejects %j before sending a request', async resourceName => {
    const fetch = vi.fn();
    const provider = createAzure({ resourceName, apiKey: 'test-key', fetch });
    await expect(
      provider('test-deployment').doGenerate({ prompt: TEST_PROMPT }),
    ).rejects.toMatchObject({
      name: 'AI_InvalidArgumentError',
      argument: 'resourceName',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('accepts a DNS-label resource name', async () => {
    const fetch = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        new Response('{}', { status: 500 }),
    );
    const provider = createAzure({
      resourceName: 'my-resource',
      apiKey: 'test-key',
      fetch,
    });
    await expect(
      provider('test-deployment').doGenerate({ prompt: TEST_PROMPT }),
    ).rejects.toBeDefined();
    expect(String(fetch.mock.calls[0]?.[0])).toContain(
      'https://my-resource.openai.azure.com/',
    );
  });

  it.each(['a', 'a'.repeat(63), 'My-Resource-1'])(
    'accepts the DNS-label boundary case %j',
    async resourceName => {
      const fetch = vi.fn(
        async (_url: RequestInfo | URL, _init?: RequestInit) =>
          new Response('{}', { status: 500 }),
      );
      const provider = createAzure({ resourceName, apiKey: 'test-key', fetch });
      await expect(
        provider('test-deployment').doGenerate({ prompt: TEST_PROMPT }),
      ).rejects.toBeDefined();
      expect(new URL(String(fetch.mock.calls[0]?.[0])).hostname).toBe(
        `${resourceName.toLowerCase()}.openai.azure.com`,
      );
    },
  );

  it('rejects an invalid AZURE_RESOURCE_NAME for non-language models', async () => {
    vi.stubEnv('AZURE_RESOURCE_NAME', 'user@internal:8080/#');
    try {
      const fetch = vi.fn();
      const provider = createAzure({ apiKey: 'test-key', fetch });
      await expect(
        provider.embedding('test-deployment').doEmbed({ values: ['hi'] }),
      ).rejects.toMatchObject({
        name: 'AI_InvalidArgumentError',
        argument: 'resourceName',
      });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

it('does not validate an unused resource name with a custom endpoint', () => {
  expect(() =>
    createAzure({
      resourceName: 'not a resource',
      baseURL: 'https://proxy.example/openai',
      apiKey: 'test-key',
    })('test-deployment'),
  ).not.toThrow();
});
