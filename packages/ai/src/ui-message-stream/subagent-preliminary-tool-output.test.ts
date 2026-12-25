import type {
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import { tool } from '@ai-sdk/provider-utils';
import {
  convertArrayToReadableStream,
  convertReadableStreamToArray,
  convertResponseStreamToArray,
} from '@ai-sdk/provider-utils/test';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v4';
import { isStepCount } from '../generate-text/stop-condition';
import { streamText } from '../generate-text/stream-text';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import type { UIMessage } from '../ui/ui-messages';
import { createUIMessageStreamResponse } from './create-ui-message-stream-response';
import { readUIMessageStream } from './read-ui-message-stream';
import { toUIMessageStream } from './to-ui-message-stream';
import type { UIMessageChunk } from './ui-message-chunks';

// Covers the documented subagent pattern: an `async *execute` tool that yields
// every `readUIMessageStream` message as a preliminary tool output
// (content/docs/03-agents/06-subagents.mdx, vercel/ai#25838).

const usage: LanguageModelV4Usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

const finish = (unified: 'stop' | 'tool-calls'): LanguageModelV4StreamPart => ({
  type: 'finish',
  finishReason: { unified, raw: unified },
  usage,
});

// One subagent model step: reasoning, text, and a `lookup` tool call on every
// step except the last.
function subagentStep(task: string, step: number, isLastStep: boolean) {
  const parts: LanguageModelV4StreamPart[] = [
    { type: 'stream-start', warnings: [] },
    { type: 'reasoning-start', id: `r${step}` },
    { type: 'reasoning-delta', id: `r${step}`, delta: `${task} reasons ` },
    { type: 'reasoning-delta', id: `r${step}`, delta: `about ${step}. ` },
    { type: 'reasoning-end', id: `r${step}` },
    { type: 'text-start', id: `t${step}` },
    { type: 'text-delta', id: `t${step}`, delta: `${task} answers ` },
    { type: 'text-delta', id: `t${step}`, delta: `${step}. ` },
    { type: 'text-end', id: `t${step}` },
  ];
  if (isLastStep) {
    parts.push(finish('stop'));
  } else {
    parts.push(
      {
        type: 'tool-call',
        toolCallId: `${task}-lookup-${step}`,
        toolName: 'lookup',
        input: JSON.stringify({ step }),
      },
      finish('tool-calls'),
    );
  }
  return parts;
}

const expected = (task: string, steps: number) => {
  const indices = Array.from({ length: steps }, (_, step) => step);
  return {
    reasoning: indices.map(s => `${task} reasons about ${s}. `).join(''),
    text: indices.map(s => `${task} answers ${s}. `).join(''),
  };
};

function createDelegateTool({
  steps,
  finished,
  failAtStep,
  onStall,
}: {
  steps: number;
  finished?: Set<string>;
  failAtStep?: number;
  onStall?: (modelAbortSignal: AbortSignal | undefined) => void;
}) {
  return tool({
    inputSchema: z.object({ task: z.string() }),
    async *execute({ task }, { abortSignal, toolCallId }) {
      let step = 0;
      const model = new MockLanguageModelV4({
        doStream: async ({ abortSignal: callSignal }) => {
          const parts = subagentStep(task, step, step === steps - 1);
          if (step++ === failAtStep) {
            parts.splice(-1, 1, { type: 'error', error: new Error('failed') });
          }
          if (onStall) {
            // a model call that stalls after its first reasoning delta and
            // only ends when its abort signal fires
            return {
              stream: new ReadableStream<LanguageModelV4StreamPart>({
                start(controller) {
                  parts.slice(0, 3).forEach(part => controller.enqueue(part));
                  callSignal?.addEventListener('abort', () =>
                    controller.error(callSignal.reason),
                  );
                },
                pull() {
                  onStall(callSignal);
                  return new Promise<void>(() => {});
                },
              }),
            };
          }
          return { stream: convertArrayToReadableStream(parts) };
        },
      });

      try {
        const result = streamText({
          model,
          prompt: task,
          abortSignal,
          stopWhen: isStepCount(steps),
          tools: {
            lookup: tool({
              inputSchema: z.object({ step: z.number() }),
              execute: async ({ step }) => ({ step, found: true }),
            }),
          },
        });

        for await (const message of readUIMessageStream({
          stream: toUIMessageStream({ stream: result.stream }),
          terminateOnError: failAtStep != null,
        })) {
          yield message;
        }
      } finally {
        finished?.add(toolCallId);
      }
    },
  });
}

function streamParent({
  tasks = ['alpha'],
  abortSignal,
  ...delegateOptions
}: Parameters<typeof createDelegateTool>[0] & {
  tasks?: string[];
  abortSignal?: AbortSignal;
}) {
  return streamText({
    model: new MockLanguageModelV4({
      doStream: [
        {
          stream: convertArrayToReadableStream<LanguageModelV4StreamPart>([
            { type: 'stream-start', warnings: [] },
            ...tasks.map(
              (task, i): LanguageModelV4StreamPart => ({
                type: 'tool-call',
                toolCallId: `delegate-${i}`,
                toolName: 'delegate',
                input: JSON.stringify({ task }),
              }),
            ),
            finish('tool-calls'),
          ]),
        },
        {
          stream: convertArrayToReadableStream<LanguageModelV4StreamPart>([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: 'p' },
            { type: 'text-delta', id: 'p', delta: 'done' },
            { type: 'text-end', id: 'p' },
            finish('stop'),
          ]),
        },
      ],
    }),
    prompt: 'parent',
    abortSignal,
    stopWhen: isStepCount(2),
    tools: { delegate: createDelegateTool(delegateOptions) },
  });
}

function toolOutputs(chunks: UIMessageChunk[], toolCallId: string) {
  const outputs = chunks.filter(
    (
      chunk,
    ): chunk is Extract<UIMessageChunk, { type: 'tool-output-available' }> =>
      chunk.type === 'tool-output-available' && chunk.toolCallId === toolCallId,
  );
  return {
    preliminary: outputs
      .filter(chunk => chunk.preliminary === true)
      .map(chunk => chunk.output as UIMessage),
    final: outputs.find(chunk => chunk.preliminary !== true)?.output as
      | UIMessage
      | undefined,
  };
}

const joined = (message: UIMessage, type: 'text' | 'reasoning') =>
  message.parts
    .filter(part => part.type === type)
    .map(part => (part as { text: string }).text)
    .join('');

describe('subagent preliminary tool outputs', () => {
  it('ends with the complete subagent message across reasoning, text, and tool steps', async () => {
    const chunks = await convertReadableStreamToArray(
      streamParent({ steps: 3 }).toUIMessageStream(),
    );
    const { preliminary, final } = toolOutputs(chunks, 'delegate-0');

    expect(joined(final!, 'reasoning')).toBe(expected('alpha', 3).reasoning);
    expect(joined(final!, 'text')).toBe(expected('alpha', 3).text);
    expect(
      final!.parts.filter(part => part.type === 'step-start'),
    ).toHaveLength(3);
    expect(
      final!.parts.filter(part => part.type === 'tool-lookup'),
    ).toMatchObject([
      { state: 'output-available', output: { step: 0, found: true } },
      { state: 'output-available', output: { step: 1, found: true } },
    ]);

    // the final output is the last message the subagent yielded
    expect(final).toEqual(preliminary.at(-1));
    expect(chunks.at(-1)).toEqual({ type: 'finish', finishReason: 'stop' });
  });

  it('sends each preliminary output as the complete subagent message so far', async () => {
    const chunks = await convertReadableStreamToArray(
      streamParent({ steps: 2 }).toUIMessageStream(),
    );
    const { preliminary, final } = toolOutputs(chunks, 'delegate-0');

    // Documented semantics: each output replaces the previous one, so every
    // output repeats what the subagent has produced so far instead of only
    // the newest delta.
    let previousLength = 0;
    for (const message of preliminary) {
      const reasoning = joined(message, 'reasoning');
      const text = joined(message, 'text');
      expect(joined(final!, 'reasoning').startsWith(reasoning)).toBe(true);
      expect(joined(final!, 'text').startsWith(text)).toBe(true);
      expect(reasoning.length + text.length).toBeGreaterThanOrEqual(
        previousLength,
      );
      previousLength = reasoning.length + text.length;
    }
    expect(previousLength).toBe(
      expected('alpha', 2).reasoning.length + expected('alpha', 2).text.length,
    );
  });

  it('keeps the outputs of independent subagents separate', async () => {
    const chunks = await convertReadableStreamToArray(
      streamParent({ tasks: ['alpha', 'beta'], steps: 2 }).toUIMessageStream(),
    );

    for (const [index, task] of ['alpha', 'beta'].entries()) {
      const other = task === 'alpha' ? 'beta' : 'alpha';
      const { preliminary, final } = toolOutputs(chunks, `delegate-${index}`);

      expect(preliminary.length).toBeGreaterThan(0);
      for (const message of preliminary) {
        expect(JSON.stringify(message)).not.toContain(other);
      }
      expect(joined(final!, 'reasoning')).toBe(expected(task, 2).reasoning);
      expect(joined(final!, 'text')).toBe(expected(task, 2).text);
    }
  });

  it('sends the same SSE frames to consumeSseStream as to the response body', async () => {
    let replay: Promise<string[]> | undefined;
    const response = createUIMessageStreamResponse({
      stream: streamParent({
        tasks: ['alpha', 'beta'],
        steps: 2,
      }).toUIMessageStream(),
      consumeSseStream: ({ stream }) => {
        replay = convertReadableStreamToArray(stream);
      },
    });

    const body = (await convertResponseStreamToArray(response)).join('');

    expect((await replay!).join('')).toBe(body);
    expect(body).toContain('"preliminary":true');
    expect(body.endsWith('data: [DONE]\n\n')).toBe(true);
  });

  it('reports a subagent error after its preliminary outputs and continues the parent stream', async () => {
    const finished = new Set<string>();
    const chunks = await convertReadableStreamToArray(
      streamParent({ steps: 2, failAtStep: 1, finished }).toUIMessageStream(),
    );
    const { preliminary, final } = toolOutputs(chunks, 'delegate-0');

    expect(preliminary.length).toBeGreaterThan(0);
    expect(final).toBeUndefined();
    expect(finished).toContain('delegate-0');

    const errorIndex = chunks.findIndex(
      chunk => chunk.type === 'tool-output-error',
    );
    expect(chunks[errorIndex]).toMatchObject({
      type: 'tool-output-error',
      toolCallId: 'delegate-0',
      errorText: expect.any(String),
    });
    expect(
      chunks.findLastIndex(
        chunk =>
          chunk.type === 'tool-output-available' && chunk.preliminary === true,
      ),
    ).toBeLessThan(errorIndex);
    expect(chunks.at(-1)).toEqual({ type: 'finish', finishReason: 'stop' });
  });

  it('stops the subagent when the parent stream is aborted', async () => {
    const finished = new Set<string>();
    const abortController = new AbortController();
    let modelAbortSignal: AbortSignal | undefined;
    const chunks = await convertReadableStreamToArray(
      streamParent({
        steps: 1,
        finished,
        abortSignal: abortController.signal,
        // abort while the subagent waits on its model mid-stream
        onStall: signal => {
          modelAbortSignal = signal;
          abortController.abort();
        },
      }).toUIMessageStream(),
    );

    // the abort reaches the subagent model call
    expect(modelAbortSignal?.aborted).toBe(true);
    // the tool generator is finalized after the aborted parent stream closes
    await vi.waitFor(() => expect(finished).toContain('delegate-0'));
    expect(toolOutputs(chunks, 'delegate-0').final).toBeUndefined();
    expect(chunks.at(-1)?.type).toBe('abort');
  });
});
