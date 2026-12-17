/* eslint-disable jsx-a11y/alt-text */
/* eslint-disable @next/next/no-img-element */
import {
  createTestServer,
  TestResponseController,
} from '@ai-sdk/test-server/with-vitest';
import { mockId } from '@ai-sdk/provider-utils/test';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  render,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DefaultChatTransport,
  isStaticToolUIPart,
  TextStreamChatTransport,
  type ChatTransport,
  type FinishReason,
  type UIMessage,
  type UIMessageChunk,
} from 'ai';
import React, { act, useRef, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { Chat } from './chat.react';
import { setupTestComponent } from './setup-test-component';
import { useChat } from './use-chat';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

function formatChunk(part: UIMessageChunk) {
  return `data: ${JSON.stringify(part)}\n\n`;
}

type AutomaticallyResumableChat = Chat<UIMessage> & {
  '~resumeStreamIfDisconnected': (options: {
    shouldResume: () => boolean;
  }) => Promise<void>;
};

const server = createTestServer({
  '/api/chat': {},
  '/api/chat/123/stream': {},
});

describe('use-chat', () => {
  describe('id generation', () => {
    afterEach(cleanup);

    it('does not generate an id during server rendering when it is not read', () => {
      const generateId = vi.fn(() => {
        throw new Error('IDs must not be generated during prerendering');
      });

      function TestComponent() {
        const { messages } = useChat({ generateId });
        return <p>{messages.length} messages</p>;
      }

      expect(renderToString(<TestComponent />)).toContain('0');
      expect(generateId).not.toHaveBeenCalled();
    });

    it('generates a stable id when read after rendering', () => {
      const generateId = vi.fn(mockId());
      let helpers: ReturnType<typeof useChat>;

      function TestComponent() {
        helpers = useChat({ generateId });
        return null;
      }

      const view = render(<TestComponent />);
      expect(generateId).not.toHaveBeenCalled();
      expect(helpers!.id).toBe('id-0');
      view.rerender(<TestComponent />);
      expect(helpers!.id).toBe('id-0');
      expect(generateId).toHaveBeenCalledOnce();
    });

    it('generates the id for automatic resume after rendering', async () => {
      const generateId = vi.fn(mockId());
      const reconnectToStream = vi.fn(async () => null);

      function TestComponent() {
        useChat({
          generateId,
          resume: true,
          transport: {
            sendMessages: async () => new ReadableStream<UIMessageChunk>(),
            reconnectToStream,
          },
        });
        expect(generateId).not.toHaveBeenCalled();
        return null;
      }

      render(<TestComponent />);
      await waitFor(() => {
        expect(reconnectToStream).toHaveBeenCalledWith(
          expect.objectContaining({ chatId: 'id-0' }),
        );
      });
      expect(generateId).toHaveBeenCalledOnce();
    });
  });

  describe('transport lifecycle', () => {
    afterEach(cleanup);

    it('does not close a caller-owned transport shared by multiple hooks', () => {
      const close = vi.fn();
      const transport = {
        close,
        sendMessages: async () => new ReadableStream<UIMessageChunk>(),
        reconnectToStream: async () => null,
      } satisfies ChatTransport<UIMessage>;

      function TestComponent() {
        useChat({ transport });
        return null;
      }

      const firstView = render(<TestComponent />);
      const secondView = render(<TestComponent />);

      firstView.unmount();
      secondView.unmount();
      expect(close).not.toHaveBeenCalled();
    });

    it('replaces a partial response when a resumed transport replays the full stream', async () => {
      function createStream(chunks: UIMessageChunk[], error?: Error) {
        let index = 0;
        return new ReadableStream<UIMessageChunk>({
          pull(controller) {
            if (index < chunks.length) {
              controller.enqueue(chunks[index++]);
            } else if (error == null) {
              controller.close();
            } else {
              controller.error(error);
            }
          },
        });
      }

      const transport = {
        resumeStreamIsReplay: true,
        sendMessages: async () =>
          createStream(
            [
              { type: 'start', messageId: 'assistant-1' },
              { type: 'start-step' },
              { type: 'text-start', id: 'text-1' },
              { type: 'text-delta', id: 'text-1', delta: 'Hello' },
            ],
            new TypeError('simulated network disconnect'),
          ),
        reconnectToStream: async () =>
          createStream([
            { type: 'start', messageId: 'assistant-1' },
            { type: 'start-step' },
            { type: 'text-start', id: 'text-1' },
            { type: 'text-delta', id: 'text-1', delta: 'Hello' },
            { type: 'text-delta', id: 'text-1', delta: ' world' },
            { type: 'text-end', id: 'text-1' },
            { type: 'finish-step' },
            { type: 'finish' },
          ]),
      } satisfies ChatTransport<UIMessage>;
      let helpers!: ReturnType<typeof useChat>;

      function TestComponent() {
        helpers = useChat({ transport, onError: () => {} });
        return null;
      }

      render(<TestComponent />);

      await act(async () => {
        await helpers.sendMessage({ text: 'hi' });
      });
      expect(helpers.messages.at(-1)?.parts).toEqual([
        { type: 'step-start' },
        {
          type: 'text',
          text: 'Hello',
          state: 'streaming',
          providerMetadata: undefined,
        },
      ]);

      await act(async () => {
        await helpers.resumeStream();
      });
      expect(helpers.messages.at(-1)?.parts).toEqual([
        { type: 'step-start' },
        {
          type: 'text',
          text: 'Hello world',
          state: 'done',
          providerMetadata: undefined,
        },
      ]);
    });
  });

  describe('updates during suspended navigation', () => {
    afterEach(cleanup);

    it.each(['streamed text', 'local edit'] as const)(
      'renders %s while a sibling transition is suspended',
      async update => {
        let controller!: ReadableStreamDefaultController<UIMessageChunk>;
        let resolvePending!: () => void;
        let isPending = true;
        const pending = new Promise<void>(resolve => {
          resolvePending = resolve;
        });
        const chat = new Chat({
          id: 'chat-id',
          transport: {
            async sendMessages() {
              return new ReadableStream<UIMessageChunk>({
                start(streamController) {
                  controller = streamController;
                },
              });
            },
            async reconnectToStream() {
              return null;
            },
          },
        });

        function ChatView() {
          const { messages, setMessages } = useChat({ chat });
          return (
            <>
              <div data-testid="chat-text">{JSON.stringify(messages)}</div>
              <button
                data-testid="edit-message"
                onClick={() =>
                  setMessages([
                    {
                      id: 'edited',
                      role: 'assistant',
                      parts: [{ type: 'text', text: 'Edited' }],
                    },
                  ])
                }
              />
            </>
          );
        }

        function Navigation() {
          const [destination, setDestination] = useState(false);
          if (destination && isPending) {
            throw pending;
          }
          return (
            <>
              <div data-testid="destination">{destination ? 'new' : 'old'}</div>
              <button
                data-testid="navigate"
                onClick={() =>
                  React.startTransition(() => setDestination(true))
                }
              />
            </>
          );
        }

        render(
          <>
            <ChatView />
            <React.Suspense fallback={<div>Loading</div>}>
              <Navigation />
            </React.Suspense>
          </>,
        );

        let request!: Promise<void>;
        await act(async () => {
          request = chat.sendMessage({ text: 'hi' });
        });

        try {
          await act(async () => {
            controller.enqueue({ type: 'text-start', id: '0' });
            controller.enqueue({ type: 'text-delta', id: '0', delta: 'Hello' });
          });
          await waitFor(() => {
            expect(screen.getByTestId('chat-text')).toHaveTextContent('Hello');
          });
          await userEvent.click(screen.getByTestId('navigate'));

          if (update === 'streamed text') {
            await act(async () => {
              controller.enqueue({
                type: 'text-delta',
                id: '0',
                delta: ' world',
              });
            });
          } else {
            await userEvent.click(screen.getByTestId('edit-message'));
          }

          await waitFor(() => {
            expect(screen.getByTestId('chat-text')).toHaveTextContent(
              update === 'streamed text' ? 'Hello world' : 'Edited',
            );
          });
          expect(screen.getByTestId('destination')).toHaveTextContent('old');
          expect(chat.status).toBe('streaming');
        } finally {
          await act(async () => {
            isPending = false;
            resolvePending();
            controller.close();
            await request;
          });
        }
      },
    );
  });

  describe('terminal message snapshot consistency', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
    });

    afterEach(() => {
      cleanup();
      vi.clearAllTimers();
      vi.useRealTimers();
    });

    it('keeps ready message updates throttled during unrelated renders', async () => {
      const chat = new Chat({ id: 'local-edits' });
      function TestComponent() {
        const { messages } = useChat({ chat, throttle: 50 });
        return <div data-testid="local-message">{messages[0]?.id}</div>;
      }
      const { rerender } = render(<TestComponent />);

      act(() => {
        chat.messages = [{ id: 'first', role: 'assistant', parts: [] }];
      });
      expect(screen.getByTestId('local-message')).toHaveTextContent('first');

      act(() => {
        chat.messages = [{ id: 'second', role: 'assistant', parts: [] }];
      });
      rerender(<TestComponent />);
      expect(screen.getByTestId('local-message')).toHaveTextContent('first');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(screen.getByTestId('local-message')).toHaveTextContent('second');
    });

    it.each(['ready', 'error', 'abort'] as const)(
      'never commits %s beside an outdated message snapshot',
      async terminal => {
        let controller!: ReadableStreamDefaultController<UIMessageChunk>;
        const chat = new Chat({
          id: terminal,
          transport: {
            async sendMessages() {
              return new ReadableStream<UIMessageChunk>({
                start(streamController) {
                  controller = streamController;
                },
              });
            },
            async reconnectToStream() {
              return null;
            },
          },
        });
        const commits: Array<{
          throttle: number;
          status: string;
          text: string;
          error: string | undefined;
        }> = [];

        function TestComponent({ throttle }: { throttle: number }) {
          const { messages, status, error } = useChat({ chat, throttle });
          const text = messages
            .flatMap(message => message.parts)
            .filter(part => part.type === 'text')
            .map(part => part.text)
            .join('');

          React.useLayoutEffect(() => {
            commits.push({ throttle, status, text, error: error?.message });
          });

          return <div>{text}</div>;
        }

        render(
          <>
            <TestComponent throttle={50} />
            <TestComponent throttle={100} />
          </>,
        );

        try {
          await act(async () => {
            void chat.sendMessage({ text: 'user' });
          });
          await act(async () => {
            controller.enqueue({ type: 'text-start', id: 'text' });
            controller.enqueue({
              type: 'text-delta',
              id: 'text',
              delta: 'complete',
            });
          });
          expect(chat.status).toBe('streaming');
          commits.length = 0;

          await act(async () => {
            if (terminal === 'abort') {
              await chat.stop();
            } else {
              controller.enqueue(
                terminal === 'error'
                  ? { type: 'error', errorText: 'failed' }
                  : { type: 'text-end', id: 'text' },
              );
              controller.close();
            }
          });

          const terminalStatus = terminal === 'abort' ? 'ready' : terminal;
          const terminalCommits = commits.filter(
            commit => commit.status === terminalStatus,
          );
          for (const throttle of [50, 100]) {
            expect(
              terminalCommits.some(commit => commit.throttle === throttle),
            ).toBe(true);
          }
          for (const commit of terminalCommits) {
            expect(commit.text).toBe('usercomplete');
            expect(commit.error).toBe(
              terminal === 'error' ? 'failed' : undefined,
            );
          }
        } finally {
          await act(async () => {
            await chat.stop();
          });
        }
      },
    );
  });

  describe('initial messages', () => {
    setupTestComponent(
      ({ id: idParam }: { id: string }) => {
        const [id, _setId] = React.useState<string>(idParam);
        const {
          messages,
          status,
          id: idKey,
        } = useChat({
          id,
          messages: [
            {
              id: 'id-0',
              role: 'user',
              parts: [{ text: 'hi', type: 'text' }],
            },
          ],
        });

        return (
          <div>
            <div data-testid="id">{idKey}</div>
            <div data-testid="status">{status.toString()}</div>
            <div data-testid="messages">
              {JSON.stringify(messages, null, 2)}
            </div>
          </div>
        );
      },
      {
        // use a random id to avoid conflicts:
        init: TestComponent => <TestComponent id={`first-${mockId()()}`} />,
      },
    );

    it('should show initial messages', async () => {
      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            role: 'user',
            parts: [
              {
                text: 'hi',
                type: 'text',
              },
            ],
            id: 'id-0',
          },
        ]);
      });
    });
  });

  describe('data protocol stream', () => {
    let onFinishCalls: Array<{
      message: UIMessage;
      messages: UIMessage[];
      isAbort: boolean;
      isDisconnect: boolean;
      isError: boolean;
      finishReason?: FinishReason;
    }> = [];

    setupTestComponent(
      ({ id: idParam }: { id: string }) => {
        const [id, setId] = React.useState<string>(idParam);
        const {
          messages,
          sendMessage,
          error,
          status,
          id: idKey,
        } = useChat({
          id,
          onFinish: options => {
            onFinishCalls.push(options);
          },
          generateId: mockId(),
        });

        return (
          <div>
            <div data-testid="id">{idKey}</div>
            <div data-testid="status">{status.toString()}</div>
            {error && <div data-testid="error">{error.toString()}</div>}
            <div data-testid="messages">
              {JSON.stringify(messages, null, 2)}
            </div>
            <button
              data-testid="do-send"
              onClick={() => {
                sendMessage({ parts: [{ text: 'hi', type: 'text' }] });
              }}
            />
            <button
              data-testid="do-change-id"
              onClick={() => {
                setId('second-id');
              }}
            />
          </div>
        );
      },
      {
        // use a random id to avoid conflicts:
        init: TestComponent => <TestComponent id={`first-${mockId()()}`} />,
      },
    );

    beforeEach(() => {
      onFinishCalls = [];
    });

    it('should show streamed response', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'text-start', id: '0' }),
          formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
          formatChunk({ type: 'text-delta', id: '0', delta: ',' }),
          formatChunk({ type: 'text-delta', id: '0', delta: ' world' }),
          formatChunk({ type: 'text-delta', id: '0', delta: '.' }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            role: 'user',
            parts: [
              {
                text: 'hi',
                type: 'text',
              },
            ],
            id: 'id-0',
          },
          {
            id: 'id-1',
            role: 'assistant',
            parts: [
              {
                type: 'text',
                text: 'Hello, world.',
                state: 'done',
              },
            ],
          },
        ]);
      });
    });

    it('should show user message immediately', async () => {
      const controller = new TestResponseController();
      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            role: 'user',
            parts: [
              {
                text: 'hi',
                type: 'text',
              },
            ],
            id: 'id-0',
          },
        ]);
      });
    });

    it('should show error response when there is a server error', async () => {
      server.urls['/api/chat'].response = {
        type: 'error',
        status: 404,
        body: 'Not found',
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await screen.findByTestId('error');
      expect(screen.getByTestId('error')).toHaveTextContent(
        'AI_APICallError: Not found',
      );
    });

    it('should show error response when there is a streaming error', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'error', errorText: 'custom error message' }),
        ],
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await screen.findByTestId('error');
      expect(screen.getByTestId('error')).toHaveTextContent(
        'Error: custom error message',
      );
    });

    describe('status', () => {
      it('should show status', async () => {
        const controller = new TestResponseController();

        server.urls['/api/chat'].response = {
          type: 'controlled-stream',
          controller,
        };

        await userEvent.click(screen.getByTestId('do-send'));

        await waitFor(() => {
          expect(screen.getByTestId('status')).toHaveTextContent('submitted');
        });

        controller.write(formatChunk({ type: 'text-start', id: '0' }));
        controller.write(
          formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
        );
        controller.write(formatChunk({ type: 'text-end', id: '0' }));

        await waitFor(() => {
          expect(screen.getByTestId('status')).toHaveTextContent('streaming');
        });

        controller.close();

        await waitFor(() => {
          expect(screen.getByTestId('status')).toHaveTextContent('ready');
        });
      });

      it('should set status to error when there is a server error', async () => {
        server.urls['/api/chat'].response = {
          type: 'error',
          status: 404,
          body: 'Not found',
        };

        await userEvent.click(screen.getByTestId('do-send'));

        await waitFor(() => {
          expect(screen.getByTestId('status')).toHaveTextContent('error');
        });
      });
    });

    it('should invoke onFinish when the stream finishes', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      await userEvent.click(screen.getByTestId('do-send'));

      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: ',' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: ' world' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: '.' }),
      );
      controller.write(formatChunk({ type: 'text-end', id: '0' }));
      controller.write(
        formatChunk({
          type: 'finish',
          finishReason: 'stop',
          messageMetadata: {
            example: 'metadata',
          },
        }),
      );

      controller.close();

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            role: 'user',
            parts: [
              {
                text: 'hi',
                type: 'text',
              },
            ],
            id: 'id-0',
          },
          {
            id: 'id-1',
            role: 'assistant',
            metadata: {
              example: 'metadata',
            },
            parts: [
              {
                type: 'text',
                text: 'Hello, world.',
                state: 'done',
              },
            ],
          },
        ]);
      });

      expect(onFinishCalls).toMatchInlineSnapshot(`
      [
        {
          "finishReason": "stop",
          "isAbort": false,
          "isDisconnect": false,
          "isError": false,
          "message": {
            "id": "id-1",
            "metadata": {
              "example": "metadata",
            },
            "parts": [
              {
                "providerMetadata": undefined,
                "state": "done",
                "text": "Hello, world.",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
          "messages": [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "hi",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "id": "id-1",
              "metadata": {
                "example": "metadata",
              },
              "parts": [
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Hello, world.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
        },
      ]
    `);
    });

    describe('id', () => {
      it('send the id to the server', async () => {
        server.urls['/api/chat'].response = {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'text-start', id: '0' }),
            formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
            formatChunk({ type: 'text-delta', id: '0', delta: ',' }),
            formatChunk({ type: 'text-delta', id: '0', delta: ' world' }),
            formatChunk({ type: 'text-delta', id: '0', delta: '.' }),
            formatChunk({ type: 'text-end', id: '0' }),
          ],
        };

        await userEvent.click(screen.getByTestId('do-send'));

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "id": "first-id-0",
          "messages": [
            {
              "id": "id-0",
              "parts": [
                {
                  "text": "hi",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "trigger": "submit-message",
        }
      `);
      });
    });
  });

  describe('text stream', () => {
    let onFinishCalls: Array<{
      message: UIMessage;
      messages: UIMessage[];
      isAbort: boolean;
      isDisconnect: boolean;
      isError: boolean;
      finishReason?: FinishReason;
    }> = [];

    setupTestComponent(() => {
      const { messages, sendMessage } = useChat({
        onFinish: options => {
          onFinishCalls.push(options);
        },
        generateId: mockId(),
        transport: new TextStreamChatTransport({
          api: '/api/chat',
        }),
      });

      return (
        <div>
          {messages.map((m, idx) => (
            <div data-testid={`message-${idx}-text-stream`} key={m.id}>
              <div data-testid={`message-${idx}-id`}>{m.id}</div>
              <div data-testid={`message-${idx}-role`}>
                {m.role === 'user' ? 'User: ' : 'AI: '}
              </div>
              <div data-testid={`message-${idx}-content`}>
                {m.parts
                  .map(part => (part.type === 'text' ? part.text : ''))
                  .join('')}
              </div>
            </div>
          ))}

          <button
            data-testid="do-send"
            onClick={() => {
              sendMessage({
                role: 'user',
                parts: [{ text: 'hi', type: 'text' }],
              });
            }}
          />
        </div>
      );
    });

    beforeEach(() => {
      onFinishCalls = [];
    });

    it('should show streamed response', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: ['Hello', ',', ' world', '.'],
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await screen.findByTestId('message-0-content');
      expect(screen.getByTestId('message-0-content')).toHaveTextContent('hi');

      await screen.findByTestId('message-1-content');
      expect(screen.getByTestId('message-1-content')).toHaveTextContent(
        'Hello, world.',
      );
    });

    it('should have stable message ids', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      await userEvent.click(screen.getByTestId('do-send'));

      // The assistant message can render before its text arrives.
      const content = await screen.findByTestId('message-1-content');
      expect(content).toBeEmptyDOMElement();
      const id = screen.getByTestId('message-1-id').textContent;

      controller.write('He');

      await waitFor(() => {
        expect(content).toHaveTextContent('He');
      });
      expect(screen.getByTestId('message-1-id').textContent).toBe(id);

      controller.write('llo');
      controller.close();

      await waitFor(() => {
        expect(content).toHaveTextContent('Hello');
      });
      expect(screen.getByTestId('message-1-id').textContent).toBe(id);
    });

    it('should invoke onFinish when the stream finishes', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: ['Hello', ',', ' world', '.'],
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await screen.findByTestId('message-1-text-stream');

      expect(onFinishCalls).toMatchInlineSnapshot(`
      [
        {
          "finishReason": undefined,
          "isAbort": false,
          "isDisconnect": false,
          "isError": false,
          "message": {
            "id": "id-1",
            "metadata": undefined,
            "parts": [
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "done",
                "text": "Hello, world.",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
          "messages": [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "hi",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "id": "id-1",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Hello, world.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
        },
      ]
    `);
    });
  });

  describe('prepareChatRequest', () => {
    let options: any;

    setupTestComponent(() => {
      const { messages, sendMessage, status } = useChat({
        transport: new DefaultChatTransport({
          body: { 'body-key': 'body-value' },
          headers: { 'header-key': 'header-value' },
          prepareSendMessagesRequest(optionsArg) {
            options = optionsArg;
            return {
              body: { 'request-body-key': 'request-body-value' },
              headers: { 'header-key': 'header-value' },
            };
          },
        }),
        generateId: mockId(),
      });

      return (
        <div>
          <div data-testid="status">{status.toString()}</div>
          {messages.map((m, idx) => (
            <div data-testid={`message-${idx}`} key={m.id}>
              {m.role === 'user' ? 'User: ' : 'AI: '}
              {m.parts
                .map(part => (part.type === 'text' ? part.text : ''))
                .join('')}
            </div>
          ))}

          <button
            data-testid="do-send"
            onClick={() => {
              sendMessage(
                {
                  parts: [{ text: 'hi', type: 'text' }],
                },
                {
                  body: { 'request-body-key': 'request-body-value' },
                  headers: { 'request-header-key': 'request-header-value' },
                  metadata: {
                    'request-metadata-key': 'request-metadata-value',
                  },
                },
              );
            }}
          />
        </div>
      );
    });

    afterEach(() => {
      options = undefined;
    });

    it('should show streamed response', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'text-start', id: '0' }),
          formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
          formatChunk({ type: 'text-delta', id: '0', delta: ',' }),
          formatChunk({ type: 'text-delta', id: '0', delta: ' world' }),
          formatChunk({ type: 'text-delta', id: '0', delta: '.' }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await screen.findByTestId('message-0');
      expect(screen.getByTestId('message-0')).toHaveTextContent('User: hi');

      expect(options).toMatchInlineSnapshot(`
      {
        "api": "/api/chat",
        "body": {
          "body-key": "body-value",
          "request-body-key": "request-body-value",
        },
        "credentials": undefined,
        "headers": {
          "header-key": "header-value",
          "request-header-key": "request-header-value",
        },
        "id": "id-2",
        "messageId": undefined,
        "messages": [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "hi",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        "requestMetadata": {
          "request-metadata-key": "request-metadata-value",
        },
        "trigger": "submit-message",
      }
    `);

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "request-body-key": "request-body-value",
      }
    `);
      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
      {
        "content-type": "application/json",
        "header-key": "header-value",
      }
    `);

      await screen.findByTestId('message-1');
      expect(screen.getByTestId('message-1')).toHaveTextContent(
        'AI: Hello, world.',
      );
    });
  });

  describe('onToolCall', () => {
    let resolve: () => void;
    let toolCallPromise: Promise<void>;

    setupTestComponent(() => {
      const { messages, sendMessage, addToolOutput } = useChat({
        async onToolCall({ toolCall }) {
          await toolCallPromise;
          addToolOutput({
            tool: 'test-tool',
            toolCallId: toolCall.toolCallId,
            output: `test-tool-response: ${toolCall.toolName} ${
              toolCall.toolCallId
            } ${JSON.stringify(toolCall.input)}`,
          });
        },
      });

      return (
        <div>
          {messages.map((m, idx) => (
            <div data-testid={`message-${idx}`} key={m.id}>
              {m.parts.filter(isStaticToolUIPart).map((toolPart, toolIdx) => (
                <div key={toolIdx} data-testid={`tool-${toolIdx}`}>
                  {JSON.stringify(toolPart)}
                </div>
              ))}
            </div>
          ))}

          <button
            data-testid="do-send"
            onClick={() => {
              sendMessage({
                parts: [{ text: 'hi', type: 'text' }],
              });
            }}
          />
        </div>
      );
    });

    beforeEach(() => {
      toolCallPromise = new Promise(resolveArg => {
        resolve = resolveArg;
      });
    });

    it("should invoke onToolCall when a tool call is received from the server's response", async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({
            type: 'tool-input-available',
            toolCallId: 'tool-call-0',
            toolName: 'test-tool',
            input: { testArg: 'test-value' },
          }),
        ],
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await screen.findByTestId('message-1');
      expect(
        JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
      ).toStrictEqual({
        state: 'input-available',
        input: { testArg: 'test-value' },
        toolCallId: 'tool-call-0',
        type: 'tool-test-tool',
      });

      resolve();

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
        ).toStrictEqual({
          state: 'output-available',
          input: { testArg: 'test-value' },
          toolCallId: 'tool-call-0',
          type: 'tool-test-tool',
          output:
            'test-tool-response: test-tool tool-call-0 {"testArg":"test-value"}',
        });
      });
    });

    it('should call the latest onToolCall after prop change (no stale closure)', async () => {
      const onToolCallA = vi.fn(async () => {});
      const onToolCallB = vi.fn(async () => {});

      const Test = () => {
        const [useB, setUseB] = React.useState(false);
        const { sendMessage } = useChat({
          onToolCall: useB ? onToolCallB : onToolCallA,
        });

        return (
          <div>
            <button data-testid="toggle" onClick={() => setUseB(true)} />
            <button
              data-testid="do-send"
              onClick={() => {
                sendMessage({
                  parts: [{ text: 'hi', type: 'text' }],
                });
              }}
            />
          </div>
        );
      };

      render(<Test />);

      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({
            type: 'tool-input-available',
            toolCallId: 'tool-call-0',
            toolName: 'test-tool',
            input: { testArg: 'test-value' },
          }),
        ],
      };

      await userEvent.click(screen.getByTestId('toggle'));
      const sendButtons = screen.getAllByTestId('do-send');
      await userEvent.click(sendButtons[sendButtons.length - 1]);

      await vi.waitUntil(() => onToolCallB.mock.calls.length > 0, {
        timeout: 2000,
      });

      expect(onToolCallA).toHaveBeenCalledTimes(0);
      expect(onToolCallB).toHaveBeenCalledTimes(1);
    });
  });

  describe('stale transport', () => {
    afterEach(cleanup);

    it('should use the latest transport body after a state change (no stale closure)', async () => {
      const Test = () => {
        const [subagent, setSubagent] = React.useState('todos-agent');
        const { sendMessage } = useChat({
          transport: new DefaultChatTransport({
            body: { subagent },
          }),
        });

        return (
          <div>
            <button
              data-testid="change-subagent"
              onClick={() => setSubagent('research-agent')}
            />
            <button
              data-testid="do-send"
              onClick={() => {
                sendMessage({ parts: [{ text: 'hi', type: 'text' }] });
              }}
            />
          </div>
        );
      };

      render(<Test />);

      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'text-start', id: '0' }),
          formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      await userEvent.click(screen.getByTestId('change-subagent'));
      await userEvent.click(screen.getByTestId('do-send'));

      await vi.waitUntil(() => server.calls.length > 0, { timeout: 2000 });

      expect((await server.calls[0].requestBodyJson).subagent).toBe(
        'research-agent',
      );
    });
  });

  describe('tool invocations', () => {
    setupTestComponent(() => {
      const { messages, sendMessage, addToolOutput } = useChat({
        generateId: mockId(),
      });

      return (
        <div>
          {messages.map((m, idx) => (
            <div data-testid={`message-${idx}`} key={m.id}>
              {m.parts.filter(isStaticToolUIPart).map((toolPart, toolIdx) => {
                return (
                  <div key={toolIdx}>
                    <div data-testid={`tool-invocation-${toolIdx}`}>
                      {JSON.stringify(toolPart)}
                    </div>
                    {toolPart.state === 'input-available' && (
                      <button
                        data-testid={`add-result-${toolIdx}`}
                        onClick={() => {
                          addToolOutput({
                            tool: 'test-tool',
                            toolCallId: toolPart.toolCallId,
                            output: 'test-result',
                          });
                        }}
                      />
                    )}
                  </div>
                );
              })}
              {m.role === 'assistant' && (
                <div data-testid={`message-${idx}-text`}>
                  {m.parts
                    .map(part => (part.type === 'text' ? part.text : ''))
                    .join('')}
                </div>
              )}
            </div>
          ))}

          <div data-testid="messages">{JSON.stringify(messages, null, 2)}</div>

          <button
            data-testid="do-send"
            onClick={() => {
              sendMessage({
                parts: [{ text: 'hi', type: 'text' }],
              });
            }}
          />
        </div>
      );
    });

    it('should display partial tool call, tool call, and tool result', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      await userEvent.click(screen.getByTestId('do-send'));

      controller.write(
        formatChunk({
          type: 'tool-input-start',
          toolCallId: 'tool-call-0',
          toolName: 'test-tool',
        }),
      );

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
        ).toStrictEqual({
          state: 'input-streaming',
          toolCallId: 'tool-call-0',
          type: 'tool-test-tool',
        });
      });

      controller.write(
        formatChunk({
          type: 'tool-input-delta',
          toolCallId: 'tool-call-0',
          inputTextDelta: '{"testArg":"t',
        }),
      );

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
        ).toStrictEqual({
          state: 'input-streaming',
          toolCallId: 'tool-call-0',
          type: 'tool-test-tool',
          input: { testArg: 't' },
          rawInput: '{"testArg":"t',
        });
      });

      controller.write(
        formatChunk({
          type: 'tool-input-delta',
          toolCallId: 'tool-call-0',
          inputTextDelta: 'est-value"}}',
        }),
      );

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
        ).toStrictEqual({
          state: 'input-streaming',
          toolCallId: 'tool-call-0',
          type: 'tool-test-tool',
          input: { testArg: 'test-value' },
          rawInput: '{"testArg":"test-value"}}',
        });
      });

      controller.write(
        formatChunk({
          type: 'tool-input-available',
          toolCallId: 'tool-call-0',
          toolName: 'test-tool',
          input: { testArg: 'test-value' },
        }),
      );

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
        ).toStrictEqual({
          state: 'input-available',
          input: { testArg: 'test-value' },
          toolCallId: 'tool-call-0',
          type: 'tool-test-tool',
        });
      });

      controller.write(
        formatChunk({
          type: 'tool-output-available',
          toolCallId: 'tool-call-0',
          output: 'test-result',
        }),
      );
      controller.close();

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
        ).toStrictEqual({
          state: 'output-available',
          input: { testArg: 'test-value' },
          toolCallId: 'tool-call-0',
          type: 'tool-test-tool',
          output: 'test-result',
        });
      });
    });

    it('should display tool call and tool result (when there is no tool call streaming)', async () => {
      const controller = new TestResponseController();
      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      await userEvent.click(screen.getByTestId('do-send'));

      controller.write(
        formatChunk({
          type: 'tool-input-available',
          toolCallId: 'tool-call-0',
          toolName: 'test-tool',
          input: { testArg: 'test-value' },
        }),
      );

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
        ).toStrictEqual({
          state: 'input-available',
          input: { testArg: 'test-value' },
          toolCallId: 'tool-call-0',
          type: 'tool-test-tool',
        });
      });

      controller.write(
        formatChunk({
          type: 'tool-output-available',
          toolCallId: 'tool-call-0',
          output: 'test-result',
        }),
      );
      controller.close();

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
        ).toStrictEqual({
          state: 'output-available',
          input: { testArg: 'test-value' },
          toolCallId: 'tool-call-0',
          type: 'tool-test-tool',
          output: 'test-result',
        });
      });
    });

    it('should update tool call to result when addToolOutput is called', async () => {
      const controller = new TestResponseController();
      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      await userEvent.click(screen.getByTestId('do-send'));

      controller.write(formatChunk({ type: 'start' }));
      controller.write(formatChunk({ type: 'start-step' }));
      controller.write(
        formatChunk({
          type: 'tool-input-available',
          toolCallId: 'tool-call-0',
          toolName: 'test-tool',
          input: { testArg: 'test-value' },
        }),
      );

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
        ).toStrictEqual({
          state: 'input-available',
          input: { testArg: 'test-value' },
          toolCallId: 'tool-call-0',
          type: 'tool-test-tool',
        });
      });

      await userEvent.click(screen.getByTestId('add-result-0'));

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('message-1').textContent ?? ''),
        ).toStrictEqual({
          state: 'output-available',
          input: { testArg: 'test-value' },
          toolCallId: 'tool-call-0',
          type: 'tool-test-tool',
          output: 'test-result',
        });
      });

      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({
          type: 'text-delta',
          id: '0',
          delta: 'more text',
        }),
      );
      controller.write(formatChunk({ type: 'text-end', id: '0' }));
      controller.close();

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            id: 'id-0',
            parts: [
              {
                text: 'hi',
                type: 'text',
              },
            ],
            role: 'user',
          },
          {
            id: 'id-1',
            parts: [
              {
                type: 'step-start',
              },
              {
                type: 'tool-test-tool',
                toolCallId: 'tool-call-0',
                input: { testArg: 'test-value' },
                output: 'test-result',
                state: 'output-available',
              },
              {
                text: 'more text',
                type: 'text',
                state: 'done',
              },
            ],
            role: 'assistant',
          },
        ]);
      });
    });
  });

  describe('file attachments with data url', () => {
    setupTestComponent(() => {
      const { messages, status, sendMessage } = useChat({
        generateId: mockId(),
      });

      const [files, setFiles] = useState<FileList | undefined>(undefined);
      const fileInputRef = useRef<HTMLInputElement>(null);
      const [input, setInput] = useState('');

      return (
        <div>
          <div data-testid="messages">{JSON.stringify(messages, null, 2)}</div>

          <form
            onSubmit={() => {
              sendMessage({ text: input, files });
              setFiles(undefined);
              if (fileInputRef.current) {
                fileInputRef.current.value = '';
              }
            }}
            data-testid="chat-form"
          >
            <input
              type="file"
              onChange={event => {
                if (event.target.files) {
                  setFiles(event.target.files);
                }
              }}
              multiple
              ref={fileInputRef}
              data-testid="file-input"
            />
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              disabled={status !== 'ready'}
              data-testid="message-input"
            />
            <button type="submit" data-testid="submit-button">
              Send
            </button>
          </form>
        </div>
      );
    });

    it('should handle text file attachment and submission', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({
            type: 'text-start',
            id: '0',
          }),
          formatChunk({
            type: 'text-delta',
            id: '0',
            delta: 'Response to message with text attachment',
          }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      const file = new File(['test file content'], 'test.txt', {
        type: 'text/plain',
      });

      const fileInput = screen.getByTestId('file-input');
      await userEvent.upload(fileInput, file);

      const messageInput = screen.getByTestId('message-input');
      await userEvent.type(messageInput, 'Message with text attachment');

      const submitButton = screen.getByTestId('submit-button');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            id: 'id-0',
            role: 'user',
            parts: [
              {
                type: 'file',
                mediaType: 'text/plain',
                filename: 'test.txt',
                url: 'data:text/plain;base64,dGVzdCBmaWxlIGNvbnRlbnQ=',
              },
              {
                type: 'text',
                text: 'Message with text attachment',
              },
            ],
          },
          {
            id: 'id-1',
            parts: [
              {
                text: 'Response to message with text attachment',
                type: 'text',
                state: 'done',
              },
            ],
            role: 'assistant',
          },
        ]);
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "id": "id-2",
        "messages": [
          {
            "id": "id-0",
            "parts": [
              {
                "filename": "test.txt",
                "mediaType": "text/plain",
                "type": "file",
                "url": "data:text/plain;base64,dGVzdCBmaWxlIGNvbnRlbnQ=",
              },
              {
                "text": "Message with text attachment",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        "trigger": "submit-message",
      }
    `);
    });

    it('should handle image file attachment and submission', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({
            type: 'text-start',
            id: '0',
          }),
          formatChunk({
            type: 'text-delta',
            id: '0',
            delta: 'Response to message with image attachment',
          }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      const file = new File(['test image content'], 'test.png', {
        type: 'image/png',
      });

      const fileInput = screen.getByTestId('file-input');
      await userEvent.upload(fileInput, file);

      const messageInput = screen.getByTestId('message-input');
      await userEvent.type(messageInput, 'Message with image attachment');

      const submitButton = screen.getByTestId('submit-button');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            role: 'user',
            id: 'id-0',
            parts: [
              {
                type: 'file',
                mediaType: 'image/png',
                filename: 'test.png',
                url: 'data:image/png;base64,dGVzdCBpbWFnZSBjb250ZW50',
              },
              {
                type: 'text',
                text: 'Message with image attachment',
              },
            ],
          },
          {
            role: 'assistant',
            id: 'id-1',
            parts: [
              {
                type: 'text',
                text: 'Response to message with image attachment',
                state: 'done',
              },
            ],
          },
        ]);
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "id": "id-2",
        "messages": [
          {
            "id": "id-0",
            "parts": [
              {
                "filename": "test.png",
                "mediaType": "image/png",
                "type": "file",
                "url": "data:image/png;base64,dGVzdCBpbWFnZSBjb250ZW50",
              },
              {
                "text": "Message with image attachment",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        "trigger": "submit-message",
      }
    `);
    });
  });

  describe('file attachments with url', () => {
    setupTestComponent(() => {
      const { messages, sendMessage, status } = useChat({
        generateId: mockId(),
      });

      const [input, setInput] = useState('');

      return (
        <div>
          <div data-testid="messages">{JSON.stringify(messages, null, 2)}</div>

          <form
            onSubmit={() => {
              sendMessage({
                text: input,
                files: [
                  {
                    type: 'file',
                    mediaType: 'image/png',
                    url: 'https://example.com/image.png',
                  },
                ],
              });
            }}
            data-testid="chat-form"
          >
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              disabled={status !== 'ready'}
              data-testid="message-input"
            />
            <button type="submit" data-testid="submit-button">
              Send
            </button>
          </form>
        </div>
      );
    });

    it('should handle image file attachment and submission', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({
            type: 'text-start',
            id: '0',
          }),
          formatChunk({
            type: 'text-delta',
            id: '0',
            delta: 'Response to message with image attachment',
          }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      const messageInput = screen.getByTestId('message-input');
      await userEvent.type(messageInput, 'Message with image attachment');

      const submitButton = screen.getByTestId('submit-button');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            role: 'user',
            id: 'id-0',
            parts: [
              {
                type: 'file',
                mediaType: 'image/png',
                url: 'https://example.com/image.png',
              },
              {
                type: 'text',
                text: 'Message with image attachment',
              },
            ],
          },
          {
            role: 'assistant',
            id: 'id-1',
            parts: [
              {
                type: 'text',
                text: 'Response to message with image attachment',
                state: 'done',
              },
            ],
          },
        ]);
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "id": "id-2",
        "messages": [
          {
            "id": "id-0",
            "parts": [
              {
                "mediaType": "image/png",
                "type": "file",
                "url": "https://example.com/image.png",
              },
              {
                "text": "Message with image attachment",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        "trigger": "submit-message",
      }
    `);
    });
  });

  describe('attachments with empty submit', () => {
    setupTestComponent(() => {
      const { messages, sendMessage } = useChat({
        generateId: mockId(),
      });

      return (
        <div>
          <div data-testid="messages">{JSON.stringify(messages, null, 2)}</div>

          <form
            onSubmit={() => {
              sendMessage({
                files: [
                  {
                    type: 'file',
                    filename: 'test.png',
                    mediaType: 'image/png',
                    url: 'https://example.com/image.png',
                  },
                ],
              });
            }}
            data-testid="chat-form"
          >
            <button type="submit" data-testid="submit-button">
              Send
            </button>
          </form>
        </div>
      );
    });

    it('should handle image file attachment and submission', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'text-start', id: '0' }),
          formatChunk({
            type: 'text-delta',
            id: '0',
            delta: 'Response to message with image attachment',
          }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      const submitButton = screen.getByTestId('submit-button');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            id: 'id-0',
            role: 'user',
            parts: [
              {
                type: 'file',
                mediaType: 'image/png',
                filename: 'test.png',
                url: 'https://example.com/image.png',
              },
            ],
          },
          {
            id: 'id-1',
            role: 'assistant',
            parts: [
              {
                type: 'text',
                text: 'Response to message with image attachment',
                state: 'done',
              },
            ],
          },
        ]);
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "id": "id-2",
        "messages": [
          {
            "id": "id-0",
            "parts": [
              {
                "filename": "test.png",
                "mediaType": "image/png",
                "type": "file",
                "url": "https://example.com/image.png",
              },
            ],
            "role": "user",
          },
        ],
        "trigger": "submit-message",
      }
    `);
    });
  });

  describe('should send message with attachments', () => {
    setupTestComponent(() => {
      const { messages, sendMessage } = useChat({
        generateId: mockId(),
      });

      return (
        <div>
          <div data-testid="messages">{JSON.stringify(messages, null, 2)}</div>

          <form
            onSubmit={event => {
              event.preventDefault();

              sendMessage({
                parts: [
                  {
                    type: 'file',
                    mediaType: 'image/png',
                    url: 'https://example.com/image.png',
                  },
                  {
                    type: 'text',
                    text: 'Message with image attachment',
                  },
                ],
              });
            }}
            data-testid="chat-form"
          >
            <button type="submit" data-testid="submit-button">
              Send
            </button>
          </form>
        </div>
      );
    });

    it('should handle image file attachment and submission', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'text-start', id: '0' }),
          formatChunk({
            type: 'text-delta',
            id: '0',
            delta: 'Response to message with image attachment',
          }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      const submitButton = screen.getByTestId('submit-button');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            id: 'id-0',
            parts: [
              {
                mediaType: 'image/png',
                type: 'file',
                url: 'https://example.com/image.png',
              },
              {
                text: 'Message with image attachment',
                type: 'text',
              },
            ],
            role: 'user',
          },
          {
            id: 'id-1',
            parts: [
              {
                state: 'done',
                text: 'Response to message with image attachment',
                type: 'text',
              },
            ],
            role: 'assistant',
          },
        ]);
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "id": "id-2",
        "messages": [
          {
            "id": "id-0",
            "parts": [
              {
                "mediaType": "image/png",
                "type": "file",
                "url": "https://example.com/image.png",
              },
              {
                "text": "Message with image attachment",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        "trigger": "submit-message",
      }
    `);
    });
  });

  describe('regenerate', () => {
    setupTestComponent(() => {
      const { messages, sendMessage, regenerate } = useChat({
        generateId: mockId(),
      });

      return (
        <div>
          {messages.map((m, idx) => (
            <div data-testid={`message-${idx}`} key={m.id}>
              {m.role === 'user' ? 'User: ' : 'AI: '}
              {m.parts
                .map(part => (part.type === 'text' ? part.text : ''))
                .join('')}
            </div>
          ))}

          <button
            data-testid="do-send"
            onClick={() => {
              sendMessage({ parts: [{ text: 'hi', type: 'text' }] });
            }}
          />

          <button
            data-testid="do-regenerate"
            onClick={() => {
              regenerate({
                body: { 'request-body-key': 'request-body-value' },
                headers: { 'header-key': 'header-value' },
              });
            }}
          />
        </div>
      );
    });

    it('should show streamed response', async () => {
      server.urls['/api/chat'].response = [
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'text-start', id: '0' }),
            formatChunk({
              type: 'text-delta',
              id: '0',
              delta: 'first response',
            }),
            formatChunk({ type: 'text-end', id: '0' }),
          ],
        },
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'text-start', id: '0' }),
            formatChunk({
              type: 'text-delta',
              id: '0',
              delta: 'second response',
            }),
            formatChunk({ type: 'text-end', id: '0' }),
          ],
        },
      ];

      await userEvent.click(screen.getByTestId('do-send'));

      await screen.findByTestId('message-0');
      expect(screen.getByTestId('message-0')).toHaveTextContent('User: hi');

      await screen.findByTestId('message-1');

      // setup done, click reload:
      await userEvent.click(screen.getByTestId('do-regenerate'));

      expect(await server.calls[1].requestBodyJson).toMatchInlineSnapshot(`
      {
        "id": "id-2",
        "messages": [
          {
            "id": "id-0",
            "parts": [
              {
                "text": "hi",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        "request-body-key": "request-body-value",
        "trigger": "regenerate-message",
      }
    `);

      expect(server.calls[1].requestHeaders).toStrictEqual({
        'content-type': 'application/json',
        'header-key': 'header-value',
      });

      await screen.findByTestId('message-1');
      expect(screen.getByTestId('message-1')).toHaveTextContent(
        'AI: second response',
      );
    });
  });

  describe('test sending additional fields during message submission', () => {
    setupTestComponent(() => {
      type Message = UIMessage<{ test: string }>;

      const { messages, sendMessage } = useChat<Message>({
        generateId: mockId(),
      });

      return (
        <div>
          {messages.map((m, idx) => (
            <div data-testid={`message-${idx}`} key={m.id}>
              {m.role === 'user' ? 'User: ' : 'AI: '}
              {m.parts
                .map(part => (part.type === 'text' ? part.text : ''))
                .join('')}
            </div>
          ))}

          <button
            data-testid="do-send"
            onClick={() => {
              sendMessage({
                role: 'user',
                metadata: { test: 'example' },
                parts: [{ text: 'hi', type: 'text' }],
              });
            }}
          />
        </div>
      );
    });

    it('should send metadata with the message', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'text-start', id: '0' }),
          formatChunk({
            type: 'text-delta',
            id: '0',
            delta: 'first response',
          }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await screen.findByTestId('message-0');
      expect(screen.getByTestId('message-0')).toHaveTextContent('User: hi');

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "id": "id-2",
        "messages": [
          {
            "id": "id-0",
            "metadata": {
              "test": "example",
            },
            "parts": [
              {
                "text": "hi",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        "trigger": "submit-message",
      }
    `);
    });
  });

  describe('resume ongoing stream and return assistant message', () => {
    const controller = new TestResponseController();

    setupTestComponent(
      () => {
        const { messages, status } = useChat({
          id: '123',
          messages: [
            {
              id: 'msg_123',
              role: 'user',
              parts: [{ type: 'text', text: 'hi' }],
            },
          ],
          generateId: mockId(),
          resume: true,
        });

        return (
          <div>
            {messages.map((m, idx) => (
              <div data-testid={`message-${idx}`} key={m.id}>
                {m.role === 'user' ? 'User: ' : 'AI: '}
                {m.parts
                  .map(part => (part.type === 'text' ? part.text : ''))
                  .join('')}
              </div>
            ))}

            <div data-testid="status">{status}</div>
          </div>
        );
      },
      {
        init: TestComponent => {
          server.urls['/api/chat/123/stream'].response = {
            type: 'controlled-stream',
            controller,
          };

          return <TestComponent />;
        },
      },
    );

    it('construct messages from resumed stream', async () => {
      await screen.findByTestId('message-0');
      expect(screen.getByTestId('message-0')).toHaveTextContent('User: hi');

      await waitFor(() => {
        expect(screen.getByTestId('status')).toHaveTextContent('submitted');
      });

      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
      );

      await waitFor(() => {
        expect(screen.getByTestId('status')).toHaveTextContent('streaming');
      });

      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: ',' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: ' world' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: '.' }),
      );
      controller.write(formatChunk({ type: 'text-end', id: '0' }));

      controller.close();

      await screen.findByTestId('message-1');
      expect(screen.getByTestId('message-1')).toHaveTextContent(
        'AI: Hello, world.',
      );

      await waitFor(() => {
        expect(screen.getByTestId('status')).toHaveTextContent('ready');

        expect(server.calls.length).toBeGreaterThan(0);
        const mostRecentCall = server.calls[0];

        const { requestMethod, requestUrl } = mostRecentCall;
        expect(requestMethod).toBe('GET');
        expect(requestUrl).toBe('http://localhost:3000/api/chat/123/stream');
      });
    });
  });

  describe('automatic stream resumption with a shared Chat', () => {
    it('should only reconnect once for multiple useChat consumers', async () => {
      const visibilityState = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue('visible');
      let reconnectCount = 0;
      const chat = new Chat({
        id: 'shared',
        transport: {
          sendMessages: async () =>
            new ReadableStream({
              start(controller) {
                controller.error(new TypeError('network connection lost'));
              },
            }),
          reconnectToStream: async () => {
            reconnectCount++;
            return null;
          },
        },
      });

      function Consumer() {
        useChat({ chat, resume: true });
        return null;
      }

      render(
        <>
          <Consumer />
          <Consumer />
          <Consumer />
        </>,
      );

      await waitFor(() => expect(reconnectCount).toBe(1));

      await act(async () => {
        await chat.sendMessage({ text: 'hi' });
      });
      expect(chat.status).toBe('error');

      visibilityState.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      visibilityState.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));

      await waitFor(() => expect(reconnectCount).toBe(2));
    });

    it('should not reconnect while the original stream is healthy', async () => {
      const visibilityState = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue('visible');
      let originalController!: ReadableStreamDefaultController<UIMessageChunk>;
      let reconnectCount = 0;
      let sendCount = 0;
      const onData = vi.fn();
      const onFinish = vi.fn();
      const sendAutomaticallyWhen = vi
        .fn()
        .mockReturnValueOnce(true)
        .mockReturnValue(false);
      const chat = new Chat({
        id: 'healthy-stream',
        generateId: mockId(),
        transport: {
          sendMessages: async () => {
            sendCount++;

            if (sendCount > 1) {
              return new ReadableStream<UIMessageChunk>({
                start(controller) {
                  controller.enqueue({ type: 'start' });
                  controller.enqueue({ type: 'finish' });
                  controller.close();
                },
              });
            }

            return new ReadableStream<UIMessageChunk>({
              start(controller) {
                originalController = controller;
              },
            });
          },
          reconnectToStream: async () => {
            reconnectCount++;

            if (reconnectCount === 1) {
              return null;
            }

            return new ReadableStream<UIMessageChunk>({
              start(controller) {
                controller.enqueue({
                  type: 'data-progress',
                  data: 'duplicate',
                });
                controller.enqueue({ type: 'finish' });
                controller.close();
              },
            });
          },
        },
        onData,
        onFinish,
        sendAutomaticallyWhen,
      });

      function Consumer() {
        useChat({ chat, resume: true });
        return null;
      }

      render(<Consumer />);
      await waitFor(() => expect(reconnectCount).toBe(1));

      let sendPromise!: Promise<void>;
      await act(async () => {
        sendPromise = chat.sendMessage({ text: 'hi' });
      });
      await act(async () => {
        originalController.enqueue({ type: 'start' });
        originalController.enqueue({
          type: 'data-progress',
          data: 'original',
        });
        originalController.enqueue({ type: 'text-start', id: 'text' });
        originalController.enqueue({
          type: 'text-delta',
          id: 'text',
          delta: 'Hello',
        });
      });
      await waitFor(() => expect(chat.status).toBe('streaming'));

      visibilityState.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      visibilityState.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));

      await act(async () => {});
      expect(reconnectCount).toBe(1);

      await act(async () => {
        originalController.enqueue({ type: 'text-end', id: 'text' });
        originalController.enqueue({ type: 'finish' });
        originalController.close();
        await sendPromise;
      });

      expect(onData).toHaveBeenCalledTimes(1);
      expect(onFinish).toHaveBeenCalledTimes(2);
      expect(sendAutomaticallyWhen).toHaveBeenCalledTimes(2);
      expect(sendCount).toBe(2);
    });

    it('should reconnect when visibility changes before the network error', async () => {
      const visibilityState = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue('visible');
      let originalController!: ReadableStreamDefaultController<UIMessageChunk>;
      let reconnectCount = 0;
      const chat = new Chat({
        id: 'delayed-disconnect',
        generateId: mockId(),
        transport: {
          sendMessages: async () =>
            new ReadableStream<UIMessageChunk>({
              start(controller) {
                originalController = controller;
              },
            }),
          reconnectToStream: async () => {
            reconnectCount++;

            if (reconnectCount === 1) {
              return null;
            }

            return new ReadableStream<UIMessageChunk>({
              start(controller) {
                controller.enqueue({
                  type: 'text-delta',
                  id: 'text',
                  delta: ', world.',
                });
                controller.enqueue({ type: 'text-end', id: 'text' });
                controller.enqueue({ type: 'finish' });
                controller.close();
              },
            });
          },
        },
      });
      const resumeIfDisconnected = vi.spyOn(
        chat as AutomaticallyResumableChat,
        '~resumeStreamIfDisconnected',
      );

      function Consumer() {
        useChat({ chat, resume: true });
        return null;
      }

      render(<Consumer />);
      await waitFor(() => expect(reconnectCount).toBe(1));

      let sendPromise!: Promise<void>;
      await act(async () => {
        sendPromise = chat.sendMessage({ text: 'hi' });
      });
      await vi.waitUntil(() => originalController != null);
      await act(async () => {
        originalController.enqueue({
          type: 'start',
          messageId: 'assistant',
        });
        originalController.enqueue({ type: 'text-start', id: 'text' });
        originalController.enqueue({
          type: 'text-delta',
          id: 'text',
          delta: 'Hello',
        });
      });
      await waitFor(() => expect(chat.status).toBe('streaming'));

      visibilityState.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      visibilityState.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));
      fireEvent(document, new Event('visibilitychange'));
      fireEvent(document, new Event('visibilitychange'));

      expect(resumeIfDisconnected).toHaveBeenCalledOnce();

      await act(async () => {
        originalController.error(new TypeError('network connection lost'));
        await sendPromise;
      });

      await waitFor(() => {
        expect(reconnectCount).toBe(2);
        expect(chat.status).toBe('ready');
        expect(chat.messages.at(-1)?.parts).toEqual([
          {
            type: 'text',
            text: 'Hello, world.',
            state: 'done',
            providerMetadata: undefined,
          },
        ]);
      });
    });

    it.each(['unmounts', 'disables automatic resumption'] as const)(
      'should not reconnect after the last consumer %s while recovery is pending',
      async cleanupMode => {
        const visibilityState = vi
          .spyOn(document, 'visibilityState', 'get')
          .mockReturnValue('visible');
        let originalController!: ReadableStreamDefaultController<UIMessageChunk>;
        let reconnectCount = 0;
        const chat = new Chat({
          id: `cancelled-${cleanupMode}`,
          transport: {
            sendMessages: async () =>
              new ReadableStream<UIMessageChunk>({
                start(controller) {
                  originalController = controller;
                },
              }),
            reconnectToStream: async () => {
              reconnectCount++;
              return null;
            },
          },
        });
        const resumeIfDisconnected = vi.spyOn(
          chat as AutomaticallyResumableChat,
          '~resumeStreamIfDisconnected',
        );

        function Consumer({ resume }: { resume: boolean }) {
          useChat({ chat, resume });
          return null;
        }

        const view = render(<Consumer resume />);
        await waitFor(() => expect(reconnectCount).toBe(1));

        let sendPromise!: Promise<void>;
        await act(async () => {
          sendPromise = chat.sendMessage({ text: 'hi' });
        });
        await vi.waitUntil(() => originalController != null);
        await waitFor(() => expect(chat.status).toBe('submitted'));

        visibilityState.mockReturnValue('hidden');
        fireEvent(document, new Event('visibilitychange'));
        visibilityState.mockReturnValue('visible');
        fireEvent(document, new Event('visibilitychange'));
        expect(resumeIfDisconnected).toHaveBeenCalledOnce();

        if (cleanupMode === 'unmounts') {
          view.unmount();
        } else {
          view.rerender(<Consumer resume={false} />);
        }

        await act(async () => {
          originalController.error(new TypeError('network connection lost'));
          await sendPromise;
        });
        await act(async () => {});

        expect(reconnectCount).toBe(1);
        expect(chat.status).toBe('error');
      },
    );

    it('should preserve non-network errors when document becomes visible', async () => {
      const visibilityState = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue('visible');
      const applicationError = new Error('application failed');
      let originalController!: ReadableStreamDefaultController<UIMessageChunk>;
      let reconnectCount = 0;
      const chat = new Chat({
        id: 'application-error',
        transport: {
          sendMessages: async () =>
            new ReadableStream<UIMessageChunk>({
              start(controller) {
                originalController = controller;
              },
            }),
          reconnectToStream: async () => {
            reconnectCount++;
            return null;
          },
        },
      });

      function Consumer() {
        useChat({ chat, resume: true });
        return null;
      }

      render(<Consumer />);
      await waitFor(() => expect(reconnectCount).toBe(1));

      let sendPromise!: Promise<void>;
      await act(async () => {
        sendPromise = chat.sendMessage({ text: 'hi' });
      });
      await vi.waitUntil(() => originalController != null);
      await act(async () => {
        originalController.error(applicationError);
        await sendPromise;
      });

      expect(chat.status).toBe('error');
      expect(chat.error).toBe(applicationError);

      visibilityState.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      visibilityState.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));

      await act(async () => {});
      expect(reconnectCount).toBe(1);
      expect(chat.status).toBe('error');
      expect(chat.error).toBe(applicationError);
    });

    it('should abort the first reconnect when StrictMode starts another', async () => {
      let reconnectCount = 0;
      const reconnectAbortSignals: AbortSignal[] = [];
      const chat = new Chat({
        id: 'strict-mode',
        transport: {
          sendMessages: async () => new ReadableStream(),
          reconnectToStream: async ({ abortSignal }) => {
            reconnectCount++;
            reconnectAbortSignals.push(abortSignal!);
            return null;
          },
        },
      });

      function Consumer() {
        useChat({ chat, resume: true });
        return null;
      }

      render(
        <React.StrictMode>
          <Consumer />
        </React.StrictMode>,
      );

      await waitFor(() => expect(reconnectCount).toBe(2));
      expect(reconnectAbortSignals[0].aborted).toBe(true);
      expect(reconnectAbortSignals[1].aborted).toBe(false);
    });

    it('should reconnect again after all consumers unmount', async () => {
      let reconnectCount = 0;
      const chat = new Chat({
        id: 'remounted',
        transport: {
          sendMessages: async () => new ReadableStream(),
          reconnectToStream: async () => {
            reconnectCount++;
            return null;
          },
        },
      });

      function Consumer() {
        useChat({ chat, resume: true });
        return null;
      }

      const firstRender = render(<Consumer />);
      await waitFor(() => expect(reconnectCount).toBe(1));

      firstRender.unmount();
      await act(async () => {});

      fireEvent(document, new Event('visibilitychange'));
      expect(reconnectCount).toBe(1);

      render(<Consumer />);
      await waitFor(() => expect(reconnectCount).toBe(2));
    });
  });

  describe('resume with no active stream should not flash submitted status', () => {
    setupTestComponent(
      () => {
        const { messages, status } = useChat({
          id: '123',
          messages: [
            {
              id: 'msg_123',
              role: 'user',
              parts: [{ type: 'text', text: 'hi' }],
            },
          ],
          generateId: mockId(),
          resume: true,
        });

        const statusHistoryRef = useRef<string[]>([]);
        if (statusHistoryRef.current.at(-1) !== status) {
          statusHistoryRef.current.push(status);
        }

        return (
          <div>
            {messages.map((m, idx) => (
              <div data-testid={`message-${idx}`} key={m.id}>
                {m.role === 'user' ? 'User: ' : 'AI: '}
                {m.parts
                  .map(part => (part.type === 'text' ? part.text : ''))
                  .join('')}
              </div>
            ))}

            <div data-testid="status">{status}</div>
            <div data-testid="status-history">
              {statusHistoryRef.current.join(',')}
            </div>
          </div>
        );
      },
      {
        init: TestComponent => {
          server.urls['/api/chat/123/stream'].response = {
            type: 'empty',
            status: 204,
          };

          return <TestComponent />;
        },
      },
    );

    it('should not transition to submitted when no active stream exists', async () => {
      await waitFor(() => {
        expect(server.calls.length).toBe(1);
      });

      expect(screen.getByTestId('status')).toHaveTextContent('ready');
      expect(screen.getByTestId('status-history')).not.toHaveTextContent(
        'submitted',
      );
    });
  });

  describe('resume with server error should set error status without flashing submitted', () => {
    const onErrorCalls: Error[] = [];

    setupTestComponent(
      () => {
        const { status, error } = useChat({
          id: '123',
          messages: [
            {
              id: 'msg_123',
              role: 'user',
              parts: [{ type: 'text', text: 'hi' }],
            },
          ],
          generateId: mockId(),
          resume: true,
          onError(err) {
            onErrorCalls.push(err);
          },
        });

        const statusHistoryRef = useRef<string[]>([]);
        if (statusHistoryRef.current.at(-1) !== status) {
          statusHistoryRef.current.push(status);
        }

        return (
          <div>
            <div data-testid="status">{status}</div>
            <div data-testid="status-history">
              {statusHistoryRef.current.join(',')}
            </div>
            {error && <div data-testid="error">{error.toString()}</div>}
          </div>
        );
      },
      {
        init: TestComponent => {
          server.urls['/api/chat/123/stream'].response = {
            type: 'error',
            status: 500,
            body: 'Internal server error',
          };

          return <TestComponent />;
        },
      },
    );

    beforeEach(() => {
      onErrorCalls.length = 0;
    });

    it('should set error status and call onError', async () => {
      await waitFor(() => {
        expect(screen.getByTestId('status')).toHaveTextContent('error');
      });

      expect(screen.getByTestId('error')).toHaveTextContent(
        'Internal server error',
      );
      expect(screen.getByTestId('status-history')).not.toHaveTextContent(
        'submitted',
      );
      expect(onErrorCalls).toHaveLength(1);
    });
  });

  describe('automatic resumption after document becomes visible', () => {
    const controller = new TestResponseController();

    setupTestComponent(
      () => {
        const { messages, status } = useChat({
          id: '123',
          messages: [
            {
              id: 'msg_123',
              role: 'user',
              parts: [{ type: 'text', text: 'hi' }],
            },
          ],
          generateId: mockId(),
          resume: true,
        });

        return (
          <div>
            {messages.map((message, index) => (
              <div data-testid={`message-${index}`} key={message.id}>
                {message.role === 'user' ? 'User: ' : 'AI: '}
                {message.parts
                  .map(part => (part.type === 'text' ? part.text : ''))
                  .join('')}
              </div>
            ))}
            <div data-testid="status">{status}</div>
          </div>
        );
      },
      {
        init: TestComponent => {
          server.urls['/api/chat/123/stream'].response = ({ callNumber }) =>
            callNumber === 0
              ? {
                  type: 'controlled-stream',
                  controller,
                }
              : {
                  type: 'stream-chunks',
                  chunks: [
                    formatChunk({
                      type: 'text-delta',
                      id: '0',
                      delta: ', world.',
                    }),
                    formatChunk({ type: 'text-end', id: '0' }),
                  ],
                };

          return <TestComponent />;
        },
      },
    );

    it('resumes a disconnected stream when document becomes visible', async () => {
      const visibilityState = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue('visible');

      await waitFor(() => {
        expect(screen.getByTestId('status')).toHaveTextContent('submitted');
      });

      await controller.write(formatChunk({ type: 'text-start', id: '0' }));
      await controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
      );

      await waitFor(() => {
        expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hello');
      });

      visibilityState.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      await controller.error(new TypeError('network connection lost'));

      await waitFor(() => {
        expect(screen.getByTestId('status')).toHaveTextContent('error');
      });

      visibilityState.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));

      await waitFor(
        () => {
          const resumed =
            screen.getByTestId('message-1').textContent ===
              'AI: Hello, world.' &&
            screen.getByTestId('status').textContent === 'ready';

          expect(
            resumed,
            'stream did not automatically resume after the document became visible',
          ).toBe(true);
        },
        { timeout: 1000 },
      );
    });
  });

  describe('stop', () => {
    setupTestComponent(() => {
      const { messages, sendMessage, stop, status } = useChat({
        generateId: mockId(),
      });

      return (
        <div>
          {messages.map((m, idx) => (
            <div data-testid={`message-${idx}`} key={m.id}>
              {m.role === 'user' ? 'User: ' : 'AI: '}
              {m.parts
                .map(part => (part.type === 'text' ? part.text : ''))
                .join('')}
            </div>
          ))}

          <button
            data-testid="do-send"
            onClick={() => {
              sendMessage({
                role: 'user',
                parts: [{ text: 'hi', type: 'text' }],
              });
            }}
          />

          <button data-testid="do-stop" onClick={stop} />

          <p data-testid="status">{status}</p>
        </div>
      );
    });

    it('should show stop response', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      await userEvent.click(screen.getByTestId('do-send'));

      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
      );

      await waitFor(() => {
        expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hello');
        expect(screen.getByTestId('status')).toHaveTextContent('streaming');
      });

      await userEvent.click(screen.getByTestId('do-stop'));

      await waitFor(() => {
        expect(screen.getByTestId('status')).toHaveTextContent('ready');
      });

      await expect(
        controller.write(
          formatChunk({ type: 'text-delta', id: '0', delta: ', world!' }),
        ),
      ).rejects.toThrow();

      await expect(controller.close()).rejects.toThrow();

      expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hello');
      expect(screen.getByTestId('status')).toHaveTextContent('ready');
    });
  });

  describe('throttle', () => {
    const throttleMs = 50;

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    setupTestComponent(() => {
      const [id, setId] = useState('first-id');
      const { error, messages, sendMessage, status, stop } = useChat({
        id,
        throttle: throttleMs,
        generateId: mockId(),
      });
      const [, forceUnrelatedRender] = useState(0);

      return (
        <div>
          <div data-testid="status">{status.toString()}</div>
          {error != null && <div data-testid="error">{error.message}</div>}
          {messages.map((m, idx) => (
            <div data-testid={`message-${idx}`} key={m.id}>
              {m.role === 'user' ? 'User: ' : 'AI: '}
              {m.parts
                .map(part => (part.type === 'text' ? part.text : ''))
                .join('')}
            </div>
          ))}
          <button
            data-testid="do-send"
            onClick={() => {
              sendMessage({ parts: [{ text: 'hi', type: 'text' }] });
            }}
          />
          <button
            data-testid="force-unrelated-render"
            onClick={() => forceUnrelatedRender(count => count + 1)}
          />
          <button
            data-testid="change-chat"
            onClick={() => setId('second-id')}
          />
          <button data-testid="stop" onClick={stop} />
        </div>
      );
    });

    it('should throttle UI updates when throttle is set', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      fireEvent.click(screen.getByTestId('do-send'));
      expect(screen.getByTestId('message-0')).toHaveTextContent('User: hi');

      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hel' }),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(throttleMs + 10);
      });

      expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hel');

      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'lo' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: ' Th' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'ere' }),
      );
      controller.write(formatChunk({ type: 'text-end', id: '0' }));

      expect(screen.getByTestId('message-1')).not.toHaveTextContent(
        'AI: Hello There',
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(throttleMs + 10);
      });

      expect(screen.getByTestId('message-1')).toHaveTextContent(
        'AI: Hello There',
      );
    });

    it('should not publish a new message snapshot during an unrelated render', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      fireEvent.click(screen.getByTestId('do-send'));

      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hel' }),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(throttleMs + 10);
      });

      expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hel');

      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'lo' }),
      );
      fireEvent.click(screen.getByTestId('force-unrelated-render'));

      expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hel');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(throttleMs + 10);
      });

      expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hello');
    });

    it('should publish the final message snapshot with ready status', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      fireEvent.click(screen.getByTestId('do-send'));
      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
      );
      controller.write(formatChunk({ type: 'text-end', id: '0' }));
      controller.close();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(screen.getByTestId('status')).toHaveTextContent('ready');
      expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hello');
    });

    it('should publish the latest message snapshot with error status', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      fireEvent.click(screen.getByTestId('do-send'));
      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
      );
      controller.write(
        formatChunk({ type: 'error', errorText: 'stream failed' }),
      );
      controller.close();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(screen.getByTestId('status')).toHaveTextContent('error');
      expect(screen.getByTestId('error')).toHaveTextContent('stream failed');
      expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hello');
    });

    it('should publish the latest message snapshot when an abort becomes ready', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      fireEvent.click(screen.getByTestId('do-send'));
      await act(async () => {
        await controller.write(formatChunk({ type: 'text-start', id: '0' }));
        await controller.write(
          formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
        );
      });

      expect(screen.queryByTestId('message-1')).not.toBeInTheDocument();

      await act(async () => {
        fireEvent.click(screen.getByTestId('stop'));
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(screen.getByTestId('status')).toHaveTextContent('ready');
      expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hello');
    });

    it('should ignore a delayed publication after changing chats', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      fireEvent.click(screen.getByTestId('do-send'));
      await act(async () => {
        await controller.write(formatChunk({ type: 'text-start', id: '0' }));
        await controller.write(
          formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
        );
      });

      expect(screen.getByTestId('status')).toHaveTextContent('streaming');
      expect(screen.queryByTestId('message-1')).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId('change-chat'));
      expect(screen.queryByTestId('message-0')).not.toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(throttleMs + 10);
      });

      expect(screen.queryByTestId('message-0')).not.toBeInTheDocument();
      await controller.close().catch(() => {});
    });
  });

  describe('experimental_throttle (deprecated)', () => {
    const throttleMs = 50;

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    setupTestComponent(() => {
      const { messages, sendMessage, status } = useChat({
        experimental_throttle: throttleMs,
        generateId: mockId(),
      });

      return (
        <div>
          <div data-testid="status">{status.toString()}</div>
          {messages.map((m, idx) => (
            <div data-testid={`message-${idx}`} key={m.id}>
              {m.role === 'user' ? 'User: ' : 'AI: '}
              {m.parts
                .map(part => (part.type === 'text' ? part.text : ''))
                .join('')}
            </div>
          ))}
          <button
            data-testid="do-send"
            onClick={() => {
              sendMessage({ parts: [{ text: 'hi', type: 'text' }] });
            }}
          />
        </div>
      );
    });

    it('should throttle UI updates when the deprecated experimental_throttle option is set', async () => {
      const controller = new TestResponseController();

      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      fireEvent.click(screen.getByTestId('do-send'));
      expect(screen.getByTestId('message-0')).toHaveTextContent('User: hi');

      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hel' }),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(throttleMs + 10);
      });

      expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hel');

      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'lo' }),
      );
      controller.write(formatChunk({ type: 'text-end', id: '0' }));

      expect(screen.getByTestId('message-1')).not.toHaveTextContent(
        'AI: Hello',
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(throttleMs + 10);
      });

      expect(screen.getByTestId('message-1')).toHaveTextContent('AI: Hello');
    });
  });

  describe('id changes', () => {
    setupTestComponent(
      () => {
        const [id, setId] = React.useState<string>('initial-id');

        const {
          messages,
          sendMessage,
          error,
          status,
          id: idKey,
        } = useChat({
          id,
          generateId: mockId(),
        });

        return (
          <div>
            <div data-testid="id">{idKey}</div>
            <div data-testid="status">{status.toString()}</div>
            {error && <div data-testid="error">{error.toString()}</div>}
            <div data-testid="messages">
              {JSON.stringify(messages, null, 2)}
            </div>
            <button
              data-testid="do-send"
              onClick={() => {
                sendMessage({ parts: [{ text: 'hi', type: 'text' }] });
              }}
            />
            <button
              data-testid="do-change-id"
              onClick={() => {
                setId('second-id');
              }}
            />
          </div>
        );
      },
      {
        init: TestComponent => <TestComponent />,
      },
    );

    it('should update chat instance when the id changes', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'text-start', id: '0' }),
          formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
          formatChunk({ type: 'text-delta', id: '0', delta: ',' }),
          formatChunk({ type: 'text-delta', id: '0', delta: ' world' }),
          formatChunk({ type: 'text-delta', id: '0', delta: '.' }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            id: expect.any(String),
            parts: [
              {
                text: 'hi',
                type: 'text',
              },
            ],
            role: 'user',
          },
          {
            id: 'id-1',
            parts: [
              {
                text: 'Hello, world.',
                type: 'text',
                state: 'done',
              },
            ],
            role: 'assistant',
          },
        ]);
      });
      await userEvent.click(screen.getByTestId('do-change-id'));

      expect(screen.queryByTestId('message-0')).not.toBeInTheDocument();
    });

    it('should abort the previous stream when the id changes', async () => {
      const controller = new TestResponseController();
      const abortStream = vi.spyOn(controller, 'error');
      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      await userEvent.click(screen.getByTestId('do-send'));
      await waitFor(() => {
        expect(screen.getByTestId('status')).toHaveTextContent('submitted');
      });

      await userEvent.click(screen.getByTestId('do-change-id'));

      try {
        await vi.waitUntil(() => abortStream.mock.calls.length > 0, {
          timeout: 1000,
        });
        expect(abortStream).toHaveBeenCalledOnce();
      } finally {
        await controller.close().catch(() => {});
      }
    });
  });

  describe('suspended id changes', () => {
    let requestSignal: AbortSignal | undefined;
    let responseController:
      | ReadableStreamDefaultController<UIMessageChunk>
      | undefined;
    const pending = new Promise<never>(() => {});

    setupTestComponent(
      () => {
        const [id, setId] = React.useState('initial-id');
        const [shouldSuspend, setShouldSuspend] = React.useState(false);
        const {
          sendMessage,
          id: chatId,
          messages,
        } = useChat({
          id,
          generateId: mockId(),
          transport: {
            sendMessages: async ({ abortSignal }) => {
              requestSignal = abortSignal;
              return new ReadableStream<UIMessageChunk>({
                start(controller) {
                  responseController = controller;
                },
              });
            },
            reconnectToStream: async () => null,
          },
        });

        if (shouldSuspend) {
          throw pending;
        }

        return (
          <div>
            <div data-testid="suspended-chat-id">{chatId}</div>
            <div data-testid="suspended-chat-messages">
              {JSON.stringify(messages)}
            </div>
            <button
              data-testid="suspended-chat-send"
              onClick={() => {
                void sendMessage({ parts: [{ text: 'hi', type: 'text' }] });
              }}
            />
            <button
              data-testid="suspended-chat-change-id"
              onClick={() => {
                React.startTransition(() => {
                  setId('second-id');
                  setShouldSuspend(true);
                });
              }}
            />
          </div>
        );
      },
      {
        init: TestComponent => (
          <React.Suspense fallback={<div>Loading</div>}>
            <TestComponent />
          </React.Suspense>
        ),
      },
    );

    it('should keep rendering the active stream before an id change commits', async () => {
      await userEvent.click(screen.getByTestId('suspended-chat-send'));
      await waitFor(() => {
        expect(requestSignal).toBeDefined();
        expect(responseController).toBeDefined();
      });

      await userEvent.click(screen.getByTestId('suspended-chat-change-id'));

      try {
        expect(screen.getByTestId('suspended-chat-id')).toHaveTextContent(
          'initial-id',
        );
        expect(requestSignal?.aborted).toBe(false);

        await act(async () => {
          responseController!.enqueue({ type: 'text-start', id: '0' });
          responseController!.enqueue({
            type: 'text-delta',
            id: '0',
            delta: 'Hello',
          });
        });

        await waitFor(() => {
          expect(
            screen.getByTestId('suspended-chat-messages'),
          ).toHaveTextContent('Hello');
        });
        expect(requestSignal?.aborted).toBe(false);
      } finally {
        responseController!.close();
      }
    });
  });

  describe('undefined id', () => {
    setupTestComponent(
      () => {
        const [renderCount, setRenderCount] = React.useState(0);
        const {
          messages,
          setMessages,
          id: idKey,
        } = useChat({
          id: undefined,
          generateId: mockId(),
        });

        return (
          <div>
            <div data-testid="id">{idKey}</div>
            <div data-testid="render-count">{renderCount}</div>
            <div data-testid="messages">
              {JSON.stringify(messages, null, 2)}
            </div>
            <button
              data-testid="set-message"
              onClick={() => {
                setMessages([
                  {
                    id: 'message-0',
                    role: 'user',
                    parts: [{ text: 'hi', type: 'text' }],
                  },
                ]);
              }}
            />
            <button
              data-testid="rerender"
              onClick={() => {
                setRenderCount(count => count + 1);
              }}
            />
          </div>
        );
      },
      {
        init: TestComponent => <TestComponent />,
      },
    );

    it('should not recreate chat when id is explicitly undefined', async () => {
      const initialId = screen.getByTestId('id').textContent;

      await userEvent.click(screen.getByTestId('set-message'));

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            id: 'message-0',
            role: 'user',
            parts: [{ text: 'hi', type: 'text' }],
          },
        ]);
      });

      await userEvent.click(screen.getByTestId('rerender'));

      expect(screen.getByTestId('id').textContent).toBe(initialId);
      expect(
        JSON.parse(screen.getByTestId('messages').textContent ?? ''),
      ).toStrictEqual([
        {
          id: 'message-0',
          role: 'user',
          parts: [{ text: 'hi', type: 'text' }],
        },
      ]);
    });
  });

  describe('chat instance changes', () => {
    let initialChat: Chat<UIMessage>;

    setupTestComponent(
      () => {
        const [chat, setChat] = React.useState<Chat<UIMessage>>(() => {
          initialChat = new Chat({
            id: 'initial-id',
            generateId: mockId(),
          });
          return initialChat;
        });

        const {
          messages,
          sendMessage,
          error,
          status,
          id: idKey,
        } = useChat({
          chat,
        });

        return (
          <div>
            <div data-testid="id">{idKey}</div>
            <div data-testid="status">{status.toString()}</div>
            {error && <div data-testid="error">{error.toString()}</div>}
            <div data-testid="messages">
              {JSON.stringify(messages, null, 2)}
            </div>
            <button
              data-testid="do-send"
              onClick={() => {
                sendMessage({ parts: [{ text: 'hi', type: 'text' }] });
              }}
            />
            <button
              data-testid="do-change-chat"
              onClick={() => {
                setChat(
                  new Chat({
                    id: 'second-id',
                    generateId: mockId(),
                  }),
                );
              }}
            />
          </div>
        );
      },
      {
        init: TestComponent => <TestComponent />,
      },
    );

    it('should update chat instance when the id changes', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'text-start', id: '0' }),
          formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
          formatChunk({ type: 'text-delta', id: '0', delta: ',' }),
          formatChunk({ type: 'text-delta', id: '0', delta: ' world' }),
          formatChunk({ type: 'text-delta', id: '0', delta: '.' }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            id: expect.any(String),
            parts: [
              {
                text: 'hi',
                type: 'text',
              },
            ],
            role: 'user',
          },
          {
            id: 'id-1',
            parts: [
              {
                text: 'Hello, world.',
                type: 'text',
                state: 'done',
              },
            ],
            role: 'assistant',
          },
        ]);
      });
      await userEvent.click(screen.getByTestId('do-change-chat'));

      expect(screen.queryByTestId('message-0')).not.toBeInTheDocument();
    });

    it('should not stop a caller-managed chat when it is replaced', async () => {
      const stop = vi.spyOn(initialChat, 'stop');

      await userEvent.click(screen.getByTestId('do-change-chat'));

      expect(stop).not.toHaveBeenCalled();
    });

    it('should handle streaming correctly when the id changes', async () => {
      const controller = new TestResponseController();
      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      // First, change the ID
      await userEvent.click(screen.getByTestId('do-change-chat'));

      // Then send a message
      await userEvent.click(screen.getByTestId('do-send'));

      await waitFor(() => {
        expect(screen.getByTestId('status')).toHaveTextContent('submitted');
      });

      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
      );

      // Verify streaming is working - text should appear immediately
      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toContainEqual(
          expect.objectContaining({
            role: 'assistant',
            parts: expect.arrayContaining([
              expect.objectContaining({
                type: 'text',
                text: 'Hello',
              }),
            ]),
          }),
        );
      });

      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: ',' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: ' world' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: '.' }),
      );
      controller.write(formatChunk({ type: 'text-end', id: '0' }));
      controller.close();

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toContainEqual(
          expect.objectContaining({
            role: 'assistant',
            parts: expect.arrayContaining([
              expect.objectContaining({
                type: 'text',
                text: 'Hello, world.',
                state: 'done',
              }),
            ]),
          }),
        );
      });
    });
  });

  describe('streaming with id change from undefined to defined', () => {
    setupTestComponent(
      () => {
        const [id, setId] = React.useState<string | undefined>(undefined);
        const { messages, sendMessage, status } = useChat({
          id,
          generateId: mockId(),
        });

        return (
          <div>
            <div data-testid="status">{status.toString()}</div>
            <div data-testid="messages">
              {JSON.stringify(messages, null, 2)}
            </div>
            <button
              data-testid="change-id"
              onClick={() => {
                setId('chat-123');
              }}
            />
            <button
              data-testid="send-message"
              onClick={() => {
                sendMessage({ parts: [{ text: 'hi', type: 'text' }] });
              }}
            />
          </div>
        );
      },
      {
        init: TestComponent => <TestComponent />,
      },
    );

    it('should handle streaming correctly when id changes from undefined to defined', async () => {
      const controller = new TestResponseController();
      server.urls['/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      // First, change the ID from undefined to 'chat-123'
      await userEvent.click(screen.getByTestId('change-id'));

      // Then send a message
      await userEvent.click(screen.getByTestId('send-message'));

      await waitFor(() => {
        expect(screen.getByTestId('status')).toHaveTextContent('submitted');
      });

      controller.write(formatChunk({ type: 'text-start', id: '0' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
      );

      // Verify streaming is working - text should appear immediately
      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toContainEqual(
          expect.objectContaining({
            role: 'assistant',
            parts: expect.arrayContaining([
              expect.objectContaining({
                type: 'text',
                text: 'Hello',
              }),
            ]),
          }),
        );
      });

      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: ',' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: ' world' }),
      );
      controller.write(
        formatChunk({ type: 'text-delta', id: '0', delta: '.' }),
      );
      controller.write(formatChunk({ type: 'text-end', id: '0' }));
      controller.close();

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toContainEqual(
          expect.objectContaining({
            role: 'assistant',
            parts: expect.arrayContaining([
              expect.objectContaining({
                type: 'text',
                text: 'Hello, world.',
                state: 'done',
              }),
            ]),
          }),
        );
      });
    });
  });

  describe('experimental_queue', () => {
    afterEach(cleanup);

    it('should cancel pending send-now work when switching chats during a tool callback', async () => {
      let releaseTool: () => void = () => {};
      const toolGate = new Promise<void>(resolve => {
        releaseTool = resolve;
      });
      let toolStarted: () => void = () => {};
      const toolEntered = new Promise<void>(resolve => {
        toolStarted = resolve;
      });
      const oldSendMessages = vi.fn(
        async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.enqueue({ type: 'start' });
              controller.enqueue({ type: 'start-step' });
              controller.enqueue({
                type: 'tool-input-available',
                toolCallId: 'call-1',
                toolName: 'hold',
                input: {},
              });
              controller.close();
            },
          }),
      );
      const newSendMessages = vi.fn(
        async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.close();
            },
          }),
      );
      let helpers: ReturnType<typeof useChat>;
      function Test({ tenant }: { tenant: 'old' | 'new' }) {
        helpers = useChat({
          id: tenant,
          transport: {
            sendMessages: tenant === 'old' ? oldSendMessages : newSendMessages,
            reconnectToStream: async () => null,
          },
          experimental_queue: true,
          onToolCall: async () => {
            toolStarted();
            await toolGate;
          },
        });
        return null;
      }

      const view = render(<Test tenant="old" />);
      let sent: Promise<void>;
      await act(async () => {
        sent = helpers.sendMessage({ text: 'old tenant private history' });
        await toolEntered;
      });
      await act(async () => {
        await helpers.sendMessage({ text: 'queued private message' });
      });
      let sendingNow: Promise<void>;
      await act(async () => {
        sendingNow = helpers.experimental_sendQueuedMessageNow(
          helpers.experimental_queuedMessages[0].id,
        );
      });

      view.rerender(<Test tenant="new" />);
      await act(async () => {
        releaseTool();
        await Promise.all([sent, sendingNow]);
      });

      expect(oldSendMessages).toHaveBeenCalledOnce();
      expect(newSendMessages).not.toHaveBeenCalled();
      expect(helpers!.id).toBe('new');
      expect(helpers!.messages).toEqual([]);
    });

    it('should not send the old queue through a new transport after switching chats', async () => {
      const oldControllers: ReadableStreamDefaultController<UIMessageChunk>[] =
        [];
      const newTransportRequests: string[] = [];
      const oldTransport: ChatTransport<UIMessage> = {
        sendMessages: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              oldControllers.push(controller);
            },
          }),
        reconnectToStream: async () => null,
      };
      const newTransport: ChatTransport<UIMessage> = {
        sendMessages: async ({ messages }) => {
          newTransportRequests.push(
            messages
              .map(message =>
                message.parts
                  .map(part => (part.type === 'text' ? part.text : ''))
                  .join(''),
              )
              .join('|'),
          );
          return new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.close();
            },
          });
        },
        reconnectToStream: async () => null,
      };

      let resolveDecision: (value: boolean) => void = () => {};
      const decision = new Promise<boolean>(resolve => {
        resolveDecision = resolve;
      });
      let decisionRequested = false;

      const Test = () => {
        const [tenant, setTenant] = useState<'old' | 'new'>('old');
        const { sendMessage } = useChat({
          id: tenant,
          transport: tenant === 'old' ? oldTransport : newTransport,
          experimental_queue: true,
          sendAutomaticallyWhen: () => {
            decisionRequested = true;
            return decision;
          },
        });

        return (
          <div>
            <button
              data-testid="send-private"
              onClick={() => sendMessage({ text: 'private' })}
            />
            <button
              data-testid="send-queued"
              onClick={() => sendMessage({ text: 'queued private' })}
            />
            <button data-testid="switch" onClick={() => setTenant('new')} />
          </div>
        );
      };

      render(<Test />);

      await userEvent.click(screen.getByTestId('send-private'));
      await vi.waitFor(() => expect(oldControllers).toHaveLength(1));
      await userEvent.click(screen.getByTestId('send-queued'));

      await act(async () => {
        oldControllers[0].enqueue({ type: 'start' });
        oldControllers[0].enqueue({ type: 'finish' });
        oldControllers[0].close();
      });
      await vi.waitFor(() => expect(decisionRequested).toBe(true));

      await userEvent.click(screen.getByTestId('switch'));
      await act(async () => {
        resolveDecision(false);
        await new Promise(resolve => setTimeout(resolve, 50));
      });

      expect(newTransportRequests).toEqual([]);
      expect(oldControllers).toHaveLength(1);
    });

    it('should render queued messages and send them after the response finishes', async () => {
      const controllers: ReadableStreamDefaultController<UIMessageChunk>[] = [];
      const transport: ChatTransport<UIMessage> = {
        sendMessages: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controllers.push(controller);
            },
          }),
        reconnectToStream: async () => null,
      };

      const Test = () => {
        const {
          messages,
          experimental_queuedMessages,
          sendMessage,
          experimental_removeQueuedMessage,
        } = useChat({ transport, experimental_queue: true });

        return (
          <div>
            <div data-testid="messages">
              {messages
                .map(message =>
                  message.parts
                    .map(part => (part.type === 'text' ? part.text : ''))
                    .join(''),
                )
                .join('|')}
            </div>
            <div data-testid="queued">
              {experimental_queuedMessages
                .map(message =>
                  message.parts
                    .map(part => (part.type === 'text' ? part.text : ''))
                    .join(''),
                )
                .join('|')}
            </div>
            <button
              data-testid="send-first"
              onClick={() => sendMessage({ text: 'first' })}
            />
            <button
              data-testid="send-second"
              onClick={() => sendMessage({ text: 'second' })}
            />
            <button
              data-testid="send-third"
              onClick={() => sendMessage({ text: 'third' })}
            />
            <button
              data-testid="remove-third"
              onClick={() =>
                experimental_removeQueuedMessage(
                  experimental_queuedMessages[1].id,
                )
              }
            />
          </div>
        );
      };

      render(<Test />);

      const answer = (index: number, text: string) => {
        const controller = controllers[index];
        controller.enqueue({ type: 'start' });
        controller.enqueue({ type: 'text-start', id: `t-${index}` });
        controller.enqueue({
          type: 'text-delta',
          id: `t-${index}`,
          delta: text,
        });
        controller.enqueue({ type: 'text-end', id: `t-${index}` });
        controller.enqueue({ type: 'finish' });
        controller.close();
      };

      await userEvent.click(screen.getByTestId('send-first'));
      await vi.waitFor(() => expect(controllers).toHaveLength(1));

      await userEvent.click(screen.getByTestId('send-second'));
      await userEvent.click(screen.getByTestId('send-third'));

      await vi.waitFor(() =>
        expect(screen.getByTestId('queued')).toHaveTextContent('second|third'),
      );

      await userEvent.click(screen.getByTestId('remove-third'));
      await vi.waitFor(() =>
        expect(screen.getByTestId('queued')).toHaveTextContent(/^second$/),
      );

      await act(async () => answer(0, 'one'));
      await vi.waitFor(() => expect(controllers).toHaveLength(2));
      await vi.waitFor(() =>
        expect(screen.getByTestId('queued')).toBeEmptyDOMElement(),
      );

      await act(async () => answer(1, 'two'));
      await vi.waitFor(() =>
        expect(screen.getByTestId('messages')).toHaveTextContent(
          'first|one|second|two',
        ),
      );
      expect(controllers).toHaveLength(2);
    });
  });

  describe('experimental_sendSteeringMessage', () => {
    afterEach(cleanup);

    it('should render waiting steering messages until the transport reports the outcome', async () => {
      const controllers: ReadableStreamDefaultController<UIMessageChunk>[] = [];
      const outcomes: Array<
        (outcome: { type: 'delivered' | 'not-delivered' }) => void
      > = [];
      const transport: ChatTransport<UIMessage> = {
        sendMessages: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controllers.push(controller);
            },
          }),
        reconnectToStream: async () => null,
        experimental_steerMessage: () =>
          new Promise(resolve => {
            outcomes.push(resolve);
          }),
      };

      const Test = () => {
        const {
          sendMessage,
          experimental_queuedSteeringMessages,
          experimental_sendSteeringMessage,
        } = useChat({ transport });

        return (
          <div>
            <div data-testid="steering">
              {experimental_queuedSteeringMessages
                .map(message =>
                  message.parts
                    .map(part => (part.type === 'text' ? part.text : ''))
                    .join(''),
                )
                .join('|')}
            </div>
            <button
              data-testid="send"
              onClick={() => sendMessage({ text: 'first' })}
            />
            <button
              data-testid="steer"
              onClick={() =>
                experimental_sendSteeringMessage({ text: 'paris texas' })
              }
            />
          </div>
        );
      };

      render(<Test />);

      await userEvent.click(screen.getByTestId('send'));
      await vi.waitFor(() => expect(controllers).toHaveLength(1));

      await userEvent.click(screen.getByTestId('steer'));
      await vi.waitFor(() => expect(outcomes).toHaveLength(1));
      await vi.waitFor(() =>
        expect(screen.getByTestId('steering')).toHaveTextContent('paris texas'),
      );

      await act(async () => {
        outcomes[0]({ type: 'delivered' });
      });
      await vi.waitFor(() =>
        expect(screen.getByTestId('steering')).toBeEmptyDOMElement(),
      );

      await act(async () => {
        controllers[0].enqueue({ type: 'start' });
        controllers[0].enqueue({ type: 'finish' });
        controllers[0].close();
      });

      expect(controllers).toHaveLength(1);
    });

    it('should send a waiting steering message now and remove it through the transport', async () => {
      const controllers: ReadableStreamDefaultController<UIMessageChunk>[] = [];
      const steers: Array<{ id: string; interrupt: boolean | undefined }> = [];
      const removes: string[] = [];
      const transport: ChatTransport<UIMessage> = {
        sendMessages: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controllers.push(controller);
            },
          }),
        reconnectToStream: async () => null,
        experimental_steerMessage: ({ message, interrupt }) => {
          steers.push({ id: message.id, interrupt });
          return new Promise(() => {});
        },
        experimental_removeSteeringMessage: async ({ messageId }) => {
          removes.push(messageId);
        },
      };

      const Test = () => {
        const {
          sendMessage,
          experimental_queuedSteeringMessages,
          experimental_sendSteeringMessage,
          experimental_sendQueuedSteeringMessageNow,
          experimental_removeQueuedSteeringMessage,
        } = useChat({ transport });

        return (
          <div>
            <div data-testid="steering">
              {experimental_queuedSteeringMessages
                .map(message => message.id)
                .join('|')}
            </div>
            <button
              data-testid="send"
              onClick={() => sendMessage({ text: 'first' })}
            />
            <button
              data-testid="steer"
              onClick={() =>
                experimental_sendSteeringMessage({ text: 'paris texas' })
              }
            />
            <button
              data-testid="send-now"
              onClick={() =>
                experimental_sendQueuedSteeringMessageNow(
                  experimental_queuedSteeringMessages[0].id,
                )
              }
            />
            <button
              data-testid="remove"
              onClick={() =>
                experimental_removeQueuedSteeringMessage(
                  experimental_queuedSteeringMessages[0].id,
                )
              }
            />
          </div>
        );
      };

      render(<Test />);

      await userEvent.click(screen.getByTestId('send'));
      await vi.waitFor(() => expect(controllers).toHaveLength(1));
      await userEvent.click(screen.getByTestId('steer'));
      await vi.waitFor(() => expect(steers).toHaveLength(1));
      const id = steers[0].id;
      await vi.waitFor(() =>
        expect(screen.getByTestId('steering')).toHaveTextContent(id),
      );

      await userEvent.click(screen.getByTestId('send-now'));
      await vi.waitFor(() => expect(steers).toHaveLength(2));
      expect(steers).toEqual([
        { id, interrupt: undefined },
        { id, interrupt: true },
      ]);

      await userEvent.click(screen.getByTestId('remove'));
      await vi.waitFor(() => expect(removes).toEqual([id]));
      await vi.waitFor(() =>
        expect(screen.getByTestId('steering')).toBeEmptyDOMElement(),
      );

      await act(async () => {
        controllers[0].enqueue({ type: 'start' });
        controllers[0].enqueue({ type: 'finish' });
        controllers[0].close();
      });
    });

    it('should not send a message that was not delivered through a new transport after switching chats', async () => {
      const oldControllers: ReadableStreamDefaultController<UIMessageChunk>[] =
        [];
      const oldOutcomes: Array<
        (outcome: { type: 'delivered' | 'not-delivered' }) => void
      > = [];
      const newSendMessages = vi.fn(
        async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.close();
            },
          }),
      );
      const newSteerMessage = vi.fn(async () => ({
        type: 'delivered' as const,
      }));
      const oldTransport: ChatTransport<UIMessage> = {
        sendMessages: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              oldControllers.push(controller);
            },
          }),
        reconnectToStream: async () => null,
        experimental_steerMessage: () =>
          new Promise(resolve => {
            oldOutcomes.push(resolve);
          }),
      };
      const newTransport: ChatTransport<UIMessage> = {
        sendMessages: newSendMessages,
        reconnectToStream: async () => null,
        experimental_steerMessage: newSteerMessage,
      };

      let helpers: ReturnType<typeof useChat>;
      function Test({ tenant }: { tenant: 'old' | 'new' }) {
        helpers = useChat({
          id: tenant,
          transport: tenant === 'old' ? oldTransport : newTransport,
        });
        return null;
      }

      const view = render(<Test tenant="old" />);
      let sent: Promise<void>;
      let steered: Promise<void>;
      await act(async () => {
        sent = helpers.sendMessage({ text: 'old tenant private history' });
      });
      await vi.waitFor(() => expect(oldControllers).toHaveLength(1));
      await act(async () => {
        steered = helpers.experimental_sendSteeringMessage({
          text: 'old tenant private steer',
        });
      });
      await vi.waitFor(() => expect(oldOutcomes).toHaveLength(1));

      view.rerender(<Test tenant="new" />);
      await act(async () => {
        oldOutcomes[0]({ type: 'not-delivered' });
        await Promise.all([sent, steered]);
        await new Promise(resolve => setTimeout(resolve, 50));
      });

      expect(oldControllers).toHaveLength(1);
      expect(newSendMessages).not.toHaveBeenCalled();
      expect(newSteerMessage).not.toHaveBeenCalled();
      expect(helpers!.id).toBe('new');
      expect(helpers!.experimental_queuedSteeringMessages).toEqual([]);
      expect(helpers!.messages).toEqual([]);
    });
  });
});
