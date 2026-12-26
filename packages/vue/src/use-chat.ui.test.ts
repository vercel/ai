import { mockId } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { render, screen, waitFor } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defineComponent,
  effectScope,
  h,
  nextTick,
  ref,
  type PropType,
} from 'vue';
import { setupTestComponent } from './setup-test-component';
import { useChat } from './use-chat';

function formatChunk(part: UIMessageChunk) {
  return `data: ${JSON.stringify(part)}\n\n`;
}

const server = createTestServer({
  '/api/chat': {},
});

function createControlledTransport() {
  let controller!: ReadableStreamDefaultController<UIMessageChunk>;
  const stream = new ReadableStream<UIMessageChunk>({
    start(streamController) {
      controller = streamController;
    },
  });

  return {
    controller,
    transport: {
      sendMessages: async () => stream,
      reconnectToStream: async () => null,
    } satisfies ChatTransport<UIMessage>,
  };
}

function createIdleTransport(close: () => void): ChatTransport<UIMessage> {
  return {
    close,
    sendMessages: async () => new ReadableStream<UIMessageChunk>(),
    reconnectToStream: async () => null,
  };
}

async function waitForCondition(condition: () => boolean) {
  for (let index = 0; index < 100; index++) {
    await Promise.resolve();
    await nextTick();

    if (condition()) {
      return;
    }
  }

  throw new Error('Condition was not met');
}

function getText(message: UIMessage | undefined) {
  return message?.parts
    .map(part => (part.type === 'text' ? part.text : ''))
    .join('');
}

const MessageText = defineComponent({
  props: {
    message: {
      type: Object as PropType<UIMessage>,
      required: true,
    },
  },
  setup(props) {
    return () =>
      h(
        'span',
        { 'data-testid': `message-${props.message.id}` },
        getText(props.message),
      );
  },
});

const PartText = defineComponent({
  props: {
    part: {
      type: Object as PropType<UIMessage['parts'][number]>,
      required: true,
    },
    testId: {
      type: String,
      required: true,
    },
  },
  setup(props) {
    return () =>
      h(
        'span',
        { 'data-testid': props.testId },
        props.part.type === 'text' ? props.part.text : '',
      );
  },
});

const MessageWithPartChild = defineComponent({
  props: {
    message: {
      type: Object as PropType<UIMessage>,
      required: true,
    },
  },
  setup(props) {
    return () =>
      h('div', [
        h(MessageText, { message: props.message }),
        props.message.parts[0] != null
          ? h(PartText, {
              part: props.message.parts[0],
              testId: `part-${props.message.id}`,
            })
          : null,
      ]);
  },
});

describe('useChat', () => {
  describe('transport lifecycle', () => {
    it('does not close a caller-owned transport shared by multiple scopes', () => {
      const close = vi.fn();
      const transport = createIdleTransport(close);
      const firstScope = effectScope();
      const secondScope = effectScope();

      firstScope.run(() => useChat({ transport }));
      secondScope.run(() => useChat({ transport }));

      firstScope.stop();
      secondScope.stop();
      expect(close).not.toHaveBeenCalled();
    });
  });

  describe('initial messages', () => {
    setupTestComponent(
      defineComponent({
        setup() {
          const { messages } = useChat({
            messages: [
              {
                id: 'id-0',
                role: 'user',
                parts: [{ type: 'text', text: 'hi' }],
              },
            ],
          });
          return () =>
            h(
              'div',
              { 'data-testid': 'messages' },
              JSON.stringify(messages.value),
            );
        },
      }),
    );

    it('seeds messages from init', () => {
      expect(
        JSON.parse(screen.getByTestId('messages').textContent ?? ''),
      ).toStrictEqual([
        { id: 'id-0', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
      ]);
    });
  });

  describe('caller-owned message arrays', () => {
    function createImmediateResponseTransport(): ChatTransport<UIMessage> {
      return {
        sendMessages: async () =>
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.enqueue({ type: 'text-start', id: '0' });
              controller.enqueue({
                type: 'text-delta',
                id: '0',
                delta: 'Hello',
              });
              controller.enqueue({ type: 'text-end', id: '0' });
              controller.close();
            },
          }),
        reconnectToStream: async () => null,
      };
    }

    it('does not mutate the initial messages array and allows resetting to it', async () => {
      const initialMessages: UIMessage[] = [];
      const scope = effectScope();
      const chat = scope.run(() =>
        useChat({
          generateId: mockId(),
          messages: initialMessages,
          transport: createImmediateResponseTransport(),
        }),
      )!;

      await chat.sendMessage({ text: 'hi' });

      expect(chat.messages.value).toHaveLength(2);
      expect(initialMessages).toHaveLength(0);

      chat.messages.value = initialMessages;
      expect(chat.messages.value).toHaveLength(0);

      scope.stop();
    });

    it('does not mutate an array assigned to messages.value', async () => {
      const assignedMessages: UIMessage[] = [
        { id: 'u-0', role: 'user', parts: [{ type: 'text', text: 'before' }] },
      ];
      const scope = effectScope();
      const chat = scope.run(() =>
        useChat({
          generateId: mockId(),
          transport: createImmediateResponseTransport(),
        }),
      )!;

      chat.messages.value = assignedMessages;
      await chat.sendMessage({ text: 'hi' });

      expect(chat.messages.value).toHaveLength(3);
      expect(assignedMessages).toHaveLength(1);

      scope.stop();
    });

    it('does not mutate caller arrays on replaceMessage', async () => {
      const initialMessage: UIMessage = {
        id: 'a-0',
        role: 'assistant',
        parts: [
          {
            type: 'tool-weather',
            toolCallId: 'tc-1',
            state: 'input-available',
            input: { city: 'NYC' },
          },
        ],
      };
      const initialMessages: UIMessage[] = [initialMessage];
      const scope = effectScope();
      const chat = scope.run(() =>
        useChat({
          generateId: mockId(),
          messages: initialMessages,
          transport: createImmediateResponseTransport(),
        }),
      )!;

      await chat.addToolOutput({
        tool: 'weather',
        toolCallId: 'tc-1',
        output: 'sunny',
      });

      expect(initialMessages).toHaveLength(1);
      expect(initialMessages[0]).toBe(initialMessage);
      expect(chat.messages.value[0]).not.toBe(initialMessage);

      scope.stop();
    });

    it('does not mutate messages arrays previously passed to onFinish', async () => {
      const onFinishSnapshots: UIMessage[][] = [];
      const scope = effectScope();
      const chat = scope.run(() =>
        useChat({
          generateId: mockId(),
          transport: createImmediateResponseTransport(),
          onFinish({ messages }) {
            onFinishSnapshots.push(messages);
          },
        }),
      )!;

      await chat.sendMessage({ text: 'first' });
      expect(onFinishSnapshots).toHaveLength(1);
      expect(onFinishSnapshots[0]).toHaveLength(2);

      await chat.sendMessage({ text: 'second' });
      expect(onFinishSnapshots).toHaveLength(2);
      expect(onFinishSnapshots[0]).toHaveLength(2);
      expect(onFinishSnapshots[1]).toHaveLength(4);

      scope.stop();
    });
  });

  describe('data protocol stream', () => {
    setupTestComponent(
      defineComponent({
        setup() {
          const { messages, status, error, sendMessage } = useChat({
            generateId: mockId(),
          });
          return () =>
            h('div', [
              h('div', { 'data-testid': 'status' }, status.value),
              error.value
                ? h('div', { 'data-testid': 'error' }, error.value.toString())
                : null,
              h(
                'div',
                { 'data-testid': 'messages' },
                JSON.stringify(messages.value),
              ),
              h('button', {
                'data-testid': 'do-send',
                onClick: () => sendMessage({ text: 'hi' }),
              }),
            ]);
        },
      }),
    );

    it('streams an assistant response and ends in ready status', async () => {
      server.urls['/api/chat'].response = {
        type: 'stream-chunks',
        chunks: [
          formatChunk({ type: 'text-start', id: '0' }),
          formatChunk({ type: 'text-delta', id: '0', delta: 'Hello' }),
          formatChunk({ type: 'text-delta', id: '0', delta: ', world.' }),
          formatChunk({ type: 'text-end', id: '0' }),
        ],
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await waitFor(() => {
        expect(
          JSON.parse(screen.getByTestId('messages').textContent ?? ''),
        ).toStrictEqual([
          {
            id: 'id-0',
            role: 'user',
            parts: [{ type: 'text', text: 'hi' }],
          },
          {
            id: 'id-1',
            role: 'assistant',
            parts: [{ type: 'text', text: 'Hello, world.', state: 'done' }],
          },
        ]);
      });
      expect(screen.getByTestId('status').textContent).toBe('ready');
    });

    it('surfaces server errors and sets status to error', async () => {
      server.urls['/api/chat'].response = {
        type: 'error',
        status: 404,
        body: 'Not found',
      };

      await userEvent.click(screen.getByTestId('do-send'));

      await screen.findByTestId('error');
      expect(screen.getByTestId('error').textContent).toBe(
        'AI_APICallError: Not found',
      );
      expect(screen.getByTestId('status').textContent).toBe('error');
    });
  });

  describe('reactive init', () => {
    setupTestComponent(
      defineComponent({
        setup() {
          const which = ref<'a' | 'b'>('a');
          const { messages, id } = useChat(() => ({
            id: which.value,
            messages:
              which.value === 'a'
                ? [
                    {
                      id: 'm-1',
                      role: 'user',
                      parts: [{ type: 'text', text: 'first' }],
                    },
                  ]
                : [],
          }));
          return () =>
            h('div', [
              h('div', { 'data-testid': 'id' }, id.value),
              h(
                'div',
                { 'data-testid': 'message-count' },
                String(messages.value.length),
              ),
              h('button', {
                'data-testid': 'swap',
                onClick: () => (which.value = 'b'),
              }),
            ]);
        },
      }),
    );

    it('recreates the chat and resets messages when init changes', async () => {
      expect(screen.getByTestId('id').textContent).toBe('a');
      expect(screen.getByTestId('message-count').textContent).toBe('1');

      await userEvent.click(screen.getByTestId('swap'));

      await waitFor(() => {
        expect(screen.getByTestId('id').textContent).toBe('b');
      });
      expect(screen.getByTestId('message-count').textContent).toBe('0');
    });
  });

  describe('clearError', () => {
    setupTestComponent(
      defineComponent({
        setup() {
          const { error, sendMessage, clearError } = useChat();
          return () =>
            h('div', [
              error.value
                ? h('div', { 'data-testid': 'error' }, error.value.toString())
                : null,
              h('button', {
                'data-testid': 'do-send',
                onClick: () => sendMessage({ text: 'hi' }),
              }),
              h('button', {
                'data-testid': 'do-clear',
                onClick: () => clearError(),
              }),
            ]);
        },
      }),
    );

    it('removes the error after clearError is called', async () => {
      server.urls['/api/chat'].response = {
        type: 'error',
        status: 500,
        body: 'boom',
      };

      await userEvent.click(screen.getByTestId('do-send'));
      await screen.findByTestId('error');

      await userEvent.click(screen.getByTestId('do-clear'));

      await waitFor(() => {
        expect(screen.queryByTestId('error')).toBeNull();
      });
    });
  });

  describe('throttle', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('publishes leading and trailing snapshots while callbacks remain immediate', async () => {
      const { controller, transport } = createControlledTransport();
      const onData = vi.fn();
      const onToolCall = vi.fn();
      const onFinish = vi.fn();
      const scope = effectScope();
      const chat = scope.run(() =>
        useChat({
          generateId: mockId(),
          onData,
          onFinish,
          onToolCall,
          throttle: 50,
          transport,
        }),
      )!;

      const request = chat.sendMessage({ text: 'hi' });
      await waitForCondition(() => chat.status.value === 'submitted');

      expect(chat.messages.value).toHaveLength(1);
      expect(getText(chat.messages.value[0])).toBe('hi');

      controller.enqueue({ type: 'text-start', id: '0' });
      controller.enqueue({ type: 'text-delta', id: '0', delta: 'Hel' });
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId: 'tool-call-1',
        toolName: 'weather',
        input: { city: 'London' },
      });
      controller.enqueue({
        type: 'data-notification',
        data: { message: 'processing' },
        transient: true,
      });

      await waitForCondition(
        () =>
          onData.mock.calls.length === 1 && onToolCall.mock.calls.length === 1,
      );

      // The stream and callbacks have progressed, but the assistant snapshot
      // is still waiting for the throttle interval.
      expect(chat.status.value).toBe('streaming');
      expect(chat.messages.value).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(50);
      await waitForCondition(() => chat.messages.value.length === 2);
      expect(getText(chat.messages.value[1])).toBe('Hel');

      const publishedMessages = chat.messages.value;
      controller.enqueue({ type: 'text-delta', id: '0', delta: 'lo' });
      controller.enqueue({
        type: 'data-notification',
        data: { message: 'still processing' },
        transient: true,
      });
      await waitForCondition(() => onData.mock.calls.length === 2);

      // Published parts are snapshots, so unrelated reactive reads cannot
      // expose the live message before the next publication.
      expect(chat.messages.value).toBe(publishedMessages);
      expect(getText(chat.messages.value[1])).toBe('Hel');

      controller.close();
      await request;

      // Completion flushes the trailing snapshot instead of waiting for the
      // next interval.
      expect(chat.status.value).toBe('ready');
      expect(getText(chat.messages.value[1])).toBe('Hello');
      expect(onFinish).toHaveBeenCalledTimes(1);
      scope.stop();
    });

    it.each([undefined, 0])(
      'does not throttle message publications when throttle is %s',
      async throttle => {
        const { controller, transport } = createControlledTransport();
        const scope = effectScope();
        const chat = scope.run(() =>
          useChat({
            generateId: mockId(),
            throttle,
            transport,
          }),
        )!;

        const request = chat.sendMessage({ text: 'hi' });
        await waitForCondition(() => chat.status.value === 'submitted');

        controller.enqueue({ type: 'text-start', id: '0' });
        controller.enqueue({ type: 'text-delta', id: '0', delta: 'Hello' });
        await waitForCondition(
          () => getText(chat.messages.value[1]) === 'Hello',
        );

        controller.close();
        await request;
        scope.stop();
      },
    );

    it.each([undefined, 0])(
      'updates child message and part props when throttle is %s',
      async throttle => {
        const { controller, transport } = createControlledTransport();
        let chat!: ReturnType<typeof useChat>;

        const { unmount } = render(
          defineComponent({
            setup() {
              chat = useChat({
                generateId: mockId(),
                throttle,
                transport,
              });

              return () => {
                const assistantMessage = chat.messages.value[1];
                return assistantMessage == null
                  ? null
                  : h(MessageWithPartChild, {
                      message: assistantMessage,
                    });
              };
            },
          }),
        );

        const request = chat.sendMessage({ text: 'hi' });
        await waitForCondition(() => chat.status.value === 'submitted');

        controller.enqueue({ type: 'text-start', id: '0' });
        controller.enqueue({ type: 'text-delta', id: '0', delta: 'Hel' });
        await waitForCondition(
          () =>
            screen.queryByTestId('message-id-1')?.textContent === 'Hel' &&
            screen.queryByTestId('part-id-1')?.textContent === 'Hel',
        );

        controller.enqueue({ type: 'text-delta', id: '0', delta: 'lo' });
        await waitForCondition(
          () =>
            screen.queryByTestId('message-id-1')?.textContent === 'Hello' &&
            screen.queryByTestId('part-id-1')?.textContent === 'Hello',
        );

        controller.close();
        await request;
        unmount();
      },
    );

    it('preserves unchanged historical child identities across throttled publications', async () => {
      const { controller, transport } = createControlledTransport();
      const renderCounts = new Map<string, number>();
      let chat!: ReturnType<typeof useChat>;
      const initialMessages: UIMessage[] = [
        {
          id: 'history-1',
          role: 'user',
          parts: [{ type: 'text', text: 'first' }],
        },
        {
          id: 'history-2',
          role: 'assistant',
          parts: [{ type: 'text', text: 'second' }],
        },
      ];

      const RenderCountingMessage = defineComponent({
        props: {
          message: {
            type: Object as PropType<UIMessage>,
            required: true,
          },
        },
        setup(props) {
          return () => {
            renderCounts.set(
              props.message.id,
              (renderCounts.get(props.message.id) ?? 0) + 1,
            );

            return h(MessageWithPartChild, { message: props.message });
          };
        },
      });

      const { unmount } = render(
        defineComponent({
          setup() {
            chat = useChat({
              generateId: mockId(),
              messages: initialMessages,
              throttle: 50,
              transport,
            });

            return () =>
              h(
                'div',
                chat.messages.value.map(message =>
                  h(RenderCountingMessage, {
                    key: message.id,
                    message,
                  }),
                ),
              );
          },
        }),
      );

      expect(renderCounts.get('history-1')).toBe(1);
      expect(renderCounts.get('history-2')).toBe(1);

      const request = chat.sendMessage({ text: 'hi' });
      await waitForCondition(() => chat.status.value === 'submitted');
      await nextTick();

      expect(renderCounts.get('history-1')).toBe(1);
      expect(renderCounts.get('history-2')).toBe(1);

      controller.enqueue({ type: 'text-start', id: '0' });
      controller.enqueue({ type: 'text-delta', id: '0', delta: 'Hel' });
      await waitForCondition(() => chat.status.value === 'streaming');
      await vi.advanceTimersByTimeAsync(50);
      await waitForCondition(
        () =>
          screen.queryByTestId('message-id-1')?.textContent === 'Hel' &&
          screen.queryByTestId('part-id-1')?.textContent === 'Hel',
      );

      expect(renderCounts.get('history-1')).toBe(1);
      expect(renderCounts.get('history-2')).toBe(1);

      controller.enqueue({ type: 'text-delta', id: '0', delta: 'lo' });
      await vi.advanceTimersByTimeAsync(50);
      await waitForCondition(
        () =>
          screen.queryByTestId('message-id-1')?.textContent === 'Hello' &&
          screen.queryByTestId('part-id-1')?.textContent === 'Hello',
      );

      expect(renderCounts.get('history-1')).toBe(1);
      expect(renderCounts.get('history-2')).toBe(1);

      controller.close();
      await request;
      unmount();
    });

    it('flushes the latest snapshot before error status is observable', async () => {
      const { controller, transport } = createControlledTransport();
      const scope = effectScope();
      const chat = scope.run(() =>
        useChat({
          generateId: mockId(),
          throttle: 50,
          transport,
        }),
      )!;

      const request = chat.sendMessage({ text: 'hi' });
      await waitForCondition(() => chat.status.value === 'submitted');

      controller.enqueue({ type: 'text-start', id: '0' });
      controller.enqueue({ type: 'text-delta', id: '0', delta: 'Hello' });
      controller.enqueue({ type: 'error', errorText: 'stream failed' });
      controller.close();
      await request;

      expect(chat.status.value).toBe('error');
      expect(chat.error.value?.message).toBe('stream failed');
      expect(getText(chat.messages.value[1])).toBe('Hello');
      scope.stop();
    });

    it('flushes the latest snapshot when an aborted request becomes ready', async () => {
      const { controller, transport } = createControlledTransport();
      const onData = vi.fn();
      const scope = effectScope();
      const chat = scope.run(() =>
        useChat({
          generateId: mockId(),
          onData,
          throttle: 50,
          transport,
        }),
      )!;

      const request = chat.sendMessage({ text: 'hi' });
      await waitForCondition(() => chat.status.value === 'submitted');

      controller.enqueue({ type: 'text-start', id: '0' });
      controller.enqueue({ type: 'text-delta', id: '0', delta: 'Hello' });
      controller.enqueue({
        type: 'data-notification',
        data: { message: 'processed' },
        transient: true,
      });
      await waitForCondition(() => onData.mock.calls.length === 1);
      expect(chat.messages.value).toHaveLength(1);

      await chat.stop();
      await request;

      expect(chat.status.value).toBe('ready');
      expect(getText(chat.messages.value[1])).toBe('Hello');
      scope.stop();
    });

    it('cancels pending publications when the reactive chat is replaced', async () => {
      const { controller, transport } = createControlledTransport();
      const id = ref('first-chat');
      const scope = effectScope();
      const chat = scope.run(() =>
        useChat(() => ({
          generateId: mockId(),
          id: id.value,
          throttle: 50,
          transport,
        })),
      )!;

      const request = chat.sendMessage({ text: 'hi' });
      await waitForCondition(() => chat.status.value === 'submitted');
      controller.enqueue({ type: 'text-start', id: '0' });
      controller.enqueue({ type: 'text-delta', id: '0', delta: 'Hello' });
      await waitForCondition(() => chat.status.value === 'streaming');

      id.value = 'second-chat';
      await nextTick();
      expect(chat.id.value).toBe('second-chat');
      expect(chat.messages.value).toEqual([]);

      await vi.advanceTimersByTimeAsync(50);
      expect(chat.messages.value).toEqual([]);

      controller.close();
      await request;
      expect(chat.status.value).toBe('ready');
      scope.stop();
    });

    it('cancels pending publications when the composable scope is disposed', async () => {
      const { controller, transport } = createControlledTransport();
      const scope = effectScope();
      const chat = scope.run(() =>
        useChat({
          generateId: mockId(),
          throttle: 50,
          transport,
        }),
      )!;

      const request = chat.sendMessage({ text: 'hi' });
      await waitForCondition(() => chat.status.value === 'submitted');
      controller.enqueue({ type: 'text-start', id: '0' });
      controller.enqueue({ type: 'text-delta', id: '0', delta: 'Hello' });
      await waitForCondition(() => chat.status.value === 'streaming');

      scope.stop();
      await vi.advanceTimersByTimeAsync(50);
      expect(chat.messages.value).toHaveLength(1);

      controller.close();
      await request;
      expect(chat.messages.value).toHaveLength(1);
    });
  });
});

describe('experimental_queue', () => {
  it('should expose queued messages and send them after the response finishes', async () => {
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
    const scope = effectScope();
    const helpers = scope.run(() =>
      useChat({ transport, experimental_queue: true }),
    )!;
    const chat = helpers;
    const text = (message: UIMessage) =>
      message.parts
        .map(part => (part.type === 'text' ? part.text : ''))
        .join('');

    const sent = chat.sendMessage({ text: 'first' });
    await vi.waitFor(() => expect(controllers).toHaveLength(1));
    await chat.sendMessage({ text: 'second' });

    expect(helpers.experimental_queuedMessages.value.map(text)).toEqual([
      'second',
    ]);

    controllers[0].enqueue({ type: 'start' });
    controllers[0].enqueue({ type: 'finish' });
    controllers[0].close();
    await vi.waitFor(() => expect(controllers).toHaveLength(2));

    expect(helpers.experimental_queuedMessages.value).toEqual([]);

    controllers[1].enqueue({ type: 'start' });
    controllers[1].enqueue({ type: 'finish' });
    controllers[1].close();
    await sent;
    scope.stop();
  });
});

describe('experimental_sendSteeringMessage', () => {
  it('should expose waiting steering messages until the transport reports the outcome', async () => {
    const controllers: ReadableStreamDefaultController<UIMessageChunk>[] = [];
    const outcomes: Array<
      (outcome: { type: 'delivered' | 'not-delivered' }) => void
    > = [];
    const interrupts: Array<boolean | undefined> = [];
    const removes: string[] = [];
    const transport: ChatTransport<UIMessage> = {
      sendMessages: async () =>
        new ReadableStream<UIMessageChunk>({
          start(controller) {
            controllers.push(controller);
          },
        }),
      reconnectToStream: async () => null,
      experimental_steerMessage: ({ interrupt }) =>
        new Promise(resolve => {
          interrupts.push(interrupt);
          outcomes.push(resolve);
        }),
      experimental_removeSteeringMessage: async ({ messageId }) => {
        removes.push(messageId);
      },
    };
    const scope = effectScope();
    const chat = scope.run(() => useChat({ transport }))!;
    const text = (message: UIMessage) =>
      message.parts
        .map(part => (part.type === 'text' ? part.text : ''))
        .join('');

    const sent = chat.sendMessage({ text: 'first' });
    await vi.waitFor(() => expect(controllers).toHaveLength(1));
    const steered = chat.experimental_sendSteeringMessage({ text: 'second' });
    await vi.waitFor(() => expect(outcomes).toHaveLength(1));

    expect(chat.experimental_queuedSteeringMessages.value.map(text)).toEqual([
      'second',
    ]);

    outcomes[0]({ type: 'delivered' });
    await steered;

    expect(chat.experimental_queuedSteeringMessages.value).toEqual([]);

    const steeredAgain = chat.experimental_sendSteeringMessage({
      text: 'third',
    });
    await vi.waitFor(() => expect(outcomes).toHaveLength(2));
    const [waiting] = chat.experimental_queuedSteeringMessages.value;
    const sentNow = chat.experimental_sendQueuedSteeringMessageNow(waiting.id);
    await vi.waitFor(() => expect(outcomes).toHaveLength(3));
    await chat.experimental_removeQueuedSteeringMessage(waiting.id);

    expect(interrupts).toEqual([undefined, undefined, true]);
    expect(removes).toEqual([waiting.id]);
    expect(chat.experimental_queuedSteeringMessages.value).toEqual([]);

    outcomes[1]({ type: 'not-delivered' });
    outcomes[2]({ type: 'not-delivered' });
    await Promise.all([steeredAgain, sentNow]);

    controllers[0].enqueue({ type: 'start' });
    controllers[0].enqueue({ type: 'finish' });
    controllers[0].close();
    await sent;

    expect(controllers).toHaveLength(1);
    scope.stop();
  });
});
