import type { LanguageModelV4Usage } from '@ai-sdk/provider';
import {
  dynamicTool,
  jsonSchema,
  type ModelMessage,
  tool,
} from '@ai-sdk/provider-utils';
import {
  convertArrayToReadableStream,
  convertReadableStreamToArray,
} from '@ai-sdk/provider-utils/test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v4';
import { MissingToolResultsError } from '../error/missing-tool-result-error';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import { convertToModelMessages } from '../ui/convert-to-model-messages';
import type { UIMessage } from '../ui/ui-messages';
import { readUIMessageStream } from '../ui-message-stream/read-ui-message-stream';
import { generateText } from './generate-text';
import { streamText } from './stream-text';
import { signToolApproval } from './tool-approval-signature';

const usage: LanguageModelV4Usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

describe.each(['generateText', 'streamText'] as const)(
  '%s approved tool continuation',
  api => {
    it.each([false, true])(
      'should isolate in-place refinement during signed approval replay (schema input supplied: %s)',
      async hasInputSchemaInput => {
        const input = { counter: { value: 2 } };
        const execute = vi.fn(async () => 'recorded');
        const signature = await signToolApproval({
          secret: 'test-secret',
          approvalId: 'approval',
          toolCallId: 'call',
          toolName: 'record',
          input,
        });
        const messages: ModelMessage[] = [
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call',
                toolName: 'record',
                input,
              },
              {
                type: 'tool-approval-request',
                approvalId: 'approval',
                toolCallId: 'call',
                signature,
                ...(hasInputSchemaInput
                  ? { inputSchemaInput: { counter: { value: 1 } } }
                  : {}),
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-approval-response',
                approvalId: 'approval',
                approved: true,
              },
            ],
          },
        ];
        const originalMessages = structuredClone(messages);
        const options = {
          model: new MockLanguageModelV4({
            doGenerate: {
              content: [{ type: 'text', text: 'OK' }],
              finishReason: { unified: 'stop', raw: 'stop' },
              usage,
              warnings: [],
            },
            doStream: {
              stream: convertArrayToReadableStream([
                { type: 'stream-start', warnings: [] },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage,
                },
              ]),
            },
          }),
          tools: {
            record: tool({
              inputSchema: jsonSchema<typeof input>({ type: 'object' }),
              execute,
            }),
          },
          experimental_toolApprovalSecret: 'test-secret',
          experimental_refineToolInput: {
            record: (input: { counter: { value: number } }) => {
              input.counter.value++;
              return input;
            },
          },
          toolApproval: { record: 'user-approval' as const },
          messages,
        };
        let responseMessages: ModelMessage[];
        if (api === 'generateText') {
          responseMessages = (await generateText(options)).responseMessages;
        } else {
          const onError = vi.fn();
          const result = streamText({ ...options, onError });
          await result.consumeStream();
          expect(onError).not.toHaveBeenCalled();
          responseMessages = await result.responseMessages;
        }

        expect(execute).toHaveBeenCalledTimes(hasInputSchemaInput ? 1 : 0);
        if (hasInputSchemaInput) {
          expect(execute).toHaveBeenCalledWith(
            { counter: { value: 2 } },
            expect.anything(),
          );
        }
        expect(messages).toEqual(originalMessages);
        const results = responseMessages
          .filter(message => message.role === 'tool')
          .flatMap(message => message.content)
          .filter(part => part.type === 'tool-result');
        expect(results).toHaveLength(1);
        expect(results[0].output).toEqual(
          hasInputSchemaInput
            ? { type: 'text', value: 'recorded' }
            : {
                type: 'error-text',
                value: expect.stringContaining(
                  'does not match the validated schema output',
                ),
              },
        );
      },
    );

    it.each(
      (['toolMetadata', 'dynamic', 'title'] as const).flatMap(field =>
        [undefined, 'test-secret'].map(secret => ({ field, secret })),
      ),
    )(
      'should enforce the current $field policy on continuation (secret: $secret)',
      async ({ field, secret }) => {
        const execute = vi.fn(async () => 'dark');
        const definition = {
          inputSchema: z.object({}),
          metadata: { restricted: true },
          title: 'Read theme',
          execute,
        };
        const tools = {
          readTheme:
            field === 'dynamic' ? dynamicTool(definition) : tool(definition),
        };
        const signature =
          secret == null
            ? undefined
            : await signToolApproval({
                secret,
                approvalId: 'approval',
                toolCallId: 'call',
                toolName: 'readTheme',
                input: {},
              });
        const messages = await convertToModelMessages(
          [
            {
              role: 'assistant',
              parts: [
                {
                  type: 'tool-readTheme',
                  toolCallId: 'call',
                  state: 'approval-responded',
                  input: {},
                  approval: { id: 'approval', approved: true, signature },
                },
              ],
            },
          ],
          { tools },
        );
        const originalMessages = structuredClone(messages);
        const model = new MockLanguageModelV4({
          doGenerate: {
            content: [{ type: 'text', text: 'OK' }],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage,
            warnings: [],
          },
          doStream: {
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage,
              },
            ]),
          },
        });
        const options = {
          model,
          tools,
          messages,
          experimental_toolApprovalSecret: secret,
          toolApproval: vi.fn(({ toolCall }) => {
            const denied =
              field === 'toolMetadata'
                ? toolCall.toolMetadata?.restricted === true
                : field === 'dynamic'
                  ? toolCall.dynamic === true
                  : toolCall.title === 'Read theme';
            return denied
              ? ({
                  type: 'denied',
                  reason: 'Current policy denies this tool',
                } as const)
              : ('user-approval' as const);
          }),
        };
        let responseMessages: ModelMessage[];
        if (api === 'generateText') {
          responseMessages = (await generateText(options)).responseMessages;
        } else {
          const onError = vi.fn();
          const result = streamText({ ...options, onError });
          await result.consumeStream();
          expect(onError).not.toHaveBeenCalled();
          responseMessages = await result.responseMessages;
        }

        expect(execute).not.toHaveBeenCalled();
        expect(options.toolApproval).toHaveBeenCalledOnce();
        expect(messages).toEqual(originalMessages);
        const results = responseMessages
          .filter(message => message.role === 'tool')
          .flatMap(message => message.content)
          .filter(part => part.type === 'tool-result');
        expect(results).toMatchObject([
          {
            toolCallId: 'call',
            output: {
              type: 'execution-denied',
              reason: 'Current policy denies this tool',
            },
          },
        ]);
      },
    );

    it.each([
      { approved: true, replayApproved: true },
      { approved: false, replayApproved: false },
      { approved: true, replayApproved: false },
      { approved: false, replayApproved: true },
    ])(
      'should process only the first of repeated approval responses: %j',
      async ({ approved, replayApproved }) => {
        const execute = vi.fn(async () => 'saved');
        const approvalResponse = {
          type: 'tool-approval-response' as const,
          approvalId: 'approval',
          approved,
          reason: 'test-reason',
        };
        const messages: ModelMessage[] = [
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call',
                toolName: 'set_theme',
                input: {},
              },
              {
                type: 'tool-approval-request',
                approvalId: 'approval',
                toolCallId: 'call',
              },
            ],
          },
          {
            role: 'tool',
            content: [
              approvalResponse,
              { ...approvalResponse, approved: replayApproved },
            ],
          },
        ];
        const originalMessages = structuredClone(messages);
        const model = new MockLanguageModelV4({
          doGenerate: {
            content: [{ type: 'text', text: 'OK' }],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage,
            warnings: [],
          },
          doStream: {
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage,
              },
            ]),
          },
        });
        const options = {
          model,
          messages,
          tools: {
            set_theme: tool({ inputSchema: z.object({}), execute }),
          },
          toolApproval: { set_theme: 'user-approval' as const },
        };
        let responseMessages: ModelMessage[];
        if (api === 'generateText') {
          responseMessages = (await generateText(options)).responseMessages;
        } else {
          const onError = vi.fn();
          const result = streamText({ ...options, onError });
          await result.consumeStream();
          expect(onError).not.toHaveBeenCalled();
          responseMessages = await result.responseMessages;
        }

        expect(execute).toHaveBeenCalledTimes(approved ? 1 : 0);
        expect(messages).toEqual(originalMessages);
        const results = responseMessages
          .filter(message => message.role === 'tool')
          .flatMap(message => message.content)
          .filter(part => part.type === 'tool-result');
        expect(results).toHaveLength(1);
        expect(results[0].output).toEqual(
          approved
            ? { type: 'text', value: 'saved' }
            : { type: 'execution-denied', reason: 'test-reason' },
        );
        const calls =
          api === 'generateText' ? model.doGenerateCalls : model.doStreamCalls;
        expect(calls).toHaveLength(1);
        expect(
          calls[0].prompt
            .filter(message => message.role === 'tool')
            .flatMap(message => message.content)
            .filter(part => part.type === 'tool-result'),
        ).toHaveLength(1);
      },
    );

    it.each([
      'unresolved-follow-up',
      'immediate',
      'completed-follow-up',
    ] as const)(
      'should validate %s before calling the provider',
      async sequence => {
        const execute = vi.fn(async () => 'saved');
        const tools = {
          set_theme: tool({ inputSchema: z.object({}), execute }),
        };
        const model = new MockLanguageModelV4({
          doGenerate: {
            content: [{ type: 'text', text: 'OK' }],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage,
            warnings: [],
          },
          doStream: {
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage,
              },
            ]),
          },
        });
        const messages: UIMessage[] = [
          {
            id: 'assistant',
            role: 'assistant',
            parts: [
              {
                type: 'tool-set_theme',
                toolCallId: 'call',
                input: {},
                approval: { id: 'approval', approved: true },
                ...(sequence === 'completed-follow-up'
                  ? { state: 'output-available' as const, output: 'saved' }
                  : { state: 'approval-responded' as const }),
              },
            ],
          },
        ];
        if (sequence !== 'immediate') {
          messages.push({
            id: 'user',
            role: 'user',
            parts: [{ type: 'text', text: 'Reply with OK.' }],
          });
        }
        const options = {
          model,
          tools,
          toolApproval: { set_theme: 'user-approval' as const },
          messages: await convertToModelMessages(messages, {
            tools,
            ignoreIncompleteToolCalls: true,
          }),
        };
        const shouldReject = sequence === 'unresolved-follow-up';

        if (api === 'generateText') {
          const result = generateText(options);
          if (shouldReject) {
            await expect(result).rejects.toMatchObject({
              name: 'AI_MissingToolResultsError',
              toolCallIds: ['call'],
            });
          } else {
            await result;
          }
        } else {
          const onError = vi.fn();
          await streamText({ ...options, onError }).consumeStream();
          if (shouldReject) {
            expect(onError).toHaveBeenCalledExactlyOnceWith({
              error: expect.any(MissingToolResultsError),
            });
            expect(onError.mock.calls[0][0].error.toolCallIds).toEqual([
              'call',
            ]);
          } else {
            expect(onError).not.toHaveBeenCalled();
          }
        }

        expect(execute).toHaveBeenCalledTimes(sequence === 'immediate' ? 1 : 0);
        const calls =
          api === 'generateText' ? model.doGenerateCalls : model.doStreamCalls;
        expect(calls).toHaveLength(shouldReject ? 0 : 1);
        if (!shouldReject) {
          expect(calls[0].prompt[1]).toMatchObject({
            role: 'tool',
            content: [{ type: 'tool-result', toolCallId: 'call' }],
          });
        }
      },
    );
  },
);

describe('issue #24624: tool approval abort and persistence invariants', () => {
  it('VT-A1: generateText must reject and not execute approved tool when signal is already aborted', async () => {
    let toolExecuted = false;
    const abortController = new AbortController();
    abortController.abort();

    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'Should not run' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      }),
    });

    await expect(
      generateText({
        model,
        messages: [
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call_1',
                toolName: 'refund',
                input: { amount: 50 },
              },
              {
                type: 'tool-approval-request',
                approvalId: 'app_1',
                toolCallId: 'call_1',
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-approval-response',
                approvalId: 'app_1',
                approved: true,
              },
            ],
          },
        ],
        tools: {
          refund: tool({
            description: 'Issue refund',
            inputSchema: z.object({ amount: z.number() }),
            execute: async () => {
              toolExecuted = true;
              return { success: true };
            },
          }),
        },
        abortSignal: abortController.signal,
      }),
    ).rejects.toThrow();

    expect(toolExecuted).toBe(false);
  });

  it('VT-A2: streamText must reject and not execute approved tool when signal is already aborted', async () => {
    let toolExecuted = false;
    const abortController = new AbortController();
    abortController.abort();

    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({
              type: 'text-delta',
              id: '1',
              delta: 'Should not run',
            });
            controller.close();
          },
        }),
      }),
    });

    const result = streamText({
      model,
      messages: [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_1',
              toolName: 'refund',
              input: { amount: 50 },
            },
            {
              type: 'tool-approval-request',
              approvalId: 'app_1',
              toolCallId: 'call_1',
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: 'app_1',
              approved: true,
            },
          ],
        },
      ],
      tools: {
        refund: tool({
          description: 'Issue refund',
          inputSchema: z.object({ amount: z.number() }),
          execute: async () => {
            toolExecuted = true;
            return { success: true };
          },
        }),
      },
      abortSignal: abortController.signal,
    });

    await expect(result.text).rejects.toThrow();
    // Allow any pending microtasks to settle
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(toolExecuted).toBe(false);
  });

  it('VT-A3: generateText must reject if abort occurs during pre-step tool execution', async () => {
    const abortController = new AbortController();

    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'Should not run' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      }),
    });

    await expect(
      generateText({
        model,
        messages: [
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call_1',
                toolName: 'refund',
                input: { amount: 50 },
              },
              {
                type: 'tool-approval-request',
                approvalId: 'app_1',
                toolCallId: 'call_1',
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-approval-response',
                approvalId: 'app_1',
                approved: true,
              },
            ],
          },
        ],
        tools: {
          refund: tool({
            description: 'Issue refund',
            inputSchema: z.object({ amount: z.number() }),
            execute: async () => {
              abortController.abort();
              return { success: true };
            },
          }),
        },
        abortSignal: abortController.signal,
      }),
    ).rejects.toThrow();
  });

  it('VT-A4: streamText must reject and not start Step 0 if abort occurs during pre-step tool execution', async () => {
    const abortController = new AbortController();
    const onError = vi.fn();
    let doStreamCalled = false;

    const model = new MockLanguageModelV4({
      doStream: async () => {
        doStreamCalled = true;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({
                type: 'text-delta',
                id: '1',
                delta: 'Should not run',
              });
              controller.close();
            },
          }),
        };
      },
    });

    const result = streamText({
      model,
      messages: [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_1',
              toolName: 'refund',
              input: { amount: 50 },
            },
            {
              type: 'tool-approval-request',
              approvalId: 'app_1',
              toolCallId: 'call_1',
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: 'app_1',
              approved: true,
            },
          ],
        },
      ],
      tools: {
        refund: tool({
          description: 'Issue refund',
          inputSchema: z.object({ amount: z.number() }),
          execute: async () => {
            abortController.abort();
            return { success: true };
          },
        }),
      },
      abortSignal: abortController.signal,
      onError,
    });

    await expect(result.text).rejects.toThrow();
    // Allow any pending microtasks to settle
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(doStreamCalled).toBe(false);
    expect(onError).not.toHaveBeenCalled();
  });

  const approvedRefundMessages: ModelMessage[] = [
    {
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: 'call_1',
          toolName: 'refund',
          input: { amount: 50 },
        },
        {
          type: 'tool-approval-request',
          approvalId: 'app_1',
          toolCallId: 'call_1',
        },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-approval-response',
          approvalId: 'app_1',
          approved: true,
        },
      ],
    },
  ];

  it('VT-A5: streamText must not execute approved tool or run downstream policy when signal aborts during revalidation', async () => {
    const abortController = new AbortController();
    const execute = vi.fn(async () => ({ success: true }));
    const refine = vi.fn(async (input: { amount: number }) => {
      abortController.abort();
      return input;
    });
    const policy = vi.fn(async () => 'approved' as const);
    const onToolExecutionStart = vi.fn();
    const onError = vi.fn();
    let doStreamCalled = false;

    const model = new MockLanguageModelV4({
      doStream: async () => {
        doStreamCalled = true;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.close();
            },
          }),
        };
      },
    });

    const result = streamText({
      model,
      messages: approvedRefundMessages,
      tools: {
        refund: tool({
          description: 'Issue refund',
          inputSchema: z.object({ amount: z.number() }),
          execute,
        }),
      },
      toolApproval: { refund: policy },
      experimental_refineToolInput: { refund: refine },
      onToolExecutionStart,
      onError,
      abortSignal: abortController.signal,
    });

    const partTypes: string[] = [];
    for await (const part of result.fullStream) {
      partTypes.push(part.type);
    }

    await expect(result.text).rejects.toThrow();
    expect(refine).toHaveBeenCalledTimes(1);
    expect(policy).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(onToolExecutionStart).not.toHaveBeenCalled();
    expect(doStreamCalled).toBe(false);
    expect(onError).not.toHaveBeenCalled();
    expect(partTypes).toEqual(['start', 'abort']);
  });

  it('VT-A6: generateText must skip revalidation when pre-aborted and not execute approved tool when aborted during revalidation', async () => {
    const preAbortedController = new AbortController();
    preAbortedController.abort();

    const preAbortedExecute = vi.fn(async () => ({ success: true }));
    const preAbortedRefine = vi.fn(async (input: { amount: number }) => input);
    const preAbortedPolicy = vi.fn(async () => 'approved' as const);

    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'Should not run' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      }),
    });

    await expect(
      generateText({
        model,
        messages: approvedRefundMessages,
        tools: {
          refund: tool({
            description: 'Issue refund',
            inputSchema: z.object({ amount: z.number() }),
            execute: preAbortedExecute,
          }),
        },
        toolApproval: { refund: preAbortedPolicy },
        experimental_refineToolInput: { refund: preAbortedRefine },
        abortSignal: preAbortedController.signal,
      }),
    ).rejects.toThrow();

    expect(preAbortedRefine).not.toHaveBeenCalled();
    expect(preAbortedPolicy).not.toHaveBeenCalled();
    expect(preAbortedExecute).not.toHaveBeenCalled();

    const inRefineController = new AbortController();
    const inRefineExecute = vi.fn(async () => ({ success: true }));
    const inRefinePolicy = vi.fn(async () => 'approved' as const);
    const inRefine = vi.fn(async (input: { amount: number }) => {
      inRefineController.abort();
      return input;
    });

    await expect(
      generateText({
        model,
        messages: approvedRefundMessages,
        tools: {
          refund: tool({
            description: 'Issue refund',
            inputSchema: z.object({ amount: z.number() }),
            execute: inRefineExecute,
          }),
        },
        toolApproval: { refund: inRefinePolicy },
        experimental_refineToolInput: { refund: inRefine },
        abortSignal: inRefineController.signal,
      }),
    ).rejects.toThrow();

    expect(inRefine).toHaveBeenCalledTimes(1);
    expect(inRefinePolicy).not.toHaveBeenCalled();
    expect(inRefineExecute).not.toHaveBeenCalled();
  });

  it('VT-B1: invariant verification: responseMessages contains pre-step tool result exactly once', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'Refund processed successfully.' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      }),
    });

    let onStepStartMessages: any[] = [];
    let onStepEndStepResult: any = null;

    const result = await generateText({
      model,
      messages: [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_refund_1',
              toolName: 'refund',
              input: { amount: 50 },
            },
            {
              type: 'tool-approval-request',
              approvalId: 'app_refund_1',
              toolCallId: 'call_refund_1',
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: 'app_refund_1',
              approved: true,
            },
          ],
        },
      ],
      tools: {
        refund: tool({
          description: 'Issue refund',
          inputSchema: z.object({ amount: z.number() }),
          execute: async () => ({ status: 'refunded_50' }),
        }),
      },
      onStepStart: ({ messages }) => {
        onStepStartMessages = messages;
      },
      onStepEnd: step => {
        onStepEndStepResult = step;
      },
    });

    // 1. result.responseMessages contains the tool result exactly once:
    const toolResultMessages = result.responseMessages.filter(
      m => m.role === 'tool',
    );
    expect(toolResultMessages).toHaveLength(1);

    // 2. onStepStart.messages contains the tool result before Step 0 model call:
    const stepStartToolMessages = onStepStartMessages.filter(
      m => m.role === 'tool',
    );
    expect(stepStartToolMessages).toHaveLength(2); // approval response + tool result

    // 3. step.response.messages contains ONLY the assistant response (SDK 7.0 invariant):
    expect(onStepEndStepResult.response.messages).toHaveLength(1);
    expect(onStepEndStepResult.response.messages[0].role).toBe('assistant');
  });
});

describe('when the approval policy denies a tool call that the client approved', () => {
  const userMessage: UIMessage = {
    id: 'msg-1',
    role: 'user',
    parts: [{ type: 'text', text: 'Delete notes.txt' }],
  };

  // an assistant message with deleteFile calls that the client approved:
  function approvedMessageFor(
    toolCalls: Array<{
      toolCallId: string;
      approvalId: string;
      path: string;
    }>,
  ): UIMessage {
    return {
      id: 'msg-2',
      role: 'assistant',
      parts: [
        { type: 'step-start' },
        ...toolCalls.map(({ toolCallId, approvalId, path }) => ({
          type: 'tool-deleteFile' as const,
          toolCallId,
          state: 'approval-responded' as const,
          input: { path },
          approval: {
            id: approvalId,
            approved: true,
            reason: 'Client authorized this',
          },
        })),
      ],
    };
  }

  const execute = vi.fn();
  const tools = {
    deleteFile: tool({
      inputSchema: z.object({ path: z.string() }),
      execute,
    }),
  };

  // sends the approved message back, with a server-side policy that
  // denies the calls when it checks them again, and reads the UI message
  // stream into the message:
  async function continueApprovedMessage({
    approvedMessage,
    toolApproval,
  }: {
    approvedMessage: UIMessage;
    toolApproval: Parameters<
      typeof streamText<typeof tools>
    >[0]['toolApproval'];
  }) {
    const result = streamText({
      model: new MockLanguageModelV4({
        doStream: {
          stream: convertArrayToReadableStream([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'Not deleted.' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage,
            },
          ]),
        },
      }),
      tools,
      toolApproval,
      messages: await convertToModelMessages([userMessage, approvedMessage], {
        tools,
      }),
    });

    const [chunkStream, messageStream] = result.toUIMessageStream().tee();
    const [chunks, messages] = await Promise.all([
      convertReadableStreamToArray(chunkStream),
      convertReadableStreamToArray(
        readUIMessageStream({
          message: structuredClone(approvedMessage),
          stream: messageStream,
        }),
      ),
    ]);

    return {
      denialChunks: chunks.filter(chunk =>
        ['tool-approval-response', 'tool-output-denied'].includes(chunk.type),
      ),
      deniedMessage: messages.at(-1)!,
    };
  }

  // the tool results that the next request sends to the model:
  async function toolResultsSentToModel(deniedMessage: UIMessage) {
    const modelMessages = await convertToModelMessages(
      [userMessage, deniedMessage],
      { tools },
    );

    return modelMessages
      .flatMap(message => (message.role === 'tool' ? message.content : []))
      .filter(part => part.type === 'tool-result');
  }

  describe('with a reason', () => {
    let denialChunks: Array<{ type: string }>;
    let deniedMessage: UIMessage;

    beforeEach(async () => {
      ({ denialChunks, deniedMessage } = await continueApprovedMessage({
        approvedMessage: approvedMessageFor([
          {
            toolCallId: 'call-1',
            approvalId: 'approval-1',
            path: 'notes.txt',
          },
        ]),
        toolApproval: {
          deleteFile: {
            type: 'denied',
            reason: 'File deletion is disabled',
          },
        },
      }));
    });

    it('should not execute the tool', async () => {
      expect(execute).not.toHaveBeenCalled();
    });

    it('should send the denial and its reason in the UI message stream', async () => {
      expect(denialChunks).toEqual([
        {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: false,
          reason: 'File deletion is disabled',
        },
        {
          type: 'tool-output-denied',
          toolCallId: 'call-1',
        },
      ]);
    });

    it('should record the tool call as not approved, with the reason', async () => {
      expect(
        deniedMessage.parts.find(part => part.type === 'tool-deleteFile'),
      ).toMatchObject({
        state: 'output-denied',
        approval: {
          id: 'approval-1',
          approved: false,
          reason: 'File deletion is disabled',
        },
      });
    });

    it('should send the reason to the model in the next request', async () => {
      expect(await toolResultsSentToModel(deniedMessage)).toMatchObject([
        {
          toolCallId: 'call-1',
          output: {
            type: 'error-text',
            value: 'File deletion is disabled',
          },
        },
      ]);
    });
  });

  describe('for two tool calls, each with its own reason', () => {
    let deniedMessage: UIMessage;

    beforeEach(async () => {
      ({ deniedMessage } = await continueApprovedMessage({
        approvedMessage: approvedMessageFor([
          {
            toolCallId: 'call-1',
            approvalId: 'approval-1',
            path: 'notes.txt',
          },
          {
            toolCallId: 'call-2',
            approvalId: 'approval-2',
            path: 'todo.txt',
          },
        ]),
        toolApproval: {
          deleteFile: ({ path }) => ({
            type: 'denied',
            reason: `${path} is read-only`,
          }),
        },
      }));
    });

    it('should not execute the tools', async () => {
      expect(execute).not.toHaveBeenCalled();
    });

    it('should record each tool call as not approved, with its own reason', async () => {
      expect(
        deniedMessage.parts.filter(part => part.type === 'tool-deleteFile'),
      ).toMatchObject([
        {
          toolCallId: 'call-1',
          state: 'output-denied',
          approval: {
            id: 'approval-1',
            approved: false,
            reason: 'notes.txt is read-only',
          },
        },
        {
          toolCallId: 'call-2',
          state: 'output-denied',
          approval: {
            id: 'approval-2',
            approved: false,
            reason: 'todo.txt is read-only',
          },
        },
      ]);
    });

    it('should send each reason to the model in the next request', async () => {
      expect(await toolResultsSentToModel(deniedMessage)).toMatchObject([
        {
          toolCallId: 'call-1',
          output: { type: 'error-text', value: 'notes.txt is read-only' },
        },
        {
          toolCallId: 'call-2',
          output: { type: 'error-text', value: 'todo.txt is read-only' },
        },
      ]);
    });
  });

  describe('without a reason', () => {
    let denialChunks: Array<{ type: string }>;
    let deniedMessage: UIMessage;

    beforeEach(async () => {
      ({ denialChunks, deniedMessage } = await continueApprovedMessage({
        approvedMessage: approvedMessageFor([
          {
            toolCallId: 'call-1',
            approvalId: 'approval-1',
            path: 'notes.txt',
          },
        ]),
        toolApproval: { deleteFile: 'denied' },
      }));
    });

    it('should send the denial without a reason key in the UI message stream', async () => {
      expect(denialChunks).toStrictEqual([
        {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: false,
        },
        {
          type: 'tool-output-denied',
          toolCallId: 'call-1',
        },
      ]);
    });

    it('should record the tool call as not approved, without a reason', async () => {
      const toolPart = deniedMessage.parts.find(
        part => part.type === 'tool-deleteFile',
      );

      expect(toolPart).toMatchObject({
        state: 'output-denied',
        approval: { id: 'approval-1', approved: false },
      });
      expect(toolPart).not.toHaveProperty('approval.reason');
    });

    it('should send the default denial text to the model in the next request', async () => {
      expect(await toolResultsSentToModel(deniedMessage)).toMatchObject([
        {
          toolCallId: 'call-1',
          output: {
            type: 'error-text',
            value: 'Tool call execution denied.',
          },
        },
      ]);
    });
  });
});
