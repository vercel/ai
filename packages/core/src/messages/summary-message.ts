import type {
  ModelMessage,
  UserModelMessage,
} from '@ai-sdk/provider-utils-core';

/**
 * Marks any model message as a compaction summary by setting `summary: true`
 * on the message.
 *
 * `summary` is never forwarded to model providers or AI Gateway. Preserves the
 * input message type and all custom fields (such as Eve's `kind`) as well as
 * existing `providerOptions`.
 */
export function markSummaryMessage<M extends ModelMessage>(
  message: M,
): M extends ModelMessage ? Omit<M, 'summary'> & { summary: true } : never {
  return {
    ...message,
    summary: true,
  } as M extends ModelMessage ? Omit<M, 'summary'> & { summary: true } : never;
}

/**
 * Creates a `user` model message marked as a compaction summary.
 */
export function createSummaryMessage(
  content: UserModelMessage['content'],
): UserModelMessage {
  return markSummaryMessage({ role: 'user', content });
}

/**
 * Returns `true` when `message` has `summary === true` (for example, via
 * `markSummaryMessage` or `createSummaryMessage`).
 */
export function isSummaryMessage(message: ModelMessage): boolean {
  return message.summary === true;
}

/**
 * Result of extracting summary messages from a message list.
 */
export interface ExtractSummaryResult<M extends ModelMessage = ModelMessage> {
  /**
   * The most recent marked summary message found, or `undefined` if none exist.
   */
  summary: M | undefined;

  /**
   * The index of `summary` in the input array, or `-1` if none exist.
   */
  summaryIndex: number;

  /**
   * All messages excluding any marked summary messages, preserving order.
   */
  messages: M[];
}

/**
 * Extracts marked summary messages from `messages` so a compaction strategy can
 * fold the previous summary into an updated summary in place.
 */
export function extractSummary<M extends ModelMessage = ModelMessage>(
  messages: readonly M[],
): ExtractSummaryResult<M> {
  let summary: M | undefined;
  let summaryIndex = -1;
  const remaining: M[] = [];

  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (isSummaryMessage(message)) {
      summary = message;
      summaryIndex = i;
    } else {
      remaining.push(message);
    }
  }

  return {
    summary,
    summaryIndex,
    messages: remaining,
  };
}
