import { describe, expect, it } from 'vitest';
import {
  openaiResponsesChunkSchema,
  openaiResponsesResponseSchema,
} from '../responses/openai-responses-api';
import { mapWebSearchResult } from '../responses/openai-responses-language-model';
import { prepareResponsesTools } from '../responses/openai-responses-prepare-tools';
import { webSearch, webSearchArgsSchema } from './web-search';

describe('openai webSearch image results (#26547)', () => {
  it('validates searchContentTypes and imageSettings in webSearchArgsSchema', async () => {
    const parsed = await webSearchArgsSchema().validate!({
      searchContentTypes: ['image', 'text'],
      imageSettings: { maxResults: 3 },
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.value).toEqual({
        searchContentTypes: ['image', 'text'],
        imageSettings: { maxResults: 3 },
      });
    }
  });

  it('forwards search_content_types and image_settings in prepareResponsesTools', async () => {
    const { tools } = await prepareResponsesTools({
      tools: [
        webSearch({
          searchContentTypes: ['image', 'text'],
          imageSettings: { maxResults: 3 },
        }),
      ],
    });

    expect(tools).toEqual([
      {
        type: 'web_search',
        filters: undefined,
        external_web_access: undefined,
        search_context_size: undefined,
        search_content_types: ['image', 'text'],
        image_settings: { max_results: 3 },
        user_location: undefined,
      },
    ]);
  });

  it('preserves web_search_call.results in response and chunk schemas and maps image_result items', async () => {
    const rawItem = {
      type: 'web_search_call' as const,
      id: 'ws_123',
      status: 'completed' as const,
      action: {
        type: 'search' as const,
        query: 'golden retriever',
      },
      results: [
        {
          type: 'image_result',
          image_url: 'https://example.com/dog.jpg',
          thumbnail_url: 'https://example.com/dog-thumb.jpg',
          source_website_url: 'https://example.com/dogs',
          caption: 'A golden retriever',
        },
      ],
    };

    const parsedChunk = await openaiResponsesChunkSchema().validate!({
      type: 'response.output_item.done',
      output_index: 0,
      item: rawItem,
    });
    expect(parsedChunk.success).toBe(true);

    const parsedResponse = await openaiResponsesResponseSchema().validate!({
      id: 'resp_1',
      created_at: 123,
      model: 'gpt-4o',
      output: [rawItem],
      usage: {
        input_tokens: 1,
        output_tokens: 1,
      },
    });
    expect(parsedResponse.success).toBe(true);

    const mapped = mapWebSearchResult({
      action: rawItem.action,
      results: rawItem.results,
      status: rawItem.status,
    });

    expect(mapped).toEqual({
      result: {
        action: {
          type: 'search',
          query: 'golden retriever',
        },
        results: [
          {
            type: 'image_result',
            imageUrl: 'https://example.com/dog.jpg',
            thumbnailUrl: 'https://example.com/dog-thumb.jpg',
            sourceWebsiteUrl: 'https://example.com/dogs',
            caption: 'A golden retriever',
          },
        ],
      },
    });
  });
});
