import type { JSONObject } from '@ai-sdk/provider';
import type { ModelMessage, UserModelMessage } from '@ai-sdk/provider-utils';

const SUMMARY_KEY = 'summary';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Options for marking a message as a compaction summary.
 */
export interface SummaryMessageOptions {
  /**
   * Optional caller-defined metadata merged into `message.metadata` alongside
   * `summary: true`.
   */
  metadata?: JSONObject;
}

/**
 * Marks any model message as a compaction summary by setting
 * `metadata.summary = true` on the message.
 *
 * `metadata` is application-level metadata: it is preserved across
 * `UIMessage` → `convertToModelMessages` conversions and never forwarded to
 * model providers or AI Gateway. Preserves the input message type and all
 * custom fields (such as Eve's `kind`) as well as existing `metadata` and
 * `providerOptions`.
 */
export function markSummaryMessage<M extends ModelMessage>(
  message: M,
  options?: SummaryMessageOptions,
): M {
  const existingMetadata = isRecord(message.metadata) ? message.metadata : {};

  return {
    ...message,
    metadata: {
      ...existingMetadata,
      ...options?.metadata,
      [SUMMARY_KEY]: true,
    } as JSONObject,
  };
}

/**
 * Creates a `user` model message marked as a compaction summary.
 */
export function createSummaryMessage(
  content: UserModelMessage['content'],
  options?: SummaryMessageOptions,
): UserModelMessage {
  return markSummaryMessage({ role: 'user', content }, options);
}

/**
 * Returns `true` when `message` has `metadata.summary` set (for example, via
 * `markSummaryMessage`, `createSummaryMessage`, or a `UIMessage` with
 * `metadata: { summary: true }`).
 */
export function isSummaryMessage(message: ModelMessage): boolean {
  if (!isRecord(message.metadata)) {
    return false;
  }

  const marker = message.metadata[SUMMARY_KEY];
  return marker !== undefined && marker !== null && marker !== false;
}

/**
 * Returns the caller-defined metadata stored alongside `summary: true` on a
 * summary message, excluding the `summary` flag itself.
 */
export function getSummaryMetadata(
  message: ModelMessage,
): JSONObject | undefined {
  if (!isSummaryMessage(message) || !isRecord(message.metadata)) {
    return undefined;
  }

  const { [SUMMARY_KEY]: _summary, ...rest } = message.metadata;
  return Object.keys(rest).length > 0 ? (rest as JSONObject) : undefined;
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
