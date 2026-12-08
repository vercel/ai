import type { ModelMessage } from '@ai-sdk/provider-utils';
import type { LanguageModel } from '../types/language-model';
import { isOpaqueMessage } from './group-message-exchanges';
import { isSummaryMessage } from './summary-message';

/**
 * Machine-readable codes for issues returned by `validateModelMessages`.
 */
export type MessageValidationIssueCode =
  | 'invalid-schema'
  | 'empty-history'
  | 'empty-message'
  | 'system-message-disallowed'
  | 'duplicate-tool-call'
  | 'orphaned-tool-result'
  | 'duplicate-tool-result'
  | 'missing-tool-result'
  | 'tool-name-mismatch'
  | 'orphaned-approval-request'
  | 'orphaned-approval-response'
  | 'duplicate-approval-response'
  | 'pending-tool-call-changed'
  | 'provider-constraint';

/**
 * A single validation issue discovered in a `ModelMessage[]` history.
 */
export interface MessageValidationIssue {
  code: MessageValidationIssueCode;
  message: string;
  messageIndex?: number;
  partIndex?: number;
  toolCallId?: string;
  approvalId?: string;
  provider?: string;
}

/**
 * Options for `validateModelMessages`.
 */
export interface ValidateModelMessagesOptions<
  M extends ModelMessage = ModelMessage,
> {
  /**
   * The message history to validate.
   */
  messages: readonly M[];

  /**
   * When supplied, verifies that:
   * - a non-empty history was not reduced to an empty array,
   * - every pending (unresolved) client tool call from `previousMessages` is
   *   preserved unchanged, and
   * - no previously completed tool call became pending again.
   */
  previousMessages?: readonly ModelMessage[];

  /**
   * Optional language model (or gateway model string such as
   * `'anthropic/claude-sonnet-4-6'`) used to apply provider-specific prompt
   * constraints.
   */
  model?: LanguageModel;

  /**
   * Optional explicit provider name (e.g. `'anthropic'`, `'openai'`, `'google'`).
   * Overrides provider inference from `model`.
   */
  provider?: string;

  /**
   * Whether `system` messages are allowed inside `messages`.
   *
   * @default true
   */
  allowSystemMessages?: boolean;

  /**
   * Whether trailing unresolved client tool calls at the end of `messages` are
   * permitted (for example, when pausing for client-side tool execution or
   * human approval).
   *
   * @default true
   */
  allowTrailingPendingToolCalls?: boolean;
}

/**
 * Structured validation result returned by `validateModelMessages`.
 */
export type ValidateModelMessagesResult<M extends ModelMessage = ModelMessage> =
  | {
      valid: true;
      messages: M[];
      issues: [];
    }
  | {
      valid: false;
      issues: [MessageValidationIssue, ...MessageValidationIssue[]];
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function areValuesEqual(
  a: unknown,
  b: unknown,
  seen: WeakMap<object, Set<object>> = new WeakMap(),
): boolean {
  if (a === b || (Number.isNaN(a) && Number.isNaN(b))) {
    return true;
  }

  if (
    a == null ||
    b == null ||
    typeof a !== 'object' ||
    typeof b !== 'object'
  ) {
    return false;
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }

    let seenForA = seen.get(a);
    if (seenForA?.has(b)) return true;
    if (!seenForA) {
      seenForA = new Set();
      seen.set(a, seenForA);
    }
    seenForA.add(b);

    for (let i = 0; i < a.length; i++) {
      if (!areValuesEqual(a[i], b[i], seen)) {
        return false;
      }
    }
    return true;
  }

  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) {
    return false;
  }

  if (a instanceof Date && b instanceof Date) {
    return Object.is(a.getTime(), b.getTime());
  }

  if (a instanceof RegExp && b instanceof RegExp) {
    return a.source === b.source && a.flags === b.flags;
  }

  let seenForA = seen.get(a);
  if (seenForA?.has(b)) return true;
  if (!seenForA) {
    seenForA = new Set();
    seen.set(a, seenForA);
  }
  seenForA.add(b);

  const recordA = a as Record<string, unknown>;
  const recordB = b as Record<string, unknown>;
  const keysA = Object.keys(recordA);
  const keysB = Object.keys(recordB);
  if (keysA.length !== keysB.length) {
    return false;
  }

  for (const key of keysA) {
    if (
      !Object.prototype.hasOwnProperty.call(recordB, key) ||
      !areValuesEqual(recordA[key], recordB[key], seen)
    ) {
      return false;
    }
  }

  return true;
}

function isOpaqueMessageSafe(message: ModelMessage): boolean {
  if (
    !isRecord(message) ||
    message.role !== 'assistant' ||
    !Array.isArray(message.content) ||
    !message.content.every(isRecord)
  ) {
    return false;
  }
  return isOpaqueMessage(message);
}

function resolveProviderName(
  provider: string | undefined,
  model: LanguageModel | undefined,
): string | undefined {
  if (provider !== undefined) {
    return provider.toLowerCase();
  }
  if (model === undefined) {
    return undefined;
  }
  if (typeof model === 'string') {
    const slashIndex = model.indexOf('/');
    return (
      slashIndex === -1 ? model : model.slice(0, slashIndex)
    ).toLowerCase();
  }
  return model.provider.toLowerCase();
}

const VALID_USER_PART_TYPES = new Set(['text', 'image', 'file']);
const VALID_ASSISTANT_PART_TYPES = new Set([
  'text',
  'custom',
  'file',
  'reasoning',
  'reasoning-file',
  'tool-call',
  'tool-result',
  'tool-approval-request',
]);
const VALID_TOOL_PART_TYPES = new Set([
  'tool-result',
  'tool-approval-response',
]);
const VALID_TOOL_OUTPUT_TYPES = new Set([
  'text',
  'json',
  'execution-denied',
  'error-text',
  'error-json',
  'content',
]);

function validatePartShape(
  role: 'user' | 'assistant' | 'tool',
  part: unknown,
  messageIndex: number,
  partIndex: number,
  issues: MessageValidationIssue[],
): boolean {
  if (!isRecord(part) || typeof part.type !== 'string') {
    issues.push({
      code: 'invalid-schema',
      message: `Message at index ${messageIndex} part ${partIndex} must be an object with a string "type".`,
      messageIndex,
      partIndex,
    });
    return false;
  }

  const allowedTypes =
    role === 'user'
      ? VALID_USER_PART_TYPES
      : role === 'assistant'
        ? VALID_ASSISTANT_PART_TYPES
        : VALID_TOOL_PART_TYPES;

  if (!allowedTypes.has(part.type)) {
    issues.push({
      code: 'invalid-schema',
      message: `Part type "${part.type}" is not valid in a "${role}" message.`,
      messageIndex,
      partIndex,
    });
    return false;
  }

  switch (part.type) {
    case 'text':
    case 'reasoning':
      if (typeof part.text !== 'string') {
        issues.push({
          code: 'invalid-schema',
          message: `"${part.type}" part must have a string "text" field.`,
          messageIndex,
          partIndex,
        });
        return false;
      }
      break;
    case 'custom':
      if (typeof part.kind !== 'string' || part.kind.length === 0) {
        issues.push({
          code: 'invalid-schema',
          message: '"custom" part must have a non-empty string "kind" field.',
          messageIndex,
          partIndex,
        });
        return false;
      }
      break;
    case 'file':
    case 'reasoning-file':
      if (part.data === undefined || typeof part.mediaType !== 'string') {
        issues.push({
          code: 'invalid-schema',
          message: `"${part.type}" part must have "data" and a string "mediaType".`,
          messageIndex,
          partIndex,
        });
        return false;
      }
      break;
    case 'image':
      if (part.image === undefined) {
        issues.push({
          code: 'invalid-schema',
          message: '"image" part must have an "image" field.',
          messageIndex,
          partIndex,
        });
        return false;
      }
      break;
    case 'tool-call':
      if (
        typeof part.toolCallId !== 'string' ||
        part.toolCallId.length === 0 ||
        typeof part.toolName !== 'string' ||
        part.toolName.length === 0
      ) {
        issues.push({
          code: 'invalid-schema',
          message:
            '"tool-call" part must have non-empty string "toolCallId" and "toolName".',
          messageIndex,
          partIndex,
        });
        return false;
      }
      break;
    case 'tool-result':
      if (
        typeof part.toolCallId !== 'string' ||
        part.toolCallId.length === 0 ||
        typeof part.toolName !== 'string' ||
        part.toolName.length === 0 ||
        !isRecord(part.output) ||
        typeof part.output.type !== 'string' ||
        !VALID_TOOL_OUTPUT_TYPES.has(part.output.type)
      ) {
        issues.push({
          code: 'invalid-schema',
          message:
            '"tool-result" part must have non-empty "toolCallId", "toolName", and a valid "output" object.',
          messageIndex,
          partIndex,
        });
        return false;
      }
      break;
    case 'tool-approval-request':
      if (
        typeof part.approvalId !== 'string' ||
        part.approvalId.length === 0 ||
        typeof part.toolCallId !== 'string' ||
        part.toolCallId.length === 0
      ) {
        issues.push({
          code: 'invalid-schema',
          message:
            '"tool-approval-request" part must have non-empty "approvalId" and "toolCallId".',
          messageIndex,
          partIndex,
        });
        return false;
      }
      break;
    case 'tool-approval-response':
      if (
        typeof part.approvalId !== 'string' ||
        part.approvalId.length === 0 ||
        typeof part.approved !== 'boolean'
      ) {
        issues.push({
          code: 'invalid-schema',
          message:
            '"tool-approval-response" part must have a non-empty "approvalId" and boolean "approved".',
          messageIndex,
          partIndex,
        });
        return false;
      }
      break;
  }

  return true;
}

function collectPendingClientToolCalls(
  messages: readonly ModelMessage[],
): Map<string, { toolName: string; input: unknown }> {
  const pending = new Map<string, { toolName: string; input: unknown }>();

  if (!Array.isArray(messages)) {
    return pending;
  }

  for (const message of messages) {
    if (!isRecord(message) || !Array.isArray(message.content)) {
      continue;
    }

    for (const part of message.content as ReadonlyArray<unknown>) {
      if (!isRecord(part)) continue;
      if (
        part.type === 'tool-call' &&
        !part.providerExecuted &&
        typeof part.toolCallId === 'string' &&
        typeof part.toolName === 'string'
      ) {
        pending.set(part.toolCallId, {
          toolName: part.toolName,
          input: part.input,
        });
      } else if (
        part.type === 'tool-result' &&
        typeof part.toolCallId === 'string'
      ) {
        pending.delete(part.toolCallId);
      }
    }
  }

  return pending;
}

/**
 * Validates that a `ModelMessage[]` history is structurally sound and obeys
 * tool-call/result pairing, approval pairing, pending-call preservation, and
 * optional provider-specific constraints.
 *
 * Returns a discriminated union with structured `issues` instead of throwing.
 */
export function validateModelMessages<M extends ModelMessage = ModelMessage>(
  options: ValidateModelMessagesOptions<M>,
): ValidateModelMessagesResult<M> {
  const {
    messages,
    previousMessages,
    model,
    provider: explicitProvider,
    allowSystemMessages = true,
    allowTrailingPendingToolCalls = true,
  } = options;

  const issues: MessageValidationIssue[] = [];

  if (!Array.isArray(messages)) {
    return {
      valid: false,
      issues: [
        {
          code: 'invalid-schema',
          message: 'messages must be an array.',
        },
      ],
    };
  }

  if (
    Array.isArray(previousMessages) &&
    previousMessages.length > 0 &&
    messages.length === 0
  ) {
    issues.push({
      code: 'empty-history',
      message:
        'Rewritten history cannot be empty when the previous history was non-empty.',
    });
  }

  const calls = new Map<
    string,
    { toolName: string; providerExecuted: boolean; messageIndex: number }
  >();
  const resolvedResults = new Set<string>();
  const pendingCalls = new Map<
    string,
    { toolName: string; input: unknown; messageIndex: number }
  >();
  const approvalRequests = new Map<string, string>();
  const approvalResponses = new Set<string>();

  for (let messageIndex = 0; messageIndex < messages.length; messageIndex++) {
    const message: unknown = messages[messageIndex];
    if (!isRecord(message) || typeof message.role !== 'string') {
      issues.push({
        code: 'invalid-schema',
        message: `Message at index ${messageIndex} must be an object with a string "role".`,
        messageIndex,
      });
      continue;
    }

    const role = message.role;
    if (
      role !== 'system' &&
      role !== 'user' &&
      role !== 'assistant' &&
      role !== 'tool'
    ) {
      issues.push({
        code: 'invalid-schema',
        message: `Unsupported message role "${role}" at index ${messageIndex}.`,
        messageIndex,
      });
      continue;
    }

    if (role === 'system') {
      if (!allowSystemMessages) {
        issues.push({
          code: 'system-message-disallowed',
          message: `System message at index ${messageIndex} is not allowed when allowSystemMessages is false.`,
          messageIndex,
        });
      }
      if (typeof message.content !== 'string') {
        issues.push({
          code: 'invalid-schema',
          message: `System message at index ${messageIndex} must have string content.`,
          messageIndex,
        });
      }
      if (pendingCalls.size > 0) {
        for (const [toolCallId] of pendingCalls) {
          issues.push({
            code: 'missing-tool-result',
            message: `Tool call "${toolCallId}" has no tool result before system message at index ${messageIndex}.`,
            messageIndex,
            toolCallId,
          });
        }
        pendingCalls.clear();
      }
      continue;
    }

    if (role === 'user') {
      if (pendingCalls.size > 0) {
        for (const [toolCallId] of pendingCalls) {
          issues.push({
            code: 'missing-tool-result',
            message: `Tool call "${toolCallId}" has no tool result before user message at index ${messageIndex}.`,
            messageIndex,
            toolCallId,
          });
        }
        pendingCalls.clear();
      }

      if (typeof message.content === 'string') {
        continue;
      }

      if (!Array.isArray(message.content)) {
        issues.push({
          code: 'invalid-schema',
          message: `User message at index ${messageIndex} must have string or array content.`,
          messageIndex,
        });
        continue;
      }

      if (message.content.length === 0) {
        issues.push({
          code: 'empty-message',
          message: `User message at index ${messageIndex} has empty content.`,
          messageIndex,
        });
        continue;
      }

      for (let partIndex = 0; partIndex < message.content.length; partIndex++) {
        validatePartShape(
          'user',
          message.content[partIndex],
          messageIndex,
          partIndex,
          issues,
        );
      }
      continue;
    }

    if (role === 'assistant') {
      if (typeof message.content === 'string') {
        continue;
      }

      if (!Array.isArray(message.content)) {
        issues.push({
          code: 'invalid-schema',
          message: `Assistant message at index ${messageIndex} must have string or array content.`,
          messageIndex,
        });
        continue;
      }

      if (message.content.length === 0) {
        issues.push({
          code: 'empty-message',
          message: `Assistant message at index ${messageIndex} has empty content.`,
          messageIndex,
        });
        continue;
      }

      for (let partIndex = 0; partIndex < message.content.length; partIndex++) {
        const part = message.content[partIndex];
        if (
          !validatePartShape('assistant', part, messageIndex, partIndex, issues)
        ) {
          continue;
        }

        if (part.type === 'tool-call') {
          if (pendingCalls.has(part.toolCallId)) {
            issues.push({
              code: 'duplicate-tool-call',
              message: `Duplicate unresolved tool call "${part.toolCallId}" at message index ${messageIndex}.`,
              messageIndex,
              partIndex,
              toolCallId: part.toolCallId,
            });
            continue;
          }

          resolvedResults.delete(part.toolCallId);
          calls.set(part.toolCallId, {
            toolName: part.toolName,
            providerExecuted: part.providerExecuted === true,
            messageIndex,
          });

          if (!part.providerExecuted) {
            pendingCalls.set(part.toolCallId, {
              toolName: part.toolName,
              input: part.input,
              messageIndex,
            });
          }
        } else if (part.type === 'tool-result') {
          const call = calls.get(part.toolCallId);
          if (call == null) {
            issues.push({
              code: 'orphaned-tool-result',
              message: `Tool result "${part.toolCallId}" at message index ${messageIndex} has no matching preceding tool call.`,
              messageIndex,
              partIndex,
              toolCallId: part.toolCallId,
            });
            continue;
          }
          if (call.toolName !== part.toolName) {
            issues.push({
              code: 'tool-name-mismatch',
              message: `Tool result "${part.toolCallId}" has toolName "${part.toolName}" but call had "${call.toolName}".`,
              messageIndex,
              partIndex,
              toolCallId: part.toolCallId,
            });
          }
          if (!call.providerExecuted) {
            issues.push({
              code: 'orphaned-tool-result',
              message: `Client-executed tool call "${part.toolCallId}" must receive its tool result in a "tool" message, not an "assistant" message.`,
              messageIndex,
              partIndex,
              toolCallId: part.toolCallId,
            });
          }
          if (resolvedResults.has(part.toolCallId)) {
            issues.push({
              code: 'duplicate-tool-result',
              message: `Duplicate tool result for "${part.toolCallId}" at message index ${messageIndex}.`,
              messageIndex,
              partIndex,
              toolCallId: part.toolCallId,
            });
          }
          resolvedResults.add(part.toolCallId);
          pendingCalls.delete(part.toolCallId);
        } else if (part.type === 'tool-approval-request') {
          if (!calls.has(part.toolCallId)) {
            issues.push({
              code: 'orphaned-approval-request',
              message: `Tool approval request "${part.approvalId}" references unknown tool call "${part.toolCallId}".`,
              messageIndex,
              partIndex,
              toolCallId: part.toolCallId,
              approvalId: part.approvalId,
            });
          } else {
            approvalResponses.delete(part.approvalId);
            approvalRequests.set(part.approvalId, part.toolCallId);
          }
        }
      }
      continue;
    }

    // tool message
    if (!Array.isArray(message.content)) {
      issues.push({
        code: 'invalid-schema',
        message: `Tool message at index ${messageIndex} must have array content.`,
        messageIndex,
      });
      continue;
    }

    if (message.content.length === 0) {
      issues.push({
        code: 'empty-message',
        message: `Tool message at index ${messageIndex} has empty content.`,
        messageIndex,
      });
      continue;
    }

    for (let partIndex = 0; partIndex < message.content.length; partIndex++) {
      const part = message.content[partIndex];
      if (!validatePartShape('tool', part, messageIndex, partIndex, issues)) {
        continue;
      }

      if (part.type === 'tool-result') {
        const call = calls.get(part.toolCallId);
        if (call == null) {
          issues.push({
            code: 'orphaned-tool-result',
            message: `Tool result "${part.toolCallId}" at message index ${messageIndex} has no matching preceding tool call.`,
            messageIndex,
            partIndex,
            toolCallId: part.toolCallId,
          });
          continue;
        }
        if (call.toolName !== part.toolName) {
          issues.push({
            code: 'tool-name-mismatch',
            message: `Tool result "${part.toolCallId}" has toolName "${part.toolName}" but call had "${call.toolName}".`,
            messageIndex,
            partIndex,
            toolCallId: part.toolCallId,
          });
        }
        if (resolvedResults.has(part.toolCallId)) {
          issues.push({
            code: 'duplicate-tool-result',
            message: `Duplicate tool result for "${part.toolCallId}" at message index ${messageIndex}.`,
            messageIndex,
            partIndex,
            toolCallId: part.toolCallId,
          });
        }
        resolvedResults.add(part.toolCallId);
        pendingCalls.delete(part.toolCallId);
      } else if (part.type === 'tool-approval-response') {
        if (!approvalRequests.has(part.approvalId) && !part.providerExecuted) {
          issues.push({
            code: 'orphaned-approval-response',
            message: `Tool approval response "${part.approvalId}" at message index ${messageIndex} has no matching approval request.`,
            messageIndex,
            partIndex,
            approvalId: part.approvalId,
          });
          continue;
        }
        if (approvalResponses.has(part.approvalId)) {
          issues.push({
            code: 'duplicate-approval-response',
            message: `Duplicate tool approval response for "${part.approvalId}" at message index ${messageIndex}.`,
            messageIndex,
            partIndex,
            approvalId: part.approvalId,
          });
          continue;
        }
        approvalResponses.add(part.approvalId);
      }
    }
  }

  if (!allowTrailingPendingToolCalls && pendingCalls.size > 0) {
    for (const [toolCallId, info] of pendingCalls) {
      issues.push({
        code: 'missing-tool-result',
        message: `Trailing tool call "${toolCallId}" at message index ${info.messageIndex} has no matching tool result.`,
        messageIndex: info.messageIndex,
        toolCallId,
      });
    }
  }

  if (previousMessages !== undefined) {
    const previousPending = collectPendingClientToolCalls(previousMessages);
    for (const [toolCallId, prev] of previousPending) {
      const current = pendingCalls.get(toolCallId);
      if (
        current === undefined ||
        current.toolName !== prev.toolName ||
        !areValuesEqual(current.input, prev.input)
      ) {
        issues.push({
          code: 'pending-tool-call-changed',
          message:
            current === undefined
              ? `Pending tool call "${toolCallId}" from previous history must remain pending after rewriting.`
              : `Pending tool call "${toolCallId}" from previous history was modified during rewriting.`,
          ...(current !== undefined
            ? { messageIndex: current.messageIndex }
            : {}),
          toolCallId,
        });
      }
    }
    for (const [toolCallId, current] of pendingCalls) {
      if (!previousPending.has(toolCallId)) {
        issues.push({
          code: 'pending-tool-call-changed',
          message: `Tool call "${toolCallId}" became pending after rewriting history.`,
          messageIndex: current.messageIndex,
          toolCallId,
        });
      }
    }
  }

  // Provider-specific checks (only run when schema checks found structurally readable messages)
  const hasSchemaIssues = issues.some(issue => issue.code === 'invalid-schema');
  const provider = resolveProviderName(explicitProvider, model);
  if (provider !== undefined && !hasSchemaIssues) {
    validateProviderConstraints(messages, provider, issues);
  }

  if (issues.length > 0) {
    return {
      valid: false,
      issues: issues as [MessageValidationIssue, ...MessageValidationIssue[]],
    };
  }

  return {
    valid: true,
    messages: [...messages],
    issues: [],
  };
}

function validateProviderConstraints(
  messages: readonly ModelMessage[],
  provider: string,
  issues: MessageValidationIssue[],
): void {
  const isAnthropic = provider.startsWith('anthropic');
  const isGoogle = provider.startsWith('google');
  const isOpenAI = provider.startsWith('openai');

  if (isAnthropic || isGoogle) {
    let seenNonSystem = false;
    let firstNonSystemIndex = -1;

    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];
      if (!isRecord(message) || typeof message.role !== 'string') continue;

      if (message.role === 'system') {
        if (isGoogle && seenNonSystem) {
          issues.push({
            code: 'provider-constraint',
            provider,
            messageIndex: i,
            message: `Provider "${provider}" does not support mid-conversation system messages (index ${i}). Place system messages at the start or pass them via instructions.`,
          });
        }
      } else {
        if (!seenNonSystem) {
          seenNonSystem = true;
          firstNonSystemIndex = i;
        }
      }
    }

    if (firstNonSystemIndex !== -1) {
      const first = messages[firstNonSystemIndex];
      if (first.role !== 'user' && !isOpaqueMessageSafe(first)) {
        issues.push({
          code: 'provider-constraint',
          provider,
          messageIndex: firstNonSystemIndex,
          message: `Provider "${provider}" requires the first non-system message to have role "user" (got "${first.role}" at index ${firstNonSystemIndex}).`,
        });
      }
    }
  }

  if (isAnthropic) {
    // Anthropic merges consecutive assistant messages into a single turn and
    // requires tool_result blocks to appear immediately after the assistant
    // turn that emitted the matching tool_use blocks.
    let i = 0;
    while (i < messages.length) {
      const message = messages[i];
      if (!isRecord(message) || message.role !== 'assistant') {
        i++;
        continue;
      }

      const clientCallIds = new Map<string, number>();
      while (i < messages.length) {
        const current = messages[i];
        if (!isRecord(current) || current.role !== 'assistant') {
          break;
        }
        if (Array.isArray(current.content)) {
          for (const part of current.content as ReadonlyArray<unknown>) {
            if (
              isRecord(part) &&
              part.type === 'tool-call' &&
              !part.providerExecuted &&
              typeof part.toolCallId === 'string'
            ) {
              clientCallIds.set(part.toolCallId, i);
            }
          }
        }
        i++;
      }

      if (clientCallIds.size === 0) continue;

      // Consume immediately following tool messages and verify all calls from
      // this merged assistant turn are answered before another turn starts.
      let j = i;
      while (j < messages.length) {
        const toolMsg = messages[j];
        if (!isRecord(toolMsg) || toolMsg.role !== 'tool') {
          break;
        }
        if (Array.isArray(toolMsg.content)) {
          for (const part of toolMsg.content as ReadonlyArray<unknown>) {
            if (
              isRecord(part) &&
              part.type === 'tool-result' &&
              typeof part.toolCallId === 'string'
            ) {
              clientCallIds.delete(part.toolCallId);
            }
          }
        }
        j++;
      }

      if (clientCallIds.size > 0 && j < messages.length) {
        for (const [toolCallId, callMessageIndex] of clientCallIds) {
          issues.push({
            code: 'provider-constraint',
            provider,
            messageIndex: j,
            toolCallId,
            message: `Provider "${provider}" requires tool result for "${toolCallId}" to immediately follow the assistant turn at index ${callMessageIndex}.`,
          });
        }
      }
    }
  }

  if (isOpenAI) {
    // Check that summary messages are not placed before leading provider-opaque
    // compaction items.
    let seenSummary = false;
    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];
      if (!isRecord(message) || typeof message.role !== 'string') continue;
      if (isSummaryMessage(message)) {
        seenSummary = true;
      } else if (seenSummary && isOpaqueMessageSafe(message)) {
        issues.push({
          code: 'provider-constraint',
          provider,
          messageIndex: i,
          message: `Provider "${provider}" expects provider-opaque compaction items to appear before text summaries (index ${i}).`,
        });
      }
    }
  }
}
