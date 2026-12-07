import type { JSONValue } from '@ai-sdk/provider';
import type { ModelMessage, UserModelMessage } from '@ai-sdk/provider-utils';

const AI_PROVIDER_OPTIONS_KEY = 'ai';
const SUMMARY_KEY = 'summary';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Options for marking a message as a compaction summary.
 */
export interface SummaryMessageOptions {
  /**
   * Optional caller-defined metadata stored alongside the summary marker.
   */
  metadata?: Record<string, JSONValue>;
}

/**
 * Marks any model message as a compaction summary by attaching a self-describing
 * marker under `providerOptions.ai.summary`.
 *
 * Preserves the input message type and all custom fields (such as Eve's `kind`)
 * as well as any existing `providerOptions`.
 */
export function markSummaryMessage<M extends ModelMessage>(
  message: M,
  options?: SummaryMessageOptions,
): M {
  const existingProviderOptions = message.providerOptions ?? {};
  const existingAiOptions = isRecord(
    existingProviderOptions[AI_PROVIDER_OPTIONS_KEY],
  )
    ? existingProviderOptions[AI_PROVIDER_OPTIONS_KEY]
    : {};

  const summaryValue: JSONValue =
    options?.metadata !== undefined ? { metadata: options.metadata } : true;

  return {
    ...message,
    providerOptions: {
      ...existingProviderOptions,
      [AI_PROVIDER_OPTIONS_KEY]: {
        ...existingAiOptions,
        [SUMMARY_KEY]: summaryValue,
      },
    },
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
 * Returns `true` when `message` was marked with `markSummaryMessage` or
 * `createSummaryMessage`.
 */
export function isSummaryMessage(message: ModelMessage): boolean {
  const aiOptions = message.providerOptions?.[AI_PROVIDER_OPTIONS_KEY];
  if (!isRecord(aiOptions)) {
    return false;
  }

  const marker = aiOptions[SUMMARY_KEY];
  return marker !== undefined && marker !== null && marker !== false;
}

/**
 * Returns the caller-defined metadata attached to a summary message, if any.
 */
export function getSummaryMetadata(
  message: ModelMessage,
): Record<string, JSONValue> | undefined {
  const aiOptions = message.providerOptions?.[AI_PROVIDER_OPTIONS_KEY];
  if (!isRecord(aiOptions)) {
    return undefined;
  }

  const marker = aiOptions[SUMMARY_KEY];
  if (!isRecord(marker) || !isRecord(marker.metadata)) {
    return undefined;
  }

  return marker.metadata as Record<string, JSONValue>;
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
