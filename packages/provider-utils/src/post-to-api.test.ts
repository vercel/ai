import { APICallError } from '@ai-sdk/provider';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v4';
import { postJsonToApi } from './post-to-api';
import { LARGE_JSON_BODY_THRESHOLD } from './serialize-json-body';
import {
  createJsonResponseHandler,
  createStatusCodeErrorResponseHandler,
} from './response-handler';

describe('postJsonToApi', () => {
  it('should mark socket errors while reading successful response bodies as retryable', async () => {
    const socketError = Object.assign(new Error('other side closed'), {
      code: 'UND_ERR_SOCKET',
    });
    const terminatedError = new TypeError('terminated') as TypeError & {
      cause?: unknown;
    };
    terminatedError.cause = socketError;
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"value":'));
            controller.error(terminatedError);
          },
        }),
        {
          status: 200,
          headers: { 'x-request-id': 'request-id' },
        },
      ),
    );

    let observedError: unknown;
    try {
      await postJsonToApi({
        url: 'https://api.example.com/v1/generate',
        body: { prompt: 'test' },
        successfulResponseHandler: createJsonResponseHandler(
          z.object({ value: z.string() }),
        ),
        failedResponseHandler: createStatusCodeErrorResponseHandler(),
        fetch,
      });
    } catch (error) {
      observedError = error;
    }

    expect(APICallError.isInstance(observedError)).toBe(true);
    expect(observedError).toMatchObject({
      message: 'Failed to process successful response',
      cause: terminatedError,
      statusCode: 200,
      responseHeaders: { 'x-request-id': 'request-id' },
      isRetryable: true,
    });
  });

  describe('request body', () => {
    async function send(body: unknown) {
      const fetch = vi
        .fn()
        .mockResolvedValue(new Response('{"value":"ok"}', { status: 200 }));
      await postJsonToApi({
        url: 'https://api.example.com/v1/generate',
        body,
        successfulResponseHandler: createJsonResponseHandler(
          z.object({ value: z.string() }),
        ),
        failedResponseHandler: createStatusCodeErrorResponseHandler(),
        fetch,
      });
      return (fetch.mock.calls[0][1] as RequestInit).body;
    }

    it('sends the JSON.stringify string for normal bodies', async () => {
      const body = { prompt: 'test', values: [1, 'two', null] };
      const sent = await send(body);
      expect(typeof sent).toBe('string');
      expect(sent).toBe(JSON.stringify(body));
    });

    it('sends UTF-8 bytes for bodies over the size threshold', async () => {
      const body = {
        prompt: 'café 😀',
        data: 'A'.repeat(LARGE_JSON_BODY_THRESHOLD),
      };
      const sent = await send(body);
      expect(sent).toBeInstanceOf(Uint8Array);
      expect(
        new TextDecoder().decode(sent as Uint8Array) === JSON.stringify(body),
      ).toBe(true);
    });

    it('reports the body values on errors for large bodies', async () => {
      const body = { data: 'A'.repeat(LARGE_JSON_BODY_THRESHOLD) };
      const fetch = vi
        .fn()
        .mockResolvedValue(new Response('bad request', { status: 400 }));
      const error = await postJsonToApi({
        url: 'https://api.example.com/v1/generate',
        body,
        successfulResponseHandler: createJsonResponseHandler(
          z.object({ value: z.string() }),
        ),
        failedResponseHandler: createStatusCodeErrorResponseHandler(),
        fetch,
      }).catch(error => error);
      expect(APICallError.isInstance(error)).toBe(true);
      expect((error as APICallError).requestBodyValues).toBe(body);
    });
  });
});
