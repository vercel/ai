import type { ModelMessage } from '@ai-sdk/provider-utils-core';
import { isSummaryMessage } from './summary-message';

/**
 * Classification of an atomic exchange group returned by `groupMessageExchanges`.
 */
export type MessageExchangeKind =
  | 'system'
  | 'custom'
  | 'user'
  | 'assistant'
  | 'tool-exchange';

/**
 * An atomic unit of messages that should not be split apart when slicing or
 * compacting conversation history.
 */
export interface MessageExchange<M extends ModelMessage = ModelMessage> {
  kind: MessageExchangeKind;
  messages: M[];
  /** Inclusive start index in the original message array. */
  startIndex: number;
  /** Exclusive end index in the original message array. */
  endIndex: number;
}

/**
 * Returns `true` when `message` is an assistant message containing only
 * provider `custom` parts (such as native compaction checkpoints).
 */
export function isCustomMessage(message: ModelMessage): boolean {
  return (
    message.role === 'assistant' &&
    Array.isArray(message.content) &&
    message.content.length > 0 &&
    message.content.every(part => part.type === 'custom')
  );
}

function collectLastToolResultIndices(
  messages: readonly ModelMessage[],
): Map<string, number> {
  const lastResultIndex = new Map<string, number>();

  for (let i = 0; i < messages.length; i++) {
    const content = messages[i].content;
    if (typeof content === 'string') continue;

    for (const part of content) {
      if (part.type === 'tool-result') {
        lastResultIndex.set(part.toolCallId, i);
      }
    }
  }

  return lastResultIndex;
}

function collectPendingIds(
  message: ModelMessage,
  messageIndex: number,
  pendingToolCalls: Set<string>,
  pendingApprovals: Set<string>,
  lastResultIndexByToolCallId: ReadonlyMap<string, number>,
): boolean {
  if (typeof message.content === 'string') {
    return false;
  }

  let hasToolActivity = false;

  for (const part of message.content) {
    if (part.type === 'tool-call') {
      const hasDeferredResult =
        part.providerExecuted === true &&
        (lastResultIndexByToolCallId.get(part.toolCallId) ?? -1) > messageIndex;

      if (!part.providerExecuted || hasDeferredResult) {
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
 * Groups `messages` into atomic exchanges so callers never split an assistant
 * tool call or approval request away from its corresponding tool results or
 * approval responses.
 *
 * The grouping is lossless: `groupMessageExchanges(messages).flatMap(e => e.messages)`
 * contains the exact input messages in their original order.
 */
export function groupMessageExchanges<M extends ModelMessage = ModelMessage>(
  messages: readonly M[],
): MessageExchange<M>[] {
  const lastResultIndexByToolCallId = collectLastToolResultIndices(messages);
  const exchanges: MessageExchange<M>[] = [];
  let i = 0;

  while (i < messages.length) {
    const message = messages[i];

    if (message.role === 'system') {
      exchanges.push({
        kind: 'system',
        messages: [message],
        startIndex: i,
        endIndex: i + 1,
      });
      i++;
      continue;
    }

    if (message.role === 'user') {
      exchanges.push({
        kind: 'user',
        messages: [message],
        startIndex: i,
        endIndex: i + 1,
      });
      i++;
      continue;
    }

    if (isCustomMessage(message)) {
      exchanges.push({
        kind: 'custom',
        messages: [message],
        startIndex: i,
        endIndex: i + 1,
      });
      i++;
      continue;
    }

    if (message.role === 'tool') {
      const startIndex = i;
      const group: M[] = [message];
      i++;
      while (i < messages.length && messages[i].role === 'tool') {
        group.push(messages[i]);
        i++;
      }
      exchanges.push({
        kind: 'tool-exchange',
        messages: group,
        startIndex,
        endIndex: i,
      });
      continue;
    }

    // assistant message
    const pendingToolCalls = new Set<string>();
    const pendingApprovals = new Set<string>();
    const hasToolActivity = collectPendingIds(
      message,
      i,
      pendingToolCalls,
      pendingApprovals,
      lastResultIndexByToolCallId,
    );

    const nextIsTool =
      i + 1 < messages.length && messages[i + 1].role === 'tool';

    if (!hasToolActivity && !nextIsTool) {
      exchanges.push({
        kind: 'assistant',
        messages: [message],
        startIndex: i,
        endIndex: i + 1,
      });
      i++;
      continue;
    }

    const startIndex = i;
    const group: M[] = [message];
    i++;

    while (i < messages.length) {
      const next = messages[i];
      if (next.role === 'tool') {
        group.push(next);
        collectPendingIds(
          next,
          i,
          pendingToolCalls,
          pendingApprovals,
          lastResultIndexByToolCallId,
        );
        i++;
        continue;
      }

      if (
        next.role === 'assistant' &&
        (pendingToolCalls.size > 0 || pendingApprovals.size > 0)
      ) {
        group.push(next);
        collectPendingIds(
          next,
          i,
          pendingToolCalls,
          pendingApprovals,
          lastResultIndexByToolCallId,
        );
        i++;
        continue;
      }

      break;
    }

    exchanges.push({
      kind: 'tool-exchange',
      messages: group,
      startIndex,
      endIndex: i,
    });
  }

  return exchanges;
}

/**
 * Options for `splitMessages`.
 */
export type SplitMessagesOptions<M extends ModelMessage = ModelMessage> = {
  /**
   * The conversation messages to partition.
   */
  messages: readonly M[];

  /**
   * When `true` (default), keeps the current in-progress user turn (starting at
   * the last non-summary user message through the end of history) intact in
   * `recent`, even if it exceeds `keepRecentExchanges` or `maxRecentTokens`.
   *
   * @default true
   */
  keepCurrentTurn?: boolean;
} & (
  | {
      /**
       * Number of trailing atomic exchanges to retain in `recent`.
       */
      keepRecentExchanges: number;
      maxRecentTokens?: never;
      countTokens?: never;
    }
  | {
      /**
       * Maximum token budget for `recent` exchanges, measured with `countTokens`.
       */
      maxRecentTokens: number;

      /**
       * Deterministic token counter for a message slice.
       */
      countTokens: (messages: readonly M[]) => number;

      /**
       * Optional upper bound on how many trailing exchanges to retain within
       * `maxRecentTokens`.
       */
      keepRecentExchanges?: number;
    }
);

/**
 * Lossless partition of a message list along atomic exchange boundaries.
 *
 * `[...system, ...custom, ...older, ...recent]` preserves the exact input
 * message order and references.
 */
export interface SplitMessagesResult<M extends ModelMessage = ModelMessage> {
  /**
   * Leading `system` messages at the start of `messages`.
   */
  system: M[];

  /**
   * Leading assistant messages containing only `custom` parts (e.g. OpenAI or
   * Anthropic native compaction items) that must remain ahead of any text
   * summary.
   */
  custom: M[];

  /**
   * Older conversation messages safe to summarize, prune, or drop.
   */
  older: M[];

  /**
   * Recent conversation messages kept verbatim along atomic exchange boundaries.
   */
  recent: M[];
}

/**
 * Splits `messages` into `{ system, custom, older, recent }` without breaking
 * tool-call/tool-result or approval exchanges.
 */
export function splitMessages<M extends ModelMessage = ModelMessage>(
  options: SplitMessagesOptions<M>,
): SplitMessagesResult<M> {
  const { messages, keepCurrentTurn = true } = options;
  const exchanges = groupMessageExchanges(messages);

  const system: M[] = [];
  const custom: M[] = [];
  let cursor = 0;

  while (cursor < exchanges.length && exchanges[cursor].kind === 'system') {
    system.push(...exchanges[cursor].messages);
    cursor++;
  }

  while (cursor < exchanges.length && exchanges[cursor].kind === 'custom') {
    custom.push(...exchanges[cursor].messages);
    cursor++;
  }

  const conversation = exchanges.slice(cursor);
  if (conversation.length === 0) {
    return { system, custom, older: [], recent: [] };
  }

  let recentStart = conversation.length;

  if (options.maxRecentTokens !== undefined) {
    const maxTokens = Math.max(0, options.maxRecentTokens);
    const maxExchanges =
      options.keepRecentExchanges !== undefined
        ? Math.max(0, Math.floor(options.keepRecentExchanges))
        : conversation.length;

    let keptExchanges = 0;
    const candidateRecent: M[] = [];

    for (let i = conversation.length - 1; i >= 0; i--) {
      if (keptExchanges >= maxExchanges) {
        break;
      }

      const nextSlice = [...conversation[i].messages, ...candidateRecent];
      if (options.countTokens(nextSlice) > maxTokens) {
        break;
      }

      candidateRecent.unshift(...conversation[i].messages);
      keptExchanges++;
      recentStart = i;
    }
  } else {
    const keepCount = Math.max(0, Math.floor(options.keepRecentExchanges));
    recentStart = Math.max(0, conversation.length - keepCount);
  }

  if (keepCurrentTurn) {
    let currentTurnStart = -1;
    for (let i = conversation.length - 1; i >= 0; i--) {
      const exchange = conversation[i];
      if (exchange.kind === 'user' && !isSummaryMessage(exchange.messages[0])) {
        currentTurnStart = i;
        break;
      }
    }

    if (currentTurnStart !== -1) {
      recentStart = Math.min(recentStart, currentTurnStart);
    }
  }

  const older = conversation
    .slice(0, recentStart)
    .flatMap(exchange => exchange.messages);
  const recent = conversation
    .slice(recentStart)
    .flatMap(exchange => exchange.messages);

  return { system, custom, older, recent };
}
