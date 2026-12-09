import type {
  LanguageModelV4CallOptions,
  LanguageModelV4Prompt,
} from '@ai-sdk/provider';
import {
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it, vi } from 'vitest';
import { createMeta } from './meta-provider';
import { MetaResponsesLanguageModel } from './meta-responses-language-model';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const TEST_PROMPT: LanguageModelV4Prompt = [
  { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
];

const RESPONSES_URL = 'https://api.meta.ai/v1/responses';

const server = createTestServer({ [RESPONSES_URL]: {} });

const provider = createMeta({ apiKey: 'test-api-key' });
const model = provider('muse-spark-1.3');

// Shaped after the response examples in the Meta Model API documentation.
const textResponse = {
  id: 'resp_abc123',
  object: 'response',
  created_at: 1714502400,
  status: 'completed',
  model: 'muse-spark-1.3',
  store: false,
  tools: [],
  tool_choice: 'auto',
  parallel_tool_calls: true,
  service_tier: 'auto',
  output: [
    {
      id: 'rs_abc123',
      type: 'reasoning',
      encrypted_content: 'Q-PaDgencrypted',
      summary: [{ type: 'summary_text', text: 'Recalling the capital.' }],
    },
    {
      id: 'msg_abc123:456',
      type: 'message',
      role: 'assistant',
      status: 'completed',
      content: [
        {
          type: 'output_text',
          text: 'The capital of France is **Paris**.',
          annotations: [],
        },
      ],
    },
  ],
  usage: {
    input_tokens: 69,
    input_tokens_details: { cached_tokens: 0 },
    output_tokens: 163,
    output_tokens_details: { reasoning_tokens: 120 },
    total_tokens: 232,
  },
};

function prepareJsonResponse() {
  server.urls[RESPONSES_URL].response = {
    type: 'json-value',
    body: textResponse,
  };
}

async function generateRequestBody(
  options: Partial<LanguageModelV4CallOptions> = {},
) {
  prepareJsonResponse();
  const result = await model.doGenerate({ prompt: TEST_PROMPT, ...options });
  return { body: await server.calls[0].requestBodyJson, result };
}

describe('MetaResponsesLanguageModel', () => {
  describe('doGenerate', () => {
    it('sends the request to the Meta Responses API', async () => {
      const { body } = await generateRequestBody({
        prompt: [
          { role: 'system', content: 'You are helpful.' },
          ...TEST_PROMPT,
        ],
      });

      expect(server.calls[0].requestUrl).toBe(RESPONSES_URL);
      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer test-api-key',
      });
      expect(server.calls[0].requestUserAgent).toContain(
        'ai-sdk-meta/0.0.0-test',
      );
      expect(body).toEqual({
        model: 'muse-spark-1.3',
        input: [
          { role: 'developer', content: 'You are helpful.' },
          {
            role: 'user',
            content: [{ type: 'input_text', text: 'Hello' }],
          },
        ],
        reasoning: { summary: 'detailed' },
        store: false,
        include: ['reasoning.encrypted_content'],
      });
    });

    it('sends the reasoning effort with the detailed summary default', async () => {
      const { body, result } = await generateRequestBody({ reasoning: 'high' });

      expect(body.reasoning).toEqual({ effort: 'high', summary: 'detailed' });
      expect(result.warnings).toEqual([]);
    });

    it('sends the options from providerOptions.meta', async () => {
      const { body } = await generateRequestBody({
        providerOptions: {
          meta: {
            reasoningEffort: 'max',
            reasoningSummary: 'auto',
            safetyIdentifier: 'user-1',
            promptCacheKey: 'cache-key',
          },
        },
      });

      expect(body).toMatchObject({
        reasoning: { effort: 'max', summary: 'auto' },
        safety_identifier: 'user-1',
        prompt_cache_key: 'cache-key',
      });
    });

    it('falls back to the options from providerOptions.openai', async () => {
      const { body } = await generateRequestBody({
        providerOptions: { openai: { reasoningEffort: 'low' } },
      });

      expect(body).toMatchObject({
        reasoning: { effort: 'low', summary: 'detailed' },
        store: false,
      });
    });

    it('sends reasoning effort "none" as "minimal" with a warning', async () => {
      const { body, result } = await generateRequestBody({
        providerOptions: { meta: { reasoningEffort: 'none' } },
      });

      expect(body.reasoning).toEqual({
        effort: 'minimal',
        summary: 'detailed',
      });
      expect(result.warnings).toEqual([
        {
          type: 'compatibility',
          feature: 'reasoningEffort',
          details:
            'reasoningEffort "none" is not supported by Meta models. mapped to effort "minimal".',
        },
      ]);
    });

    it('sends top-level reasoning "none" as "minimal" with a warning', async () => {
      const { body, result } = await generateRequestBody({ reasoning: 'none' });

      expect(body.reasoning).toEqual({
        effort: 'minimal',
        summary: 'detailed',
      });
      expect(result.warnings).toEqual([
        {
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "none" is not directly supported by this model. mapped to effort "minimal".',
        },
      ]);
    });

    it('keeps stored responses for server-managed history', async () => {
      const { body } = await generateRequestBody({
        providerOptions: { meta: { previousResponseId: 'resp_previous' } },
      });

      expect(body.previous_response_id).toBe('resp_previous');
      expect(body).not.toHaveProperty('store');
      expect(body).not.toHaveProperty('include');
    });

    it('marks assistant text before a tool call as commentary', async () => {
      const { body } = await generateRequestBody({
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              { type: 'text', text: 'Reading the file.' },
              {
                type: 'tool-call',
                toolCallId: 'call_1',
                toolName: 'read',
                input: { path: 'a.ts' },
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'call_1',
                toolName: 'read',
                output: { type: 'text', value: 'contents' },
              },
            ],
          },
          {
            role: 'assistant',
            content: [{ type: 'text', text: 'The file is fine.' }],
          },
        ],
        tools: [
          {
            type: 'function',
            name: 'read',
            inputSchema: {
              type: 'object',
              properties: { path: { type: 'string' } },
            },
          },
        ],
      });

      expect(body.input.slice(1)).toEqual([
        {
          role: 'assistant',
          content: 'Reading the file.',
          phase: 'commentary',
        },
        {
          type: 'function_call',
          call_id: 'call_1',
          name: 'read',
          arguments: '{"path":"a.ts"}',
        },
        {
          type: 'function_call_output',
          call_id: 'call_1',
          output: 'contents',
        },
        { role: 'assistant', content: 'The file is fine.' },
      ]);
    });

    it('sends the web search tool', async () => {
      const { body } = await generateRequestBody({
        tools: [
          {
            type: 'provider',
            id: 'openai.web_search',
            name: 'web_search',
            args: { searchContextSize: 'low' },
          },
        ],
      });

      expect(body.tools).toEqual([
        { type: 'web_search', search_context_size: 'low' },
      ]);
      expect(body.include).toEqual([
        'web_search_call.action.sources',
        'reasoning.encrypted_content',
      ]);
    });

    it('returns provider metadata under the meta key', async () => {
      const { result } = await generateRequestBody();

      expect(result.content).toEqual([
        {
          type: 'reasoning',
          text: 'Recalling the capital.',
          providerMetadata: {
            meta: {
              itemId: 'rs_abc123',
              reasoningEncryptedContent: 'Q-PaDgencrypted',
            },
          },
        },
        {
          type: 'text',
          text: 'The capital of France is **Paris**.',
          providerMetadata: { meta: { itemId: 'msg_abc123:456' } },
        },
      ]);
      expect(result.providerMetadata).toMatchObject({
        meta: { responseId: 'resp_abc123', serviceTier: 'auto' },
      });
      expect(result.usage).toMatchObject({
        inputTokens: { total: 69 },
        outputTokens: { total: 163, reasoning: 120 },
      });
    });

    it('replays reasoning from provider metadata', async () => {
      const { body } = await generateRequestBody({
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              {
                type: 'reasoning',
                text: 'Recalling the capital.',
                providerOptions: {
                  meta: {
                    itemId: 'rs_abc123',
                    reasoningEncryptedContent: 'Q-PaDgencrypted',
                  },
                },
              },
              {
                type: 'text',
                text: 'Paris.',
                providerOptions: { meta: { itemId: 'msg_abc123:456' } },
              },
            ],
          },
          { role: 'user', content: [{ type: 'text', text: 'And Spain?' }] },
        ],
      });

      expect(body.input.slice(1, 3)).toEqual([
        {
          type: 'reasoning',
          id: 'rs_abc123',
          encrypted_content: 'Q-PaDgencrypted',
          summary: [{ type: 'summary_text', text: 'Recalling the capital.' }],
        },
        { role: 'assistant', content: 'Paris.' },
      ]);
    });

    it('replays Meta reasoning that was recorded under providerOptions.openai', async () => {
      const { body, result } = await generateRequestBody({
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              {
                type: 'reasoning',
                text: '',
                providerOptions: {
                  openai: { reasoningEncryptedContent: 'Q-PaDglegacy' },
                },
              },
              {
                type: 'reasoning',
                text: '',
                providerOptions: {
                  openai: {
                    itemId: 'rs_openai',
                    reasoningEncryptedContent: 'gAAAAopenai',
                  },
                },
              },
              { type: 'text', text: 'Paris.' },
            ],
          },
          { role: 'user', content: [{ type: 'text', text: 'And Spain?' }] },
        ],
      });

      expect(body.input.slice(1, 3)).toEqual([
        {
          type: 'reasoning',
          encrypted_content: 'Q-PaDglegacy',
          summary: [],
        },
        { role: 'assistant', content: 'Paris.' },
      ]);
      expect(result.warnings).toEqual([
        {
          type: 'other',
          message: expect.stringContaining('Skipping reasoning part'),
        },
      ]);
    });
  });

  describe('doStream', () => {
    function prepareStreamResponse() {
      const message = {
        id: 'msg_abc123:456',
        type: 'message',
        role: 'assistant',
      };
      const events = [
        {
          type: 'response.created',
          response: {
            id: 'resp_abc123',
            created_at: 1714502400,
            model: 'muse-spark-1.3',
          },
        },
        {
          type: 'response.output_item.added',
          output_index: 0,
          item: { ...message, status: 'in_progress', content: [] },
        },
        {
          type: 'response.output_text.delta',
          item_id: message.id,
          output_index: 0,
          content_index: 0,
          delta: 'Paris.',
        },
        {
          type: 'response.output_item.done',
          output_index: 0,
          item: {
            ...message,
            status: 'completed',
            content: [{ type: 'output_text', text: 'Paris.', annotations: [] }],
          },
        },
        {
          type: 'response.completed',
          response: {
            id: 'resp_abc123',
            created_at: 1714502400,
            model: 'muse-spark-1.3',
            status: 'completed',
            output: [],
            service_tier: 'auto',
            usage: {
              input_tokens: 69,
              input_tokens_details: { cached_tokens: 0 },
              output_tokens: 3,
              output_tokens_details: { reasoning_tokens: 0 },
              total_tokens: 72,
            },
          },
        },
      ];

      server.urls[RESPONSES_URL].response = {
        type: 'stream-chunks',
        chunks: [
          ...events.map(event => `data: ${JSON.stringify(event)}\n\n`),
          'data: [DONE]\n\n',
        ],
      };
    }

    it('streams text with provider metadata under the meta key', async () => {
      prepareStreamResponse();

      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const parts = await convertReadableStreamToArray(stream);

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        model: 'muse-spark-1.3',
        stream: true,
        reasoning: { summary: 'detailed' },
        store: false,
        include: ['reasoning.encrypted_content'],
      });
      expect(parts).toContainEqual(
        expect.objectContaining({ type: 'text-delta', delta: 'Paris.' }),
      );
      expect(parts.at(0)).toEqual({ type: 'stream-start', warnings: [] });
      expect(parts.at(-1)).toMatchObject({
        type: 'finish',
        providerMetadata: { meta: { responseId: 'resp_abc123' } },
      });
    });

    it('adds the Meta warnings to the stream start', async () => {
      prepareStreamResponse();

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        reasoning: 'none',
        seed: 1,
      });
      const parts = await convertReadableStreamToArray(stream);

      expect((await server.calls[0].requestBodyJson).reasoning).toEqual({
        effort: 'minimal',
        summary: 'detailed',
      });
      expect(parts.at(0)).toEqual({
        type: 'stream-start',
        warnings: [
          {
            type: 'compatibility',
            feature: 'reasoning',
            details:
              'reasoning "none" is not directly supported by this model. mapped to effort "minimal".',
          },
          { type: 'unsupported', feature: 'seed' },
        ],
      });
    });
  });

  describe('workflow serialization', () => {
    it('restores a model that sends the same request', async () => {
      const serialized = MetaResponsesLanguageModel[WORKFLOW_SERIALIZE](
        model as MetaResponsesLanguageModel,
      );

      expect(serialized).toEqual({
        modelId: 'muse-spark-1.3',
        config: {
          provider: 'meta.responses',
          baseURL: 'https://api.meta.ai/v1',
          headers: {
            authorization: 'Bearer test-api-key',
            'user-agent': 'ai-sdk-meta/0.0.0-test',
          },
        },
      });

      const restored = MetaResponsesLanguageModel[WORKFLOW_DESERIALIZE](
        JSON.parse(JSON.stringify(serialized)),
      );

      expect(restored.provider).toBe('meta.responses');
      expect(restored.modelId).toBe('muse-spark-1.3');

      prepareJsonResponse();
      await restored.doGenerate({ prompt: TEST_PROMPT });

      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer test-api-key',
      });
      expect(await server.calls[0].requestBodyJson).toMatchObject({
        model: 'muse-spark-1.3',
        reasoning: { summary: 'detailed' },
        store: false,
      });
    });
  });
});
