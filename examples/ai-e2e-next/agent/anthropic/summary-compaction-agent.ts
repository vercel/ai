import { anthropic } from '@ai-sdk/anthropic';
import {
  ToolLoopAgent,
  createSummaryMessage,
  extractSummary,
  generateText,
  isSummaryMessage,
  isStepCount,
  splitMessages,
  tokenUsage,
  tool,
  validateModelMessages,
  type InferUITools,
  type ModelMessage,
  type UIMessage,
  type UIMessageStreamWriter,
} from 'ai';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

// Low on purpose so that compaction runs a few times in this demo.
// In production, set it close to the context window of your model.
const COMPACT_AFTER_TOKENS = 8000;

const chapters = readFileSync(
  join(process.cwd(), '../ai-functions/data/compaction-data.txt'),
  'utf-8',
)
  .split(/^(?=#### Chapter)/m)
  .slice(1);

const readChapter = tool({
  description: `Read one chapter of the web development guide. There are ${chapters.length} chapters.`,
  inputSchema: z.object({
    chapter: z.number().int().min(1).max(chapters.length),
  }),
  execute: async ({ chapter }) => chapters[chapter - 1],
});

const tools = { readChapter };

// The `compaction` data part tells the UI when the context was compacted.
export type SummaryCompactionAgentMessage = UIMessage<
  never,
  { compaction: { messagesBefore: number; messagesAfter: number } },
  InferUITools<typeof tools>
>;

// One line per message: its role and the start of its text or tool activity.
function describeMessage(message: ModelMessage) {
  const role = isSummaryMessage(message) ? 'summary' : message.role;
  const parts =
    typeof message.content === 'string'
      ? [{ type: 'text' as const, text: message.content }]
      : message.content;

  const content = parts
    .map(part => {
      switch (part.type) {
        case 'text':
          return part.text;
        case 'tool-call':
          return `${part.toolName}(${JSON.stringify(part.input)})`;
        case 'tool-result':
          return `${part.toolName} result`;
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join(' ')
    .replaceAll('\n', ' ');

  return `  ${role.padEnd(10)}${content.slice(0, 80)}`;
}

function logCompaction(
  stepNumber: number,
  older: ModelMessage[],
  summary: string,
) {
  console.log(
    [
      `\n=== Compaction before step ${stepNumber} ===`,
      `Compacted ${older.length} messages:`,
      ...older.map(describeMessage),
      'Summary:',
      summary,
      '',
    ].join('\n'),
  );
}

// Replace everything except the most recent exchanges with one summary.
async function summarizeOlderMessages(
  messages: ModelMessage[],
  stepNumber: number,
) {
  const { system, custom, older, recent } = splitMessages({
    messages,
    keepRecentExchanges: 2,
    keepCurrentTurn: false,
  });

  if (older.length === 0) return messages;

  const { summary: previousSummary, messages: toSummarize } =
    extractSummary(older);

  const { text } = await generateText({
    model: anthropic('claude-haiku-5-5'),
    instructions:
      'Summarize the conversation so that the assistant can continue its task. ' +
      'Keep the request of the user and every finding the assistant needs to answer it.',
    messages: [
      ...(previousSummary ? [previousSummary] : []),
      ...toSummarize,
      { role: 'user', content: 'Write the updated summary.' },
    ],
  });

  logCompaction(stepNumber, older, text);

  return [...system, ...custom, createSummaryMessage(text), ...recent];
}

// Token usage is tracked per run, so every request gets its own agent.
export function createSummaryCompactionAgent(
  writer: UIMessageStreamWriter<SummaryCompactionAgentMessage>,
) {
  const usage = tokenUsage();

  return new ToolLoopAgent({
    model: anthropic('claude-sonnet-5-5'),
    instructions:
      'You are a research assistant. Read one chapter per step. ' +
      'Write down the key points of each chapter before you read the next one.',
    tools,
    stopWhen: isStepCount(30),
    onStepEnd: usage.onStepEnd,
    prepareStep: async ({ messages, stepNumber }) => {
      if ((usage.last?.inputTokens ?? 0) < COMPACT_AFTER_TOKENS) return;

      const compacted = await summarizeOlderMessages(messages, stepNumber);

      const checked = validateModelMessages({
        messages: compacted,
        previousMessages: messages,
      });

      if (!checked.valid) {
        throw new Error(checked.issues.map(issue => issue.message).join('\n'));
      }

      writer.write({
        type: 'data-compaction',
        data: {
          messagesBefore: messages.length,
          messagesAfter: compacted.length,
        },
      });

      return { messages: checked.messages };
    },
  });
}
