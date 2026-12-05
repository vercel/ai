import type {
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import { tool } from '@ai-sdk/provider-utils';
import { convertArrayToReadableStream } from '@ai-sdk/provider-utils/test';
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

// Covers the documented subagent pattern (an `async *execute` tool that yields
// every `readUIMessageStream` snapshot as a preliminary tool output), see
// https://github.com/vercel/ai/issues/25838.

const usage: LanguageModelV4Usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

const encoder = new TextEncoder();
const byteLength = (value: string) => encoder.encode(value).byteLength;

// fixed-width deltas keep every byte count deterministic
const delta = (prefix: string, index: number) =>
  `${prefix}${String(index).padStart(6, '0')} `;

function createSubagentParts({
  chunks,
  steps,
  step,
  label,
}: {
  chunks: number;
  steps: number;
  step: number;
  label: string;
}): LanguageModelV4StreamPart[] {
  const perStep = Math.floor(chunks / steps);
  const reasoningCount = Math.floor(perStep / 2);
  const parts: LanguageModelV4StreamPart[] = [
    { type: 'stream-start', warnings: [] },
    { type: 'reasoning-start', id: `r${step}` },
  ];
  for (let i = 0; i < reasoningCount; i++) {
    parts.push({
      type: 'reasoning-delta',
      id: `r${step}`,
      delta: delta(`${label}-r`, step * perStep + i),
    });
  }
  parts.push({ type: 'reasoning-end', id: `r${step}` });
  parts.push({ type: 'text-start', id: `t${step}` });
  for (let i = reasoningCount; i < perStep; i++) {
    parts.push({
      type: 'text-delta',
      id: `t${step}`,
      delta: delta(`${label}-t`, step * perStep + i),
    });
  }
  parts.push({ type: 'text-end', id: `t${step}` });

  if (step < steps - 1) {
    parts.push({
      type: 'tool-call',
      toolCallId: `${label}-lookup-${step}`,
      toolName: 'lookup',
      input: JSON.stringify({ step }),
    });
  }

  parts.push({
    type: 'finish',
    finishReason:
      step < steps - 1
        ? { unified: 'tool-calls', raw: 'tool_calls' }
        : { unified: 'stop', raw: 'stop' },
    usage,
  });

  return parts;
}

function expectedSubagentContent({
  chunks,
  steps,
  label,
}: {
  chunks: number;
  steps: number;
  label: string;
}) {
  let reasoning = '';
  let text = '';
  for (let step = 0; step < steps; step++) {
    for (const part of createSubagentParts({ chunks, steps, step, label })) {
      if (part.type === 'reasoning-delta') reasoning += part.delta;
      if (part.type === 'text-delta') text += part.delta;
    }
  }
  return { reasoning, text };
}

type SubagentRun = {
  snapshots: UIMessage[];
  finished: boolean;
};

function createDelegateTool({
  chunks,
  steps,
  runs,
  terminateOnError = false,
  failAfterStep,
  hangAfterChunks,
}: {
  chunks: number;
  steps: number;
  runs: Record<string, SubagentRun>;
  terminateOnError?: boolean;
  failAfterStep?: number;
  hangAfterChunks?: number;
}) {
  return tool({
    inputSchema: z.object({ task: z.string() }),
    async *execute({ task }, { abortSignal, toolCallId }) {
      const run: SubagentRun = { snapshots: [], finished: false };
      runs[toolCallId] = run;

      let step = 0;
      const model = new MockLanguageModelV4({
        doStream: async ({ abortSignal: modelAbortSignal }) => {
          const currentStep = step++;
          let parts = createSubagentParts({
            chunks,
            steps,
            step: currentStep,
            label: task,
          });

          if (failAfterStep === currentStep) {
            parts = [
              ...parts.slice(0, -1),
              { type: 'error', error: new Error(`${task} failed`) },
            ];
          }

          if (hangAfterChunks != null) {
            // simulate a long-running model call that only ends when aborted
            return {
              stream: new ReadableStream({
                start(controller) {
                  for (const part of parts.slice(0, hangAfterChunks)) {
                    controller.enqueue(part);
                  }
                  modelAbortSignal?.addEventListener('abort', () =>
                    controller.error(modelAbortSignal.reason),
                  );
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
          terminateOnError,
        })) {
          run.snapshots.push(message);
          yield message;
        }
      } finally {
        run.finished = true;
      }
    },
  });
}

function createParentModel({ subagents }: { subagents: number }) {
  let step = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const currentStep = step++;
      const parts: LanguageModelV4StreamPart[] = [
        { type: 'stream-start', warnings: [] },
      ];

      if (currentStep === 0) {
        for (let i = 0; i < subagents; i++) {
          parts.push({
            type: 'tool-call',
            toolCallId: `delegate-${i}`,
            toolName: 'delegate',
            input: JSON.stringify({ task: `task${i}` }),
          });
        }
        parts.push({
          type: 'finish',
          finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
          usage,
        });
      } else {
        parts.push(
          { type: 'text-start', id: 'parent-text' },
          { type: 'text-delta', id: 'parent-text', delta: 'done' },
          { type: 'text-end', id: 'parent-text' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage,
          },
        );
      }

      return { stream: convertArrayToReadableStream(parts) };
    },
  });
}

async function readText(stream: ReadableStream<string | Uint8Array>) {
  const decoder = new TextDecoder();
  let text = '';
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text +=
      typeof value === 'string'
        ? value
        : decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

function parseSseFrames(body: string) {
  return body
    .split('\n\n')
    .filter(frame => frame.startsWith('data: ') && frame !== 'data: [DONE]')
    .map(frame => ({
      chunk: JSON.parse(frame.slice('data: '.length)) as UIMessageChunk,
      bytes: byteLength(`${frame}\n\n`),
    }));
}

async function runParent({
  chunks,
  steps = 4,
  subagents = 1,
  ...delegateOptions
}: {
  chunks: number;
  steps?: number;
  subagents?: number;
  terminateOnError?: boolean;
  failAfterStep?: number;
}) {
  const runs: Record<string, SubagentRun> = {};
  let replay: Promise<string> | undefined;

  const result = streamText({
    model: createParentModel({ subagents }),
    prompt: 'parent',
    stopWhen: isStepCount(2),
    tools: {
      delegate: createDelegateTool({ chunks, steps, runs, ...delegateOptions }),
    },
  });

  const response = createUIMessageStreamResponse({
    stream: result.toUIMessageStream(),
    consumeSseStream: ({ stream }) => {
      replay = readText(stream);
    },
  });

  const body = await readText(response.body!);
  const replayBody = await replay!;
  const frames = parseSseFrames(body);

  const toolOutputs = (toolCallId: string) =>
    frames.filter(
      (
        frame,
      ): frame is typeof frame & {
        chunk: Extract<UIMessageChunk, { type: 'tool-output-available' }>;
      } =>
        frame.chunk.type === 'tool-output-available' &&
        frame.chunk.toolCallId === toolCallId,
    );

  return {
    runs,
    body,
    replayBody,
    frames,
    preliminaryOutputs: (toolCallId: string) =>
      toolOutputs(toolCallId).filter(frame => frame.chunk.preliminary === true),
    finalOutput: (toolCallId: string) =>
      toolOutputs(toolCallId).find(frame => frame.chunk.preliminary !== true)
        ?.chunk.output as UIMessage | undefined,
    preliminaryBytes: frames
      .filter(
        frame =>
          frame.chunk.type === 'tool-output-available' &&
          frame.chunk.preliminary === true,
      )
      .reduce((sum, frame) => sum + frame.bytes, 0),
  };
}

function partsOfType<TYPE extends UIMessage['parts'][number]['type']>(
  message: UIMessage,
  type: TYPE,
) {
  return message.parts.filter(
    (part): part is Extract<UIMessage['parts'][number], { type: TYPE }> =>
      part.type === type,
  );
}

describe('subagent preliminary tool outputs', () => {
  describe('stream integrity', () => {
    it('streams reasoning, text, and tool steps and ends with the complete subagent message', async () => {
      const chunks = 40;
      const steps = 4;
      const { runs, frames, preliminaryOutputs, finalOutput } = await runParent(
        { chunks, steps },
      );

      expect(preliminaryOutputs('delegate-0').length).toBeGreaterThan(0);

      const final = finalOutput('delegate-0')!;
      const expected = expectedSubagentContent({
        chunks,
        steps,
        label: 'task0',
      });

      expect(
        partsOfType(final, 'reasoning')
          .map(part => part.text)
          .join(''),
      ).toBe(expected.reasoning);
      expect(
        partsOfType(final, 'text')
          .map(part => part.text)
          .join(''),
      ).toBe(expected.text);
      expect(partsOfType(final, 'step-start')).toHaveLength(steps);
      expect(
        final.parts
          .filter(part => part.type === 'tool-lookup')
          .map(part => ({
            state: (part as { state: string }).state,
            output: (part as { output?: unknown }).output,
          })),
      ).toEqual([
        { state: 'output-available', output: { step: 0, found: true } },
        { state: 'output-available', output: { step: 1, found: true } },
        { state: 'output-available', output: { step: 2, found: true } },
      ]);

      // the final tool output is the last snapshot the subagent produced
      expect(final).toEqual(runs['delegate-0'].snapshots.at(-1));
      expect(runs['delegate-0'].finished).toBe(true);

      // the parent continues after the subagent and completes
      expect(frames.at(-1)?.chunk).toEqual({
        type: 'finish',
        finishReason: 'stop',
      });
    });

    it('keeps the outputs of independent subagents separate', async () => {
      const chunks = 40;
      const steps = 2;
      const { preliminaryOutputs, finalOutput } = await runParent({
        chunks,
        steps,
        subagents: 2,
      });

      for (const [index, label] of ['task0', 'task1'].entries()) {
        const toolCallId = `delegate-${index}`;
        const otherLabel = label === 'task0' ? 'task1' : 'task0';
        const expected = expectedSubagentContent({ chunks, steps, label });

        expect(preliminaryOutputs(toolCallId).length).toBeGreaterThan(0);
        for (const frame of preliminaryOutputs(toolCallId)) {
          expect(JSON.stringify(frame.chunk.output)).not.toContain(otherLabel);
        }

        const final = finalOutput(toolCallId)!;
        expect(
          partsOfType(final, 'text')
            .map(part => part.text)
            .join(''),
        ).toBe(expected.text);
        expect(
          partsOfType(final, 'reasoning')
            .map(part => part.text)
            .join(''),
        ).toBe(expected.reasoning);
      }
    });

    it('sends the same SSE frames to consumeSseStream as to the response body', async () => {
      const { body, replayBody } = await runParent({
        chunks: 40,
        subagents: 2,
      });

      expect(replayBody).toBe(body);
      expect(body.endsWith('data: [DONE]\n\n')).toBe(true);
    });

    it('reports a subagent error after its preliminary outputs and continues the parent stream', async () => {
      const { runs, frames, preliminaryOutputs, finalOutput } = await runParent(
        {
          chunks: 40,
          steps: 2,
          terminateOnError: true,
          failAfterStep: 1,
        },
      );

      expect(preliminaryOutputs('delegate-0').length).toBeGreaterThan(0);
      expect(finalOutput('delegate-0')).toBeUndefined();
      expect(runs['delegate-0'].finished).toBe(true);

      const errorIndex = frames.findIndex(
        frame => frame.chunk.type === 'tool-output-error',
      );
      expect(frames[errorIndex].chunk).toMatchObject({
        type: 'tool-output-error',
        toolCallId: 'delegate-0',
        errorText: expect.any(String),
      });

      const lastPreliminaryIndex = frames.findLastIndex(
        frame =>
          frame.chunk.type === 'tool-output-available' &&
          frame.chunk.preliminary === true,
      );
      expect(lastPreliminaryIndex).toBeLessThan(errorIndex);
      expect(frames.at(-1)?.chunk).toEqual({
        type: 'finish',
        finishReason: 'stop',
      });
    });

    it('stops the subagent when the parent stream is aborted', async () => {
      const runs: Record<string, SubagentRun> = {};
      const abortController = new AbortController();

      const result = streamText({
        model: createParentModel({ subagents: 1 }),
        prompt: 'parent',
        abortSignal: abortController.signal,
        stopWhen: isStepCount(2),
        tools: {
          delegate: createDelegateTool({
            chunks: 40,
            steps: 1,
            runs,
            hangAfterChunks: 8,
          }),
        },
      });

      const chunks: UIMessageChunk[] = [];
      for await (const chunk of result.toUIMessageStream()) {
        chunks.push(chunk);
        if (
          chunk.type === 'tool-output-available' &&
          chunk.preliminary === true &&
          !abortController.signal.aborted
        ) {
          const hasStreamedContent = (chunk.output as UIMessage).parts.some(
            part => part.type === 'reasoning' && part.text.length > 0,
          );
          if (hasStreamedContent) {
            abortController.abort();
          }
        }
      }

      expect(abortController.signal.aborted).toBe(true);
      // the tool generator is finalized after the aborted parent stream closes
      await vi.waitFor(() => expect(runs['delegate-0'].finished).toBe(true));
      expect(
        chunks.some(
          chunk =>
            chunk.type === 'tool-output-available' &&
            chunk.preliminary !== true,
        ),
      ).toBe(false);
      expect(chunks.at(-1)?.type).toBe('abort');
    });
  });

  describe('payload growth', () => {
    // Known issue https://github.com/vercel/ai/issues/25838: every preliminary
    // output repeats the complete accumulated subagent message, so the bytes
    // sent over SSE (and retained by any replay buffer fed by
    // consumeSseStream) grow quadratically with the subagent stream length.
    // `it.fails` keeps CI green while the issue is open; switch it to `it`
    // once the default subagent pattern streams in linear space.
    it.fails('grows preliminary output bytes linearly with the subagent stream length', async () => {
      const short = await runParent({ chunks: 800 });
      const long = await runParent({ chunks: 1600 });

      // doubling the subagent stream should at most roughly double the
      // payload (linear growth), not quadruple it (quadratic growth)
      expect(long.preliminaryBytes).toBeLessThanOrEqual(
        2.5 * short.preliminaryBytes,
      );
      expect(byteLength(long.replayBody)).toBeLessThanOrEqual(
        2.5 * byteLength(short.replayBody),
      );
    });
  });
});
