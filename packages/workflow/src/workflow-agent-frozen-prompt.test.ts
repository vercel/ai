import type {
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import { tool, type ModelMessage } from 'ai';
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod/v4';
import { WorkflowAgent } from './workflow-agent.js';

const usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function isDeeplyUnfrozen(value: unknown): boolean {
  return (
    value === null ||
    typeof value !== 'object' ||
    (!Object.isFrozen(value) && Object.values(value).every(isDeeplyUnfrozen))
  );
}

/** Calls a tool in its first response and answers in its second. */
function toolThenTextModel(onPrompt: (prompt: LanguageModelV4Prompt) => void) {
  let call = 0;
  const finish = {
    type: 'finish' as const,
    finishReason: { unified: 'stop' as const, raw: undefined },
    usage,
  };
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      onPrompt(prompt);
      return {
        stream: convertArrayToReadableStream<LanguageModelV4StreamPart>(
          call++ === 0
            ? [
                { type: 'stream-start' as const, warnings: [] },
                {
                  type: 'tool-call' as const,
                  toolCallId: 'call-1',
                  toolName: 'lookup',
                  input: '{}',
                },
                finish,
              ]
            : [
                { type: 'stream-start' as const, warnings: [] },
                { type: 'text-start' as const, id: '0' },
                { type: 'text-delta' as const, id: '0', delta: 'Done.' },
                { type: 'text-end' as const, id: '0' },
                finish,
              ],
        ),
      };
    },
  });
}

describe('WorkflowAgent with a frozen prompt for its model steps', () => {
  it('gives the model, the callbacks and the caller values they can change', async () => {
    const seen: Record<string, unknown[]> = {
      model: [],
      prepareStep: [],
      onStepStart: [],
      tool: [],
    };
    const agent = new WorkflowAgent({
      model: toolThenTextModel(prompt => {
        seen.model.push(prompt);
        // As a provider or a middleware may do to the prompt it is given.
        prompt.push({ role: 'user', content: [{ type: 'text', text: 'x' }] });
        prompt[0].providerOptions = { test: { changed: true } };
      }),
      tools: {
        lookup: tool({
          inputSchema: z.object({}),
          execute: async (_input, { messages }) => {
            seen.tool.push(messages);
            return 'found';
          },
        }),
      },
      prepareStep: ({ messages }) => {
        seen.prepareStep.push(messages);
        return {};
      },
      experimental_onStepStart: ({ messages }) => {
        seen.onStepStart.push(messages);
      },
    });

    const result = await agent.stream({
      messages: [{ role: 'user', content: 'Look it up.' }],
    });

    expect(seen.model).toHaveLength(2);
    for (const values of Object.values(seen)) {
      expect(values.length).toBeGreaterThan(0);
      expect(values.every(isDeeplyUnfrozen)).toBe(true);
    }
    expect(isDeeplyUnfrozen(result.messages)).toBe(true);
    // What the model did to its prompt stays in the model step.
    expect(
      result.messages.map((message: ModelMessage) => message.role),
    ).toEqual(['user', 'assistant', 'tool', 'assistant']);
    expect(result.messages[0].providerOptions).toBeUndefined();
  });
});
