import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createQuiverAI } from '@ai-sdk/quiverai';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { streamText, StreamProviderError } from 'ai';
import { expect, it } from 'vitest';

const URL = 'https://api.quiver.ai/v1/responses';
const server = createTestServer({ [URL]: {} });

it.each(['response.failed', 'error'])(
  'preserves retry metadata for streamed %s events',
  async type => {
    const error = {
      code: 'service_unavailable',
      message: 'Try again later.',
      status_code: 503,
    };
    const event =
      type === 'response.failed'
        ? {
            type,
            sequence_number: 0,
            response: {
              id: 'resp_1',
              object: 'response',
              created_at: 1_700_000_000,
              model: 'arrow-2',
              status: 'failed',
              output: [],
              error,
            },
          }
        : { type, sequence_number: 0, error };
    server.urls[URL].response = {
      type: 'stream-chunks',
      chunks: [`data: ${JSON.stringify(event)}\n\n`, 'data: [DONE]\n\n'],
    };
    const result = streamText({
      model: createQuiverAI({ apiKey: 'test-api-key' })('arrow-2'),
      prompt: 'Create an icon.',
      maxRetries: 0,
      onError() {},
    });
    const parts = await convertReadableStreamToArray(result.fullStream);
    const failure = parts.find(part => part.type === 'error');
    expect(failure?.error).toBeInstanceOf(StreamProviderError);
    expect(failure?.error).toMatchObject({
      message: error.message,
      code: error.code,
      statusCode: 503,
      isRetryable: true,
    });
  },
);
