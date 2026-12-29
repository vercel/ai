import { APICallError } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';
import {
  convertArrayToReadableStream,
  mockId,
} from '@ai-sdk/provider-utils/test';
import {
  createTestServer,
  TestResponseController,
} from '@ai-sdk/test-server/with-vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InvalidArgumentError } from '../error/invalid-argument-error';
import type { UIMessageChunk } from '../ui-message-stream/ui-message-chunks';
import { createResolvablePromise } from '../util/create-resolvable-promise';
import {
  AbstractChat,
  type ChatInit,
  type ChatState,
  type ChatStatus,
} from './chat';
import { DefaultChatTransport } from './default-chat-transport';
import { lastAssistantMessageIsCompleteWithApprovalResponses } from './last-assistant-message-is-complete-with-approval-responses';
import { lastAssistantMessageIsCompleteWithToolCalls } from './last-assistant-message-is-complete-with-tool-calls';
import type { ChatTransport } from './chat-transport';
import type { UIMessage } from './ui-messages';
import { validateUIMessages } from './validate-ui-messages';

class TestChatState<
  UI_MESSAGE extends UIMessage,
> implements ChatState<UI_MESSAGE> {
  history: UI_MESSAGE[][] = [];
  errorHistory: Array<Error | undefined> = [];

  status: ChatStatus = 'ready';
  messages: UI_MESSAGE[];
  private currentError: Error | undefined = undefined;

  constructor(initialMessages: UI_MESSAGE[] = []) {
    this.messages = initialMessages;
    this.history.push(structuredClone(initialMessages));
  }

  pushMessage = (message: UI_MESSAGE) => {
    this.messages = this.messages.concat(message);
    this.history.push(structuredClone(this.messages));
  };

  popMessage = () => {
    this.messages = this.messages.slice(0, -1);
    this.history.push(structuredClone(this.messages));
  };

  replaceMessage = (index: number, message: UI_MESSAGE) => {
    this.messages = [
      ...this.messages.slice(0, index),
      message,
      ...this.messages.slice(index + 1),
    ];
    this.history.push(structuredClone(this.messages));
  };

  snapshot = <T>(value: T): T => value;

  get error() {
    return this.currentError;
  }

  set error(error: Error | undefined) {
    this.currentError = error;
    this.errorHistory.push(error);
  }
}

class TestChat extends AbstractChat<UIMessage> {
  constructor(init: ChatInit<UIMessage>) {
    super({
      ...init,
      state: new TestChatState(init.messages ?? []),
    });
  }

  get history() {
    return (this.state as TestChatState<UIMessage>).history;
  }
}

class TestChatWithState extends AbstractChat<UIMessage> {}

class SnapshottingTestChatState extends TestChatState<UIMessage> {
  replaceMessage = (index: number, message: UIMessage) => {
    this.messages = [
      ...this.messages.slice(0, index),
      this.snapshot(message),
      ...this.messages.slice(index + 1),
    ];
    this.history.push(structuredClone(this.messages));
  };

  snapshot = <T>(value: T): T => structuredClone(value);
}

function formatChunk(part: UIMessageChunk) {
  return `data: ${JSON.stringify(part)}\n\n`;
}

function getMessageText(message: UIMessage | undefined) {
  return (
    message?.parts
      .filter(part => part.type === 'text')
      .map(part => part.text)
      .join('') ?? ''
  );
}

const server = createTestServer({
  'http://localhost:3000/api/chat': {},
});

describe('Chat', () => {
  describe('id generation', () => {
    it('generates the default id only on first access and keeps it stable', () => {
      const generateId = vi.fn(mockId());
      const chat = new TestChat({ generateId });

      expect(generateId).not.toHaveBeenCalled();
      const id = chat.id;
      expect(id).toBe('id-0');
      expect(chat.id).toBe(id);
      expect(generateId).toHaveBeenCalledOnce();
    });

    it.each(['existing-chat', ''])('preserves the explicit id %j', id => {
      const generateId = vi.fn(mockId());
      const chat = new TestChat({ id, generateId });

      expect(chat.id).toBe(id);
      expect(generateId).not.toHaveBeenCalled();
    });

    it('uses the same lazily generated id for sending and resuming', async () => {
      const sendMessages = vi.fn(
        async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.close();
            },
          }),
      );
      const reconnectToStream = vi.fn(async () => null);
      const generateId = vi.fn(mockId());
      const chat = new TestChat({
        generateId,
        transport: { sendMessages, reconnectToStream },
      });

      expect(generateId).not.toHaveBeenCalled();
      await chat.resumeStream();
      expect(reconnectToStream).toHaveBeenCalledWith(
        expect.objectContaining({ chatId: 'id-0' }),
      );

      await chat.sendMessage({ text: 'Hello' });
      expect(sendMessages).toHaveBeenCalledWith(
        expect.objectContaining({ chatId: 'id-0' }),
      );
      expect(chat.id).toBe('id-0');
    });
  });

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('disposes the configured transport', async () => {
    const close = vi.fn();
    const transport = {
      close,
      sendMessages: async () => new ReadableStream<UIMessageChunk>(),
      reconnectToStream: async () => null,
    } satisfies ChatTransport<UIMessage>;
    const chat = new TestChat({ transport });

    await chat.dispose();

    expect(close).toHaveBeenCalledOnce();
  });

  describe('send a simple message', () => {
    let chat: TestChat;
    let letOnFinishArgs: any[] = [];

    beforeEach(async () => {
      server.urls['http://localhost:3000/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'start' }),
          formatChunk({ type: 'start-step' }),
          formatChunk({ type: 'text-start', id: 'text-1' }),
          formatChunk({
            type: 'text-delta',
            id: 'text-1',
            delta: 'Hello',
          }),
          formatChunk({ type: 'text-delta', id: 'text-1', delta: ',' }),
          formatChunk({
            type: 'text-delta',
            id: 'text-1',
            delta: ' world',
          }),
          formatChunk({ type: 'text-delta', id: 'text-1', delta: '.' }),
          formatChunk({ type: 'text-end', id: 'text-1' }),
          formatChunk({ type: 'finish-step' }),
          formatChunk({
            type: 'finish',
            finishReason: 'stop',
          }),
        ],
      };

      const finishPromise = createResolvablePromise<void>();
      letOnFinishArgs = [];

      chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        onFinish: (...args) => {
          letOnFinishArgs = args;
          return finishPromise.resolve();
        },
      });

      chat.sendMessage({
        text: 'Hello, world!',
      });

      await finishPromise.promise;
    });

    it('should call onFinish with message and messages', async () => {
      expect(letOnFinishArgs).toMatchInlineSnapshot(`
        [
          {
            "finishReason": "stop",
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
                    "text": "Hello, world!",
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

    it('should send the messages to the API', async () => {
      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(
        `
        {
          "id": "123",
          "messages": [
            {
              "id": "id-0",
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "trigger": "submit-message",
        }
      `,
      );
    });

    it('should return the correct final messages', async () => {
      expect(chat.messages).toMatchInlineSnapshot(`
      [
        {
          "id": "id-0",
          "metadata": undefined,
          "parts": [
            {
              "text": "Hello, world!",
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
      ]
    `);
    });

    it('should update the messages during the streaming', async () => {
      expect(chat.history).toMatchInlineSnapshot(`
        [
          [],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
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
                  "state": "streaming",
                  "text": "",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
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
                  "state": "streaming",
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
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
                  "state": "streaming",
                  "text": "Hello,",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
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
                  "state": "streaming",
                  "text": "Hello, world",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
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
                  "state": "streaming",
                  "text": "Hello, world.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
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
        ]
      `);
    });
  });

  describe('regenerate', () => {
    it('throws InvalidArgumentError when the message is not found', async () => {
      const chat = new TestChat({
        id: '123',
        messages: [],
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
      });

      const error = await chat
        .regenerate({ messageId: 'missing-message' })
        .catch(error => error);

      expect(InvalidArgumentError.isInstance(error)).toBe(true);
      expect(chat.status).toBe('ready');
      expect(error).toMatchObject({
        name: 'AI_InvalidArgumentError',
        parameter: 'messageId',
        value: 'missing-message',
        message:
          'Invalid argument for parameter messageId: message missing-message not found',
      });
    });

    it('preserves a preceding assistant message', async () => {
      server.urls['http://localhost:3000/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'start' }),
          formatChunk({ type: 'text-start', id: 'text-1' }),
          formatChunk({
            type: 'text-delta',
            id: 'text-1',
            delta: 'regenerated target',
          }),
          formatChunk({ type: 'text-end', id: 'text-1' }),
          formatChunk({ type: 'finish', finishReason: 'stop' }),
        ],
      };

      const initialMessages = [
        {
          id: 'user',
          role: 'user',
          parts: [{ type: 'text', text: 'prompt' }],
        },
        {
          id: 'assistant-parent',
          role: 'assistant',
          parts: [{ type: 'text', text: 'parent' }],
        },
        {
          id: 'assistant-target',
          role: 'assistant',
          parts: [{ type: 'text', text: 'target' }],
        },
      ] satisfies UIMessage[];
      const expectedRequestMessages = structuredClone(
        initialMessages.slice(0, 2),
      );
      const expectedAssistantParent = structuredClone(initialMessages[1]);

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        messages: initialMessages,
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
      });

      await chat.regenerate({ messageId: 'assistant-target' });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        trigger: 'regenerate-message',
        messageId: 'assistant-target',
        messages: expectedRequestMessages,
      });
      expect(chat.messages).toMatchObject([
        initialMessages[0],
        expectedAssistantParent,
        {
          id: 'id-0',
          role: 'assistant',
          parts: [{ type: 'text', text: 'regenerated target' }],
        },
      ]);
    });

    it('transitions status to submitted synchronously and prevents duplicate requests from status guards', async () => {
      let requests = 0;
      const chat = new TestChat({
        id: 'chat',
        messages: [
          {
            id: 'u1',
            role: 'user',
            parts: [{ type: 'text', text: 'hi' }],
          },
        ],
        transport: {
          sendMessages: async () => {
            requests++;
            return new ReadableStream<UIMessageChunk>({
              start: controller => controller.close(),
            });
          },
          reconnectToStream: async () => null,
        },
      });

      const pending: Array<Promise<void>> = [];
      const answerIfReady = () => {
        if (chat.status === 'ready' && chat.lastMessage?.role === 'user') {
          pending.push(chat.regenerate({ messageId: 'u1' }));
        }
      };

      answerIfReady();
      expect(chat.status).toBe('submitted');
      answerIfReady();

      await Promise.all(pending);
      expect(chat.status).toBe('ready');
      expect(requests).toBe(1);
    });

    it('transitions status to submitted synchronously when experimental_queue is enabled and idle', async () => {
      let requests = 0;
      const chat = new TestChat({
        id: 'chat-queued',
        experimental_queue: true,
        messages: [
          {
            id: 'u1',
            role: 'user',
            parts: [{ type: 'text', text: 'hi' }],
          },
        ],
        transport: {
          sendMessages: async () => {
            requests++;
            return new ReadableStream<UIMessageChunk>({
              start: controller => controller.close(),
            });
          },
          reconnectToStream: async () => null,
        },
      });

      const regenerated = chat.regenerate({ messageId: 'u1' });
      expect(chat.status).toBe('submitted');

      await regenerated;
      expect(chat.status).toBe('ready');
      expect(requests).toBe(1);
    });
  });

  describe('replace message', () => {
    it('transitions status to submitted synchronously when replacing a message with parts', async () => {
      let requests = 0;
      const chat = new TestChat({
        id: 'chat-replace',
        messages: [
          {
            id: 'u1',
            role: 'user',
            parts: [{ type: 'text', text: 'hi' }],
          },
        ],
        transport: {
          sendMessages: async () => {
            requests++;
            return new ReadableStream<UIMessageChunk>({
              start: controller => controller.close(),
            });
          },
          reconnectToStream: async () => null,
        },
      });

      const replaced = chat.sendMessage({
        messageId: 'u1',
        parts: [{ type: 'text', text: 'updated' }],
      });
      expect(chat.status).toBe('submitted');

      await replaced;
      expect(chat.status).toBe('ready');
      expect(requests).toBe(1);
    });
    it('throws InvalidArgumentError when the message is not found', async () => {
      const chat = new TestChat({
        id: '123',
        messages: [],
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
      });

      const error = await chat
        .sendMessage({
          text: 'updated prompt',
          messageId: 'missing-message',
        })
        .catch(error => error);

      expect(InvalidArgumentError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        name: 'AI_InvalidArgumentError',
        parameter: 'message.messageId',
        value: 'missing-message',
        message:
          'Invalid argument for parameter message.messageId: message with id missing-message not found',
      });
    });

    it('throws InvalidArgumentError when the message is not a user message', async () => {
      const chat = new TestChat({
        id: '123',
        messages: [
          {
            id: 'assistant-message',
            role: 'assistant',
            parts: [{ type: 'text', text: 'response' }],
          },
        ],
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
      });

      const error = await chat
        .sendMessage({
          text: 'updated prompt',
          messageId: 'assistant-message',
        })
        .catch(error => error);

      expect(InvalidArgumentError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        name: 'AI_InvalidArgumentError',
        parameter: 'message.messageId',
        value: 'assistant-message',
        message:
          'Invalid argument for parameter message.messageId: message with id assistant-message is not a user message',
      });
    });
  });

  describe('send handle a disconnected response stream', () => {
    let chat: TestChat;
    let letOnFinishArgs: any[] = [];

    beforeEach(async () => {
      const controller = new TestResponseController();

      server.urls['http://localhost:3000/api/chat'].response = {
        type: 'controlled-stream',
        controller,
      };

      const finishPromise = createResolvablePromise<void>();
      letOnFinishArgs = [];

      chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        onFinish: (...args) => {
          letOnFinishArgs = args;
          return finishPromise.resolve();
        },
      });

      chat.sendMessage({
        text: 'Hello, world!',
      });

      controller.write(formatChunk({ type: 'start' }));
      controller.write(formatChunk({ type: 'start-step' }));
      controller.write(formatChunk({ type: 'text-start', id: 'text-1' }));
      controller.write(
        formatChunk({ type: 'text-delta', id: 'text-1', delta: 'Hello' }),
      );

      // wait until the stream is consumed before sending the error
      while ((chat.messages[1]?.parts[1] as any)?.text !== 'Hello') {
        await vi.advanceTimersByTimeAsync(0);
      }

      controller.error(new TypeError('fetch failed'));

      await finishPromise.promise;
    });

    it('should call onFinish with message and messages', async () => {
      expect(letOnFinishArgs).toMatchInlineSnapshot(`
        [
          {
            "finishReason": undefined,
            "isAbort": false,
            "isDisconnect": true,
            "isError": true,
            "message": {
              "id": "id-1",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Hello",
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
                    "text": "Hello, world!",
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
                    "state": "streaming",
                    "text": "Hello",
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

    it('should return the correct final messages', async () => {
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "state": "streaming",
                "text": "Hello",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should update the messages during the streaming', async () => {
      expect(chat.history).toMatchInlineSnapshot(`
        [
          [],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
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
                  "state": "streaming",
                  "text": "",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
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
                  "state": "streaming",
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
        ]
      `);
    });
  });

  describe('DefaultChatTransport resume after disconnect', () => {
    const prefix: UIMessageChunk[] = [
      { type: 'start', messageId: 'answer-1' },
      { type: 'start-step' },
      { type: 'reasoning-start', id: 'reasoning-1' },
      { type: 'reasoning-delta', id: 'reasoning-1', delta: 'Thinking' },
      { type: 'text-start', id: 'text-1' },
      { type: 'text-delta', id: 'text-1', delta: 'Hello' },
    ];
    const suffix: UIMessageChunk[] = [
      { type: 'reasoning-delta', id: 'reasoning-1', delta: ' done.' },
      { type: 'reasoning-end', id: 'reasoning-1' },
      { type: 'text-delta', id: 'text-1', delta: ' world!' },
      { type: 'text-end', id: 'text-1' },
      { type: 'finish-step' },
      { type: 'finish' },
    ];

    async function disconnectAndResume(
      resumedChunks: UIMessageChunk[],
      resumeStreamIsReplay?: boolean,
    ) {
      const received = createResolvablePromise<void>();
      const onFinish = vi.fn();
      const fetch = vi.fn<FetchFunction>(async (_url, init) => {
        if (init?.method !== 'POST') {
          return new Response(resumedChunks.map(formatChunk).join(''));
        }

        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  [
                    ...prefix,
                    {
                      type: 'data-checkpoint',
                      data: null,
                      transient: true,
                    } satisfies UIMessageChunk,
                  ]
                    .map(formatChunk)
                    .join(''),
                ),
              );
              void received.promise.then(() => {
                controller.error(new TypeError('network connection lost'));
              });
            },
          }),
        );
      });
      const chat = new TestChat({
        transport: new DefaultChatTransport({ fetch, resumeStreamIsReplay }),
        onData: () => received.resolve(),
        onFinish,
      });

      await chat.sendMessage({ text: 'Hello' });
      expect(chat.status).toBe('error');
      expect(onFinish).toHaveBeenCalledWith(
        expect.objectContaining({ isDisconnect: true }),
      );
      expect(chat.lastMessage?.parts).toHaveLength(3);

      await chat.resumeStream();

      expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual([
        'POST',
        'GET',
      ]);
      expect(chat.error).toBeUndefined();
      expect(chat.status).toBe('ready');
      expect(chat.messages).toHaveLength(2);
      expect(chat.lastMessage).toEqual({
        id: 'answer-1',
        role: 'assistant',
        metadata: undefined,
        parts: [
          { type: 'step-start' },
          {
            type: 'reasoning',
            id: 'reasoning-1',
            text: 'Thinking done.',
            state: 'done',
            providerMetadata: undefined,
          },
          {
            type: 'text',
            text: 'Hello world!',
            state: 'done',
            providerMetadata: undefined,
          },
        ],
      });
    }

    it.each(['answer-1', undefined])(
      'rebuilds replayed parts with start message ID %s',
      async messageId => {
        await disconnectAndResume([
          { type: 'start', messageId },
          ...prefix.slice(1),
          ...suffix,
        ]);
      },
    );

    it('preserves active parts when resuming with only remaining chunks', async () => {
      await disconnectAndResume(suffix);
    });

    it('allows a continuation endpoint to send a start without resetting parts', async () => {
      await disconnectAndResume(
        [{ type: 'start', messageId: 'answer-1' }, ...suffix],
        false,
      );
    });
  });

  it.each([
    'network connection lost',
    'Failed to fetch',
    'network error',
    'NetworkError when attempting to fetch resource.',
    'fetch failed',
    'Load failed',
    'Error in input stream',
  ])(
    'should continue an active text part after a disconnect with "%s"',
    async errorMessage => {
      const onFinish = vi.fn();
      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        onFinish,
        transport: {
          sendMessages: async () => {
            const chunks: UIMessageChunk[] = [
              { type: 'start', messageId: 'assistant-1' },
              { type: 'start-step' },
              { type: 'text-start', id: 'text-1' },
              { type: 'text-delta', id: 'text-1', delta: 'Hello' },
            ];
            let index = 0;

            return new ReadableStream<UIMessageChunk>({
              pull(controller) {
                if (index < chunks.length) {
                  controller.enqueue(chunks[index++]);
                } else {
                  controller.error(new TypeError(errorMessage));
                }
              },
            });
          },
          reconnectToStream: async () =>
            new ReadableStream<UIMessageChunk>({
              start(controller) {
                controller.enqueue({
                  type: 'text-delta',
                  id: 'text-1',
                  delta: ' and loved well',
                });
                controller.enqueue({ type: 'text-end', id: 'text-1' });
                controller.enqueue({ type: 'finish-step' });
                controller.enqueue({ type: 'finish', finishReason: 'stop' });
                controller.close();
              },
            }),
        },
      });

      await chat.sendMessage({ text: 'Continue the response.' });

      expect(chat.status).toBe('error');
      expect(onFinish).toHaveBeenCalledWith(
        expect.objectContaining({ isDisconnect: true, isError: true }),
      );
      expect(chat.messages.at(-1)?.parts).toEqual([
        { type: 'step-start' },
        {
          type: 'text',
          text: 'Hello',
          state: 'streaming',
          providerMetadata: undefined,
        },
      ]);

      chat.clearError();
      await chat.resumeStream();

      expect(chat.status).toBe('ready');
      expect(chat.messages.at(-1)?.parts).toEqual([
        { type: 'step-start' },
        {
          type: 'text',
          text: 'Hello and loved well',
          state: 'done',
          providerMetadata: undefined,
        },
      ]);
    },
  );

  it('should wait for an active response to disconnect before resuming', async () => {
    let responseController!: ReadableStreamDefaultController<UIMessageChunk>;
    const reconnectToStream = vi.fn(
      async () =>
        new ReadableStream<UIMessageChunk>({
          start(controller) {
            controller.enqueue({
              type: 'text-delta',
              id: 'text-1',
              delta: ', world.',
            });
            controller.enqueue({ type: 'text-end', id: 'text-1' });
            controller.enqueue({ type: 'finish' });
            controller.close();
          },
        }),
    );
    const chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: {
        sendMessages: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              responseController = controller;
            },
          }),
        reconnectToStream,
      },
    });

    const sendPromise = chat.sendMessage({ text: 'hi' });
    await vi.waitUntil(() => responseController != null);
    responseController.enqueue({
      type: 'start',
      messageId: 'assistant-1',
    });
    responseController.enqueue({ type: 'text-start', id: 'text-1' });
    responseController.enqueue({
      type: 'text-delta',
      id: 'text-1',
      delta: 'Hello',
    });
    await vi.waitUntil(() => chat.status === 'streaming');

    const resumePromise = chat['~resumeStreamIfDisconnected']();
    expect(reconnectToStream).not.toHaveBeenCalled();

    responseController.error(new TypeError('network connection lost'));
    await Promise.all([sendPromise, resumePromise]);

    expect(reconnectToStream).toHaveBeenCalledOnce();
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

  it('should not resume an active response after a non-network error', async () => {
    let responseController!: ReadableStreamDefaultController<UIMessageChunk>;
    const reconnectToStream = vi.fn(async () => null);
    const applicationError = new Error('application failed');
    const chat = new TestChat({
      id: '123',
      transport: {
        sendMessages: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              responseController = controller;
            },
          }),
        reconnectToStream,
      },
    });

    const sendPromise = chat.sendMessage({ text: 'hi' });
    await vi.waitUntil(() => responseController != null);
    const resumePromise = chat['~resumeStreamIfDisconnected']();

    responseController.error(applicationError);
    await Promise.all([sendPromise, resumePromise]);

    expect(reconnectToStream).not.toHaveBeenCalled();
    expect(chat.status).toBe('error');
    expect(chat.error).toBe(applicationError);
  });

  describe('send handle a stop and an aborted response stream', () => {
    let chat: TestChat;
    let letOnFinishArgs: any[] = [];
    let isAborted = false;
    let statusAfterStop: ChatStatus;
    let onFinishCalledAfterStop = false;

    beforeEach(async () => {
      let controller: ReadableStreamDefaultController<UIMessageChunk>;
      const responseStream = new ReadableStream<UIMessageChunk>({
        start: controllerArg => {
          controller = controllerArg;

          controller.enqueue({ type: 'start' });
          controller.enqueue({ type: 'start-step' });
          controller.enqueue({ type: 'text-start', id: 'text-1' });
          controller.enqueue({
            type: 'text-delta',
            id: 'text-1',
            delta: 'Hello',
          });
        },
      });

      const finishPromise = createResolvablePromise<void>();
      letOnFinishArgs = [];

      chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: {
          sendMessages: async options => {
            options.abortSignal?.addEventListener('abort', () => {
              isAborted = true;
              controller.error(new DOMException('Aborted', 'AbortError'));
            });
            return responseStream;
          },
          reconnectToStream: () => {
            throw new Error('not implemented');
          },
        },
        onFinish: (...args) => {
          letOnFinishArgs = args;
          return finishPromise.resolve();
        },
      });

      chat.sendMessage({
        text: 'Hello, world!',
      });

      // wait until the stream is consumed before sending the error
      while ((chat.messages[1]?.parts[1] as any)?.text !== 'Hello') {
        await vi.advanceTimersByTimeAsync(0);
      }

      await chat.stop();
      statusAfterStop = chat.status;
      onFinishCalledAfterStop = letOnFinishArgs.length > 0;

      await finishPromise.promise;
    });

    it('should have been aborted', async () => {
      expect(isAborted).toBe(true);
    });

    it('should finish the request pipeline before stop resolves', async () => {
      expect(statusAfterStop).toBe('ready');
      expect(onFinishCalledAfterStop).toBe(true);
    });

    it('should call onFinish with message and messages', async () => {
      expect(letOnFinishArgs).toMatchInlineSnapshot(`
        [
          {
            "finishReason": undefined,
            "isAbort": true,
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
                  "state": "streaming",
                  "text": "Hello",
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
                    "text": "Hello, world!",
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
                    "state": "streaming",
                    "text": "Hello",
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

    it('should return the correct final messages', async () => {
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "state": "streaming",
                "text": "Hello",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should update the messages during the streaming', async () => {
      expect(chat.history).toMatchInlineSnapshot(`
        [
          [],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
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
                  "state": "streaming",
                  "text": "",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
          [
            {
              "id": "id-0",
              "metadata": undefined,
              "parts": [
                {
                  "text": "Hello, world!",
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
                  "state": "streaming",
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ],
        ]
      `);
    });
  });

  it('should not send automatically after a response is stopped', async () => {
    let sendCount = 0;
    const responseStream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: 'start' });
        controller.enqueue({ type: 'start-step' });
        controller.enqueue({ type: 'text-start', id: 'text-1' });
        controller.enqueue({
          type: 'text-delta',
          id: 'text-1',
          delta: 'Hello',
        });
      },
    });

    const chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: {
        sendMessages: async () => {
          sendCount++;
          return responseStream;
        },
        reconnectToStream: () => {
          throw new Error('not implemented');
        },
      },
      sendAutomaticallyWhen: () => true,
    });

    const sendPromise = chat.sendMessage({ text: 'Hello, world!' });

    while ((chat.messages[1]?.parts[1] as any)?.text !== 'Hello') {
      await vi.advanceTimersByTimeAsync(0);
    }

    await chat.stop();
    await sendPromise;

    expect(sendCount).toBe(1);
    expect(chat.status).toBe('ready');
  });

  it('should wait for a pending tool callback and its message update before stop resolves', async () => {
    const callbackStarted = createResolvablePromise<void>();
    const callbackCanFinish = createResolvablePromise<void>();
    const toolOutputFinished = createResolvablePromise<void>();
    const events: string[] = [];
    let toolOutputError: unknown;
    let chat: TestChat;

    const responseStream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: 'start' });
        controller.enqueue({ type: 'start-step' });
        controller.enqueue({
          type: 'tool-input-available',
          toolCallId: 'tool-call-0',
          toolName: 'test-tool',
          input: { testArg: 'test-value' },
        });
      },
    });

    chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: {
        sendMessages: async () => responseStream,
        reconnectToStream: () => {
          throw new Error('not implemented');
        },
      },
      onToolCall: async () => {
        events.push('tool-callback-started');
        callbackStarted.resolve();
        await callbackCanFinish.promise;

        void Promise.resolve(
          chat.addToolOutput({
            tool: 'test-tool',
            toolCallId: 'tool-call-0',
            output: 'test-output',
          }),
        ).then(
          () => {
            events.push('tool-output-finished');
            toolOutputFinished.resolve();
          },
          (error: unknown) => {
            toolOutputError = error;
            toolOutputFinished.resolve();
          },
        );
      },
    });

    const sendPromise = chat.sendMessage({ text: 'Hello, world!' });
    await callbackStarted.promise;

    let stopSettled = false;
    const stopPromise = chat.stop().then(() => {
      stopSettled = true;
      events.push('stop-finished');
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(stopSettled).toBe(false);

    callbackCanFinish.resolve();
    await stopPromise;

    chat.messages = [];
    await Promise.all([sendPromise, toolOutputFinished.promise]);
    await vi.advanceTimersByTimeAsync(0);

    expect(toolOutputError).toBeUndefined();
    expect(events).toEqual([
      'tool-callback-started',
      'tool-output-finished',
      'stop-finished',
    ]);
    expect(chat.messages).toEqual([]);
  });

  it('should not restart the chat from a tool output queued while stopping', async () => {
    const callbackStarted = createResolvablePromise<void>();
    const callbackCanFinish = createResolvablePromise<void>();
    let sendCount = 0;
    let secondResponseController:
      | ReadableStreamDefaultController<UIMessageChunk>
      | undefined;
    let chat: TestChat;

    const responseStream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: 'start' });
        controller.enqueue({ type: 'start-step' });
        controller.enqueue({
          type: 'tool-input-available',
          toolCallId: 'tool-call-0',
          toolName: 'test-tool',
          input: { testArg: 'test-value' },
        });
      },
    });

    chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: {
        sendMessages: async () => {
          sendCount++;

          if (sendCount === 1) {
            return responseStream;
          }

          return new ReadableStream<UIMessageChunk>({
            start(controller) {
              secondResponseController = controller;
            },
          });
        },
        reconnectToStream: () => {
          throw new Error('not implemented');
        },
      },
      onToolCall: async () => {
        callbackStarted.resolve();
        await callbackCanFinish.promise;

        void chat.addToolOutput({
          tool: 'test-tool',
          toolCallId: 'tool-call-0',
          output: 'test-output',
        });
      },
      sendAutomaticallyWhen: () => true,
    });

    const sendPromise = chat.sendMessage({ text: 'Hello, world!' });
    await callbackStarted.promise;

    const stopPromise = chat.stop();
    callbackCanFinish.resolve();
    await stopPromise;

    chat.messages = [];

    secondResponseController?.enqueue({ type: 'start' });
    secondResponseController?.enqueue({ type: 'start-step' });
    secondResponseController?.enqueue({ type: 'text-start', id: 'text-1' });
    secondResponseController?.enqueue({
      type: 'text-delta',
      id: 'text-1',
      delta: 'after stop',
    });
    secondResponseController?.close();

    await sendPromise;
    await vi.advanceTimersByTimeAsync(0);

    expect(sendCount).toBe(1);
    expect((chat as any).activeResponse).toBeUndefined();
    expect(chat.status).toBe('ready');
    expect(chat.messages).toEqual([]);
  });

  it('should not send a message when stopped during message preparation', async () => {
    const sendMessages = vi.fn(async () => new ReadableStream());
    const chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: {
        sendMessages,
        reconnectToStream: () => {
          throw new Error('not implemented');
        },
      },
    });

    const sendPromise = chat.sendMessage({ text: 'Hello, world!' });
    await chat.stop();
    await sendPromise;

    expect(sendMessages).not.toHaveBeenCalled();
    expect(chat.messages).toEqual([]);
    expect(chat.status).toBe('ready');
  });

  it('should stop updating messages when a resumed stream is stopped', async () => {
    const nextChunk = createResolvablePromise<void>();
    let reconnectAbortSignal: AbortSignal | undefined;
    let isCancelled = false;

    const resumeStream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: 'start' });
        controller.enqueue({ type: 'start-step' });
        controller.enqueue({ type: 'text-start', id: 'text-1' });
        controller.enqueue({
          type: 'text-delta',
          id: 'text-1',
          delta: 'before stop',
        });
      },
      async pull(controller) {
        await nextChunk.promise;

        try {
          controller.enqueue({
            type: 'text-delta',
            id: 'text-1',
            delta: ' after stop',
          });
          controller.close();
        } catch {
          // the stream was cancelled while the pull was pending
        }
      },
      cancel() {
        isCancelled = true;
      },
    });

    const chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: {
        sendMessages: async () => new ReadableStream(),
        reconnectToStream: async options => {
          reconnectAbortSignal = options.abortSignal;
          return resumeStream;
        },
      },
      onFinish: () => {},
    });

    const resumePromise = chat.resumeStream();

    while ((chat.messages[0]?.parts[1] as any)?.text !== 'before stop') {
      await vi.advanceTimersByTimeAsync(0);
    }

    await chat.stop();
    nextChunk.resolve();
    await resumePromise;

    expect(reconnectAbortSignal?.aborted).toBe(true);
    expect(isCancelled).toBe(true);
    expect((chat.messages[0]?.parts[1] as any)?.text).toBe('before stop');
  });

  it('should stop a resumed stream while reconnection is pending', async () => {
    const reconnectResult =
      createResolvablePromise<ReadableStream<UIMessageChunk>>();
    let reconnectAbortSignal: AbortSignal | undefined;
    let isCancelled = false;

    const chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: {
        sendMessages: async () => new ReadableStream(),
        reconnectToStream: async options => {
          reconnectAbortSignal = options.abortSignal;
          return reconnectResult.promise;
        },
      },
      onFinish: () => {},
    });

    const resumePromise = chat.resumeStream();

    expect(chat.status).toBe('ready');
    const stopPromise = chat.stop();
    expect(reconnectAbortSignal?.aborted).toBe(true);

    reconnectResult.resolve(
      new ReadableStream<UIMessageChunk>({
        start(controller) {
          controller.enqueue({ type: 'start' });
          controller.enqueue({ type: 'start-step' });
          controller.enqueue({ type: 'text-start', id: 'text-1' });
          controller.enqueue({
            type: 'text-delta',
            id: 'text-1',
            delta: 'after stop',
          });
        },
        cancel() {
          isCancelled = true;
        },
      }),
    );

    await stopPromise;
    await resumePromise;

    expect(isCancelled).toBe(true);
    expect(chat.messages).toEqual([]);
    expect(chat.status).toBe('ready');
  });

  it('should only apply the latest overlapping resumed stream', async () => {
    const reconnectResults = [
      createResolvablePromise<ReadableStream<UIMessageChunk>>(),
      createResolvablePromise<ReadableStream<UIMessageChunk>>(),
    ];
    const reconnectAbortSignals: AbortSignal[] = [];
    let reconnectCount = 0;
    let firstStreamCancelled = false;

    const chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: {
        sendMessages: async () => new ReadableStream(),
        reconnectToStream: async options => {
          reconnectAbortSignals.push(options.abortSignal!);
          return reconnectResults[reconnectCount++].promise;
        },
      },
      onFinish: () => {},
    });

    const firstResumePromise = chat.resumeStream();
    const secondResumePromise = chat.resumeStream();

    expect(reconnectAbortSignals[0].aborted).toBe(true);
    expect(reconnectAbortSignals[1].aborted).toBe(false);

    reconnectResults[0].resolve(
      new ReadableStream<UIMessageChunk>({
        start(controller) {
          controller.enqueue({ type: 'start' });
          controller.enqueue({ type: 'start-step' });
          controller.enqueue({ type: 'text-start', id: 'text-1' });
          controller.enqueue({
            type: 'text-delta',
            id: 'text-1',
            delta: 'stale',
          });
        },
        cancel() {
          firstStreamCancelled = true;
        },
      }),
    );
    reconnectResults[1].resolve(
      new ReadableStream<UIMessageChunk>({
        start(controller) {
          controller.enqueue({ type: 'start' });
          controller.enqueue({ type: 'start-step' });
          controller.enqueue({ type: 'text-start', id: 'text-1' });
          controller.enqueue({
            type: 'text-delta',
            id: 'text-1',
            delta: 'latest',
          });
          controller.enqueue({ type: 'text-end', id: 'text-1' });
          controller.enqueue({ type: 'finish-step' });
          controller.enqueue({ type: 'finish', finishReason: 'stop' });
          controller.close();
        },
      }),
    );

    await Promise.all([firstResumePromise, secondResumePromise]);

    expect(firstStreamCancelled).toBe(true);
    expect(chat.messages).toHaveLength(1);
    expect((chat.messages[0].parts[1] as any).text).toBe('latest');
    expect(chat.status).toBe('ready');
  });

  it('should publish the latest error after repeated failed resume attempts', async () => {
    const reconnectErrors = [
      new Error('first reconnect failure'),
      new Error('second reconnect failure'),
    ];
    const state = new TestChatState<UIMessage>();
    const onError = vi.fn();
    let reconnectCount = 0;

    const chat = new TestChatWithState({
      id: '123',
      state,
      transport: {
        sendMessages: async () => {
          throw new Error('not implemented');
        },
        reconnectToStream: async () => {
          throw reconnectErrors[reconnectCount++];
        },
      },
      onError,
    });

    await chat.resumeStream();
    await chat.resumeStream();

    expect(chat.status).toBe('error');
    expect(chat.error).toBe(reconnectErrors[1]);
    expect(state.errorHistory).toEqual(reconnectErrors);
    expect(onError.mock.calls).toEqual([
      [reconnectErrors[0]],
      [reconnectErrors[1]],
    ]);
  });

  it('should include the metadata of text message', async () => {
    server.urls['http://localhost:3000/api/chat'].response = {
      type: 'stream-chunks',
      chunks: [
        formatChunk({ type: 'start' }),
        formatChunk({ type: 'start-step' }),
        formatChunk({ type: 'text-start', id: 'text-1' }),
        formatChunk({
          type: 'text-delta',
          id: 'text-1',
          delta: 'Hello, world.',
        }),
        formatChunk({ type: 'text-end', id: 'text-1' }),
        formatChunk({ type: 'finish-step' }),
        formatChunk({
          type: 'finish',
          finishReason: 'stop',
        }),
      ],
    };

    const finishPromise = createResolvablePromise<void>();

    const chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: new DefaultChatTransport({
        api: 'http://localhost:3000/api/chat',
      }),
      onFinish: () => finishPromise.resolve(),
    });

    chat.sendMessage({
      text: 'Hello, world!',
      metadata: { someData: true },
    });

    await finishPromise.promise;

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(
      `
      {
        "id": "123",
        "messages": [
          {
            "id": "id-0",
            "metadata": {
              "someData": true,
            },
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        "trigger": "submit-message",
      }
    `,
    );

    expect(chat.messages).toMatchInlineSnapshot(`
      [
        {
          "id": "id-0",
          "metadata": {
            "someData": true,
          },
          "parts": [
            {
              "text": "Hello, world!",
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
      ]
    `);

    expect(chat.history).toMatchInlineSnapshot(`
      [
        [],
        [
          {
            "id": "id-0",
            "metadata": {
              "someData": true,
            },
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        [
          {
            "id": "id-0",
            "metadata": {
              "someData": true,
            },
            "parts": [
              {
                "text": "Hello, world!",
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
                "state": "streaming",
                "text": "",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ],
        [
          {
            "id": "id-0",
            "metadata": {
              "someData": true,
            },
            "parts": [
              {
                "text": "Hello, world!",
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
                "state": "streaming",
                "text": "Hello, world.",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ],
        [
          {
            "id": "id-0",
            "metadata": {
              "someData": true,
            },
            "parts": [
              {
                "text": "Hello, world!",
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
      ]
    `);
  });

  it('should replace an existing user message', async () => {
    server.urls['http://localhost:3000/api/chat'].response = {
      type: 'stream-chunks',
      chunks: [
        formatChunk({ type: 'start' }),
        formatChunk({ type: 'start-step' }),
        formatChunk({ type: 'text-start', id: 'text-1' }),
        formatChunk({
          type: 'text-delta',
          id: 'text-1',
          delta: 'Hello',
        }),
        formatChunk({ type: 'text-delta', id: 'text-1', delta: ',' }),
        formatChunk({
          type: 'text-delta',
          id: 'text-1',
          delta: ' world',
        }),
        formatChunk({ type: 'text-delta', id: 'text-1', delta: '.' }),
        formatChunk({ type: 'text-end', id: 'text-1' }),
        formatChunk({ type: 'finish-step' }),
        formatChunk({ type: 'finish' }),
      ],
    };

    const finishPromise = createResolvablePromise<void>();

    const chat = new TestChat({
      id: '123',
      generateId: mockId({ prefix: 'newid' }),
      transport: new DefaultChatTransport({
        api: 'http://localhost:3000/api/chat',
      }),
      onFinish: () => finishPromise.resolve(),
      messages: [
        {
          id: 'id-0',
          role: 'user',
          parts: [{ text: 'Hi!', type: 'text' }],
        },
        {
          id: 'id-1',
          role: 'assistant',
          parts: [{ text: 'How can I help you?', type: 'text', state: 'done' }],
        },
      ],
    });

    chat.sendMessage({
      text: 'Hello, world!',
      messageId: 'id-0',
    });

    await finishPromise.promise;

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(
      `
      {
        "id": "123",
        "messageId": "id-0",
        "messages": [
          {
            "id": "id-0",
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        "trigger": "submit-message",
      }
    `,
    );

    expect(chat.messages).toMatchInlineSnapshot(`
      [
        {
          "id": "id-0",
          "metadata": undefined,
          "parts": [
            {
              "text": "Hello, world!",
              "type": "text",
            },
          ],
          "role": "user",
        },
        {
          "id": "newid-0",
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
      ]
    `);

    expect(chat.history).toMatchInlineSnapshot(`
      [
        [
          {
            "id": "id-0",
            "parts": [
              {
                "text": "Hi!",
                "type": "text",
              },
            ],
            "role": "user",
          },
          {
            "id": "id-1",
            "parts": [
              {
                "state": "done",
                "text": "How can I help you?",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ],
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
          {
            "id": "newid-0",
            "metadata": undefined,
            "parts": [
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "streaming",
                "text": "",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ],
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
          {
            "id": "newid-0",
            "metadata": undefined,
            "parts": [
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "streaming",
                "text": "Hello",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ],
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
          {
            "id": "newid-0",
            "metadata": undefined,
            "parts": [
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "streaming",
                "text": "Hello,",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ],
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
          {
            "id": "newid-0",
            "metadata": undefined,
            "parts": [
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "streaming",
                "text": "Hello, world",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ],
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
          {
            "id": "newid-0",
            "metadata": undefined,
            "parts": [
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "streaming",
                "text": "Hello, world.",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ],
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
                "type": "text",
              },
            ],
            "role": "user",
          },
          {
            "id": "newid-0",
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
      ]
    `);
  });

  it('should use an explicitly provided ID when replacing a user message', async () => {
    server.urls['http://localhost:3000/api/chat'].response = {
      type: 'stream-chunks',
      chunks: [
        formatChunk({ type: 'start' }),
        formatChunk({ type: 'start-step' }),
        formatChunk({ type: 'finish-step' }),
        formatChunk({ type: 'finish' }),
      ],
    };

    const finishPromise = createResolvablePromise<void>();
    const chat = new TestChat({
      id: '123',
      transport: new DefaultChatTransport({
        api: 'http://localhost:3000/api/chat',
      }),
      onFinish: () => finishPromise.resolve(),
      messages: [
        {
          id: 'id-0',
          role: 'user',
          parts: [{ text: 'Hi!', type: 'text' }],
        },
      ],
    });

    chat.sendMessage({
      id: 'replacement-id',
      parts: [{ text: 'Hello, world!', type: 'text' }],
      messageId: 'id-0',
    });

    await finishPromise.promise;

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      messageId: 'id-0',
      messages: [
        {
          id: 'replacement-id',
          role: 'user',
          parts: [{ text: 'Hello, world!', type: 'text' }],
        },
      ],
    });
    expect(chat.messages[0].id).toBe('replacement-id');
  });

  it('should reject when onFinish throws', async () => {
    const onFinishError = new Error('onFinish failed');
    const chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: {
        sendMessages: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.enqueue({ type: 'start' });
              controller.enqueue({ type: 'start-step' });
              controller.enqueue({ type: 'finish-step' });
              controller.enqueue({ type: 'finish', finishReason: 'stop' });
              controller.close();
            },
          }),
        reconnectToStream: async () => null,
      },
      onFinish: () => {
        throw onFinishError;
      },
    });

    await expect(chat.sendMessage({ text: 'Hello, world!' })).rejects.toBe(
      onFinishError,
    );
    expect((chat as any).activeResponse).toBeUndefined();
  });

  it.each([
    {
      name: 'a message id',
      chunk: { type: 'start', messageId: 'response-id' } as const,
    },
    {
      name: 'message metadata',
      chunk: {
        type: 'start',
        messageMetadata: { model: 'test-model' },
      } as const,
    },
    {
      name: 'no message fields',
      chunk: { type: 'start' } as const,
    },
  ])(
    'should remain submitted after a start chunk with $name until content arrives',
    async ({ chunk }) => {
      let controller!: ReadableStreamDefaultController<UIMessageChunk>;
      const startProcessed = createResolvablePromise<void>();
      const contentProcessed = createResolvablePromise<void>();
      const stream = new ReadableStream<UIMessageChunk>({
        start(streamController) {
          controller = streamController;
        },
      });

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: {
          sendMessages: async () => stream,
          reconnectToStream: async () => null,
        },
      });

      const sendPromise = chat.sendMessage({ text: 'Hello' });

      controller.enqueue(chunk);
      controller.enqueue({
        get type() {
          startProcessed.resolve();
          return 'start-step' as const;
        },
      });

      await startProcessed.promise;

      expect(chat.status).toBe('submitted');

      controller.enqueue({ type: 'text-start', id: 'text-1' });
      controller.enqueue({
        get type() {
          contentProcessed.resolve();
          return 'start-step' as const;
        },
      });

      await contentProcessed.promise;

      expect(chat.status).toBe('streaming');

      controller.enqueue({ type: 'text-end', id: 'text-1' });
      controller.enqueue({ type: 'finish', finishReason: 'stop' });
      controller.close();

      await sendPromise;
    },
  );

  it('should update a streaming response in place after a later message is appended', async () => {
    let controller!: ReadableStreamDefaultController<UIMessageChunk>;
    const stream = new ReadableStream<UIMessageChunk>({
      start(streamController) {
        controller = streamController;
      },
    });
    const chat = new TestChatWithState({
      state: new SnapshottingTestChatState(),
      generateId: mockId(),
      transport: {
        sendMessages: async () => stream,
        reconnectToStream: async () => null,
      },
    });

    const sendPromise = chat.sendMessage({ text: 'first question' });
    controller.enqueue({ type: 'start', messageId: 'reply-1' });
    controller.enqueue({ type: 'text-start', id: 'text-1' });
    controller.enqueue({
      type: 'text-delta',
      id: 'text-1',
      delta: 'Hel',
    });

    await vi.waitFor(() => {
      expect(
        getMessageText(chat.messages.find(message => message.id === 'reply-1')),
      ).toBe('Hel');
    });

    chat.messages = [
      ...chat.messages,
      {
        id: 'user-2',
        role: 'user',
        parts: [{ type: 'text', text: 'follow-up' }],
      },
    ];

    controller.enqueue({
      type: 'text-delta',
      id: 'text-1',
      delta: 'lo',
    });
    controller.enqueue({ type: 'text-end', id: 'text-1' });
    controller.enqueue({ type: 'finish' });
    controller.close();
    await sendPromise;

    expect(chat.messages.map(message => message.id)).toEqual([
      expect.any(String),
      'reply-1',
      'user-2',
    ]);
    expect(chat.messages[0].role).toBe('user');
    expect(getMessageText(chat.messages[0])).toBe('first question');
    expect(getMessageText(chat.messages[1])).toBe('Hello');
  });

  it('should update an earlier streaming response after preceding messages are removed', async () => {
    let controller!: ReadableStreamDefaultController<UIMessageChunk>;
    const stream = new ReadableStream<UIMessageChunk>({
      start(streamController) {
        controller = streamController;
      },
    });
    const chat = new TestChatWithState({
      state: new SnapshottingTestChatState([
        {
          id: 'user-before',
          role: 'user',
          parts: [{ type: 'text', text: 'Run the approved tool.' }],
        },
        {
          id: 'assistant-1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-weather',
              toolCallId: 'call-1',
              state: 'approval-responded',
              input: { city: 'Tokyo' },
              approval: { id: 'approval-1', approved: true },
            },
          ],
        },
        {
          id: 'user-later',
          role: 'user',
          parts: [{ type: 'text', text: 'Keep this message.' }],
        },
        {
          id: 'assistant-later',
          role: 'assistant',
          parts: [{ type: 'text', text: 'This is a later response.' }],
        },
      ]),
      generateId: mockId(),
      transport: {
        sendMessages: async () => stream,
        reconnectToStream: async () => null,
      },
    });

    const sendPromise = chat.sendMessage();
    controller.enqueue({ type: 'text-start', id: 'text-1' });
    controller.enqueue({
      type: 'text-delta',
      id: 'text-1',
      delta: 'Hel',
    });

    await vi.waitFor(() => {
      expect(
        getMessageText(
          chat.messages.find(message => message.id === 'assistant-1'),
        ),
      ).toBe('Hel');
    });

    chat.messages = chat.messages.filter(
      message => message.id !== 'user-before',
    );

    controller.enqueue({
      type: 'text-delta',
      id: 'text-1',
      delta: 'lo',
    });
    controller.enqueue({ type: 'text-end', id: 'text-1' });
    controller.enqueue({ type: 'finish' });
    controller.close();
    await sendPromise;

    expect(chat.messages.map(message => message.id)).toEqual([
      'assistant-1',
      'user-later',
      'assistant-later',
    ]);
    expect(getMessageText(chat.messages[0])).toBe('Hello');
    expect(getMessageText(chat.messages[1])).toBe('Keep this message.');
  });

  it('should update a renamed earlier response after preceding messages are removed before streaming starts', async () => {
    let controller!: ReadableStreamDefaultController<UIMessageChunk>;
    const stream = new ReadableStream<UIMessageChunk>({
      start(streamController) {
        controller = streamController;
      },
    });
    const chat = new TestChatWithState({
      state: new SnapshottingTestChatState([
        {
          id: 'user-before',
          role: 'user',
          parts: [{ type: 'text', text: 'Run the approved tool.' }],
        },
        {
          id: 'assistant-1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-weather',
              toolCallId: 'call-1',
              state: 'approval-responded',
              input: { city: 'Tokyo' },
              approval: { id: 'approval-1', approved: true },
            },
          ],
        },
        {
          id: 'user-later',
          role: 'user',
          parts: [{ type: 'text', text: 'Keep this message.' }],
        },
        {
          id: 'assistant-later',
          role: 'assistant',
          parts: [{ type: 'text', text: 'This is a later response.' }],
        },
      ]),
      generateId: mockId(),
      transport: {
        sendMessages: async () => stream,
        reconnectToStream: async () => null,
      },
    });

    const sendPromise = chat.sendMessage();

    chat.messages = chat.messages.filter(
      message => message.id !== 'user-before',
    );

    controller.enqueue({ type: 'start', messageId: 'renamed-assistant' });
    controller.enqueue({ type: 'text-start', id: 'text-1' });
    controller.enqueue({
      type: 'text-delta',
      id: 'text-1',
      delta: 'Hello',
    });
    controller.enqueue({ type: 'text-end', id: 'text-1' });
    controller.enqueue({ type: 'finish' });
    controller.close();
    await sendPromise;

    expect(chat.messages.map(message => message.id)).toEqual([
      'renamed-assistant',
      'user-later',
      'assistant-later',
    ]);
    expect(getMessageText(chat.messages[0])).toBe('Hello');
    expect(getMessageText(chat.messages[1])).toBe('Keep this message.');
  });

  it('should handle error parts', async () => {
    server.urls['http://localhost:3000/api/chat'].response = {
      type: 'stream-chunks',
      chunks: [
        formatChunk({ type: 'start' }),
        formatChunk({ type: 'error', errorText: 'test-error' }),
      ],
    };

    const errorPromise = createResolvablePromise<void>();

    const chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: new DefaultChatTransport({
        api: 'http://localhost:3000/api/chat',
      }),
      onError: () => errorPromise.resolve(),
    });

    chat.sendMessage({
      text: 'Hello, world!',
    });

    await errorPromise.promise;

    expect(chat.error).toMatchInlineSnapshot(`[Error: test-error]`);
    expect(chat.status).toBe('error');
  });

  it('should not copy the previous assistant message when resuming a stream', async () => {
    const state = new TestChatState<UIMessage>([
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'What was the previous result?' }],
      },
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'The previous result was 42.' }],
      },
    ]);
    state.snapshot = <T>(value: T): T => structuredClone(value);

    const chat = new TestChatWithState({
      id: '123',
      state,
      generateId: mockId(),
      transport: {
        sendMessages: async () => {
          throw new Error('not implemented');
        },
        reconnectToStream: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.enqueue({
                type: 'start',
                messageId: 'assistant-2',
              });
              controller.enqueue({ type: 'text-start', id: 'text-1' });
              controller.enqueue({
                type: 'text-delta',
                id: 'text-1',
                delta: 'The resumed result is 43.',
              });
              controller.enqueue({ type: 'text-end', id: 'text-1' });
              controller.enqueue({ type: 'finish' });
              controller.close();
            },
          }),
      },
    });

    await chat.resumeStream();

    expect(chat.messages).toMatchInlineSnapshot(`
      [
        {
          "id": "user-1",
          "parts": [
            {
              "text": "What was the previous result?",
              "type": "text",
            },
          ],
          "role": "user",
        },
        {
          "id": "assistant-1",
          "parts": [
            {
              "text": "The previous result was 42.",
              "type": "text",
            },
          ],
          "role": "assistant",
        },
        {
          "id": "assistant-2",
          "metadata": undefined,
          "parts": [
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "The resumed result is 43.",
              "type": "text",
            },
          ],
          "role": "assistant",
        },
      ]
    `);
  });

  it('should start a separate resumed message after an answered approval', async () => {
    const previousMessage: UIMessage = {
      id: 'assistant-1',
      role: 'assistant',
      metadata: { label: 'previous response' },
      parts: [
        { type: 'text', text: 'Please approve.' },
        {
          type: 'tool-updateProduct',
          toolCallId: 'call-1',
          state: 'approval-responded',
          input: { price: 12 },
          approval: { id: 'approval-1', approved: true },
        },
      ],
    };
    const state = new TestChatState<UIMessage>([previousMessage]);
    state.snapshot = <T>(value: T): T => structuredClone(value);

    const chat = new TestChatWithState({
      id: '123',
      state,
      generateId: mockId(),
      transport: {
        sendMessages: async () => {
          throw new Error('not implemented');
        },
        reconnectToStream: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.enqueue({ type: 'start', messageId: 'assistant-2' });
              controller.enqueue({ type: 'text-start', id: 'text-1' });
              controller.enqueue({
                type: 'text-delta',
                id: 'text-1',
                delta: 'Updated.',
              });
              controller.enqueue({ type: 'text-end', id: 'text-1' });
              controller.enqueue({ type: 'finish' });
              controller.close();
            },
          }),
      },
    });

    await chat.resumeStream();

    expect(chat.error).toBeUndefined();
    expect(chat.status).toBe('ready');
    expect(chat.messages).toHaveLength(2);
    expect(chat.messages[0]).toEqual(previousMessage);
    expect(chat.messages[1]).toEqual({
      id: 'assistant-2',
      role: 'assistant',
      metadata: undefined,
      parts: [
        expect.objectContaining({
          type: 'text',
          state: 'done',
          text: 'Updated.',
        }),
      ],
    });
  });

  it.each([undefined, 'assistant-1'])(
    'should resume an approved tool result in the existing assistant message with start ID %s',
    async messageId => {
      const state = new TestChatState<UIMessage>([
        {
          id: 'user-1',
          role: 'user',
          parts: [{ type: 'text', text: 'Set the price to 12' }],
        },
        {
          id: 'assistant-1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-updateProduct',
              toolCallId: 'call-1',
              state: 'approval-requested',
              input: { price: 12 },
              approval: { id: 'approval-1' },
            },
          ],
        },
      ]);
      state.snapshot = <T>(value: T): T => structuredClone(value);

      const chat = new TestChatWithState({
        id: '123',
        state,
        generateId: mockId(),
        transport: {
          sendMessages: async () => {
            throw new Error('not implemented');
          },
          reconnectToStream: async () =>
            new ReadableStream<UIMessageChunk>({
              start(controller) {
                if (messageId != null) {
                  controller.enqueue({ type: 'start', messageId });
                }
                controller.enqueue({
                  type: 'tool-output-available',
                  toolCallId: 'call-1',
                  output: { price: 12 },
                });
                controller.enqueue({ type: 'text-start', id: 'text-1' });
                controller.enqueue({
                  type: 'text-delta',
                  id: 'text-1',
                  delta: 'Updated.',
                });
                controller.enqueue({ type: 'text-end', id: 'text-1' });
                controller.enqueue({ type: 'finish' });
                controller.close();
              },
            }),
        },
      });

      await chat.addToolApprovalResponse({ id: 'approval-1', approved: true });
      expect(chat.messages[1].parts[0]).toMatchObject({
        state: 'approval-responded',
      });

      await chat.resumeStream();

      expect(chat.error).toBeUndefined();
      expect(chat.status).toBe('ready');
      expect(chat.messages).toHaveLength(2);
      expect(chat.messages[1].id).toBe('assistant-1');
      expect(chat.messages[1].parts).toEqual([
        expect.objectContaining({
          type: 'tool-updateProduct',
          toolCallId: 'call-1',
          state: 'output-available',
          input: { price: 12 },
          output: { price: 12 },
          approval: expect.objectContaining({
            id: 'approval-1',
            approved: true,
          }),
        }),
        expect.objectContaining({
          type: 'text',
          state: 'done',
          text: 'Updated.',
        }),
      ]);
    },
  );

  it.each([undefined, 'assistant-1'])(
    'should resume a provider-executed tool result in the existing assistant message with start ID %s',
    async messageId => {
      const state = new TestChatState<UIMessage>([
        {
          id: 'user-1',
          role: 'user',
          parts: [{ type: 'text', text: 'Set the price to 12' }],
        },
        {
          id: 'assistant-1',
          role: 'assistant',
          parts: [
            {
              type: 'tool-updateProduct',
              toolCallId: 'call-1',
              state: 'input-available',
              input: { price: 12 },
              providerExecuted: true,
            },
          ],
        },
      ]);
      state.snapshot = <T>(value: T): T => structuredClone(value);

      const chat = new TestChatWithState({
        id: '123',
        state,
        generateId: mockId(),
        transport: {
          sendMessages: async () => {
            throw new Error('not implemented');
          },
          reconnectToStream: async () =>
            new ReadableStream<UIMessageChunk>({
              start(controller) {
                if (messageId != null) {
                  controller.enqueue({ type: 'start', messageId });
                }
                controller.enqueue({
                  type: 'tool-output-available',
                  toolCallId: 'call-1',
                  output: { price: 12 },
                  providerExecuted: true,
                });
                controller.enqueue({ type: 'finish' });
                controller.close();
              },
            }),
        },
      });

      await chat.resumeStream();

      expect(chat.error).toBeUndefined();
      expect(chat.status).toBe('ready');
      expect(chat.messages).toHaveLength(2);
      expect(chat.messages[1]).toEqual({
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          {
            type: 'tool-updateProduct',
            toolCallId: 'call-1',
            state: 'output-available',
            input: { price: 12 },
            output: { price: 12 },
            providerExecuted: true,
            preliminary: undefined,
            callProviderMetadata: undefined,
            resultProviderMetadata: undefined,
            title: undefined,
            toolMetadata: undefined,
          },
        ],
      });
    },
  );

  it('should continue a hydrated partial static tool call across repeated stream interruptions', async () => {
    const state = new TestChatState<UIMessage>([
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          {
            type: 'tool-createDocument',
            toolCallId: 'tool-1',
            state: 'input-streaming',
            input: { title: 'Hel' },
            rawInput: '{"title":"Hel',
          },
        ],
      },
    ]);
    state.snapshot = <T>(value: T): T => structuredClone(value);
    let reconnectCount = 0;

    const chat = new TestChatWithState({
      id: '123',
      state,
      generateId: mockId(),
      transport: {
        sendMessages: async () => {
          throw new Error('not implemented');
        },
        reconnectToStream: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              reconnectCount++;
              if (reconnectCount === 1) {
                controller.enqueue({
                  type: 'tool-input-delta',
                  toolCallId: 'tool-1',
                  inputTextDelta: 'lo',
                });
              } else {
                controller.enqueue({
                  type: 'tool-input-delta',
                  toolCallId: 'tool-1',
                  inputTextDelta: '"}',
                });
                controller.enqueue({
                  type: 'tool-input-available',
                  toolCallId: 'tool-1',
                  toolName: 'createDocument',
                  input: { title: 'Hello' },
                });
              }
              controller.close();
            },
          }),
      },
    });

    await chat.resumeStream();

    expect(chat.error).toBeUndefined();
    expect(chat.messages[0].parts).toMatchObject([
      {
        type: 'tool-createDocument',
        toolCallId: 'tool-1',
        state: 'input-streaming',
        input: { title: 'Hello' },
        rawInput: '{"title":"Hello',
      },
    ]);

    await chat.resumeStream();

    expect(chat.error).toBeUndefined();
    expect(chat.messages).toHaveLength(1);
    expect(chat.messages[0].parts).toMatchObject([
      {
        type: 'tool-createDocument',
        toolCallId: 'tool-1',
        state: 'input-available',
        input: { title: 'Hello' },
      },
    ]);
    expect(reconnectCount).toBe(2);
  });

  it('should not throw to console when an overlapped request clears activeResponse before resume-stream finishes', async () => {
    let resumeController!: ReadableStreamDefaultController<UIMessageChunk>;
    const resumeStream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        resumeController = controller;
        controller.enqueue({ type: 'start' });
        controller.enqueue({ type: 'start-step' });
        controller.enqueue({ type: 'text-start', id: 'text-1' });
        controller.enqueue({
          type: 'text-delta',
          id: 'text-1',
          delta: 'resumed',
        });
      },
    });

    const submitStream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: 'start' });
        controller.enqueue({ type: 'start-step' });
        controller.enqueue({ type: 'text-start', id: 'text-1' });
        controller.enqueue({
          type: 'text-delta',
          id: 'text-1',
          delta: 'submitted',
        });
        controller.enqueue({ type: 'text-end', id: 'text-1' });
        controller.enqueue({ type: 'finish-step' });
        controller.enqueue({ type: 'finish', finishReason: 'stop' });
        controller.close();
      },
    });

    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    const chat = new TestChat({
      id: '123',
      generateId: mockId(),
      transport: {
        sendMessages: async () => submitStream,
        reconnectToStream: async () => resumeStream,
      },
      onFinish: () => {},
    });

    let resumeSettled = false;
    const resumePromise = chat.resumeStream().finally(() => {
      resumeSettled = true;
    });

    while ((chat.messages[0]?.parts[1] as any)?.text !== 'resumed') {
      await vi.advanceTimersByTimeAsync(0);
    }

    expect(resumeSettled).toBe(false);

    await chat.sendMessage({ text: 'Hello, world!' });

    expect((chat as any).activeResponse).toBeUndefined();

    resumeController.enqueue({ type: 'text-end', id: 'text-1' });
    resumeController.enqueue({ type: 'finish-step' });
    resumeController.enqueue({ type: 'finish', finishReason: 'stop' });
    resumeController.close();
    await resumePromise;

    try {
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  describe('sendAutomaticallyWhen', () => {
    it.each(['output-available', 'output-error'] as const)(
      'should not automatically submit a late %s after an interrupted response',
      async state => {
        const sendMessages = vi.fn(async () =>
          convertArrayToReadableStream<UIMessageChunk>([
            { type: 'start', messageId: 'assistant-1' },
            { type: 'start-step' },
            {
              type: 'tool-input-available',
              toolCallId: 'call-1',
              toolName: 'test-tool',
              input: {},
            },
            { type: 'finish-step' },
            { type: 'finish', finishReason: 'interrupted' },
          ]),
        );
        const sendAutomaticallyWhen = vi.fn(
          lastAssistantMessageIsCompleteWithToolCalls,
        );
        const chat = new TestChat({
          transport: { sendMessages, reconnectToStream: async () => null },
          sendAutomaticallyWhen,
        });

        await chat.sendMessage({ text: 'Hello' });
        await chat.addToolOutput({
          tool: 'test-tool',
          toolCallId: 'call-1',
          ...(state === 'output-available'
            ? { output: 'tool-result' }
            : { state, errorText: 'Tool failed' }),
        });

        expect(chat.lastMessage?.parts).toContainEqual(
          expect.objectContaining({
            type: 'tool-test-tool',
            toolCallId: 'call-1',
            state,
            ...(state === 'output-available'
              ? { output: 'tool-result' }
              : { errorText: 'Tool failed' }),
          }),
        );
        expect(sendMessages).toHaveBeenCalledOnce();
        expect(sendAutomaticallyWhen).not.toHaveBeenCalled();
        expect(chat.status).toBe('ready');
      },
    );

    it('should not automatically submit a late approval after an interrupted response', async () => {
      const sendMessages = vi.fn(async () =>
        convertArrayToReadableStream<UIMessageChunk>([
          { type: 'start', messageId: 'assistant-1' },
          { type: 'start-step' },
          {
            type: 'tool-input-available',
            toolCallId: 'call-1',
            toolName: 'test-tool',
            input: {},
          },
          {
            type: 'tool-approval-request',
            toolCallId: 'call-1',
            approvalId: 'approval-1',
          },
          { type: 'finish-step' },
          { type: 'finish', finishReason: 'interrupted' },
        ]),
      );
      const sendAutomaticallyWhen = vi.fn(
        lastAssistantMessageIsCompleteWithApprovalResponses,
      );
      const chat = new TestChat({
        transport: { sendMessages, reconnectToStream: async () => null },
        sendAutomaticallyWhen,
      });

      await chat.sendMessage({ text: 'Hello' });
      await chat.addToolApprovalResponse({ id: 'approval-1', approved: true });

      expect(chat.lastMessage?.parts).toContainEqual(
        expect.objectContaining({
          toolCallId: 'call-1',
          state: 'approval-responded',
          approval: { id: 'approval-1', approved: true },
        }),
      );
      expect(sendMessages).toHaveBeenCalledOnce();
      expect(sendAutomaticallyWhen).not.toHaveBeenCalled();
    });

    it('should preserve interrupted output without an error or automatic follow-up', async () => {
      const sendMessages = vi.fn(async () =>
        convertArrayToReadableStream<UIMessageChunk>([
          { type: 'start', messageId: 'assistant-1' },
          { type: 'text-start', id: 'text-1' },
          { type: 'text-delta', id: 'text-1', delta: 'Partial answer' },
          { type: 'text-end', id: 'text-1' },
          { type: 'finish', finishReason: 'interrupted' },
        ]),
      );
      const onError = vi.fn();
      const onFinish = vi.fn();
      const sendAutomaticallyWhen = vi.fn(
        () => sendMessages.mock.calls.length < 2,
      );
      const chat = new TestChat({
        transport: { sendMessages, reconnectToStream: async () => null },
        onError,
        onFinish,
        sendAutomaticallyWhen,
      });

      await chat.sendMessage({ text: 'Hello' });

      expect(sendMessages).toHaveBeenCalledOnce();
      expect(sendAutomaticallyWhen).not.toHaveBeenCalled();
      expect(onError).not.toHaveBeenCalled();
      expect(onFinish).toHaveBeenCalledWith(
        expect.objectContaining({
          finishReason: 'interrupted',
          isAbort: false,
          isDisconnect: false,
          isError: false,
        }),
      );
      expect(chat.status).toBe('ready');
      expect(getMessageText(chat.lastMessage)).toBe('Partial answer');
    });

    it.each(['continue', 'new-message'] as const)(
      'should allow explicit %s and subsequent automatic tool follow-ups after interruption',
      async action => {
        const completed = createResolvablePromise<void>();
        let requestCount = 0;
        const sendMessages = vi.fn(async () => {
          requestCount++;
          return convertArrayToReadableStream<UIMessageChunk>(
            requestCount < 3
              ? [
                  {
                    type: 'start',
                    messageId:
                      action === 'continue'
                        ? 'assistant-1'
                        : `assistant-${requestCount}`,
                  },
                  { type: 'start-step' },
                  {
                    type: 'tool-input-available',
                    toolCallId: `call-${requestCount}`,
                    toolName: 'test-tool',
                    input: {},
                  },
                  { type: 'finish-step' },
                  {
                    type: 'finish',
                    finishReason:
                      requestCount === 1 ? 'interrupted' : 'tool-calls',
                  },
                ]
              : [
                  { type: 'start', messageId: 'assistant-3' },
                  { type: 'start-step' },
                  { type: 'text-start', id: 'text-1' },
                  { type: 'text-delta', id: 'text-1', delta: 'Done' },
                  { type: 'text-end', id: 'text-1' },
                  { type: 'finish-step' },
                  { type: 'finish', finishReason: 'stop' },
                ],
          );
        });
        const sendAutomaticallyWhen = vi.fn(
          lastAssistantMessageIsCompleteWithToolCalls,
        );
        const chat = new TestChat({
          transport: { sendMessages, reconnectToStream: async () => null },
          sendAutomaticallyWhen,
          onFinish: () => {
            if (requestCount === 3) completed.resolve();
          },
        });

        await chat.sendMessage({ text: 'Hello' });
        await chat.addToolOutput({
          tool: 'test-tool',
          toolCallId: 'call-1',
          output: 'first result',
        });
        expect(sendMessages).toHaveBeenCalledOnce();

        await chat.sendMessage(
          action === 'continue' ? undefined : { text: 'Try another request' },
        );
        expect(sendMessages).toHaveBeenCalledTimes(2);

        if (action === 'new-message') {
          sendAutomaticallyWhen.mockClear();
          sendAutomaticallyWhen.mockReturnValueOnce(true);
          await chat.addToolOutput({
            tool: 'test-tool',
            toolCallId: 'call-1',
            output: 'updated first result',
          });
          expect(sendAutomaticallyWhen).not.toHaveBeenCalled();
          expect(sendMessages).toHaveBeenCalledTimes(2);
          sendAutomaticallyWhen.mockReset();
          sendAutomaticallyWhen.mockImplementation(
            lastAssistantMessageIsCompleteWithToolCalls,
          );
        }

        await chat.addToolOutput({
          tool: 'test-tool',
          toolCallId: 'call-2',
          output: 'second result',
        });
        await completed.promise;
        expect(sendMessages).toHaveBeenCalledTimes(3);
        expect(getMessageText(chat.lastMessage)).toBe('Done');
      },
    );

    it('should not continue an interrupted last message when an older tool result arrives', async () => {
      let requestCount = 0;
      const sendMessages = vi.fn(async () => {
        requestCount++;
        return convertArrayToReadableStream<UIMessageChunk>([
          { type: 'start', messageId: `assistant-${requestCount}` },
          { type: 'start-step' },
          {
            type: 'tool-input-available',
            toolCallId: `call-${requestCount}`,
            toolName: 'test-tool',
            input: {},
          },
          { type: 'finish-step' },
          {
            type: 'finish',
            finishReason: requestCount === 1 ? 'tool-calls' : 'interrupted',
          },
        ]);
      });
      const sendAutomaticallyWhen = vi.fn(() => false);
      const chat = new TestChat({
        transport: { sendMessages, reconnectToStream: async () => null },
        sendAutomaticallyWhen,
      });

      await chat.sendMessage({ text: 'First request' });
      await chat.sendMessage({ text: 'Second request' });
      sendAutomaticallyWhen.mockClear();
      sendAutomaticallyWhen.mockReturnValue(true);

      await chat.addToolOutput({
        tool: 'test-tool',
        toolCallId: 'call-1',
        output: 'late first result',
      });

      expect(sendAutomaticallyWhen).not.toHaveBeenCalled();
      expect(sendMessages).toHaveBeenCalledTimes(2);
    });

    it('should reject addToolOutput when the async predicate rejects', async () => {
      const chat = new TestChat({
        id: '123',
        messages: [
          {
            id: 'id-0',
            role: 'assistant',
            parts: [
              {
                type: 'tool-test-tool',
                toolCallId: 'tool-call-0',
                state: 'input-available',
                input: { testArg: 'test-value' },
              },
            ],
          },
        ],
        sendAutomaticallyWhen: () =>
          Promise.reject(new Error('predicate failed')),
      });

      await expect(
        chat.addToolOutput({
          tool: 'test-tool',
          toolCallId: 'tool-call-0',
          output: 'test-output',
        }),
      ).rejects.toThrow('predicate failed');
    });

    it('should reject addToolApprovalResponse when the async predicate rejects', async () => {
      const chat = new TestChat({
        id: '123',
        messages: [
          {
            id: 'id-0',
            role: 'assistant',
            parts: [
              {
                type: 'tool-test-tool',
                toolCallId: 'tool-call-0',
                state: 'approval-requested',
                input: { testArg: 'test-value' },
                approval: { id: 'approval-0' },
              },
            ],
          },
        ],
        sendAutomaticallyWhen: () =>
          Promise.reject(new Error('predicate failed')),
      });

      await expect(
        chat.addToolApprovalResponse({
          id: 'approval-0',
          approved: true,
        }),
      ).rejects.toThrow('predicate failed');
    });

    it('should submit a client tool output when completed text follows the tool call', async () => {
      server.urls['http://localhost:3000/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'start' }),
          formatChunk({ type: 'start-step' }),
          formatChunk({ type: 'finish-step' }),
          formatChunk({ type: 'finish' }),
        ],
      };

      const onFinishPromise = createResolvablePromise<void>();

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        messages: [
          {
            id: 'id-0',
            role: 'assistant',
            parts: [
              { type: 'step-start' },
              {
                type: 'tool-test-tool',
                toolCallId: 'tool-call-0',
                state: 'input-available',
                input: { testArg: 'test-value' },
              },
              {
                type: 'text',
                text: 'I can help with anything else.',
                state: 'done',
              },
            ],
          },
        ],
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
        onFinish: () => onFinishPromise.resolve(),
      });

      await chat.addToolOutput({
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        output: 'test-output',
      });
      await onFinishPromise.promise;

      expect(server.calls.length).toBe(1);
    });

    it('should not submit a client tool output when terminal text has no completed stream state', async () => {
      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        messages: [
          {
            id: 'id-0',
            role: 'assistant',
            parts: [
              { type: 'step-start' },
              {
                type: 'tool-test-tool',
                toolCallId: 'tool-call-0',
                state: 'input-available',
                input: { testArg: 'test-value' },
              },
              {
                type: 'text',
                text: 'Prompt is too long',
              },
            ],
          },
        ],
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
      });

      await chat.addToolOutput({
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        output: 'test-output',
      });
      await vi.advanceTimersByTimeAsync(0);

      expect(server.calls.length).toBe(0);
    });

    it('should delay tool output submission until the stream is finished', async () => {
      const controller1 = new TestResponseController();

      server.urls['http://localhost:3000/api/chat'].response = [
        { type: 'controlled-stream', controller: controller1 },
        { type: 'stream-chunks', chunks: [formatChunk({ type: 'start' })] },
      ];

      const toolCallPromise = createResolvablePromise<void>();
      const submitMessagePromise = createResolvablePromise<void>();
      let callCount = 0;

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: () => callCount < 2,
        onToolCall: () => toolCallPromise.resolve(),
        onFinish: () => {
          callCount++;
        },
      });

      chat
        .sendMessage({
          text: 'Hello, world!',
        })
        .then(() => {
          submitMessagePromise.resolve();
        });

      // start stream
      controller1.write(formatChunk({ type: 'start' }));
      controller1.write(formatChunk({ type: 'start-step' }));

      // tool call
      controller1.write(
        formatChunk({
          type: 'tool-input-available',
          toolCallId: 'tool-call-0',
          toolName: 'test-tool',
          input: { testArg: 'test-value' },
        }),
      );

      await toolCallPromise.promise;

      // user submits the tool output
      await chat.addToolOutput({
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        output: 'test-output',
      });

      // UI should show the tool output
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "errorText": undefined,
                "input": {
                  "testArg": "test-value",
                },
                "output": "test-output",
                "preliminary": undefined,
                "providerExecuted": undefined,
                "rawInput": undefined,
                "state": "output-available",
                "title": undefined,
                "toolCallId": "tool-call-0",
                "type": "tool-test-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);

      // should not have called the API yet
      expect(server.calls.length).toBe(1);

      // finish stream
      controller1.write(formatChunk({ type: 'finish-step' }));
      controller1.write(
        formatChunk({
          type: 'finish',
          finishReason: 'stop',
        }),
      );

      await controller1.close();

      await submitMessagePromise.promise;

      // 2nd call should happen after the stream is finished
      expect(server.calls.length).toBe(2);

      // check details of the 2nd call
      expect(await server.calls[1].requestBodyJson).toMatchInlineSnapshot(`
        {
          "id": "123",
          "messageId": "id-1",
          "messages": [
            {
              "id": "id-0",
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "id": "id-1",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "input": {
                    "testArg": "test-value",
                  },
                  "output": "test-output",
                  "state": "output-available",
                  "toolCallId": "tool-call-0",
                  "type": "tool-test-tool",
                },
              ],
              "role": "assistant",
            },
          ],
          "trigger": "submit-message",
        }
      `);
    });

    it('should send message when a tool output is submitted', async () => {
      server.urls['http://localhost:3000/api/chat'].response = [
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({
              type: 'tool-input-available',
              toolCallId: 'tool-call-0',
              toolName: 'test-tool',
              input: { testArg: 'test-value' },
            }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
      ];

      let callCount = 0;
      const onFinishPromise = createResolvablePromise<void>();

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
        onFinish: () => {
          callCount++;
          if (callCount === 2) {
            onFinishPromise.resolve();
          }
        },
      });

      await chat.sendMessage({
        text: 'Hello, world!',
      });

      // user submits the tool output
      await chat.addToolOutput({
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        output: 'test-output',
      });

      // UI should show the tool output
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "errorText": undefined,
                "input": {
                  "testArg": "test-value",
                },
                "output": "test-output",
                "preliminary": undefined,
                "providerExecuted": undefined,
                "rawInput": undefined,
                "state": "output-available",
                "title": undefined,
                "toolCallId": "tool-call-0",
                "type": "tool-test-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);

      await onFinishPromise.promise;

      // 2nd call should happen after the stream is finished
      expect(server.calls.length).toBe(2);

      // check details of the 2nd call
      expect(await server.calls[1].requestBodyJson).toMatchInlineSnapshot(`
        {
          "id": "123",
          "messageId": "id-1",
          "messages": [
            {
              "id": "id-0",
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "id": "id-1",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "input": {
                    "testArg": "test-value",
                  },
                  "output": "test-output",
                  "state": "output-available",
                  "toolCallId": "tool-call-0",
                  "type": "tool-test-tool",
                },
              ],
              "role": "assistant",
            },
          ],
          "trigger": "submit-message",
        }
      `);
    });

    it('should send message when a tool error result is submitted', async () => {
      server.urls['http://localhost:3000/api/chat'].response = [
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({
              type: 'tool-input-available',
              toolCallId: 'tool-call-0',
              toolName: 'test-tool',
              input: { testArg: 'test-value' },
            }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
      ];

      let callCount = 0;
      const onFinishPromise = createResolvablePromise<void>();

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
        onFinish: () => {
          callCount++;
          if (callCount === 2) {
            onFinishPromise.resolve();
          }
        },
      });

      await chat.sendMessage({
        text: 'Hello, world!',
      });

      // user submits the tool output
      await chat.addToolOutput({
        state: 'output-error',
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        errorText: 'test-error',
      });

      // UI should show the tool output
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "errorText": "test-error",
                "input": {
                  "testArg": "test-value",
                },
                "output": undefined,
                "preliminary": undefined,
                "providerExecuted": undefined,
                "rawInput": undefined,
                "state": "output-error",
                "title": undefined,
                "toolCallId": "tool-call-0",
                "type": "tool-test-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);

      await onFinishPromise.promise;

      // 2nd call should happen after the stream is finished
      expect(server.calls.length).toBe(2);

      // check details of the 2nd call
      expect(await server.calls[1].requestBodyJson).toMatchInlineSnapshot(`
        {
          "id": "123",
          "messageId": "id-1",
          "messages": [
            {
              "id": "id-0",
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "id": "id-1",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": "test-error",
                  "input": {
                    "testArg": "test-value",
                  },
                  "state": "output-error",
                  "toolCallId": "tool-call-0",
                  "type": "tool-test-tool",
                },
              ],
              "role": "assistant",
            },
          ],
          "trigger": "submit-message",
        }
      `);
    });

    it('should send message when a dynamic tool output is submitted', async () => {
      server.urls['http://localhost:3000/api/chat'].response = [
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({
              type: 'tool-input-available',
              dynamic: true,
              toolCallId: 'tool-call-0',
              toolName: 'test-tool',
              input: { testArg: 'test-value' },
            }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({ type: 'text-start', id: 'id-1' }),
            formatChunk({
              type: 'text-delta',
              id: 'id-1',
              delta: 'test-delta',
            }),
            formatChunk({ type: 'text-end', id: 'id-1' }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({
              type: 'finish',
              finishReason: 'stop',
            }),
          ],
        },
      ];

      let callCount = 0;
      const onFinishPromise = createResolvablePromise<void>();

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
        onFinish: () => {
          callCount++;
          if (callCount === 2) {
            onFinishPromise.resolve();
          }
        },
      });

      await chat.sendMessage({
        text: 'Hello, world!',
      });

      // user submits the tool output
      await chat.addToolOutput({
        state: 'output-available',
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        output: 'test-output',
      });

      // UI should show the tool output
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "errorText": undefined,
                "input": {
                  "testArg": "test-value",
                },
                "output": "test-output",
                "preliminary": undefined,
                "providerExecuted": undefined,
                "rawInput": undefined,
                "state": "output-available",
                "title": undefined,
                "toolCallId": "tool-call-0",
                "toolName": "test-tool",
                "type": "dynamic-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);

      await onFinishPromise.promise;

      // 2nd call should happen after the stream is finished
      expect(server.calls.length).toBe(2);

      // check details of the 2nd call
      expect(await server.calls[1].requestBodyJson).toMatchInlineSnapshot(`
        {
          "id": "123",
          "messageId": "id-1",
          "messages": [
            {
              "id": "id-0",
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "id": "id-1",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "input": {
                    "testArg": "test-value",
                  },
                  "output": "test-output",
                  "state": "output-available",
                  "toolCallId": "tool-call-0",
                  "toolName": "test-tool",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          ],
          "trigger": "submit-message",
        }
      `);

      // UI should show the response
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "errorText": undefined,
                "input": {
                  "testArg": "test-value",
                },
                "output": "test-output",
                "preliminary": undefined,
                "providerExecuted": undefined,
                "rawInput": undefined,
                "state": "output-available",
                "title": undefined,
                "toolCallId": "tool-call-0",
                "toolName": "test-tool",
                "type": "dynamic-tool",
              },
              {
                "type": "step-start",
              },
              {
                "providerMetadata": undefined,
                "state": "done",
                "text": "test-delta",
                "type": "text",
              },
            ],
            "role": "assistant",
          },
        ]
      `);
    });

    it('should not send message when the server responded with an error', async () => {
      server.urls['http://localhost:3000/api/chat'].response = [
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({
              type: 'tool-input-available',
              dynamic: true,
              toolCallId: 'tool-call-0',
              toolName: 'test-tool',
              input: { testArg: 'test-value' },
            }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
        {
          type: 'error',
          status: 500,
          body: 'Internal Server Error',
        },
      ];

      let callCount = 0;
      const onFinishPromise = createResolvablePromise<void>();

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
        onFinish: () => {
          callCount++;
          if (callCount === 2) {
            onFinishPromise.resolve();
          }
        },
      });

      await chat.sendMessage({
        text: 'Hello, world!',
      });

      // user submits the tool output
      await chat.addToolOutput({
        state: 'output-available',
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        output: 'test-output',
      });

      // UI should show the tool output
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "errorText": undefined,
                "input": {
                  "testArg": "test-value",
                },
                "output": "test-output",
                "preliminary": undefined,
                "providerExecuted": undefined,
                "rawInput": undefined,
                "state": "output-available",
                "title": undefined,
                "toolCallId": "tool-call-0",
                "toolName": "test-tool",
                "type": "dynamic-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);

      await onFinishPromise.promise;

      // 2nd call should happen after the stream is finished
      expect(server.calls.length).toBe(2);

      // check details of the 2nd call
      expect(await server.calls[1].requestBodyJson).toMatchInlineSnapshot(`
        {
          "id": "123",
          "messageId": "id-1",
          "messages": [
            {
              "id": "id-0",
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "id": "id-1",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "input": {
                    "testArg": "test-value",
                  },
                  "output": "test-output",
                  "state": "output-available",
                  "toolCallId": "tool-call-0",
                  "toolName": "test-tool",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          ],
          "trigger": "submit-message",
        }
      `);

      // UI should not show the response
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "errorText": undefined,
                "input": {
                  "testArg": "test-value",
                },
                "output": "test-output",
                "preliminary": undefined,
                "providerExecuted": undefined,
                "rawInput": undefined,
                "state": "output-available",
                "title": undefined,
                "toolCallId": "tool-call-0",
                "toolName": "test-tool",
                "type": "dynamic-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);

      // UI should be in error state
      expect(chat.status).toBe('error');
      expect(APICallError.isInstance(chat.error)).toBe(true);
      expect(chat.error).toMatchInlineSnapshot(
        `[AI_APICallError: Internal Server Error]`,
      );
    });

    it('should not send message when sendAutomaticallyWhen returns false via promise', async () => {
      server.urls['http://localhost:3000/api/chat'].response = [
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({
              type: 'tool-input-available',
              toolCallId: 'tool-call-0',
              toolName: 'test-tool',
              input: { testArg: 'test-value' },
            }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
      ];

      const onFinishPromise = createResolvablePromise<void>();

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: () => Promise.resolve(false),
        onFinish: () => {
          onFinishPromise.resolve();
        },
      });

      await chat.sendMessage({
        text: 'Hello, world!',
      });

      await onFinishPromise.promise;

      // user submits the tool output
      await chat.addToolOutput({
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        output: 'test-output',
      });

      // UI should show the tool output
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "errorText": undefined,
                "input": {
                  "testArg": "test-value",
                },
                "output": "test-output",
                "preliminary": undefined,
                "providerExecuted": undefined,
                "rawInput": undefined,
                "state": "output-available",
                "title": undefined,
                "toolCallId": "tool-call-0",
                "type": "tool-test-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);

      // should not have made a 2nd call since sendAutomaticallyWhen returns false
      expect(server.calls.length).toBe(1);
    });
  });

  describe('clearError', () => {
    it('should clear the error and set the status to ready', async () => {
      server.urls['http://localhost:3000/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'start' }),
          formatChunk({ type: 'error', errorText: 'test-error' }),
        ],
      };

      const errorPromise = createResolvablePromise<void>();

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        onError: () => errorPromise.resolve(),
      });

      chat.sendMessage({
        text: 'Hello, world!',
      });

      await errorPromise.promise;

      expect(chat.error).toMatchInlineSnapshot(`[Error: test-error]`);
      expect(chat.status).toBe('error');

      chat.clearError();

      expect(chat.error).toBeUndefined();
      expect(chat.status).toBe('ready');
    });
  });

  describe('addToolOutput', () => {
    it('should update a tool call in an earlier message', async () => {
      const laterMessages: UIMessage[] = [
        {
          id: 'id-2',
          role: 'user',
          parts: [{ type: 'text', text: 'Continue while the tool runs.' }],
        },
      ];
      const chat = new TestChat({
        id: '123',
        messages: [
          {
            id: 'id-1',
            role: 'assistant',
            parts: [
              {
                type: 'dynamic-tool',
                toolName: 'test-tool',
                toolCallId: 'tool-call-0',
                state: 'input-available',
                input: { testArg: 'test-value' },
              },
            ],
          },
          ...laterMessages,
        ],
      });

      await chat.addToolOutput({
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        output: { ok: true },
      });

      expect(chat.messages[0].parts[0]).toMatchObject({
        state: 'output-available',
        output: { ok: true },
      });
      expect(chat.messages.slice(1)).toEqual(laterMessages);
    });
  });

  describe('addToolOutput approval metadata', () => {
    it.each(['output-available', 'output-error'] as const)(
      'should keep the active response valid after adding %s while approval is pending',
      async state => {
        const controller = new TestResponseController();
        server.urls['http://localhost:3000/api/chat'].response = {
          type: 'controlled-stream',
          controller,
        };
        const chat = new TestChat({
          transport: new DefaultChatTransport({
            api: 'http://localhost:3000/api/chat',
          }),
        });
        const response = chat.sendMessage({ text: 'Rename note' });
        controller.write(formatChunk({ type: 'start' }));
        controller.write(formatChunk({ type: 'start-step' }));
        controller.write(
          formatChunk({
            type: 'tool-input-available',
            toolName: 'test-tool',
            toolCallId: 'tool-call-0',
            input: { testArg: 'test-value' },
          }),
        );
        controller.write(
          formatChunk({
            type: 'tool-approval-request',
            toolCallId: 'tool-call-0',
            approvalId: 'approval-1',
          }),
        );
        await vi.waitFor(() => {
          expect(chat.messages.at(-1)?.parts.at(-1)).toMatchObject({
            state: 'approval-requested',
          });
        });

        await chat.addToolOutput({
          tool: 'test-tool',
          toolCallId: 'tool-call-0',
          ...(state === 'output-error'
            ? { state, errorText: 'client-side error' }
            : { output: 'test-output' }),
        });
        controller.write(formatChunk({ type: 'finish-step' }));
        controller.write(formatChunk({ type: 'finish' }));
        controller.close();
        await response;

        expect(chat.messages.at(-1)?.parts.at(-1)).toMatchObject({ state });
        await expect(
          validateUIMessages({ messages: chat.messages }),
        ).resolves.toEqual(chat.messages);
      },
    );

    for (const dynamic of [false, true]) {
      for (const state of ['output-available', 'output-error'] as const) {
        it.each(['pending', 'approved', 'denied'] as const)(
          `should keep only granted approval metadata for ${dynamic ? 'dynamic' : 'static'} ${state} with %s approval`,
          async approvalState => {
            const approval = {
              id: 'approval-1',
              descriptor: { label: 'Rename note' },
              requestReason: 'Requires confirmation',
              signature: 'signed-approval-envelope',
            };
            const part: UIMessage['parts'][number] = {
              ...(dynamic
                ? { type: 'dynamic-tool', toolName: 'test-tool' }
                : { type: 'tool-test-tool' }),
              toolCallId: 'tool-call-0',
              input: { testArg: 'test-value' },
              ...(approvalState === 'pending'
                ? { state: 'approval-requested', approval }
                : {
                    state: 'approval-responded',
                    approval: {
                      ...approval,
                      approved: approvalState === 'approved',
                      reason: 'User decision',
                    },
                  }),
            };
            const chat = new TestChat({
              messages: [{ id: 'message-1', role: 'assistant', parts: [part] }],
            });

            await chat.addToolOutput({
              tool: 'test-tool',
              toolCallId: 'tool-call-0',
              ...(state === 'output-error'
                ? { state, errorText: 'client-side error' }
                : { output: 'test-output' }),
            });

            expect(chat.messages[0].parts[0]).toEqual({
              ...part,
              state,
              output: state === 'output-available' ? 'test-output' : undefined,
              errorText:
                state === 'output-error' ? 'client-side error' : undefined,
              approval:
                approvalState === 'approved'
                  ? { ...approval, approved: true, reason: 'User decision' }
                  : undefined,
            });
            await expect(
              validateUIMessages({ messages: chat.messages }),
            ).resolves.toEqual(chat.messages);
          },
        );
      }
    }
  });

  describe('addToolOutput options forwarding', () => {
    it('should forward options to makeRequest when auto-sending', async () => {
      server.urls['http://localhost:3000/api/chat'].response = [
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({
              type: 'tool-input-available',
              dynamic: true,
              toolCallId: 'tool-call-0',
              toolName: 'test-tool',
              input: { testArg: 'test-value' },
            }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
      ];

      let callCount = 0;
      const onFinishPromise = createResolvablePromise<void>();

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
        onFinish: () => {
          callCount++;
          if (callCount === 2) {
            onFinishPromise.resolve();
          }
        },
      });

      await chat.sendMessage({
        text: 'Hello, world!',
      });

      await chat.addToolOutput({
        state: 'output-available',
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        output: 'test-output',
        options: {
          headers: { 'x-custom': 'test-value' },
          body: { extra: 'data' },
        },
      });

      await onFinishPromise.promise;

      expect(server.calls.length).toBe(2);
      expect(server.calls[1].requestHeaders['x-custom']).toBe('test-value');
      expect(await server.calls[1].requestBodyJson).toMatchObject({
        extra: 'data',
      });
    });
  });

  describe('addToolApprovalResponse options forwarding', () => {
    it('should forward options to makeRequest when auto-sending', async () => {
      server.urls['http://localhost:3000/api/chat'].response = [
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({
              type: 'tool-output-available',
              toolCallId: 'call-1',
              output: { temperature: 72, weather: 'sunny' },
            }),
            formatChunk({ type: 'text-start', id: 'txt-1' }),
            formatChunk({
              type: 'text-delta',
              id: 'txt-1',
              delta: 'The weather in Tokyo is sunny.',
            }),
            formatChunk({ type: 'text-end', id: 'txt-1' }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({
              type: 'finish',
              finishReason: 'stop',
            }),
          ],
        },
      ];

      const onFinishPromise = createResolvablePromise<void>();

      const chat = new TestChat({
        id: '123',
        generateId: mockId({ prefix: 'newid' }),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        messages: [
          {
            id: 'id-0',
            role: 'user',
            parts: [{ text: 'What is the weather in Tokyo?', type: 'text' }],
          },
          {
            id: 'id-1',
            role: 'assistant',
            parts: [
              { type: 'step-start' },
              {
                type: 'tool-weather',
                toolCallId: 'call-1',
                state: 'approval-requested',
                input: { city: 'Tokyo' },
                approval: { id: 'approval-1' },
              },
            ],
          },
        ],
        sendAutomaticallyWhen:
          lastAssistantMessageIsCompleteWithApprovalResponses,
        onFinish: () => {
          onFinishPromise.resolve();
        },
      });

      await chat.addToolApprovalResponse({
        id: 'approval-1',
        approved: true,
        options: {
          headers: { 'x-custom': 'test-value' },
          body: { extra: 'data' },
        },
      });

      await onFinishPromise.promise;

      expect(server.calls.length).toBe(1);
      expect(server.calls[0].requestHeaders['x-custom']).toBe('test-value');
      expect(await server.calls[0].requestBodyJson).toMatchObject({
        extra: 'data',
      });
    });
  });

  describe('addToolApprovalResponse', () => {
    it.each([true, false])(
      'should update an earlier approval response when approved is %s',
      async approved => {
        const laterMessages = [
          {
            id: 'id-2',
            role: 'user' as const,
            parts: [{ type: 'text' as const, text: 'What is 2 + 2?' }],
          },
          {
            id: 'id-3',
            role: 'assistant' as const,
            parts: [{ type: 'text' as const, text: '4.' }],
          },
        ];
        const chat = new TestChat({
          id: '123',
          messages: [
            {
              id: 'id-0',
              role: 'user',
              parts: [{ type: 'text', text: 'What is the weather?' }],
            },
            {
              id: 'id-1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-weather',
                  toolCallId: 'call-1',
                  state: 'approval-requested',
                  input: { city: 'Tokyo' },
                  approval: { id: 'approval-1' },
                },
              ],
            },
            ...laterMessages,
          ],
        });

        await chat.addToolApprovalResponse({
          id: 'approval-1',
          approved,
        });

        expect(chat.messages[1].parts[0]).toMatchObject({
          state: 'approval-responded',
          approval: { id: 'approval-1', approved },
        });
        expect(chat.messages.slice(2)).toEqual(laterMessages);
      },
    );

    it('should ignore a duplicate response while automatic sending is pending', async () => {
      const sendMessages = vi.fn(
        async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.enqueue({
                type: 'tool-output-available',
                toolCallId: 'call-1',
                output: { temperature: 72, weather: 'sunny' },
              });
              controller.enqueue({ type: 'finish', finishReason: 'stop' });
              controller.close();
            },
          }),
      );
      const sendAutomaticallyWhen = vi.fn(
        ({ messages }: { messages: UIMessage[] }) =>
          Promise.resolve().then(() =>
            lastAssistantMessageIsCompleteWithApprovalResponses({ messages }),
          ),
      );
      const chat = new TestChat({
        id: '123',
        messages: [
          {
            id: 'id-1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-weather',
                toolCallId: 'call-1',
                state: 'approval-requested',
                input: { city: 'Tokyo' },
                approval: { id: 'approval-1' },
              },
            ],
          },
        ],
        sendAutomaticallyWhen,
        transport: {
          sendMessages,
          reconnectToStream: async () => null,
        },
      });

      await Promise.all([
        chat.addToolApprovalResponse({
          id: 'approval-1',
          approved: true,
        }),
        chat.addToolApprovalResponse({
          id: 'approval-1',
          approved: true,
        }),
      ]);
      await vi.runAllTimersAsync();

      expect(sendMessages).toHaveBeenCalledTimes(1);
    });

    it('should process results for an approved invocation in an earlier message', async () => {
      server.urls['http://localhost:3000/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'start', messageId: 'resumed-reply' }),
          formatChunk({
            type: 'tool-output-available',
            toolCallId: 'call-1',
            output: { temperature: 72, weather: 'sunny' },
          }),
          formatChunk({ type: 'finish', finishReason: 'stop' }),
        ],
      };

      const laterMessages = [
        {
          id: 'id-2',
          role: 'user' as const,
          parts: [{ type: 'text' as const, text: 'What is 2 + 2?' }],
        },
        {
          id: 'id-3',
          role: 'assistant' as const,
          parts: [{ type: 'text' as const, text: '4.' }],
        },
      ];
      const chat = new TestChat({
        id: '123',
        messages: [
          {
            id: 'id-0',
            role: 'user',
            parts: [{ type: 'text', text: 'What is the weather?' }],
          },
          {
            id: 'id-1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-weather',
                toolCallId: 'call-1',
                state: 'approval-responded',
                input: { city: 'Tokyo' },
                approval: { id: 'approval-1', approved: true },
              },
            ],
          },
          ...laterMessages,
        ],
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
      });

      await chat.sendMessage();

      expect(chat.error).toBeUndefined();
      expect(chat.status).toBe('ready');
      expect(chat.messages[1]).toMatchObject({
        id: 'resumed-reply',
        parts: [
          {
            type: 'tool-weather',
            toolCallId: 'call-1',
            state: 'output-available',
            output: { temperature: 72, weather: 'sunny' },
          },
        ],
      });
      expect(chat.messages.slice(2)).toEqual(laterMessages);
      expect(await server.calls[0].requestBodyJson).toMatchObject({
        messageId: 'id-1',
      });
    });

    it('should retry an earlier approval after a partial response changes its message ID', async () => {
      server.urls['http://localhost:3000/api/chat'].response = [
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start', messageId: 'partial-reply' }),
            formatChunk({ type: 'error', errorText: 'retryable error' }),
          ],
        },
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start', messageId: 'retried-reply' }),
            formatChunk({
              type: 'tool-output-available',
              toolCallId: 'call-1',
              output: { temperature: 72, weather: 'sunny' },
            }),
            formatChunk({ type: 'finish', finishReason: 'stop' }),
          ],
        },
      ];

      const laterMessages = [
        {
          id: 'id-2',
          role: 'user' as const,
          parts: [{ type: 'text' as const, text: 'What is 2 + 2?' }],
        },
        {
          id: 'id-3',
          role: 'assistant' as const,
          parts: [{ type: 'text' as const, text: '4.' }],
        },
      ];
      const errorPromise = createResolvablePromise<void>();
      let automaticallySend = true;
      const chat = new TestChat({
        id: '123',
        messages: [
          {
            id: 'id-0',
            role: 'user',
            parts: [{ type: 'text', text: 'What is the weather?' }],
          },
          {
            id: 'id-1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-weather',
                toolCallId: 'call-1',
                state: 'approval-requested',
                input: { city: 'Tokyo' },
                approval: { id: 'approval-1' },
              },
            ],
          },
          ...laterMessages,
        ],
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: () => {
          const result = automaticallySend;
          automaticallySend = false;
          return result;
        },
        onError: () => errorPromise.resolve(),
      });

      await chat.addToolApprovalResponse({
        id: 'approval-1',
        approved: true,
      });
      await errorPromise.promise;

      expect(chat.status).toBe('error');
      expect(chat.messages[1].id).toBe('partial-reply');
      expect(chat.messages.slice(2)).toEqual(laterMessages);

      await chat.sendMessage();

      expect(chat.error).toBeUndefined();
      expect(chat.status).toBe('ready');
      expect(chat.messages).toHaveLength(4);
      expect(chat.messages[1]).toMatchObject({
        id: 'retried-reply',
        parts: [
          {
            type: 'tool-weather',
            toolCallId: 'call-1',
            state: 'output-available',
            output: { temperature: 72, weather: 'sunny' },
          },
        ],
      });
      expect(chat.messages.slice(2)).toEqual(laterMessages);
      expect(await server.calls[0].requestBodyJson).toMatchObject({
        messageId: 'id-1',
      });
      expect(await server.calls[1].requestBodyJson).toMatchObject({
        messageId: 'partial-reply',
      });
    });

    it('should resume the approval that was just answered when a later approval has already been answered', async () => {
      server.urls['http://localhost:3000/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'start', messageId: 'resumed-reply' }),
          formatChunk({
            type: 'tool-output-available',
            toolCallId: 'call-1',
            output: { temperature: 72, weather: 'sunny' },
          }),
          formatChunk({ type: 'finish', finishReason: 'stop' }),
        ],
      };

      const laterMessages = [
        {
          id: 'id-2',
          role: 'user' as const,
          parts: [{ type: 'text' as const, text: 'What time is it?' }],
        },
        {
          id: 'id-3',
          role: 'assistant' as const,
          parts: [
            {
              type: 'tool-clock' as const,
              toolCallId: 'call-2',
              state: 'approval-responded' as const,
              input: { timezone: 'UTC' },
              approval: {
                id: 'approval-2',
                approved: true,
              },
            },
          ],
        },
        {
          id: 'id-4',
          role: 'user' as const,
          parts: [{ type: 'text' as const, text: 'Thanks.' }],
        },
      ];
      const chat = new TestChat({
        id: '123',
        messages: [
          {
            id: 'id-0',
            role: 'user',
            parts: [{ type: 'text', text: 'What is the weather?' }],
          },
          {
            id: 'id-1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-weather',
                toolCallId: 'call-1',
                state: 'approval-requested',
                input: { city: 'Tokyo' },
                approval: { id: 'approval-1' },
              },
            ],
          },
          ...laterMessages,
        ],
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
      });

      await chat.addToolApprovalResponse({
        id: 'approval-1',
        approved: true,
      });
      await chat.sendMessage();

      expect(chat.error).toBeUndefined();
      expect(chat.messages[1]).toMatchObject({
        id: 'resumed-reply',
        parts: [
          {
            type: 'tool-weather',
            toolCallId: 'call-1',
            state: 'output-available',
            output: { temperature: 72, weather: 'sunny' },
          },
        ],
      });
      expect(chat.messages.slice(2)).toEqual(laterMessages);
      expect(await server.calls[0].requestBodyJson).toMatchObject({
        messageId: 'id-1',
      });
    });

    it('should preserve signed approval metadata when recording the response', async () => {
      const chat = new TestChat({
        id: '123',
        generateId: mockId({ prefix: 'newid' }),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        messages: [
          {
            id: 'id-0',
            role: 'user',
            parts: [{ text: 'What is the weather in Tokyo?', type: 'text' }],
          },
          {
            id: 'id-1',
            role: 'assistant',
            parts: [
              { type: 'step-start' },
              {
                type: 'tool-weather',
                toolCallId: 'call-1',
                state: 'approval-requested',
                input: { city: 'Tokyo' },
                approval: {
                  id: 'approval-1',
                  isAutomatic: false,
                  requestReason: 'requires operator review',
                  signature: 'signed-approval-envelope',
                },
              },
            ],
          },
        ],
      });

      await chat.addToolApprovalResponse({
        id: 'approval-1',
        approved: true,
        reason: 'looks good',
      });

      expect(chat.messages[1].parts[1]).toMatchObject({
        state: 'approval-responded',
        approval: {
          id: 'approval-1',
          approved: true,
          requestReason: 'requires operator review',
          reason: 'looks good',
          isAutomatic: false,
          signature: 'signed-approval-envelope',
        },
      });
    });

    describe('approved', () => {
      let chat: TestChat;

      beforeEach(async () => {
        chat = new TestChat({
          id: '123',
          generateId: mockId({ prefix: 'newid' }),
          transport: new DefaultChatTransport({
            api: 'http://localhost:3000/api/chat',
          }),
          messages: [
            {
              id: 'id-0',
              role: 'user',
              parts: [{ text: 'What is the weather in Tokyo?', type: 'text' }],
            },
            {
              id: 'id-1',
              role: 'assistant',
              parts: [
                { type: 'step-start' },
                {
                  type: 'tool-weather',
                  toolCallId: 'call-1',
                  state: 'approval-requested',
                  input: { city: 'Tokyo' },
                  approval: { id: 'approval-1' },
                },
              ],
            },
          ],
        });

        await chat.addToolApprovalResponse({
          id: 'approval-1',
          approved: true,
        });
      });

      it('should update tool invocation to show the approval response', () => {
        expect(chat.messages).toMatchInlineSnapshot(`
          [
            {
              "id": "id-0",
              "parts": [
                {
                  "text": "What is the weather in Tokyo?",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "id": "id-1",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "approval-1",
                    "reason": undefined,
                  },
                  "input": {
                    "city": "Tokyo",
                  },
                  "state": "approval-responded",
                  "toolCallId": "call-1",
                  "type": "tool-weather",
                },
              ],
              "role": "assistant",
            },
          ]
        `);
      });
    });

    describe('approved with automatic sending', () => {
      let chat: TestChat;
      const onFinishPromise = createResolvablePromise<void>();

      beforeEach(async () => {
        server.urls['http://localhost:3000/api/chat'].response = [
          {
            type: 'stream-chunks',
            chunks: [
              formatChunk({ type: 'start' }),
              formatChunk({ type: 'start-step' }),
              formatChunk({
                type: 'tool-output-available',
                toolCallId: 'call-1',
                output: { temperature: 72, weather: 'sunny' },
              }),
              formatChunk({ type: 'text-start', id: 'txt-1' }),
              formatChunk({
                type: 'text-delta',
                id: 'txt-1',
                delta: 'The weather in Tokyo is sunny.',
              }),
              formatChunk({ type: 'text-end', id: 'txt-1' }),
              formatChunk({ type: 'finish-step' }),
              formatChunk({
                type: 'finish',
                finishReason: 'stop',
              }),
            ],
          },
        ];

        chat = new TestChat({
          id: '123',
          generateId: mockId({ prefix: 'newid' }),
          transport: new DefaultChatTransport({
            api: 'http://localhost:3000/api/chat',
          }),
          messages: [
            {
              id: 'id-0',
              role: 'user',
              parts: [{ text: 'What is the weather in Tokyo?', type: 'text' }],
            },
            {
              id: 'id-1',
              role: 'assistant',
              parts: [
                { type: 'step-start' },
                {
                  type: 'tool-weather',
                  toolCallId: 'call-1',
                  state: 'approval-requested',
                  input: { city: 'Tokyo' },
                  approval: { id: 'approval-1' },
                },
              ],
            },
          ],
          sendAutomaticallyWhen:
            lastAssistantMessageIsCompleteWithApprovalResponses,
          onFinish: () => {
            onFinishPromise.resolve();
          },
        });

        await chat.addToolApprovalResponse({
          id: 'approval-1',
          approved: true,
        });

        await onFinishPromise.promise;
      });

      it('should update tool invocation to show the approval response', () => {
        expect(chat.messages).toMatchInlineSnapshot(`
          [
            {
              "id": "id-0",
              "parts": [
                {
                  "text": "What is the weather in Tokyo?",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "id": "id-1",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "approval-1",
                    "reason": undefined,
                  },
                  "errorText": undefined,
                  "input": {
                    "city": "Tokyo",
                  },
                  "output": {
                    "temperature": 72,
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-weather",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "The weather in Tokyo is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          ]
        `);
      });
    });

    describe('pendingApprovalMessageId lifecycle', () => {
      it('should clear pendingApprovalMessageId on mid-stream approval auto-send and not overwrite Turn 1 on later no-args sendMessage', async () => {
        const stream1Hold = createResolvablePromise<void>();
        const sentMessageIds: Array<string | undefined> = [];
        let requestNum = 0;

        const chat = new TestChatWithState({
          id: '123',
          state: new SnapshottingTestChatState(),
          generateId: mockId({ prefix: 'gen' }),
          sendAutomaticallyWhen:
            lastAssistantMessageIsCompleteWithApprovalResponses,
          transport: {
            sendMessages: async ({ messageId }) => {
              sentMessageIds.push(messageId);
              requestNum += 1;

              if (requestNum === 1) {
                return new ReadableStream<UIMessageChunk>({
                  async start(controller) {
                    controller.enqueue({ type: 'start', messageId: 'msg-a1' });
                    controller.enqueue({ type: 'start-step' });
                    controller.enqueue({
                      type: 'tool-input-available',
                      toolCallId: 'tc-1',
                      toolName: 'transferFunds',
                      input: { amount: 10 },
                    });
                    controller.enqueue({
                      type: 'tool-approval-request',
                      approvalId: 'app-1',
                      toolCallId: 'tc-1',
                    });
                    await stream1Hold.promise;
                    controller.enqueue({ type: 'finish-step' });
                    controller.enqueue({ type: 'finish' });
                    controller.close();
                  },
                });
              }

              if (requestNum === 2) {
                return convertArrayToReadableStream<UIMessageChunk>([
                  {
                    type: 'tool-output-available',
                    toolCallId: 'tc-1',
                    output: { ok: true },
                  },
                  { type: 'start-step' },
                  { type: 'text-start', id: 't1' },
                  { type: 'text-delta', id: 't1', delta: 'Turn 1 complete.' },
                  { type: 'text-end', id: 't1' },
                  { type: 'finish-step' },
                  { type: 'finish' },
                ]);
              }

              if (requestNum === 3) {
                return convertArrayToReadableStream<UIMessageChunk>([
                  { type: 'start', messageId: 'msg-a2' },
                  { type: 'start-step' },
                  { type: 'text-start', id: 't2' },
                  { type: 'text-delta', id: 't2', delta: 'Turn 2 answer.' },
                  { type: 'text-end', id: 't2' },
                  { type: 'finish-step' },
                  { type: 'finish' },
                ]);
              }

              return convertArrayToReadableStream<UIMessageChunk>([
                { type: 'start', messageId: 'msg-a3' },
                { type: 'start-step' },
                { type: 'text-start', id: 't3' },
                { type: 'text-delta', id: 't3', delta: 'Turn 3 continuation.' },
                { type: 'text-end', id: 't3' },
                { type: 'finish-step' },
                { type: 'finish' },
              ]);
            },
            reconnectToStream: async () => null,
          },
        });

        const turn1Done = chat.sendMessage({ text: 'Turn 1 user' });
        await vi.waitFor(() => {
          expect(chat.status).toBe('streaming');
          expect(chat.messages[1]?.parts).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                toolCallId: 'tc-1',
                state: 'approval-requested',
              }),
            ]),
          );
        });

        await chat.addToolApprovalResponse({ id: 'app-1', approved: true });
        stream1Hold.resolve();
        await turn1Done;

        await chat.sendMessage({ text: 'Turn 2 user' });
        await chat.sendMessage();

        expect(sentMessageIds).toEqual([
          undefined,
          'msg-a1',
          undefined,
          'msg-a2',
        ]);
        expect(chat.messages.map(m => m.id)).toEqual([
          'gen-0',
          'msg-a1',
          'gen-3',
          'msg-a2',
          'msg-a3',
        ]);
        expect(getMessageText(chat.messages[1])).toBe('Turn 1 complete.');
        expect(getMessageText(chat.messages[3])).toBe('Turn 2 answer.');
        expect(getMessageText(chat.messages[4])).toBe(
          'Turn 2 answer.Turn 3 continuation.',
        );
      });

      it('should target an earlier message approved mid-stream during auto-send and clear pendingApprovalMessageId afterwards', async () => {
        const streamHold = createResolvablePromise<void>();
        const sentMessageIds: Array<string | undefined> = [];
        let requestNum = 0;
        let autoSendCount = 0;

        const chat = new TestChat({
          id: '123',
          generateId: mockId({ prefix: 'gen' }),
          messages: [
            {
              id: 'u1',
              role: 'user',
              parts: [{ type: 'text', text: 'Run tool' }],
            },
            {
              id: 'msg-a1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-weather',
                  toolCallId: 'tc-1',
                  state: 'approval-requested',
                  input: { city: 'Tokyo' },
                  approval: { id: 'app-1' },
                },
              ],
            },
          ],
          sendAutomaticallyWhen: () => autoSendCount++ === 0,
          transport: {
            sendMessages: async ({ messageId }) => {
              sentMessageIds.push(messageId);
              requestNum += 1;

              if (requestNum === 1) {
                return new ReadableStream<UIMessageChunk>({
                  async start(controller) {
                    controller.enqueue({ type: 'start', messageId: 'msg-a2' });
                    controller.enqueue({ type: 'start-step' });
                    controller.enqueue({ type: 'text-start', id: 't2' });
                    controller.enqueue({
                      type: 'text-delta',
                      id: 't2',
                      delta: 'Turn 2 answer.',
                    });
                    await streamHold.promise;
                    controller.enqueue({ type: 'text-end', id: 't2' });
                    controller.enqueue({ type: 'finish-step' });
                    controller.enqueue({ type: 'finish' });
                    controller.close();
                  },
                });
              }

              if (requestNum === 2) {
                return convertArrayToReadableStream<UIMessageChunk>([
                  {
                    type: 'tool-output-available',
                    toolCallId: 'tc-1',
                    output: { temperature: 72 },
                  },
                  { type: 'finish' },
                ]);
              }

              return convertArrayToReadableStream<UIMessageChunk>([
                { type: 'start', messageId: 'msg-a3' },
                { type: 'text-start', id: 't3' },
                { type: 'text-delta', id: 't3', delta: 'Turn 3.' },
                { type: 'text-end', id: 't3' },
                { type: 'finish' },
              ]);
            },
            reconnectToStream: async () => null,
          },
        });

        const turn2Done = chat.sendMessage({ text: 'Turn 2 user' });
        await vi.waitFor(() => expect(chat.status).toBe('streaming'));

        await chat.addToolApprovalResponse({ id: 'app-1', approved: true });
        streamHold.resolve();
        await turn2Done;

        // Auto-send targeted msg-a1 and resolved its tool output
        expect(chat.messages[1]).toMatchObject({
          id: 'msg-a1',
          parts: [
            {
              type: 'tool-weather',
              toolCallId: 'tc-1',
              state: 'output-available',
              output: { temperature: 72 },
            },
          ],
        });

        // Subsequent no-args sendMessage targets msg-a2, not msg-a1
        await chat.sendMessage();

        expect(sentMessageIds).toEqual([undefined, 'msg-a1', 'msg-a2']);
        expect(chat.messages[1].id).toBe('msg-a1');
        expect(chat.messages.at(-1)?.id).toBe('msg-a3');
      });

      it('should clear stale pendingApprovalMessageId when sending a new user message or editing a message', async () => {
        const sentMessageIds: Array<string | undefined> = [];
        let requestNum = 0;

        const createMessages = (): UIMessage[] => [
          {
            id: 'u1',
            role: 'user',
            parts: [{ type: 'text', text: 'First' }],
          },
          {
            id: 'msg-a1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-weather',
                toolCallId: 'tc-1',
                state: 'approval-requested',
                input: { city: 'Tokyo' },
                approval: { id: 'app-1' },
              },
            ],
          },
          {
            id: 'u2',
            role: 'user',
            parts: [{ type: 'text', text: 'Second' }],
          },
          {
            id: 'msg-a2',
            role: 'assistant',
            parts: [
              {
                type: 'tool-clock',
                toolCallId: 'tc-2',
                state: 'approval-responded',
                input: { timezone: 'UTC' },
                approval: { id: 'app-2', approved: true },
              },
            ],
          },
          {
            id: 'u3',
            role: 'user',
            parts: [{ type: 'text', text: 'Third' }],
          },
        ];

        const makeTransport = (): ChatTransport<UIMessage> => ({
          sendMessages: async ({ messageId }) => {
            sentMessageIds.push(messageId);
            requestNum += 1;
            return convertArrayToReadableStream<UIMessageChunk>([
              { type: 'start', messageId: `reply-${requestNum}` },
              { type: 'text-start', id: `t-${requestNum}` },
              { type: 'text-delta', id: `t-${requestNum}`, delta: 'ok' },
              { type: 'text-end', id: `t-${requestNum}` },
              { type: 'finish' },
            ]);
          },
          reconnectToStream: async () => null,
        });

        // Case 1: new user message clears pendingApprovalMessageId
        const chat1 = new TestChat({
          id: 'c1',
          messages: createMessages(),
          transport: makeTransport(),
        });
        await chat1.addToolApprovalResponse({ id: 'app-1', approved: true });
        await chat1.sendMessage({ text: 'Fourth' });
        await chat1.sendMessage();

        // After clearing pendingApprovalMessageId, no-args sendMessage falls back
        // to the most recent approval-responded message (msg-a2), not stale msg-a1.
        expect(sentMessageIds).toEqual([undefined, 'msg-a2']);

        // Case 2: editing a user message clears pendingApprovalMessageId
        sentMessageIds.length = 0;
        const chat2 = new TestChat({
          id: 'c2',
          messages: createMessages(),
          transport: makeTransport(),
        });
        await chat2.addToolApprovalResponse({ id: 'app-1', approved: true });
        await chat2.sendMessage({ messageId: 'u3', text: 'Third edited' });
        await chat2.sendMessage();

        expect(sentMessageIds).toEqual(['u3', 'msg-a2']);
      });

      it('should clear stale pendingApprovalMessageId on regenerate', async () => {
        const sentMessageIds: Array<string | undefined> = [];
        let requestNum = 0;

        const chat = new TestChat({
          id: '123',
          messages: [
            {
              id: 'u1',
              role: 'user',
              parts: [{ type: 'text', text: 'First' }],
            },
            {
              id: 'msg-a1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-weather',
                  toolCallId: 'tc-1',
                  state: 'approval-requested',
                  input: { city: 'Tokyo' },
                  approval: { id: 'app-1' },
                },
              ],
            },
            {
              id: 'u2',
              role: 'user',
              parts: [{ type: 'text', text: 'Second' }],
            },
            {
              id: 'msg-a2',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-clock',
                  toolCallId: 'tc-2',
                  state: 'approval-responded',
                  input: { timezone: 'UTC' },
                  approval: { id: 'app-2', approved: true },
                },
              ],
            },
            {
              id: 'u3',
              role: 'user',
              parts: [{ type: 'text', text: 'Third' }],
            },
            {
              id: 'msg-a3',
              role: 'assistant',
              parts: [{ type: 'text', text: 'Answer 3' }],
            },
          ],
          transport: {
            sendMessages: async ({ messageId }) => {
              sentMessageIds.push(messageId);
              requestNum += 1;
              return convertArrayToReadableStream<UIMessageChunk>([
                { type: 'start', messageId: `reply-${requestNum}` },
                { type: 'text-start', id: `t-${requestNum}` },
                { type: 'text-delta', id: `t-${requestNum}`, delta: 'ok' },
                { type: 'text-end', id: `t-${requestNum}` },
                { type: 'finish' },
              ]);
            },
            reconnectToStream: async () => null,
          },
        });

        await chat.addToolApprovalResponse({ id: 'app-1', approved: true });
        await chat.regenerate();
        await chat.sendMessage();

        expect(sentMessageIds).toEqual([undefined, 'msg-a2']);
      });

      it('should clear stale pendingApprovalMessageId on stop', async () => {
        const sentMessageIds: Array<string | undefined> = [];

        const chat = new TestChat({
          id: '123',
          messages: [
            {
              id: 'u1',
              role: 'user',
              parts: [{ type: 'text', text: 'First' }],
            },
            {
              id: 'msg-a1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-weather',
                  toolCallId: 'tc-1',
                  state: 'approval-requested',
                  input: { city: 'Tokyo' },
                  approval: { id: 'app-1' },
                },
              ],
            },
            {
              id: 'u2',
              role: 'user',
              parts: [{ type: 'text', text: 'Second' }],
            },
            {
              id: 'msg-a2',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-clock',
                  toolCallId: 'tc-2',
                  state: 'approval-responded',
                  input: { timezone: 'UTC' },
                  approval: { id: 'app-2', approved: true },
                },
              ],
            },
            {
              id: 'u3',
              role: 'user',
              parts: [{ type: 'text', text: 'Third' }],
            },
          ],
          transport: {
            sendMessages: async ({ messageId }) => {
              sentMessageIds.push(messageId);
              return convertArrayToReadableStream<UIMessageChunk>([
                { type: 'start', messageId: 'resumed-a2' },
                {
                  type: 'tool-output-available',
                  toolCallId: 'tc-2',
                  output: { time: '12:00' },
                },
                { type: 'finish' },
              ]);
            },
            reconnectToStream: async () => null,
          },
        });

        await chat.addToolApprovalResponse({ id: 'app-1', approved: true });
        await chat.stop();
        await chat.sendMessage();

        expect(sentMessageIds).toEqual(['msg-a2']);
      });

      it('should still route manual no-args sendMessage to the approved earlier assistant message when sendAutomaticallyWhen returns false', async () => {
        const sentMessageIds: Array<string | undefined> = [];
        let requestNum = 0;

        const chat = new TestChat({
          id: '123',
          sendAutomaticallyWhen: () => false,
          messages: [
            {
              id: 'u1',
              role: 'user',
              parts: [{ type: 'text', text: 'First' }],
            },
            {
              id: 'msg-a1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-weather',
                  toolCallId: 'tc-1',
                  state: 'approval-requested',
                  input: { city: 'Tokyo' },
                  approval: { id: 'app-1' },
                },
              ],
            },
            {
              id: 'u2',
              role: 'user',
              parts: [{ type: 'text', text: 'Second' }],
            },
            {
              id: 'msg-a2',
              role: 'assistant',
              parts: [{ type: 'text', text: 'Answer 2' }],
            },
          ],
          transport: {
            sendMessages: async ({ messageId }) => {
              sentMessageIds.push(messageId);
              requestNum += 1;

              if (requestNum === 1) {
                return convertArrayToReadableStream<UIMessageChunk>([
                  { type: 'start', messageId: 'msg-a1-resolved' },
                  {
                    type: 'tool-output-available',
                    toolCallId: 'tc-1',
                    output: { temperature: 72 },
                  },
                  { type: 'finish' },
                ]);
              }

              return convertArrayToReadableStream<UIMessageChunk>([
                { type: 'start', messageId: 'msg-a3' },
                { type: 'text-start', id: 't3' },
                { type: 'text-delta', id: 't3', delta: 'Follow up' },
                { type: 'text-end', id: 't3' },
                { type: 'finish' },
              ]);
            },
            reconnectToStream: async () => null,
          },
        });

        await chat.addToolApprovalResponse({ id: 'app-1', approved: true });
        expect(sentMessageIds).toEqual([]);

        await chat.sendMessage();
        expect(chat.messages[1]).toMatchObject({
          id: 'msg-a1-resolved',
          parts: [
            {
              type: 'tool-weather',
              toolCallId: 'tc-1',
              state: 'output-available',
              output: { temperature: 72 },
            },
          ],
        });

        // A second no-args sendMessage targets msg-a2, not msg-a1-resolved
        await chat.sendMessage();
        expect(sentMessageIds).toEqual(['msg-a1', 'msg-a2']);
        expect(chat.messages[1].id).toBe('msg-a1-resolved');
        expect(chat.messages.at(-1)?.id).toBe('msg-a3');
      });

      it('should clear pendingApprovalMessageId cleanly when the referenced message is removed before auto-send', async () => {
        const stream1Hold = createResolvablePromise<void>();
        const sentMessageIds: Array<string | undefined> = [];
        const state = new TestChatState<UIMessage>([]);
        let requestNum = 0;
        let autoSendCount = 0;

        const chat = new TestChatWithState({
          id: '123',
          state,
          generateId: mockId({ prefix: 'gen' }),
          sendAutomaticallyWhen: () => {
            if (autoSendCount++ === 0) {
              // Remove msg-a1 directly from state before auto-send runs
              state.messages = [
                {
                  id: 'u-replacement',
                  role: 'user',
                  parts: [{ type: 'text', text: 'Replacement' }],
                },
                {
                  id: 'msg-other',
                  role: 'assistant',
                  parts: [{ type: 'text', text: 'Other' }],
                },
              ];
              return true;
            }
            return false;
          },
          transport: {
            sendMessages: async ({ messageId }) => {
              sentMessageIds.push(messageId);
              requestNum += 1;

              if (requestNum === 1) {
                return new ReadableStream<UIMessageChunk>({
                  async start(controller) {
                    controller.enqueue({ type: 'start', messageId: 'msg-a1' });
                    controller.enqueue({ type: 'start-step' });
                    controller.enqueue({
                      type: 'tool-input-available',
                      toolCallId: 'tc-1',
                      toolName: 'transferFunds',
                      input: { amount: 10 },
                    });
                    controller.enqueue({
                      type: 'tool-approval-request',
                      approvalId: 'app-1',
                      toolCallId: 'tc-1',
                    });
                    await stream1Hold.promise;
                    controller.enqueue({ type: 'finish-step' });
                    controller.enqueue({ type: 'finish' });
                    controller.close();
                  },
                });
              }

              return convertArrayToReadableStream<UIMessageChunk>([
                { type: 'start', messageId: `reply-${requestNum}` },
                { type: 'text-start', id: `t-${requestNum}` },
                { type: 'text-delta', id: `t-${requestNum}`, delta: 'Done' },
                { type: 'text-end', id: `t-${requestNum}` },
                { type: 'finish' },
              ]);
            },
            reconnectToStream: async () => null,
          },
        });

        const turn1Done = chat.sendMessage({ text: 'Turn 1' });
        await vi.waitFor(() => {
          expect(chat.status).toBe('streaming');
          expect(chat.messages[1]?.parts).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                toolCallId: 'tc-1',
                state: 'approval-requested',
              }),
            ]),
          );
        });

        await chat.addToolApprovalResponse({ id: 'app-1', approved: true });
        stream1Hold.resolve();
        await turn1Done;

        // Subsequent manual continuation also should not reuse removed msg-a1
        await chat.sendMessage();

        expect(chat.status).toBe('ready');
        expect(chat.error).toBeUndefined();
        expect(sentMessageIds).toEqual([undefined, 'msg-other', 'reply-2']);
      });

      it('should clear pendingApprovalMessageId when addToolOutput resolves the approved tool', async () => {
        const sentMessageIds: Array<string | undefined> = [];

        const chat = new TestChat({
          id: '123',
          messages: [
            {
              id: 'u1',
              role: 'user',
              parts: [{ type: 'text', text: 'First' }],
            },
            {
              id: 'msg-a1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-weather',
                  toolCallId: 'tc-1',
                  state: 'approval-requested',
                  input: { city: 'Tokyo' },
                  approval: { id: 'app-1' },
                },
              ],
            },
            {
              id: 'u2',
              role: 'user',
              parts: [{ type: 'text', text: 'Second' }],
            },
            {
              id: 'msg-a2',
              role: 'assistant',
              parts: [{ type: 'text', text: 'Answer 2' }],
            },
          ],
          transport: {
            sendMessages: async ({ messageId }) => {
              sentMessageIds.push(messageId);
              return convertArrayToReadableStream<UIMessageChunk>([
                { type: 'start', messageId: 'msg-a3' },
                { type: 'text-start', id: 't3' },
                { type: 'text-delta', id: 't3', delta: 'Continuation' },
                { type: 'text-end', id: 't3' },
                { type: 'finish' },
              ]);
            },
            reconnectToStream: async () => null,
          },
        });

        await chat.addToolApprovalResponse({ id: 'app-1', approved: true });
        await chat.addToolOutput({
          tool: 'weather',
          toolCallId: 'tc-1',
          output: { temperature: 72 },
        });
        await chat.sendMessage();

        expect(sentMessageIds).toEqual(['msg-a2']);
        expect(chat.messages[1].id).toBe('msg-a1');
        expect(chat.messages.at(-1)?.id).toBe('msg-a3');
      });

      it('should not resurrect pendingApprovalMessageId when an approval succeeds and a queued follow-up message fails', async () => {
        const sentMessageIds: Array<string | undefined> = [];
        let requestNum = 0;

        const chat = new TestChat({
          id: '123',
          experimental_queue: true,
          generateId: mockId({ prefix: 'gen' }),
          transport: {
            sendMessages: async ({ messageId }) => {
              sentMessageIds.push(messageId);
              requestNum += 1;

              if (requestNum === 1) {
                return convertArrayToReadableStream<UIMessageChunk>([
                  { type: 'start', messageId: 'msg-a1' },
                  { type: 'start-step' },
                  {
                    type: 'tool-input-available',
                    toolCallId: 'tc-1',
                    toolName: 'deleteFile',
                    input: {},
                  },
                  {
                    type: 'tool-approval-request',
                    approvalId: 'app-1',
                    toolCallId: 'tc-1',
                  },
                  { type: 'finish-step' },
                  { type: 'finish' },
                ]);
              }

              if (requestNum === 2) {
                // Approval request succeeds
                return convertArrayToReadableStream<UIMessageChunk>([
                  {
                    type: 'tool-output-available',
                    toolCallId: 'tc-1',
                    output: { ok: true },
                  },
                  { type: 'start-step' },
                  { type: 'text-start', id: 't1' },
                  { type: 'text-delta', id: 't1', delta: 'Deleted.' },
                  { type: 'text-end', id: 't1' },
                  { type: 'finish-step' },
                  { type: 'finish' },
                ]);
              }

              if (requestNum === 3) {
                // Queued follow-up Turn 2 fails
                return convertArrayToReadableStream<UIMessageChunk>([
                  { type: 'error', errorText: 'temporary failure' },
                ]);
              }

              // Manual retry of Turn 2 succeeds
              return convertArrayToReadableStream<UIMessageChunk>([
                { type: 'start', messageId: 'msg-a2' },
                { type: 'text-start', id: 't2' },
                { type: 'text-delta', id: 't2', delta: 'Turn 2 answer.' },
                { type: 'text-end', id: 't2' },
                { type: 'finish' },
              ]);
            },
            reconnectToStream: async () => null,
          },
        });

        await chat.sendMessage({ text: 'Turn 1' });
        await chat.addToolApprovalResponse({ id: 'app-1', approved: true });
        await chat.sendMessage({ text: 'Turn 2' });

        expect(chat.status).toBe('error');

        // Retry Turn 2 with no-args sendMessage
        await chat.sendMessage();

        expect(chat.status).toBe('ready');
        expect(sentMessageIds[1]).toBe('msg-a1');
        expect(sentMessageIds[3]).not.toBe('msg-a1');
        expect(chat.messages[1].id).toBe('msg-a1');
        expect(getMessageText(chat.messages[1])).toBe('Deleted.');
        expect(chat.messages.at(-1)?.id).toBe('msg-a2');
      });

      it('should not resurrect pendingApprovalMessageId when stop is called during an approval request error', async () => {
        const sentMessageIds: Array<string | undefined> = [];
        let requestNum = 0;

        const chat = new TestChat({
          id: '123',
          messages: [
            {
              id: 'u1',
              role: 'user',
              parts: [{ type: 'text', text: 'First' }],
            },
            {
              id: 'msg-a1',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-weather',
                  toolCallId: 'tc-1',
                  state: 'approval-requested',
                  input: { city: 'Tokyo' },
                  approval: { id: 'app-1' },
                },
              ],
            },
            {
              id: 'u2',
              role: 'user',
              parts: [{ type: 'text', text: 'Second' }],
            },
            {
              id: 'msg-a2',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-clock',
                  toolCallId: 'tc-2',
                  state: 'approval-responded',
                  input: { timezone: 'UTC' },
                  approval: { id: 'app-2', approved: true },
                },
              ],
            },
            {
              id: 'u3',
              role: 'user',
              parts: [{ type: 'text', text: 'Third' }],
            },
          ],
          onError: () => {
            void chat.stop();
          },
          transport: {
            sendMessages: async ({ messageId }) => {
              sentMessageIds.push(messageId);
              requestNum += 1;

              if (requestNum === 1) {
                return convertArrayToReadableStream<UIMessageChunk>([
                  { type: 'error', errorText: 'approval failed' },
                ]);
              }

              return convertArrayToReadableStream<UIMessageChunk>([
                { type: 'start', messageId: 'resumed-a2' },
                {
                  type: 'tool-output-available',
                  toolCallId: 'tc-2',
                  output: { time: '12:00' },
                },
                { type: 'finish' },
              ]);
            },
            reconnectToStream: async () => null,
          },
        });

        await chat.addToolApprovalResponse({ id: 'app-1', approved: true });
        await chat.sendMessage();

        // stop() during onError prevented msg-a1 from being resurrected, so the
        // next no-args sendMessage falls back to msg-a2 instead of msg-a1.
        await chat.sendMessage();

        expect(sentMessageIds).toEqual(['msg-a1', 'msg-a2']);
      });
    });
  });

  describe('addToolResult', () => {
    it('should send message when a tool result is submitted', async () => {
      server.urls['http://localhost:3000/api/chat'].response = [
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({
              type: 'tool-input-available',
              toolCallId: 'tool-call-0',
              toolName: 'test-tool',
              input: { testArg: 'test-value' },
            }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
        {
          type: 'stream-chunks',
          chunks: [
            formatChunk({ type: 'start' }),
            formatChunk({ type: 'start-step' }),
            formatChunk({ type: 'finish-step' }),
            formatChunk({ type: 'finish' }),
          ],
        },
      ];

      let callCount = 0;
      const onFinishPromise = createResolvablePromise<void>();

      const chat = new TestChat({
        id: '123',
        generateId: mockId(),
        transport: new DefaultChatTransport({
          api: 'http://localhost:3000/api/chat',
        }),
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
        onFinish: () => {
          callCount++;
          if (callCount === 2) {
            onFinishPromise.resolve();
          }
        },
      });

      await chat.sendMessage({
        text: 'Hello, world!',
      });

      // user submits the tool output
      await chat.addToolResult({
        tool: 'test-tool',
        toolCallId: 'tool-call-0',
        output: 'test-output',
      });

      // UI should show the tool output
      expect(chat.messages).toMatchInlineSnapshot(`
        [
          {
            "id": "id-0",
            "metadata": undefined,
            "parts": [
              {
                "text": "Hello, world!",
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
                "errorText": undefined,
                "input": {
                  "testArg": "test-value",
                },
                "output": "test-output",
                "preliminary": undefined,
                "providerExecuted": undefined,
                "rawInput": undefined,
                "state": "output-available",
                "title": undefined,
                "toolCallId": "tool-call-0",
                "type": "tool-test-tool",
              },
            ],
            "role": "assistant",
          },
        ]
      `);

      await onFinishPromise.promise;

      // 2nd call should happen after the stream is finished
      expect(server.calls.length).toBe(2);

      // check details of the 2nd call
      expect(await server.calls[1].requestBodyJson).toMatchInlineSnapshot(`
        {
          "id": "123",
          "messageId": "id-1",
          "messages": [
            {
              "id": "id-0",
              "parts": [
                {
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "user",
            },
            {
              "id": "id-1",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "input": {
                    "testArg": "test-value",
                  },
                  "output": "test-output",
                  "state": "output-available",
                  "toolCallId": "tool-call-0",
                  "type": "tool-test-tool",
                },
              ],
              "role": "assistant",
            },
          ],
          "trigger": "submit-message",
        }
      `);
    });
  });

  describe('experimental_queue', () => {
    function createQueueTransport() {
      const requests: Array<{
        messages: string[];
        body: unknown;
        headers: unknown;
        controller: ReadableStreamDefaultController<UIMessageChunk>;
      }> = [];

      const transport: ChatTransport<UIMessage> = {
        sendMessages: async ({ messages, body, headers }) =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              requests.push({
                messages: messages.map(
                  message => `${message.role}: ${getMessageText(message)}`,
                ),
                body,
                headers,
                controller,
              });
            },
          }),
        reconnectToStream: async () => null,
      };

      const startAnswer = (index: number, text: string) => {
        const { controller } = requests[index];
        controller.enqueue({ type: 'start' });
        controller.enqueue({ type: 'start-step' });
        controller.enqueue({ type: 'text-start', id: `text-${index}` });
        controller.enqueue({
          type: 'text-delta',
          id: `text-${index}`,
          delta: text,
        });
      };

      const finishAnswer = (index: number) => {
        const { controller } = requests[index];
        controller.enqueue({ type: 'text-end', id: `text-${index}` });
        controller.enqueue({ type: 'finish-step' });
        controller.enqueue({ type: 'finish', finishReason: 'stop' });
        controller.close();
      };

      const answer = (index: number, text: string) => {
        startAnswer(index, text);
        finishAnswer(index);
      };

      const waitForRequest = (count: number) =>
        vi.waitFor(() => expect(requests).toHaveLength(count));

      return {
        transport,
        requests,
        startAnswer,
        finishAnswer,
        answer,
        waitForRequest,
      };
    }

    function createQueueChat(
      transport: ChatTransport<UIMessage>,
      init: Partial<ChatInit<UIMessage>> = {},
    ) {
      return new TestChat({
        id: '123',
        generateId: mockId(),
        transport,
        experimental_queue: true,
        ...init,
      });
    }

    const conversation = (chat: TestChat) =>
      chat.messages.map(
        message => `${message.role}: ${getMessageText(message)}`,
      );

    it('should send a message right away when nothing is in progress', async () => {
      const { transport, requests, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      expect(chat.experimental_queuedMessages).toEqual([]);

      answer(0, 'answer one');
      await sent;

      expect(requests[0].messages).toEqual(['user: first']);
      expect(chat.status).toBe('ready');
    });

    it('should queue messages sent during a response and send them one at a time in order', async () => {
      const {
        transport,
        requests,
        startAnswer,
        finishAnswer,
        answer,
        waitForRequest,
      } = createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');
      await vi.waitFor(() => expect(chat.status).toBe('streaming'));

      await chat.sendMessage({ text: 'second' });
      await chat.sendMessage({ text: 'third' });

      expect(requests).toHaveLength(1);
      expect(chat.status).toBe('streaming');
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'second',
        'third',
      ]);
      expect(conversation(chat)).toEqual([
        'user: first',
        'assistant: answer one',
      ]);

      finishAnswer(0);
      await waitForRequest(2);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'third',
      ]);

      answer(1, 'answer two');
      await waitForRequest(3);
      expect(chat.experimental_queuedMessages).toEqual([]);

      answer(2, 'answer three');
      await sent;
      await vi.waitFor(() => expect(chat.status).toBe('ready'));

      expect(requests.map(request => request.messages)).toEqual([
        ['user: first'],
        ['user: first', 'assistant: answer one', 'user: second'],
        [
          'user: first',
          'assistant: answer one',
          'user: second',
          'assistant: answer two',
          'user: third',
        ],
      ]);
      expect(conversation(chat)).toEqual([
        'user: first',
        'assistant: answer one',
        'user: second',
        'assistant: answer two',
        'user: third',
        'assistant: answer three',
      ]);
    });

    it('should send the request options of each queued message with it', async () => {
      const {
        transport,
        requests,
        startAnswer,
        finishAnswer,
        answer,
        waitForRequest,
      } = createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');

      await chat.sendMessage({ text: 'second' }, { body: { mode: 'fast' } });

      finishAnswer(0);
      await waitForRequest(2);
      answer(1, 'answer two');
      await sent;

      expect(requests[1].body).toMatchObject({ mode: 'fast' });
    });

    it('should not send a removed message', async () => {
      const { transport, requests, startAnswer, finishAnswer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');

      await chat.sendMessage({ text: 'second' });
      chat.experimental_removeQueuedMessage(
        chat.experimental_queuedMessages[0].id,
      );
      expect(chat.experimental_queuedMessages).toEqual([]);

      finishAnswer(0);
      await sent;
      await vi.waitFor(() => expect(chat.status).toBe('ready'));

      expect(requests).toHaveLength(1);
      expect(conversation(chat)).toEqual([
        'user: first',
        'assistant: answer one',
      ]);
    });

    it('should pause the queue on stop and resume it in order with the next message', async () => {
      const { transport, requests, startAnswer, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      void chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');
      await vi.waitFor(() => expect(chat.status).toBe('streaming'));

      await chat.sendMessage({ text: 'second' });
      await chat.stop();

      expect(chat.status).toBe('ready');
      expect(requests).toHaveLength(1);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'second',
      ]);

      const resumed = chat.sendMessage({ text: 'third' });
      await waitForRequest(2);
      expect(requests[1].messages.at(-1)).toBe('user: second');
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'third',
      ]);

      answer(1, 'answer two');
      await waitForRequest(3);
      answer(2, 'answer three');
      await resumed;

      expect(requests[2].messages.at(-1)).toBe('user: third');
    });

    it('should pause the queue when a response fails', async () => {
      const { transport, requests, startAnswer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');

      await chat.sendMessage({ text: 'second' });
      requests[0].controller.error(new Error('boom'));
      await sent;

      expect(chat.status).toBe('error');
      expect(requests).toHaveLength(1);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'second',
      ]);
    });

    it('should stop the response and send a queued message now', async () => {
      const { transport, requests, startAnswer, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      void chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');
      await vi.waitFor(() => expect(chat.status).toBe('streaming'));

      await chat.sendMessage({ text: 'second' });
      await chat.sendMessage({ text: 'third' });

      const sentNow = chat.experimental_sendQueuedMessageNow(
        chat.experimental_queuedMessages[1].id,
      );
      await waitForRequest(2);
      expect(requests[1].messages.at(-1)).toBe('user: third');
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'second',
      ]);

      answer(1, 'answer three');
      await waitForRequest(3);
      answer(2, 'answer two');
      await sentNow;

      expect(requests[2].messages.at(-1)).toBe('user: second');
    });

    it('should wait for a tool approval and send queued messages after the approved request', async () => {
      const { transport, requests, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport, {
        sendAutomaticallyWhen:
          lastAssistantMessageIsCompleteWithApprovalResponses,
      });

      const sent = chat.sendMessage({ text: 'delete the file' });
      await waitForRequest(1);
      const { controller } = requests[0];
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'deleteFile',
        input: { path: 'a.txt' },
      });
      controller.enqueue({
        type: 'tool-approval-request',
        approvalId: 'approval-1',
        toolCallId: 'call-1',
      });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish' });
      controller.close();
      await sent;

      await chat.sendMessage({ text: 'then list the files' });
      expect(requests).toHaveLength(1);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'then list the files',
      ]);

      const approved = chat.addToolApprovalResponse({
        id: 'approval-1',
        approved: true,
      });
      await waitForRequest(2);
      expect(requests[1].messages.at(-1)).toBe('assistant: ');

      requests[1].controller.enqueue({
        type: 'tool-output-available',
        toolCallId: 'call-1',
        output: 'deleted',
      });
      answer(1, 'deleted');
      await waitForRequest(3);
      expect(requests[2].messages.at(-1)).toBe('user: then list the files');

      answer(2, 'no files left');
      await approved;
      await vi.waitFor(() => expect(chat.status).toBe('ready'));
      expect(chat.experimental_queuedMessages).toEqual([]);
    });

    it('should wait for a client tool result and send queued messages after the tool result request', async () => {
      const { transport, requests, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport, {
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
      });

      const sent = chat.sendMessage({ text: 'where am i' });
      await waitForRequest(1);
      const { controller } = requests[0];
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'getLocation',
        input: {},
      });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish' });
      controller.close();
      await sent;

      await chat.sendMessage({ text: 'and the weather there' });
      expect(requests).toHaveLength(1);

      void chat.addToolOutput({
        tool: 'getLocation',
        toolCallId: 'call-1',
        output: 'Paris',
      });
      await waitForRequest(2);
      expect(requests[1].messages.at(-1)).toBe('assistant: ');

      answer(1, 'you are in Paris');
      await waitForRequest(3);
      expect(requests[2].messages.at(-1)).toBe('user: and the weather there');
    });

    it('should queue a message sent right after another one while idle', async () => {
      const { transport, requests, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      const first = chat.sendMessage({ text: 'first' });
      const second = chat.sendMessage({ text: 'second' });
      await waitForRequest(1);
      await second;

      expect(requests).toHaveLength(1);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'second',
      ]);

      answer(0, 'answer one');
      await waitForRequest(2);
      answer(1, 'answer two');
      await first;

      expect(requests[1].messages.at(-1)).toBe('user: second');
    });

    it('should resume the queue after a stop during a partial tool call', async () => {
      const { transport, requests, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      void chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      const { controller } = requests[0];
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-start',
        toolCallId: 'call-1',
        toolName: 'weather',
      });
      await vi.waitFor(() => expect(chat.status).toBe('streaming'));

      await chat.sendMessage({ text: 'second' });
      await chat.stop();
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'second',
      ]);

      const resumed = chat.sendMessage({ text: 'third' });
      await waitForRequest(2);
      expect(requests[1].messages.at(-1)).toBe('user: second');

      answer(1, 'answer two');
      await waitForRequest(3);
      answer(2, 'answer three');
      await resumed;
    });

    it('should still wait for a tool approval after an earlier stop', async () => {
      const { transport, requests, startAnswer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      void chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');
      await chat.stop();

      const sent = chat.sendMessage({ text: 'delete the file' });
      await waitForRequest(2);
      const { controller } = requests[1];
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'deleteFile',
        input: { path: 'a.txt' },
      });
      controller.enqueue({
        type: 'tool-approval-request',
        approvalId: 'approval-1',
        toolCallId: 'call-1',
      });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish' });
      controller.close();
      await sent;

      await chat.sendMessage({ text: 'then list the files' });

      expect(requests).toHaveLength(2);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'then list the files',
      ]);
    });

    it('should resume the queue with the next message after a stop while waiting for a tool approval', async () => {
      const { transport, requests, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'delete the file' });
      await waitForRequest(1);
      const { controller } = requests[0];
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'deleteFile',
        input: { path: 'a.txt' },
      });
      controller.enqueue({
        type: 'tool-approval-request',
        approvalId: 'approval-1',
        toolCallId: 'call-1',
      });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish' });
      controller.close();
      await sent;

      await chat.sendMessage({ text: 'never mind, list the files' });
      expect(requests).toHaveLength(1);

      await chat.stop();

      const resumed = chat.sendMessage({ text: 'and count them' });
      await waitForRequest(2);
      expect(requests[1].messages.at(-1)).toBe(
        'user: never mind, list the files',
      );

      answer(1, 'a.txt');
      await waitForRequest(3);
      expect(requests[2].messages.at(-1)).toBe('user: and count them');
      answer(2, 'one file');
      await resumed;
    });

    it('should not send queued messages when the chat is stopped during an async sendAutomaticallyWhen', async () => {
      const { transport, requests, startAnswer, finishAnswer, waitForRequest } =
        createQueueTransport();
      const decision = createResolvablePromise<boolean>();
      let decisionRequested = false;
      const chat = createQueueChat(transport, {
        sendAutomaticallyWhen: () => {
          decisionRequested = true;
          return decision.promise;
        },
      });

      const sent = chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');
      await chat.sendMessage({ text: 'second' });

      finishAnswer(0);
      await vi.waitFor(() => expect(decisionRequested).toBe(true));

      await chat.stop();
      decision.resolve(false);
      await sent;

      expect(requests).toHaveLength(1);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'second',
      ]);
    });

    it('should keep the queue paused after a stop when a response finishes that the user did not start', async () => {
      const { transport, requests, startAnswer, waitForRequest } =
        createQueueTransport();
      let reconnects = 0;
      transport.reconnectToStream = async () => {
        reconnects++;
        return reconnects > 1
          ? null
          : new ReadableStream<UIMessageChunk>({
              start(controller) {
                controller.enqueue({ type: 'start' });
                controller.enqueue({ type: 'finish' });
                controller.close();
              },
            });
      };
      const chat = createQueueChat(transport);

      void chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');
      await vi.waitFor(() => expect(chat.status).toBe('streaming'));
      await chat.sendMessage({ text: 'second' });
      await chat.stop();

      await chat.resumeStream();

      expect(reconnects).toBe(1);
      expect(requests).toHaveLength(1);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'second',
      ]);
    });

    it('should stop the response and clear the queue when a message is edited', async () => {
      const { transport, requests, startAnswer, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      void chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');
      await vi.waitFor(() => expect(chat.status).toBe('streaming'));
      await chat.sendMessage({ text: 'second' });

      const edited = chat.sendMessage({
        text: 'first edited',
        messageId: chat.messages[0].id,
      });
      await waitForRequest(2);
      expect(chat.experimental_queuedMessages).toEqual([]);

      answer(1, 'answer edited');
      await edited;

      expect(requests[1].messages).toEqual(['user: first edited']);
      expect(requests).toHaveLength(2);
      expect(conversation(chat)).toEqual([
        'user: first edited',
        'assistant: answer edited',
      ]);
    });

    it('should stop the response and clear the queue on regenerate', async () => {
      const { transport, requests, startAnswer, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      void chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');
      await vi.waitFor(() => expect(chat.status).toBe('streaming'));
      await chat.sendMessage({ text: 'second' });

      const regenerated = chat.regenerate();
      await waitForRequest(2);
      expect(chat.experimental_queuedMessages).toEqual([]);

      answer(1, 'answer again');
      await regenerated;

      expect(requests[1].messages).toEqual(['user: first']);
      expect(requests).toHaveLength(2);
      expect(conversation(chat)).toEqual([
        'user: first',
        'assistant: answer again',
      ]);
    });

    it('should send a message queued during a regenerate after a stop', async () => {
      const { transport, requests, startAnswer, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      void chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');
      await vi.waitFor(() => expect(chat.status).toBe('streaming'));
      await chat.stop();

      const regenerated = chat.regenerate();
      await waitForRequest(2);
      startAnswer(1, 'answer again');
      await vi.waitFor(() => expect(chat.status).toBe('streaming'));
      await chat.sendMessage({ text: 'second' });

      requests[1].controller.enqueue({ type: 'text-end', id: 'text-1' });
      requests[1].controller.enqueue({ type: 'finish-step' });
      requests[1].controller.enqueue({ type: 'finish', finishReason: 'stop' });
      requests[1].controller.close();
      await waitForRequest(3);

      expect(requests[2].messages.at(-1)).toBe('user: second');
      answer(2, 'answer two');
      await regenerated;
    });

    it('should send queued messages after a client tool result without sendAutomaticallyWhen', async () => {
      const { transport, requests, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'where am i' });
      await waitForRequest(1);
      const { controller } = requests[0];
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'getLocation',
        input: {},
      });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish' });
      controller.close();
      await sent;

      await chat.sendMessage({ text: 'and the weather there' });
      expect(requests).toHaveLength(1);

      await chat.addToolOutput({
        tool: 'getLocation',
        toolCallId: 'call-1',
        output: 'Paris',
      });
      await waitForRequest(2);

      expect(requests[1].messages.at(-1)).toBe('user: and the weather there');
      expect(chat.messages[1].parts).toContainEqual(
        expect.objectContaining({ state: 'output-available', output: 'Paris' }),
      );
      answer(1, 'sunny');
      await vi.waitFor(() => expect(chat.status).toBe('ready'));
    });

    const streamApprovalRequest = (
      controller: ReadableStreamDefaultController<UIMessageChunk>,
    ) => {
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'deleteFile',
        input: {},
      });
      controller.enqueue({
        type: 'tool-approval-request',
        approvalId: 'approval-1',
        toolCallId: 'call-1',
      });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish' });
      controller.close();
    };

    it('should send the request options of the message that sends a responded tool approval', async () => {
      const { transport, requests, waitForRequest } = createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'delete it' });
      await waitForRequest(1);
      streamApprovalRequest(requests[0].controller);
      await sent;
      await chat.addToolApprovalResponse({ id: 'approval-1', approved: true });

      void chat.sendMessage(
        { text: 'second' },
        { headers: { 'x-tenant': 't1' }, body: { tenant: 't1' } },
      );
      await waitForRequest(2);

      expect(requests[1].messages).toEqual(['user: delete it', 'assistant: ']);
      expect(requests[1].body).toMatchObject({ tenant: 't1' });
      expect(requests[1].headers).toMatchObject({ 'x-tenant': 't1' });
    });

    it('should send the request options of a queued message sent now with a responded tool approval', async () => {
      const { transport, requests, waitForRequest } = createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'delete it' });
      await waitForRequest(1);
      streamApprovalRequest(requests[0].controller);
      await sent;

      await chat.sendMessage(
        { text: 'second' },
        { headers: { 'x-tenant': 't1' }, body: { tenant: 't1' } },
      );
      await chat.addToolApprovalResponse({ id: 'approval-1', approved: true });

      void chat.experimental_sendQueuedMessageNow(
        chat.experimental_queuedMessages[0].id,
      );
      await waitForRequest(2);

      expect(requests[1].messages).toEqual(['user: delete it', 'assistant: ']);
      expect(requests[1].body).toMatchObject({ tenant: 't1' });
      expect(requests[1].headers).toMatchObject({ 'x-tenant': 't1' });
    });

    it.each([true, false])(
      'should queue a message sent while sendAutomaticallyWhen decides (%s)',
      async sendAutomatically => {
        const { transport, requests, answer, waitForRequest } =
          createQueueTransport();
        const decision = createResolvablePromise<boolean>();
        let decisions = 0;
        const chat = createQueueChat(transport, {
          sendAutomaticallyWhen: () =>
            decisions++ === 0 ? decision.promise : false,
        });

        const sent = chat.sendMessage({ text: 'first' });
        await waitForRequest(1);
        answer(0, 'answer one');
        await vi.waitFor(() => expect(decisions).toBe(1));

        void chat.sendMessage({ text: 'second' });
        await vi.waitFor(() =>
          expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
            'second',
          ]),
        );
        expect(requests).toHaveLength(1);

        decision.resolve(sendAutomatically);
        await waitForRequest(2);

        if (sendAutomatically) {
          expect(requests[1].messages.at(-1)).toBe('assistant: answer one');
          answer(1, 'continued');
          await waitForRequest(3);
          expect(requests[2].messages.at(-1)).toBe('user: second');
          answer(2, 'answer two');
        } else {
          expect(requests[1].messages.at(-1)).toBe('user: second');
          answer(1, 'answer two');
        }
        await sent;
        await vi.waitFor(() => expect(chat.status).toBe('ready'));
      },
    );

    it.each(['stop', 'dispose'] as const)(
      'should cancel a pending send-now operation on a later %s',
      async cancel => {
        const callbackStarted = createResolvablePromise<void>();
        const callbackCanFinish = createResolvablePromise<void>();
        const sendMessages = vi.fn(async () =>
          convertArrayToReadableStream<UIMessageChunk>([
            { type: 'start' },
            { type: 'start-step' },
            {
              type: 'tool-input-available',
              toolCallId: 'call-1',
              toolName: 'getLocation',
              input: {},
            },
            { type: 'finish-step' },
            { type: 'finish' },
          ]),
        );
        const chat = createQueueChat(
          { sendMessages, reconnectToStream: async () => null },
          {
            onToolCall: async () => {
              callbackStarted.resolve();
              await callbackCanFinish.promise;
            },
          },
        );

        const sent = chat.sendMessage({ text: 'first' });
        await callbackStarted.promise;
        await chat.sendMessage({ text: 'second' });
        const queuedId = chat.experimental_queuedMessages[0].id;
        const sendingNow = chat.experimental_sendQueuedMessageNow(queuedId);
        const cancelled = chat[cancel]();

        callbackCanFinish.resolve();
        await Promise.all([sent, sendingNow, cancelled]);

        expect(sendMessages).toHaveBeenCalledOnce();
        expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
          'second',
        ]);
        expect(conversation(chat)).toEqual(['user: first', 'assistant: ']);
      },
    );

    it('should send a queued message now while sendAutomaticallyWhen decides', async () => {
      const { transport, requests, answer, waitForRequest } =
        createQueueTransport();
      const decision = createResolvablePromise<boolean>();
      let decisions = 0;
      const chat = createQueueChat(transport, {
        sendAutomaticallyWhen: () =>
          decisions++ === 0 ? decision.promise : false,
      });

      void chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      answer(0, 'answer one');
      await vi.waitFor(() => expect(decisions).toBe(1));
      void chat.sendMessage({ text: 'second' });
      await vi.waitFor(() =>
        expect(chat.experimental_queuedMessages).toHaveLength(1),
      );

      void chat.experimental_sendQueuedMessageNow(
        chat.experimental_queuedMessages[0].id,
      );
      await waitForRequest(2);
      expect(requests[1].messages.at(-1)).toBe('user: second');

      decision.resolve(true);
      answer(1, 'answer two');
      await vi.waitFor(() => expect(chat.status).toBe('ready'));
      await vi.advanceTimersByTimeAsync(10);
      expect(requests).toHaveLength(2);
    });

    it.each([false, true])(
      'should send an answered tool approval and the queued message after a pending sendAutomaticallyWhen decides %s',
      async sendAutomatically => {
        const { transport, requests, answer, waitForRequest } =
          createQueueTransport();
        const decision = createResolvablePromise<boolean>();
        let decisions = 0;
        const chat = createQueueChat(transport, {
          sendAutomaticallyWhen: () =>
            decisions++ === 1 ? decision.promise : false,
        });

        const sent = chat.sendMessage({ text: 'delete it' });
        await waitForRequest(1);
        streamApprovalRequest(requests[0].controller);
        await sent;

        void chat.addToolApprovalResponse({
          id: 'approval-1',
          approved: true,
        });
        await vi.waitFor(() => expect(decisions).toBe(2));
        void chat.sendMessage(
          { text: 'second' },
          { headers: { 'x-tenant': 't1' }, body: { tenant: 't1' } },
        );
        await vi.waitFor(() =>
          expect(chat.experimental_queuedMessages).toHaveLength(1),
        );

        decision.resolve(sendAutomatically);
        await waitForRequest(2);
        expect(requests[1].messages).toEqual([
          'user: delete it',
          'assistant: ',
        ]);
        if (!sendAutomatically) {
          expect(requests[1].body).toMatchObject({ tenant: 't1' });
        }

        requests[1].controller.enqueue({ type: 'start' });
        requests[1].controller.enqueue({
          type: 'tool-output-available',
          toolCallId: 'call-1',
          output: 'deleted',
        });
        requests[1].controller.enqueue({ type: 'finish' });
        requests[1].controller.close();
        await waitForRequest(3);
        expect(requests[2].messages.at(-1)).toBe('user: second');
        answer(2, 'answer two');
        await vi.waitFor(() => expect(chat.status).toBe('ready'));
        expect(requests).toHaveLength(3);
      },
    );

    it('should not send an answered tool approval after a stop while sendAutomaticallyWhen decides', async () => {
      const { transport, requests, waitForRequest } = createQueueTransport();
      const decision = createResolvablePromise<boolean>();
      let decisions = 0;
      const chat = createQueueChat(transport, {
        sendAutomaticallyWhen: () =>
          decisions++ === 1 ? decision.promise : false,
      });

      const sent = chat.sendMessage({ text: 'delete it' });
      await waitForRequest(1);
      streamApprovalRequest(requests[0].controller);
      await sent;

      void chat.addToolApprovalResponse({ id: 'approval-1', approved: true });
      await vi.waitFor(() => expect(decisions).toBe(2));
      void chat.sendMessage({ text: 'second' });
      await vi.waitFor(() =>
        expect(chat.experimental_queuedMessages).toHaveLength(1),
      );
      const stopped = chat.stop();
      decision.resolve(false);
      await stopped;
      await vi.advanceTimersByTimeAsync(10);

      expect(requests).toHaveLength(1);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'second',
      ]);
    });

    it('should send a responded tool approval before the queued messages when the user sends again', async () => {
      const { transport, requests, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'delete it' });
      await waitForRequest(1);
      const { controller } = requests[0];
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'deleteFile',
        input: {},
      });
      controller.enqueue({
        type: 'tool-approval-request',
        approvalId: 'approval-1',
        toolCallId: 'call-1',
      });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish' });
      controller.close();
      await sent;

      await chat.sendMessage({ text: 'second' });
      await chat.addToolApprovalResponse({ id: 'approval-1', approved: true });
      expect(requests).toHaveLength(1);

      void chat.sendMessage({ text: 'third' });
      await waitForRequest(2);
      expect(requests[1].messages).toEqual(['user: delete it', 'assistant: ']);

      requests[1].controller.enqueue({ type: 'start' });
      requests[1].controller.enqueue({ type: 'start-step' });
      requests[1].controller.enqueue({
        type: 'tool-output-available',
        toolCallId: 'call-1',
        output: 'deleted',
      });
      requests[1].controller.enqueue({ type: 'finish-step' });
      requests[1].controller.enqueue({ type: 'finish' });
      requests[1].controller.close();
      await waitForRequest(3);
      expect(requests[2].messages.at(-1)).toBe('user: second');

      answer(2, 'answer two');
      await waitForRequest(4);
      expect(requests[3].messages.at(-1)).toBe('user: third');
      answer(3, 'answer three');
      await vi.waitFor(() => expect(chat.status).toBe('ready'));
    });

    it('should send a responded tool approval before a queued message that is sent now', async () => {
      const { transport, requests, answer, waitForRequest } =
        createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'delete it' });
      await waitForRequest(1);
      const { controller } = requests[0];
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'deleteFile',
        input: {},
      });
      controller.enqueue({
        type: 'tool-approval-request',
        approvalId: 'approval-1',
        toolCallId: 'call-1',
      });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish' });
      controller.close();
      await sent;

      await chat.sendMessage({ text: 'second' });
      await chat.addToolApprovalResponse({ id: 'approval-1', approved: true });

      void chat.experimental_sendQueuedMessageNow(
        chat.experimental_queuedMessages[0].id,
      );
      await waitForRequest(2);
      expect(requests[1].messages).toEqual(['user: delete it', 'assistant: ']);

      requests[1].controller.enqueue({ type: 'start' });
      requests[1].controller.enqueue({
        type: 'tool-output-available',
        toolCallId: 'call-1',
        output: 'deleted',
      });
      requests[1].controller.enqueue({ type: 'finish' });
      requests[1].controller.close();
      await waitForRequest(3);
      expect(requests[2].messages.at(-1)).toBe('user: second');
      answer(2, 'answer two');
      await vi.waitFor(() => expect(chat.status).toBe('ready'));
    });

    it('should pause the queue when a response is interrupted', async () => {
      const { transport, requests, startAnswer, answer, waitForRequest } =
        createQueueTransport();
      transport.reconnectToStream = async () =>
        new ReadableStream<UIMessageChunk>({
          start(controller) {
            controller.enqueue({ type: 'start' });
            controller.enqueue({ type: 'finish' });
            controller.close();
          },
        });
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'partial');
      await vi.waitFor(() => expect(chat.status).toBe('streaming'));
      await chat.sendMessage({ text: 'second' });

      const { controller } = requests[0];
      controller.enqueue({ type: 'text-end', id: 'text-0' });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish', finishReason: 'interrupted' });
      controller.close();
      await sent;

      await chat.resumeStream();
      expect(requests).toHaveLength(1);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'second',
      ]);

      void chat.sendMessage({ text: 'third' });
      await waitForRequest(2);
      expect(requests[1].messages.at(-1)).toBe('user: second');
      answer(1, 'answer two');
      await waitForRequest(3);
      expect(requests[2].messages.at(-1)).toBe('user: third');
      answer(2, 'answer three');
      await vi.waitFor(() => expect(chat.status).toBe('ready'));
    });

    it('should not send queued messages when a tool result arrives after a stop', async () => {
      const { transport, requests, waitForRequest } = createQueueTransport();
      const chat = createQueueChat(transport);

      const sent = chat.sendMessage({ text: 'where am i' });
      await waitForRequest(1);
      const { controller } = requests[0];
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'getLocation',
        input: {},
      });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish' });
      controller.close();
      await sent;

      await chat.sendMessage({ text: 'and the weather there' });
      await chat.stop();
      await chat.addToolOutput({
        tool: 'getLocation',
        toolCallId: 'call-1',
        output: 'Paris',
      });
      await vi.advanceTimersByTimeAsync(10);

      expect(requests).toHaveLength(1);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'and the weather there',
      ]);
    });

    it('should not send queued messages when the chat is stopped while a tool result checks sendAutomaticallyWhen', async () => {
      const { transport, requests, waitForRequest } = createQueueTransport();
      let sendAutomatically: ((value: boolean) => void) | undefined;
      const chat = createQueueChat(transport, {
        sendAutomaticallyWhen: () =>
          new Promise<boolean>(resolve => {
            sendAutomatically = resolve;
          }),
      });

      const sent = chat.sendMessage({ text: 'where am i' });
      await waitForRequest(1);
      const { controller } = requests[0];
      controller.enqueue({ type: 'start' });
      controller.enqueue({ type: 'start-step' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'getLocation',
        input: {},
      });
      controller.enqueue({ type: 'finish-step' });
      controller.enqueue({ type: 'finish' });
      controller.close();
      await vi.waitFor(() => expect(sendAutomatically).toBeDefined());
      sendAutomatically!(false);
      await sent;
      sendAutomatically = undefined;

      await chat.sendMessage({ text: 'and the weather there' });
      void chat.addToolOutput({
        tool: 'getLocation',
        toolCallId: 'call-1',
        output: 'Paris',
      });
      await vi.waitFor(() => expect(sendAutomatically).toBeDefined());

      const stopped = chat.stop();
      sendAutomatically!(false);
      await stopped;
      await vi.advanceTimersByTimeAsync(10);

      expect(requests).toHaveLength(1);
      expect(chat.experimental_queuedMessages.map(getMessageText)).toEqual([
        'and the weather there',
      ]);
    });

    it('should send right away while a response is in progress when the queue is disabled', async () => {
      const { transport, startAnswer, waitForRequest } = createQueueTransport();
      const chat = new TestChat({ id: '123', generateId: mockId(), transport });

      void chat.sendMessage({ text: 'first' });
      await waitForRequest(1);
      startAnswer(0, 'answer one');

      void chat.sendMessage({ text: 'second' });
      await waitForRequest(2);

      expect(chat.experimental_queuedMessages).toEqual([]);
    });
  });
});
