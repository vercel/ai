/**
 * Tests for WorkflowChatTransport
 *
 * These tests focus on testing the transport's behavior through its options
 * and callback functions rather than complex mocking.
 */
import {
  createUIMessageStreamResponse,
  type UIMessage,
  type UIMessageChunk,
} from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelCallStreamPart } from './do-stream-step.js';
import { createModelCallToUIChunkTransform } from './to-ui-message-chunk.js';
import {
  MIN_IDLE_RECONNECT_DURATION_MS,
  WorkflowChatTransport,
} from './workflow-chat-transport.js';

describe('WorkflowChatTransport', () => {
  let mockFetch: ReturnType<typeof vi.fn> & typeof fetch;
  let transport: WorkflowChatTransport<UIMessage>;

  beforeEach(() => {
    mockFetch = vi.fn() as ReturnType<typeof vi.fn> & typeof fetch;
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('constructor', () => {
    it('should use default fetch when not provided', () => {
      const transport = new WorkflowChatTransport();
      expect(transport).toBeDefined();
    });

    it('should use custom fetch when provided', () => {
      const customFetch = vi.fn();
      const transport = new WorkflowChatTransport({ fetch: customFetch });
      expect(transport).toBeDefined();
    });

    it('should accept and store callback functions', () => {
      const onChatSendMessage = vi.fn();
      const onChatEnd = vi.fn();
      const prepareSendMessagesRequest = vi.fn();
      const prepareReconnectToStreamRequest = vi.fn();

      const transport = new WorkflowChatTransport({
        onChatSendMessage,
        onChatEnd,
        prepareSendMessagesRequest,
        prepareReconnectToStreamRequest,
      });

      expect(transport).toBeDefined();
    });

    it('should use default maxConsecutiveErrors of 3', () => {
      const transport = new WorkflowChatTransport();
      expect(transport).toBeDefined();
    });

    it('should accept custom maxConsecutiveErrors', () => {
      const transport = new WorkflowChatTransport({
        maxConsecutiveErrors: 5,
      });
      expect(transport).toBeDefined();
    });
  });

  describe('prepareSendMessagesRequest', () => {
    it('should use custom API endpoint when provided', async () => {
      const prepareSendMessagesRequest = vi.fn().mockResolvedValue({
        api: '/custom/chat',
        body: { custom: 'body' },
      });

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        prepareSendMessagesRequest,
      });

      // Mock a successful response with simple stream
      mockFetch.mockResolvedValue({
        ok: true,
        headers: new Headers({ 'x-workflow-run-id': 'test-workflow-123' }),
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode('data: {"type":"finish"}\n\n'),
            );
            controller.close();
          },
        }),
      });

      const messages = [] as UIMessage[];

      const stream = await transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'test-chat',
        messages,
      });

      // Consume the stream to ensure fetch is called
      const reader = stream.getReader();
      try {
        while (true) {
          const { done } = await reader.read();
          if (done) break;
        }
      } finally {
        reader.releaseLock();
      }

      expect(prepareSendMessagesRequest).toHaveBeenCalledWith({
        id: 'test-chat',
        messages,
        requestMetadata: undefined,
        body: undefined,
        credentials: undefined,
        headers: undefined,
        api: '/api/chat',
        trigger: 'submit-message',
        messageId: undefined,
      });

      expect(mockFetch).toHaveBeenCalledWith('/custom/chat', {
        method: 'POST',
        body: JSON.stringify({ custom: 'body' }),
        headers: undefined,
        credentials: undefined,
        signal: undefined,
      });
    });
  });

  describe('error handling', () => {
    beforeEach(() => {
      transport = new WorkflowChatTransport({ fetch: mockFetch });
    });

    it('should handle response errors', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'Internal Server Error',
      });

      const stream = await transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'test-chat',
        messages: [],
      });

      const reader = stream.getReader();
      await expect(reader.read()).rejects.toThrow(
        'Failed to fetch chat: 500 Internal Server Error',
      );
    });
  });

  describe('prepareReconnectToStreamRequest', () => {
    it('should use custom reconnect endpoint', async () => {
      const prepareReconnectToStreamRequest = vi.fn().mockResolvedValue({
        api: '/custom/reconnect',
        headers: { 'X-Custom': 'header' },
      });

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        prepareReconnectToStreamRequest,
      });

      // Mock a successful response with simple stream
      mockFetch.mockResolvedValue({
        ok: true,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode('data: {"type":"finish"}\n\n'),
            );
            controller.close();
          },
        }),
      });

      const stream = await transport.reconnectToStream({
        chatId: 'test-chat',
      });

      // Consume the stream
      const reader = stream!.getReader();
      try {
        while (true) {
          const { done } = await reader.read();
          if (done) break;
        }
      } finally {
        reader.releaseLock();
      }

      expect(prepareReconnectToStreamRequest).toHaveBeenCalledWith({
        id: 'test-chat',
        requestMetadata: undefined,
        body: undefined,
        credentials: undefined,
        headers: undefined,
        api: '/api/chat/test-chat/stream',
      });

      expect(mockFetch).toHaveBeenCalledWith('/custom/reconnect?startIndex=0', {
        headers: { 'X-Custom': 'header' },
        credentials: undefined,
        signal: undefined,
      });
    });
  });

  describe('abort signal propagation', () => {
    it('should pass abortSignal to reconnect fetch calls', async () => {
      const controller = new AbortController();

      transport = new WorkflowChatTransport({ fetch: mockFetch });

      mockFetch.mockResolvedValue({
        ok: true,
        body: new ReadableStream({
          start(streamController) {
            streamController.enqueue(
              new TextEncoder().encode('data: {"type":"finish"}\n\n'),
            );
            streamController.close();
          },
        }),
      });

      const stream = await transport.reconnectToStream({
        chatId: 'test-chat',
        abortSignal: controller.signal,
      });

      const reader = stream!.getReader();
      try {
        while (true) {
          const { done } = await reader.read();
          if (done) break;
        }
      } finally {
        reader.releaseLock();
      }

      expect(mockFetch).toHaveBeenCalledWith(
        '/api/chat/test-chat/stream?startIndex=0',
        {
          headers: undefined,
          credentials: undefined,
          signal: controller.signal,
        },
      );
    });

    it('should reuse abortSignal for reconnect fetch after sendMessages interruption', async () => {
      const controller = new AbortController();

      transport = new WorkflowChatTransport({ fetch: mockFetch });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers({
            'x-workflow-run-id': 'test-workflow-reconnect',
          }),
          body: new ReadableStream({
            start(streamController) {
              streamController.close();
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          body: new ReadableStream({
            start(streamController) {
              streamController.enqueue(
                new TextEncoder().encode('data: {"type":"finish"}\n\n'),
              );
              streamController.close();
            },
          }),
        });

      const stream = await transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'test-chat',
        messages: [],
        abortSignal: controller.signal,
      });

      const reader = stream.getReader();
      try {
        while (true) {
          const { done } = await reader.read();
          if (done) break;
        }
      } finally {
        reader.releaseLock();
      }

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockFetch).toHaveBeenNthCalledWith(1, '/api/chat', {
        method: 'POST',
        body: JSON.stringify({ messages: [] }),
        headers: undefined,
        credentials: undefined,
        signal: controller.signal,
      });
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        '/api/chat/test-workflow-reconnect/stream?startIndex=0',
        {
          headers: undefined,
          credentials: undefined,
          signal: controller.signal,
        },
      );
    });
  });

  describe('transformed WorkflowAgent stream resumption', () => {
    function streamFrom<T>(values: readonly T[]): ReadableStream<T> {
      return new ReadableStream({
        start(controller) {
          for (const value of values) {
            controller.enqueue(value);
          }
          controller.close();
        },
      });
    }

    async function collect<T>(stream: ReadableStream<T>): Promise<T[]> {
      const values: T[] = [];
      const reader = stream.getReader();

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          values.push(value);
        }
      } finally {
        reader.releaseLock();
      }

      return values;
    }

    it('reconstructs an interrupted tool stream in UI chunk index space', async () => {
      const rawToolTurn = [
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', text: 'Checking' },
        { type: 'text-end', id: 'text-1' },
        { type: 'tool-input-start', id: 'call-1', toolName: 'weather' },
        {
          type: 'tool-input-delta',
          id: 'call-1',
          delta: '{"city":"London"}',
        },
        { type: 'tool-input-end', id: 'call-1' },
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'weather',
          input: { city: 'London' },
        },
      ] as unknown as ModelCallStreamPart[];

      const transformRawStream = (uiStartIndex = 0) =>
        streamFrom(rawToolTurn).pipeThrough(
          createModelCallToUIChunkTransform({ uiStartIndex }),
        );
      const canonical = await collect(transformRawStream());
      const interruptedAt = 4;

      mockFetch.mockImplementation(async input => {
        const url = String(input);

        if (url === '/api/chat') {
          return createUIMessageStreamResponse({
            stream: streamFrom<UIMessageChunk>(
              canonical.slice(0, interruptedAt),
            ),
            headers: { 'x-workflow-run-id': 'run-1' },
          });
        }

        const uiStartIndex = Number(
          new URL(url, 'http://localhost').searchParams.get('startIndex'),
        );
        return createUIMessageStreamResponse({
          stream: transformRawStream(uiStartIndex),
        });
      });

      const transport = new WorkflowChatTransport({ fetch: mockFetch });
      const stream = await transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'chat-1',
        messages: [],
      });

      await expect(collect(stream)).resolves.toEqual(canonical);
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        `/api/chat/run-1/stream?startIndex=${interruptedAt}`,
        expect.any(Object),
      );
    });
  });

  describe('positive initialStartIndex', () => {
    function makeSSEStream(...events: string[]) {
      return new ReadableStream({
        start(controller) {
          for (const event of events) {
            controller.enqueue(new TextEncoder().encode(`data: ${event}\n\n`));
          }
          controller.close();
        },
      });
    }

    it('should adjust chunkIndex so retries resume from the correct position', async () => {
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: 100,
      });

      // First call: starts at 100, stream disconnects after delivering 0 chunks
      // Second call: retry should resume from startIndex=100 (not 0)
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers(),
          body: makeSSEStream(), // empty — simulates immediate disconnect
        })
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers(),
          body: makeSSEStream('{"type":"finish"}'),
        });

      const stream = await transport.reconnectToStream({
        chatId: 'test-chat',
      });

      const reader = stream!.getReader();
      while (!(await reader.read()).done) {}

      // First call: positive startIndex
      expect(mockFetch).toHaveBeenNthCalledWith(
        1,
        '/api/chat/test-chat/stream?startIndex=100',
        expect.any(Object),
      );
      // Second call: chunkIndex was set to 100, so retry resumes from 100
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        '/api/chat/test-chat/stream?startIndex=100',
        expect.any(Object),
      );
    });
  });

  describe('negative initialStartIndex', () => {
    function makeSSEStream(...events: string[]) {
      return new ReadableStream({
        start(controller) {
          for (const event of events) {
            controller.enqueue(new TextEncoder().encode(`data: ${event}\n\n`));
          }
          controller.close();
        },
      });
    }

    it('should resolve absolute chunkIndex from x-workflow-stream-tail-index header', async () => {
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: -20,
      });

      // First call: stream with tail-index header, closes immediately (simulating
      // a timeout with no data) -> triggers retry at the resolved absolute position
      // Second call: retry completes with finish
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers({
            'x-workflow-stream-tail-index': '499',
          }),
          body: makeSSEStream(), // empty — simulates immediate disconnect
        })
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers(),
          body: makeSSEStream('{"type":"finish"}'),
        });

      const stream = await transport.reconnectToStream({
        chatId: 'test-chat',
      });

      const reader = stream!.getReader();
      while (!(await reader.read()).done) {}

      // First call: negative startIndex
      expect(mockFetch).toHaveBeenNthCalledWith(
        1,
        '/api/chat/test-chat/stream?startIndex=-20',
        expect.any(Object),
      );
      // Second call: resolved absolute position = max(0, 499 + 1 + (-20)) = 480
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        '/api/chat/test-chat/stream?startIndex=480',
        expect.any(Object),
      );
    });

    it('should fall back to startIndex=0 when header is missing', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: -10,
      });

      // First call: no tail-index header, closes immediately -> triggers retry
      // Second call: retry should use startIndex=0
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers(),
          body: makeSSEStream(), // empty — simulates immediate disconnect
        })
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers(),
          body: makeSSEStream('{"type":"finish"}'),
        });

      const stream = await transport.reconnectToStream({
        chatId: 'test-chat',
      });

      const reader = stream!.getReader();
      while (!(await reader.read()).done) {}

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Negative initialStartIndex is configured'),
      );

      // First call: negative startIndex
      expect(mockFetch).toHaveBeenNthCalledWith(
        1,
        '/api/chat/test-chat/stream?startIndex=-10',
        expect.any(Object),
      );
      // Second call: falls back to 0
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        '/api/chat/test-chat/stream?startIndex=0',
        expect.any(Object),
      );

      warnSpy.mockRestore();
    });

    it('should fall back to startIndex=0 when header value is not a number', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: -5,
      });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers({
            'x-workflow-stream-tail-index': 'not-a-number',
          }),
          body: makeSSEStream(),
        })
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers(),
          body: makeSSEStream('{"type":"finish"}'),
        });

      const stream = await transport.reconnectToStream({
        chatId: 'test-chat',
      });

      const reader = stream!.getReader();
      while (!(await reader.read()).done) {}

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('valid "x-workflow-stream-tail-index"'),
      );

      // Retry falls back to 0
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        '/api/chat/test-chat/stream?startIndex=0',
        expect.any(Object),
      );

      warnSpy.mockRestore();
    });
  });

  describe('orphan UI chunk filter on negative startIndex resume', () => {
    function makeSSEStream(...events: string[]) {
      return new ReadableStream({
        start(controller) {
          for (const event of events) {
            controller.enqueue(new TextEncoder().encode(`data: ${event}\n\n`));
          }
          controller.close();
        },
      });
    }

    async function collect(stream: ReadableStream<unknown>) {
      const reader = stream.getReader();
      const out: unknown[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        out.push(value);
      }
      return out;
    }

    it('drops orphan reasoning-delta / reasoning-end when no prior reasoning-start', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: -50,
      });

      // Reproduces the exact pattern from vercel/workflow#1835: a resume that
      // lands inside an open reasoning-0 part. The deltas + end for it should
      // be dropped; everything after the next start-step flows through.
      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'x-workflow-stream-tail-index': '99' }),
        body: makeSSEStream(
          '{"type":"reasoning-delta","id":"reasoning-0","delta":" space"}',
          '{"type":"reasoning-delta","id":"reasoning-0","delta":"."}',
          '{"type":"reasoning-end","id":"reasoning-0"}',
          '{"type":"finish-step"}',
          '{"type":"start-step"}',
          '{"type":"reasoning-start","id":"reasoning-1"}',
          '{"type":"reasoning-delta","id":"reasoning-1","delta":"hello"}',
          '{"type":"reasoning-end","id":"reasoning-1"}',
          '{"type":"finish"}',
        ),
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const chunks = (await collect(stream!)) as Array<{ type: string }>;

      expect(chunks.map(c => c.type)).toEqual([
        // orphan reasoning-0 deltas+end dropped
        'finish-step',
        'start-step',
        'reasoning-start',
        'reasoning-delta',
        'reasoning-end',
        'finish',
      ]);

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Dropping orphan UI chunk'),
      );
      // Warning is emitted only once per resume even if multiple chunks drop.
      expect(warnSpy).toHaveBeenCalledTimes(1);

      warnSpy.mockRestore();
    });

    it('drops orphan text-delta and text-end without a prior text-start', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: -10,
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'x-workflow-stream-tail-index': '50' }),
        body: makeSSEStream(
          '{"type":"text-delta","id":"text-0","delta":"orphan"}',
          '{"type":"text-end","id":"text-0"}',
          '{"type":"finish"}',
        ),
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const chunks = (await collect(stream!)) as Array<{ type: string }>;

      expect(chunks.map(c => c.type)).toEqual(['finish']);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      warnSpy.mockRestore();
    });

    it('drops orphan tool-input-delta / tool-output-available without a prior tool-input-start', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: -10,
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'x-workflow-stream-tail-index': '50' }),
        body: makeSSEStream(
          '{"type":"tool-input-delta","toolCallId":"call_1","inputTextDelta":"x"}',
          '{"type":"tool-output-available","toolCallId":"call_1","output":{}}',
          '{"type":"finish"}',
        ),
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const chunks = (await collect(stream!)) as Array<{ type: string }>;

      expect(chunks.map(c => c.type)).toEqual(['finish']);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      warnSpy.mockRestore();
    });

    it('passes through chunks whose *-start was emitted in the resumed window', async () => {
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: -10,
      });

      // tool-input-start IS in the resumed window, so its later
      // tool-output-available should pass through untouched.
      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'x-workflow-stream-tail-index': '50' }),
        body: makeSSEStream(
          '{"type":"tool-input-start","toolCallId":"call_1","toolName":"grep"}',
          '{"type":"tool-input-available","toolCallId":"call_1","toolName":"grep","input":{}}',
          '{"type":"tool-output-available","toolCallId":"call_1","output":{"ok":true}}',
          '{"type":"finish"}',
        ),
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const chunks = (await collect(stream!)) as Array<{ type: string }>;

      expect(chunks.map(c => c.type)).toEqual([
        'tool-input-start',
        'tool-input-available',
        'tool-output-available',
        'finish',
      ]);
    });

    it('forgets started parts after a reset-step chunk', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: -10,
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'x-workflow-stream-tail-index': '50' }),
        body: makeSSEStream(
          '{"type":"tool-input-start","toolCallId":"stale","toolName":"deleteFile"}',
          '{"type":"reset-step"}',
          '{"type":"tool-output-available","toolCallId":"stale","output":{}}',
          '{"type":"tool-input-start","toolCallId":"retried","toolName":"deleteFile"}',
          '{"type":"tool-input-available","toolCallId":"retried","toolName":"deleteFile","input":{}}',
          '{"type":"finish"}',
        ),
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const chunks = (await collect(stream!)) as Array<{ type: string }>;

      expect(chunks.map(chunk => chunk.type)).toEqual([
        'tool-input-start',
        'reset-step',
        'tool-input-start',
        'tool-input-available',
        'finish',
      ]);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      warnSpy.mockRestore();
    });

    it('recovers a tool call via a bare tool-input-available (no tool-input-start in the window)', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: -10,
      });

      // The resume landed between tool-input-start and tool-input-available.
      // tool-input-available is self-contained (the AI SDK creates the part
      // from it directly), so it establishes the call id and the subsequent
      // tool-output-available must pass through instead of being dropped.
      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'x-workflow-stream-tail-index': '50' }),
        body: makeSSEStream(
          '{"type":"tool-input-available","toolCallId":"call_1","toolName":"grep","input":{}}',
          '{"type":"tool-output-available","toolCallId":"call_1","output":{"ok":true}}',
          '{"type":"finish"}',
        ),
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const chunks = (await collect(stream!)) as Array<{ type: string }>;

      expect(chunks.map(c => c.type)).toEqual([
        'tool-input-available',
        'tool-output-available',
        'finish',
      ]);
      expect(warnSpy).not.toHaveBeenCalled();

      warnSpy.mockRestore();
    });

    it('does not activate on positive initialStartIndex (explicit caller choice)', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        initialStartIndex: 100,
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers(),
        body: makeSSEStream(
          '{"type":"reasoning-delta","id":"reasoning-0","delta":"x"}',
          '{"type":"finish"}',
        ),
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const chunks = (await collect(stream!)) as Array<{ type: string }>;

      // The orphan filter stays off; the stream normalizer repairs the
      // framing instead by synthesizing the missing reasoning-start.
      expect(chunks.map(c => c.type)).toEqual([
        'reasoning-start',
        'reasoning-delta',
        'finish',
      ]);
      expect(warnSpy).not.toHaveBeenCalled();

      warnSpy.mockRestore();
    });

    it('does not activate the filter when startIndex is 0 (the default)', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        // Default initialStartIndex = 0 → filter inactive.
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers(),
        body: makeSSEStream(
          '{"type":"reasoning-delta","id":"reasoning-0","delta":"x"}',
          '{"type":"finish"}',
        ),
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const chunks = (await collect(stream!)) as Array<{ type: string }>;

      // No orphan filtering; the stream normalizer synthesizes the missing
      // reasoning-start so the consumer still gets a well-formed stream.
      expect(chunks.map(c => c.type)).toEqual([
        'reasoning-start',
        'reasoning-delta',
        'finish',
      ]);
      expect(warnSpy).not.toHaveBeenCalled();

      warnSpy.mockRestore();
    });
  });

  describe('empty reconnect streams', () => {
    function response(...chunks: UIMessageChunk[]) {
      return new Response(
        chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join(''),
        { headers: { 'x-workflow-run-id': 'test-run' } },
      );
    }

    it.each([undefined, 2])(
      'stops at the consecutive error limit (%s)',
      async maxConsecutiveErrors => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const onChatEnd = vi.fn();
        const limit = maxConsecutiveErrors ?? 3;
        const transport = new WorkflowChatTransport({
          fetch: mockFetch,
          maxConsecutiveErrors,
          onChatEnd,
        });

        mockFetch.mockImplementation(async () => {
          // Bound the regression so a broken transport fails instead of hanging.
          if (mockFetch.mock.calls.length > limit) {
            throw new Error('Exceeded reconnect request limit');
          }
          return response();
        });

        const stream = await transport.reconnectToStream({
          chatId: 'test-chat',
        });

        await expect(stream!.getReader().read()).rejects.toThrow(
          `Failed to reconnect after ${limit} consecutive errors. Last error: Error: Reconnect stream ended without receiving chunks.`,
        );
        expect(mockFetch).toHaveBeenCalledTimes(limit);
        expect(onChatEnd).not.toHaveBeenCalled();
      },
    );

    it.each([': keep-alive\n\n', 'data: [DONE]\n\n'])(
      'counts SSE without UI chunks as an empty reconnect (%s)',
      async body => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const transport = new WorkflowChatTransport({
          fetch: mockFetch,
          maxConsecutiveErrors: 1,
        });
        mockFetch.mockImplementation(async () => {
          if (mockFetch.mock.calls.length > 1) {
            throw new Error('Exceeded reconnect request limit');
          }
          return new Response(body);
        });

        const stream = await transport.reconnectToStream({
          chatId: 'test-chat',
        });

        await expect(stream!.getReader().read()).rejects.toThrow(
          'Failed to reconnect after 1 consecutive errors',
        );
        expect(mockFetch).toHaveBeenCalledTimes(1);
      },
    );

    it('applies the limit when reconnecting after an interrupted POST', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const transport = new WorkflowChatTransport({ fetch: mockFetch });
      mockFetch.mockImplementation(async () => {
        if (mockFetch.mock.calls.length > 4) {
          throw new Error('Exceeded reconnect request limit');
        }
        return response();
      });

      const stream = await transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'test-chat',
        messages: [],
      });

      await expect(stream.getReader().read()).rejects.toThrow(
        'Failed to reconnect after 3 consecutive errors',
      );
      expect(mockFetch).toHaveBeenCalledTimes(4);
      expect(mockFetch).toHaveBeenLastCalledWith(
        '/api/chat/test-run/stream?startIndex=0',
        expect.any(Object),
      );
    });

    it('counts filtered orphan chunks as progress when resuming from a negative index', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        maxConsecutiveErrors: 1,
        initialStartIndex: -2,
      });
      const orphanResponse = response({
        type: 'text-delta',
        id: 'orphan',
        delta: 'hello',
      });
      orphanResponse.headers.set('x-workflow-stream-tail-index', '4');
      mockFetch
        .mockResolvedValueOnce(orphanResponse)
        .mockResolvedValueOnce(response({ type: 'finish' }));

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const reader = stream!.getReader();

      await expect(reader.read()).resolves.toMatchObject({
        value: { type: 'finish' },
      });
      await expect(reader.read()).resolves.toMatchObject({ done: true });
      expect(mockFetch).toHaveBeenLastCalledWith(
        '/api/chat/test-chat/stream?startIndex=4',
        expect.any(Object),
      );
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('resets consecutive errors after receiving chunks and resumes at the updated cursor', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const onChatEnd = vi.fn();
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        maxConsecutiveErrors: 2,
        onChatEnd,
      });
      mockFetch
        .mockResolvedValueOnce(response())
        .mockResolvedValueOnce(response({ type: 'start-step' }))
        .mockResolvedValueOnce(response())
        .mockResolvedValueOnce(response({ type: 'finish' }));

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const reader = stream!.getReader();

      await expect(reader.read()).resolves.toMatchObject({
        value: { type: 'start-step' },
      });
      await expect(reader.read()).resolves.toMatchObject({
        value: { type: 'finish' },
      });
      await expect(reader.read()).resolves.toMatchObject({ done: true });
      expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([
        '/api/chat/test-chat/stream?startIndex=0',
        '/api/chat/test-chat/stream?startIndex=0',
        '/api/chat/test-chat/stream?startIndex=1',
        '/api/chat/test-chat/stream?startIndex=1',
      ]);
      expect(onChatEnd).toHaveBeenCalledExactlyOnceWith({
        chatId: 'test-chat',
        chunkIndex: 2,
      });
    });
  });

  describe('silent reconnect streams', () => {
    // A live run that writes nothing (e.g. a long tool call) while the
    // reconnect response is cut by a function max duration or proxy timeout.
    const keepAliveMs = MIN_IDLE_RECONNECT_DURATION_MS;
    const cutAfterMs = MIN_IDLE_RECONNECT_DURATION_MS * 3;

    function silentResponse({
      keepAliveMs,
      cut = 'close',
    }: {
      keepAliveMs: number | undefined;
      cut?: 'close' | 'error';
    }): Response {
      const silent = new ReadableStream<UIMessageChunk>();
      const body = createUIMessageStreamResponse({
        stream: silent,
        keepAliveMs,
      }).body!;
      const reader = body.getReader();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            timeout = setTimeout(() => {
              void reader.cancel();
              if (cut === 'close') {
                controller.close();
              } else {
                // What fetch reports when the connection closes mid-response.
                controller.error(new TypeError('terminated'));
              }
            }, cutAfterMs);
          },
          async pull(controller) {
            const result = await reader.read();
            if (result.done) {
              clearTimeout(timeout);
              controller.close();
            } else {
              controller.enqueue(result.value);
            }
          },
          cancel() {
            clearTimeout(timeout);
            return reader.cancel();
          },
        }),
      );
    }

    function finishResponse() {
      return new Response(`data: ${JSON.stringify({ type: 'finish' })}\n\n`);
    }

    it.each(['close', 'error'] as const)(
      'keeps reconnecting while keep-alive comments arrive (cut: %s)',
      async cut => {
        const errorSpy = vi
          .spyOn(console, 'error')
          .mockImplementation(() => {});
        const onChatEnd = vi.fn();
        const transport = new WorkflowChatTransport({
          fetch: mockFetch,
          onChatEnd,
        });
        const silentReconnects = 5;
        mockFetch.mockImplementation(async () =>
          mockFetch.mock.calls.length <= silentReconnects
            ? silentResponse({ keepAliveMs, cut })
            : finishResponse(),
        );

        const stream = await transport.reconnectToStream({
          chatId: 'test-chat',
        });
        const reader = stream!.getReader();
        const read = reader.read();
        await vi.advanceTimersByTimeAsync(cutAfterMs * silentReconnects);

        await expect(read).resolves.toMatchObject({
          value: { type: 'finish' },
        });
        await expect(reader.read()).resolves.toMatchObject({ done: true });
        expect(mockFetch).toHaveBeenCalledTimes(silentReconnects + 1);
        expect(
          mockFetch.mock.calls.every(
            ([url]) => url === '/api/chat/test-chat/stream?startIndex=0',
          ),
        ).toBe(true);
        expect(errorSpy).not.toHaveBeenCalled();
        expect(onChatEnd).toHaveBeenCalledExactlyOnceWith({
          chatId: 'test-chat',
          chunkIndex: 1,
        });
      },
    );

    it('stops when aborted during a reconnect that received keep-alive comments', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const transport = new WorkflowChatTransport({ fetch: mockFetch });
      const controller = new AbortController();
      // A fetch that ignores the signal on later requests, so only the
      // transport's own abort check can stop the reconnect loop.
      mockFetch.mockImplementation(async (_url, init) => {
        if (mockFetch.mock.calls.length > 1) {
          return silentResponse({ keepAliveMs });
        }
        const response = silentResponse({ keepAliveMs });
        const reader = response.body!.getReader();
        return new Response(
          new ReadableStream<Uint8Array>({
            start(streamController) {
              init?.signal?.addEventListener('abort', () => {
                void reader.cancel();
                streamController.error(init.signal!.reason);
              });
            },
            async pull(streamController) {
              const result = await reader.read();
              if (!result.done) streamController.enqueue(result.value);
            },
          }),
        );
      });

      const stream = await transport.reconnectToStream({
        chatId: 'test-chat',
        abortSignal: controller.signal,
      });
      const read = stream!.getReader().read();
      const assertion = expect(read).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(MIN_IDLE_RECONNECT_DURATION_MS * 2);
      controller.abort();
      await vi.advanceTimersByTimeAsync(cutAfterMs * 2);

      await assertion;
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('counts a parse error after keep-alive comments as an error', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        maxConsecutiveErrors: 1,
      });
      mockFetch.mockImplementation(async () => {
        const encoder = new TextEncoder();
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode(': stream-open\n\n'));
              setTimeout(() => {
                controller.enqueue(encoder.encode('data: INVALID_JSON\n\n'));
                controller.close();
              }, MIN_IDLE_RECONNECT_DURATION_MS);
            },
          }),
        );
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const assertion = expect(stream!.getReader().read()).rejects.toThrow(
        'Failed to reconnect after 1 consecutive errors',
      );
      await vi.advanceTimersByTimeAsync(MIN_IDLE_RECONNECT_DURATION_MS);

      await assertion;
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('counts a late malformed JSON event followed by a body error as an error', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        maxConsecutiveErrors: 1,
      });
      mockFetch.mockImplementation(async () => {
        const encoder = new TextEncoder();
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode(': stream-open\n\n'));
              setTimeout(() => {
                controller.enqueue(encoder.encode('data: INVALID_JSON\n\n'));
                controller.error(new TypeError('terminated'));
              }, MIN_IDLE_RECONNECT_DURATION_MS);
            },
          }),
        );
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const assertion = expect(stream!.getReader().read()).rejects.toThrow(
        'Failed to reconnect after 1 consecutive errors',
      );
      await vi.advanceTimersByTimeAsync(MIN_IDLE_RECONNECT_DURATION_MS);

      await assertion;
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('counts an oversized SSE event error after late bytes as an error', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        maxConsecutiveErrors: 2,
      });
      const oneMiBChunk = new Uint8Array(1024 * 1024).fill(0x61);
      mockFetch.mockImplementation(async () => {
        const encoder = new TextEncoder();
        let sent = 0;
        let ready = false;
        let waitingPull: (() => void) | undefined;
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode(': stream-open\n\n'));
              setTimeout(() => {
                ready = true;
                waitingPull?.();
              }, MIN_IDLE_RECONNECT_DURATION_MS);
            },
            async pull(controller) {
              if (!ready) {
                await new Promise<void>(resolve => {
                  waitingPull = resolve;
                });
              }
              if (sent === 0) {
                sent++;
                controller.enqueue(encoder.encode('data: "'));
                return;
              }
              if (sent <= 65) {
                sent++;
                controller.enqueue(oneMiBChunk);
                return;
              }
              controller.enqueue(encoder.encode('"\n\n'));
              controller.close();
            },
          }),
        );
      });

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const assertion = expect(stream!.getReader().read()).rejects.toThrow(
        'Failed to reconnect after 2 consecutive errors. Last error: ParseError: Buffered data exceeded max buffer size',
      );
      await vi.advanceTimersByTimeAsync(MIN_IDLE_RECONNECT_DURATION_MS);
      await vi.advanceTimersByTimeAsync(MIN_IDLE_RECONNECT_DURATION_MS);

      await assertion;
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('counts a silent response without keep-alive comments as an error', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        maxConsecutiveErrors: 1,
      });
      mockFetch.mockImplementation(async () =>
        silentResponse({ keepAliveMs: undefined }),
      );

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });
      const read = stream!.getReader().read();
      const assertion = expect(read).rejects.toThrow(
        'Failed to reconnect after 1 consecutive errors',
      );
      await vi.advanceTimersByTimeAsync(cutAfterMs);

      await assertion;
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('counts a keep-alive response that closes immediately as an error', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        maxConsecutiveErrors: 1,
      });
      // The stream-open comment arrives, then the stream ends at once, as it
      // does for a run whose stream is already closed.
      mockFetch.mockImplementation(async () =>
        createUIMessageStreamResponse({
          stream: new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.close();
            },
          }),
          keepAliveMs,
        }),
      );

      const stream = await transport.reconnectToStream({ chatId: 'test-chat' });

      await expect(stream!.getReader().read()).rejects.toThrow(
        'Failed to reconnect after 1 consecutive errors',
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('reconnection error formatting', () => {
    it('should format object errors with JSON instead of [object Object]', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const transport = new WorkflowChatTransport({
        fetch: mockFetch,
        maxConsecutiveErrors: 1,
      });

      // Return a stream that throws a plain-object error on parse
      mockFetch.mockResolvedValue({
        ok: true,
        headers: new Headers(),
        body: new ReadableStream({
          start(controller) {
            // Send malformed data to trigger a parse error
            controller.enqueue(
              new TextEncoder().encode('data: INVALID_JSON\n\n'),
            );
            controller.close();
          },
        }),
      });

      const stream = await transport.reconnectToStream({
        chatId: 'test-chat',
      });

      const reader = stream!.getReader();
      await expect(reader.read()).rejects.toThrow(
        /Failed to reconnect after 1 consecutive errors/,
      );
      // Crucially, the error message should never contain [object Object]
      await expect(
        reader.read().catch((e: Error) => e.message),
      ).resolves.not.toContain?.('[object Object]');

      errorSpy.mockRestore();
    });
  });

  describe('callbacks', () => {
    it('should call onChatSendMessage callback', async () => {
      const onChatSendMessage = vi.fn();

      transport = new WorkflowChatTransport({
        fetch: mockFetch,
        onChatSendMessage,
      });

      const mockResponse = {
        ok: true,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode('data: {"type":"finish"}\n\n'),
            );
            controller.close();
          },
        }),
        headers: new Headers({
          'x-request-id': '123',
          'x-workflow-run-id': 'test-workflow-456',
        }),
      };
      mockFetch.mockResolvedValue(mockResponse);

      const messages = [] as UIMessage[];
      const options = {
        trigger: 'submit-message' as const,
        chatId: 'test-chat',
        messages,
      };

      const stream = await transport.sendMessages(options);

      // Consume the stream to ensure callbacks are called
      const reader = stream.getReader();
      try {
        while (true) {
          const { done } = await reader.read();
          if (done) break;
        }
      } finally {
        reader.releaseLock();
      }

      expect(onChatSendMessage).toHaveBeenCalledWith(mockResponse, options);
    });

    it('should call onChatEnd callback when stream ends', async () => {
      const onChatEnd = vi.fn();

      transport = new WorkflowChatTransport({
        fetch: mockFetch,
        onChatEnd,
      });

      // Mock a successful response with a finish chunk
      mockFetch.mockResolvedValue({
        ok: true,
        headers: new Headers({ 'x-workflow-run-id': 'test-workflow-789' }),
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode('data: {"type":"finish"}\n\n'),
            );
            controller.close();
          },
        }),
      });

      const stream = await transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'test-chat',
        messages: [],
      });

      // Consume the stream
      const reader = stream.getReader();
      try {
        while (true) {
          const { done } = await reader.read();
          if (done) break;
        }
      } finally {
        reader.releaseLock();
      }

      // Give some time for the callback to be called
      await vi.advanceTimersByTimeAsync(100);

      expect(onChatEnd).toHaveBeenCalledWith({
        chatId: 'test-chat',
        chunkIndex: expect.any(Number),
      });
    });
  });
});
