import type { HarnessV2UserMessage } from '@ai-sdk/harness';
import {
  extractHarnessPromptContent,
  type HarnessPromptContentPart,
} from '@ai-sdk/harness/utils';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';

/**
 * Content of a user message in Claude Code's input.
 */
export type ClaudeCodeUserContent = SDKUserMessage['message']['content'];

/**
 * Claude Code-specific options accepted on `HarnessV2UserMessage.harnessOptions.claudeCode`
 * (translated from consumer `UserModelMessage.providerOptions.claudeCode`).
 */
export type ClaudeCodeUserMessageProviderOptions = {
  /**
   * Marks the user message as not written by the human user (for example,
   * relayed output from another agent or a host-generated notice).
   */
  readonly isSynthetic?: boolean;

  /**
   * Delivers the message text verbatim without `@path` file-mention expansion
   * or `/` slash-command dispatch.
   */
  readonly clientComposed?: boolean;
};

/**
 * Reads Claude Code message flags from a user message's `harnessOptions.claudeCode`.
 */
function getClaudeCodeUserMessageOptions(options: {
  message: HarnessV2UserMessage;
}): ClaudeCodeUserMessageProviderOptions {
  const claudeCodeOptions = options.message.harnessOptions?.claudeCode;
  return {
    isSynthetic: claudeCodeOptions?.isSynthetic === true,
    clientComposed: claudeCodeOptions?.clientComposed === true,
  };
}

/**
 * Merges the user messages of one or more submissions into one message for
 * Claude Code. Text-only messages are joined with a blank line; messages with
 * images become one list of text and image blocks.
 */
export function toClaudeCodeUserContent(options: {
  /**
   * User messages to merge, in submission order.
   */
  messages: ReadonlyArray<HarnessV2UserMessage>;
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
    const blocks = parts.map(part => {
      switch (part.type) {
        case 'text':
          return { type: 'text' as const, text: part.text };
        case 'image':
          return {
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
          };
        case 'image-url':
          return {
            type: 'image' as const,
            source: {
              type: 'url' as const,
              url: part.url,
            },
          };
      }
    });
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
function createClaudeCodeUserMessage(options: {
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

  /**
   * Marks the message as not written by the human user.
   */
  isSynthetic?: boolean;

  /**
   * Delivers the message text verbatim without `@path` expansion or `/`
   * slash-command dispatch.
   */
  clientComposed?: boolean;

  /**
   * When `false`, appends the message to Claude Code's transcript without
   * triggering an assistant turn.
   */
  shouldQuery?: boolean;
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
  if (options.isSynthetic === true) {
    message.isSynthetic = true;
  }
  if (options.clientComposed === true) {
    message.client_composed = true;
  }
  if (options.shouldQuery === false) {
    message.shouldQuery = false;
  }
  return message;
}

/**
 * Converts one or more user messages into Claude Code SDK user messages.
 * Adjacent messages with the same Claude Code flags (`isSynthetic` and
 * `clientComposed`) are merged into a single SDK message, while messages with
 * differing flags are split into separate SDK messages in submission order so
 * synthetic or verbatim text is never merged with regular human input.
 */
export function createClaudeCodeUserMessages(options: {
  /**
   * User messages to convert, in submission order.
   */
  messages: ReadonlyArray<HarnessV2UserMessage>;

  /**
   * Produces a UUID for each resulting Claude Code user message.
   */
  createUuid: () => string;

  /**
   * Whether the messages steer the running turn.
   */
  steer?: boolean;

  /**
   * When `false`, appends the messages to Claude Code's transcript without
   * triggering an assistant turn.
   */
  shouldQuery?: boolean;
}): SDKUserMessage[] {
  const groups: Array<{
    options: ClaudeCodeUserMessageProviderOptions;
    messages: HarnessV2UserMessage[];
  }> = [];

  for (const message of options.messages) {
    const messageOptions = getClaudeCodeUserMessageOptions({ message });
    const previous = groups.at(-1);
    if (
      previous != null &&
      previous.options.isSynthetic === messageOptions.isSynthetic &&
      previous.options.clientComposed === messageOptions.clientComposed
    ) {
      previous.messages.push(message);
    } else {
      groups.push({
        options: messageOptions,
        messages: [message],
      });
    }
  }

  return groups.map(group =>
    createClaudeCodeUserMessage({
      content: toClaudeCodeUserContent({ messages: group.messages }),
      uuid: options.createUuid(),
      steer: options.steer,
      isSynthetic: group.options.isSynthetic,
      clientComposed: group.options.clientComposed,
      shouldQuery: options.shouldQuery,
    }),
  );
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
