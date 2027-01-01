import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { createCohere } from '../cohere-provider';
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import type { CohereRerankingModelOptions } from './cohere-reranking-model-options';

const provider = createCohere({ apiKey: 'test-api-key' });
const model = provider.rerankingModel('rerank-english-v3.0');

describe('doRerank', () => {
  const server = createTestServer({
    'https://api.cohere.com/v2/rerank': {},
  });

  function prepareJsonFixtureResponse(filename: string) {
    server.urls['https://api.cohere.com/v2/rerank'].response = {
      type: 'json-value',
      body: JSON.parse(
        fs.readFileSync(`src/reranking/__fixtures__/${filename}.json`, 'utf8'),
      ),
    };
  }

  describe('json documents', () => {
    let result: Awaited<ReturnType<typeof model.doRerank>>;

    beforeEach(async () => {
      prepareJsonFixtureResponse('cohere-reranking.1');

      result = await model.doRerank({
        documents: {
          type: 'object',
          values: [
            { example: 'sunny day at the beach' },
            { example: 'rainy day in the city' },
          ],
        },
        query: 'rainy day',
        topN: 2,
        providerOptions: {
          cohere: {
            maxTokensPerDoc: 1000,
            priority: 1,
          } satisfies CohereRerankingModelOptions,
        },
      });
    });

    it('should send request with stringified json documents', async () => {
      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "documents": [
            "{"example":"sunny day at the beach"}",
            "{"example":"rainy day in the city"}",
          ],
          "max_tokens_per_doc": 1000,
          "model": "rerank-english-v3.0",
          "priority": 1,
          "query": "rainy day",
          "top_n": 2,
        }
      `);
    });

    it('should send request with the correct headers', async () => {
      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "authorization": "Bearer test-api-key",
          "content-type": "application/json",
        }
      `);
    });

    it('should return result with warnings', async () => {
      expect(result.warnings).toMatchInlineSnapshot(`
        [
          {
            "details": "Object documents are converted to strings.",
            "feature": "object documents",
            "type": "compatibility",
          },
        ]
      `);
    });

    it('should return result with the correct ranking', async () => {
      expect(result.ranking).toMatchInlineSnapshot(`
        [
          {
            "index": 1,
            "relevanceScore": 0.10183054,
          },
          {
            "index": 0,
            "relevanceScore": 0.03762639,
          },
        ]
      `);
    });

    it('should return the billed units in provider metadata', async () => {
      expect(result.providerMetadata).toEqual({
        cohere: { billedUnits: { searchUnits: 1 } },
      });
    });

    it('should return result with the correct response', async () => {
      expect(result.response).toMatchInlineSnapshot(`
        {
          "body": {
            "id": "b44fe75b-e3d3-489a-b61e-1a1aede3ef72",
            "meta": {
              "api_version": {
                "version": "2",
              },
              "billed_units": {
                "search_units": 1,
              },
            },
            "results": [
              {
                "index": 1,
                "relevance_score": 0.10183054,
              },
              {
                "index": 0,
                "relevance_score": 0.03762639,
              },
            ],
          },
          "headers": {
            "content-length": "212",
            "content-type": "application/json",
          },
          "id": "b44fe75b-e3d3-489a-b61e-1a1aede3ef72",
        }
      `);
    });
  });

  describe('text documents', () => {
    let result: Awaited<ReturnType<typeof model.doRerank>>;

    beforeEach(async () => {
      prepareJsonFixtureResponse('cohere-reranking.1');

      result = await model.doRerank({
        documents: {
          type: 'text',
          values: ['sunny day at the beach', 'rainy day in the city'],
        },
        query: 'rainy day',
        topN: 2,
        providerOptions: {
          cohere: {
            maxTokensPerDoc: 1000,
            priority: 1,
          } satisfies CohereRerankingModelOptions,
        },
      });
    });

    it('should send request with text documents', async () => {
      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "documents": [
            "sunny day at the beach",
            "rainy day in the city",
          ],
          "max_tokens_per_doc": 1000,
          "model": "rerank-english-v3.0",
          "priority": 1,
          "query": "rainy day",
          "top_n": 2,
        }
      `);
    });

    it('should send request with the correct headers', async () => {
      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "authorization": "Bearer test-api-key",
          "content-type": "application/json",
        }
      `);
    });

    it('should return result without warnings', async () => {
      expect(result.warnings).toMatchInlineSnapshot(`[]`);
    });

    it('should return result with the correct ranking', async () => {
      expect(result.ranking).toMatchInlineSnapshot(`
        [
          {
            "index": 1,
            "relevanceScore": 0.10183054,
          },
          {
            "index": 0,
            "relevanceScore": 0.03762639,
          },
        ]
      `);
    });

    it('should return the billed units in provider metadata', async () => {
      expect(result.providerMetadata).toEqual({
        cohere: { billedUnits: { searchUnits: 1 } },
      });
    });

    it('should return result with the correct response', async () => {
      expect(result.response).toMatchInlineSnapshot(`
        {
          "body": {
            "id": "b44fe75b-e3d3-489a-b61e-1a1aede3ef72",
            "meta": {
              "api_version": {
                "version": "2",
              },
              "billed_units": {
                "search_units": 1,
              },
            },
            "results": [
              {
                "index": 1,
                "relevance_score": 0.10183054,
              },
              {
                "index": 0,
                "relevance_score": 0.03762639,
              },
            ],
          },
          "headers": {
            "content-length": "212",
            "content-type": "application/json",
          },
          "id": "b44fe75b-e3d3-489a-b61e-1a1aede3ef72",
        }
      `);
    });
  });

  describe('relevant spans', () => {
    const documents = {
      type: 'text' as const,
      values: [
        'Carson City is the capital city of the American state of Nevada.',
        'The Commonwealth of the Northern Mariana Islands is a group of islands in the Pacific Ocean. Its capital is Saipan.',
        'Capitalization or capitalisation in English grammar is the use of a capital letter at the start of a word. English usage varies from capitalization in other languages.',
        'Washington, D.C. (also known as simply Washington or D.C., and officially as the District of Columbia) is the capital of the United States. It is a federal district.',
        'Capital gains are profits from the sale of an asset such as stocks or real estate. In the United States, long-term capital gains are taxed at lower rates than ordinary income.',
      ],
    };
    const spansModel = provider.rerankingModel('rerank-v5.0-pro');

    it('should send the relevant spans settings', async () => {
      prepareJsonFixtureResponse('cohere-reranking-relevant-spans.1');

      await spansModel.doRerank({
        documents,
        query: 'What is the capital of the United States?',
        topN: 3,
        providerOptions: {
          cohere: {
            relevantSpans: { threshold: 0.1, maxSpans: 3 },
          } satisfies CohereRerankingModelOptions,
        },
      });

      expect((await server.calls[0].requestBodyJson).relevant_spans)
        .toMatchInlineSnapshot(`
          {
            "max_spans": 3,
            "mode": "enabled",
            "threshold": 0.1,
          }
        `);
    });

    it('should enable relevant spans with the default settings for an empty object', async () => {
      prepareJsonFixtureResponse('cohere-reranking-relevant-spans.1');

      await spansModel.doRerank({
        documents,
        query: 'What is the capital of the United States?',
        topN: 3,
        providerOptions: {
          cohere: {
            relevantSpans: {},
          } satisfies CohereRerankingModelOptions,
        },
      });

      expect(
        (await server.calls[0].requestBodyJson).relevant_spans,
      ).toStrictEqual({ mode: 'enabled' });
    });

    it('should not send relevant spans settings by default', async () => {
      prepareJsonFixtureResponse('cohere-reranking.1');

      const result = await spansModel.doRerank({
        documents,
        query: 'What is the capital of the United States?',
        topN: 3,
      });

      expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
        'relevant_spans',
      );
      expect(result.providerMetadata).toEqual({
        cohere: { billedUnits: { searchUnits: 1 } },
      });
    });

    it('should return the relevant spans in the order of the ranking', async () => {
      prepareJsonFixtureResponse('cohere-reranking-relevant-spans.1');

      const result = await spansModel.doRerank({
        documents,
        query: 'What is the capital of the United States?',
        topN: 3,
        providerOptions: {
          cohere: {
            relevantSpans: { threshold: 0.1, maxSpans: 3 },
          } satisfies CohereRerankingModelOptions,
        },
      });

      expect(result.ranking).toMatchInlineSnapshot(`
        [
          {
            "index": 3,
            "relevanceScore": 0.85431355,
          },
          {
            "index": 0,
            "relevanceScore": 0.08602107,
          },
          {
            "index": 4,
            "relevanceScore": 0.04298833,
          },
        ]
      `);
      expect(result.providerMetadata).toMatchInlineSnapshot(`
        {
          "cohere": {
            "billedUnits": {
              "inputTokens": 184,
            },
            "relevantSpans": [
              {
                "index": 3,
                "spans": [
                  {
                    "end": 139,
                    "score": 0.9983893,
                    "start": 0,
                  },
                  {
                    "end": 165,
                    "score": 0.35565758,
                    "start": 139,
                  },
                ],
              },
              {
                "index": 0,
                "spans": [
                  {
                    "end": 64,
                    "score": 0.29988983,
                    "start": 0,
                  },
                ],
              },
              {
                "index": 4,
                "spans": [],
              },
            ],
          },
        }
      `);
    });
  });

  describe('response without meta', () => {
    it('should return result with the correct ranking', async () => {
      server.urls['https://api.cohere.com/v2/rerank'].response = {
        type: 'json-value',
        body: {
          id: 'b44fe75b-e3d3-489a-b61e-1a1aede3ef72',
          results: [
            { index: 1, relevance_score: 0.10183054 },
            { index: 0, relevance_score: 0.03762639 },
          ],
        },
      };

      const result = await model.doRerank({
        documents: {
          type: 'text',
          values: ['sunny day at the beach', 'rainy day in the city'],
        },
        query: 'rainy day',
        topN: 2,
      });

      expect(result.ranking).toMatchInlineSnapshot(`
        [
          {
            "index": 1,
            "relevanceScore": 0.10183054,
          },
          {
            "index": 0,
            "relevanceScore": 0.03762639,
          },
        ]
      `);
      expect(result.providerMetadata).toBeUndefined();
    });

    it('omits billed-unit metadata when Cohere reports no units', async () => {
      server.urls['https://api.cohere.com/v2/rerank'].response = {
        type: 'json-value',
        body: {
          id: 'missing-billed-units',
          results: [],
          meta: { billed_units: {} },
        },
      };

      const result = await model.doRerank({
        documents: { type: 'text', values: [] },
        query: 'rainy day',
        topN: 0,
      });

      expect(result.providerMetadata).toBeUndefined();
    });

    it('preserves zero billed units', async () => {
      server.urls['https://api.cohere.com/v2/rerank'].response = {
        type: 'json-value',
        body: {
          id: 'zero-billed-units',
          results: [],
          meta: { billed_units: { search_units: 0 } },
        },
      };

      const result = await model.doRerank({
        documents: { type: 'text', values: [] },
        query: 'rainy day',
        topN: 0,
      });

      expect(result.providerMetadata).toEqual({
        cohere: { billedUnits: { searchUnits: 0 } },
      });
    });
  });
});
