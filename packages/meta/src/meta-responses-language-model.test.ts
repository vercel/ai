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
import type { MetaLanguageModelResponsesOptions } from './meta-responses-language-model-options';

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
          { type: 'message', role: 'developer', content: 'You are helpful.' },
          {
            type: 'message',
            role: 'user',
            content: [{ type: 'input_text', text: 'Hello' }],
          },
        ],
        reasoning: { summary: 'detailed' },
        store: false,
        include: ['reasoning.encrypted_content'],
      });
    });

    it('passes temperature and topP through without warnings', async () => {
      const { body, result } = await generateRequestBody({
        temperature: 0.7,
        topP: 0.9,
      });

      expect(body).toMatchObject({
        temperature: 0.7,
        top_p: 0.9,
      });
      expect(result.warnings).toEqual([]);
    });

    it('sends promptCacheRetention and instructions via transformRequestBody', async () => {
      const { body, result } = await generateRequestBody({
        providerOptions: {
          meta: {
            instructions: 'Reply concisely.',
            promptCacheKey: 'cache-key',
            promptCacheRetention: '24h',
          } satisfies MetaLanguageModelResponsesOptions,
        },
      });

      expect(body).toMatchObject({
        instructions: 'Reply concisely.',
        prompt_cache_key: 'cache-key',
        prompt_cache_retention: '24h',
      });
      expect(result.warnings).toEqual([]);
    });

    it('accepts null values for formerly nullable Meta provider options', async () => {
      const { body, result } = await generateRequestBody({
        prompt: [{ role: 'system', content: 'Be helpful.' }, ...TEST_PROMPT],
        providerOptions: {
          meta: {
            previousResponseId: null,
            parallelToolCalls: null,
            promptCacheKey: null,
            promptCacheRetention: null,
            instructions: 'Reply concisely.',
            include: null,
            maxToolCalls: null,
            metadata: null,
            safetyIdentifier: null,
            systemMessageMode: null,
          } satisfies MetaLanguageModelResponsesOptions,
        },
      });

      expect(body).not.toHaveProperty('previous_response_id');
      expect(body).not.toHaveProperty('parallel_tool_calls');
      expect(body).not.toHaveProperty('prompt_cache_key');
      expect(body).not.toHaveProperty('prompt_cache_retention');
      expect(body.instructions).toBe('Reply concisely.');
      expect(body.input[0]).toEqual({
        type: 'message',
        role: 'developer',
        content: 'Be helpful.',
      });
      expect(result.warnings).toEqual([]);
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
          type: 'message',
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
        { type: 'message', role: 'assistant', content: 'The file is fine.' },
      ]);
    });

    it('sends the web search tool', async () => {
      const { body } = await generateRequestBody({
        tools: [
          {
            type: 'provider',
            id: 'meta.web_search',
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

    it('replays web search results on the next turn', async () => {
      const { body, result } = await generateRequestBody({
        tools: [
          {
            type: 'provider',
            id: 'meta.web_search',
            name: 'web_search',
            args: {},
          },
        ],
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
                    itemId: 'rs_1',
                    reasoningEncryptedContent: 'Q-PaDgfirst',
                  },
                },
              },
              {
                type: 'text',
                text: 'Checking the latest release.',
                providerOptions: {
                  meta: { itemId: 'msg_1', phase: 'commentary' },
                },
              },
              {
                type: 'tool-call',
                toolCallId: 'ws_call_1',
                toolName: 'web_search',
                input: {},
                providerExecuted: true,
              },
              {
                type: 'tool-result',
                toolCallId: 'ws_call_1',
                toolName: 'web_search',
                output: {
                  type: 'json',
                  value: {
                    action: { type: 'search', query: 'latest Node.js version' },
                    sources: [{ type: 'url', url: 'https://nodejs.org/en' }],
                  },
                },
              },
              {
                type: 'reasoning',
                text: '',
                providerOptions: {
                  meta: {
                    itemId: 'rs_2',
                    reasoningEncryptedContent: 'Q-PaDgsecond',
                  },
                },
              },
              {
                type: 'text',
                text: 'The latest version is 26.',
                providerOptions: { meta: { itemId: 'msg_2' } },
              },
            ],
          },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Which sources did you use?' }],
          },
        ],
      });

      expect(body.input.slice(1)).toEqual([
        {
          type: 'reasoning',
          id: 'rs_1',
          encrypted_content: 'Q-PaDgfirst',
          summary: [],
        },
        {
          id: 'msg_1',
          type: 'message',
          status: 'completed',
          role: 'assistant',
          phase: 'commentary',
          content: [
            {
              type: 'output_text',
              text: 'Checking the latest release.',
              annotations: [],
              logprobs: [],
            },
          ],
        },
        {
          type: 'web_search_call',
          id: 'ws_call_1',
          status: 'completed',
          action: {
            type: 'search',
            query: 'latest Node.js version',
            sources: [{ type: 'url', url: 'https://nodejs.org/en' }],
          },
        },
        {
          type: 'reasoning',
          id: 'rs_2',
          encrypted_content: 'Q-PaDgsecond',
          summary: [],
        },
        {
          id: 'msg_2',
          type: 'message',
          status: 'completed',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: 'The latest version is 26.',
              annotations: [],
              logprobs: [],
            },
          ],
        },
        {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Which sources did you use?' }],
        },
      ]);
      expect(result.warnings).toEqual([]);
    });

    it('replays legacy web search history even when tools are omitted on the follow-up turn', async () => {
      const { body, result } = await generateRequestBody({
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'ws_call_legacy',
                toolName: 'web_search',
                input: {},
                providerExecuted: true,
              },
              {
                type: 'tool-result',
                toolCallId: 'ws_call_legacy',
                toolName: 'web_search',
                output: {
                  type: 'json',
                  value: {
                    action: { type: 'search', query: 'latest Node.js version' },
                    sources: [{ type: 'url', url: 'https://nodejs.org/en' }],
                  },
                },
              },
              { type: 'text', text: 'The latest version is 26.' },
            ],
          },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Which sources did you use?' }],
          },
        ],
      });

      expect(body.input.slice(1)).toEqual([
        {
          type: 'web_search_call',
          id: 'ws_call_legacy',
          status: 'completed',
          action: {
            type: 'search',
            query: 'latest Node.js version',
            sources: [{ type: 'url', url: 'https://nodejs.org/en' }],
          },
        },
        {
          type: 'message',
          role: 'assistant',
          content: 'The latest version is 26.',
        },
        {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Which sources did you use?' }],
        },
      ]);
      expect(result.warnings).toEqual([]);
    });

    it('replays legacy aliased web search history even when tools are omitted on the follow-up turn', async () => {
      const { body, result } = await generateRequestBody({
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'ws_call_aliased',
                toolName: 'search',
                input: {},
                providerExecuted: true,
              },
              {
                type: 'tool-result',
                toolCallId: 'ws_call_aliased',
                toolName: 'search',
                output: {
                  type: 'json',
                  value: {
                    action: { type: 'search', query: 'latest Node.js version' },
                    sources: [{ type: 'url', url: 'https://nodejs.org/en' }],
                  },
                },
              },
              { type: 'text', text: 'The latest version is 26.' },
            ],
          },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Which sources did you use?' }],
          },
        ],
      });

      expect(body.input.slice(1)).toEqual([
        {
          type: 'web_search_call',
          id: 'ws_call_aliased',
          status: 'completed',
          action: {
            type: 'search',
            query: 'latest Node.js version',
            sources: [{ type: 'url', url: 'https://nodejs.org/en' }],
          },
        },
        {
          type: 'message',
          role: 'assistant',
          content: 'The latest version is 26.',
        },
        {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Which sources did you use?' }],
        },
      ]);
      expect(result.warnings).toEqual([]);
    });

    it('sends images and PDFs as URLs and as data', async () => {
      const { body, result } = await generateRequestBody({
        prompt: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Describe these files.' },
              {
                type: 'file',
                mediaType: 'application/pdf',
                data: {
                  type: 'url',
                  url: new URL('https://example.com/document.pdf'),
                },
              },
              {
                type: 'file',
                mediaType: 'application/pdf',
                filename: 'document.pdf',
                data: { type: 'data', data: 'AQIDBAU=' },
              },
              {
                type: 'file',
                mediaType: 'image/png',
                data: {
                  type: 'url',
                  url: new URL('https://example.com/image.png'),
                },
              },
              {
                type: 'file',
                mediaType: 'image/png',
                data: { type: 'data', data: 'AAECAw==' },
              },
            ],
          },
        ],
      });

      expect(body.input).toEqual([
        {
          type: 'message',
          role: 'user',
          content: [
            { type: 'input_text', text: 'Describe these files.' },
            {
              type: 'input_file',
              file_url: 'https://example.com/document.pdf',
            },
            {
              type: 'input_file',
              filename: 'document.pdf',
              file_data: 'data:application/pdf;base64,AQIDBAU=',
            },
            {
              type: 'input_image',
              image_url: 'https://example.com/image.png',
              detail: 'auto',
            },
            {
              type: 'input_image',
              image_url: 'data:image/png;base64,AAECAw==',
              detail: 'auto',
            },
          ],
        },
      ]);
      expect(result.warnings).toEqual([]);
    });

    it('lets Meta download image and PDF URLs', async () => {
      expect(await model.supportedUrls).toEqual({
        'image/*': [/^https?:\/\/.*$/],
        'application/pdf': [/^https?:\/\/.*$/],
      });
    });

    it('sends an explicit include for stored responses', async () => {
      const { body, result } = await generateRequestBody({
        providerOptions: {
          meta: {
            store: true,
            include: ['reasoning.encrypted_content'],
          } satisfies MetaLanguageModelResponsesOptions,
        },
      });

      expect(body.store).toBe(true);
      expect(body.include).toEqual(['reasoning.encrypted_content']);
      expect(result.warnings).toEqual([]);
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
              reasoningSummary: [],
              reasoningContent: null,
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
      expect(result.finishReason).toEqual({ unified: 'stop', raw: undefined });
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
      expect(result.finishReason).toEqual({
        unified: 'tool-calls',
        raw: undefined,
      });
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
            id: 'meta.web_search',
            name: 'web_search',
            args: { searchContextSize: 'low' },
          },
        ],
      });

      expect(result.content).toMatchSnapshot();
      expect(result.content.map(part => part.type)).toEqual(
        expect.arrayContaining(['tool-call', 'tool-result', 'source']),
      );
      expect(result.content.filter(part => part.type === 'source').length).toBe(
        25,
      );
      expect(
        result.content.find(
          part => part.type === 'text' && part.citations != null,
        ),
      ).toMatchObject({
        citations: [
          {
            startIndex: 0,
            endIndex: 45,
            source: {
              type: 'source',
              sourceType: 'url',
              url: 'https://nodejs.org/en/about/releases',
            },
          },
        ],
      });
      expect(result.finishReason).toEqual({ unified: 'stop', raw: undefined });
    });

    it('preserves caller tool alias for meta.web_search', async () => {
      prepareJsonFixtureResponse('meta-web-search-tool.1');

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
            id: 'meta.web_search',
            name: 'search',
            args: { searchContextSize: 'low' },
          },
        ],
      });

      expect(result.content).toContainEqual(
        expect.objectContaining({
          type: 'tool-call',
          toolName: 'search',
          providerExecuted: true,
        }),
      );
      expect(result.content).toContainEqual(
        expect.objectContaining({
          type: 'tool-result',
          toolName: 'search',
        }),
      );
      expect(result.finishReason).toEqual({ unified: 'stop', raw: undefined });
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
        {
          id: 'msg_abc123:456',
          type: 'message',
          status: 'completed',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: 'Paris.',
              annotations: [],
              logprobs: [],
            },
          ],
        },
      ]);
    });

    it('replays full assistant items when store is true without warnings', async () => {
      const { body, result } = await generateRequestBody({
        providerOptions: {
          meta: { store: true },
        },
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              {
                type: 'reasoning',
                text: 'Thinking.',
                providerOptions: {
                  meta: {
                    itemId: 'rs_stored',
                    reasoningEncryptedContent: 'Q-PaDgstored',
                  },
                },
              },
              {
                type: 'text',
                text: 'Paris.',
                providerOptions: { meta: { itemId: 'msg_stored' } },
              },
            ],
          },
          { role: 'user', content: [{ type: 'text', text: 'And Spain?' }] },
        ],
      });

      expect(body.store).toBe(true);
      expect(body.input.slice(1, 3)).toEqual([
        {
          type: 'reasoning',
          id: 'rs_stored',
          encrypted_content: 'Q-PaDgstored',
          summary: [{ type: 'summary_text', text: 'Thinking.' }],
        },
        {
          id: 'msg_stored',
          type: 'message',
          status: 'completed',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: 'Paris.',
              annotations: [],
              logprobs: [],
            },
          ],
        },
      ]);
      expect(result.warnings).toEqual([]);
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
        {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Hello' }],
        },
        {
          type: 'reasoning',
          id: 'rs_abc123',
          encrypted_content: 'Q-PaDgencrypted',
          summary: [],
        },
        {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Continue.' }],
        },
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
        { type: 'message', role: 'assistant', content: 'Paris.' },
      ]);
      expect(result.warnings).toEqual([
        {
          type: 'other',
          message: expect.stringContaining('Skipping reasoning part'),
        },
      ]);
    });

    it('replays every summary part of streamed reasoning that was recorded under providerOptions.openai', async () => {
      const { body, result } = await generateRequestBody({
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              {
                type: 'reasoning',
                text: 'Applying river-crossing logic.',
                providerOptions: { openai: { itemId: 'rs_1' } },
              },
              {
                type: 'reasoning',
                text: 'Multiplying the two numbers.',
                providerOptions: {
                  openai: {
                    itemId: 'rs_1',
                    reasoningEncryptedContent: 'Q-PaDgstreamed',
                  },
                },
              },
              { type: 'text', text: '7, 391' },
            ],
          },
          { role: 'user', content: [{ type: 'text', text: 'Thanks.' }] },
        ],
      });

      expect(body.input.slice(1, 3)).toEqual([
        {
          type: 'reasoning',
          id: 'rs_1',
          encrypted_content: 'Q-PaDgstreamed',
          summary: [
            { type: 'summary_text', text: 'Applying river-crossing logic.' },
            { type: 'summary_text', text: 'Multiplying the two numbers.' },
          ],
        },
        { type: 'message', role: 'assistant', content: '7, 391' },
      ]);
      expect(result.warnings).toEqual([]);
    });

    it('sends a phase that was recorded under providerOptions.openai', async () => {
      const { body } = await generateRequestBody({
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              {
                type: 'text',
                text: 'The file is fine.',
                providerOptions: { openai: { phase: 'final_answer' } },
              },
              {
                type: 'tool-call',
                toolCallId: 'call_1',
                toolName: 'readFile',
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
                toolName: 'readFile',
                output: { type: 'text', value: 'content' },
              },
            ],
          },
        ],
      });

      expect(body.input[1]).toEqual({
        type: 'message',
        role: 'assistant',
        content: 'The file is fine.',
        phase: 'final_answer',
      });
    });
  });

  describe('doStream', () => {
    it('streams tool calls with the commentary phase and meta provider metadata', async () => {
      prepareChunksFixtureResponse('meta-tool-call.1');

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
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
      });
      const parts = await convertReadableStreamToArray(stream);

      expect(parts).toMatchSnapshot();
      expect(parts).toContainEqual({
        type: 'text-start',
        id: 'rs_01a2615600c57168a4de760e5243e68a',
        providerMetadata: {
          meta: {
            itemId: 'rs_01a2615600c57168a4de760e5243e68a',
            phase: 'commentary',
          },
        },
      });
      expect(parts.filter(part => part.type === 'tool-call')).toEqual([
        {
          type: 'tool-call',
          toolCallId: expect.any(String),
          toolName: 'weather',
          input: '{"location":"San Francisco"}',
          providerMetadata: {
            meta: { itemId: 'fc_01a2615600f77544b65872cd84927ddf' },
          },
        },
        {
          type: 'tool-call',
          toolCallId: expect.any(String),
          toolName: 'weather',
          input: '{"location":"New York"}',
          providerMetadata: {
            meta: { itemId: 'fc_01a26156016376a69e07e3fad5674069' },
          },
        },
      ]);
      expect(parts.at(-1)).toMatchObject({
        type: 'finish',
        finishReason: { unified: 'tool-calls' },
      });
    });

    it('streams a reasoning item with several summary parts', async () => {
      prepareChunksFixtureResponse('meta-reasoning-summary-parts.1');

      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const parts = await convertReadableStreamToArray(stream);
      const itemId =
        'rs_6b1afc3ee48f2937d17842e2:rs_01a26169556e70038a08aea7ed661174';

      expect(parts).toMatchSnapshot();
      expect(
        parts.filter(
          part =>
            part.type === 'reasoning-start' || part.type === 'reasoning-end',
        ),
      ).toEqual([
        {
          type: 'reasoning-start',
          id: itemId,
        },
        {
          type: 'reasoning-end',
          id: itemId,
          providerMetadata: {
            meta: {
              itemId,
              reasoningContent: null,
              reasoningSummary: [
                {
                  type: 'summary_text',
                  text: 'Applying river-crossing logic and abstract arithmetic under output constraints.',
                },
                {
                  type: 'summary_text',
                  text: 'Verifying the river-crossing sequence and applying abstract multiplication under output constraints.',
                },
              ],
              reasoningEncryptedContent: expect.stringMatching(/^Q-PaDg/),
            },
          },
        },
      ]);
    });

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
              reasoningContent: null,
              reasoningSummary: [
                {
                  type: 'summary_text',
                  text: 'Counting primes in a numeric range under abstract output constraints.',
                },
              ],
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

    it('emits tool-input-start and tool-input-end once per streamed web search call preserving caller alias', async () => {
      server.urls['https://api.meta.ai/v1/responses'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            type: 'response.created',
            sequence_number: 0,
            response: {
              id: 'resp_ws_stream',
              object: 'response',
              created_at: 0,
              model: 'muse-spark-1.3',
              status: 'in_progress',
              output: [],
            },
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.output_item.added',
            sequence_number: 1,
            output_index: 0,
            item: {
              id: 'ws_stream_1',
              type: 'web_search_call',
              status: 'in_progress',
            },
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.web_search_call.in_progress',
            sequence_number: 2,
            item_id: 'ws_stream_1',
            output_index: 0,
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.web_search_call.searching',
            sequence_number: 3,
            item_id: 'ws_stream_1',
            output_index: 0,
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.web_search_call.completed',
            sequence_number: 4,
            item_id: 'ws_stream_1',
            output_index: 0,
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.output_item.done',
            sequence_number: 5,
            output_index: 0,
            item: {
              id: 'ws_stream_1',
              type: 'web_search_call',
              status: 'completed',
              action: {
                type: 'search',
                query: 'latest Node.js release',
                sources: [{ type: 'url', url: 'https://nodejs.org/en' }],
              },
            },
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.completed',
            sequence_number: 6,
            response: {
              id: 'resp_ws_stream',
              object: 'response',
              created_at: 0,
              model: 'muse-spark-1.3',
              status: 'completed',
              output: [],
              usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 },
            },
          })}\n\n`,
          'data: [DONE]\n\n',
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'provider',
            id: 'meta.web_search',
            name: 'search',
            args: { searchContextSize: 'low' },
          },
        ],
      });

      const parts = await convertReadableStreamToArray(stream);

      expect(
        parts.filter(
          part =>
            part.type === 'tool-input-start' ||
            part.type === 'tool-input-end' ||
            part.type === 'tool-call' ||
            part.type === 'tool-result' ||
            part.type === 'source',
        ),
      ).toEqual([
        {
          type: 'tool-input-start',
          id: 'ws_stream_1',
          toolName: 'search',
          providerExecuted: true,
        },
        {
          type: 'tool-input-end',
          id: 'ws_stream_1',
        },
        {
          type: 'tool-call',
          toolCallId: 'ws_stream_1',
          toolName: 'search',
          input: '{}',
          providerExecuted: true,
          providerMetadata: {
            meta: {
              openResponsesExtension: {
                id: 'meta.web_search',
                itemId: 'ws_stream_1',
              },
            },
          },
        },
        {
          type: 'tool-result',
          toolCallId: 'ws_stream_1',
          toolName: 'search',
          result: {
            action: {
              type: 'search',
              query: 'latest Node.js release',
            },
            sources: [{ type: 'url', url: 'https://nodejs.org/en' }],
          },
          providerMetadata: {
            meta: {
              openResponsesExtension: {
                id: 'meta.web_search',
                itemId: 'ws_stream_1',
              },
            },
          },
        },
        {
          type: 'source',
          sourceType: 'url',
          id: expect.any(String),
          url: 'https://nodejs.org/en',
          providerMetadata: {
            meta: {
              openResponsesExtension: {
                id: 'meta.web_search',
                itemId: 'ws_stream_1',
              },
            },
          },
        },
      ]);
      expect(parts.at(-1)).toMatchObject({
        type: 'finish',
        finishReason: { unified: 'stop', raw: undefined },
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
            Authorization: 'Bearer test-api-key',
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
