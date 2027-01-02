import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  createTestServer,
  TestResponseController,
} from '@ai-sdk/test-server/with-vitest';
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v4';
import { experimental_useObject } from './index';
import { useObject } from './use-object';

const server = createTestServer({
  '/api/use-object': {},
});

describe('text stream', () => {
  let onErrorResult: Error | undefined;
  let onFinishCalls: Array<{
    object: { content: string } | undefined;
    error: Error | undefined;
  }> = [];

  const TestComponent = ({
    headers,
    credentials,
    onFinish,
  }: {
    headers?: Record<string, string> | Headers;
    credentials?: RequestCredentials;
    onFinish?: (event: {
      object: { content: string } | undefined;
      error: Error | undefined;
    }) => Promise<void> | void;
  }) => {
    const { object, error, submit, isLoading, stop, clear } = useObject({
      api: '/api/use-object',
      schema: z.object({ content: z.string() }),
      onError(error) {
        onErrorResult = error;
      },
      onFinish(event) {
        onFinishCalls.push(event);
        return onFinish?.(event);
      },
      headers,
      credentials,
    });

    return (
      <div>
        <div data-testid="loading">{isLoading.toString()}</div>
        <div data-testid="object">{JSON.stringify(object)}</div>
        <div data-testid="error">{error?.toString()}</div>
        <button
          data-testid="submit-button"
          onClick={() => submit('test-input')}
        >
          Generate
        </button>
        <button data-testid="stop-button" onClick={stop}>
          Stop
        </button>
        <button data-testid="clear-button" onClick={clear}>
          Clear
        </button>
      </div>
    );
  };

  beforeEach(() => {
    onErrorResult = undefined;
    onFinishCalls = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    onErrorResult = undefined;
    onFinishCalls = [];
  });

  describe('basic component', () => {
    beforeEach(() => {
      render(<TestComponent />);
    });

    describe("when the API returns 'Hello, world!'", () => {
      beforeEach(async () => {
        server.urls['/api/use-object'].response = {
          type: 'stream-chunks',
          chunks: ['{ ', '"content": "Hello, ', 'world', '!"'],
        };
        await userEvent.click(screen.getByTestId('submit-button'));
      });

      it('should render stream', async () => {
        await screen.findByTestId('object');
        expect(screen.getByTestId('object')).toHaveTextContent(
          JSON.stringify({ content: 'Hello, world!' }),
        );
      });

      it("should send 'test' to the API", async () => {
        expect(await server.calls[0].requestBodyJson).toBe('test-input');
      });

      it('should not have an error', async () => {
        await screen.findByTestId('error');
        expect(screen.getByTestId('error')).toBeEmptyDOMElement();
        expect(onErrorResult).toBeUndefined();
      });
    });

    describe('isLoading', () => {
      it('should be true while loading', async () => {
        const controller = new TestResponseController();
        server.urls['/api/use-object'].response = {
          type: 'controlled-stream',
          controller,
        };

        controller.write('{"content": ');
        await userEvent.click(screen.getByTestId('submit-button'));

        // wait for element "loading" to have text content "true":
        await waitFor(() => {
          expect(screen.getByTestId('loading')).toHaveTextContent('true');
        });

        controller.write('"Hello, world!"}');
        controller.close();

        // wait for element "loading" to have text content "false":
        await waitFor(() => {
          expect(screen.getByTestId('loading')).toHaveTextContent('false');
        });
      });
    });

    it('should abort the stream and not consume any more data', async () => {
      const controller = new TestResponseController();
      server.urls['/api/use-object'].response = {
        type: 'controlled-stream',
        controller,
      };

      controller.write('{"content": "h');
      await userEvent.click(screen.getByTestId('submit-button'));

      // wait for element "loading" and "object" to have text content:
      await waitFor(() => {
        expect(screen.getByTestId('loading')).toHaveTextContent('true');
      });
      await waitFor(() => {
        expect(screen.getByTestId('object')).toHaveTextContent(
          '{"content":"h"}',
        );
      });

      // click stop button:
      await userEvent.click(screen.getByTestId('stop-button'));

      // wait for element "loading" to have text content "false":
      await waitFor(() => {
        expect(screen.getByTestId('loading')).toHaveTextContent('false');
      });

      // this should not be consumed any more:
      await expect(controller.write('ello, world!"}')).rejects.toThrow();
      await expect(controller.close()).rejects.toThrow();

      // should only show start of object:
      await waitFor(() => {
        expect(screen.getByTestId('object')).toHaveTextContent(
          '{"content":"h"}',
        );
      });
    });

    it.each(['stop', 'clear'] as const)(
      'should keep the newer overlapping request active until %s is called',
      async action => {
        const firstController = new TestResponseController();
        const secondController = new TestResponseController();
        server.urls['/api/use-object'].response = [
          {
            type: 'controlled-stream',
            controller: firstController,
          },
          {
            type: 'controlled-stream',
            controller: secondController,
          },
        ];

        await userEvent.click(screen.getByTestId('submit-button'));
        await firstController.write('{"content":"first');

        await waitFor(() => {
          expect(screen.getByTestId('object')).toHaveTextContent(
            '{"content":"first"}',
          );
        });

        await userEvent.click(screen.getByTestId('submit-button'));
        await secondController.write('{"content":"second');

        await waitFor(() => {
          expect(screen.getByTestId('loading')).toHaveTextContent('true');
          expect(screen.getByTestId('object')).toHaveTextContent(
            '{"content":"second"}',
          );
        });

        await expect(
          firstController.write('-after-supersede"}'),
        ).rejects.toThrow();
        await expect(firstController.close()).rejects.toThrow();

        expect(onFinishCalls).toHaveLength(0);
        expect(screen.getByTestId('loading')).toHaveTextContent('true');

        await userEvent.click(screen.getByTestId(`${action}-button`));

        await expect(
          secondController.write('-after-cancel"}'),
        ).rejects.toThrow();
        await expect(secondController.close()).rejects.toThrow();

        await waitFor(() => {
          expect(screen.getByTestId('loading')).toHaveTextContent('false');
          if (action === 'stop') {
            expect(screen.getByTestId('object')).toHaveTextContent(
              '{"content":"second"}',
            );
          } else {
            expect(screen.getByTestId('object')).toBeEmptyDOMElement();
          }
        });
      },
    );

    it('should ignore object updates from an older overlapping request', async () => {
      const firstController = new TestResponseController();
      const secondController = new TestResponseController();
      server.urls['/api/use-object'].response = [
        {
          type: 'controlled-stream',
          controller: firstController,
        },
        {
          type: 'controlled-stream',
          controller: secondController,
        },
      ];

      await userEvent.click(screen.getByTestId('submit-button'));
      await userEvent.click(screen.getByTestId('submit-button'));

      await secondController.write('{"content":"second"}');
      await secondController.close();

      await waitFor(() => {
        expect(screen.getByTestId('object')).toHaveTextContent(
          '{"content":"second"}',
        );
      });

      await expect(
        firstController.write('{"content":"first"}'),
      ).rejects.toThrow();
      await expect(firstController.close()).rejects.toThrow();

      await waitFor(() => {
        expect(onFinishCalls).toStrictEqual([
          { object: { content: 'second' }, error: undefined },
        ]);
        expect(screen.getByTestId('object')).toHaveTextContent(
          '{"content":"second"}',
        );
      });
    });

    it('should keep the newer overlapping request active when the older request fails', async () => {
      const firstController = new TestResponseController();
      const secondController = new TestResponseController();
      server.urls['/api/use-object'].response = [
        {
          type: 'controlled-stream',
          controller: firstController,
        },
        {
          type: 'controlled-stream',
          controller: secondController,
        },
      ];

      await userEvent.click(screen.getByTestId('submit-button'));
      await firstController.write('{"content":"first');

      await userEvent.click(screen.getByTestId('submit-button'));
      await secondController.write('{"content":"second');

      await waitFor(() => {
        expect(screen.getByTestId('loading')).toHaveTextContent('true');
        expect(screen.getByTestId('object')).toHaveTextContent(
          '{"content":"second"}',
        );
      });

      await firstController.error(new Error('first request failed'));

      await waitFor(() => {
        expect(onErrorResult).toBeUndefined();
        expect(screen.getByTestId('loading')).toHaveTextContent('true');
        expect(screen.getByTestId('error')).toBeEmptyDOMElement();
      });

      await userEvent.click(screen.getByTestId('stop-button'));

      await expect(secondController.write('-after-stop"}')).rejects.toThrow();
      await expect(secondController.close()).rejects.toThrow();

      await waitFor(() => {
        expect(screen.getByTestId('loading')).toHaveTextContent('false');
        expect(screen.getByTestId('object')).toHaveTextContent(
          '{"content":"second"}',
        );
      });
    });

    it('should stop and clear the object state after a call to submit then clear', async () => {
      const controller = new TestResponseController();
      server.urls['/api/use-object'].response = {
        type: 'controlled-stream',
        controller,
      };

      controller.write('{"content": "h');
      await userEvent.click(screen.getByTestId('submit-button'));

      await waitFor(() => {
        expect(screen.getByTestId('loading')).toHaveTextContent('true');
      });
      await waitFor(() => {
        expect(screen.getByTestId('object')).toHaveTextContent(
          '{"content":"h"}',
        );
      });

      await userEvent.click(screen.getByTestId('clear-button'));

      await expect(controller.write('ello, world!"}')).rejects.toThrow();
      await expect(controller.close()).rejects.toThrow();

      await waitFor(() => {
        expect(screen.getByTestId('loading')).toHaveTextContent('false');
        expect(screen.getByTestId('error')).toBeEmptyDOMElement();
        expect(screen.getByTestId('object')).toBeEmptyDOMElement();
      });
    });

    describe('when the API returns a 404', () => {
      it('should render error', async () => {
        server.urls['/api/use-object'].response = {
          type: 'error',
          status: 404,
          body: 'Not found',
        };

        await userEvent.click(screen.getByTestId('submit-button'));

        await screen.findByTestId('error');
        expect(screen.getByTestId('error')).toHaveTextContent('Not found');
        expect(onErrorResult).toBeInstanceOf(Error);
        expect(screen.getByTestId('loading')).toHaveTextContent('false');
      });
    });

    describe('when the API returns an error with an empty body', () => {
      it('should render the fallback error message', async () => {
        server.urls['/api/use-object'].response = {
          type: 'error',
          status: 502,
          body: '',
        };

        await userEvent.click(screen.getByTestId('submit-button'));

        await waitFor(() => {
          expect(onErrorResult?.message).toBe('Failed to fetch the response.');
        });
        expect(screen.getByTestId('error')).toHaveTextContent(
          'Failed to fetch the response.',
        );
        expect(screen.getByTestId('loading')).toHaveTextContent('false');
      });
    });

    describe('onFinish', () => {
      it('should be called with an object when the stream finishes and the object matches the schema', async () => {
        server.urls['/api/use-object'].response = {
          type: 'stream-chunks',
          chunks: ['{ ', '"content": "Hello, ', 'world', '!"', '}'],
        };

        await userEvent.click(screen.getByTestId('submit-button'));

        expect(onFinishCalls).toStrictEqual([
          { object: { content: 'Hello, world!' }, error: undefined },
        ]);
      });

      it('should be called with an error when the stream finishes and the object does not match the schema', async () => {
        server.urls['/api/use-object'].response = {
          type: 'stream-chunks',
          chunks: ['{ ', '"content-wrong": "Hello, ', 'world', '!"', '}'],
        };

        await userEvent.click(screen.getByTestId('submit-button'));

        expect(onFinishCalls).toStrictEqual([
          { object: undefined, error: expect.any(Error) },
        ]);
      });
    });
  });

  it('should send custom headers', async () => {
    server.urls['/api/use-object'].response = {
      type: 'stream-chunks',
      chunks: ['{ ', '"content": "Hello, ', 'world', '!"', '}'],
    };

    render(
      <TestComponent
        headers={{
          Authorization: 'Bearer TEST_TOKEN',
          'X-Custom-Header': 'CustomValue',
        }}
      />,
    );

    await userEvent.click(screen.getByTestId('submit-button'));

    expect(server.calls[0].requestHeaders).toStrictEqual({
      'content-type': 'application/json',
      authorization: 'Bearer TEST_TOKEN',
      'x-custom-header': 'CustomValue',
    });
  });

  it('should surface rejected asynchronous onFinish callbacks', async () => {
    server.urls['/api/use-object'].response = {
      type: 'stream-chunks',
      chunks: ['{ ', '"content": "Hello, ', 'world', '!"', '}'],
    };

    render(
      <TestComponent
        onFinish={async () => {
          await Promise.resolve();
          throw new Error('Save failed');
        }}
      />,
    );

    await userEvent.click(screen.getByTestId('submit-button'));

    await waitFor(() => {
      expect(onErrorResult?.message).toBe('Save failed');
    });
    expect(screen.getByTestId('error')).toHaveTextContent('Save failed');
    expect(screen.getByTestId('loading')).toHaveTextContent('false');
  });

  it('should send headers from async function', async () => {
    server.urls['/api/use-object'].response = {
      type: 'stream-chunks',
      chunks: ['{ ', '"content": "Hello, ', 'world', '!"', '}'],
    };

    const TestComponentWithAsyncHeaders = () => {
      const { submit } = useObject({
        api: '/api/use-object',
        schema: z.object({ content: z.string() }),
        headers: async () => {
          // Simulate async token fetch
          await Promise.resolve();
          return {
            Authorization: 'Bearer ASYNC_TOKEN',
            'X-Request-ID': 'async-123',
          };
        },
      });

      return (
        <button
          data-testid="submit-async-headers"
          onClick={() => submit('test-input')}
        >
          Submit
        </button>
      );
    };

    render(<TestComponentWithAsyncHeaders />);
    await userEvent.click(screen.getByTestId('submit-async-headers'));

    await waitFor(() => {
      expect(server.calls[0].requestHeaders).toStrictEqual({
        'content-type': 'application/json',
        authorization: 'Bearer ASYNC_TOKEN',
        'x-request-id': 'async-123',
      });
    });
  });

  it('should send headers from sync function', async () => {
    server.urls['/api/use-object'].response = {
      type: 'stream-chunks',
      chunks: ['{ ', '"content": "Hello, ', 'world', '!"', '}'],
    };

    const TestComponentWithSyncFunctionHeaders = () => {
      const { submit } = useObject({
        api: '/api/use-object',
        schema: z.object({ content: z.string() }),
        headers: () => ({
          Authorization: 'Bearer SYNC_TOKEN',
          'X-Request-ID': 'sync-456',
        }),
      });

      return (
        <button
          data-testid="submit-sync-headers"
          onClick={() => submit('test-input')}
        >
          Submit
        </button>
      );
    };

    render(<TestComponentWithSyncFunctionHeaders />);
    await userEvent.click(screen.getByTestId('submit-sync-headers'));

    await waitFor(() => {
      expect(server.calls[0].requestHeaders).toStrictEqual({
        'content-type': 'application/json',
        authorization: 'Bearer SYNC_TOKEN',
        'x-request-id': 'sync-456',
      });
    });
  });

  it('should send custom credentials', async () => {
    server.urls['/api/use-object'].response = {
      type: 'stream-chunks',
      chunks: ['{ ', '"content": "Authenticated ', 'content', '!"', '}'],
    };

    render(<TestComponent credentials="include" />);
    await userEvent.click(screen.getByTestId('submit-button'));
    expect(server.calls[0].requestCredentials).toBe('include');
  });

  it('should clear the object state after a call to clear', async () => {
    server.urls['/api/use-object'].response = {
      type: 'stream-chunks',
      chunks: ['{ ', '"content": "Hello, ', 'world', '!"', '}'],
    };

    render(<TestComponent />);
    await userEvent.click(screen.getByTestId('submit-button'));

    await screen.findByTestId('object');
    expect(screen.getByTestId('object')).toHaveTextContent(
      JSON.stringify({ content: 'Hello, world!' }),
    );

    await userEvent.click(screen.getByTestId('clear-button'));

    await waitFor(() => {
      expect(screen.getByTestId('object')).toBeEmptyDOMElement();
      expect(screen.getByTestId('error')).toBeEmptyDOMElement();
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
  });

  it('should keep an initial object cleared for shared and remounted hooks', async () => {
    const options = {
      id: 'shared-cleared-initial-object',
      api: '/api/use-object',
      schema: z.object({ content: z.string() }),
      initialValue: { content: 'Initial content' },
    };

    const first = renderHook(() => useObject(options));
    const second = renderHook(() => useObject(options));

    expect(first.result.current.object).toEqual(options.initialValue);
    expect(second.result.current.object).toEqual(options.initialValue);

    await act(async () => {
      first.result.current.clear();
    });

    expect(first.result.current.object).toBeUndefined();
    expect(second.result.current.object).toBeUndefined();

    first.unmount();
    second.unmount();

    const remounted = renderHook(() => useObject(options));

    expect(remounted.result.current.object).toBeUndefined();
    remounted.unmount();
  });

  it('should clear a null initial object', async () => {
    const { result } = renderHook(() =>
      useObject({
        id: 'cleared-null-initial-object',
        api: '/api/use-object',
        schema: z.null(),
        initialValue: null,
      }),
    );

    expect(result.current.object).toBeNull();

    await act(async () => {
      result.current.clear();
    });

    expect(result.current.object).toBeUndefined();
  });

  it('should preserve the object state when the API changes', async () => {
    server.urls['/api/use-object'].response = {
      type: 'stream-chunks',
      chunks: ['{ ', '"content": "Hello, ', 'world', '!"', '}'],
    };

    const ApiTestComponent = ({ api }: { api: string }) => {
      const { object, submit } = useObject({
        api,
        schema: z.object({ content: z.string() }),
      });

      return (
        <div>
          <div data-testid="object">{JSON.stringify(object)}</div>
          <button
            data-testid="submit-button"
            onClick={() => submit('test-input')}
          >
            Generate
          </button>
        </div>
      );
    };

    const { rerender } = render(<ApiTestComponent api="/api/use-object" />);
    await userEvent.click(screen.getByTestId('submit-button'));

    await waitFor(() => {
      expect(screen.getByTestId('object')).toHaveTextContent(
        JSON.stringify({ content: 'Hello, world!' }),
      );
    });

    rerender(<ApiTestComponent api="/api/changed" />);

    expect(screen.getByTestId('object')).toHaveTextContent(
      JSON.stringify({ content: 'Hello, world!' }),
    );
  });

  it('should abort the in-flight request signal and suppress onFinish when superseded', async () => {
    const createControllableStream = () => {
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c;
        },
      });
      return {
        stream,
        write: (chunk: string) =>
          controller.enqueue(new TextEncoder().encode(chunk)),
        close: () => controller.close(),
      };
    };

    const streams = [createControllableStream(), createControllableStream()];
    const signals: Array<AbortSignal | undefined> = [];
    let callIndex = 0;

    const { result } = renderHook(() =>
      useObject({
        api: '/api/use-object',
        schema: z.object({ content: z.string() }),
        fetch: async (_input, init) => {
          signals.push(init?.signal ?? undefined);
          const current = streams[callIndex++];
          return new Response(current.stream, { status: 200 });
        },
        onFinish(event) {
          onFinishCalls.push(event);
        },
      }),
    );

    await act(async () => {
      result.current.submit('first');
    });

    await waitFor(() => {
      expect(signals).toHaveLength(1);
    });
    expect(signals[0]?.aborted).toBe(false);

    const originalAbort = AbortController.prototype.abort;
    vi.spyOn(AbortController.prototype, 'abort').mockImplementationOnce(
      function (this: AbortController) {
        originalAbort.call(this);
        throw new Error('abort listener error');
      },
    );

    await act(async () => {
      result.current.submit('second');
    });

    await waitFor(() => {
      expect(signals).toHaveLength(2);
    });
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    await act(async () => {
      streams[0].write('{"content":"first"}');
      streams[0].close();
    });

    expect(onFinishCalls).toHaveLength(0);
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      streams[1].write('{"content":"second"}');
      streams[1].close();
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.object).toStrictEqual({ content: 'second' });
    expect(onFinishCalls).toStrictEqual([
      { object: { content: 'second' }, error: undefined },
    ]);
  });

  it('should not call onFinish when superseded while async schema validation is pending', async () => {
    const createControllableStream = () => {
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c;
        },
      });
      return {
        stream,
        write: (chunk: string) =>
          controller.enqueue(new TextEncoder().encode(chunk)),
        close: () => controller.close(),
      };
    };

    const streams = [createControllableStream(), createControllableStream()];
    let callIndex = 0;
    let resolveFirstValidation!: () => void;
    let notifyFirstValidationStarted!: () => void;
    const firstValidationStarted = new Promise<void>(resolve => {
      notifyFirstValidationStarted = resolve;
    });
    let validationCount = 0;

    const asyncSchema = z.object({ content: z.string() }).refine(async () => {
      validationCount += 1;
      if (validationCount === 1) {
        notifyFirstValidationStarted();
        await new Promise<void>(resolve => {
          resolveFirstValidation = resolve;
        });
      }
      return true;
    });

    const { result } = renderHook(() =>
      useObject({
        api: '/api/use-object',
        schema: asyncSchema,
        fetch: async () => {
          const current = streams[callIndex++];
          return new Response(current.stream, { status: 200 });
        },
        onFinish(event) {
          onFinishCalls.push(event);
        },
      }),
    );

    await act(async () => {
      result.current.submit('first');
    });

    await act(async () => {
      streams[0].write('{"content":"first"}');
      streams[0].close();
    });

    await firstValidationStarted;

    await act(async () => {
      result.current.submit('second');
    });

    await act(async () => {
      resolveFirstValidation();
    });

    expect(onFinishCalls).toHaveLength(0);
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      streams[1].write('{"content":"second"}');
      streams[1].close();
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(onFinishCalls).toStrictEqual([
      { object: { content: 'second' }, error: undefined },
    ]);
  });

  it('should not call onError when a superseded request fails with a non-abort error', async () => {
    const createControllableStream = () => {
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c;
        },
      });
      return {
        stream,
        write: (chunk: string) =>
          controller.enqueue(new TextEncoder().encode(chunk)),
        close: () => controller.close(),
        error: (err: Error) => controller.error(err),
      };
    };

    const streams = [createControllableStream(), createControllableStream()];
    let callIndex = 0;
    const onErrorCalls: Error[] = [];

    const { result } = renderHook(() =>
      useObject({
        api: '/api/use-object',
        schema: z.object({ content: z.string() }),
        fetch: async () => {
          const current = streams[callIndex++];
          return new Response(current.stream, { status: 200 });
        },
        onError(err) {
          onErrorCalls.push(err);
        },
      }),
    );

    await act(async () => {
      result.current.submit('first');
    });
    await act(async () => {
      result.current.submit('second');
    });

    await act(async () => {
      streams[0].error(new Error('stale non-abort failure'));
    });

    expect(onErrorCalls).toHaveLength(0);
    expect(result.current.error).toBeUndefined();
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      streams[1].write('{"content":"second"}');
      streams[1].close();
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(onErrorCalls).toHaveLength(0);
    expect(result.current.error).toBeUndefined();
    expect(result.current.object).toStrictEqual({ content: 'second' });
  });

  it('should not overwrite a new request or stop() triggered inside onError', async () => {
    let retryController!: ReadableStreamDefaultController<Uint8Array>;
    const retryStream = new ReadableStream<Uint8Array>({
      start(c) {
        retryController = c;
      },
    });
    const signals: Array<AbortSignal | undefined> = [];
    let callCount = 0;
    const retryRef: { submit?: (input: string) => void } = {};

    const { result: retryHook } = renderHook(() => {
      const helpers = useObject({
        api: '/api/use-object',
        schema: z.object({ content: z.string() }),
        fetch: async (_input, init) => {
          signals.push(init?.signal ?? undefined);
          callCount += 1;
          if (callCount === 1) {
            return new Response('initial failure', { status: 500 });
          }
          return new Response(retryStream, { status: 200 });
        },
        onError() {
          if (callCount === 1) {
            retryRef.submit?.('retry');
          }
        },
      });
      retryRef.submit = helpers.submit;
      return helpers;
    });

    await act(async () => {
      retryHook.current.submit('first');
    });

    await waitFor(() => {
      expect(signals).toHaveLength(2);
    });
    expect(retryHook.current.isLoading).toBe(true);
    expect(retryHook.current.error).toBeUndefined();

    await act(async () => {
      retryController.enqueue(
        new TextEncoder().encode('{"content":"recovered"}'),
      );
      retryController.close();
    });

    await waitFor(() => {
      expect(retryHook.current.isLoading).toBe(false);
    });
    expect(retryHook.current.error).toBeUndefined();
    expect(retryHook.current.object).toStrictEqual({ content: 'recovered' });

    const stopRef: { stop?: () => void } = {};
    const { result: stopHook } = renderHook(() => {
      const helpers = useObject({
        api: '/api/use-object',
        schema: z.object({ content: z.string() }),
        fetch: async () => new Response('boom', { status: 500 }),
        onError() {
          stopRef.stop?.();
        },
      });
      stopRef.stop = helpers.stop;
      return helpers;
    });

    await act(async () => {
      stopHook.current.submit('first');
    });

    await waitFor(() => {
      expect(stopHook.current.isLoading).toBe(false);
    });
    expect(stopHook.current.error).toBeUndefined();
  });

  it('should cancel an in-flight HTTP request over real fetch when superseded', async () => {
    const responses: ServerResponse[] = [];
    let firstRequestAbortedOnServer = false;
    let notifyFirstRequestConnected!: () => void;
    const firstRequestConnected = new Promise<void>(resolve => {
      notifyFirstRequestConnected = resolve;
    });
    let notifySecondRequestConnected!: () => void;
    const secondRequestConnected = new Promise<void>(resolve => {
      notifySecondRequestConnected = resolve;
    });

    const httpServer = createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', '*');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const requestIndex = responses.length;
      responses.push(res);
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Transfer-Encoding': 'chunked',
      });
      res.flushHeaders();

      if (requestIndex === 0) {
        res.write('{"content":"first');
        res.on('close', () => {
          if (!res.writableEnded) {
            firstRequestAbortedOnServer = true;
          }
        });
        notifyFirstRequestConnected();
      } else {
        notifySecondRequestConnected();
      }
    });

    await new Promise<void>(resolve => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });

    try {
      const { port } = httpServer.address() as AddressInfo;
      const scheme = ['http', '://'].join('');
      const endpoint = `${scheme}127.0.0.1:${port}/api/object-stream`;
      const onErrorCalls: Error[] = [];

      const { result } = renderHook(() =>
        useObject({
          api: endpoint,
          schema: z.object({ content: z.string() }),
          onFinish(event) {
            onFinishCalls.push(event);
          },
          onError(err) {
            onErrorCalls.push(err);
          },
        }),
      );

      await act(async () => {
        result.current.submit('first');
      });

      await firstRequestConnected;
      await waitFor(() => {
        expect(result.current.object).toStrictEqual({ content: 'first' });
      });

      await act(async () => {
        result.current.submit('second');
      });

      await secondRequestConnected;
      await waitFor(() => {
        expect(firstRequestAbortedOnServer).toBe(true);
      });

      await act(async () => {
        responses[1].write('{"content":"second"}');
        responses[1].end();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
      expect(result.current.object).toStrictEqual({ content: 'second' });
      expect(onErrorCalls).toHaveLength(0);
      expect(onFinishCalls).toStrictEqual([
        { object: { content: 'second' }, error: undefined },
      ]);
    } finally {
      for (const res of responses) {
        if (!res.destroyed) {
          res.destroy();
        }
      }
      await new Promise<void>(resolve => {
        httpServer.close(() => resolve());
      });
    }
  });
});

describe('deprecated experimental_useObject alias', () => {
  it('should be the same function as useObject', () => {
    expect(experimental_useObject).toBe(useObject);
  });
});
