import { anthropic } from '@ai-sdk/anthropic';
import {
  ToolLoopAgent,
  createSummaryMessage,
  extractSummary,
  generateText,
  isStepCount,
  mapToolResults,
  splitMessages,
  tokenUsage,
  tool,
  validateModelMessages,
  type LanguageModel,
  type ModelMessage,
  type TokenUsage,
} from 'ai';
import { z } from 'zod/v4';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

const COMPACT_AFTER_INPUT_TOKENS = 2_000;
const MAX_OLD_TOOL_RESULT_CHARS = 250;

/**
 * Standalone compaction function over `ModelMessage[]`.
 *
 * Completely decoupled from `ToolLoopAgent`: call it inside `prepareStep`,
 * before a multi-turn chat request, or inside a custom harness loop.
 */
async function compactHistory(
  messages: readonly ModelMessage[],
  {
    summaryModel,
    usage,
  }: {
    summaryModel: LanguageModel;
    usage: TokenUsage;
  },
): Promise<ModelMessage[]> {
  // 1. Shorten oversized tool outputs in older exchanges without deleting the
  //    tool-call/tool-result pair.
  const trimmed = mapToolResults(messages, ({ output, exchangesFromEnd }) => {
    if (
      exchangesFromEnd > 0 &&
      output.type === 'text' &&
      output.value.length > MAX_OLD_TOOL_RESULT_CHARS
    ) {
      return {
        type: 'text',
        value: `${output.value.slice(0, MAX_OLD_TOOL_RESULT_CHARS)}\n...[truncated]`,
      };
    }
  });

  // 2. Check actual provider-reported input tokens from the previous step.
  if ((usage.last?.inputTokens ?? 0) < COMPACT_AFTER_INPUT_TOKENS) {
    return trimmed;
  }

  // 3. Split history into `older` vs `recent` along atomic exchange boundaries
  //    so we never tear apart a tool call from its tool result.
  const { system, custom, older, recent } = splitMessages({
    messages: trimmed,
    keepRecentExchanges: 1,
    keepCurrentTurn: false,
  });

  if (older.length === 0) {
    return trimmed;
  }

  // 4. Fold any previous summary in place instead of stacking summaries, and
  //    record the summary model call's actual token usage too.
  const { summary: previousSummary, messages: toSummarize } =
    extractSummary(older);

  const summaryResult = await generateText({
    model: summaryModel,
    instructions:
      'Summarize the conversation so far concisely. Preserve all report IDs, key metrics, and open tasks.',
    messages: [
      ...(previousSummary ? [previousSummary] : []),
      ...toSummarize,
      { role: 'user', content: 'Update the conversation summary.' },
    ],
  });
  usage.record(summaryResult.usage, { label: 'compaction' });

  const nextSummary = createSummaryMessage(summaryResult.text);
  const compacted = [...system, ...custom, nextSummary, ...recent];

  // 5. Validate tool-call/result pairing and pending calls before sending
  //    the rewritten history back to the model.
  const checked = validateModelMessages({
    messages: compacted,
    previousMessages: messages,
  });

  if (!checked.valid) {
    throw new Error(
      `Compacted history is invalid:\n${checked.issues.map(i => `- [${i.code}] ${i.message}`).join('\n')}`,
    );
  }

  return checked.messages;
}

const usage = tokenUsage();

const agent = new ToolLoopAgent({
  model: anthropic('claude-sonnet-5-5'),
  instructions:
    'You are an incident analyst. Read reports 1, 2, and 3 one by one, then give a concise final summary.',
  stopWhen: isStepCount(8),
  tools: {
    readReport: tool({
      description:
        'Read a verbose service incident report by number (1, 2, 3).',
      inputSchema: z.object({ reportId: z.number().int().min(1).max(3) }),
      execute: async ({ reportId }) => {
        const padding =
          `log_entry_${reportId}: latency_ms=420 status=503 region=iad1\n`.repeat(
            80,
          );
        return `Report #${reportId} — root cause: connection pool exhaustion in service-${reportId}.\n${padding}`;
      },
    }),
  },

  onStepEnd: usage.onStepEnd,
  prepareStep: async ({ messages, stepNumber }) => {
    const nextMessages = await compactHistory(messages, {
      summaryModel: anthropic('claude-haiku-4-5'),
      usage,
    });

    print(`Step ${stepNumber} context:`, {
      beforeMessages: messages.length,
      afterMessages: nextMessages.length,
      lastInputTokens: usage.last?.inputTokens ?? 0,
    });

    return { messages: nextMessages };
  },
  providerOptions: {
    anthropic: {
      disableParallelToolUse: true,
    },
  },
});

run(async () => {
  const result = await agent.generate({
    prompt:
      'Read incident reports 1, 2, and 3 one at a time, then summarize the root causes.',
  });

  print('Final answer:', result.text);
  print('Per-request token usage:', usage.records);
  print('Total token usage:', usage.totals);
});
