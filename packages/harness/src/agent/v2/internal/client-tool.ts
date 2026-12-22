import type { JSONValue, SerializableValue } from '@ai-sdk/provider';
import {
  generateId,
  safeValidateTypes,
  type ModelMessage,
  type ToolResultOutput,
  type ToolResultPart,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import type {
  HarnessV2ToolExecutionOutput,
  HarnessV2ToolExecutionValue,
} from '../../../v2/harness-v2-drive-context';
import type { HarnessV2Metadata } from '../../../v2/harness-v2-stream-part';
import type {
  HarnessAgentLog,
  HarnessAgentLogClientToolCall,
} from './create-log';
import type { HarnessAgentStreamWriter } from './create-stream-writer';

/**
 * Client-provided result for a suspended client tool call, matching AI SDK's
 * `ToolResultPart`.
 */
export type ClientToolResultInput = ToolResultPart;

/**
 * Extracts `tool-result` parts from a trailing `role: "tool"` message in
 * `prompt` / `messages`, or returns `undefined` if the last message is not a
 * `role: "tool"` message.
 */
export function collectClientToolResults(options: {
  /**
   * The call's `prompt` option.
   */
  prompt?: string | ModelMessage[];

  /**
   * The call's `messages` option.
   */
  messages?: ModelMessage[];
}): ClientToolResultInput[] | undefined {
  const messages = Array.isArray(options.prompt)
    ? options.prompt
    : options.messages;
  const last = Array.isArray(messages) ? messages.at(-1) : undefined;
  if (last?.role !== 'tool' || !Array.isArray(last.content)) return undefined;
  const results: ClientToolResultInput[] = [];
  for (const part of last.content) {
    if (part.type !== 'tool-result') continue;
    results.push(part);
  }
  return results;
}

/**
 * Returns whether a recorded client tool call still waits for a `tool-result`
 * submission from the app.
 */
export function isPendingClientToolCall(
  call: HarnessAgentLogClientToolCall,
): boolean {
  return call.submission == null && call.result == null;
}

/**
 * Validates client tool results against the session's log (and any declared
 * `outputSchema` on the tool) and returns the new ones to append, in their
 * given order.
 *
 * Results for client tool calls that already have a submission or an applied
 * result are skipped. Throws for malformed results, invalid outputs against
 * `outputSchema`, duplicate `toolCallId`s, unknown `toolCallId`s, calls from
 * finished turns, and (with `requireAll`) any pending client tool call of the
 * current turn still unanswered.
 */
export async function selectClientToolResults(options: {
  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * The agent's merged tools (built-in and host), used to validate client tool
   * results against `outputSchema` when declared.
   */
  tools: ToolSet;

  /**
   * Client tool results provided by the caller.
   */
  results: ReadonlyArray<ClientToolResultInput>;

  /**
   * Whether every pending client tool call of the current turn must be
   * answered by `results`.
   */
  requireAll: boolean;

  /**
   * Name of the called method, for error messages.
   */
  functionName: string;
}): Promise<ClientToolResultInput[]> {
  const { log, tools, results, requireAll, functionName } = options;
  const runningTurnId = log.getCurrentTurn()?.start.data.turnId;
  const seen = new Set<string>();
  const selected: ClientToolResultInput[] = [];

  for (const result of results) {
    if (
      result == null ||
      result.type !== 'tool-result' ||
      typeof result.toolCallId !== 'string' ||
      typeof result.toolName !== 'string' ||
      result.output == null ||
      typeof result.output !== 'object'
    ) {
      throw new Error(
        `HarnessAgent.${functionName}: invalid client tool result.`,
      );
    }
    if (seen.has(result.toolCallId)) {
      throw new Error(
        `HarnessAgent.${functionName}: the client tool call '${result.toolCallId}' is answered more than once.`,
      );
    }
    seen.add(result.toolCallId);

    const call = log.getClientToolCall({ toolCallId: result.toolCallId });
    if (call == null) {
      throw new Error(
        `HarnessAgent.${functionName}: unknown client tool call '${result.toolCallId}'.`,
      );
    }
    if (runningTurnId == null || call.turnId !== runningTurnId) {
      throw new Error(
        `HarnessAgent.${functionName}: the client tool call '${result.toolCallId}' belongs to a turn that is not running.`,
      );
    }
    if (!isPendingClientToolCall(call)) continue;

    const toolName = call.request.data.toolName;
    const tool = Object.hasOwn(tools, toolName) ? tools[toolName] : undefined;
    if (
      tool?.outputSchema != null &&
      (result.output.type === 'json' ||
        result.output.type === 'text' ||
        result.output.type === 'content')
    ) {
      const parsed = await safeValidateTypes({
        value: result.output.value,
        schema: tool.outputSchema,
      });
      if (!parsed.success) {
        throw new Error(
          `HarnessAgent.${functionName}: invalid client tool result output for '${toolName}' ('${result.toolCallId}'): ${parsed.error.message}`,
        );
      }
    }

    selected.push(result);
  }

  if (requireAll && runningTurnId != null) {
    const answered = new Set(selected.map(item => item.toolCallId));
    const missing = log
      .getClientToolCalls({ turnId: runningTurnId })
      .find(
        call =>
          isPendingClientToolCall(call) &&
          !answered.has(call.request.data.toolCallId),
      );
    if (missing != null) {
      throw new Error(
        `HarnessAgent.${functionName}: missing client tool result for '${missing.request.data.toolCallId}'.`,
      );
    }
  }

  return selected;
}

/**
 * Appends validated `tool-result` submissions to the session log.
 */
export async function appendClientToolResults(options: {
  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * Validated client tool results to append.
   */
  results: ReadonlyArray<ClientToolResultInput>;
}): Promise<void> {
  const { log, results } = options;
  for (const result of results) {
    await log.append({
      type: 'submission',
      id: generateId(),
      data: {
        type: 'tool-result',
        toolCallId: result.toolCallId,
        toolName: result.toolName,
        output: result.output,
      },
    });
  }
}

/**
 * Extracts the raw JSON value and error message (if any) from a
 * `ToolResultOutput` for `HarnessV2ToolExecutionOutput`.
 */
function toExecutionOutcomeFromToolResultOutput(options: {
  /**
   * Client-supplied `ToolResultOutput`.
   */
  output: ToolResultOutput;
}):
  | { kind: 'result'; raw: JSONValue; value: HarnessV2ToolExecutionValue }
  | { kind: 'error'; message: string } {
  const { output } = options;
  switch (output.type) {
    case 'error-text':
      return { kind: 'error', message: output.value };
    case 'error-json':
      return { kind: 'error', message: JSON.stringify(output.value) };
    case 'text':
      return {
        kind: 'result',
        raw: output.value,
        value: {
          raw: output.value,
          modelOutput: output,
        },
      };
    case 'json':
      return {
        kind: 'result',
        raw: output.value,
        value: {
          raw: output.value,
          modelOutput: output,
        },
      };
    case 'execution-denied': {
      const raw: JSONValue = output.reason ?? 'Tool execution was denied.';
      return {
        kind: 'result',
        raw,
        value: {
          raw,
          modelOutput: output,
        },
      };
    }
    case 'content': {
      const raw: JSONValue = output.value.map(part =>
        part.type === 'text' ? part.text : { type: part.type },
      );
      return {
        kind: 'result',
        raw,
        value: {
          raw,
          modelOutput: output,
        },
      };
    }
  }
}

/**
 * Resolves a client tool call (a host tool without `execute`) inside
 * `executeHostTool()`.
 *
 * - Records `client-tool-request:${toolCallId}` once per call.
 * - While no `tool-result` submission exists, returns
 *   `{ type: 'suspended', reason: 'client-tool' }`.
 * - Once a `tool-result` submission exists, records
 *   `client-tool-result:${toolCallId}`, emits the final `tool-result` or
 *   `tool-error` stream part, and returns the execution outcome to the adapter.
 */
export async function resolveClientToolCall<
  T extends JSONValue = JSONValue,
>(options: {
  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * Stream writer owned by the current drive.
   */
  writer: HarnessAgentStreamWriter;

  /**
   * Stop abort signal of the current drive.
   */
  stopAbortSignal: AbortSignal;

  /**
   * ID of the client tool call.
   */
  toolCallId: string;

  /**
   * Name of the client tool.
   */
  toolName: string;

  /**
   * Validated JSON input passed to the client tool.
   */
  input: JSONValue;

  /**
   * Optional harness metadata to attach as `providerMetadata` on emitted
   * `tool-result` and `tool-error` stream parts.
   */
  harnessMetadata?: HarnessV2Metadata;
}): Promise<HarnessV2ToolExecutionOutput<T>> {
  const {
    log,
    writer,
    stopAbortSignal,
    toolCallId,
    toolName,
    input,
    harnessMetadata,
  } = options;

  const existing = log.getClientToolCall({ toolCallId });
  if (existing?.result != null) {
    const outcome = toExecutionOutcomeFromToolResultOutput({
      output: existing.result.data.output,
    });
    if (outcome.kind === 'error') {
      return { type: 'error', error: { message: outcome.message } };
    }
    return {
      type: 'result',
      value: outcome.value as HarnessV2ToolExecutionValue<T>,
    };
  }

  if (stopAbortSignal.aborted) {
    return { type: 'interrupted', retryable: true };
  }

  const turnId = log.getCurrentTurn()?.start.data.turnId;
  if (turnId == null) {
    return { type: 'suspended', reason: 'client-tool' };
  }

  if (existing == null) {
    await log.append({
      type: 'client-tool-request',
      id: `client-tool-request:${toolCallId}`,
      data: {
        turnId,
        toolCallId,
        toolName,
        input,
      },
    });
  }

  const current = log.getClientToolCall({ toolCallId });
  const submission = current?.submission;
  if (submission == null || submission.data.type !== 'tool-result') {
    return { type: 'suspended', reason: 'client-tool' };
  }

  const resultOutput = submission.data.output;
  const resultEventId = `client-tool-result:${toolCallId}`;
  const appended = await log.append({
    type: 'client-tool-result',
    id: resultEventId,
    data: {
      turnId,
      toolCallId,
      toolName,
      output: resultOutput,
      submissionId: submission.id,
    },
  });

  const outcome = toExecutionOutcomeFromToolResultOutput({
    output: resultOutput,
  });
  if (appended) {
    if (outcome.kind === 'error') {
      writer.emit({
        part: {
          type: 'tool-error',
          toolCallId,
          toolName,
          input,
          error: outcome.message,
          ...(harnessMetadata != null && {
            providerMetadata: harnessMetadata,
          }),
        },
        key: resultEventId,
      });
    } else {
      const toolResultPart: {
        type: 'tool-result';
        toolCallId: string;
        toolName: string;
        input: unknown;
        output: SerializableValue;
        modelOutput?: typeof outcome.value.modelOutput;
        providerMetadata?: HarnessV2Metadata;
      } = {
        type: 'tool-result',
        toolCallId,
        toolName,
        input,
        output: outcome.raw,
        ...(harnessMetadata != null && { providerMetadata: harnessMetadata }),
      };
      if (outcome.value.modelOutput != null) {
        toolResultPart.modelOutput = outcome.value.modelOutput;
      }
      writer.emit({
        part: toolResultPart,
        key: resultEventId,
      });
    }
  }

  if (outcome.kind === 'error') {
    return { type: 'error', error: { message: outcome.message } };
  }
  return {
    type: 'result',
    value: outcome.value as HarnessV2ToolExecutionValue<T>,
  };
}
