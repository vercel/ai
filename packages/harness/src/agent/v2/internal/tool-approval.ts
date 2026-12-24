import type { JSONValue } from '@ai-sdk/provider';
import {
  generateId,
  type Context,
  type InferToolSetContext,
  type ModelMessage,
  type Tool,
  type ToolApprovalResponse,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import type {
  GenericToolApprovalFunction,
  SingleToolApprovalFunction,
  ToolApprovalRequestOutput,
  ToolApprovalStatus,
  TypedToolCall,
} from 'ai';
import { validateToolContext } from 'ai/internal';
import { HarnessCapabilityUnsupportedError } from '../../../errors/harness-capability-unsupported-error';
import { HarnessInvalidDriveStateError } from '../../../errors/harness-invalid-drive-state-error';
import type { HarnessV2BuiltinToolSet } from '../../../v2';
import { resolveToolMetadata } from './builtin-tools';
import type {
  HarnessAgentLog,
  HarnessAgentLogToolApproval,
  HarnessAgentLogToolApprovalRequestEvent,
  HarnessAgentLogToolApprovalResponseEvent,
} from './create-log';
import type { HarnessAgentStreamWriter } from './create-stream-writer';
import { isSameJSONValue } from './utils';

/**
 * What an approval requirement is attached to: one of the app's own tools, or
 * one of the harness adapter's built-in tools.
 */
export type ToolApprovalTargetKind = 'tool' | 'built-in tool';

/**
 * Approval status of a tool, as resolved from the agent's `toolApproval`
 * setting. Mirrors the object form of the AI SDK's `ToolApprovalStatus`.
 */
export type ResolvedToolApprovalStatus = Exclude<
  ToolApprovalStatus,
  string | undefined
>;

/**
 * The agent's `toolApproval` setting, validated, with statuses normalized to
 * their object form: either a function for every tool call, or a status or
 * function by tool name.
 */
export type ToolApprovalPolicy =
  | GenericToolApprovalFunction<ToolSet, InferToolSetContext<ToolSet>, Context>
  | Readonly<
      Record<
        string,
        | ResolvedToolApprovalStatus
        | SingleToolApprovalFunction<unknown, unknown, Context>
      >
    >;

/**
 * Response to a tool approval request, as given by the app.
 */
export type ToolApprovalResponseInput = Pick<
  ToolApprovalResponse,
  'approvalId' | 'approved' | 'reason'
>;

const TOOL_APPROVAL_STATUSES = new Set<string>([
  'not-applicable',
  'approved',
  'denied',
  'user-approval',
] satisfies ReadonlyArray<ResolvedToolApprovalStatus['type']>);

/**
 * Returns whether a tool asks for a user's consent before it may run.
 *
 * `needsApproval` may be a boolean or a function of the tool input, but the v2
 * engine can evaluate neither, so every value except `false` and `undefined`
 * counts as an approval requirement and fails closed, including unknown values
 * of malformed tool definitions.
 */
export function hasDeprecatedNeedsApproval(tool: Tool): boolean {
  const needsApproval = (tool as { needsApproval?: unknown }).needsApproval;
  return needsApproval != null && needsApproval !== false;
}

/**
 * Creates the `HarnessCapabilityUnsupportedError` for a tool that sets
 * `needsApproval`, telling the caller to use the `toolApproval` setting
 * instead of having the tool run without consent.
 */
export function createToolApprovalUnsupportedError(options: {
  /**
   * Identifier of the harness adapter, recorded on the error.
   */
  harnessId?: string;

  /**
   * Name of the tool that requires approval.
   */
  toolName: string;

  /**
   * What the requirement is attached to. Defaults to `'tool'`.
   */
  kind?: ToolApprovalTargetKind;
}): HarnessCapabilityUnsupportedError {
  return new HarnessCapabilityUnsupportedError({
    message: `HarnessAgent: \`needsApproval\` is not supported with HarnessV2; remove it from ${
      options.kind ?? 'tool'
    } '${options.toolName}' and use the \`toolApproval\` setting instead.`,
    harnessId: options.harnessId,
  });
}

/**
 * Throws a `HarnessCapabilityUnsupportedError` when any of the given tools
 * sets `needsApproval`, naming the offending tools so the caller can use the
 * `toolApproval` setting instead of having the tool run without consent.
 */
export function assertNoToolApprovalRequirements(options: {
  /**
   * Identifier of the harness adapter, recorded on the error.
   */
  harnessId: string;

  /**
   * Tools to check.
   */
  tools: ToolSet;

  /**
   * What the tools are. Defaults to `'tool'`.
   */
  kind?: ToolApprovalTargetKind;
}): void {
  const kind = options.kind ?? 'tool';
  const toolNames = Object.entries(options.tools)
    .filter(([, tool]) => hasDeprecatedNeedsApproval(tool))
    .map(([name]) => name);
  if (toolNames.length === 0) return;

  throw new HarnessCapabilityUnsupportedError({
    message: `HarnessAgent: \`needsApproval\` is not supported with HarnessV2; remove it from ${
      toolNames.length === 1
        ? `${kind} '${toolNames[0]}'`
        : `${kind}s ${toolNames.map(name => `'${name}'`).join(', ')}`
    } and use the \`toolApproval\` setting instead.`,
    harnessId: options.harnessId,
  });
}

/**
 * Validates the agent's `toolApproval` setting and normalizes its statuses to
 * their object form.
 *
 * Like the AI SDK's `toolApproval`, the setting is either a function for
 * every tool call, or an object with a status or a function per tool of the
 * app's own `tools`. Functions are kept as they are and called when a tool
 * call needs its status. An entry for any other tool, e.g. a built-in tool of
 * the harness, and an invalid status throw.
 */
export function normalizeToolApproval(options: {
  /**
   * The agent's `toolApproval` setting.
   */
  toolApproval: unknown;

  /**
   * The app's own tools.
   */
  tools: ToolSet;
}): ToolApprovalPolicy {
  const { toolApproval, tools } = options;
  if (toolApproval == null) return {};
  if (typeof toolApproval === 'function') {
    return toolApproval as ToolApprovalPolicy;
  }
  if (typeof toolApproval !== 'object' || Array.isArray(toolApproval)) {
    throw new Error(
      'HarnessAgent: `toolApproval` must be a function or an object of statuses by tool name.',
    );
  }

  const policy = Object.create(null) as Record<
    string,
    | ResolvedToolApprovalStatus
    | SingleToolApprovalFunction<unknown, unknown, Context>
  >;
  for (const [toolName, value] of Object.entries(toolApproval)) {
    if (!Object.hasOwn(tools, toolName)) {
      throw new Error(
        `HarnessAgent: \`toolApproval\` names '${toolName}', which is not one of the agent's \`tools\`.`,
      );
    }
    if (typeof value === 'function') {
      policy[toolName] = value as SingleToolApprovalFunction<
        unknown,
        unknown,
        Context
      >;
      continue;
    }
    const type =
      typeof value === 'string'
        ? value
        : value != null && typeof value === 'object'
          ? (value as { type?: unknown }).type
          : undefined;
    const reason =
      value != null && typeof value === 'object'
        ? (value as { reason?: unknown }).reason
        : undefined;
    if (
      typeof type !== 'string' ||
      !TOOL_APPROVAL_STATUSES.has(type) ||
      (reason !== undefined && typeof reason !== 'string')
    ) {
      throw new Error(
        `HarnessAgent: invalid \`toolApproval\` status for tool '${toolName}'.`,
      );
    }
    policy[toolName] =
      type === 'not-applicable' || reason === undefined
        ? ({ type } as ResolvedToolApprovalStatus)
        : ({ type, reason } as ResolvedToolApprovalStatus);
  }
  return policy;
}

/**
 * Validates and normalizes a single `ToolApprovalStatus` value (excluding
 * `undefined`) into its object form.
 */
export function normalizeApprovalStatusValue(options: {
  /**
   * Raw status value to validate.
   */
  value: unknown;

  /**
   * Setting path included in the error message when validation fails.
   */
  path: string;
}): ResolvedToolApprovalStatus {
  const { value, path } = options;
  const type =
    typeof value === 'string'
      ? value
      : value != null && typeof value === 'object' && !Array.isArray(value)
        ? (value as { type?: unknown }).type
        : undefined;
  const reason =
    value != null && typeof value === 'object' && !Array.isArray(value)
      ? (value as { reason?: unknown }).reason
      : undefined;
  if (
    typeof type !== 'string' ||
    !TOOL_APPROVAL_STATUSES.has(type) ||
    (reason !== undefined && typeof reason !== 'string')
  ) {
    throw new Error(`HarnessAgent: invalid approval status at \`${path}\`.`);
  }
  return type === 'not-applicable' || reason === undefined
    ? ({ type } as ResolvedToolApprovalStatus)
    : ({ type, reason } as ResolvedToolApprovalStatus);
}

/**
 * Returns the approval status of a valid tool call. Tools without an entry do
 * not require approval.
 *
 * A function is called like the AI SDK's `toolApproval` functions, with the
 * turn's `runtimeContext` and `toolsContext`, and its result is validated
 * (`undefined` means `not-applicable`). `messages` is empty, since the engine
 * does not track the turn's messages. A per-tool function receives the tool's
 * validated context; a context that fails validation denies the call with a
 * generic reason, since tool context is host-only and its diagnostics must
 * not reach the model. Errors thrown by a function propagate.
 */
export async function resolveToolApprovalStatus(options: {
  /**
   * The agent's normalized `toolApproval` setting.
   */
  policy: ToolApprovalPolicy;

  /**
   * The agent's host tools.
   */
  tools: ToolSet;

  /**
   * The harness's built-in tools, if available.
   */
  builtinTools?: HarnessV2BuiltinToolSet;

  /**
   * ID of the tool call.
   */
  toolCallId: string;

  /**
   * Name of the called tool.
   */
  toolName: string;

  /**
   * Tool input, as parsed from the model's JSON.
   */
  toolInput: JSONValue;

  /**
   * Tool input, as validated by the tool's input schema.
   */
  input: unknown;

  /**
   * Resolves the turn's host-only `runtimeContext` and `toolsContext`.
   */
  getContext: () => Promise<{
    runtimeContext: Context;
    toolsContext: Readonly<Record<string, unknown>>;
  }>;
}): Promise<ResolvedToolApprovalStatus> {
  const {
    policy,
    tools,
    builtinTools,
    toolCallId,
    toolName,
    toolInput,
    input,
    getContext,
  } = options;
  if (typeof policy === 'function') {
    const { runtimeContext, toolsContext } = await getContext();
    const status = await policy({
      toolCall: {
        ...createToolApprovalToolCall({
          request: { toolCallId, toolName, input: toolInput },
          tools,
          builtinTools,
        }),
        input,
      },
      tools,
      toolsContext,
      runtimeContext,
      messages: [],
    });
    return status === undefined
      ? { type: 'not-applicable' }
      : normalizeApprovalStatusValue({ value: status, path: 'toolApproval' });
  }

  const entry = Object.hasOwn(policy, toolName) ? policy[toolName] : undefined;
  if (entry == null) return { type: 'not-applicable' };
  if (typeof entry !== 'function') return entry;

  const { runtimeContext, toolsContext } = await getContext();
  let toolContext: unknown;
  try {
    toolContext = await validateToolContext({
      toolName,
      context: Object.hasOwn(toolsContext, toolName)
        ? toolsContext[toolName]
        : undefined,
      contextSchema: Object.hasOwn(tools, toolName)
        ? tools[toolName].contextSchema
        : undefined,
    });
  } catch {
    return { type: 'denied', reason: 'Tool context validation failed.' };
  }
  const status = await entry(input, {
    toolCallId,
    messages: [],
    toolContext,
    runtimeContext,
  });
  return status === undefined
    ? { type: 'not-applicable' }
    : normalizeApprovalStatusValue({
        value: status,
        path: `toolApproval.${toolName}`,
      });
}

/**
 * Returns the status a recorded approval was requested with. Returns
 * `undefined` without a recorded approval, and for an automatic request
 * without a recorded response, since only the response records whether the
 * status approved or denied the call.
 */
export function getRecordedToolApprovalStatus(options: {
  /**
   * Recorded approval of the tool call, if any.
   */
  approval?: HarnessAgentLogToolApproval;
}):
  | Exclude<ResolvedToolApprovalStatus, { type: 'not-applicable' }>
  | undefined {
  const { approval } = options;
  if (approval == null) return undefined;
  if (!approval.request.data.isAutomatic) return { type: 'user-approval' };
  if (approval.response == null) return undefined;
  return { type: approval.response.data.approved ? 'approved' : 'denied' };
}

/**
 * Returns the text a denied tool call passes to the model, including the
 * denial's reason if there is one.
 */
export function describeToolCallDenial(options: {
  /**
   * Reason of the denial, if any.
   */
  reason?: string;
}): string {
  const { reason } = options;
  return reason == null || reason === ''
    ? 'The tool call was denied.'
    : `The tool call was denied: ${reason}`;
}

/**
 * Creates the tool call of an approval request, attaching `providerExecuted`
 * for built-in tools and `toolMetadata` (including resolved `canonicalTool`
 * metadata when available).
 */
export function createToolApprovalToolCall(options: {
  /**
   * The tool call of the approval request.
   */
  request: Pick<
    HarnessAgentLogToolApprovalRequestEvent['data'],
    'toolCallId' | 'toolName' | 'input'
  >;

  /**
   * The agent's host tools.
   */
  tools: ToolSet;

  /**
   * The harness's built-in tools, if available.
   */
  builtinTools?: HarnessV2BuiltinToolSet;
}): TypedToolCall<ToolSet> {
  const { request, tools, builtinTools } = options;
  const isBuiltin =
    builtinTools != null && Object.hasOwn(builtinTools, request.toolName);
  const tool = Object.hasOwn(tools, request.toolName)
    ? tools[request.toolName]
    : undefined;
  const toolMetadata = resolveToolMetadata({
    toolName: request.toolName,
    tools,
    builtinTools,
    input: request.input,
  });
  const toolCall = {
    type: 'tool-call' as const,
    toolCallId: request.toolCallId,
    toolName: request.toolName,
    input: request.input,
    ...(isBuiltin && { providerExecuted: true }),
    ...(toolMetadata != null && { toolMetadata }),
  };
  return !isBuiltin && tool?.type === 'dynamic'
    ? { ...toolCall, dynamic: true }
    : toolCall;
}

/**
 * Creates the `tool-approval-request` part of a recorded approval request.
 */
export function createToolApprovalRequestPart(options: {
  /**
   * Recorded approval request.
   */
  request: HarnessAgentLogToolApprovalRequestEvent['data'];

  /**
   * The agent's host tools.
   */
  tools: ToolSet;

  /**
   * The harness's built-in tools, if available.
   */
  builtinTools?: HarnessV2BuiltinToolSet;
}): ToolApprovalRequestOutput<ToolSet> {
  const { request } = options;
  return {
    type: 'tool-approval-request',
    approvalId: request.approvalId,
    toolCall: createToolApprovalToolCall(options),
    ...(request.reason != null && { reason: request.reason }),
    ...(request.isAutomatic != null && { isAutomatic: request.isAutomatic }),
  };
}

/**
 * Removes `readonly` modifiers from `T` for building log event payloads.
 */
type Mutable<T> = {
  -readonly [K in keyof T]: T[K];
};

/**
 * Resolves a tool call's approval against the session log and stream writer,
 * shared by host tools and built-in tools.
 *
 * Records `tool-approval-request:${toolCallId}` (and emits it when newly
 * appended). Automatic statuses (`approved`, `denied`) are answered
 * immediately; `user-approval` returns `'suspended'` until a user response
 * submission arrives. Denied responses also emit `tool-output-denied`.
 *
 * A recorded approval is bound to its recorded `toolName` and `input`; a call
 * that reuses the `toolCallId` with a different tool name or input is denied
 * without reusing or mutating the recorded approval.
 */
export async function resolveToolCallApproval(options: {
  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * Stream writer of the current drive, when available.
   */
  writer?: HarnessAgentStreamWriter;

  /**
   * The agent's host tools.
   */
  tools: ToolSet;

  /**
   * The harness's built-in tools, if available.
   */
  builtinTools?: HarnessV2BuiltinToolSet;

  /**
   * Abort signal fired when the drive stops.
   */
  stopAbortSignal: AbortSignal;

  /**
   * Name of the calling engine function for error messages.
   */
  functionName: 'executeHostTool' | 'executeBuiltinTool' | 'gateBuiltinTool';

  /**
   * ID of the tool call.
   */
  toolCallId: string;

  /**
   * Name of the called tool.
   */
  toolName: string;

  /**
   * Tool input, already parsed from the model's JSON.
   */
  toolInput: JSONValue;

  /**
   * Approval status resolved from `toolApproval` or
   * `builtinToolApprovalPolicy`.
   */
  status: Exclude<ResolvedToolApprovalStatus, { type: 'not-applicable' }>;
}): Promise<
  HarnessAgentLogToolApprovalResponseEvent['data'] | 'suspended' | 'stopped'
> {
  const {
    log,
    writer,
    tools,
    builtinTools,
    stopAbortSignal,
    functionName,
    toolCallId,
    toolName,
    toolInput,
    status,
  } = options;
  let approval = log.getToolApproval({ toolCallId });
  if (approval == null) {
    if (stopAbortSignal.aborted) return 'stopped';
    const automatic = status.type !== 'user-approval';
    const data: Mutable<HarnessAgentLogToolApprovalRequestEvent['data']> = {
      approvalId: generateId(),
      toolCallId,
      toolName,
      input: toolInput,
    };
    if (!automatic && status.reason != null) data.reason = status.reason;
    if (automatic) data.isAutomatic = true;
    const id = `tool-approval-request:${toolCallId}`;
    const appended = await log.append({
      type: 'tool-approval-request',
      id,
      data,
    });
    approval = log.getToolApproval({ toolCallId });
    if (approval == null) {
      throw new HarnessInvalidDriveStateError({
        message: `HarnessAgent.${functionName}: the approval request of tool call '${toolCallId}' was not recorded.`,
      });
    }
    if (appended && writer != null) {
      writer.emit({
        part: createToolApprovalRequestPart({
          request: approval.request.data,
          tools,
          builtinTools,
        }),
        key: id,
      });
    }
  }

  const { request } = approval;
  /*
   * Approval records are keyed by tool call ID alone, so a runtime that
   * controls the ID it reports can present an existing ID with another tool
   * name or input. The ID cannot be asked about again, so a mismatched call is
   * denied without reusing or mutating the recorded approval.
   */
  if (
    request.data.toolName !== toolName ||
    !isSameJSONValue({ left: request.data.input, right: toolInput })
  ) {
    return {
      approvalId: request.data.approvalId,
      toolCallId,
      approved: false,
      reason: 'The recorded approval belongs to a different tool call.',
    };
  }
  if (approval.response == null) {
    /*
     * An automatic request is answered from the current setting. If the
     * setting no longer approves the tool without asking (e.g. it changed
     * between a crash and this drive), the call is denied rather than
     * waiting for a user who was never asked.
     */
    const submission = request.data.isAutomatic
      ? undefined
      : approval.submission;
    if (!request.data.isAutomatic && submission == null) return 'suspended';
    if (stopAbortSignal.aborted) return 'stopped';

    const data: Mutable<HarnessAgentLogToolApprovalResponseEvent['data']> = {
      approvalId: request.data.approvalId,
      toolCallId,
      approved:
        submission?.data.type === 'tool-approval-response'
          ? submission.data.approved
          : status.type === 'approved',
    };
    const reason =
      submission?.data.type === 'tool-approval-response'
        ? submission.data.reason
        : status.reason;
    if (reason != null) data.reason = reason;
    if (submission != null) data.submissionId = submission.id;
    const id = `tool-approval-response:${toolCallId}`;
    const appended = await log.append({
      type: 'tool-approval-response',
      id,
      data,
    });
    approval = log.getToolApproval({ toolCallId });
    if (approval?.response == null) {
      throw new HarnessInvalidDriveStateError({
        message: `HarnessAgent.${functionName}: the approval response of tool call '${toolCallId}' was not recorded.`,
      });
    }
    if (appended && writer != null) {
      const { response } = approval;
      if (request.data.isAutomatic) {
        writer.emit({
          part: {
            type: 'tool-approval-response',
            approvalId: response.data.approvalId,
            toolCall: createToolApprovalToolCall({
              request: request.data,
              tools,
              builtinTools,
            }),
            approved: response.data.approved,
            ...(response.data.reason != null && {
              reason: response.data.reason,
            }),
          },
          key: id,
        });
      }
      if (!response.data.approved) {
        writer.emit({
          part: {
            type: 'tool-output-denied',
            toolCallId,
            toolName: request.data.toolName,
          },
          key: `tool-output-denied:${toolCallId}`,
        });
      }
    }
  }
  return approval.response.data;
}

/**
 * Returns whether an approval is waiting for a response: it has neither a
 * response submission nor a response the engine applied.
 */
export function isPendingToolApproval(
  approval: HarnessAgentLogToolApproval,
): boolean {
  return approval.submission == null && approval.response == null;
}

/**
 * Returns the approval responses of a call's input: the
 * `tool-approval-response` parts of the trailing message, if it is a `tool`
 * message. Returns `undefined` when the trailing message is not a `tool`
 * message, so the call is a prompt.
 */
export function collectToolApprovalResponses(options: {
  /**
   * The call's `prompt` option.
   */
  prompt?: string | ModelMessage[];

  /**
   * The call's `messages` option.
   */
  messages?: ModelMessage[];
}): ToolApprovalResponseInput[] | undefined {
  const messages = Array.isArray(options.prompt)
    ? options.prompt
    : options.messages;
  const last = Array.isArray(messages) ? messages.at(-1) : undefined;
  if (last?.role !== 'tool' || !Array.isArray(last.content)) return undefined;
  const responses: ToolApprovalResponseInput[] = [];
  for (const part of last.content) {
    if (part.type !== 'tool-approval-response') continue;
    const response: ToolApprovalResponseInput = {
      approvalId: part.approvalId,
      approved: part.approved,
    };
    if (part.reason != null) response.reason = part.reason;
    responses.push(response);
  }
  return responses;
}

/**
 * Validates approval responses against the session's log and returns the
 * ones to record, in their given order.
 *
 * Responses to approvals that already have a response submission or an
 * applied response are skipped. Throws, naming `functionName`, for:
 *
 * - malformed responses and approval IDs given more than once;
 * - approval IDs the log does not know;
 * - approvals of a turn that is not running anymore, i.e. that is not the
 *   current unfinished turn;
 * - with `requireAll`, any approval of the current turn that is still
 *   waiting for a response after these responses.
 */
export function selectToolApprovalResponses(options: {
  /**
   * Engine log of the session, refreshed.
   */
  log: HarnessAgentLog;

  /**
   * Responses given by the app.
   */
  responses: readonly ToolApprovalResponseInput[];

  /**
   * Whether every approval of the current turn that waits for a response
   * must be answered.
   */
  requireAll: boolean;

  /**
   * Name of the called method, for error messages.
   */
  functionName: string;
}): ToolApprovalResponseInput[] {
  const { log, responses, requireAll, functionName } = options;
  const runningTurnId = log.getCurrentTurn()?.start.data.turnId;
  const seen = new Set<string>();
  const selected: ToolApprovalResponseInput[] = [];
  for (const response of responses) {
    if (
      response == null ||
      typeof response.approvalId !== 'string' ||
      typeof response.approved !== 'boolean' ||
      (response.reason !== undefined && typeof response.reason !== 'string')
    ) {
      throw new Error(
        `HarnessAgent.${functionName}: invalid tool approval response.`,
      );
    }
    if (seen.has(response.approvalId)) {
      throw new Error(
        `HarnessAgent.${functionName}: the tool approval '${response.approvalId}' is answered more than once.`,
      );
    }
    seen.add(response.approvalId);
    const approval = log.getToolApproval({ approvalId: response.approvalId });
    if (approval == null) {
      throw new Error(
        `HarnessAgent.${functionName}: the tool approval '${response.approvalId}' does not exist.`,
      );
    }
    if (!isPendingToolApproval(approval)) continue;
    if (runningTurnId == null || approval.turnId !== runningTurnId) {
      throw new Error(
        `HarnessAgent.${functionName}: the tool approval '${response.approvalId}' belongs to a turn that is not running anymore.`,
      );
    }
    selected.push(
      response.reason === undefined
        ? { approvalId: response.approvalId, approved: response.approved }
        : {
            approvalId: response.approvalId,
            approved: response.approved,
            reason: response.reason,
          },
    );
  }

  if (requireAll && runningTurnId != null) {
    const unanswered = log
      .getToolApprovals({ turnId: runningTurnId })
      .filter(
        approval =>
          isPendingToolApproval(approval) &&
          !seen.has(approval.request.data.approvalId),
      );
    if (unanswered.length > 0) {
      throw new Error(
        `HarnessAgent.${functionName}: every pending tool approval must be answered; missing ${unanswered
          .map(approval => `'${approval.request.data.approvalId}'`)
          .join(', ')}.`,
      );
    }
  }
  return selected;
}
