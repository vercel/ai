import type * as ProviderUtilsModule from '@ai-sdk/provider-utils';
import type { LanguageModelV4Prompt } from '@ai-sdk/provider';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import fs from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAlibaba } from './alibaba-provider';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

vi.mock('@ai-sdk/provider-utils', async importOriginal => {
  const mod = await importOriginal<typeof ProviderUtilsModule>();
  return { ...mod, generateId: () => 'test-reasoning-id' };
});

const TEST_PROMPT: LanguageModelV4Prompt = [
  { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
];

const CHAT_COMPLETIONS_URL =
  'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions';

const provider = createAlibaba({ apiKey: 'test-api-key' });
const model = provider.chatModel('qwen-plus');
const server = createTestServer({ [CHAT_COMPLETIONS_URL]: {} });

describe('supportedUrls', () => {
  it('should pass http(s) URLs for audio, image, and video parts to Alibaba', () => {
    expect(model.supportedUrls).toEqual({
      'audio/*': [/^https?:\/\/.*$/],
      'image/*': [/^https?:\/\/.*$/],
      'video/*': [/^https?:\/\/.*$/],
    });
  });
});

describe('doGenerate', () => {
  function prepareJsonFixtureResponse(filename: string) {
    server.urls[CHAT_COMPLETIONS_URL].response = {
      type: 'json-value',
      body: JSON.parse(
        fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
      ),
    };
  }

  describe('text', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('alibaba-text');
    });

    it('should extract text content', async () => {
      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result).toMatchSnapshot();
    });

    it('should send correct request body', async () => {
      await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "qwen-plus",
        }
      `);
    });
  });

  describe('response format', () => {
    const schema = {
      type: 'object' as const,
      properties: {
        city: { type: 'string' as const },
      },
      required: ['city'],
      additionalProperties: false,
    };

    beforeEach(() => {
      prepareJsonFixtureResponse('alibaba-text');
    });

    it('uses JSON Schema mode for supported Qwen models', async () => {
      const schemaModel = provider.chatModel('qwen3.8-flash');

      const { warnings } = await schemaModel.doGenerate({
        prompt: TEST_PROMPT,
        responseFormat: { type: 'json', schema },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        model: 'qwen3.8-flash',
        messages: TEST_PROMPT,
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'response',
            schema,
          },
        },
      });
      expect(warnings).toStrictEqual([]);
    });

    it('uses JSON Object mode and injects the schema for other models', async () => {
      const jsonObjectModel = provider.chatModel('deepseek-v4.1-flash');

      const { warnings } = await jsonObjectModel.doGenerate({
        prompt: TEST_PROMPT,
        responseFormat: { type: 'json', schema },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        model: 'deepseek-v4.1-flash',
        messages: [
          {
            role: 'system',
            content:
              'JSON schema:\n' +
              JSON.stringify(schema) +
              '\nYou MUST answer with a JSON object that matches the JSON schema above.',
          },
          ...TEST_PROMPT,
        ],
        response_format: { type: 'json_object' },
      });
      expect(warnings).toStrictEqual([
        {
          type: 'compatibility',
          feature: 'responseFormat JSON schema',
          details:
            'Alibaba does not support JSON Schema output for model deepseek-v4.1-flash. JSON Object mode is used instead. The schema was injected into the system message and will only be validated locally.',
        },
      ]);
    });

    it('injects a JSON instruction for schema-less JSON Object mode', async () => {
      const { warnings } = await model.doGenerate({
        prompt: TEST_PROMPT,
        responseFormat: { type: 'json' },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        messages: [
          { role: 'system', content: 'You MUST answer with JSON.' },
          ...TEST_PROMPT,
        ],
        response_format: { type: 'json_object' },
      });
      expect(warnings).toStrictEqual([]);
    });
  });

  describe('tool call', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('alibaba-tool-call');
    });

    it('should extract tool call content', async () => {
      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result).toMatchSnapshot();
    });
  });

  describe('reasoning', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('alibaba-reasoning');
    });

    it('should extract reasoning content', async () => {
      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(result).toMatchSnapshot();
    });

    it('should extract usage with reasoning tokens', async () => {
      const { usage } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(usage).toMatchInlineSnapshot(`
        {
          "inputTokens": {
            "cacheRead": 0,
            "cacheWrite": 0,
            "noCache": 24,
            "total": 24,
          },
          "outputTokens": {
            "reasoning": 1353,
            "text": 315,
            "total": 1668,
          },
          "raw": {
            "completion_tokens": 1668,
            "completion_tokens_details": {
              "reasoning_tokens": 1353,
            },
            "prompt_tokens": 24,
            "prompt_tokens_details": {
              "cached_tokens": 0,
            },
            "total_tokens": 1692,
          },
        }
      `);
    });

    it('should omit a reasoning-only response from a follow-up request', async () => {
      server.urls[CHAT_COMPLETIONS_URL].response = {
        type: 'json-value',
        body: {
          id: 'reasoning-only-response',
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: null,
                reasoning_content: 'Hidden reasoning.',
              },
              finish_reason: 'length',
            },
          ],
        },
      };

      const firstUserMessage = {
        role: 'user' as const,
        content: [{ type: 'text' as const, text: 'Think before answering.' }],
      };
      const first = await model.doGenerate({
        prompt: [firstUserMessage],
      });
      const reasoningContent = first.content.filter(
        part => part.type === 'reasoning',
      );

      expect(reasoningContent).toEqual([
        { type: 'reasoning', text: 'Hidden reasoning.' },
      ]);

      await model.doGenerate({
        prompt: [
          firstUserMessage,
          { role: 'assistant', content: reasoningContent },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Continue.' }],
          },
        ],
      });

      expect((await server.calls[1].requestBodyJson).messages).toEqual([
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
  });

  describe('top-level reasoning', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('alibaba-text');
    });

    it('should map top-level reasoning to enable_thinking true with budget', async () => {
      await model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.enable_thinking).toBe(true);
      expect(body.thinking_budget).toBeTypeOf('number');
      expect(body.thinking_budget).toBeGreaterThan(0);
    });

    it('should map top-level reasoning none to enable_thinking false', async () => {
      await model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'none',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.enable_thinking).toBe(false);
      expect(body.thinking_budget).toBeUndefined();
    });

    it('should prefer providerOptions over top-level reasoning', async () => {
      await model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'none',
        providerOptions: {
          alibaba: {
            enableThinking: true,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.enable_thinking).toBe(true);
    });

    it('should send reasoningEffort as reasoning_effort instead of a budget', async () => {
      await model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'low',
        providerOptions: {
          alibaba: {
            reasoningEffort: 'xhigh',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.reasoning_effort).toBe('xhigh');
      expect(body.enable_thinking).toBeUndefined();
      expect(body.thinking_budget).toBeUndefined();
    });

    it('should not set thinking when reasoning is not specified', async () => {
      await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.enable_thinking).toBeUndefined();
      expect(body.thinking_budget).toBeUndefined();
    });

    it.each([
      ['qwen4-max', 'high'],
      ['deepseek-v4-pro-0813', 'max'],
      ['kimi-k3.1-pro', 'none'],
      ['qwen3.7-max', 'none'],
    ] as const)(
      'should send top-level reasoning as reasoning_effort for %s (%s)',
      async (modelId, reasoning) => {
        const { warnings } = await provider.chatModel(modelId).doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.reasoning_effort).toBe(reasoning);
        expect(body.enable_thinking).toBeUndefined();
        expect(body.thinking_budget).toBeUndefined();
        expect(warnings).toStrictEqual([]);
      },
    );

    it.each([
      ['glm-5.3', 'none', 'low'],
      ['glm-5.3', 'xhigh', 'high'],
      ['qwen3.7-max', 'max', 'xhigh'],
      ['qwen3.7-max-2026-09-01', 'max', 'xhigh'],
    ] as const)(
      'should map top-level reasoning to an effort %s accepts (%s -> %s)',
      async (modelId, reasoning, expected) => {
        const { warnings } = await provider.chatModel(modelId).doGenerate({
          prompt: TEST_PROMPT,
          reasoning,
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.reasoning_effort).toBe(expected);
        expect(warnings).toStrictEqual([
          {
            type: 'compatibility',
            feature: 'reasoning',
            details: `reasoning "${reasoning}" is not directly supported by this model. mapped to effort "${expected}".`,
          },
        ]);
      },
    );

    it('should send a thinking budget for unlisted older Qwen models', async () => {
      await provider.chatModel('qwen3-max-2026-01-23').doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.enable_thinking).toBe(true);
      expect(body.thinking_budget).toBeGreaterThan(0);
      expect(body.reasoning_effort).toBeUndefined();
    });

    it('should send reasoningEffort and thinkingBudget together when both are set', async () => {
      await provider.chatModel('qwen4-max').doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          alibaba: { reasoningEffort: 'low', thinkingBudget: 2048 },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.reasoning_effort).toBe('low');
      expect(body.thinking_budget).toBe(2048);
    });

    it('should prefer thinking providerOptions over top-level reasoning for reasoning_effort models', async () => {
      await provider.chatModel('qwen4-max').doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
        providerOptions: {
          alibaba: {
            enableThinking: true,
            thinkingBudget: 2048,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.enable_thinking).toBe(true);
      expect(body.thinking_budget).toBe(2048);
      expect(body.reasoning_effort).toBeUndefined();
    });
  });

  it('should extract usage with cache tokens', async () => {
    server.urls[CHAT_COMPLETIONS_URL].response = {
      type: 'json-value',
      body: {
        id: 'chatcmpl-cache-test',
        object: 'chat.completion',
        created: 1770764844,
        model: 'qwen-plus',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: 'Hello' },
            finish_reason: 'stop',
          },
        ],
        usage: {
          prompt_tokens: 100,
          completion_tokens: 50,
          total_tokens: 150,
          prompt_tokens_details: {
            cached_tokens: 80,
            cache_creation_input_tokens: 20,
            cache_creation: {
              ephemeral_5m_input_tokens: 5,
              ephemeral_1h_input_tokens: 15,
            },
          },
          completion_tokens_details: {
            reasoning_tokens: 10,
          },
        },
      },
    };

    const { usage } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(usage).toMatchInlineSnapshot(`
      {
        "inputTokens": {
          "cacheRead": 80,
          "cacheWrite": 20,
          "noCache": 0,
          "total": 100,
        },
        "outputTokens": {
          "reasoning": 10,
          "text": 40,
          "total": 50,
        },
        "raw": {
          "completion_tokens": 50,
          "completion_tokens_details": {
            "reasoning_tokens": 10,
          },
          "prompt_tokens": 100,
          "prompt_tokens_details": {
            "cache_creation": {
              "ephemeral_1h_input_tokens": 15,
              "ephemeral_5m_input_tokens": 5,
            },
            "cache_creation_input_tokens": 20,
            "cached_tokens": 80,
          },
          "total_tokens": 150,
        },
      }
    `);
  });

  it('should send promptCacheOptions and cache control ttl', async () => {
    prepareJsonFixtureResponse('alibaba-text');

    await model.doGenerate({
      prompt: [
        {
          role: 'system',
          content: 'You are a helpful assistant.',
          providerOptions: {
            alibaba: { cacheControl: { type: 'ephemeral', ttl: '1h' } },
          },
        },
        { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
      ],
      providerOptions: {
        alibaba: {
          promptCacheOptions: { mode: 'implicit', ttl: '1h' },
        },
      },
    });

    const body = await server.calls[0].requestBodyJson;
    expect(body.prompt_cache_options).toEqual({ mode: 'implicit', ttl: '1h' });
    expect(body.messages[0].content[0].cache_control).toEqual({
      type: 'ephemeral',
      ttl: '1h',
    });
  });

  it('should preserve unmapped usage fields through raw', async () => {
    server.urls[CHAT_COMPLETIONS_URL].response = {
      type: 'json-value',
      body: {
        id: 'chatcmpl-cache-type-test',
        object: 'chat.completion',
        created: 1770764844,
        model: 'qwen-plus',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: 'Hello' },
            finish_reason: 'stop',
          },
        ],
        usage: {
          prompt_tokens: 100,
          completion_tokens: 50,
          total_tokens: 150,
          prompt_tokens_details: {
            cached_tokens: 80,
            cache_creation_input_tokens: 0,
            // Alibaba sends this only under explicit context caching. A strict
            // nested schema would drop it before it reached `raw`.
            cache_type: 'ephemeral',
          },
          completion_tokens_details: {
            reasoning_tokens: 10,
          },
        },
      },
    };

    const { usage } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(
      (usage.raw as { prompt_tokens_details: { cache_type?: string } })
        .prompt_tokens_details.cache_type,
    ).toBe('ephemeral');
  });

  it('should send enable_thinking in request body', async () => {
    prepareJsonFixtureResponse('alibaba-text');

    await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        alibaba: {
          enableThinking: true,
          thinkingBudget: 2048,
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      model: 'qwen-plus',
      enable_thinking: true,
      thinking_budget: 2048,
    });
  });

  describe('preserveThinking', () => {
    beforeEach(() => {
      prepareJsonFixtureResponse('alibaba-reasoning');
    });

    it('should send preserve_thinking and replay reasoning as reasoning_content', async () => {
      await model.doGenerate({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'Think before answering.' }],
          },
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
        providerOptions: {
          alibaba: {
            preserveThinking: true,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.preserve_thinking).toBe(true);
      expect(body.messages).toEqual([
        {
          role: 'user',
          content: [{ type: 'text', text: 'Think before answering.' }],
        },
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

    it('should omit preserve_thinking when the option is not set', async () => {
      await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('preserve_thinking');
    });

    it('should still map top-level reasoning when only preserveThinking is set', async () => {
      await model.doGenerate({
        prompt: TEST_PROMPT,
        reasoning: 'high',
        providerOptions: {
          alibaba: { preserveThinking: true },
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        enable_thinking: true,
        preserve_thinking: true,
      });
    });

    it('should default preserve_thinking to true for supported models', async () => {
      const supportedModel = provider.chatModel('qwen3.7-max');

      await supportedModel.doGenerate({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'Think before answering.' }],
          },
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

      const body = await server.calls[0].requestBodyJson;
      expect(body.preserve_thinking).toBe(true);
      expect(body.messages).toEqual([
        {
          role: 'user',
          content: [{ type: 'text', text: 'Think before answering.' }],
        },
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

    it('should let supported models opt out with preserveThinking false', async () => {
      const supportedModel = provider.chatModel('qwen3.7-max');

      await supportedModel.doGenerate({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'Think before answering.' }],
          },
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
        providerOptions: {
          alibaba: {
            preserveThinking: false,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.preserve_thinking).toBe(false);
      expect(body.messages).toEqual([
        {
          role: 'user',
          content: [{ type: 'text', text: 'Think before answering.' }],
        },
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

    it('should keep same-round reasoning with tool calls even when preserveThinking is false', async () => {
      await model.doGenerate({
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
        providerOptions: {
          alibaba: {
            preserveThinking: false,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.messages).toContainEqual({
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
      });
    });
  });
});

describe('doStream', () => {
  it.each([
    ['missing', 'interrupted'],
    ['unknown_reason', 'other'],
    ['invalid-json', 'error'],
  ] as const)(
    'handles a stream ending with %s as %s',
    async (ending, unified) => {
      server.urls[CHAT_COMPLETIONS_URL].response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({ id: 'response-1', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta: { content: 'Partial answer' }, finish_reason: null }] })}\n\n`,
          ...(ending === 'missing'
            ? []
            : ending === 'invalid-json'
              ? ['data: {invalid-json}\n\n']
              : [
                  `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: ending }] })}\n\n`,
                ]),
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
      expect(parts.filter(part => part.type === 'error')).toHaveLength(
        ending === 'invalid-json' ? 1 : 0,
      );
      expect(parts.filter(part => part.type === 'finish')).toEqual([
        expect.objectContaining({
          finishReason: {
            unified,
            raw: ending === 'unknown_reason' ? ending : undefined,
          },
        }),
      ]);
    },
  );

  function prepareChunksFixtureResponse(filename: string) {
    const chunks = fs
      .readFileSync(`src/__fixtures__/${filename}.chunks.txt`, 'utf8')
      .split('\n')
      .filter(line => line.trim().length > 0)
      .map(line => `data: ${line}\n\n`);
    chunks.push('data: [DONE]\n\n');

    server.urls[CHAT_COMPLETIONS_URL].response = {
      type: 'stream-chunks',
      chunks,
    };
  }

  describe('text', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('alibaba-text');
    });

    it('should send reasoning_effort and prompt_cache_options when streaming', async () => {
      await provider.chatModel('qwen4-max').doStream({
        prompt: TEST_PROMPT,
        reasoning: 'high',
        providerOptions: {
          alibaba: { promptCacheOptions: { mode: 'implicit', ttl: '1h' } },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.stream).toBe(true);
      expect(body.reasoning_effort).toBe('high');
      expect(body.prompt_cache_options).toStrictEqual({
        mode: 'implicit',
        ttl: '1h',
      });
    });

    it('should stream text', async () => {
      const result = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(
        await convertReadableStreamToArray(result.stream),
      ).toMatchSnapshot();
    });
  });

  describe('tool call', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('alibaba-tool-call');
    });

    it('should stream tool call', async () => {
      const result = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(
        await convertReadableStreamToArray(result.stream),
      ).toMatchSnapshot();
    });
  });

  describe('reasoning', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('alibaba-reasoning');
    });

    it('should keep reasoning active when deltas include empty tool calls', async () => {
      server.urls[CHAT_COMPLETIONS_URL].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"id":"chatcmpl-test","object":"chat.completion.chunk","created":1,"model":"test-model",` +
            `"choices":[{"index":0,"delta":{"role":"assistant","content":"","reasoning_content":"Think ","tool_calls":[]},"finish_reason":null}]}\n\n`,
          `data: {"id":"chatcmpl-test","object":"chat.completion.chunk","created":1,"model":"test-model",` +
            `"choices":[{"index":0,"delta":{"content":"","reasoning_content":"more...","tool_calls":[]},"finish_reason":null}]}\n\n`,
          `data: {"id":"chatcmpl-test","object":"chat.completion.chunk","created":1,"model":"test-model",` +
            `"choices":[{"index":0,"delta":{"content":"Hello","reasoning_content":"","tool_calls":[]},"finish_reason":"stop"}]}\n\n`,
          'data: [DONE]\n\n',
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const events = await convertReadableStreamToArray(stream);

      expect(
        events.filter(({ type }) => type.startsWith('reasoning-')),
      ).toStrictEqual([
        { type: 'reasoning-start', id: 'test-reasoning-id' },
        {
          type: 'reasoning-delta',
          id: 'test-reasoning-id',
          delta: 'Think ',
        },
        {
          type: 'reasoning-delta',
          id: 'test-reasoning-id',
          delta: 'more...',
        },
        { type: 'reasoning-end', id: 'test-reasoning-id' },
      ]);
    });

    it('should stream reasoning', async () => {
      const result = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(
        await convertReadableStreamToArray(result.stream),
      ).toMatchSnapshot();
    });
  });

  describe('preserveThinking', () => {
    beforeEach(() => {
      prepareChunksFixtureResponse('alibaba-reasoning');
    });

    it('should send explicit preserve_thinking false and omit historical reasoning', async () => {
      const result = await model.doStream({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'Think before answering.' }],
          },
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
        providerOptions: {
          alibaba: {
            preserveThinking: false,
          },
        },
      });

      await convertReadableStreamToArray(result.stream);

      const body = await server.calls[0].requestBodyJson;
      expect(body.preserve_thinking).toBe(false);
      expect(body.messages).toEqual([
        {
          role: 'user',
          content: [{ type: 'text', text: 'Think before answering.' }],
        },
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
  });
});
