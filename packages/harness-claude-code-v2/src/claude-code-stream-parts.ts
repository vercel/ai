import type { HarnessV2StreamPart } from '@ai-sdk/harness';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';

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
  }): Extract<HarnessV2StreamPart, { type: 'tool-call' }>;
};

/**
 * Kind of an open content block of the streamed assistant message.
 */
type OpenBlock = {
  /**
   * Kind of the block.
   */
  type: 'text' | 'reasoning' | 'tool';

  /**
   * Stream part ID of the block: the tool call ID for tool calls.
   */
  id: string;
};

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
}): ClaudeCodeStreamPartTranslator {
  const { toToolName, isBuiltinTool } = options;
  const openBlocks = new Map<number, OpenBlock>();
  let messageId = '';

  function toolCall(call: {
    toolCallId: string;
    claudeToolName: string;
    input: unknown;
  }): Extract<HarnessV2StreamPart, { type: 'tool-call' }> {
    const toolName = toToolName(call.claudeToolName);
    const part: Extract<HarnessV2StreamPart, { type: 'tool-call' }> = {
      type: 'tool-call',
      toolCallId: call.toolCallId,
      toolName,
      input: JSON.stringify(call.input ?? {}),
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
        return [];
      }
      case 'content_block_start': {
        const block = event.content_block;
        const id = `${messageId}:${event.index}`;
        if (block.type === 'text') {
          openBlocks.set(event.index, { type: 'text', id });
          return [{ type: 'text-start', id }];
        }
        if (block.type === 'thinking') {
          openBlocks.set(event.index, { type: 'reasoning', id });
          return [{ type: 'reasoning-start', id }];
        }
        if (block.type === 'tool_use') {
          const toolName = toToolName(block.name);
          openBlocks.set(event.index, { type: 'tool', id: block.id });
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
          return [{ type: 'text-delta', id: block.id, delta: delta.text }];
        }
        if (delta.type === 'thinking_delta' && block.type === 'reasoning') {
          return [
            { type: 'reasoning-delta', id: block.id, delta: delta.thinking },
          ];
        }
        if (delta.type === 'input_json_delta' && block.type === 'tool') {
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
        switch (block.type) {
          case 'text':
            return [{ type: 'text-end', id: block.id }];
          case 'reasoning':
            return [{ type: 'reasoning-end', id: block.id }];
          case 'tool':
            return [{ type: 'tool-input-end', id: block.id }];
        }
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
    for (const [index, block] of openBlocks) {
      if (block.type === 'tool' && block.id === toolCallId) {
        openBlocks.delete(index);
        return [{ type: 'tool-input-end', id: toolCallId }];
      }
    }
    return [];
  }

  return {
    translate(message) {
      if (message.type === 'stream_event') {
        return message.parent_tool_use_id == null
          ? translateStreamEvent(message.event)
          : [];
      }
      if (message.type === 'assistant' && message.parent_tool_use_id == null) {
        return message.message.content.flatMap(
          (block): HarnessV2StreamPart[] => {
            if (block.type !== 'tool_use') return [];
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
