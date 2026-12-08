import { tool } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { z } from 'zod/v4';
import { ToolLoopAgent } from '../agent/tool-loop-agent';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import { splitMessages } from './group-message-exchanges';
import { mapToolResults } from './map-tool-results';
import { createSummaryMessage, extractSummary } from './summary-message';
import { tokenUsage } from './token-usage';
import { validateModelMessages } from './validate-model-messages';

describe('compaction helpers with ToolLoopAgent + prepareStep', () => {
  it('aggregates real provider usage, trims tool results, splits safely, folds summaries, and validates before each step', async () => {
    let callCount = 0;
    const promptsSeen: Array<unknown> = [];

    const model = new MockLanguageModelV4({
      provider: 'anthropic.messages',
      doGenerate: async options => {
        promptsSeen.push(options.prompt);
        callCount++;

        if (callCount === 1) {
          return {
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'readFile',
                input: JSON.stringify({ path: 'a.ts' }),
              },
            ],
            finishReason: { unified: 'tool-calls', raw: 'tool_use' },
            usage: {
              inputTokens: {
                total: 1000,
                noCache: 1000,
                cacheRead: 0,
                cacheWrite: 0,
              },
              outputTokens: { total: 50, text: 50, reasoning: 0 },
            },
            warnings: [],
          };
        }

        if (callCount === 2) {
          return {
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call-2',
                toolName: 'readFile',
                input: JSON.stringify({ path: 'b.ts' }),
              },
            ],
            finishReason: { unified: 'tool-calls', raw: 'tool_use' },
            usage: {
              inputTokens: {
                total: 120_000,
                noCache: 120_000,
                cacheRead: 0,
                cacheWrite: 0,
              },
              outputTokens: { total: 50, text: 50, reasoning: 0 },
            },
            warnings: [],
          };
        }

        return {
          content: [{ type: 'text', text: 'Audit complete.' }],
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage: {
            inputTokens: {
              total: 4000,
              noCache: 4000,
              cacheRead: 0,
              cacheWrite: 0,
            },
            outputTokens: { total: 20, text: 20, reasoning: 0 },
          },
          warnings: [],
        };
      },
    });

    const usage = tokenUsage();

    const agent = new ToolLoopAgent({
      model,
      tools: {
        readFile: tool({
          inputSchema: z.object({ path: z.string() }),
          execute: async ({ path }) => `${path}:${'x'.repeat(200)}`,
        }),
      },
      onStepEnd: usage.onStepEnd,
      prepareStep: ({ messages, model }) => {
        const trimmed = mapToolResults(
          messages,
          ({ output, exchangesFromEnd }) =>
            exchangesFromEnd > 0 &&
            output.type === 'text' &&
            output.value.length > 40
              ? {
                  type: 'text',
                  value: `${output.value.slice(0, 20)}...[truncated]`,
                }
              : undefined,
        );

        if ((usage.last?.inputTokens ?? 0) < 100_000) {
          return { messages: trimmed };
        }

        const { system, custom, older, recent } = splitMessages({
          messages: trimmed,
          keepRecentExchanges: 1,
          keepCurrentTurn: false,
        });
        if (older.length === 0) return { messages: trimmed };

        const { summary: previousSummary, messages: toSummarize } =
          extractSummary(older);

        const nextSummary = createSummaryMessage(
          `Summary of ${toSummarize.length} messages${previousSummary ? ' (updated)' : ''}`,
        );

        const next = [...system, ...custom, nextSummary, ...recent];
        const checked = validateModelMessages({
          messages: next,
          previousMessages: messages,
          model,
        });
        expect(checked.valid).toBe(true);
        if (!checked.valid) {
          throw new Error(checked.issues.map(i => i.message).join('; '));
        }

        return { messages: checked.messages };
      },
    });

    const result = await agent.generate({ prompt: 'Audit a.ts and b.ts' });

    expect(result.text).toBe('Audit complete.');
    expect(callCount).toBe(3);
    expect(usage.records).toHaveLength(3);
    expect(usage.totals).toEqual({
      inputTokens: 125_000,
      outputTokens: 120,
      totalTokens: 125_120,
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
    });

    const step3Prompt = promptsSeen[2] as Array<{
      role: string;
      content: unknown;
    }>;
    expect(step3Prompt.map(m => m.role)).toEqual(['user', 'assistant', 'tool']);
    expect(step3Prompt[0].content).toEqual([
      {
        type: 'text',
        text: 'Summary of 3 messages',
      },
    ]);
  });
});
