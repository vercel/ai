import {
  extractHarnessPromptContent,
  type HarnessPromptContentPart,
} from '@ai-sdk/harness/utils';
import type { UserModelMessage } from '@ai-sdk/provider-utils';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';

/**
 * Content of a user message in Claude Code's input.
 */
export type ClaudeCodeUserContent = SDKUserMessage['message']['content'];

/**
 * Merges the user messages of one or more submissions into one message for
 * Claude Code. Text-only messages are joined with a blank line; messages with
 * images become one list of text and image blocks.
 */
export function toClaudeCodeUserContent(options: {
  /**
   * User messages to merge, in submission order.
   */
  messages: ReadonlyArray<UserModelMessage>;
}): ClaudeCodeUserContent {
  const contents = options.messages.map(message =>
    extractHarnessPromptContent({ prompt: message }),
  );

  if (contents.every(content => typeof content === 'string')) {
    return contents.join('\n\n');
  }

  return contents.flatMap((content, index) => {
    const parts: HarnessPromptContentPart[] =
      typeof content === 'string' ? [{ type: 'text', text: content }] : content;
    const blocks = parts.map(part =>
      part.type === 'text'
        ? { type: 'text' as const, text: part.text }
        : {
            type: 'image' as const,
            source: {
              type: 'base64' as const,
              media_type: part.mediaType as
                | 'image/jpeg'
                | 'image/png'
                | 'image/gif'
                | 'image/webp',
              data: part.data,
            },
          },
    );
    return index === 0
      ? blocks
      : [{ type: 'text' as const, text: '\n\n' }, ...blocks];
  });
}

/**
 * Creates a user message for Claude Code's input. The UUID ties the message to
 * the submissions it carries; `next` priority lets a steering message join the
 * running turn at its next opportunity.
 */
export function createClaudeCodeUserMessage(options: {
  /**
   * Content of the message.
   */
  content: ClaudeCodeUserContent;

  /**
   * UUID of the message.
   */
  uuid: string;

  /**
   * Whether the message steers the running turn.
   */
  steer?: boolean;
}): SDKUserMessage {
  const message: SDKUserMessage = {
    type: 'user',
    message: { role: 'user', content: options.content },
    parent_tool_use_id: null,
    uuid: options.uuid as SDKUserMessage['uuid'],
  };
  if (options.steer === true) {
    message.priority = 'next';
  }
  return message;
}

/**
 * Input of a Claude Code query: user messages pushed by the drive, read by the
 * SDK as an async iterable. Ends when closed.
 */
export class ClaudeCodeInput implements AsyncIterable<SDKUserMessage> {
  private readonly messages: SDKUserMessage[] = [];

  private waiting:
    | ((result: IteratorResult<SDKUserMessage>) => void)
    | undefined;

  private closed = false;

  /**
   * Adds a message to the input.
   */
  push(message: SDKUserMessage): void {
    if (this.closed) return;
    if (this.waiting != null) {
      const resolve = this.waiting;
      this.waiting = undefined;
      resolve({ value: message, done: false });
      return;
    }
    this.messages.push(message);
  }

  /**
   * Ends the input, which ends Claude Code's session process.
   */
  close(): void {
    this.closed = true;
    this.messages.length = 0;
    const resolve = this.waiting;
    this.waiting = undefined;
    resolve?.({ value: undefined, done: true });
  }

  /**
   * Returns the iterator the SDK reads the messages with.
   */
  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const message = this.messages.shift();
        if (message != null) {
          return Promise.resolve({ value: message, done: false });
        }
        if (this.closed) {
          return Promise.resolve({ value: undefined, done: true });
        }
        return new Promise(resolve => {
          this.waiting = resolve;
        });
      },
      return: () => {
        this.close();
        return Promise.resolve({ value: undefined, done: true });
      },
    };
  }
}
