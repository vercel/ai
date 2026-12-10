import type {
  LanguageModelV4CallOptions,
  LanguageModelV4Prompt,
} from '@ai-sdk/provider';
import {
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import {
  convertReadableStreamToArray,
  mockId,
} from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import fs from 'node:fs';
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

function prepareJsonFixtureResponse(filename: string) {
  server.urls[RESPONSES_URL].response = {
    type: 'json-value',
    body: JSON.parse(
      fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
    ),
  };
}

function prepareChunksFixtureResponse(filename: string) {
  const chunks = fs
    .readFileSync(`src/__fixtures__/${filename}.chunks.txt`, 'utf8')
    .split('\n')
    .filter(line => line.trim().length > 0)
    .map(line => `data: ${line}\n\n`);
  chunks.push('data: [DONE]\n\n');

  server.urls[RESPONSES_URL].response = { type: 'stream-chunks', chunks };
}

async function generateRequestBody(
  options: Partial<LanguageModelV4CallOptions> = {},
) {
  prepareJsonFixtureResponse('meta-text.1');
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

    it('does not request encrypted reasoning when continuing from a stored response without storing', async () => {
      const { body } = await generateRequestBody({
        providerOptions: {
          meta: { previousResponseId: 'resp_previous', store: false },
        },
      });

      expect(body.previous_response_id).toBe('resp_previous');
      expect(body.store).toBe(false);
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

    it('returns text and encrypted reasoning with meta provider metadata', async () => {
      const { result } = await generateRequestBody();

      expect(result.content).toEqual([
        {
          type: 'reasoning',
          text: '',
          providerMetadata: {
            meta: {
              itemId:
                'rs_6b19cade681651974c0b48e6:rs_01a25cc071827040bcad53fa9014b4dd',
              reasoningEncryptedContent: expect.stringMatching(/^Q-PaDg/),
            },
          },
        },
        {
          type: 'text',
          text: 'The capital of France is Paris.',
          providerMetadata: {
            meta: { itemId: 'msg_01a25cc073737182bb79ce739ba48371' },
          },
        },
      ]);
      expect(result.finishReason).toEqual({ unified: 'stop' });
      expect(result.providerMetadata).toEqual({
        meta: {
          responseId: 'resp_6b19cade681651974c0b48e6',
          serviceTier: 'default',
        },
      });
      expect(result.usage).toMatchObject({
        inputTokens: { total: 20, noCache: 20, cacheRead: 0 },
        outputTokens: { total: 202, text: 16, reasoning: 186 },
      });
    });

    it('returns commentary and tool calls', async () => {
      prepareJsonFixtureResponse('meta-tool-call.1');

      const result = await model.doGenerate({ prompt: TEST_PROMPT });

      expect(result.content).toMatchSnapshot();
      expect(result.content[1]).toEqual({
        type: 'text',
        text: 'I will check the weather in San Francisco and New York and compare them.',
        providerMetadata: {
          meta: {
            itemId: 'rs_01a25cc161c574f49af314bba0784290',
            phase: 'commentary',
          },
        },
      });
      expect(result.finishReason).toEqual({ unified: 'tool-calls' });
    });

    it('returns web search calls, results, and sources', async () => {
      prepareJsonFixtureResponse('meta-web-search-tool.1');

      // Source IDs are generated, so the snapshot needs predictable IDs.
      const result = await new MetaResponsesLanguageModel('muse-ember-1.1', {
        provider: 'meta.responses',
        baseURL: 'https://api.meta.ai/v1',
        headers: { authorization: 'Bearer test-api-key' },
        generateId: mockId(),
      }).doGenerate({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'provider',
            id: 'openai.web_search',
            name: 'web_search',
            args: { searchContextSize: 'low' },
          },
        ],
      });

      expect(result.content).toMatchSnapshot();
      expect(result.content.map(part => part.type)).toEqual(
        expect.arrayContaining(['tool-call', 'tool-result', 'source']),
      );
      expect(result.finishReason).toEqual({ unified: 'stop' });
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

    it('replays a reasoning-only turn directly before the next user message', async () => {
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
                  meta: {
                    itemId: 'rs_abc123',
                    reasoningEncryptedContent: 'Q-PaDgencrypted',
                  },
                },
              },
            ],
          },
          { role: 'user', content: [{ type: 'text', text: 'Continue.' }] },
        ],
      });

      // Meta accepts a reasoning item that is followed by a user message, for
      // example after a response that reached the output token limit.
      expect(body.input).toEqual([
        { role: 'user', content: [{ type: 'input_text', text: 'Hello' }] },
        {
          type: 'reasoning',
          id: 'rs_abc123',
          encrypted_content: 'Q-PaDgencrypted',
          summary: [],
        },
        { role: 'user', content: [{ type: 'input_text', text: 'Continue.' }] },
      ]);
      expect(result.warnings).toEqual([]);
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
    it('streams the reasoning summary and text with meta provider metadata', async () => {
      prepareChunksFixtureResponse('meta-text.1');

      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const parts = await convertReadableStreamToArray(stream);

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        model: 'muse-spark-1.3',
        stream: true,
        reasoning: { summary: 'detailed' },
        store: false,
        include: ['reasoning.encrypted_content'],
      });
      expect(parts).toMatchSnapshot();
      expect(parts.at(0)).toEqual({ type: 'stream-start', warnings: [] });
      expect(parts).toContainEqual(
        expect.objectContaining({
          type: 'reasoning-delta',
          delta:
            'Counting primes in a numeric range under abstract output constraints.',
        }),
      );
      expect(parts).toContainEqual(
        expect.objectContaining({
          type: 'reasoning-end',
          providerMetadata: {
            meta: {
              itemId:
                'rs_6b19cb5f847b9d9ab5f140f4:rs_01a25cc26de47614a54ebad4c9ac9e3c',
              reasoningEncryptedContent: expect.stringMatching(/^Q-PaDg/),
            },
          },
        }),
      );
      expect(parts.at(-1)).toMatchObject({
        type: 'finish',
        finishReason: { unified: 'stop' },
        providerMetadata: {
          meta: {
            responseId: 'resp_6b19cb5f847b9d9ab5f140f4',
            serviceTier: 'default',
          },
        },
      });
    });

    it('adds the Meta warnings to the stream start', async () => {
      prepareChunksFixtureResponse('meta-text.1');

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

      prepareJsonFixtureResponse('meta-text.1');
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
