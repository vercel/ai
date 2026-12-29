import {
  HARNESS_V2_QUESTIONS_TOOL_NAME,
  type HarnessV2Metadata,
  type HarnessV2StreamPart,
} from '@ai-sdk/harness';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import {
  CLAUDE_CODE_NATIVE_QUESTION_TOOL_NAME,
  toHarnessQuestionsInput,
} from './claude-code-question-tool';
import { toJSONValue } from './to-json-value';

/**
 * Translates Claude Code's messages into stream parts.
 */
export type ClaudeCodeStreamPartTranslator = {
  /**
   * Returns the stream parts for one message, in emit order. Messages without
   * a stream part counterpart return none.
   */
  translate(message: SDKMessage): HarnessV2StreamPart[];

  /**
   * Returns the tool call part for a tool call of Claude Code that no
   * translated message carries, e.g. a call of a subagent.
   */
  toolCall(options: {
    /**
     * ID of the tool call.
     */
    toolCallId: string;

    /**
     * Tool name of Claude Code.
     */
    claudeToolName: string;

    /**
     * Tool input.
     */
    input: unknown;

    /**
     * Optional harness metadata to attach to the tool call part.
     */
    harnessMetadata?: HarnessV2Metadata;
  }): Extract<HarnessV2StreamPart, { type: 'tool-call' }>;
};

/**
 * Name of the tool that Claude Code gives the model when a query asks for
 * structured output. The model ends the turn with a call of it, whose input
 * is the output.
 */
export const CLAUDE_CODE_STRUCTURED_OUTPUT_TOOL_NAME = 'StructuredOutput';

/**
 * Kind of an open content block of the streamed assistant message.
 */
type OpenBlock = {
  /**
   * Kind of the block. `output` is a call of the structured output tool,
   * whose input is streamed as text.
   */
  type: 'text' | 'reasoning' | 'tool' | 'output';

  /**
   * Stream part ID of the block: the tool call ID for tool calls.
   */
  id: string;
};

/**
 * Text block that is held back until its message ends.
 */
type HeldBackText = {
  /**
   * Stream part ID of the block.
   */
  id: string;

  /**
   * Text of the block so far.
   */
  text: string;
};

/**
 * Maximum number of UTF-8 bytes of structured-output text that the translator
 * holds back at once, across all blocks of a message.
 *
 * A structured output is one JSON document that the model returns, so a
 * realistic answer is far smaller than this: even the longest response a model
 * can return stays under a megabyte of JSON. Text this large is not a
 * structured output the adapter must keep, while the limit keeps the host from
 * holding the text that a sandboxed process can stream as many small deltas of
 * a block it never ends: the guard on a stdout protocol line bounds a single
 * line, not the text a message accumulates. The text of a message is dropped
 * when the message ends or hands off to a tool, so this is also the most the
 * host holds for a turn. It is of the same order as the other bounds this
 * adapter puts on data from the sandbox.
 */
const MAX_HELD_BACK_TEXT_BYTES = 4 * 1024 * 1024;

/**
 * Maximum cumulative UTF-8 bytes of streamed delta text (`text-delta`,
 * `reasoning-delta`, `tool-input-delta`) emitted during one Claude Code query.
 */
const MAX_EMITTED_DELTA_BYTES = 32 * 1024 * 1024;

/**
 * Maximum number of streamed delta parts (`text-delta`, `reasoning-delta`,
 * `tool-input-delta`) emitted during one Claude Code query.
 */
const MAX_EMITTED_DELTA_COUNT = 200_000;

/**
 * Error thrown when a Claude Code query exceeds its host-side stream output
 * byte budget. The drive terminates the subprocess and fails the turn.
 */
export class ClaudeCodeStreamOutputLimitError extends Error {
  /**
   * Creates the error with the message that names the exceeded limit.
   */
  constructor(options: { message: string }) {
    super(options.message);
    this.name = 'ClaudeCodeStreamOutputLimitError';
  }
}

/**
 * Error thrown when the structured-output text that the translator holds back
 * exceeds what the host keeps for it, e.g. when the Claude Code process in the
 * sandbox streams more text or more text blocks than a message may have. The
 * drive fails the turn when it catches it.
 */
export class ClaudeCodeStructuredOutputLimitError extends ClaudeCodeStreamOutputLimitError {
  /**
   * Creates the error with the message that names the exceeded limit.
   */
  constructor(options: { message: string }) {
    super(options);
    this.name = 'ClaudeCodeStructuredOutputLimitError';
  }
}

/**
 * Creates a translator for one Claude Code query. Text and reasoning come from
 * the streamed events (`includePartialMessages`); complete tool calls come
 * from the assistant messages. Messages of subagents are skipped.
 */
export function createClaudeCodeStreamPartTranslator(options: {
  /**
   * Returns the tool name the host knows for a tool name of Claude Code.
   */
  toToolName: (claudeToolName: string) => string;

  /**
   * Whether a host tool name refers to one of the harness's built-in tools.
   */
  isBuiltinTool: (toolName: string) => boolean;

  /**
   * Whether the query asks for structured output. The call of the structured
   * output tool then becomes the text, and other text is held back until its
   * message ends: a message that hands off to a tool is not the answer, so
   * its text is dropped, the way the Anthropic provider treats the text
   * around its JSON response tool.
   */
  structuredOutput?: boolean;

  /**
   * Whether to forward subagent messages (`parent_tool_use_id != null`) as
   * `raw` stream parts. Defaults to `false`.
   */
  forwardSubagentText?: boolean;

  /**
   * Maximum number of UTF-8 bytes of structured-output text to hold back at
   * once. Defaults to 4 MiB.
   */
  maxHeldBackTextBytes?: number;

  /**
   * Maximum cumulative UTF-8 bytes of streamed deltas emitted across one query.
   * Defaults to 32 MiB.
   */
  maxEmittedDeltaBytes?: number;

  /**
   * Maximum number of streamed delta parts emitted across one query.
   * Defaults to 200,000.
   */
  maxEmittedDeltaCount?: number;
}): ClaudeCodeStreamPartTranslator {
  const {
    toToolName,
    isBuiltinTool,
    structuredOutput = false,
    forwardSubagentText = false,
    maxHeldBackTextBytes = MAX_HELD_BACK_TEXT_BYTES,
    maxEmittedDeltaBytes = MAX_EMITTED_DELTA_BYTES,
    maxEmittedDeltaCount = MAX_EMITTED_DELTA_COUNT,
  } = options;
  const MAX_OPEN_BLOCKS = 1024;
  let emittedDeltaBytes = 0;
  let emittedDeltaCount = 0;

  function recordEmittedDelta(text: unknown): void {
    const deltaText = String(text);
    const bytes = Math.max(1, Buffer.byteLength(deltaText, 'utf8'));
    if (emittedDeltaCount + 1 > maxEmittedDeltaCount) {
      throw new ClaudeCodeStreamOutputLimitError({
        message: `Claude Code streamed output exceeded the maximum of ${maxEmittedDeltaCount} delta parts.`,
      });
    }
    if (emittedDeltaBytes + bytes > maxEmittedDeltaBytes) {
      throw new ClaudeCodeStreamOutputLimitError({
        message: `Claude Code streamed output exceeded the maximum size of ${maxEmittedDeltaBytes} bytes.`,
      });
    }
    emittedDeltaCount += 1;
    emittedDeltaBytes += bytes;
  }
  const openBlocks = new Map<number, OpenBlock>();
  const openToolBlockIndexById = new Map<string, number>();
  const heldBackText: HeldBackText[] = [];
  const heldBackTextByIndex = new Map<number, HeldBackText>();
  let heldBackTextBytes = 0;
  let messageId = '';
  let stopReason: string | null | undefined;

  /**
   * Drops the text of the held-back blocks, releasing the bytes it counts.
   */
  function dropHeldBackText(): void {
    heldBackText.length = 0;
    heldBackTextByIndex.clear();
    heldBackTextBytes = 0;
  }

  /**
   * Opens a block, forgetting the tool call of the block that it replaces at
   * the index, so that a stream that starts blocks at one index without
   * ending them keeps no more tool calls than it has open blocks.
   */
  function openBlock(options: { index: number; block: OpenBlock }): void {
    const previous = openBlocks.get(options.index);
    if (previous?.type === 'tool') {
      openToolBlockIndexById.delete(previous.id);
    }
    openBlocks.set(options.index, options.block);
  }

  function toolCall(call: {
    toolCallId: string;
    claudeToolName: string;
    input: unknown;
    harnessMetadata?: HarnessV2Metadata;
  }): Extract<HarnessV2StreamPart, { type: 'tool-call' }> {
    if (call.claudeToolName === CLAUDE_CODE_NATIVE_QUESTION_TOOL_NAME) {
      const translated = toHarnessQuestionsInput({ nativeInput: call.input });
      return {
        type: 'tool-call',
        toolCallId: call.toolCallId,
        toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
        input: JSON.stringify(translated ?? {}),
        ...(call.harnessMetadata != null && {
          harnessMetadata: call.harnessMetadata,
        }),
      };
    }
    const toolName = toToolName(call.claudeToolName);
    const part: Extract<HarnessV2StreamPart, { type: 'tool-call' }> = {
      type: 'tool-call',
      toolCallId: call.toolCallId,
      toolName,
      input: JSON.stringify(call.input ?? {}),
      ...(call.harnessMetadata != null && {
        harnessMetadata: call.harnessMetadata,
      }),
    };
    if (isBuiltinTool(toolName)) part.harnessExecuted = true;
    return part;
  }

  function translateStreamEvent(
    event: Extract<SDKMessage, { type: 'stream_event' }>['event'],
  ): HarnessV2StreamPart[] {
    switch (event.type) {
      case 'message_start': {
        messageId = event.message.id;
        openBlocks.clear();
        openToolBlockIndexById.clear();
        dropHeldBackText();
        stopReason = undefined;
        return [];
      }
      case 'content_block_start': {
        if (
          openBlocks.size >= MAX_OPEN_BLOCKS &&
          !openBlocks.has(event.index)
        ) {
          return [];
        }
        const block = event.content_block;
        const id = `${messageId}:${event.index}`;
        if (
          structuredOutput &&
          block.type !== 'text' &&
          block.type !== 'thinking' &&
          block.type !== 'redacted_thinking'
        ) {
          dropHeldBackText();
        }
        if (block.type === 'text') {
          openBlock({ index: event.index, block: { type: 'text', id } });
          if (structuredOutput) {
            if (heldBackTextByIndex.has(event.index)) return [];
            /*
             * Each held-back block takes memory besides its text, so a message
             * holds back as many blocks as it may have open at once: a process
             * that streams empty blocks of one message without end would
             * otherwise grow the host without adding any text to the budget
             * below.
             */
            if (heldBackText.length >= MAX_OPEN_BLOCKS) {
              throw new ClaudeCodeStructuredOutputLimitError({
                message: `Claude Code structured output held back more than the maximum of ${MAX_OPEN_BLOCKS} text blocks.`,
              });
            }
            const held = { id, text: '' };
            heldBackText.push(held);
            heldBackTextByIndex.set(event.index, held);
            return [];
          }
          return [{ type: 'text-start', id }];
        }
        if (block.type === 'thinking') {
          openBlock({ index: event.index, block: { type: 'reasoning', id } });
          return [{ type: 'reasoning-start', id }];
        }
        if (
          block.type === 'tool_use' &&
          block.name === CLAUDE_CODE_STRUCTURED_OUTPUT_TOOL_NAME
        ) {
          openBlock({ index: event.index, block: { type: 'output', id } });
          return [{ type: 'text-start', id }];
        }
        if (
          block.type === 'tool_use' &&
          block.name === CLAUDE_CODE_NATIVE_QUESTION_TOOL_NAME
        ) {
          return [];
        }
        if (block.type === 'tool_use') {
          const toolName = toToolName(block.name);
          openBlock({
            index: event.index,
            block: { type: 'tool', id: block.id },
          });
          openToolBlockIndexById.set(block.id, event.index);
          const part: Extract<
            HarnessV2StreamPart,
            { type: 'tool-input-start' }
          > = { type: 'tool-input-start', id: block.id, toolName };
          if (isBuiltinTool(toolName)) part.harnessExecuted = true;
          return [part];
        }
        return [];
      }
      case 'content_block_delta': {
        const block = openBlocks.get(event.index);
        if (block == null) return [];
        const delta = event.delta;
        if (delta.type === 'text_delta' && block.type === 'text') {
          const held = heldBackTextByIndex.get(event.index);
          if (held != null) {
            /* A malformed message can carry a text that is not a string. */
            const text = String(delta.text);
            const textBytes = Buffer.byteLength(text, 'utf8');
            if (heldBackTextBytes + textBytes > maxHeldBackTextBytes) {
              throw new ClaudeCodeStructuredOutputLimitError({
                message: `Claude Code structured output text exceeded the maximum size of ${maxHeldBackTextBytes} bytes.`,
              });
            }
            heldBackTextBytes += textBytes;
            held.text += text;
            return [];
          }
          recordEmittedDelta(delta.text);
          return [{ type: 'text-delta', id: block.id, delta: delta.text }];
        }
        if (delta.type === 'input_json_delta' && block.type === 'output') {
          recordEmittedDelta(delta.partial_json);
          return [
            { type: 'text-delta', id: block.id, delta: delta.partial_json },
          ];
        }
        if (delta.type === 'thinking_delta' && block.type === 'reasoning') {
          recordEmittedDelta(delta.thinking);
          return [
            { type: 'reasoning-delta', id: block.id, delta: delta.thinking },
          ];
        }
        if (delta.type === 'input_json_delta' && block.type === 'tool') {
          recordEmittedDelta(delta.partial_json);
          return [
            {
              type: 'tool-input-delta',
              id: block.id,
              delta: delta.partial_json,
            },
          ];
        }
        return [];
      }
      case 'content_block_stop': {
        const block = openBlocks.get(event.index);
        if (block == null) return [];
        openBlocks.delete(event.index);
        if (block.type === 'tool') {
          openToolBlockIndexById.delete(block.id);
        }
        switch (block.type) {
          case 'text':
            return heldBackTextByIndex.has(event.index)
              ? []
              : [{ type: 'text-end', id: block.id }];
          case 'reasoning':
            return [{ type: 'reasoning-end', id: block.id }];
          case 'tool':
            return [{ type: 'tool-input-end', id: block.id }];
          case 'output':
            return [{ type: 'text-end', id: block.id }];
        }
      }
      case 'message_delta': {
        stopReason = event.delta.stop_reason;
        return [];
      }
      case 'message_stop': {
        const answer =
          stopReason === 'tool_use' || stopReason === 'pause_turn'
            ? []
            : heldBackText.filter(held => held.text.length > 0);
        dropHeldBackText();
        return answer.flatMap(({ id, text }): HarnessV2StreamPart[] => [
          { type: 'text-start', id },
          { type: 'text-delta', id, delta: text },
          { type: 'text-end', id },
        ]);
      }
      default:
        return [];
    }
  }

  /**
   * Ends the input stream of a tool call that Claude Code reports complete.
   * Claude Code runs the call before it streams the block's end, so the end
   * is emitted here and the later block end is ignored.
   */
  function closeToolInput(toolCallId: string): HarnessV2StreamPart[] {
    const index = openToolBlockIndexById.get(toolCallId);
    if (index === undefined) return [];
    openToolBlockIndexById.delete(toolCallId);
    openBlocks.delete(index);
    return [{ type: 'tool-input-end', id: toolCallId }];
  }

  return {
    translate(message) {
      if (
        message.type === 'system' &&
        (message.subtype === 'init' || message.subtype === 'status')
      ) {
        const rawValue: {
          type: 'system';
          subtype: 'init' | 'status';
          permissionMode?: string;
        } = {
          type: 'system',
          subtype: message.subtype,
        };
        if (message.permissionMode != null) {
          rawValue.permissionMode = message.permissionMode;
        }
        return [{ type: 'raw', rawValue }];
      }
      if (message.type === 'system' && message.subtype === 'task_progress') {
        return [{ type: 'raw', rawValue: toJSONValue({ value: message }) }];
      }
      if (message.type === 'rate_limit_event') {
        return [{ type: 'raw', rawValue: toJSONValue({ value: message }) }];
      }
      if (
        forwardSubagentText &&
        'parent_tool_use_id' in message &&
        message.parent_tool_use_id != null
      ) {
        return [{ type: 'raw', rawValue: toJSONValue({ value: message }) }];
      }
      if (message.type === 'stream_event') {
        return message.parent_tool_use_id == null
          ? translateStreamEvent(message.event)
          : [];
      }
      if (message.type === 'assistant' && message.parent_tool_use_id == null) {
        return message.message.content.flatMap(
          (block): HarnessV2StreamPart[] => {
            if (
              block.type !== 'tool_use' ||
              block.name === CLAUDE_CODE_STRUCTURED_OUTPUT_TOOL_NAME
            ) {
              return [];
            }
            return [
              ...closeToolInput(block.id),
              toolCall({
                toolCallId: block.id,
                claudeToolName: block.name,
                input: block.input,
              }),
            ];
          },
        );
      }
      return [];
    },
    toolCall,
  };
}
