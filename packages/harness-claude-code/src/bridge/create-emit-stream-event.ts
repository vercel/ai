import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '@ai-sdk/harness/bridge';
import { HOST_TOOL_PREFIX, resolveHostToolName } from './host-tool-names';

type Emit = (message: Record<string, unknown>) => void;

export type ClaudeMessage = {
  type?: string;
  subtype?: string;
  session_id?: string;
  permissionMode?: string;
  parent_tool_use_id?: string | null;
  model?: string;
  error?: string;
  error_status?: number | null;
  attempt?: number;
  max_retries?: number;
  retry_delay_ms?: number;
  patch?: { status?: string; error?: string };
  compact_metadata?: {
    trigger: 'manual' | 'auto';
    pre_tokens?: number;
    post_tokens?: number;
  };
  event?: {
    type?: string;
    index?: number;
    usage?: Record<string, unknown>;
    message?: {
      usage?: Record<string, unknown>;
    };
    content_block?: {
      type?: string;
      id?: string;
      name?: string;
    };
    delta?: {
      type?: string;
      text?: string;
      thinking?: string;
      partial_json?: string;
    };
  };
  message?: {
    content?: string | ReadonlyArray<MessageBlock>;
    usage?: Record<string, unknown>;
  };
  result?: string;
  /** Result-message error flags; distinct from `error_status` (`api_retry`). */
  is_error?: boolean;
  api_error_status?: number | null;
  errors?: ReadonlyArray<string>;
  usage?: Record<string, unknown>;
  total_cost_usd?: number;
  structured_output?: unknown;
  tool_use_result?: unknown;
  terminal_reason?: string;
  deferred_tool_use?: {
    id: string;
    name: string;
    input: Record<string, unknown>;
  };
};

type MessageBlock = {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
};

export type ClaudeStreamEventState = {
  /*
   * Map of native tool-use id → tool name. Claude assistant messages emit
   * `tool_use` blocks with both `id` and `name`; the matching `tool_result`
   * block on a later user message carries only `tool_use_id`, so without this
   * map the tool-result event would have to emit `toolName: 'unknown'`.
   */
  nativeToolCallNames: Map<string, string>;
  approvalRequestedToolUseIds: Set<string>;
  partialBlocks: Map<number, PartialBlock>;
  stepUsage: Record<string, unknown> | undefined;
  pendingStepToolUseIds: Set<string>;
  pendingStepAssistantUsage: Record<string, unknown> | undefined;
  pendingStepDeltaUsage: Record<string, unknown> | undefined;
  pendingStepUsage: Record<string, unknown> | undefined;
  pendingResponseUsage: Record<string, unknown> | undefined;
  responseOpen: boolean;
  stepOpen: boolean;
  /*
   * Host-tool calls reported by Claude. The MCP handler normally emits its own
   * `tool-call`/`tool-result` pair, but MCP input validation can reject a call
   * before that handler runs. Retaining the call lets the mapper report that
   * rejected attempt when the corresponding SDK result arrives.
   */
  mcpToolCalls: Map<string, { toolName: string; input: unknown }>;
  /*
   * Host-tool calls that reached the MCP handler. These records let the SDK
   * result mapper suppress the duplicate native result. Input-based matching
   * preserves deduplication when Claude omits or changes the tool-use metadata.
   */
  mcpHandlerCalls: Map<
    string,
    { toolName: string; input: unknown; toolUseId?: string }
  >;
  externalMcpToolUseIds: Set<string>;
  structuredOutputToolUseIds: Set<string>;
  observedTerminalError: string | undefined;
  /*
   * Tool calls of the open step whose progress depends on the host: host
   * tools waiting for their result, permission prompts waiting for a
   * decision, and questions waiting for an answer. A waiting call can block
   * dispatch of other calls in the response, so the mapper must allow a host
   * pause even when those queued calls are not themselves waiting yet. The
   * step stays open until the regular `finish-step`.
   */
  hostInputWaitingToolUseIds: Set<string>;
  earlyFinishStepToolUseIds: Set<string>;
  emittedToolCallIds: Set<string>;
  /*
   * Tool calls of a step that a host-input `finish-step` has closed. The host
   * may end its stream at that boundary and continue the turn in a new stream
   * that does not know these calls, so a later approval request for one of
   * them must emit its `tool-call` again.
   */
  hostInputPausedToolCallIds: Set<string>;
  /*
   * Claude reports each `tool_use` block of a response separately, and may
   * start executing a tool before the response finishes streaming. An early
   * `finish-step` is held back until the response ends, so it covers every
   * tool call of that response.
   */
  modelResponseStreaming: boolean;
};

type PartialBlock =
  | { id: string; kind: 'text' | 'thinking' }
  | { id: string; kind: 'tool-input' };

export function createClaudeStreamEventState(): ClaudeStreamEventState {
  return {
    nativeToolCallNames: new Map(),
    approvalRequestedToolUseIds: new Set(),
    partialBlocks: new Map(),
    stepUsage: undefined,
    pendingStepToolUseIds: new Set(),
    pendingStepAssistantUsage: undefined,
    pendingStepDeltaUsage: undefined,
    pendingStepUsage: undefined,
    pendingResponseUsage: undefined,
    responseOpen: false,
    stepOpen: false,
    mcpToolCalls: new Map(),
    mcpHandlerCalls: new Map(),
    externalMcpToolUseIds: new Set(),
    structuredOutputToolUseIds: new Set(),
    observedTerminalError: undefined,
    hostInputWaitingToolUseIds: new Set(),
    earlyFinishStepToolUseIds: new Set(),
    emittedToolCallIds: new Set(),
    hostInputPausedToolCallIds: new Set(),
    modelResponseStreaming: false,
  };
}

const UNRECOVERABLE_API_RETRY_STATUSES = new Set([401, 403, 404]);
const RAW_TASK_MESSAGE_SUBTYPES = new Set([
  'background_tasks_changed',
  'task_started',
  'task_progress',
  'task_updated',
  'task_notification',
]);

export function isExternalMcpTool(nativeName: string): boolean {
  return (
    nativeName.startsWith('mcp__') && !nativeName.startsWith(HOST_TOOL_PREFIX)
  );
}

export function createEmitStreamEvent({
  state,
  emit,
  emitWarning,
  emitTerminalError,
  onCompactionBoundary,
  toCommonName,
  toHostToolName = resolveHostToolName,
  acceptsHostToolInput = () => true,
}: {
  state: ClaudeStreamEventState;
  emit: Emit;
  emitWarning: (warning: { message: string }) => void;
  emitTerminalError: (message: string | undefined) => void;
  onCompactionBoundary: (boundary: {
    trigger: 'manual' | 'auto';
    tokensBefore?: number;
    tokensAfter?: number;
  }) => void;
  toCommonName: (nativeName: string) => string;
  toHostToolName?: (nativeName: string) => string | undefined;
  /**
   * Whether the MCP server that exposes the host tools accepts this input.
   * The server rejects other input without asking the host for a result.
   */
  acceptsHostToolInput?: (toolCall: {
    toolName: string;
    input: unknown;
  }) => boolean;
}): (event: ClaudeMessage) => void {
  let streamStarted = false;

  return msg => {
    const type = msg.type;

    // Emit `stream-start` once, on the first message, carrying the model the
    // CLI resolved to (the `system`/`init` message reports it — this is the
    // default model when none was configured).
    /*
     * `command_lifecycle` frames are skipped here. The CLI's stdin reader
     * forwards them (e.g. `queued` and `started` for the prompt) straight to
     * the output stream, independently of the engine that yields
     * `system`/`init` at the start of each turn, so they can arrive before
     * `init`. They produce no stream parts.
     */
    if (!streamStarted && type !== 'command_lifecycle') {
      const initModel =
        type === 'system' &&
        msg.subtype === 'init' &&
        typeof (msg as { model?: unknown }).model === 'string'
          ? (msg as { model: string }).model
          : undefined;
      emit({
        type: 'stream-start',
        ...(initModel ? { modelId: initModel } : {}),
      });
      streamStarted = true;
    }

    if (
      type === 'system' &&
      (msg.subtype === 'init' || msg.subtype === 'status')
    ) {
      // Expose resume metadata without forwarding the large init payload
      // (tools, MCP servers, skills, plugins, and other session metadata).
      emit({
        type: 'raw',
        rawValue: {
          type,
          subtype: msg.subtype,
          ...(msg.subtype === 'init' &&
          typeof msg.session_id === 'string' &&
          msg.session_id.length > 0
            ? { sessionId: msg.session_id }
            : {}),
          ...(msg.permissionMode != null
            ? { permissionMode: msg.permissionMode }
            : {}),
        },
      });
      return;
    }

    if (type === 'system' && msg.subtype === 'api_retry') {
      if (
        typeof msg.error_status === 'number' &&
        UNRECOVERABLE_API_RETRY_STATUSES.has(msg.error_status)
      ) {
        emitTerminalError(
          `HTTP ${msg.error_status}: ${msg.error ?? 'provider request failed'}`,
        );
        return;
      }

      emitWarning({ message: formatApiRetryWarning(msg) });
      return;
    }

    if (typeof msg.error === 'string' && msg.error.trim()) {
      state.observedTerminalError = msg.error.trim();
    }

    if (
      type === 'auth_status' &&
      typeof msg.error === 'string' &&
      msg.error.trim()
    ) {
      emitTerminalError(msg.error);
      return;
    }

    if (
      type === 'system' &&
      msg.subtype === 'task_updated' &&
      msg.patch?.status === 'failed' &&
      typeof msg.patch.error === 'string'
    ) {
      emitTerminalError(msg.patch.error);
      return;
    }

    if (type === 'system' && msg.subtype === 'compact_boundary') {
      const meta = msg.compact_metadata;
      if (meta) {
        onCompactionBoundary({
          trigger: meta.trigger,
          ...(typeof meta.pre_tokens === 'number'
            ? { tokensBefore: meta.pre_tokens }
            : {}),
          ...(typeof meta.post_tokens === 'number'
            ? { tokensAfter: meta.post_tokens }
            : {}),
        });
      }
      return;
    }

    if (
      type === 'tool_progress' ||
      type === 'rate_limit_event' ||
      (type === 'system' &&
        msg.subtype != null &&
        RAW_TASK_MESSAGE_SUBTYPES.has(msg.subtype))
    ) {
      emit({ type: 'raw', rawValue: msg });
      return;
    }

    // Messages emitted by a Task-tool subagent carry the parent tool-use id.
    // Forward them for correlation and nested rendering, but do not map them
    // into regular stream parts or let them affect the parent step.
    if (msg.parent_tool_use_id != null) {
      emit({ type: 'raw', rawValue: msg });
      // A subagent's host tool call is answered here, outside the parent's
      // steps, so its handler record goes with its result. Left behind, it
      // matched a later identical call of the parent by name and input, and
      // that call never reached the host.
      const content = msg.message?.content;
      if (type === 'user' && Array.isArray(content)) {
        for (const block of content) {
          if (
            block.type === 'tool_result' &&
            typeof block.tool_use_id === 'string'
          ) {
            state.mcpHandlerCalls.delete(block.tool_use_id);
          }
        }
      }
      return;
    }

    if (type === 'stream_event') {
      handleStreamEvent({
        event: msg.event,
        message: msg,
        state,
        send: emit,
        toCommonName,
        toHostToolName,
      });
      return;
    }

    const messageContent = msg.message?.content;
    if (type === 'assistant' && Array.isArray(messageContent)) {
      const usage = isRecord(msg.message?.usage)
        ? msg.message.usage
        : undefined;
      const toolUseIds: string[] = [];
      let opensStep = false;
      for (const block of messageContent) {
        if (
          block.type === 'tool_use' &&
          typeof block.id === 'string' &&
          typeof block.name === 'string'
        ) {
          toolUseIds.push(block.id);
          if (block.name === 'StructuredOutput') {
            state.structuredOutputToolUseIds.add(block.id);
            continue;
          }
          const hostToolName = toHostToolName(block.name);
          if (hostToolName !== undefined) {
            state.pendingStepToolUseIds.add(block.id);
            state.mcpToolCalls.set(block.id, {
              toolName: hostToolName,
              input: block.input ?? {},
            });
            opensStep = true;
            const handlerCallId = findMcpHandlerCallId({
              state,
              toolCallId: block.id,
              toolCall: state.mcpToolCalls.get(block.id)!,
            });
            if (handlerCallId != null) {
              state.mcpHandlerCalls.get(handlerCallId)!.toolUseId = block.id;
              state.emittedToolCallIds.add(block.id);
              continue;
            }
            /*
             * The host starts executing a tool as soon as it sees the call. A
             * call the MCP server is going to reject must not get that far:
             * it is reported together with its error result, as a call the
             * host was never asked to execute.
             */
            if (
              !acceptsHostToolInput({
                toolName: hostToolName,
                input: block.input ?? {},
              })
            ) {
              continue;
            }
            state.hostInputWaitingToolUseIds.add(block.id);
            if (!state.emittedToolCallIds.has(block.id)) {
              state.emittedToolCallIds.add(block.id);
              emit({
                type: 'tool-call',
                toolCallId: block.id,
                toolName: hostToolName,
                input: JSON.stringify(block.input ?? {}),
                providerExecuted: false,
              });
            }
            continue;
          }
          state.nativeToolCallNames.set(block.id, block.name);
          if (block.name === 'AskUserQuestion') {
            state.pendingStepToolUseIds.add(block.id);
            opensStep = true;
            continue;
          }
          const dynamic = isExternalMcpTool(block.name);
          if (dynamic) state.externalMcpToolUseIds.add(block.id);
          state.pendingStepToolUseIds.add(block.id);
          opensStep = true;
          if (state.emittedToolCallIds.has(block.id)) continue;
          state.emittedToolCallIds.add(block.id);
          emit({
            type: 'tool-call',
            toolCallId: block.id,
            toolName: toCommonName(block.name),
            nativeName: block.name,
            input: JSON.stringify(block.input ?? {}),
            providerExecuted: true,
            ...(dynamic ? { dynamic: true } : {}),
          });
        }
      }
      if (opensStep || toolUseIds.length === 0) {
        state.stepOpen = true;
        if (usage) {
          state.pendingStepAssistantUsage = usage;
          updatePendingStepUsage(state);
        }
        if (state.hostInputWaitingToolUseIds.size > 0) {
          closeStepIfReady({ state, emit });
        }
      }
      return;
    }

    if (type === 'user' && Array.isArray(messageContent)) {
      const toolResultBlocks = messageContent.filter(
        block => block.type === 'tool_result',
      );
      const toolUseResult =
        toolResultBlocks.length === 1 ? msg.tool_use_result : undefined;

      for (const block of messageContent) {
        if (
          block.type === 'tool_result' &&
          typeof block.tool_use_id === 'string'
        ) {
          if (state.structuredOutputToolUseIds.delete(block.tool_use_id)) {
            continue;
          }
          const mcpToolCall = state.mcpToolCalls.get(block.tool_use_id);
          if (mcpToolCall != null) {
            const handlerReportedCall = takeMcpHandlerCall({
              state,
              toolCallId: block.tool_use_id,
              toolCall: mcpToolCall,
            });
            state.mcpToolCalls.delete(block.tool_use_id);
            state.pendingStepToolUseIds.delete(block.tool_use_id);
            state.hostInputWaitingToolUseIds.delete(block.tool_use_id);
            if (handlerReportedCall) {
              continue;
            }

            const isError = !!block.is_error;
            const result =
              toolUseResult !== undefined
                ? toolUseResult
                : resolveToolResult({
                    toolName: mcpToolCall.toolName,
                    dynamic: false,
                    isError,
                    rawContent: block.content,
                  });
            if (!state.emittedToolCallIds.has(block.tool_use_id)) {
              state.emittedToolCallIds.add(block.tool_use_id);
              emit({
                type: 'tool-call',
                toolCallId: block.tool_use_id,
                toolName: mcpToolCall.toolName,
                input: JSON.stringify(mcpToolCall.input),
                /*
                 * MCP rejected this call before asking the host to execute it.
                 */
                providerExecuted: true,
              });
            }
            emit({
              type: 'tool-result',
              toolCallId: block.tool_use_id,
              toolName: mcpToolCall.toolName,
              result,
              isError,
            });
            continue;
          }
          state.approvalRequestedToolUseIds.delete(block.tool_use_id);
          const nativeName =
            state.nativeToolCallNames.get(block.tool_use_id) ?? 'unknown';
          state.nativeToolCallNames.delete(block.tool_use_id);
          const toolName = toCommonName(nativeName);
          const dynamic = state.externalMcpToolUseIds.delete(block.tool_use_id);
          const isError = !!block.is_error;
          const result =
            toolUseResult !== undefined
              ? toolUseResult
              : resolveToolResult({
                  toolName,
                  dynamic,
                  isError,
                  rawContent: block.content,
                });
          emit({
            type: 'tool-result',
            toolCallId: block.tool_use_id,
            toolName,
            result,
            isError,
            ...(dynamic ? { dynamic: true } : {}),
          });
          state.pendingStepToolUseIds.delete(block.tool_use_id);
        }
      }
      closeStepIfReady({ state, emit });
    }
  };
}

function takeMcpHandlerCall({
  state,
  toolCallId,
  toolCall,
}: {
  state: ClaudeStreamEventState;
  toolCallId: string;
  toolCall: { toolName: string; input: unknown };
}): boolean {
  const handlerCallId = findMcpHandlerCallId({ state, toolCallId, toolCall });
  if (handlerCallId != null) return state.mcpHandlerCalls.delete(handlerCallId);

  const matchingHandlerCallIds = Array.from(state.mcpHandlerCalls)
    .filter(([, handlerCall]) => handlerCall.toolName === toolCall.toolName)
    .map(([handlerCallId]) => handlerCallId);
  const matchingToolCallCount = Array.from(state.mcpToolCalls.values()).filter(
    pendingCall => pendingCall.toolName === toolCall.toolName,
  ).length;
  if (
    matchingHandlerCallIds.length > 0 &&
    matchingHandlerCallIds.length === matchingToolCallCount
  ) {
    return state.mcpHandlerCalls.delete(matchingHandlerCallIds[0]);
  }
  return false;
}

function findMcpHandlerCallId({
  state,
  toolCallId,
  toolCall,
}: {
  state: ClaudeStreamEventState;
  toolCallId: string;
  toolCall: { toolName: string; input: unknown };
}): string | undefined {
  if (state.mcpHandlerCalls.has(toolCallId)) return toolCallId;

  for (const [handlerCallId, handlerCall] of state.mcpHandlerCalls) {
    if (
      (handlerCall.toolUseId != null && handlerCall.toolUseId !== toolCallId) ||
      (handlerCallId !== toolCallId && state.mcpToolCalls.has(handlerCallId))
    )
      continue;
    if (
      handlerCall.toolName === toolCall.toolName &&
      isDeepStrictEqual(handlerCall.input, toolCall.input)
    ) {
      return handlerCallId;
    }
  }

  return undefined;
}

export function markWaitingOnHostInput({
  state,
  emit,
  toolUseId,
}: {
  state: ClaudeStreamEventState;
  emit: Emit;
  toolUseId: string;
}): void {
  state.stepOpen = true;
  state.pendingStepToolUseIds.add(toolUseId);
  state.hostInputWaitingToolUseIds.add(toolUseId);
  closeStepIfReady({ state, emit });
}

export function clearWaitingOnHostInput({
  state,
  toolUseId,
}: {
  state: ClaudeStreamEventState;
  toolUseId: string;
}): void {
  state.hostInputWaitingToolUseIds.delete(toolUseId);
}

/*
 * Resolves the `tool_use` id of a host tool call that reached the MCP
 * handler. Claude normally passes the id as request metadata; otherwise the
 * handler call is matched to a reported host tool call with the same name and
 * input that is not yet waiting on the host.
 */
export function resolveMcpHandlerToolUseId({
  state,
  metadataToolUseId,
  toolName,
  input,
}: {
  state: ClaudeStreamEventState;
  metadataToolUseId: string | undefined;
  toolName: string;
  input: unknown;
}): string | undefined {
  if (metadataToolUseId != null) return metadataToolUseId;
  for (const [toolUseId, toolCall] of state.mcpToolCalls) {
    if (
      !state.mcpHandlerCalls.has(toolUseId) &&
      toolCall.toolName === toolName &&
      isDeepStrictEqual(toolCall.input, input)
    ) {
      return toolUseId;
    }
  }
  return undefined;
}

export function emitFinishStep({
  state,
  emit,
  usage,
}: {
  state: ClaudeStreamEventState;
  emit: Emit;
  usage: Record<string, unknown> | undefined;
}): void {
  emit({
    type: 'finish-step',
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: usage ?? defaultUsage(),
  });
  state.stepUsage = usage ?? state.stepUsage;
  state.pendingStepAssistantUsage = undefined;
  state.pendingStepDeltaUsage = undefined;
  state.pendingStepUsage = undefined;
  state.pendingStepToolUseIds = new Set();
  state.earlyFinishStepToolUseIds = new Set();
  state.stepOpen = false;
}

function closeStepIfReady({
  state,
  emit,
}: {
  state: ClaudeStreamEventState;
  emit: Emit;
}): void {
  if (!state.stepOpen || state.responseOpen || state.partialBlocks.size > 0) {
    return;
  }
  if (state.pendingStepToolUseIds.size === 0) {
    emitFinishStep({ state, emit, usage: state.pendingStepUsage });
    return;
  }
  emitEarlyFinishStepIfReady({ state, emit });
}

function emitEarlyFinishStepIfReady({
  state,
  emit,
}: {
  state: ClaudeStreamEventState;
  emit: Emit;
}): void {
  if (
    !state.stepOpen ||
    state.partialBlocks.size > 0 ||
    state.modelResponseStreaming ||
    state.pendingStepToolUseIds.size === 0
  ) {
    return;
  }
  const uncovered = [...state.hostInputWaitingToolUseIds].filter(
    toolUseId =>
      state.pendingStepToolUseIds.has(toolUseId) &&
      !state.earlyFinishStepToolUseIds.has(toolUseId),
  );
  if (uncovered.length === 0) {
    return;
  }
  for (const toolUseId of uncovered) {
    state.earlyFinishStepToolUseIds.add(toolUseId);
  }
  for (const toolUseId of state.pendingStepToolUseIds) {
    state.hostInputPausedToolCallIds.add(toolUseId);
  }
  emit({
    type: 'finish-step',
    finishReason: { unified: 'tool-calls', raw: 'host-input' },
    usage: defaultUsage(),
    harnessMetadata: { 'claude-code': { inferredStep: true } },
  });
}

function formatApiRetryWarning(msg: ClaudeMessage): string {
  const details: string[] = [];
  if (typeof msg.attempt === 'number') {
    const maxRetries =
      typeof msg.max_retries === 'number' ? `/${msg.max_retries}` : '';
    details.push(`attempt ${msg.attempt}${maxRetries}`);
  }
  if (typeof msg.error_status === 'number') {
    details.push(`HTTP ${msg.error_status}`);
  }
  if (typeof msg.retry_delay_ms === 'number') {
    details.push(`retrying in ${msg.retry_delay_ms}ms`);
  }
  if (msg.error) details.push(msg.error);
  return details.length > 0
    ? `Claude Code API retry: ${details.join('; ')}`
    : 'Claude Code API retry';
}

function handleStreamEvent({
  event,
  message,
  state,
  send,
  toCommonName,
  toHostToolName,
}: {
  event: ClaudeMessage['event'] | undefined;
  message: ClaudeMessage;
  state: ClaudeStreamEventState;
  send: Emit;
  toCommonName: (nativeName: string) => string;
  toHostToolName: (nativeName: string) => string | undefined;
}): void {
  if (!event) return;

  if (event.type === 'message_start') {
    state.modelResponseStreaming = true;
    state.pendingResponseUsage = isRecord(event.message?.usage)
      ? event.message.usage
      : undefined;
    state.responseOpen = true;
    return;
  }

  if (event.type === 'message_delta') {
    const usage = isRecord(event.usage) ? event.usage : undefined;
    if (usage) {
      state.pendingResponseUsage = mergeNonNullUsage(
        state.pendingResponseUsage,
        usage,
      );
      state.pendingStepDeltaUsage = mergeNonNullUsage(
        state.pendingStepDeltaUsage,
        usage,
      );
      updatePendingStepUsage(state);
    }
    return;
  }

  if (event.type === 'message_stop') {
    send({
      type: 'raw',
      rawValue: {
        ...message,
        usage: state.pendingResponseUsage ?? {},
      },
    });
    state.pendingResponseUsage = undefined;
    state.modelResponseStreaming = false;
    state.responseOpen = false;
    closeStepIfReady({ state, emit: send });
    return;
  }

  if (typeof event.index !== 'number') return;
  const index = event.index;
  const partialBlocks = state.partialBlocks;

  if (event.type === 'content_block_start') {
    const blockType = event.content_block?.type;
    if (blockType === 'text') {
      const id = randomUUID();
      partialBlocks.set(index, { id, kind: 'text' });
      send({ type: 'text-start', id });
    } else if (blockType === 'thinking') {
      const id = randomUUID();
      partialBlocks.set(index, { id, kind: 'thinking' });
      send({ type: 'reasoning-start', id });
    } else if (
      blockType === 'tool_use' &&
      typeof event.content_block?.id === 'string' &&
      typeof event.content_block.name === 'string'
    ) {
      const id = event.content_block.id;
      const nativeName = event.content_block.name;
      if (nativeName === 'StructuredOutput') {
        return;
      }
      if (nativeName === 'AskUserQuestion') {
        return;
      }
      const hostToolName = toHostToolName(nativeName);
      const dynamic = isExternalMcpTool(nativeName);
      partialBlocks.set(index, { id, kind: 'tool-input' });
      send({
        type: 'tool-input-start',
        id,
        toolName: hostToolName ?? toCommonName(nativeName),
        providerExecuted: hostToolName === undefined,
        ...(dynamic ? { dynamic: true } : {}),
      });
    }
    return;
  }

  if (event.type === 'content_block_delta') {
    const block = partialBlocks.get(index);
    if (!block) return;
    if (
      block.kind === 'text' &&
      event.delta?.type === 'text_delta' &&
      typeof event.delta.text === 'string'
    ) {
      send({ type: 'text-delta', id: block.id, delta: event.delta.text });
    } else if (
      block.kind === 'thinking' &&
      event.delta?.type === 'thinking_delta' &&
      typeof event.delta.thinking === 'string'
    ) {
      send({
        type: 'reasoning-delta',
        id: block.id,
        delta: event.delta.thinking,
      });
    } else if (
      block.kind === 'tool-input' &&
      event.delta?.type === 'input_json_delta' &&
      typeof event.delta.partial_json === 'string'
    ) {
      send({
        type: 'tool-input-delta',
        id: block.id,
        delta: event.delta.partial_json,
      });
    }
    return;
  }

  if (event.type === 'content_block_stop') {
    const block = partialBlocks.get(index);
    if (!block) return;
    partialBlocks.delete(index);
    if (block.kind === 'text') {
      send({ type: 'text-end', id: block.id });
    } else if (block.kind === 'thinking') {
      send({ type: 'reasoning-end', id: block.id });
    } else {
      send({ type: 'tool-input-end', id: block.id });
    }
  }
}

function mergeNonNullUsage(
  current: Record<string, unknown> | undefined,
  update: Record<string, unknown>,
): Record<string, unknown> {
  const merged = { ...current };
  for (const [key, value] of Object.entries(update)) {
    if (value != null) {
      merged[key] = value;
    }
  }
  return merged;
}

function updatePendingStepUsage(state: ClaudeStreamEventState): void {
  const assistantUsage = state.pendingStepAssistantUsage;
  const deltaUsage = state.pendingStepDeltaUsage;
  state.pendingStepUsage = mapUsage(
    assistantUsage || deltaUsage
      ? { ...assistantUsage, ...deltaUsage }
      : undefined,
  );
}

function isTextEntry(entry: unknown): entry is { text?: unknown } {
  return entry != null && typeof entry === 'object' && 'text' in entry;
}

function stringifyContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map(entry =>
        isTextEntry(entry) ? String(entry.text ?? '') : JSON.stringify(entry),
      )
      .join('');
  }
  return JSON.stringify(content);
}

function hasNonTextContent(content: unknown): boolean {
  return Array.isArray(content) && content.some(entry => !isTextEntry(entry));
}

function resolveToolResult({
  toolName,
  dynamic,
  isError,
  rawContent,
}: {
  toolName: string;
  dynamic: boolean;
  isError: boolean;
  rawContent: unknown;
}): unknown {
  /*
   * Claude Code's Bash tool does not report the command's real numeric exit
   * code — the SDK exposes only stdout/stderr text and an is_error flag.
   * Consumers (and the example UI) render bash failures from an `exitCode`
   * field on a structured result, the shape Codex's shell tool provides
   * natively. When Claude omits `tool_use_result`, derive a binary code from
   * is_error: 1 on failure, 0 on success. This fallback is a stand-in for
   * failed/succeeded, not the process's true exit status.
   */
  if (toolName === 'bash') {
    return { exitCode: isError ? 1 : 0, stdout: stringifyContent(rawContent) };
  }
  // Must precede the MCP branch: flattening a non-text block to base64 text
  // is not recoverable by parsing it back.
  if (hasNonTextContent(rawContent)) return rawContent;
  const content = stringifyContent(rawContent);
  return dynamic ? parseMcpToolResult(content) : content;
}

function parseMcpToolResult(content: string): unknown {
  try {
    const parsed = JSON.parse(content);
    // `JSON.parse` also succeeds on scalars; keep those as the string sent.
    return parsed !== null && typeof parsed === 'object' ? parsed : content;
  } catch {
    return content;
  }
}

export function mapUsage(usage: unknown): Record<string, unknown> | undefined {
  if (!usage || typeof usage !== 'object') return undefined;
  const u = usage as {
    input_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
    output_tokens?: number;
  };
  return {
    inputTokens: {
      total:
        (u.input_tokens ?? 0) +
        (u.cache_creation_input_tokens ?? 0) +
        (u.cache_read_input_tokens ?? 0),
      noCache: u.input_tokens ?? 0,
      cacheRead: u.cache_read_input_tokens ?? 0,
      cacheWrite: u.cache_creation_input_tokens ?? 0,
    },
    outputTokens: {
      total: u.output_tokens ?? 0,
      text: u.output_tokens ?? 0,
    },
  };
}

export function defaultUsage(): Record<string, unknown> {
  return {
    inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 0, text: 0 },
  };
}
