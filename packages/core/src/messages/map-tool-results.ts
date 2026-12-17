import type {
  ModelMessage,
  ToolResultOutput,
} from '@ai-sdk/provider-utils-core';
import { groupMessageExchanges } from './group-message-exchanges';

/**
 * Context passed to the `mapToolResults` transform callback for each
 * `tool-result` part.
 */
export interface MapToolResultContext {
  /** The tool name from the `tool-result` part. */
  toolName: string;
  /** The tool call ID from the `tool-result` part. */
  toolCallId: string;
  /** The current tool result output payload. */
  output: ToolResultOutput;
  /** Whether the `tool-result` lives in a client `tool` message or provider-executed `assistant` message. */
  role: 'tool' | 'assistant';
  /** Index of the message in the input `messages` array. */
  messageIndex: number;
  /** Index of the part inside `message.content`. */
  partIndex: number;
  /**
   * Distance from the most recent exchange containing a `tool-result`:
   * `0` for the latest tool-result exchange, `1` for the one before it, etc.
   */
  exchangesFromEnd: number;
}

function hasToolResultPart(message: ModelMessage): boolean {
  return (
    (message.role === 'tool' || message.role === 'assistant') &&
    Array.isArray(message.content) &&
    message.content.some(part => part.type === 'tool-result')
  );
}

/**
 * Transforms `tool-result` outputs in `messages` without deleting tool
 * exchanges — useful for truncating oversized outputs or swapping them for
 * external storage references.
 *
 * Returning `undefined` from `transform` leaves that part untouched. Messages
 * with no modified parts are returned by their original reference.
 */
export function mapToolResults<M extends ModelMessage = ModelMessage>(
  messages: readonly M[],
  transform: (
    context: MapToolResultContext,
  ) => ToolResultOutput | undefined | void,
): M[] {
  const exchanges = groupMessageExchanges(messages);

  // Map each message index to its tool-result exchange ordinal.
  const toolExchangeOrdinals: number[] = [];
  const messageIndexToToolOrdinal = new Map<number, number>();

  for (const exchange of exchanges) {
    if (exchange.messages.some(hasToolResultPart)) {
      const ordinal = toolExchangeOrdinals.length;
      toolExchangeOrdinals.push(ordinal);
      for (let idx = exchange.startIndex; idx < exchange.endIndex; idx++) {
        messageIndexToToolOrdinal.set(idx, ordinal);
      }
    }
  }

  const totalToolExchanges = toolExchangeOrdinals.length;

  return messages.map((message, messageIndex) => {
    if (
      (message.role !== 'tool' && message.role !== 'assistant') ||
      !Array.isArray(message.content)
    ) {
      return message;
    }

    const toolOrdinal = messageIndexToToolOrdinal.get(messageIndex);
    if (toolOrdinal === undefined) {
      return message;
    }

    const exchangesFromEnd = totalToolExchanges - 1 - toolOrdinal;
    let changed = false;

    const nextContent = message.content.map((part, partIndex) => {
      if (part.type !== 'tool-result') {
        return part;
      }

      const nextOutput = transform({
        toolName: part.toolName,
        toolCallId: part.toolCallId,
        output: part.output,
        role: message.role,
        messageIndex,
        partIndex,
        exchangesFromEnd,
      });

      if (nextOutput === undefined || nextOutput === part.output) {
        return part;
      }

      changed = true;
      return {
        ...part,
        output: nextOutput,
      };
    });

    if (!changed) {
      return message;
    }

    return {
      ...message,
      content: nextContent,
    };
  });
}
