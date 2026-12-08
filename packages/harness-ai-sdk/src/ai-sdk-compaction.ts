import type {
  ModelMessage,
  SystemModelMessage,
  ToolResultPart,
  UserModelMessage,
} from '@ai-sdk/provider-utils';

/**
 * Default token headroom reserved for the model's response and compaction
 * overhead when auto-compaction is enabled.
 */
export const DEFAULT_COMPACTION_RESERVE_TOKENS = 16_384;

/**
 * Default approximate token budget of recent conversation messages kept
 * verbatim after auto-compaction.
 */
export const DEFAULT_COMPACTION_KEEP_RECENT_TOKENS = 20_000;

const CHARS_PER_TOKEN = 4;
const ESTIMATED_BINARY_PART_TOKENS = 1_200;
const TOOL_RESULT_MAX_CHARS = 2_000;

const COMPACTION_SUMMARY_PREFIX =
  'The conversation history before this point was compacted into the following summary:';

const SUMMARIZATION_SYSTEM_PROMPT = `You are a context summarization assistant. Your only task is to read a conversation transcript and produce a concise, structured handoff summary so another model can seamlessly continue the work.

Do NOT continue the conversation, answer user questions, or invoke tools. Output only the structured summary.`;

const INITIAL_SUMMARIZATION_INSTRUCTIONS = `Summarize the conversation above using this exact structure:

## Goal
What the user is trying to accomplish.

## Constraints & Preferences
Important requirements, constraints, or user preferences mentioned.

## Progress
### Done
Completed work and verified outcomes.
### In Progress
Work currently underway.
### Blocked
Open blockers or unresolved issues.

## Key Decisions
Important technical or design decisions made and their rationale.

## Next Steps
Concrete next actions to continue the task.

## Critical Context
File paths, identifiers, commands, error messages, or facts needed to continue without repeating work.`;

const UPDATE_SUMMARIZATION_INSTRUCTIONS = `Update the previous summary with the new conversation turns above using the same structure:

## Goal
## Constraints & Preferences
## Progress
### Done
### In Progress
### Blocked
## Key Decisions
## Next Steps
## Critical Context

Preserve still-relevant details from the previous summary, move newly completed items to Done, update In Progress and Next Steps, and omit obsolete details.`;

/**
 * Atomic group of `ModelMessage` entries that must not be split across a
 * compaction boundary.
 */
export type MessageExchange = {
  /**
   * Classification of this exchange.
   */
  readonly kind: 'system' | 'user' | 'assistant' | 'tool-exchange';

  /**
   * Ordered messages belonging to this exchange.
   */
  readonly messages: ReadonlyArray<ModelMessage>;
};

/**
 * Result of partitioning a conversation history for compaction.
 */
export type CompactionSplit = {
  /**
   * Consecutive leading system messages preserved verbatim before the summary.
   */
  readonly leadingSystem: ModelMessage[];

  /**
   * Older messages to summarize into a compaction summary.
   */
  readonly older: ModelMessage[];

  /**
   * Recent messages kept verbatim after the compaction summary.
   */
  readonly recent: ModelMessage[];
};

/**
 * Estimates the token count of plain text using a 4-characters-per-token
 * ceiling heuristic.
 */
export function estimateTextTokens(options: {
  /**
   * Text to estimate.
   */
  text: string;
}): number {
  if (options.text.length === 0) {
    return 0;
  }
  return Math.ceil(options.text.length / CHARS_PER_TOKEN);
}

/**
 * Safely serializes an arbitrary value to a string for token estimation or
 * summary formatting.
 */
function safeStringify(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return String(value);
  }
}

/**
 * Extracts a plain-text representation of a `ToolResultPart['output']`.
 */
function formatToolResultOutput(options: {
  /**
   * Structured tool result output.
   */
  output: ToolResultPart['output'];
}): string {
  const { output } = options;
  switch (output.type) {
    case 'text':
    case 'error-text':
      return output.value;
    case 'json':
    case 'error-json':
      return safeStringify(output.value);
    case 'execution-denied':
      return output.reason ?? 'Tool execution denied.';
    case 'content':
      return output.value
        .map(part => {
          if (part.type === 'text') {
            return part.text;
          }
          if (part.type === 'image-data' || part.type === 'image-url') {
            return '[image]';
          }
          if (part.type === 'file-data' || part.type === 'file-url') {
            return '[file]';
          }
          return safeStringify(part);
        })
        .join('\n');
    default:
      return safeStringify(output);
  }
}

/**
 * Estimates the token count of a single `ModelMessage`.
 */
export function estimateMessageTokens(options: {
  /**
   * Message to estimate.
   */
  message: ModelMessage;
}): number {
  const { message } = options;
  if (typeof message.content === 'string') {
    return estimateTextTokens({ text: message.content });
  }
  if (!Array.isArray(message.content)) {
    return 0;
  }

  let tokens = 0;
  for (const part of message.content) {
    if (part == null || typeof part !== 'object') {
      continue;
    }
    switch (part.type) {
      case 'text':
      case 'reasoning':
        tokens += estimateTextTokens({ text: part.text });
        break;
      case 'tool-call':
        tokens += estimateTextTokens({
          text: `${part.toolName} ${safeStringify(part.input)}`,
        });
        break;
      case 'tool-result': {
        if (part.output.type === 'content') {
          for (const item of part.output.value) {
            if (item.type === 'text') {
              tokens += estimateTextTokens({ text: item.text });
            } else if (
              item.type === 'image-data' ||
              item.type === 'image-url' ||
              item.type === 'file-data' ||
              item.type === 'file-url'
            ) {
              tokens += ESTIMATED_BINARY_PART_TOKENS;
            } else {
              tokens += estimateTextTokens({ text: safeStringify(item) });
            }
          }
        } else {
          tokens += estimateTextTokens({
            text: formatToolResultOutput({ output: part.output }),
          });
        }
        break;
      }
      case 'image':
      case 'file':
      case 'reasoning-file':
        tokens += ESTIMATED_BINARY_PART_TOKENS;
        break;
      default:
        tokens += estimateTextTokens({ text: safeStringify(part) });
        break;
    }
  }
  return tokens;
}

/**
 * Estimates the total token count of a list of `ModelMessage` entries.
 */
export function estimateMessagesTokens(options: {
  /**
   * Messages to estimate.
   */
  messages: ReadonlyArray<ModelMessage>;
}): number {
  let total = 0;
  for (const message of options.messages) {
    total += estimateMessageTokens({ message });
  }
  return total;
}

/**
 * Estimates the token count of system instructions.
 */
export function estimateInstructionsTokens(options: {
  /**
   * Optional system instructions string or `SystemModelMessage`(s).
   */
  instructions?:
    | string
    | SystemModelMessage
    | ReadonlyArray<SystemModelMessage>;
}): number {
  const { instructions } = options;
  if (instructions == null) {
    return 0;
  }
  if (typeof instructions === 'string') {
    return estimateTextTokens({ text: instructions });
  }
  if (Array.isArray(instructions)) {
    let total = 0;
    for (const msg of instructions) {
      if (typeof msg.content === 'string') {
        total += estimateTextTokens({ text: msg.content });
      }
    }
    return total;
  }
  const single = instructions as SystemModelMessage;
  return typeof single.content === 'string'
    ? estimateTextTokens({ text: single.content })
    : 0;
}

/**
 * Computes the hybrid context token estimate for the next model step.
 *
 * When provider-reported usage from the last completed model step is available,
 * adds the heuristic estimate of trailing messages appended since that step.
 * Otherwise (first step of a session or immediately after compaction),
 * estimates instructions plus all messages directly.
 */
export function estimateContextTokens(options: {
  /**
   * Resolved system instructions for the step.
   */
  instructions?:
    | string
    | SystemModelMessage
    | ReadonlyArray<SystemModelMessage>;

  /**
   * Existing conversation history messages.
   */
  messages: ReadonlyArray<ModelMessage>;

  /**
   * Newly appended messages not yet included in `lastStepContextTokens`.
   */
  trailingMessages: ReadonlyArray<ModelMessage>;

  /**
   * Provider-reported total tokens (`inputTokens + outputTokens`) from the
   * most recent completed model step, if still valid.
   */
  lastStepContextTokens?: number;
}): number {
  const { instructions, messages, trailingMessages, lastStepContextTokens } =
    options;
  if (lastStepContextTokens !== undefined) {
    return (
      lastStepContextTokens +
      estimateMessagesTokens({ messages: trailingMessages })
    );
  }
  return (
    estimateInstructionsTokens({ instructions }) +
    estimateMessagesTokens({ messages }) +
    estimateMessagesTokens({ messages: trailingMessages })
  );
}

/**
 * Tracks unresolved client tool calls and approval requests across an
 * exchange so `splitMessagesForCompaction` never splits a call from its result.
 */
function updatePendingToolExchangeState(options: {
  message: ModelMessage;
  pendingToolCalls: Set<string>;
  pendingApprovals: Set<string>;
}): boolean {
  const { message, pendingToolCalls, pendingApprovals } = options;
  if (!Array.isArray(message.content)) {
    return false;
  }
  let hasToolActivity = false;
  for (const part of message.content) {
    if (part == null || typeof part !== 'object') {
      continue;
    }
    if (part.type === 'tool-call') {
      if (!part.providerExecuted) {
        pendingToolCalls.add(part.toolCallId);
        hasToolActivity = true;
      }
    } else if (part.type === 'tool-approval-request') {
      pendingApprovals.add(part.approvalId);
      hasToolActivity = true;
    } else if (part.type === 'tool-result') {
      pendingToolCalls.delete(part.toolCallId);
    } else if (part.type === 'tool-approval-response') {
      pendingApprovals.delete(part.approvalId);
    }
  }
  return hasToolActivity;
}

/**
 * Groups conversation messages into atomic exchanges that must stay together
 * across a compaction cut point.
 */
export function groupMessageExchanges(options: {
  /**
   * Ordered conversation messages.
   */
  messages: ReadonlyArray<ModelMessage>;
}): MessageExchange[] {
  const { messages } = options;
  const exchanges: MessageExchange[] = [];
  let i = 0;

  while (i < messages.length) {
    const message = messages[i];

    if (message.role === 'system') {
      exchanges.push({ kind: 'system', messages: [message] });
      i += 1;
      continue;
    }

    if (message.role === 'user') {
      exchanges.push({ kind: 'user', messages: [message] });
      i += 1;
      continue;
    }

    if (message.role === 'tool') {
      const group: ModelMessage[] = [message];
      i += 1;
      while (i < messages.length && messages[i].role === 'tool') {
        group.push(messages[i]);
        i += 1;
      }
      exchanges.push({ kind: 'tool-exchange', messages: group });
      continue;
    }

    const pendingToolCalls = new Set<string>();
    const pendingApprovals = new Set<string>();
    const hasToolActivity = updatePendingToolExchangeState({
      message,
      pendingToolCalls,
      pendingApprovals,
    });

    if (!hasToolActivity && messages[i + 1]?.role !== 'tool') {
      exchanges.push({ kind: 'assistant', messages: [message] });
      i += 1;
      continue;
    }

    const group: ModelMessage[] = [message];
    i += 1;
    while (i < messages.length) {
      const next = messages[i];
      if (next.role === 'tool') {
        updatePendingToolExchangeState({
          message: next,
          pendingToolCalls,
          pendingApprovals,
        });
        group.push(next);
        i += 1;
        continue;
      }
      if (
        next.role === 'assistant' &&
        (pendingToolCalls.size > 0 || pendingApprovals.size > 0)
      ) {
        updatePendingToolExchangeState({
          message: next,
          pendingToolCalls,
          pendingApprovals,
        });
        group.push(next);
        i += 1;
        continue;
      }
      break;
    }

    exchanges.push({ kind: 'tool-exchange', messages: group });
  }

  return exchanges;
}

/**
 * Splits `messages` into leading system messages, older messages to summarize,
 * and a recent suffix preserved verbatim within `keepRecentTokens` without
 * splitting `tool-call` / `tool-result` or approval exchanges.
 */
export function splitMessagesForCompaction(options: {
  /**
   * Ordered messages eligible for compaction.
   */
  messages: ReadonlyArray<ModelMessage>;

  /**
   * Approximate token budget of recent messages to preserve verbatim.
   */
  keepRecentTokens: number;
}): CompactionSplit {
  const exchanges = groupMessageExchanges({ messages: options.messages });

  const leadingSystem: ModelMessage[] = [];
  let convStart = 0;
  while (
    convStart < exchanges.length &&
    exchanges[convStart].kind === 'system'
  ) {
    leadingSystem.push(...exchanges[convStart].messages);
    convStart += 1;
  }

  const conversation = exchanges.slice(convStart);
  if (conversation.length === 0) {
    return { leadingSystem, older: [], recent: [] };
  }

  const keepBudget = Math.max(0, options.keepRecentTokens);
  let recentStart = conversation.length;
  let keptTokens = 0;

  for (let i = conversation.length - 1; i >= 0; i--) {
    const exchangeTokens = estimateMessagesTokens({
      messages: conversation[i].messages,
    });
    const isFirstKept = recentStart === conversation.length;
    if (keepBudget === 0) {
      break;
    }
    if (!isFirstKept && keptTokens + exchangeTokens > keepBudget) {
      break;
    }
    keptTokens += exchangeTokens;
    recentStart = i;
  }

  const older: ModelMessage[] = [];
  for (let i = 0; i < recentStart; i++) {
    older.push(...conversation[i].messages);
  }

  const recent: ModelMessage[] = [];
  for (let i = recentStart; i < conversation.length; i++) {
    recent.push(...conversation[i].messages);
  }

  return { leadingSystem, older, recent };
}

/**
 * Creates the `UserModelMessage` used to inject a compaction summary into the
 * conversation history.
 */
export function createCompactionSummaryMessage(options: {
  /**
   * Generated compaction summary text.
   */
  summary: string;
}): UserModelMessage {
  return {
    role: 'user',
    content: `${COMPACTION_SUMMARY_PREFIX}\n\n<summary>\n${options.summary}\n</summary>`,
  };
}

/**
 * Returns whether a `ModelMessage` is a compaction summary message produced by
 * `createCompactionSummaryMessage()`.
 */
export function isCompactionSummaryMessage(options: {
  /**
   * Message to inspect.
   */
  message: ModelMessage;
}): boolean {
  const { message } = options;
  return (
    message.role === 'user' &&
    typeof message.content === 'string' &&
    message.content.startsWith(COMPACTION_SUMMARY_PREFIX)
  );
}

/**
 * Truncates long tool outputs when serializing messages for the summarization
 * prompt so oversized outputs do not blow the summarizer's budget.
 */
function truncateToolOutputForSummary(options: { text: string }): string {
  const { text } = options;
  if (text.length <= TOOL_RESULT_MAX_CHARS) {
    return text;
  }
  const omitted = text.length - TOOL_RESULT_MAX_CHARS;
  return `${text.slice(0, TOOL_RESULT_MAX_CHARS)}\n[... ${omitted} more characters truncated]`;
}

/**
 * Serializes `ModelMessage[]` into a plain-text transcript for the compaction
 * summarization call, omitting reasoning blocks and capping tool result text.
 */
export function serializeMessagesForSummary(options: {
  /**
   * Messages to serialize.
   */
  messages: ReadonlyArray<ModelMessage>;

  /**
   * When `true`, skips prior compaction summary messages because the previous
   * summary is supplied separately in `<previous-summary>`.
   */
  stripPriorSummary?: boolean;
}): string {
  const lines: string[] = [];

  for (const message of options.messages) {
    if (options.stripPriorSummary && isCompactionSummaryMessage({ message })) {
      continue;
    }

    if (message.role === 'system') {
      if (typeof message.content === 'string' && message.content.length > 0) {
        lines.push(`[System]: ${message.content}`);
      }
      continue;
    }

    if (message.role === 'user') {
      if (typeof message.content === 'string') {
        lines.push(`[User]: ${message.content}`);
      } else if (Array.isArray(message.content)) {
        const parts = message.content
          .map(part => {
            if (part.type === 'text') {
              return part.text;
            }
            if (part.type === 'image') {
              return '[image]';
            }
            if (part.type === 'file') {
              return `[file: ${part.mediaType}]`;
            }
            return '';
          })
          .filter(Boolean);
        if (parts.length > 0) {
          lines.push(`[User]: ${parts.join('\n')}`);
        }
      }
      continue;
    }

    if (message.role === 'assistant') {
      if (typeof message.content === 'string') {
        if (message.content.length > 0) {
          lines.push(`[Assistant]: ${message.content}`);
        }
      } else if (Array.isArray(message.content)) {
        const textParts: string[] = [];
        const toolCalls: string[] = [];
        const inlineResults: string[] = [];

        for (const part of message.content) {
          if (part.type === 'text' && part.text.length > 0) {
            textParts.push(part.text);
          } else if (part.type === 'tool-call') {
            toolCalls.push(`${part.toolName}(${safeStringify(part.input)})`);
          } else if (part.type === 'tool-result') {
            const outputText = truncateToolOutputForSummary({
              text: formatToolResultOutput({ output: part.output }),
            });
            inlineResults.push(
              `[Tool result (${part.toolName})]: ${outputText}`,
            );
          }
        }

        if (textParts.length > 0) {
          lines.push(`[Assistant]: ${textParts.join('\n')}`);
        }
        if (toolCalls.length > 0) {
          lines.push(`[Assistant tool calls]: ${toolCalls.join('; ')}`);
        }
        for (const resultLine of inlineResults) {
          lines.push(resultLine);
        }
      }
      continue;
    }

    if (message.role === 'tool' && Array.isArray(message.content)) {
      for (const part of message.content) {
        if (part.type === 'tool-result') {
          const outputText = truncateToolOutputForSummary({
            text: formatToolResultOutput({ output: part.output }),
          });
          lines.push(`[Tool result (${part.toolName})]: ${outputText}`);
        } else if (part.type === 'tool-approval-response') {
          lines.push(
            `[Tool approval (${part.approvalId})]: ${part.approved ? 'approved' : 'denied'}`,
          );
        }
      }
    }
  }

  return lines.join('\n\n');
}

/**
 * Builds the system and user prompt sent to the summarization model during
 * auto-compaction.
 */
export function buildCompactionSummarizationPrompt(options: {
  /**
   * Older conversation messages to summarize.
   */
  olderMessages: ReadonlyArray<ModelMessage>;

  /**
   * Summary from an earlier compaction in the same session, if any.
   */
  previousSummary?: string;

  /**
   * Optional custom instructions appended to the summarization prompt.
   */
  customInstructions?: string;
}): {
  readonly system: string;
  readonly prompt: string;
} {
  const hasPreviousSummary =
    options.previousSummary != null &&
    options.previousSummary.trim().length > 0;
  const serialized = serializeMessagesForSummary({
    messages: options.olderMessages,
    stripPriorSummary: hasPreviousSummary,
  });

  const sections: string[] = [`<conversation>\n${serialized}\n</conversation>`];

  if (hasPreviousSummary) {
    sections.push(
      `<previous-summary>\n${options.previousSummary!.trim()}\n</previous-summary>`,
    );
    sections.push(UPDATE_SUMMARIZATION_INSTRUCTIONS);
  } else {
    sections.push(INITIAL_SUMMARIZATION_INSTRUCTIONS);
  }

  if (
    options.customInstructions != null &&
    options.customInstructions.trim().length > 0
  ) {
    sections.push(`Additional focus: ${options.customInstructions.trim()}`);
  }

  return {
    system: SUMMARIZATION_SYSTEM_PROMPT,
    prompt: sections.join('\n\n'),
  };
}
