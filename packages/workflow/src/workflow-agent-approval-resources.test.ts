import { DelayedPromise } from '@ai-sdk/provider-utils';
import { tool, type ModelMessage } from 'ai';
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v4';
import * as callbackMessages from './tool-callback-messages.js';
import { WorkflowAgent } from './workflow-agent.js';

function model() {
  const finish = {
    finishReason: { unified: 'stop' as const, raw: undefined },
    usage: {
      inputTokens: {
        total: 1,
        noCache: 1,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 1, text: 1, reasoning: undefined },
    },
  };
  return new MockLanguageModelV4({
    doGenerate: { content: [], warnings: [], ...finish },
    doStream: {
      stream: convertArrayToReadableStream([
        { type: 'stream-start', warnings: [] },
        { type: 'finish', ...finish },
      ]),
    },
  });
}

function approvalMessages(count: number): ModelMessage[] {
  return [
    { role: 'user', content: 'Run tools.' },
    {
      role: 'assistant',
      content: Array.from({ length: count }, (_, index) => [
        {
          type: 'tool-call' as const,
          toolCallId: `call-${index}`,
          toolName: 'action',
          input: {},
        },
        {
          type: 'tool-approval-request' as const,
          toolCallId: `call-${index}`,
          approvalId: `approval-${index}`,
        },
      ]).flat(),
    },
    {
      role: 'tool',
      content: Array.from({ length: count }, (_, index) => ({
        type: 'tool-approval-response' as const,
        approvalId: `approval-${index}`,
        approved: true,
      })),
    },
  ];
}

const createMessages = callbackMessages.createToolCallbackMessages;
let getters: Array<ReturnType<typeof vi.fn<ReturnType<typeof createMessages>>>>;
beforeEach(() => {
  getters = [];
  vi.spyOn(callbackMessages, 'createToolCallbackMessages').mockImplementation(
    messages => {
      const getter = vi.fn(createMessages(messages));
      getters.push(getter);
      return getter;
    },
  );
});
afterEach(() => vi.restoreAllMocks());

for (const mode of ['generate', 'stream'] as const) {
  describe(`WorkflowAgent.${mode} approval resource limits`, () => {
    it.each(['approved', 'denied', 'duplicate', 'provider'] as const)(
      'rejects more than 1000 raw %s responses before callbacks, tools or the model',
      async kind => {
        const messages = approvalMessages(1001);
        const last = messages.at(-1)!;
        if (last.role !== 'tool') throw new Error('expected tool message');
        for (const part of last.content) {
          if (part.type !== 'tool-approval-response') continue;
          if (kind === 'denied') part.approved = false;
          if (kind === 'duplicate') part.approvalId = 'approval-0';
        }
        if (kind === 'provider') {
          const assistant = messages[1];
          if (
            assistant.role !== 'assistant' ||
            typeof assistant.content === 'string'
          )
            throw new Error('expected assistant content');
          for (const part of assistant.content) {
            if (part.type === 'tool-call') part.providerExecuted = true;
          }
        }
        const execute = vi.fn(async () => 'done');
        const onToolExecutionStart = vi.fn();
        const needsApproval = vi.fn(() => true);
        const m = model();
        const agent = new WorkflowAgent({
          model: m,
          onToolExecutionStart,
          tools: {
            action: tool({ inputSchema: z.object({}), needsApproval, execute }),
          },
        });
        await expect(agent[mode]({ messages })).rejects.toMatchObject({
          name: 'AI_InvalidArgumentError',
          parameter: 'messages',
          value: 1001,
        });
        expect(execute).not.toHaveBeenCalled();
        expect(onToolExecutionStart).not.toHaveBeenCalled();
        expect(needsApproval).not.toHaveBeenCalled();
        expect(m.doGenerateCalls).toHaveLength(0);
        expect(m.doStreamCalls).toHaveLength(0);
        expect(getters).toHaveLength(0);
      },
    );

    it('accepts exactly 1000 responses without constructing unused history', async () => {
      const execute = vi.fn(
        async (_input, { messages }: { messages: ModelMessage[] }) => {
          expect(messages).toEqual([]);
          return 'done';
        },
      );
      const agent = new WorkflowAgent({
        model: model(),
        includeMessagesInToolExecution: false,
        tools: {
          action: tool({
            inputSchema: z.object({}),
            needsApproval: true,
            execute,
          }),
        },
      });
      await agent[mode]({ messages: approvalMessages(1000) });
      expect(execute).toHaveBeenCalledTimes(1000);
      expect(getters.length).toBeGreaterThan(0);
      for (const getter of getters) expect(getter).not.toHaveBeenCalled();
    });

    it.each([undefined, 1, 32])(
      'bounds replay concurrency (configured: %s)',
      async concurrency => {
        const gate = new DelayedPromise<void>();
        let started = 0;
        const agent = new WorkflowAgent({
          model: model(),
          toolCallConcurrency: concurrency,
          tools: {
            action: tool({
              inputSchema: z.object({}),
              needsApproval: true,
              execute: async () => {
                started++;
                await gate.promise;
                return 'done';
              },
            }),
          },
        });
        const pending = agent[mode]({ messages: approvalMessages(33) });
        try {
          await vi.waitFor(() => expect(started).toBe(concurrency ?? 16));
        } finally {
          gate.resolve();
        }
        await pending;
        expect(started).toBe(33);
      },
    );

    it.each([16, 17])(
      'preserves the abort lifecycle when replaying %i approvals',
      async count => {
        const controller = new AbortController();
        const reason = new Error('cancelled');
        const onAbort = vi.fn();
        const onError = vi.fn();
        const m = model();
        const execute = vi.fn(async () => {
          controller.abort(reason);
          return 'done';
        });
        const agent = new WorkflowAgent({
          model: m,
          tools: {
            action: tool({
              inputSchema: z.object({}),
              needsApproval: true,
              execute,
            }),
          },
        });
        const options = {
          messages: approvalMessages(count),
          abortSignal: controller.signal,
          onAbort,
          onError,
        };

        if (mode === 'generate') {
          await expect(agent.generate(options)).rejects.toBe(reason);
        } else {
          const result = await agent.stream(options);
          expect(result.steps).toEqual([]);
          if (count === 17) {
            expect(result.messages.at(-1)).toMatchObject({
              role: 'tool',
              content: expect.arrayContaining([
                expect.objectContaining({
                  toolCallId: 'call-16',
                  output: {
                    type: 'error-text',
                    value: 'Tool execution cancelled.',
                  },
                }),
              ]),
            });
          }
        }
        expect(execute).toHaveBeenCalledTimes(16);
        expect(onAbort).toHaveBeenCalledExactlyOnceWith({ steps: [] });
        expect(onError).not.toHaveBeenCalled();
        expect(m.doGenerateCalls).toHaveLength(0);
        expect(m.doStreamCalls).toHaveLength(0);
      },
    );

    it('protects the history seen by the next approved tool call', async () => {
      const seen: string[][] = [];
      const onToolExecutionEnd = vi.fn();
      const agent = new WorkflowAgent({
        model: model(),
        toolCallConcurrency: 1,
        onToolExecutionEnd,
        tools: {
          action: tool({
            inputSchema: z.object({}),
            needsApproval: true,
            execute: async (_, { messages }) => {
              seen.push(messages.map(message => message.role));
              if (seen.length === 1) messages.reverse();
              return 'done';
            },
          }),
        },
      });
      await agent[mode]({ messages: approvalMessages(2) });
      expect(onToolExecutionEnd).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ success: false, error: expect.any(String) }),
      );
      expect(onToolExecutionEnd).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ success: true, output: 'done' }),
      );
      expect(seen).toEqual([
        ['user', 'assistant', 'tool'],
        ['user', 'assistant', 'tool'],
      ]);
    });

    it.each([true, false])(
      'shares one history across replay callbacks (tool messages: %s)',
      async includeMessages => {
        const seen: ModelMessage[][] = [];
        const agent = new WorkflowAgent({
          model: model(),
          includeMessagesInToolExecution: includeMessages,
          onToolExecutionStart: ({ messages }) => {
            seen.push(messages);
          },
          onToolExecutionEnd: ({ messages }) => {
            seen.push(messages);
          },
          tools: {
            action: tool({
              inputSchema: z.object({}),
              needsApproval: true,
              execute: async (_input, { messages }) => {
                if (includeMessages) seen.push(messages);
                else expect(messages).toEqual([]);
                return 'done';
              },
            }),
          },
        });
        const messages = approvalMessages(32);
        await agent[mode]({ messages });
        expect(seen).toHaveLength(32 * (includeMessages ? 3 : 2));
        expect(seen[0]).toEqual(messages);
        for (const snapshot of seen) expect(snapshot).toBe(seen[0]);
      },
    );

    it('still supplies full history to telemetry when tool messages are disabled', async () => {
      const events: ModelMessage[][] = [];
      const agent = new WorkflowAgent({
        model: model(),
        includeMessagesInToolExecution: false,
        telemetry: {
          integrations: {
            onToolExecutionStart: event => {
              events.push(event.messages);
            },
            onToolExecutionEnd: event => {
              events.push(event.messages);
            },
          },
        },
        tools: {
          action: tool({
            inputSchema: z.object({}),
            needsApproval: true,
            execute: async (_input, { messages }) => {
              expect(messages).toEqual([]);
              return 'done';
            },
          }),
        },
      });
      const messages = approvalMessages(2);
      await agent[mode]({ messages });
      expect(events).toHaveLength(4);
      for (const event of events) expect(event).toEqual(messages);
    });
  });
}
