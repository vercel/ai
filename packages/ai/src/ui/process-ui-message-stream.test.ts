import { convertArrayToReadableStream } from '@ai-sdk/provider-utils/test';
import type { UIMessageChunk } from '../ui-message-stream/ui-message-chunks';
import { consumeStream } from '../util/consume-stream';
import {
  createStreamingUIMessageState,
  processUIMessageStream,
  type StreamingUIMessageState,
  type UIMessageStreamWriteOptions,
} from './process-ui-message-stream';
import {
  isToolUIPart,
  type InferUIMessageData,
  type UIMessage,
} from './ui-messages';
import { validateUIMessages } from './validate-ui-messages';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { z } from 'zod/v4';
import { UIMessageStreamError } from '../error/ui-message-stream-error';

function createUIMessageStream(parts: UIMessageChunk[]) {
  return convertArrayToReadableStream(parts);
}

type ObjectPrototypeState = {
  input?: unknown;
  providerMetadata?: unknown;
  state?: unknown;
  text?: unknown;
};

function clearObjectPrototypeState() {
  const objectPrototype = Object.prototype as ObjectPrototypeState;
  delete objectPrototype.input;
  delete objectPrototype.providerMetadata;
  delete objectPrototype.state;
  delete objectPrototype.text;
}

describe('processUIMessageStream', () => {
  let writeCalls: Array<{ message: UIMessage }> = [];
  let state: StreamingUIMessageState<UIMessage> | undefined;

  beforeEach(() => {
    writeCalls = [];
    state = undefined;
    globalThis.AI_SDK_LOG_WARNINGS = false;
  });

  afterEach(() => {
    delete globalThis.AI_SDK_LOG_WARNINGS;
  });

  const runUpdateMessageJob = async (
    job: (options: {
      state: StreamingUIMessageState<UIMessage>;
      write: (options?: UIMessageStreamWriteOptions) => void;
    }) => Promise<void>,
  ) => {
    await job({
      state: state!,
      write: () => {
        writeCalls.push({ message: structuredClone(state!.message) });
      },
    });
  };

  describe('replay start', () => {
    it.each(['msg-123', undefined])(
      'resets existing state only on the first start with message ID %s',
      async messageId => {
        state = createStreamingUIMessageState({
          messageId: 'msg-123',
          lastMessage: {
            id: 'msg-123',
            role: 'assistant',
            metadata: { stale: true },
            parts: [{ type: 'text', text: 'old text', state: 'streaming' }],
          },
        });
        state.activeTextParts.old = { type: 'text', text: 'old text' };
        state.activeReasoningParts.old = {
          type: 'reasoning',
          text: 'old reasoning',
        };
        state.partialToolCalls.old = { text: '{', toolName: 'old' };
        state.finishReason = 'length';

        await consumeStream({
          stream: processUIMessageStream({
            stream: createUIMessageStream([
              { type: 'start', messageId },
              { type: 'start-step' },
              { type: 'text-start', id: 'text-1' },
              { type: 'text-delta', id: 'text-1', delta: 'Hello' },
              // Merged streams can emit another start for the same message.
              { type: 'start', messageId, messageMetadata: { fresh: true } },
              { type: 'text-delta', id: 'text-1', delta: ' world!' },
              { type: 'text-end', id: 'text-1' },
            ]),
            resetStateOnFirstMessageStart: true,
            resetStateOnMessageIdChange: true,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
        });

        expect(writeCalls[0].message).toEqual({
          id: 'msg-123',
          role: 'assistant',
          metadata: undefined,
          parts: [],
        });
        expect(state.message).toEqual({
          id: 'msg-123',
          role: 'assistant',
          metadata: { fresh: true },
          parts: [
            { type: 'step-start' },
            {
              type: 'text',
              text: 'Hello world!',
              state: 'done',
              providerMetadata: undefined,
            },
          ],
        });
        expect(state.activeTextParts).toEqual({});
        expect(state.activeReasoningParts).toEqual({});
        expect(state.partialToolCalls).toEqual({});
        expect(state.finishReason).toBeUndefined();
      },
    );
  });

  describe('finish-step', () => {
    it('preserves active text and reasoning parts across interleaved step boundaries', async () => {
      const stream = createUIMessageStream([
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 'first ' },
        { type: 'reasoning-start', id: 'reasoning-1' },
        {
          type: 'reasoning-delta',
          id: 'reasoning-1',
          delta: 'thinking ',
        },
        { type: 'start-step' },
        { type: 'finish-step' },
        { type: 'text-delta', id: 'text-1', delta: 'second' },
        {
          type: 'reasoning-delta',
          id: 'reasoning-1',
          delta: 'continued',
        },
        { type: 'text-end', id: 'text-1' },
        { type: 'reasoning-end', id: 'reasoning-1' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });

      expect(state.message.parts).toEqual([
        {
          type: 'text',
          text: 'first second',
          state: 'done',
          providerMetadata: undefined,
        },
        {
          type: 'reasoning',
          id: 'reasoning-1',
          text: 'thinking continued',
          state: 'done',
          providerMetadata: undefined,
        },
        { type: 'step-start' },
      ]);
      expect(state.activeTextParts).toEqual({});
      expect(state.activeReasoningParts).toEqual({});
    });
  });

  describe('reset-step', () => {
    it('removes parts from the current step and accepts retried parts', async () => {
      const stream = createUIMessageStream([
        { type: 'start-step' },
        { type: 'text-start', id: 'completed-text' },
        {
          type: 'text-delta',
          id: 'completed-text',
          delta: 'Completed step',
        },
        { type: 'text-end', id: 'completed-text' },
        { type: 'finish-step' },
        { type: 'start-step' },
        {
          type: 'tool-input-start',
          toolCallId: 'stale-tool',
          toolName: 'deleteFile',
        },
        {
          type: 'tool-input-delta',
          toolCallId: 'stale-tool',
          inputTextDelta: '{"path":"partial',
        },
        { type: 'reset-step' },
        {
          type: 'tool-input-start',
          toolCallId: 'retried-tool',
          toolName: 'deleteFile',
        },
        {
          type: 'tool-input-delta',
          toolCallId: 'retried-tool',
          inputTextDelta: '{"path":"target"}',
        },
        {
          type: 'tool-input-available',
          toolCallId: 'retried-tool',
          toolName: 'deleteFile',
          input: { path: 'target' },
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });

      expect(state.message.parts).toEqual([
        { type: 'step-start' },
        {
          type: 'text',
          text: 'Completed step',
          state: 'done',
          providerMetadata: undefined,
        },
        { type: 'step-start' },
        {
          type: 'tool-deleteFile',
          toolCallId: 'retried-tool',
          state: 'input-available',
          input: { path: 'target' },
          providerExecuted: undefined,
          callProviderMetadata: undefined,
          title: undefined,
          toolMetadata: undefined,
        },
      ]);
      expect(
        state.message.parts.some(
          part => isToolUIPart(part) && part.toolCallId === 'stale-tool',
        ),
      ).toBe(false);
    });
  });

  describe('steering-message', () => {
    it('adds steering messages before the step that received them and keeps them when the step is reset', async () => {
      const stream = createUIMessageStream([
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 'It is sunny.' },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        {
          type: 'steering-message',
          id: 'steer-1',
          parts: [{ type: 'text', text: 'I meant Paris, Texas.' }],
        },
        { type: 'start-step' },
        { type: 'text-start', id: 'stale-text' },
        { type: 'text-delta', id: 'stale-text', delta: 'It is' },
        { type: 'reset-step' },
        { type: 'text-start', id: 'text-2' },
        { type: 'text-delta', id: 'text-2', delta: 'It is hot in Texas.' },
        { type: 'text-end', id: 'text-2' },
        { type: 'finish-step' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });

      expect(state.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "providerMetadata": undefined,
            "state": "done",
            "text": "It is sunny.",
            "type": "text",
          },
          {
            "id": "steer-1",
            "parts": [
              {
                "text": "I meant Paris, Texas.",
                "type": "text",
              },
            ],
            "type": "steering-message",
          },
          {
            "type": "step-start",
          },
          {
            "providerMetadata": undefined,
            "state": "done",
            "text": "It is hot in Texas.",
            "type": "text",
          },
        ]
      `);
    });
  });

  describe('text', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 'Hello, ' },
        { type: 'text-delta', id: 'text-1', delta: 'world!' },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Hello, ",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "Hello, world!",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('errors', () => {
    let errors: Array<unknown>;

    beforeEach(async () => {
      errors = [];

      const stream = createUIMessageStream([
        { type: 'error', errorText: 'test error' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            errors.push(error);
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`[]`);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [],
          "role": "assistant",
        }
      `);
    });

    it('should call the onError function with the correct arguments', async () => {
      expect(errors).toMatchInlineSnapshot(`
        [
          [Error: test error],
        ]
      `);
    });
  });

  describe('data part schemas', () => {
    const dataPartSchemas = { weather: z.object({ city: z.string() }) };

    beforeEach(() => {
      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });
    });

    it('should reject a data part that does not match its schema', async () => {
      const stream = createUIMessageStream([
        { type: 'start' },
        { type: 'data-weather', id: 'w1', data: { city: 42 } },
      ]);

      await expect(
        consumeStream({
          stream: processUIMessageStream({
            stream,
            dataPartSchemas,
            runUpdateMessageJob,
            onError: () => {},
          }),
          onError: error => {
            throw error;
          },
        }),
      ).rejects.toThrow(
        'Type validation failed for message.parts[0].data (data-weather, id: "w1")',
      );

      expect(state!.message.parts).toEqual([]);
    });

    it('should accept a data part that matches its schema', async () => {
      const stream = createUIMessageStream([
        { type: 'start' },
        { type: 'data-weather', id: 'w1', data: { city: 'Berlin' } },
      ]);

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          dataPartSchemas,
          runUpdateMessageJob,
          onError: () => {},
        }),
      });

      expect(state!.message.parts).toEqual([
        { type: 'data-weather', id: 'w1', data: { city: 'Berlin' } },
      ]);
    });
  });

  describe('malformed stream errors', () => {
    it('should throw descriptive error when text-delta is received without text-start', async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'text-delta', id: 'text-1', delta: 'Hello' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await expect(
        consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
          onError: error => {
            throw error;
          },
        }),
      ).rejects.toThrow(
        'Received text-delta for missing text part with ID "text-1". ' +
          'Ensure a "text-start" chunk is sent before any "text-delta" chunks.',
      );
    });

    it('should throw descriptive error when reasoning-delta is received without reasoning-start', async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'reasoning-delta', id: 'reasoning-1', delta: 'Thinking...' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await expect(
        consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
          onError: error => {
            throw error;
          },
        }),
      ).rejects.toThrow(
        'Received reasoning-delta for missing reasoning part with ID "reasoning-1". ' +
          'Ensure a "reasoning-start" chunk is sent before any "reasoning-delta" chunks.',
      );
    });

    it('should throw descriptive error when tool-input-delta is received without tool-input-start', async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-delta',
          toolCallId: 'tool-1',
          inputTextDelta: '{"key":',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await expect(
        consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
          onError: error => {
            throw error;
          },
        }),
      ).rejects.toThrow(
        'Received tool-input-delta for missing tool call with ID "tool-1". ' +
          'Ensure a "tool-input-start" chunk is sent before any "tool-input-delta" chunks.',
      );
    });

    it('should not read Object.prototype for missing text part ids', async () => {
      clearObjectPrototypeState();

      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'text-delta', id: '__proto__', delta: 'Hello' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      try {
        await expect(
          consumeStream({
            stream: processUIMessageStream({
              stream,
              runUpdateMessageJob,
              onError: error => {
                throw error;
              },
            }),
            onError: error => {
              throw error;
            },
          }),
        ).rejects.toThrow(
          'Received text-delta for missing text part with ID "__proto__". ' +
            'Ensure a "text-start" chunk is sent before any "text-delta" chunks.',
        );

        expect(Object.hasOwn(Object.prototype, 'providerMetadata')).toBe(false);
        expect(Object.hasOwn(Object.prototype, 'text')).toBe(false);
      } finally {
        clearObjectPrototypeState();
      }
    });

    it('should not read Object.prototype for missing reasoning part ids', async () => {
      clearObjectPrototypeState();

      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'reasoning-delta', id: '__proto__', delta: 'Thinking...' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      try {
        await expect(
          consumeStream({
            stream: processUIMessageStream({
              stream,
              runUpdateMessageJob,
              onError: error => {
                throw error;
              },
            }),
            onError: error => {
              throw error;
            },
          }),
        ).rejects.toThrow(
          'Received reasoning-delta for missing reasoning part with ID "__proto__". ' +
            'Ensure a "reasoning-start" chunk is sent before any "reasoning-delta" chunks.',
        );

        expect(Object.hasOwn(Object.prototype, 'providerMetadata')).toBe(false);
        expect(Object.hasOwn(Object.prototype, 'text')).toBe(false);
      } finally {
        clearObjectPrototypeState();
      }
    });

    it('should not read Object.prototype for missing partial tool call ids', async () => {
      clearObjectPrototypeState();

      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-delta',
          toolCallId: '__proto__',
          inputTextDelta: '{"key":',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      try {
        await expect(
          consumeStream({
            stream: processUIMessageStream({
              stream,
              runUpdateMessageJob,
              onError: error => {
                throw error;
              },
            }),
            onError: error => {
              throw error;
            },
          }),
        ).rejects.toThrow(
          'Received tool-input-delta for missing tool call with ID "__proto__". ' +
            'Ensure a "tool-input-start" chunk is sent before any "tool-input-delta" chunks.',
        );

        expect(Object.hasOwn(Object.prototype, 'input')).toBe(false);
        expect(Object.hasOwn(Object.prototype, 'text')).toBe(false);
      } finally {
        clearObjectPrototypeState();
      }
    });

    it('should throw descriptive error when text-end is received without text-start', async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'text-end', id: 'text-1' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await expect(
        consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
          onError: error => {
            throw error;
          },
        }),
      ).rejects.toThrow(
        'Received text-end for missing text part with ID "text-1". ' +
          'Ensure a "text-start" chunk is sent before any "text-end" chunks.',
      );
    });

    it('should throw descriptive error when reasoning-end is received without reasoning-start', async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'reasoning-end', id: 'reasoning-1' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await expect(
        consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
          onError: error => {
            throw error;
          },
        }),
      ).rejects.toThrow(
        'Received reasoning-end for missing reasoning part with ID "reasoning-1". ' +
          'Ensure a "reasoning-start" chunk is sent before any "reasoning-end" chunks.',
      );
    });

    it('should throw UIMessageStreamError with correct properties for text-delta without text-start', async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'text-delta', id: 'missing-id', delta: 'Hello' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      let caughtError: unknown;
      try {
        await consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
          onError: error => {
            throw error;
          },
        });
      } catch (error) {
        caughtError = error;
      }

      expect(UIMessageStreamError.isInstance(caughtError)).toBe(true);
      expect((caughtError as UIMessageStreamError).chunkType).toBe(
        'text-delta',
      );
      expect((caughtError as UIMessageStreamError).chunkId).toBe('missing-id');
    });

    it('should throw UIMessageStreamError with correct properties for tool-input-delta without tool-input-start', async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-delta',
          toolCallId: 'missing-tool-id',
          inputTextDelta: '{"key":',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      let caughtError: unknown;
      try {
        await consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
          onError: error => {
            throw error;
          },
        });
      } catch (error) {
        caughtError = error;
      }

      expect(UIMessageStreamError.isInstance(caughtError)).toBe(true);
      expect((caughtError as UIMessageStreamError).chunkType).toBe(
        'tool-input-delta',
      );
      expect((caughtError as UIMessageStreamError).chunkId).toBe(
        'missing-tool-id',
      );
    });
  });

  describe('server-side tool roundtrip', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-id',
          toolName: 'tool-name',
          input: { city: 'London' },
        },
        {
          type: 'tool-output-available',
          toolCallId: 'tool-call-id',
          output: { weather: 'sunny' },
        },
        { type: 'finish-step' },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        {
          type: 'text-delta',
          id: 'text-1',
          delta: 'The weather in London is sunny.',
        },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "errorText": undefined,
              "input": {
                "city": "London",
              },
              "output": {
                "weather": "sunny",
              },
              "preliminary": undefined,
              "providerExecuted": undefined,
              "rawInput": undefined,
              "state": "output-available",
              "title": undefined,
              "toolCallId": "tool-call-id",
              "type": "tool-tool-name",
            },
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "The weather in London is sunny.",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('server-side tool roundtrip with existing assistant message', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-id',
          toolName: 'tool-name',
          input: { city: 'London' },
        },
        {
          type: 'tool-output-available',
          toolCallId: 'tool-call-id',
          output: { weather: 'sunny' },
        },
        { type: 'finish-step' },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        {
          type: 'text-delta',
          id: 'text-1',
          delta: 'The weather in London is sunny.',
        },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: {
          role: 'assistant',
          id: 'original-id',
          metadata: undefined,
          parts: [
            {
              type: 'tool-tool-name-original',
              toolCallId: 'tool-call-id-original',
              state: 'output-available',
              input: {},
              output: { location: 'Berlin' },
            },
          ],
        },
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "input": {},
                  "output": {
                    "location": "Berlin",
                  },
                  "state": "output-available",
                  "toolCallId": "tool-call-id-original",
                  "type": "tool-tool-name-original",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "input": {},
                  "output": {
                    "location": "Berlin",
                  },
                  "state": "output-available",
                  "toolCallId": "tool-call-id-original",
                  "type": "tool-tool-name-original",
                },
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "input": {},
                  "output": {
                    "location": "Berlin",
                  },
                  "state": "output-available",
                  "toolCallId": "tool-call-id-original",
                  "type": "tool-tool-name-original",
                },
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "input": {},
                  "output": {
                    "location": "Berlin",
                  },
                  "state": "output-available",
                  "toolCallId": "tool-call-id-original",
                  "type": "tool-tool-name-original",
                },
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "input": {},
                  "output": {
                    "location": "Berlin",
                  },
                  "state": "output-available",
                  "toolCallId": "tool-call-id-original",
                  "type": "tool-tool-name-original",
                },
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "input": {},
                  "output": {
                    "location": "Berlin",
                  },
                  "state": "output-available",
                  "toolCallId": "tool-call-id-original",
                  "type": "tool-tool-name-original",
                },
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "input": {},
              "output": {
                "location": "Berlin",
              },
              "state": "output-available",
              "toolCallId": "tool-call-id-original",
              "type": "tool-tool-name-original",
            },
            {
              "type": "step-start",
            },
            {
              "errorText": undefined,
              "input": {
                "city": "London",
              },
              "output": {
                "weather": "sunny",
              },
              "preliminary": undefined,
              "providerExecuted": undefined,
              "rawInput": undefined,
              "state": "output-available",
              "title": undefined,
              "toolCallId": "tool-call-id",
              "type": "tool-tool-name",
            },
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "The weather in London is sunny.",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('server-side tool roundtrip with multiple assistant texts', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 'I will ' },
        {
          type: 'text-delta',
          id: 'text-1',
          delta: 'use a tool to get the weather in London.',
        },
        { type: 'text-end', id: 'text-1' },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-id',
          toolName: 'tool-name',
          input: { city: 'London' },
        },
        {
          type: 'tool-output-available',
          toolCallId: 'tool-call-id',
          output: { weather: 'sunny' },
        },
        { type: 'finish-step' },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-2' },
        { type: 'text-delta', id: 'text-2', delta: 'The weather in London ' },
        { type: 'text-delta', id: 'text-2', delta: 'is sunny.' },
        { type: 'text-end', id: 'text-2' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "I will ",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "text",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "text",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "text",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "text",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "The weather in London ",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "text",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "text",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "I will use a tool to get the weather in London.",
              "type": "text",
            },
            {
              "errorText": undefined,
              "input": {
                "city": "London",
              },
              "output": {
                "weather": "sunny",
              },
              "preliminary": undefined,
              "providerExecuted": undefined,
              "rawInput": undefined,
              "state": "output-available",
              "title": undefined,
              "toolCallId": "tool-call-id",
              "type": "tool-tool-name",
            },
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "The weather in London is sunny.",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('server-side tool roundtrip with multiple assistant reasoning', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'reasoning-start', id: 'reasoning-1' },
        {
          type: 'reasoning-delta',
          id: 'reasoning-1',
          delta: 'I will ',
          providerMetadata: {
            testProvider: { signature: '1234567890' },
          },
        },
        {
          type: 'reasoning-delta',
          id: 'reasoning-1',
          delta: 'use a tool to get the weather in London.',
        },
        { type: 'reasoning-end', id: 'reasoning-1' },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-id',
          toolName: 'tool-name',
          input: { city: 'London' },
        },
        {
          type: 'tool-output-available',
          toolCallId: 'tool-call-id',
          output: { weather: 'sunny' },
        },
        { type: 'finish-step' },
        { type: 'start-step' },
        { type: 'reasoning-start', id: 'reasoning-2' },
        {
          type: 'reasoning-delta',
          id: 'reasoning-2',
          delta: 'I now know the weather in London.',
          providerMetadata: {
            testProvider: { signature: 'abc123' },
          },
        },
        { type: 'reasoning-end', id: 'reasoning-2' },
        { type: 'text-start', id: 'text-1' },
        {
          type: 'text-delta',
          id: 'text-1',
          delta: 'The weather in London is sunny.',
        },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "streaming",
                  "text": "I will ",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "streaming",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "reasoning",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "reasoning",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "reasoning",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "reasoning",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "abc123",
                    },
                  },
                  "state": "streaming",
                  "text": "I now know the weather in London.",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "reasoning",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "abc123",
                    },
                  },
                  "state": "done",
                  "text": "I now know the weather in London.",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "reasoning",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "abc123",
                    },
                  },
                  "state": "done",
                  "text": "I now know the weather in London.",
                  "type": "reasoning",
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "reasoning",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "abc123",
                    },
                  },
                  "state": "done",
                  "text": "I now know the weather in London.",
                  "type": "reasoning",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will use a tool to get the weather in London.",
                  "type": "reasoning",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": {
                    "weather": "sunny",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "abc123",
                    },
                  },
                  "state": "done",
                  "text": "I now know the weather in London.",
                  "type": "reasoning",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "id": "reasoning-1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1234567890",
                },
              },
              "state": "done",
              "text": "I will use a tool to get the weather in London.",
              "type": "reasoning",
            },
            {
              "errorText": undefined,
              "input": {
                "city": "London",
              },
              "output": {
                "weather": "sunny",
              },
              "preliminary": undefined,
              "providerExecuted": undefined,
              "rawInput": undefined,
              "state": "output-available",
              "title": undefined,
              "toolCallId": "tool-call-id",
              "type": "tool-tool-name",
            },
            {
              "type": "step-start",
            },
            {
              "id": "reasoning-2",
              "providerMetadata": {
                "testProvider": {
                  "signature": "abc123",
                },
              },
              "state": "done",
              "text": "I now know the weather in London.",
              "type": "reasoning",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "The weather in London is sunny.",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('server-side tool roundtrip with output-error', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-id',
          toolName: 'tool-name',
          input: { city: 'London' },
        },
        {
          type: 'tool-output-error',
          toolCallId: 'tool-call-id',
          errorText: 'error-text',
        },
        { type: 'finish-step' },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        {
          type: 'text-delta',
          id: 'text-1',
          delta: 'The weather in London is sunny.',
        },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": "error-text",
                  "input": {
                    "city": "London",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-error",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": "error-text",
                  "input": {
                    "city": "London",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-error",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": "error-text",
                  "input": {
                    "city": "London",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-error",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": "error-text",
                  "input": {
                    "city": "London",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-error",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "errorText": "error-text",
              "input": {
                "city": "London",
              },
              "output": undefined,
              "preliminary": undefined,
              "providerExecuted": undefined,
              "rawInput": undefined,
              "state": "output-error",
              "title": undefined,
              "toolCallId": "tool-call-id",
              "type": "tool-tool-name",
            },
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "The weather in London is sunny.",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('message metadata', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        {
          type: 'start',
          messageId: 'msg-123',
          messageMetadata: {
            start: 'start-1',
            shared: {
              key1: 'value-1a',
              key2: 'value-2a',
            },
          },
        },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 't1' },
        {
          type: 'message-metadata',
          messageMetadata: {
            metadata: 'metadata-1',
          },
        },
        { type: 'text-delta', id: 'text-1', delta: 't2' },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        {
          type: 'finish',
          messageMetadata: {
            finish: 'finish-1',
            shared: {
              key1: 'value-1e',
              key6: 'value-6e',
            },
          },
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "shared": {
                  "key1": "value-1a",
                  "key2": "value-2a",
                },
                "start": "start-1",
              },
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "shared": {
                  "key1": "value-1a",
                  "key2": "value-2a",
                },
                "start": "start-1",
              },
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "shared": {
                  "key1": "value-1a",
                  "key2": "value-2a",
                },
                "start": "start-1",
              },
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "t1",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "metadata": "metadata-1",
                "shared": {
                  "key1": "value-1a",
                  "key2": "value-2a",
                },
                "start": "start-1",
              },
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "t1",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "metadata": "metadata-1",
                "shared": {
                  "key1": "value-1a",
                  "key2": "value-2a",
                },
                "start": "start-1",
              },
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "t1t2",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "metadata": "metadata-1",
                "shared": {
                  "key1": "value-1a",
                  "key2": "value-2a",
                },
                "start": "start-1",
              },
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "t1t2",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "finish": "finish-1",
                "metadata": "metadata-1",
                "shared": {
                  "key1": "value-1e",
                  "key2": "value-2a",
                  "key6": "value-6e",
                },
                "start": "start-1",
              },
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "t1t2",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": {
            "finish": "finish-1",
            "metadata": "metadata-1",
            "shared": {
              "key1": "value-1e",
              "key2": "value-2a",
              "key6": "value-6e",
            },
            "start": "start-1",
          },
          "parts": [
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "t1t2",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('message metadata delayed after finish', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 't1' },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        { type: 'finish' },
        {
          type: 'message-metadata',
          messageMetadata: {
            key1: 'value-1',
          },
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "t1",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "t1",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "key1": "value-1",
              },
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "t1",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": {
            "key1": "value-1",
          },
          "parts": [
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "t1",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('message metadata with existing assistant lastMessage', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        {
          type: 'start',
          messageId: 'msg-123',
          messageMetadata: {
            key1: 'value-1b',
            key2: 'value-2b',
          },
        },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 't1' },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: {
          role: 'assistant',
          id: 'original-id',
          metadata: {
            key1: 'value-1a',
            key3: 'value-3a',
          },
          parts: [],
        },
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "key1": "value-1b",
                "key2": "value-2b",
                "key3": "value-3a",
              },
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "key1": "value-1b",
                "key2": "value-2b",
                "key3": "value-3a",
              },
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "key1": "value-1b",
                "key2": "value-2b",
                "key3": "value-3a",
              },
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "t1",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": {
                "key1": "value-1b",
                "key2": "value-2b",
                "key3": "value-3a",
              },
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "t1",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": {
            "key1": "value-1b",
            "key2": "value-2b",
            "key3": "value-3a",
          },
          "parts": [
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "t1",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('tool call streaming', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-start',
          toolCallId: 'tool-call-0',
          toolName: 'test-tool',
        },
        {
          type: 'tool-input-delta',
          toolCallId: 'tool-call-0',
          inputTextDelta: '{"testArg":"t',
        },
        {
          type: 'tool-input-delta',
          toolCallId: 'tool-call-0',
          inputTextDelta: 'est-value"}}',
        },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-0',
          toolName: 'test-tool',
          input: { testArg: 'test-value' },
        },
        {
          type: 'tool-output-available',
          toolCallId: 'tool-call-0',
          output: 'test-result',
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": undefined,
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "tool-call-0",
                  "type": "tool-test-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "testArg": "t",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": "{"testArg":"t",
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "tool-call-0",
                  "type": "tool-test-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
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
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": "{"testArg":"test-value"}}",
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "tool-call-0",
                  "type": "tool-test-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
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
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-0",
                  "type": "tool-test-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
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
                  "output": "test-result",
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
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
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
              "output": "test-result",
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
        }
      `);
    });
  });

  describe('static tool name changes', () => {
    it('uses the completed input tool name for an existing streamed part', async () => {
      const stream = createUIMessageStream([
        { type: 'start-step' },
        {
          type: 'tool-input-start',
          toolCallId: 'tool-call-0',
          toolName: 'originalTool',
        },
        {
          type: 'tool-input-delta',
          toolCallId: 'tool-call-0',
          inputTextDelta: '{"value":"test"}',
        },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-0',
          toolName: 'renamedTool',
          input: { value: 'test' },
        },
        {
          type: 'tool-approval-request',
          toolCallId: 'tool-call-0',
          approvalId: 'approval-0',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });

      expect(state.message.parts[1]).toMatchObject({
        type: 'tool-renamedTool',
        toolCallId: 'tool-call-0',
        state: 'approval-requested',
        input: { value: 'test' },
        approval: { id: 'approval-0' },
      });
    });
  });

  describe('static and dynamic tool parts', () => {
    async function getToolParts(
      chunks: UIMessageChunk[],
      lastMessage?: UIMessage,
    ) {
      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream: createUIMessageStream(chunks),
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });

      return state.message.parts.filter(isToolUIPart);
    }

    it('keeps static and dynamic parts with the same tool call ID separate', async () => {
      const parts = await getToolParts([
        { type: 'start-step' },
        {
          type: 'tool-input-start',
          toolCallId: 'call-1',
          toolName: 'staticTool',
        },
        {
          type: 'tool-input-available',
          toolCallId: 'call-1',
          toolName: 'dynamicTool',
          dynamic: true,
          input: { source: 'dynamic' },
        },
        {
          type: 'tool-input-available',
          toolCallId: 'call-1',
          toolName: 'staticTool',
          input: { source: 'static' },
        },
      ]);

      expect(parts).toHaveLength(2);
      expect(parts[0]).toMatchObject({
        type: 'tool-staticTool',
        state: 'input-available',
        input: { source: 'static' },
      });
      expect(parts[0]).not.toHaveProperty('toolName');
      expect(parts[1]).toMatchObject({
        type: 'dynamic-tool',
        toolName: 'dynamicTool',
        state: 'input-available',
        input: { source: 'dynamic' },
      });
    });

    it.each([
      { kind: 'static', dynamic: false },
      { kind: 'dynamic', dynamic: true },
    ])(
      'resumes $kind tool input when a delta added the tool part',
      async ({ dynamic }) => {
        const parts = await getToolParts([
          { type: 'start-step' },
          {
            type: 'tool-input-start',
            toolCallId: 'call-1',
            toolName: 'testTool',
            dynamic,
          },
          // the next delta adds a new part because the current step has none
          { type: 'start-step' },
          {
            type: 'tool-input-delta',
            toolCallId: 'call-1',
            inputTextDelta: '{"value":',
          },
        ]);
        expect(parts).toHaveLength(2);
        expect(parts[1]).toHaveProperty('rawInput', '{"value":');

        const resumedParts = await getToolParts(
          [
            {
              type: 'tool-input-delta',
              toolCallId: 'call-1',
              inputTextDelta: '1}',
            },
          ],
          structuredClone(state!.message),
        );
        expect(resumedParts).toHaveLength(2);
        expect(resumedParts[1]).toMatchObject({
          state: 'input-streaming',
          input: { value: 1 },
          rawInput: '{"value":1}',
        });
      },
    );
  });

  describe('start with message id', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 'Hello, ' },
        { type: 'text-delta', id: 'text-1', delta: 'world!' },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Hello, ",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "Hello, world!",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('reasoning', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'reasoning-start', id: 'reasoning-1' },
        {
          type: 'reasoning-delta',
          id: 'reasoning-1',
          delta: 'I will open the conversation',
        },
        {
          type: 'reasoning-delta',
          id: 'reasoning-1',
          delta: ' with witty banter. ',
          providerMetadata: {
            testProvider: { signature: '1234567890' },
          },
        },
        { type: 'reasoning-end', id: 'reasoning-1' },
        { type: 'reasoning-start', id: 'reasoning-2' },
        {
          type: 'reasoning-delta',
          id: 'reasoning-2',
          delta: 'redacted-data',
          providerMetadata: {
            testProvider: { isRedacted: true },
          },
        },
        { type: 'reasoning-end', id: 'reasoning-2' },
        { type: 'reasoning-start', id: 'reasoning-3' },
        {
          type: 'reasoning-delta',
          id: 'reasoning-3',
          delta: 'Once the user has relaxed,',
        },
        {
          type: 'reasoning-delta',
          id: 'reasoning-3',
          delta: ' I will pry for valuable information.',
          providerMetadata: {
            testProvider: { signature: 'abc123' },
          },
        },
        { type: 'reasoning-end', id: 'reasoning-3' },
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 'Hi there!' },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should preserve reasoning part ids', () => {
      expect(
        state!.message.parts
          .filter(part => part.type === 'reasoning')
          .map(part => part.id),
      ).toEqual(['reasoning-1', 'reasoning-2', 'reasoning-3']);
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "I will open the conversation",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "streaming",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "isRedacted": true,
                    },
                  },
                  "state": "streaming",
                  "text": "redacted-data",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "isRedacted": true,
                    },
                  },
                  "state": "done",
                  "text": "redacted-data",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "isRedacted": true,
                    },
                  },
                  "state": "done",
                  "text": "redacted-data",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-3",
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "isRedacted": true,
                    },
                  },
                  "state": "done",
                  "text": "redacted-data",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-3",
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Once the user has relaxed,",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "isRedacted": true,
                    },
                  },
                  "state": "done",
                  "text": "redacted-data",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-3",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "abc123",
                    },
                  },
                  "state": "streaming",
                  "text": "Once the user has relaxed, I will pry for valuable information.",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "isRedacted": true,
                    },
                  },
                  "state": "done",
                  "text": "redacted-data",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-3",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "abc123",
                    },
                  },
                  "state": "done",
                  "text": "Once the user has relaxed, I will pry for valuable information.",
                  "type": "reasoning",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "isRedacted": true,
                    },
                  },
                  "state": "done",
                  "text": "redacted-data",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-3",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "abc123",
                    },
                  },
                  "state": "done",
                  "text": "Once the user has relaxed, I will pry for valuable information.",
                  "type": "reasoning",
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "isRedacted": true,
                    },
                  },
                  "state": "done",
                  "text": "redacted-data",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-3",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "abc123",
                    },
                  },
                  "state": "done",
                  "text": "Once the user has relaxed, I will pry for valuable information.",
                  "type": "reasoning",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Hi there!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "id": "reasoning-1",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1234567890",
                    },
                  },
                  "state": "done",
                  "text": "I will open the conversation with witty banter. ",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-2",
                  "providerMetadata": {
                    "testProvider": {
                      "isRedacted": true,
                    },
                  },
                  "state": "done",
                  "text": "redacted-data",
                  "type": "reasoning",
                },
                {
                  "id": "reasoning-3",
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "abc123",
                    },
                  },
                  "state": "done",
                  "text": "Once the user has relaxed, I will pry for valuable information.",
                  "type": "reasoning",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Hi there!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "id": "reasoning-1",
              "providerMetadata": {
                "testProvider": {
                  "signature": "1234567890",
                },
              },
              "state": "done",
              "text": "I will open the conversation with witty banter. ",
              "type": "reasoning",
            },
            {
              "id": "reasoning-2",
              "providerMetadata": {
                "testProvider": {
                  "isRedacted": true,
                },
              },
              "state": "done",
              "text": "redacted-data",
              "type": "reasoning",
            },
            {
              "id": "reasoning-3",
              "providerMetadata": {
                "testProvider": {
                  "signature": "abc123",
                },
              },
              "state": "done",
              "text": "Once the user has relaxed, I will pry for valuable information.",
              "type": "reasoning",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "Hi there!",
              "type": "text",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('onToolCall is executed', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-id',
          toolName: 'tool-name',
          input: { city: 'London' },
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onToolCall: vi.fn().mockResolvedValue('test-result'),
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function twice with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "London",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "errorText": undefined,
              "input": {
                "city": "London",
              },
              "output": undefined,
              "preliminary": undefined,
              "providerExecuted": undefined,
              "rawInput": undefined,
              "state": "input-available",
              "title": undefined,
              "toolCallId": "tool-call-id",
              "type": "tool-tool-name",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('sources', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        {
          type: 'text-delta',
          id: 'text-1',
          delta: 'The weather in London is sunny.',
        },
        { type: 'text-end', id: 'text-1' },
        {
          type: 'source-url',
          sourceId: 'source-id',
          url: 'https://example.com',
          title: 'Example',
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "The weather in London is sunny.",
                  "type": "text",
                },
                {
                  "providerMetadata": undefined,
                  "sourceId": "source-id",
                  "title": "Example",
                  "type": "source-url",
                  "url": "https://example.com",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should call the onFinish function with the correct arguments', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "The weather in London is sunny.",
              "type": "text",
            },
            {
              "providerMetadata": undefined,
              "sourceId": "source-id",
              "title": "Example",
              "type": "source-url",
              "url": "https://example.com",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  it('preserves the original filename on a streamed file', async () => {
    const file = {
      type: 'file' as const,
      url: 'https://example.com/download',
      mediaType: 'application/pdf',
      filename: 'report.pdf',
    };
    state = createStreamingUIMessageState({
      messageId: 'msg-123',
      lastMessage: undefined,
    });
    await consumeStream({
      stream: processUIMessageStream({
        stream: createUIMessageStream([file]),
        runUpdateMessageJob,
        onError: error => {
          throw error;
        },
      }),
    });
    expect(state.message.parts).toEqual([file]);
  });

  describe('file parts', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 'Here is a file:' },
        { type: 'text-end', id: 'text-1' },
        {
          type: 'file',
          url: 'data:text/plain;base64,SGVsbG8gV29ybGQ=',
          mediaType: 'text/plain',
        },
        { type: 'text-start', id: 'text-2' },
        { type: 'text-delta', id: 'text-2', delta: 'And another one:' },
        { type: 'text-end', id: 'text-2' },
        {
          type: 'file',
          url: 'data:application/json;base64,eyJrZXkiOiJ2YWx1ZSJ9',
          mediaType: 'application/json',
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Here is a file:",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Here is a file:",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Here is a file:",
                  "type": "text",
                },
                {
                  "mediaType": "text/plain",
                  "type": "file",
                  "url": "data:text/plain;base64,SGVsbG8gV29ybGQ=",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Here is a file:",
                  "type": "text",
                },
                {
                  "mediaType": "text/plain",
                  "type": "file",
                  "url": "data:text/plain;base64,SGVsbG8gV29ybGQ=",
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
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Here is a file:",
                  "type": "text",
                },
                {
                  "mediaType": "text/plain",
                  "type": "file",
                  "url": "data:text/plain;base64,SGVsbG8gV29ybGQ=",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "And another one:",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Here is a file:",
                  "type": "text",
                },
                {
                  "mediaType": "text/plain",
                  "type": "file",
                  "url": "data:text/plain;base64,SGVsbG8gV29ybGQ=",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "And another one:",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Here is a file:",
                  "type": "text",
                },
                {
                  "mediaType": "text/plain",
                  "type": "file",
                  "url": "data:text/plain;base64,SGVsbG8gV29ybGQ=",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "And another one:",
                  "type": "text",
                },
                {
                  "mediaType": "application/json",
                  "type": "file",
                  "url": "data:application/json;base64,eyJrZXkiOiJ2YWx1ZSJ9",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "Here is a file:",
              "type": "text",
            },
            {
              "mediaType": "text/plain",
              "type": "file",
              "url": "data:text/plain;base64,SGVsbG8gV29ybGQ=",
            },
            {
              "providerMetadata": undefined,
              "state": "done",
              "text": "And another one:",
              "type": "text",
            },
            {
              "mediaType": "application/json",
              "type": "file",
              "url": "data:application/json;base64,eyJrZXkiOiJ2YWx1ZSJ9",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('file parts with providerMetadata', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'file',
          url: 'data:text/plain;base64,SGVsbG8gV29ybGQ=',
          mediaType: 'text/plain',
          providerMetadata: {
            testProvider: { signature: 'sig-1' },
          },
        },
        {
          type: 'file',
          url: 'data:image/jpeg;base64,QkFVRw==',
          mediaType: 'image/jpeg',
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "mediaType": "text/plain",
              "providerMetadata": {
                "testProvider": {
                  "signature": "sig-1",
                },
              },
              "type": "file",
              "url": "data:text/plain;base64,SGVsbG8gV29ybGQ=",
            },
            {
              "mediaType": "image/jpeg",
              "type": "file",
              "url": "data:image/jpeg;base64,QkFVRw==",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('data ui parts (single part)', () => {
    let dataCalls: InferUIMessageData<UIMessage>[] = [];

    beforeEach(async () => {
      dataCalls = [];

      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'data-test',
          data: 'example-data-can-be-anything',
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
          onData: data => {
            dataCalls.push(data);
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "data": "example-data-can-be-anything",
                  "type": "data-test",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "data": "example-data-can-be-anything",
              "type": "data-test",
            },
          ],
          "role": "assistant",
        }
      `);
    });

    it('should call the onData callback with the correct arguments', async () => {
      expect(dataCalls).toMatchInlineSnapshot(`
        [
          {
            "data": "example-data-can-be-anything",
            "type": "data-test",
          },
        ]
      `);
    });
  });

  describe('data ui parts (transient part)', () => {
    let dataCalls: InferUIMessageData<UIMessage>[] = [];

    beforeEach(async () => {
      dataCalls = [];

      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'data-test',
          data: 'example-data-can-be-anything',
          transient: true,
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
          onData: data => {
            dataCalls.push(data);
          },
        }),
      });
    });

    it('should not call the update function with the transient part', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should not have the transient part in the final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
          ],
          "role": "assistant",
        }
      `);
    });

    it('should call the onData callback with the transient part', async () => {
      expect(dataCalls).toMatchInlineSnapshot(`
        [
          {
            "data": "example-data-can-be-anything",
            "transient": true,
            "type": "data-test",
          },
        ]
      `);
    });
  });

  describe('data ui parts (single part with id and replacement update)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'data-test',
          id: 'data-part-id',
          data: 'example-data-can-be-anything',
        },
        {
          type: 'data-test',
          id: 'data-part-id',
          data: 'or-something-else',
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "data": "example-data-can-be-anything",
                  "id": "data-part-id",
                  "type": "data-test",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "data": "or-something-else",
                  "id": "data-part-id",
                  "type": "data-test",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "data": "or-something-else",
              "id": "data-part-id",
              "type": "data-test",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('data ui parts (single part with id and merge update)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'data-test',
          id: 'data-part-id',
          data: {
            a: 'a1',
            b: 'b1',
          },
        },
        {
          type: 'data-test',
          id: 'data-part-id',
          data: {
            b: 'b2',
            c: 'c2',
          },
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "data": {
                    "a": "a1",
                    "b": "b1",
                  },
                  "id": "data-part-id",
                  "type": "data-test",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "data": {
                    "b": "b2",
                    "c": "c2",
                  },
                  "id": "data-part-id",
                  "type": "data-test",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message).toMatchInlineSnapshot(`
        {
          "id": "msg-123",
          "metadata": undefined,
          "parts": [
            {
              "type": "step-start",
            },
            {
              "data": {
                "b": "b2",
                "c": "c2",
              },
              "id": "data-part-id",
              "type": "data-test",
            },
          ],
          "role": "assistant",
        }
      `);
    });
  });

  describe('provider-executed static tools', () => {
    let onToolCallInvoked: boolean;

    beforeEach(async () => {
      onToolCallInvoked = false;

      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-start',
          toolCallId: 'tool-call-1',
          toolName: 'tool-name',
          providerExecuted: true,
        },
        {
          type: 'tool-input-delta',
          toolCallId: 'tool-call-1',
          inputTextDelta: '{ "query": "test" }',
        },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-1',
          toolName: 'tool-name',
          input: { query: 'test' },
          providerExecuted: true,
        },
        {
          type: 'tool-output-available',
          toolCallId: 'tool-call-1',
          output: { result: 'provider-result' },
          providerExecuted: true,
        },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-2',
          toolName: 'tool-name',
          input: { query: 'test' },
          providerExecuted: true,
        },
        {
          type: 'tool-output-error',
          toolCallId: 'tool-call-2',
          errorText: 'error-text',
          providerExecuted: true,
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          onToolCall: () => {
            onToolCallInvoked = true;
          },
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should not call onToolCall', async () => {
      expect(onToolCallInvoked).toBe(false);
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": undefined,
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": "{ "query": "test" }",
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": {
                    "result": "provider-result",
                  },
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": {
                    "result": "provider-result",
                  },
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "type": "tool-tool-name",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-2",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": {
                    "result": "provider-result",
                  },
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "type": "tool-tool-name",
                },
                {
                  "errorText": "error-text",
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "output-error",
                  "title": undefined,
                  "toolCallId": "tool-call-2",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "errorText": undefined,
            "input": {
              "query": "test",
            },
            "output": {
              "result": "provider-result",
            },
            "preliminary": undefined,
            "providerExecuted": true,
            "rawInput": undefined,
            "state": "output-available",
            "title": undefined,
            "toolCallId": "tool-call-1",
            "type": "tool-tool-name",
          },
          {
            "errorText": "error-text",
            "input": {
              "query": "test",
            },
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": true,
            "rawInput": undefined,
            "state": "output-error",
            "title": undefined,
            "toolCallId": "tool-call-2",
            "type": "tool-tool-name",
          },
        ]
      `);
    });

    it('should preserve separate call and result provider metadata for static tools', async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-1',
          toolName: 'tool-name',
          input: { query: 'test' },
          providerExecuted: true,
          providerMetadata: { testProvider: { itemId: 'call-item' } },
        },
        {
          type: 'tool-output-available',
          toolCallId: 'tool-call-1',
          output: { result: 'provider-result' },
          providerExecuted: true,
          providerMetadata: { testProvider: { itemId: 'result-item' } },
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });

      const toolPart = state.message.parts.find(
        (part: any) => part.toolCallId === 'tool-call-1',
      ) as any;

      expect(toolPart.callProviderMetadata).toEqual({
        testProvider: { itemId: 'call-item' },
      });
      expect(toolPart.resultProviderMetadata).toEqual({
        testProvider: { itemId: 'result-item' },
      });
    });
  });

  describe('provider-executed dynamic tools', () => {
    let onToolCallInvoked: boolean;

    beforeEach(async () => {
      onToolCallInvoked = false;

      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-start',
          toolCallId: 'tool-call-1',
          toolName: 'tool-name',
          providerExecuted: true,
          dynamic: true,
        },
        {
          type: 'tool-input-delta',
          toolCallId: 'tool-call-1',
          inputTextDelta: '{ "query": "test" }',
        },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-1',
          toolName: 'tool-name',
          input: { query: 'test' },
          providerExecuted: true,
          dynamic: true,
        },
        {
          type: 'tool-output-available',
          toolCallId: 'tool-call-1',
          output: { result: 'provider-result' },
          providerExecuted: true,
          dynamic: true,
        },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-2',
          toolName: 'tool-name',
          input: { query: 'test' },
          providerExecuted: true,
          dynamic: true,
        },
        {
          type: 'tool-output-error',
          toolCallId: 'tool-call-2',
          errorText: 'error-text',
          providerExecuted: true,
          dynamic: true,
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          onToolCall: () => {
            onToolCallInvoked = true;
          },
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should not call onToolCall', async () => {
      expect(onToolCallInvoked).toBe(false);
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": undefined,
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "tool-name",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": "{ "query": "test" }",
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "tool-name",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "tool-name",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": {
                    "result": "provider-result",
                  },
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "tool-name",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": {
                    "result": "provider-result",
                  },
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "tool-name",
                  "type": "dynamic-tool",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-2",
                  "toolName": "tool-name",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": {
                    "result": "provider-result",
                  },
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "tool-name",
                  "type": "dynamic-tool",
                },
                {
                  "errorText": "error-text",
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": true,
                  "rawInput": undefined,
                  "state": "output-error",
                  "title": undefined,
                  "toolCallId": "tool-call-2",
                  "toolName": "tool-name",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "errorText": undefined,
            "input": {
              "query": "test",
            },
            "output": {
              "result": "provider-result",
            },
            "preliminary": undefined,
            "providerExecuted": true,
            "rawInput": undefined,
            "state": "output-available",
            "title": undefined,
            "toolCallId": "tool-call-1",
            "toolName": "tool-name",
            "type": "dynamic-tool",
          },
          {
            "errorText": "error-text",
            "input": {
              "query": "test",
            },
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": true,
            "rawInput": undefined,
            "state": "output-error",
            "title": undefined,
            "toolCallId": "tool-call-2",
            "toolName": "tool-name",
            "type": "dynamic-tool",
          },
        ]
      `);
    });

    it('should preserve separate call and result provider metadata for dynamic tools', async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-1',
          toolName: 'tool-name',
          input: { query: 'test' },
          providerExecuted: true,
          dynamic: true,
          providerMetadata: { testProvider: { itemId: 'call-item' } },
        },
        {
          type: 'tool-output-error',
          toolCallId: 'tool-call-1',
          errorText: 'error-text',
          providerExecuted: true,
          dynamic: true,
          providerMetadata: { testProvider: { itemId: 'result-item' } },
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });

      const toolPart = state.message.parts.find(
        (part: any) => part.toolCallId === 'tool-call-1',
      ) as any;

      expect(toolPart.callProviderMetadata).toEqual({
        testProvider: { itemId: 'call-item' },
      });
      expect(toolPart.resultProviderMetadata).toEqual({
        testProvider: { itemId: 'result-item' },
      });
    });

    it('should preserve tool metadata on dynamic tool parts', async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-1',
          toolName: 'tool-name',
          input: { query: 'test' },
          dynamic: true,
          toolMetadata: { clientName: 'MyMCPClient' },
        },
        {
          type: 'tool-output-available',
          toolCallId: 'tool-call-1',
          output: { result: 'provider-result' },
          dynamic: true,
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });

      const toolPart = state.message.parts.find(
        (part: any) => part.toolCallId === 'tool-call-1',
      ) as any;

      expect(toolPart).toMatchInlineSnapshot(`
        {
          "errorText": undefined,
          "input": {
            "query": "test",
          },
          "output": {
            "result": "provider-result",
          },
          "preliminary": undefined,
          "providerExecuted": undefined,
          "rawInput": undefined,
          "state": "output-available",
          "title": undefined,
          "toolCallId": "tool-call-1",
          "toolMetadata": {
            "clientName": "MyMCPClient",
          },
          "toolName": "tool-name",
          "type": "dynamic-tool",
        }
      `);
    });
  });

  it('should apply output chunk tool metadata to static and dynamic tool parts', async () => {
    const stream = createUIMessageStream([
      { type: 'start', messageId: 'msg-123' },
      { type: 'start-step' },
      {
        type: 'tool-input-available',
        toolCallId: 'dynamic-success',
        toolName: 'tool-name',
        input: { query: 'test' },
        dynamic: true,
      },
      {
        type: 'tool-output-available',
        toolCallId: 'dynamic-success',
        output: { result: 'provider-result' },
        dynamic: true,
        toolMetadata: { phase: 'dynamic-output-available' },
      },
      {
        type: 'tool-input-available',
        toolCallId: 'dynamic-error',
        toolName: 'tool-name',
        input: { query: 'test' },
        dynamic: true,
        toolMetadata: { phase: 'dynamic-input' },
      },
      {
        type: 'tool-output-error',
        toolCallId: 'dynamic-error',
        errorText: 'error-text',
        dynamic: true,
        toolMetadata: { phase: 'dynamic-output-error' },
      },
      {
        type: 'tool-input-available',
        toolCallId: 'static-success',
        toolName: 'tool-name',
        input: { query: 'test' },
      },
      {
        type: 'tool-output-available',
        toolCallId: 'static-success',
        output: { result: 'provider-result' },
        toolMetadata: { phase: 'static-output-available' },
      },
      {
        type: 'tool-input-available',
        toolCallId: 'static-error',
        toolName: 'tool-name',
        input: { query: 'test' },
        toolMetadata: { phase: 'static-input' },
      },
      {
        type: 'tool-output-error',
        toolCallId: 'static-error',
        errorText: 'error-text',
        toolMetadata: { phase: 'static-output-error' },
      },
      { type: 'finish-step' },
      { type: 'finish' },
    ]);

    state = createStreamingUIMessageState({
      messageId: 'msg-123',
      lastMessage: undefined,
    });

    await consumeStream({
      stream: processUIMessageStream({
        stream,
        runUpdateMessageJob,
        onError: error => {
          throw error;
        },
      }),
    });

    expect(
      state.message.parts.filter(isToolUIPart).map(part => ({
        toolCallId: part.toolCallId,
        state: part.state,
        toolMetadata: part.toolMetadata,
      })),
    ).toEqual([
      {
        toolCallId: 'dynamic-success',
        state: 'output-available',
        toolMetadata: { phase: 'dynamic-output-available' },
      },
      {
        toolCallId: 'dynamic-error',
        state: 'output-error',
        toolMetadata: { phase: 'dynamic-output-error' },
      },
      {
        toolCallId: 'static-success',
        state: 'output-available',
        toolMetadata: { phase: 'static-output-available' },
      },
      {
        toolCallId: 'static-error',
        state: 'output-error',
        toolMetadata: { phase: 'static-output-error' },
      },
    ]);
  });

  it('should call onToolCall for client-executed tools', async () => {
    let onToolCallInvoked = false;

    const stream = createUIMessageStream([
      { type: 'start', messageId: 'msg-123' },
      { type: 'start-step' },
      {
        type: 'tool-input-available',
        toolCallId: 'tool-call-id',
        toolName: 'tool-name',
        input: { query: 'test' },
      },
      { type: 'finish-step' },
      { type: 'finish' },
    ]);

    state = createStreamingUIMessageState({
      messageId: 'msg-123',
      lastMessage: undefined,
    });

    await consumeStream({
      stream: processUIMessageStream({
        stream,
        onToolCall: async () => {
          onToolCallInvoked = true;
        },
        runUpdateMessageJob,
        onError: error => {
          throw error;
        },
      }),
    });

    expect(onToolCallInvoked).toBe(true);

    expect(state.message.parts).toMatchInlineSnapshot(`
      [
        {
          "type": "step-start",
        },
        {
          "errorText": undefined,
          "input": {
            "query": "test",
          },
          "output": undefined,
          "preliminary": undefined,
          "providerExecuted": undefined,
          "rawInput": undefined,
          "state": "input-available",
          "title": undefined,
          "toolCallId": "tool-call-id",
          "type": "tool-tool-name",
        },
      ]
    `);
  });

  describe('dynamic tools', () => {
    let onToolCallInvoked: boolean;

    beforeEach(async () => {
      onToolCallInvoked = false;

      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-start',
          toolCallId: 'tool-call-1',
          toolName: 't1',
          dynamic: true,
        },
        {
          type: 'tool-input-delta',
          toolCallId: 'tool-call-1',
          inputTextDelta: '{ "query": "test" }',
        },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-1',
          toolName: 't1',
          input: { query: 'test' },
          dynamic: true,
        },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-2',
          toolName: 't1',
          input: { query: 'test' },
          dynamic: true,
        },
        {
          type: 'tool-output-available',
          toolCallId: 'tool-call-1',
          output: { result: 'provider-result' },
          dynamic: true,
        },
        {
          type: 'tool-output-error',
          toolCallId: 'tool-call-2',
          errorText: 'error-text',
          dynamic: true,
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          onToolCall: () => {
            onToolCallInvoked = true;
          },
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should invoke onToolCall for dynamic tools', async () => {
      expect(onToolCallInvoked).toBe(true);
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": undefined,
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "t1",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": "{ "query": "test" }",
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "t1",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "t1",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "t1",
                  "type": "dynamic-tool",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-2",
                  "toolName": "t1",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": {
                    "result": "provider-result",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "t1",
                  "type": "dynamic-tool",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-2",
                  "toolName": "t1",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": {
                    "result": "provider-result",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "tool-call-1",
                  "toolName": "t1",
                  "type": "dynamic-tool",
                },
                {
                  "errorText": "error-text",
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-error",
                  "title": undefined,
                  "toolCallId": "tool-call-2",
                  "toolName": "t1",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "errorText": undefined,
            "input": {
              "query": "test",
            },
            "output": {
              "result": "provider-result",
            },
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "output-available",
            "title": undefined,
            "toolCallId": "tool-call-1",
            "toolName": "t1",
            "type": "dynamic-tool",
          },
          {
            "errorText": "error-text",
            "input": {
              "query": "test",
            },
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "output-error",
            "title": undefined,
            "toolCallId": "tool-call-2",
            "toolName": "t1",
            "type": "dynamic-tool",
          },
        ]
      `);
    });
  });

  describe('provider metadata', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'text-start',
          id: '1',
          providerMetadata: { testProvider: { signature: '1' } },
        },
        {
          type: 'text-delta',
          id: '1',
          delta: 'Hello',
        },
        {
          type: 'text-delta',
          id: '1',
          delta: ', ',
        },
        {
          type: 'text-delta',
          id: '1',
          delta: 'world!',
        },
        {
          type: 'text-end',
          id: '1',
        },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-id',
          toolName: 'tool-name',
          input: { query: 'test' },
          providerMetadata: { testProvider: { signature: '2' } },
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1",
                    },
                  },
                  "state": "streaming",
                  "text": "",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1",
                    },
                  },
                  "state": "streaming",
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1",
                    },
                  },
                  "state": "streaming",
                  "text": "Hello, ",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1",
                    },
                  },
                  "state": "streaming",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1",
                    },
                  },
                  "state": "done",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": {
                    "testProvider": {
                      "signature": "1",
                    },
                  },
                  "state": "done",
                  "text": "Hello, world!",
                  "type": "text",
                },
                {
                  "callProviderMetadata": {
                    "testProvider": {
                      "signature": "2",
                    },
                  },
                  "errorText": undefined,
                  "input": {
                    "query": "test",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "tool-call-id",
                  "type": "tool-tool-name",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "providerMetadata": {
              "testProvider": {
                "signature": "1",
              },
            },
            "state": "done",
            "text": "Hello, world!",
            "type": "text",
          },
          {
            "callProviderMetadata": {
              "testProvider": {
                "signature": "2",
              },
            },
            "errorText": undefined,
            "input": {
              "query": "test",
            },
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "input-available",
            "title": undefined,
            "toolCallId": "tool-call-id",
            "type": "tool-tool-name",
          },
        ]
      `);
    });
  });

  describe('provider metadata during input-streaming', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        { type: 'start-step' },
        {
          type: 'tool-input-start',
          toolCallId: 'tool-call-id',
          toolName: 'tool-name',
          providerMetadata: { testProvider: { someKey: 'someValue' } },
        },
        {
          type: 'tool-input-delta',
          toolCallId: 'tool-call-id',
          inputTextDelta: '{"query":',
        },
        {
          type: 'tool-input-delta',
          toolCallId: 'tool-call-id',
          inputTextDelta: '"test"}',
        },
        {
          type: 'tool-input-available',
          toolCallId: 'tool-call-id',
          toolName: 'tool-name',
          input: { query: 'test' },
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should propagate providerMetadata during input-streaming state', async () => {
      // Find the first update after tool-input-start (when state is input-streaming)
      const inputStreamingUpdate = writeCalls.find(call =>
        call.message.parts.some(
          (p: any) =>
            p.toolCallId === 'tool-call-id' && p.state === 'input-streaming',
        ),
      );

      expect(inputStreamingUpdate).toBeDefined();
      const toolPart = inputStreamingUpdate!.message.parts.find(
        (p: any) => p.toolCallId === 'tool-call-id',
      ) as any;

      // Key assertion: providerMetadata should be available during input-streaming
      expect(toolPart.callProviderMetadata).toEqual({
        testProvider: { someKey: 'someValue' },
      });
    });

    it('should retain providerMetadata in final input-available state', async () => {
      const toolPart = state!.message.parts.find(
        (p: any) => p.toolCallId === 'tool-call-id',
      ) as any;

      expect(toolPart.state).toBe('input-available');
      expect(toolPart.callProviderMetadata).toEqual({
        testProvider: { someKey: 'someValue' },
      });
    });
  });

  describe('tool input error', () => {
    const warningLogger = vi.fn();

    beforeEach(async () => {
      warningLogger.mockClear();
      globalThis.AI_SDK_LOG_WARNINGS = warningLogger;

      const stream = createUIMessageStream([
        {
          type: 'start',
        },
        {
          type: 'start-step',
        },
        {
          toolCallId: 'call-1',
          toolName: 'cityAttractions',
          type: 'tool-input-start',
        },
        {
          inputTextDelta: '{ "cities": "San Francisco" }',
          toolCallId: 'call-1',
          type: 'tool-input-delta',
        },
        {
          errorText: 'Invalid input for tool cityAttractions',
          input: '{ "cities": "San Francisco" }',
          toolCallId: 'call-1',
          toolName: 'cityAttractions',
          type: 'tool-input-error',
        },
        {
          errorText: 'Invalid input for tool cityAttractions',
          toolCallId: 'call-1',
          type: 'tool-output-error',
        },
        {
          type: 'finish-step',
        },
        {
          type: 'finish',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should not warn when creating a static output-error part', () => {
      expect(warningLogger).not.toHaveBeenCalled();
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": undefined,
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "type": "tool-cityAttractions",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "cities": "San Francisco",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": "{ "cities": "San Francisco" }",
                  "state": "input-streaming",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "type": "tool-cityAttractions",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": "Invalid input for tool cityAttractions",
                  "input": "{ "cities": "San Francisco" }",
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-error",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "type": "tool-cityAttractions",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": "Invalid input for tool cityAttractions",
                  "input": "{ "cities": "San Francisco" }",
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-error",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "type": "tool-cityAttractions",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "errorText": "Invalid input for tool cityAttractions",
            "input": "{ "cities": "San Francisco" }",
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "output-error",
            "title": undefined,
            "toolCallId": "call-1",
            "type": "tool-cityAttractions",
          },
        ]
      `);
    });
  });

  describe('dynamic tool errors after input streaming', () => {
    const terminalChunks: Array<{
      name: string;
      chunk: UIMessageChunk;
    }> = [
      {
        name: 'tool input error',
        chunk: {
          type: 'tool-input-error',
          toolCallId: 'call-1',
          toolName: 'cityAttractions',
          input: { cities: ['San Francisco'] },
          errorText: 'Invalid input for tool cityAttractions',
          dynamic: true,
        },
      },
      {
        name: 'tool output error',
        chunk: {
          type: 'tool-output-error',
          toolCallId: 'call-1',
          errorText: 'Tool execution failed',
          dynamic: true,
        },
      },
    ];

    it.each(terminalChunks)(
      'clears raw input on $name',
      async ({ chunk: terminalChunk }) => {
        const warningLogger = vi.fn();
        globalThis.AI_SDK_LOG_WARNINGS = warningLogger;

        const stream = createUIMessageStream([
          { type: 'start' },
          { type: 'start-step' },
          {
            type: 'tool-input-start',
            toolCallId: 'call-1',
            toolName: 'cityAttractions',
            dynamic: true,
          },
          {
            type: 'tool-input-delta',
            toolCallId: 'call-1',
            inputTextDelta: '{ "cities": ["San Francisco"] }',
          },
          terminalChunk,
          { type: 'finish-step' },
          { type: 'finish' },
        ]);

        state = createStreamingUIMessageState({
          messageId: 'msg-123',
          lastMessage: undefined,
        });

        await consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
        });

        const toolPart = state.message.parts.find(
          (part: any) => part.toolCallId === 'call-1',
        );

        expect(toolPart).toMatchObject({
          type: 'dynamic-tool',
          state: 'output-error',
        });
        expect((toolPart as any).rawInput).toBeUndefined();

        await validateUIMessages({ messages: [state.message] });

        expect(warningLogger).not.toHaveBeenCalled();
      },
    );
  });

  describe('tool input error with dynamic flag mismatch', () => {
    // Regression: when tool-input-start creates a static part (dynamic is
    // undefined because the tool isn't in the tools object) and tool-input-error
    // arrives with dynamic: true (from parseToolCall's catch for NoSuchToolError),
    // the error should update the existing static part instead of creating a
    // second dynamic-tool part.
    beforeEach(async () => {
      const stream = createUIMessageStream([
        {
          type: 'start',
        },
        {
          type: 'start-step',
        },
        {
          toolCallId: 'call-1',
          toolName: 'nonExistentTool',
          type: 'tool-input-start',
          // dynamic is NOT set (undefined) — this is what happens when the
          // tool isn't in the tools object and the provider doesn't set it
        },
        {
          inputTextDelta: '{ "foo": "bar" }',
          toolCallId: 'call-1',
          type: 'tool-input-delta',
        },
        {
          errorText: "Model tried to call unavailable tool 'nonExistentTool'.",
          input: '{ "foo": "bar" }',
          toolCallId: 'call-1',
          toolName: 'nonExistentTool',
          type: 'tool-input-error',
          // dynamic IS set to true — this is what parseToolCall returns for
          // invalid tool calls (NoSuchToolError catch)
          dynamic: true,
        },
        {
          errorText: "Model tried to call unavailable tool 'nonExistentTool'.",
          toolCallId: 'call-1',
          type: 'tool-output-error',
        },
        {
          type: 'finish-step',
        },
        {
          type: 'finish',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should produce exactly one tool part (no duplicate)', async () => {
      const toolParts = state!.message.parts.filter(
        (p: any) => p.toolCallId === 'call-1',
      );
      expect(toolParts).toHaveLength(1);
    });

    it('should keep the static tool type from tool-input-start', async () => {
      const toolPart = state!.message.parts.find(
        (p: any) => p.toolCallId === 'call-1',
      ) as any;
      expect(toolPart.type).toBe('tool-nonExistentTool');
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "errorText": "Model tried to call unavailable tool 'nonExistentTool'.",
            "input": "{ "foo": "bar" }",
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "output-error",
            "title": undefined,
            "toolCallId": "call-1",
            "type": "tool-nonExistentTool",
          },
        ]
      `);
    });
  });

  describe('preliminary tool results', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        {
          type: 'start',
        },
        {
          type: 'start-step',
        },
        {
          input: {
            city: 'San Francisco',
          },
          toolCallId: 'call-1',
          toolName: 'cityAttractions',
          type: 'tool-input-available',
        },
        {
          output: {
            status: 'loading',
            text: 'Getting weather for San Francisco',
          },
          preliminary: true,
          toolCallId: 'call-1',
          type: 'tool-output-available',
        },
        {
          output: {
            status: 'success',
            temperature: 72,
            text: 'The weather in San Francisco is 72°F',
          },
          preliminary: true,
          toolCallId: 'call-1',
          type: 'tool-output-available',
        },
        {
          output: {
            status: 'success',
            temperature: 72,
            text: 'The weather in San Francisco is 72°F',
          },
          toolCallId: 'call-1',
          type: 'tool-output-available',
        },
        {
          type: 'finish-step',
        },
        {
          type: 'finish',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "San Francisco",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "type": "tool-cityAttractions",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "San Francisco",
                  },
                  "output": {
                    "status": "loading",
                    "text": "Getting weather for San Francisco",
                  },
                  "preliminary": true,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "type": "tool-cityAttractions",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "San Francisco",
                  },
                  "output": {
                    "status": "success",
                    "temperature": 72,
                    "text": "The weather in San Francisco is 72°F",
                  },
                  "preliminary": true,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "type": "tool-cityAttractions",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "city": "San Francisco",
                  },
                  "output": {
                    "status": "success",
                    "temperature": 72,
                    "text": "The weather in San Francisco is 72°F",
                  },
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "type": "tool-cityAttractions",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "errorText": undefined,
            "input": {
              "city": "San Francisco",
            },
            "output": {
              "status": "success",
              "temperature": 72,
              "text": "The weather in San Francisco is 72°F",
            },
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "output-available",
            "title": undefined,
            "toolCallId": "call-1",
            "type": "tool-cityAttractions",
          },
        ]
      `);
    });
  });

  describe('tool title support', () => {
    describe('static tool with title', () => {
      beforeEach(async () => {
        const stream = createUIMessageStream([
          { type: 'start', messageId: 'msg-123' },
          { type: 'start-step' },
          {
            type: 'tool-input-start',
            toolCallId: 'tool-call-0',
            toolName: 'weatherTool',
            title: 'Weather Information',
          },
          {
            type: 'tool-input-delta',
            toolCallId: 'tool-call-0',
            inputTextDelta: '{"location":"Paris"}',
          },
          {
            type: 'tool-input-available',
            toolCallId: 'tool-call-0',
            toolName: 'weatherTool',
            input: { location: 'Paris' },
            title: 'Weather Information',
          },
          {
            type: 'tool-output-available',
            toolCallId: 'tool-call-0',
            output: 'Sunny, 22°C',
          },
          { type: 'finish-step' },
          { type: 'finish' },
        ]);

        state = createStreamingUIMessageState({
          messageId: 'msg-123',
          lastMessage: undefined,
        });

        await consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
        });
      });

      it('should include title in tool invocation parts', () => {
        const toolPart = state!.message.parts.find(
          part => part.type === 'tool-weatherTool',
        );

        expect(toolPart).toBeDefined();
        expect((toolPart as any).title).toBe('Weather Information');
      });

      it('should preserve title through all states', () => {
        const inputStreamingWrite = writeCalls.find(call =>
          call.message.parts.some(
            part =>
              part.type === 'tool-weatherTool' &&
              (part as any).state === 'input-streaming',
          ),
        );
        expect(
          (
            inputStreamingWrite!.message.parts.find(
              part => part.type === 'tool-weatherTool',
            ) as any
          ).title,
        ).toBe('Weather Information');

        const inputAvailableWrite = writeCalls.find(call =>
          call.message.parts.some(
            part =>
              part.type === 'tool-weatherTool' &&
              (part as any).state === 'input-available',
          ),
        );
        expect(
          (
            inputAvailableWrite!.message.parts.find(
              part => part.type === 'tool-weatherTool',
            ) as any
          ).title,
        ).toBe('Weather Information');

        const outputAvailableWrite = writeCalls.find(call =>
          call.message.parts.some(
            part =>
              part.type === 'tool-weatherTool' &&
              (part as any).state === 'output-available',
          ),
        );
        expect(
          (
            outputAvailableWrite!.message.parts.find(
              part => part.type === 'tool-weatherTool',
            ) as any
          ).title,
        ).toBe('Weather Information');
      });
    });

    describe('dynamic tool with title', () => {
      beforeEach(async () => {
        const stream = createUIMessageStream([
          { type: 'start', messageId: 'msg-456' },
          { type: 'start-step' },
          {
            type: 'tool-input-start',
            toolCallId: 'tool-call-1',
            toolName: 'calculate',
            dynamic: true,
            title: 'Calculator',
          },
          {
            type: 'tool-input-delta',
            toolCallId: 'tool-call-1',
            inputTextDelta: '{"a":5,"b":3}',
          },
          {
            type: 'tool-input-available',
            toolCallId: 'tool-call-1',
            toolName: 'calculate',
            input: { a: 5, b: 3 },
            dynamic: true,
            title: 'Calculator',
          },
          {
            type: 'tool-output-available',
            toolCallId: 'tool-call-1',
            output: { result: 8 },
            dynamic: true,
          },
          { type: 'finish-step' },
          { type: 'finish' },
        ]);

        state = createStreamingUIMessageState({
          messageId: 'msg-456',
          lastMessage: undefined,
        });

        await consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
        });
      });

      it('should include title in dynamic tool invocation', () => {
        const toolPart = state!.message.parts.find(
          part => part.type === 'dynamic-tool',
        );

        expect(toolPart).toBeDefined();
        expect((toolPart as any).title).toBe('Calculator');
        expect((toolPart as any).toolName).toBe('calculate');
      });

      it('should maintain title through dynamic tool states', () => {
        const finalToolPart = state!.message.parts.find(
          part => part.type === 'dynamic-tool',
        ) as any;

        expect(finalToolPart.state).toBe('output-available');
        expect(finalToolPart.title).toBe('Calculator');
        expect(finalToolPart.input).toEqual({ a: 5, b: 3 });
        expect(finalToolPart.output).toEqual({ result: 8 });
      });
    });

    describe('tool with title in error state', () => {
      beforeEach(async () => {
        const stream = createUIMessageStream([
          { type: 'start', messageId: 'msg-error' },
          { type: 'start-step' },
          {
            type: 'tool-input-start',
            toolCallId: 'tool-call-error',
            toolName: 'errorTool',
            title: 'Error Tool',
          },
          {
            type: 'tool-input-available',
            toolCallId: 'tool-call-error',
            toolName: 'errorTool',
            input: { invalid: 'data' },
            title: 'Error Tool',
          },
          {
            type: 'tool-output-error',
            toolCallId: 'tool-call-error',
            errorText: 'Tool execution failed',
          },
          { type: 'finish-step' },
          { type: 'finish' },
        ]);

        state = createStreamingUIMessageState({
          messageId: 'msg-error',
          lastMessage: undefined,
        });

        await consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob,
            onError: error => {
              throw error;
            },
          }),
        });
      });

      it('should preserve title even in error state', () => {
        const toolPart = state!.message.parts.find(
          part => part.type === 'tool-errorTool',
        );

        expect(toolPart).toBeDefined();
        expect((toolPart as any).title).toBe('Error Tool');
        expect((toolPart as any).state).toBe('output-error');
        expect((toolPart as any).errorText).toBe('Tool execution failed');
      });
    });
  });

  describe('tool approval requests (static tool)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        {
          type: 'start',
        },
        {
          type: 'start-step',
        },
        {
          input: {
            value: 'value',
          },
          toolCallId: 'call-1',
          toolName: 'tool1',
          type: 'tool-input-available',
        },
        {
          approvalId: 'id-1',
          toolCallId: 'call-1',
          type: 'tool-approval-request',
        },
        {
          type: 'finish-step',
        },
        {
          type: 'finish',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "approval-requested",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "approval": {
              "id": "id-1",
            },
            "errorText": undefined,
            "input": {
              "value": "value",
            },
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "approval-requested",
            "title": undefined,
            "toolCallId": "call-1",
            "type": "tool-tool1",
          },
        ]
      `);
    });
  });

  describe('tool approval requests (dynamic tool)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        {
          type: 'start',
        },
        {
          type: 'start-step',
        },
        {
          input: {
            value: 'value',
          },
          toolCallId: 'call-1',
          toolName: 'tool1',
          type: 'tool-input-available',
          dynamic: true,
        },
        {
          approvalId: 'id-1',
          toolCallId: 'call-1',
          type: 'tool-approval-request',
        },
        {
          type: 'finish-step',
        },
        {
          type: 'finish',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "input-available",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "msg-123",
              "metadata": undefined,
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": undefined,
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "approval-requested",
                  "title": undefined,
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "approval": {
              "id": "id-1",
            },
            "errorText": undefined,
            "input": {
              "value": "value",
            },
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "approval-requested",
            "title": undefined,
            "toolCallId": "call-1",
            "toolName": "tool1",
            "type": "dynamic-tool",
          },
        ]
      `);
    });
  });

  describe('tool approval request with signature', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        {
          type: 'start',
        },
        {
          type: 'start-step',
        },
        {
          input: {
            value: 'value',
          },
          toolCallId: 'call-1',
          toolName: 'tool1',
          type: 'tool-input-available',
        },
        {
          approvalId: 'id-1',
          toolCallId: 'call-1',
          type: 'tool-approval-request',
          reason: 'requires operator review',
          signature: 'test-sig',
        },
        {
          type: 'finish-step',
        },
        {
          type: 'finish',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should propagate request details into the approval object', async () => {
      const toolPart = state!.message.parts.find(
        part => part.type === 'tool-tool1',
      ) as any;

      expect(toolPart.state).toBe('approval-requested');
      expect(toolPart.approval).toEqual({
        id: 'id-1',
        requestReason: 'requires operator review',
        signature: 'test-sig',
      });
    });
  });

  describe('tool approval response with signature', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        {
          type: 'start',
        },
        {
          type: 'start-step',
        },
        {
          input: {
            value: 'value',
          },
          toolCallId: 'call-1',
          toolName: 'tool1',
          type: 'tool-input-available',
        },
        {
          approvalId: 'id-1',
          toolCallId: 'call-1',
          type: 'tool-approval-request',
          reason: 'requires operator review',
          signature: 'test-sig',
        },
        {
          approvalId: 'id-1',
          approved: true,
          reason: 'approved by operator',
          type: 'tool-approval-response',
        },
        {
          type: 'finish-step',
        },
        {
          type: 'finish',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('preserves request details separately from the response reason', async () => {
      const toolPart = state!.message.parts.find(
        part => part.type === 'tool-tool1',
      ) as any;

      expect(toolPart.state).toBe('approval-responded');
      expect(toolPart.approval).toEqual({
        id: 'id-1',
        approved: true,
        requestReason: 'requires operator review',
        reason: 'approved by operator',
        signature: 'test-sig',
      });
    });
  });

  it('preserves approval descriptors through request and response states', async () => {
    const descriptor = {
      action: 'deleteAccount',
      permissions: ['account:delete'],
      risk: 'high',
    };
    const stream = createUIMessageStream([
      {
        input: { userId: 'user-123' },
        toolCallId: 'call-1',
        toolName: 'deleteAccount',
        type: 'tool-input-available',
      },
      {
        approvalDescriptor: descriptor,
        approvalId: 'approval-1',
        toolCallId: 'call-1',
        type: 'tool-approval-request',
      },
      {
        approvalId: 'approval-1',
        approved: true,
        type: 'tool-approval-response',
      },
    ]);

    state = createStreamingUIMessageState({
      messageId: 'msg-123',
      lastMessage: undefined,
    });

    await consumeStream({
      stream: processUIMessageStream({
        stream,
        runUpdateMessageJob,
        onError: error => {
          throw error;
        },
      }),
    });

    expect(
      writeCalls
        .map(call => call.message.parts.find(isToolUIPart)?.approval)
        .filter(approval => approval != null),
    ).toEqual([
      {
        id: 'approval-1',
        descriptor,
      },
      {
        id: 'approval-1',
        approved: true,
        descriptor,
      },
    ]);
  });

  // The approval is requested on one connection and answered on another, so the
  // descriptor has to survive being restored from `lastMessage`.
  it('preserves an approval descriptor restored from a persisted message', async () => {
    const descriptor = {
      action: 'deleteAccount',
      permissions: ['account:delete'],
      risk: 'high',
    };
    const stream = createUIMessageStream([
      {
        approvalId: 'approval-1',
        approved: true,
        type: 'tool-approval-response',
      },
    ]);

    state = createStreamingUIMessageState({
      messageId: 'msg-123',
      lastMessage: {
        role: 'assistant',
        id: 'msg-123',
        metadata: undefined,
        parts: [
          {
            type: 'tool-deleteAccount',
            toolCallId: 'call-1',
            state: 'approval-requested',
            input: { userId: 'user-123' },
            approval: {
              id: 'approval-1',
              descriptor,
            },
          },
        ],
      },
    });

    await consumeStream({
      stream: processUIMessageStream({
        stream,
        runUpdateMessageJob,
        onError: error => {
          throw error;
        },
      }),
    });

    expect(
      writeCalls
        .map(call => call.message.parts.find(isToolUIPart)?.approval)
        .filter(approval => approval != null),
    ).toEqual([
      {
        id: 'approval-1',
        approved: true,
        descriptor,
      },
    ]);
  });

  describe('tool approval request without signature', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        {
          type: 'start',
        },
        {
          type: 'start-step',
        },
        {
          input: {
            value: 'value',
          },
          toolCallId: 'call-1',
          toolName: 'tool1',
          type: 'tool-input-available',
        },
        {
          approvalId: 'id-1',
          toolCallId: 'call-1',
          type: 'tool-approval-request',
        },
        {
          type: 'finish-step',
        },
        {
          type: 'finish',
        },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should not include signature in the approval object', async () => {
      const toolPart = state!.message.parts.find(
        part => part.type === 'tool-tool1',
      ) as any;

      expect(toolPart.state).toBe('approval-requested');
      expect(toolPart.approval).toEqual({
        id: 'id-1',
      });
      expect(toolPart.approval).not.toHaveProperty('signature');
    });
  });

  describe('automatic tool approval denial (static tool)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start' },
        { type: 'start-step' },
        {
          input: {
            value: 'value',
          },
          toolCallId: 'call-1',
          toolName: 'tool1',
          type: 'tool-input-available',
        },
        {
          approvalId: 'id-1',
          isAutomatic: true,
          toolCallId: 'call-1',
          type: 'tool-approval-request',
        },
        {
          approvalId: 'id-1',
          approved: false,
          reason: 'Policy denied execution',
          type: 'tool-approval-response',
        },
        {
          toolCallId: 'call-1',
          type: 'tool-output-denied',
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should keep automatic approval metadata through denial', () => {
      expect(writeCalls.map(call => call.message.parts[1]))
        .toMatchInlineSnapshot(`
        [
          {
            "errorText": undefined,
            "input": {
              "value": "value",
            },
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "input-available",
            "title": undefined,
            "toolCallId": "call-1",
            "type": "tool-tool1",
          },
          {
            "approval": {
              "id": "id-1",
              "isAutomatic": true,
            },
            "errorText": undefined,
            "input": {
              "value": "value",
            },
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "approval-requested",
            "title": undefined,
            "toolCallId": "call-1",
            "type": "tool-tool1",
          },
          {
            "approval": {
              "approved": false,
              "id": "id-1",
              "isAutomatic": true,
              "reason": "Policy denied execution",
            },
            "errorText": undefined,
            "input": {
              "value": "value",
            },
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "approval-responded",
            "title": undefined,
            "toolCallId": "call-1",
            "type": "tool-tool1",
          },
          {
            "approval": {
              "approved": false,
              "id": "id-1",
              "isAutomatic": true,
              "reason": "Policy denied execution",
            },
            "errorText": undefined,
            "input": {
              "value": "value",
            },
            "output": undefined,
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "output-denied",
            "title": undefined,
            "toolCallId": "call-1",
            "type": "tool-tool1",
          },
        ]
      `);

      expect(state!.message.parts[1]).toMatchInlineSnapshot(`
        {
          "approval": {
            "approved": false,
            "id": "id-1",
            "isAutomatic": true,
            "reason": "Policy denied execution",
          },
          "errorText": undefined,
          "input": {
            "value": "value",
          },
          "output": undefined,
          "preliminary": undefined,
          "providerExecuted": undefined,
          "rawInput": undefined,
          "state": "output-denied",
          "title": undefined,
          "toolCallId": "call-1",
          "type": "tool-tool1",
        }
      `);
    });
  });

  describe('automatic tool approval with execution (dynamic tool)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start' },
        { type: 'start-step' },
        {
          dynamic: true,
          input: {
            value: 'value',
          },
          toolCallId: 'call-1',
          toolName: 'tool1',
          type: 'tool-input-available',
        },
        {
          approvalId: 'id-1',
          isAutomatic: true,
          toolCallId: 'call-1',
          type: 'tool-approval-request',
        },
        {
          approvalId: 'id-1',
          approved: true,
          reason: 'trusted internal tool',
          type: 'tool-approval-response',
        },
        {
          output: 'result1',
          toolCallId: 'call-1',
          type: 'tool-output-available',
        },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should keep automatic approval metadata through execution', () => {
      expect(writeCalls.map(call => call.message.parts[1]))
        .toMatchInlineSnapshot(`
          [
            {
              "errorText": undefined,
              "input": {
                "value": "value",
              },
              "output": undefined,
              "preliminary": undefined,
              "providerExecuted": undefined,
              "rawInput": undefined,
              "state": "input-available",
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "dynamic-tool",
            },
            {
              "approval": {
                "id": "id-1",
                "isAutomatic": true,
              },
              "errorText": undefined,
              "input": {
                "value": "value",
              },
              "output": undefined,
              "preliminary": undefined,
              "providerExecuted": undefined,
              "rawInput": undefined,
              "state": "approval-requested",
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "dynamic-tool",
            },
            {
              "approval": {
                "approved": true,
                "id": "id-1",
                "isAutomatic": true,
                "reason": "trusted internal tool",
              },
              "errorText": undefined,
              "input": {
                "value": "value",
              },
              "output": undefined,
              "preliminary": undefined,
              "providerExecuted": undefined,
              "rawInput": undefined,
              "state": "approval-responded",
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "dynamic-tool",
            },
            {
              "approval": {
                "approved": true,
                "id": "id-1",
                "isAutomatic": true,
                "reason": "trusted internal tool",
              },
              "errorText": undefined,
              "input": {
                "value": "value",
              },
              "output": "result1",
              "preliminary": undefined,
              "providerExecuted": undefined,
              "rawInput": undefined,
              "state": "output-available",
              "title": undefined,
              "toolCallId": "call-1",
              "toolName": "tool1",
              "type": "dynamic-tool",
            },
          ]
        `);

      expect(state!.message.parts[1]).toMatchInlineSnapshot(`
        {
          "approval": {
            "approved": true,
            "id": "id-1",
            "isAutomatic": true,
            "reason": "trusted internal tool",
          },
          "errorText": undefined,
          "input": {
            "value": "value",
          },
          "output": "result1",
          "preliminary": undefined,
          "providerExecuted": undefined,
          "rawInput": undefined,
          "state": "output-available",
          "title": undefined,
          "toolCallId": "call-1",
          "toolName": "tool1",
          "type": "dynamic-tool",
        }
      `);
    });
  });

  describe('initial tool execution after approval (static tool)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start' },
        // initial tool execution:
        {
          output: 'result1',
          toolCallId: 'call-1',
          type: 'tool-output-available',
        },
        // rest of the step:
        { type: 'start-step' },
        { id: '1', type: 'text-start' },
        {
          delta: 'Hello, world!',
          id: '1',
          type: 'text-delta',
        },
        { id: '1', type: 'text-end' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: {
          role: 'assistant',
          id: 'original-id',
          parts: [
            { type: 'step-start' },
            {
              approval: { id: 'id-1', approved: true },
              input: { value: 'value' },
              rawInput: undefined,
              state: 'approval-responded',
              toolCallId: 'call-1',
              type: 'tool-tool1',
            },
          ],
        },
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "result1",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "result1",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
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
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "result1",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "result1",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "approval": {
              "approved": true,
              "id": "id-1",
            },
            "errorText": undefined,
            "input": {
              "value": "value",
            },
            "output": "result1",
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "output-available",
            "toolCallId": "call-1",
            "type": "tool-tool1",
          },
          {
            "type": "step-start",
          },
          {
            "providerMetadata": undefined,
            "state": "done",
            "text": "Hello, world!",
            "type": "text",
          },
        ]
      `);
    });
  });

  describe('initial tool execution after approval (dynamic tool)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start' },
        // initial tool execution:
        {
          output: 'result1',
          toolCallId: 'call-1',
          type: 'tool-output-available',
          dynamic: true,
        },
        // rest of the step:
        { type: 'start-step' },
        { id: '1', type: 'text-start' },
        {
          delta: 'Hello, world!',
          id: '1',
          type: 'text-delta',
        },
        { id: '1', type: 'text-end' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: {
          role: 'assistant',
          id: 'original-id',
          parts: [
            { type: 'step-start' },
            {
              approval: { id: 'id-1', approved: true },
              input: { value: 'value' },
              state: 'approval-responded',
              toolCallId: 'call-1',
              type: 'dynamic-tool',
              toolName: 'tool1',
            },
          ],
        },
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "result1",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "result1",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "dynamic-tool",
                },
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
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "result1",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "dynamic-tool",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "result1",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "dynamic-tool",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "approval": {
              "approved": true,
              "id": "id-1",
            },
            "errorText": undefined,
            "input": {
              "value": "value",
            },
            "output": "result1",
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "output-available",
            "toolCallId": "call-1",
            "toolName": "tool1",
            "type": "dynamic-tool",
          },
          {
            "type": "step-start",
          },
          {
            "providerMetadata": undefined,
            "state": "done",
            "text": "Hello, world!",
            "type": "text",
          },
        ]
      `);
    });
  });

  describe('initial tool execution with preliminary results after approval (static tool)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start' },
        // initial tool execution:
        {
          output: 'preliminary-result',
          preliminary: true,
          toolCallId: 'call-1',
          type: 'tool-output-available',
        },
        {
          output: 'final-result',
          preliminary: true,
          toolCallId: 'call-1',
          type: 'tool-output-available',
        },
        {
          output: 'final-result',
          toolCallId: 'call-1',
          type: 'tool-output-available',
        },
        // rest of the step:
        { type: 'start-step' },
        { id: '1', type: 'text-start' },
        {
          delta: 'Hello, world!',
          id: '1',
          type: 'text-delta',
        },
        { id: '1', type: 'text-end' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: {
          role: 'assistant',
          id: 'original-id',
          parts: [
            { type: 'step-start' },
            {
              approval: { id: 'id-1', approved: true },
              input: { value: 'value' },
              rawInput: undefined,
              state: 'approval-responded',
              toolCallId: 'call-1',
              type: 'tool-tool1',
            },
          ],
        },
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "preliminary-result",
                  "preliminary": true,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "final-result",
                  "preliminary": true,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "final-result",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "final-result",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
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
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "final-result",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": true,
                    "id": "id-1",
                  },
                  "errorText": undefined,
                  "input": {
                    "value": "value",
                  },
                  "output": "final-result",
                  "preliminary": undefined,
                  "providerExecuted": undefined,
                  "rawInput": undefined,
                  "state": "output-available",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "Hello, world!",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "approval": {
              "approved": true,
              "id": "id-1",
            },
            "errorText": undefined,
            "input": {
              "value": "value",
            },
            "output": "final-result",
            "preliminary": undefined,
            "providerExecuted": undefined,
            "rawInput": undefined,
            "state": "output-available",
            "toolCallId": "call-1",
            "type": "tool-tool1",
          },
          {
            "type": "step-start",
          },
          {
            "providerMetadata": undefined,
            "state": "done",
            "text": "Hello, world!",
            "type": "text",
          },
        ]
      `);
    });
  });

  describe('tool execution denial (static tool)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start' },
        // tool execution denial:
        {
          toolCallId: 'call-1',
          type: 'tool-output-denied',
        },
        // rest of the step:
        { type: 'start-step' },
        { id: '1', type: 'text-start' },
        { id: '1', type: 'text-delta', delta: 'I did not execute the tool.' },
        { id: '1', type: 'text-end' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: {
          role: 'assistant',
          id: 'original-id',
          parts: [
            { type: 'step-start' },
            {
              approval: { id: 'id-1', approved: false },
              input: { value: 'value' },
              rawInput: undefined,
              state: 'approval-responded',
              toolCallId: 'call-1',
              type: 'tool-tool1',
            },
          ],
        },
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": false,
                    "id": "id-1",
                  },
                  "input": {
                    "value": "value",
                  },
                  "rawInput": undefined,
                  "state": "output-denied",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": false,
                    "id": "id-1",
                  },
                  "input": {
                    "value": "value",
                  },
                  "rawInput": undefined,
                  "state": "output-denied",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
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
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": false,
                    "id": "id-1",
                  },
                  "input": {
                    "value": "value",
                  },
                  "rawInput": undefined,
                  "state": "output-denied",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "I did not execute the tool.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": false,
                    "id": "id-1",
                  },
                  "input": {
                    "value": "value",
                  },
                  "rawInput": undefined,
                  "state": "output-denied",
                  "toolCallId": "call-1",
                  "type": "tool-tool1",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "I did not execute the tool.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "approval": {
              "approved": false,
              "id": "id-1",
            },
            "input": {
              "value": "value",
            },
            "rawInput": undefined,
            "state": "output-denied",
            "toolCallId": "call-1",
            "type": "tool-tool1",
          },
          {
            "type": "step-start",
          },
          {
            "providerMetadata": undefined,
            "state": "done",
            "text": "I did not execute the tool.",
            "type": "text",
          },
        ]
      `);
    });
  });

  describe('tool execution denial (dynamic tool)', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start' },
        // tool execution denial:
        {
          toolCallId: 'call-1',
          type: 'tool-output-denied',
        },
        // rest of the step:
        { type: 'start-step' },
        { id: '1', type: 'text-start' },
        { id: '1', type: 'text-delta', delta: 'I did not execute the tool.' },
        { id: '1', type: 'text-end' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: {
          role: 'assistant',
          id: 'original-id',
          parts: [
            { type: 'step-start' },
            {
              approval: { id: 'id-1', approved: false },
              input: { value: 'value' },
              rawInput: undefined,
              state: 'approval-responded',
              toolCallId: 'call-1',
              type: 'dynamic-tool',
              toolName: 'tool1',
            },
          ],
        },
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should call the update function with the correct arguments', async () => {
      expect(writeCalls).toMatchInlineSnapshot(`
        [
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": false,
                    "id": "id-1",
                  },
                  "input": {
                    "value": "value",
                  },
                  "rawInput": undefined,
                  "state": "output-denied",
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "dynamic-tool",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": false,
                    "id": "id-1",
                  },
                  "input": {
                    "value": "value",
                  },
                  "rawInput": undefined,
                  "state": "output-denied",
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "dynamic-tool",
                },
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
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": false,
                    "id": "id-1",
                  },
                  "input": {
                    "value": "value",
                  },
                  "rawInput": undefined,
                  "state": "output-denied",
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "dynamic-tool",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "streaming",
                  "text": "I did not execute the tool.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
          {
            "message": {
              "id": "original-id",
              "parts": [
                {
                  "type": "step-start",
                },
                {
                  "approval": {
                    "approved": false,
                    "id": "id-1",
                  },
                  "input": {
                    "value": "value",
                  },
                  "rawInput": undefined,
                  "state": "output-denied",
                  "toolCallId": "call-1",
                  "toolName": "tool1",
                  "type": "dynamic-tool",
                },
                {
                  "type": "step-start",
                },
                {
                  "providerMetadata": undefined,
                  "state": "done",
                  "text": "I did not execute the tool.",
                  "type": "text",
                },
              ],
              "role": "assistant",
            },
          },
        ]
      `);
    });

    it('should have the correct final message state', async () => {
      expect(state!.message.parts).toMatchInlineSnapshot(`
        [
          {
            "type": "step-start",
          },
          {
            "approval": {
              "approved": false,
              "id": "id-1",
            },
            "input": {
              "value": "value",
            },
            "rawInput": undefined,
            "state": "output-denied",
            "toolCallId": "call-1",
            "toolName": "tool1",
            "type": "dynamic-tool",
          },
          {
            "type": "step-start",
          },
          {
            "providerMetadata": undefined,
            "state": "done",
            "text": "I did not execute the tool.",
            "type": "text",
          },
        ]
      `);
    });
  });

  describe('custom', () => {
    beforeEach(async () => {
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-123' },
        {
          type: 'custom',
          kind: 'test-provider.compaction',
          providerMetadata: { openai: { itemId: 'cmp_123' } },
        },
        { type: 'finish' },
      ]);

      state = createStreamingUIMessageState({
        messageId: 'msg-123',
        lastMessage: undefined,
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });
    });

    it('should append custom parts to the message', async () => {
      expect(state!.message.parts).toEqual([
        {
          type: 'custom',
          kind: 'test-provider.compaction',
          providerMetadata: {
            openai: {
              itemId: 'cmp_123',
            },
          },
        },
      ]);
    });
  });

  describe('tool part indexing edge cases', () => {
    it('rebuilds the tool index when state.message.parts is externally replaced', async () => {
      state = createStreamingUIMessageState({
        messageId: 'msg-replace',
        lastMessage: undefined,
      });

      let replaced = false;
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-replace' },
        {
          type: 'tool-input-available',
          toolCallId: 'call-1',
          toolName: 'weather',
          input: { city: 'NYC' },
        },
        {
          type: 'tool-approval-request',
          approvalId: 'approval-1',
          toolCallId: 'call-1',
        },
        {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: false,
        },
        {
          type: 'tool-output-denied',
          toolCallId: 'call-1',
        },
        { type: 'finish' },
      ]);

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob: async job => {
            await job({
              state: state!,
              write: () => {
                // Mirror Chat.addToolApprovalResponse / addToolOutput replacing
                // state.message.parts with cloned part objects mid-stream.
                if (
                  !replaced &&
                  state!.message.parts.some(
                    part =>
                      part.type === 'tool-weather' &&
                      part.state === 'approval-requested',
                  )
                ) {
                  replaced = true;
                  state!.message.parts = state!.message.parts.map(part => ({
                    ...part,
                  }));
                }
              },
            });
          },
          onError: error => {
            throw error;
          },
        }),
      });

      expect(replaced).toBe(true);
      expect(state.message.parts).toEqual([
        {
          type: 'tool-weather',
          toolCallId: 'call-1',
          state: 'output-denied',
          input: { city: 'NYC' },
          approval: {
            id: 'approval-1',
            approved: false,
          },
        },
      ]);
    });

    it('reflects in-place replacement of an individual part in state.message.parts', async () => {
      state = createStreamingUIMessageState({
        messageId: 'msg-in-place',
        lastMessage: undefined,
      });

      let replaced = false;
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-in-place' },
        {
          type: 'tool-input-available',
          toolCallId: 'call-1',
          toolName: 'weather',
          input: { city: 'NYC' },
        },
        {
          type: 'tool-approval-request',
          approvalId: 'approval-1',
          toolCallId: 'call-1',
        },
        {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: false,
        },
        {
          type: 'tool-output-denied',
          toolCallId: 'call-1',
        },
        { type: 'finish' },
      ]);

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob: async job => {
            await job({
              state: state!,
              write: () => {
                if (
                  !replaced &&
                  state!.message.parts[0]?.type === 'tool-weather' &&
                  state!.message.parts[0].state === 'approval-requested'
                ) {
                  replaced = true;
                  // Mutate element in place without changing array identity or length.
                  state!.message.parts[0] = { ...state!.message.parts[0] };
                }
              },
            });
          },
          onError: error => {
            throw error;
          },
        }),
      });

      expect(replaced).toBe(true);
      expect(state.message.parts).toEqual([
        {
          type: 'tool-weather',
          toolCallId: 'call-1',
          state: 'output-denied',
          input: { city: 'NYC' },
          approval: {
            id: 'approval-1',
            approved: false,
          },
        },
      ]);
    });

    it('rebuilds on stale position when state.message.parts is reordered in place', async () => {
      state = createStreamingUIMessageState({
        messageId: 'msg-reorder',
        lastMessage: {
          id: 'msg-reorder',
          role: 'assistant',
          parts: [
            {
              type: 'tool-weather',
              toolCallId: 'call-a',
              state: 'input-available',
              input: { city: 'NYC' },
            },
            {
              type: 'tool-weather',
              toolCallId: 'call-b',
              state: 'input-available',
              input: { city: 'LA' },
            },
          ],
        },
      });

      let reversed = false;
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-reorder' },
        {
          type: 'tool-approval-request',
          approvalId: 'approval-a',
          toolCallId: 'call-a',
        },
        {
          type: 'tool-output-denied',
          toolCallId: 'call-a',
        },
        { type: 'finish' },
      ]);

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob: async job => {
            await job({
              state: state!,
              write: () => {
                if (
                  !reversed &&
                  state!.message.parts[0]?.type === 'tool-weather' &&
                  state!.message.parts[0].state === 'approval-requested'
                ) {
                  reversed = true;
                  state!.message.parts.reverse();
                }
              },
            });
          },
          onError: error => {
            throw error;
          },
        }),
      });

      expect(reversed).toBe(true);
      expect(state.message.parts).toEqual([
        {
          type: 'tool-weather',
          toolCallId: 'call-b',
          state: 'input-available',
          input: { city: 'LA' },
        },
        {
          type: 'tool-weather',
          toolCallId: 'call-a',
          state: 'output-denied',
          input: { city: 'NYC' },
          approval: {
            id: 'approval-a',
          },
        },
      ]);
    });

    it('throws instead of mutating a non-tool part when a tool part is replaced in place', async () => {
      state = createStreamingUIMessageState({
        messageId: 'msg-replace-kind',
        lastMessage: {
          id: 'msg-replace-kind',
          role: 'assistant',
          parts: [
            {
              type: 'tool-weather',
              toolCallId: 'call-a',
              state: 'input-available',
              input: { city: 'NYC' },
            },
          ],
        },
      });

      let replaced = false;
      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-replace-kind' },
        {
          type: 'tool-approval-request',
          approvalId: 'approval-a',
          toolCallId: 'call-a',
        },
        {
          type: 'tool-output-denied',
          toolCallId: 'call-a',
        },
        { type: 'finish' },
      ]);

      await expect(
        consumeStream({
          stream: processUIMessageStream({
            stream,
            runUpdateMessageJob: async job => {
              await job({
                state: state!,
                write: () => {
                  if (
                    !replaced &&
                    state!.message.parts[0]?.type === 'tool-weather' &&
                    state!.message.parts[0].state === 'approval-requested'
                  ) {
                    replaced = true;
                    state!.message.parts[0] = { type: 'text', text: 'hello' };
                  }
                },
              });
            },
            onError: () => {},
          }),
          onError: error => {
            throw error;
          },
        }),
      ).rejects.toThrow('No tool invocation found for tool call ID "call-a".');

      expect(state.message.parts).toEqual([{ type: 'text', text: 'hello' }]);
    });

    it('restores earlier step lookup after reset-step removes a reused toolCallId', async () => {
      state = createStreamingUIMessageState({
        messageId: 'msg-reset-step',
        lastMessage: undefined,
      });

      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-reset-step' },
        { type: 'start-step' },
        {
          type: 'tool-input-available',
          toolCallId: 'call-1',
          toolName: 'weather',
          input: { city: 'Step 1' },
        },
        { type: 'start-step' },
        {
          type: 'tool-input-available',
          toolCallId: 'call-1',
          toolName: 'weather',
          input: { city: 'Step 2' },
        },
        { type: 'reset-step' },
        {
          type: 'tool-output-denied',
          toolCallId: 'call-1',
        },
        { type: 'finish' },
      ]);

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });

      expect(state.message.parts).toEqual([
        { type: 'step-start' },
        {
          type: 'tool-weather',
          toolCallId: 'call-1',
          state: 'output-denied',
          input: { city: 'Step 1' },
        },
        { type: 'step-start' },
      ]);
    });

    it('handles prototype property names as toolCallId and approvalId', async () => {
      state = createStreamingUIMessageState({
        messageId: 'msg-proto',
        lastMessage: undefined,
      });

      const stream = createUIMessageStream([
        { type: 'start', messageId: 'msg-proto' },
        {
          type: 'tool-input-available',
          toolCallId: 'constructor',
          toolName: 'weather',
          input: { city: 'SF' },
        },
        {
          type: 'tool-approval-request',
          approvalId: 'toString',
          toolCallId: 'constructor',
        },
        {
          type: 'tool-approval-response',
          approvalId: 'toString',
          approved: false,
        },
        {
          type: 'tool-output-denied',
          toolCallId: 'constructor',
        },
        { type: 'finish' },
      ]);

      await consumeStream({
        stream: processUIMessageStream({
          stream,
          runUpdateMessageJob,
          onError: error => {
            throw error;
          },
        }),
      });

      expect(state.message.parts).toEqual([
        {
          type: 'tool-weather',
          toolCallId: 'constructor',
          state: 'output-denied',
          input: { city: 'SF' },
          approval: {
            id: 'toString',
            approved: false,
          },
        },
      ]);
    });

    it('reads message parts linearly when replaying thousands of refused tool calls and approval responses', async () => {
      const count = 4000;
      const parts: UIMessage['parts'] = [];
      const chunks: UIMessageChunk[] = [
        { type: 'start', messageId: 'msg-many' },
      ];

      for (let i = 0; i < count; i++) {
        const id = `call-${i}`;
        parts.push({
          type: 'dynamic-tool',
          toolName: 'a',
          toolCallId: id,
          state: 'approval-requested',
          input: 0,
          approval: { id },
        });
        chunks.push({
          type: 'tool-approval-response',
          approvalId: id,
          approved: false,
        });
        chunks.push({
          type: 'tool-output-denied',
          toolCallId: id,
        });
      }
      chunks.push({ type: 'finish' });

      let elementReads = 0;
      const trackedParts = new Proxy(parts, {
        get(target, prop, receiver) {
          if (typeof prop === 'string' && /^\d+$/.test(prop)) {
            elementReads++;
          }
          return Reflect.get(target, prop, receiver);
        },
      });

      state = createStreamingUIMessageState({
        messageId: 'msg-many',
        lastMessage: {
          id: 'msg-many',
          role: 'assistant',
          parts: trackedParts,
        },
      });

      await consumeStream({
        stream: processUIMessageStream({
          stream: createUIMessageStream(chunks),
          runUpdateMessageJob: async job => {
            await job({ state: state!, write: () => {} });
          },
          onError: error => {
            throw error;
          },
        }),
      });

      // Linear in `count` (initial state scan + one index build + two lookups
      // per call), rather than O(count^2) rescans.
      expect(elementReads).toBeLessThanOrEqual(count * 6);
      expect(parts).toHaveLength(count);
      expect(
        parts.every(
          part =>
            part.type === 'dynamic-tool' &&
            part.state === 'output-denied' &&
            part.approval?.approved === false,
        ),
      ).toBe(true);
    });
  });
});
