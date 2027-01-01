import { APICallError, EmptyResponseBodyError } from '@ai-sdk/provider';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it, vi } from 'vitest';
import { InvalidArgumentError } from '../error/invalid-argument-error';
import type { UIMessageChunk } from '../ui-message-stream/ui-message-chunks';
import {
  HttpChatTransport,
  type HttpChatTransportInitOptions,
} from './http-chat-transport';
import type { UIMessage } from './ui-messages';

class MockHttpChatTransport extends HttpChatTransport<UIMessage> {
  constructor(options: HttpChatTransportInitOptions<UIMessage> = {}) {
    super(options);
  }
  protected processResponseStream(): ReadableStream<UIMessageChunk> {
    return new ReadableStream();
  }
}

const server = createTestServer({
  'http://localhost/api/chat': {},
});

describe('HttpChatTransport', () => {
  describe('body', () => {
    it('should include the body in the request by default', async () => {
      server.urls['http://localhost/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [],
      };

      const transport = new MockHttpChatTransport({
        api: 'http://localhost/api/chat',
        body: { someData: true },
      });

      await transport.sendMessages({
        chatId: 'c123',
        messageId: 'm123',
        trigger: 'submit-message',
        messages: [
          {
            id: 'm123',
            role: 'user',
            parts: [{ text: 'Hello, world!', type: 'text' }],
          },
        ],
        abortSignal: new AbortController().signal,
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "id": "c123",
          "messageId": "m123",
          "messages": [
            {
              "id": "m123",
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "someData": true,
          "trigger": "submit-message",
        }
      `);
    });

    it('should include the body in the request when a function is provided', async () => {
      server.urls['http://localhost/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [],
      };

      const transport = new MockHttpChatTransport({
        api: 'http://localhost/api/chat',
        body: () => ({ someData: true }),
      });

      await transport.sendMessages({
        chatId: 'c123',
        messageId: 'm123',
        trigger: 'submit-message',
        messages: [
          {
            id: 'm123',
            role: 'user',
            parts: [{ text: 'Hello, world!', type: 'text' }],
          },
        ],
        abortSignal: new AbortController().signal,
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "id": "c123",
          "messageId": "m123",
          "messages": [
            {
              "id": "m123",
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "someData": true,
          "trigger": "submit-message",
        }
      `);
    });
  });

  describe('headers', () => {
    it('should include headers in the request by default', async () => {
      server.urls['http://localhost/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [],
      };

      const transport = new MockHttpChatTransport({
        api: 'http://localhost/api/chat',
        headers: { 'X-Test-Header': 'test-value' },
      });

      await transport.sendMessages({
        chatId: 'c123',
        messageId: 'm123',
        trigger: 'submit-message',
        messages: [
          {
            id: 'm123',
            role: 'user',
            parts: [{ text: 'Hello, world!', type: 'text' }],
          },
        ],
        abortSignal: new AbortController().signal,
      });

      expect(server.calls[0].requestHeaders['x-test-header']).toBe(
        'test-value',
      );
    });

    it('should include headers in the request when a function is provided', async () => {
      server.urls['http://localhost/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [],
      };

      const transport = new MockHttpChatTransport({
        api: 'http://localhost/api/chat',
        headers: () => ({ 'X-Test-Header': 'test-value-fn' }),
      });

      await transport.sendMessages({
        chatId: 'c123',
        messageId: 'm123',
        trigger: 'submit-message',
        messages: [
          {
            id: 'm123',
            role: 'user',
            parts: [{ text: 'Hello, world!', type: 'text' }],
          },
        ],
        abortSignal: new AbortController().signal,
      });

      expect(server.calls[0].requestHeaders['x-test-header']).toBe(
        'test-value-fn',
      );
    });

    it.each([
      {
        name: 'constructor headers',
        createTransport: () =>
          new MockHttpChatTransport({
            api: 'http://localhost/api/chat',
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
            },
          }),
        requestHeaders: undefined,
      },
      {
        name: 'per-request headers',
        createTransport: () =>
          new MockHttpChatTransport({
            api: 'http://localhost/api/chat',
          }),
        requestHeaders: {
          'Content-Type': 'application/json; charset=utf-8',
        },
      },
      {
        name: 'prepared request headers',
        createTransport: () =>
          new MockHttpChatTransport({
            api: 'http://localhost/api/chat',
            prepareSendMessagesRequest: () => ({
              body: {},
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
              },
            }),
          }),
        requestHeaders: undefined,
      },
    ])('should use custom content type from $name once', async testCase => {
      server.urls['http://localhost/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [],
      };

      await testCase.createTransport().sendMessages({
        chatId: 'c123',
        messageId: 'm123',
        trigger: 'submit-message',
        messages: [],
        abortSignal: new AbortController().signal,
        headers: testCase.requestHeaders,
      });

      expect(server.calls[0].requestHeaders['content-type']).toBe(
        'application/json; charset=utf-8',
      );
    });
  });

  describe('error response', () => {
    it('should throw APICallError when sending messages returns a non-OK response', async () => {
      const transport = new MockHttpChatTransport({
        fetch: async () => new Response(null, { status: 502 }),
      });

      const error = await transport
        .sendMessages({
          chatId: 'c123',
          messageId: 'm123',
          trigger: 'submit-message',
          messages: [],
          abortSignal: new AbortController().signal,
        })
        .catch(error => error);

      expect(APICallError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        name: 'AI_APICallError',
        message: 'Failed to fetch the chat response.',
        url: '/api/chat',
        requestBodyValues: undefined,
        statusCode: 502,
        responseBody: '',
        isRetryable: true,
      });
    });

    it('should throw EmptyResponseBodyError when sending messages returns no body', async () => {
      const transport = new MockHttpChatTransport({
        fetch: async () => new Response(null),
      });

      const error = await transport
        .sendMessages({
          chatId: 'c123',
          messageId: 'm123',
          trigger: 'submit-message',
          messages: [],
          abortSignal: new AbortController().signal,
        })
        .catch(error => error);

      expect(EmptyResponseBodyError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        name: 'AI_EmptyResponseBodyError',
        message: 'The response body is empty.',
      });
    });
  });

  describe('reconnectToStream', () => {
    it.each([
      { chatId: 'a/b', encodedId: 'a%2Fb' },
      { chatId: '../other-route', encodedId: '..%2Fother-route' },
      {
        chatId: 'a?mode=other#fragment',
        encodedId: 'a%3Fmode%3Dother%23fragment',
      },
      {
        chatId: 'a b/日本語',
        encodedId: 'a%20b%2F%E6%97%A5%E6%9C%AC%E8%AA%9E',
      },
      { chatId: '%2F', encodedId: '%252F' },
      { chatId: 'a\\b', encodedId: 'a%5Cb' },
    ])(
      'encodes chat ID $chatId as one path segment',
      async ({ chatId, encodedId }) => {
        const fetch = vi.fn(async () => new Response(null, { status: 204 }));
        const transport = new MockHttpChatTransport({
          api: '/api/chat?mode=demo#section',
          fetch,
        });

        await transport.reconnectToStream({ chatId });

        expect(fetch).toHaveBeenCalledWith(
          `/api/chat/${encodedId}/stream?mode=demo#section`,
          expect.objectContaining({ method: 'GET' }),
        );
      },
    );

    it('keeps a leading slash in a chat ID from changing the origin with an empty API', async () => {
      const fetch = vi.fn(async () => new Response(null, { status: 204 }));
      const transport = new MockHttpChatTransport({ api: '', fetch });

      await transport.reconnectToStream({ chatId: '/other.example/chat' });

      expect(fetch).toHaveBeenCalledWith(
        '/%2Fother.example%2Fchat/stream',
        expect.anything(),
      );
    });

    it.each(['.', '..'])(
      'rejects the dot-segment chat ID %s before fetching',
      async chatId => {
        const fetch = vi.fn();
        const transport = new MockHttpChatTransport({ fetch });

        await expect(
          transport.reconnectToStream({ chatId }),
        ).rejects.toBeInstanceOf(InvalidArgumentError);
        expect(fetch).not.toHaveBeenCalled();
      },
    );

    it.each(['a/b?c#d', '..'])(
      'preserves a prepared reconnect URL and passes the original ID %s to the callback',
      async chatId => {
        const fetch = vi.fn(async () => new Response(null, { status: 204 }));
        const api = '/custom-stream?token=a%2Fb';
        const prepareReconnectToStreamRequest = vi.fn(() => ({ api }));
        const transport = new MockHttpChatTransport({
          fetch,
          prepareReconnectToStreamRequest,
        });

        await transport.reconnectToStream({ chatId });

        expect(prepareReconnectToStreamRequest).toHaveBeenCalledWith(
          expect.objectContaining({ id: chatId }),
        );
        expect(fetch).toHaveBeenCalledWith(api, expect.anything());
      },
    );

    it.each([
      {
        api: '/api/chat?mode=demo',
        expectedApi: '/api/chat/c123/stream?mode=demo',
      },
      {
        api: 'https://example.com/api/chat?mode=demo&locale=en',
        expectedApi:
          'https://example.com/api/chat/c123/stream?mode=demo&locale=en',
      },
      {
        api: '/api/chat?mode=a%2Fb',
        expectedApi: '/api/chat/c123/stream?mode=a%2Fb',
      },
      {
        api: '/api/chat?mode=demo#section',
        expectedApi: '/api/chat/c123/stream?mode=demo#section',
      },
      {
        api: '/api/chat#section',
        expectedApi: '/api/chat/c123/stream#section',
      },
      {
        api: '/api/chat/',
        expectedApi: '/api/chat/c123/stream',
      },
      {
        api: '/api/chat/?mode=demo#section',
        expectedApi: '/api/chat/c123/stream?mode=demo#section',
      },
    ])(
      'should append the reconnect path to $api without duplicate slashes',
      async ({ api, expectedApi }) => {
        let receivedApi: RequestInfo | URL | undefined;
        const transport = new MockHttpChatTransport({
          api,
          fetch: async input => {
            receivedApi = input;
            return new Response(null, { status: 204 });
          },
        });

        await transport.reconnectToStream({
          chatId: 'c123',
        });

        expect(receivedApi).toBe(expectedApi);
      },
    );

    it('should pass the abort signal to fetch', async () => {
      const abortController = new AbortController();
      let receivedAbortSignal: AbortSignal | null | undefined;

      const transport = new MockHttpChatTransport({
        api: 'http://localhost/api/chat',
        fetch: async (_input, init) => {
          receivedAbortSignal = init?.signal;
          return new Response(null, { status: 204 });
        },
      });

      await transport.reconnectToStream({
        chatId: 'c123',
        abortSignal: abortController.signal,
      });

      expect(receivedAbortSignal).toBe(abortController.signal);
    });

    it('should throw APICallError for a non-OK response', async () => {
      const transport = new MockHttpChatTransport({
        fetch: async () =>
          new Response('Reconnect failed', {
            status: 409,
          }),
      });

      const error = await transport
        .reconnectToStream({
          chatId: 'c123',
          abortSignal: new AbortController().signal,
        })
        .catch(error => error);

      expect(APICallError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        name: 'AI_APICallError',
        message: 'Reconnect failed',
        url: '/api/chat/c123/stream',
        requestBodyValues: undefined,
        statusCode: 409,
        responseBody: 'Reconnect failed',
        isRetryable: true,
      });
    });

    it('should throw EmptyResponseBodyError when reconnecting returns no body', async () => {
      const transport = new MockHttpChatTransport({
        fetch: async () => new Response(null),
      });

      const error = await transport
        .reconnectToStream({
          chatId: 'c123',
          abortSignal: new AbortController().signal,
        })
        .catch(error => error);

      expect(EmptyResponseBodyError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        name: 'AI_EmptyResponseBodyError',
        message: 'The response body is empty.',
      });
    });
  });

  describe('experimental_steerMessage', () => {
    const message: UIMessage = {
      id: 'm456',
      role: 'user',
      parts: [{ type: 'text', text: 'I meant Paris, Texas.' }],
    };

    it('should post the message to the steer endpoint with the chat body and headers', async () => {
      const fetch = vi.fn<typeof globalThis.fetch>(
        async () => new Response(JSON.stringify({ type: 'delivered' })),
      );
      const transport = new MockHttpChatTransport({
        api: '/api/chat?region=eu',
        body: { sessionId: 's1' },
        headers: { authorization: 'Bearer token' },
        credentials: 'include',
        fetch,
      });

      const outcome = await transport.experimental_steerMessage({
        chatId: 'c123',
        message,
        body: { extra: true },
        headers: { 'x-request': '1' },
      });

      expect(outcome).toEqual({ type: 'delivered' });
      expect(fetch).toHaveBeenCalledTimes(1);

      const [url, init] = fetch.mock.calls[0];
      expect(url).toBe('/api/chat/steer?region=eu');
      expect(init).toMatchObject({
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer token',
          'x-request': '1',
        },
      });
      expect(JSON.parse(init?.body as string)).toMatchInlineSnapshot(`
        {
          "extra": true,
          "id": "c123",
          "message": {
            "id": "m456",
            "parts": [
              {
                "text": "I meant Paris, Texas.",
                "type": "text",
              },
            ],
            "role": "user",
          },
          "sessionId": "s1",
        }
      `);
    });

    it('should report every outcome other than delivered as not delivered', async () => {
      const responses = [
        { type: 'not-delivered', reason: 'finished' },
        { type: 'unknown' },
        null,
      ];

      for (const body of responses) {
        const transport = new MockHttpChatTransport({
          fetch: async () => new Response(JSON.stringify(body)),
        });

        expect(
          await transport.experimental_steerMessage({
            chatId: 'c123',
            message,
          }),
        ).toEqual({ type: 'not-delivered' });
      }
    });

    it('should throw APICallError for a non-OK response', async () => {
      const transport = new MockHttpChatTransport({
        fetch: async () => new Response('Unauthorized', { status: 401 }),
      });

      const error = await transport
        .experimental_steerMessage({ chatId: 'c123', message })
        .catch(error => error);

      expect(APICallError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        message: 'Unauthorized',
        url: '/api/chat/steer',
        statusCode: 401,
      });
    });

    it('should send interrupt in the body', async () => {
      const fetch = vi.fn<typeof globalThis.fetch>(
        async () => new Response(JSON.stringify({ type: 'delivered' })),
      );
      const transport = new MockHttpChatTransport({ fetch });

      await transport.experimental_steerMessage({
        chatId: 'c123',
        message,
        interrupt: true,
      });

      expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toMatchObject({
        id: 'c123',
        message: { id: 'm456' },
        interrupt: true,
      });
    });
  });

  describe('experimental_removeSteeringMessage', () => {
    it('should post the message id to the remove endpoint with the chat body and headers', async () => {
      const fetch = vi.fn<typeof globalThis.fetch>(
        async () => new Response(JSON.stringify({ removed: true })),
      );
      const transport = new MockHttpChatTransport({
        api: '/api/chat?region=eu',
        body: { sessionId: 's1' },
        headers: { authorization: 'Bearer token' },
        credentials: 'include',
        fetch,
      });

      await transport.experimental_removeSteeringMessage({
        chatId: 'c123',
        messageId: 'm456',
        headers: { 'x-request': '1' },
      });

      const [url, init] = fetch.mock.calls[0];
      expect(url).toBe('/api/chat/steer/remove?region=eu');
      expect(init).toMatchObject({
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer token',
          'x-request': '1',
        },
      });
      expect(JSON.parse(init?.body as string)).toEqual({
        sessionId: 's1',
        id: 'c123',
        messageId: 'm456',
      });
    });

    it('should throw APICallError for a non-OK response', async () => {
      const transport = new MockHttpChatTransport({
        fetch: async () => new Response('Not found', { status: 404 }),
      });

      const error = await transport
        .experimental_removeSteeringMessage({
          chatId: 'c123',
          messageId: 'm456',
        })
        .catch(error => error);

      expect(APICallError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        url: '/api/chat/steer/remove',
        statusCode: 404,
      });
    });
  });
});
