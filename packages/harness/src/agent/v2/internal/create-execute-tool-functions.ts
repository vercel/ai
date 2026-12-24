import { resolveClientToolCall } from './client-tool';
import { nowTimestamp } from './process-clock';
import {
  isSerializableValue,
  type JSONValue,
  type SerializableValue,
} from '@ai-sdk/provider';
import {
  executeTool,
  getErrorMessage,
  isExecutableTool,
  safeValidateTypes,
  type Context,
  type Experimental_SandboxSession as SandboxSession,
  type Tool,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import { InvalidToolInputError, NoSuchToolError } from 'ai';
import { createToolModelOutput, validateToolContext } from 'ai/internal';
import { HarnessAdapterContractError } from '../../../errors/harness-adapter-contract-error';
import { HarnessCancellationError } from '../../../errors/harness-cancellation-error';
import { HarnessInvalidDriveStateError } from '../../../errors/harness-invalid-drive-state-error';
import type { HarnessV2BuiltinToolSet } from '../../../v2/harness-v2-builtin-tool';
import type {
  HarnessV2ExecuteBuiltinToolFunction,
  HarnessV2ExecuteHostToolFunction,
  HarnessV2ExecuteMcpToolFunction,
  HarnessV2ToolExecutionOutput,
  HarnessV2ToolExecutionValue,
} from '../../../v2/harness-v2-drive-context';
import type { HarnessV2NetworkSandboxSession } from '../../../v2/harness-v2-network-sandbox-session';
import type { HarnessV2Metadata } from '../../../v2/harness-v2-stream-part';
import {
  evaluateBuiltinToolApprovalPolicy,
  type NormalizedBuiltinToolApprovalPolicy,
} from './builtin-tool-approval-policy';
import { resolveCanonicalToolCall, resolveToolMetadata } from './builtin-tools';
import { restrictSandboxSession } from './create-scoped-sandbox-session';
import { isPlainJSONValue, isSameJSONValue } from './utils';
import {
  createToolApprovalUnsupportedError,
  describeToolCallDenial,
  getRecordedToolApprovalStatus,
  requiresApproval,
  resolveToolApprovalStatus,
  resolveToolCallApproval,
  type ToolApprovalPolicy,
} from './tool-approval';
import {
  canRetry,
  type HarnessAgentEffectContext,
  type HarnessAgentEffectFunction,
} from './create-effect-function';
import type { HarnessAgentLog } from './create-log';
import type { HarnessAgentStreamWriter } from './create-stream-writer';

/**
 * Executes one of the app's own tools as a recorded effect. Same as
 * `HarnessV2ExecuteHostToolFunction`, redeclared so the engine does not depend
 * on the adapter-facing type.
 *
 * Each call is recorded as the effect `tool:${toolCallId}` under the tool's
 * replay policy, so a recorded call returns its recorded outcome without
 * running the tool again. Tool values are converted to JSON, and the
 * `tool-result` parts are emitted by the engine. A client tool (no `execute`)
 * resolves `suspended` without being recorded.
 *
 * A tool that the agent's `toolApproval` setting gives a status other than
 * `not-applicable` asks for approval once its call is valid. The engine records
 * the approval request and emits its parts itself. `approved` runs the tool,
 * `denied` resolves `denied`, and `user-approval` resolves `suspended` (reason
 * `approval`) until a user's approval response arrives, then runs the tool or
 * resolves `denied`. A suspended call has no recorded execution outcome, so a
 * later drive runs it through the host again. A call may be denied by the
 * user or by the approval policy.
 */
export type HarnessAgentExecuteHostToolFunction =
  HarnessV2ExecuteHostToolFunction;

/**
 * Executes one of the harness's built-in tools, implemented by the adapter, as
 * a recorded effect. Same as `HarnessV2ExecuteBuiltinToolFunction`,
 * redeclared so the engine does not depend on the adapter-facing type.
 *
 * Each call is recorded as the effect `tool:${toolCallId}` under the built-in
 * tool's replay policy, and the adapter's `execute` runs inside it, so a
 * recorded call returns its recorded outcome without running again. The
 * `tool-result` parts are emitted by the engine.
 */
export type HarnessAgentExecuteBuiltinToolFunction =
  HarnessV2ExecuteBuiltinToolFunction;

/**
 * Prefix of the key of a tool call effect, followed by the tool call ID.
 */
const TOOL_EFFECT_KEY_PREFIX = 'tool:';

/**
 * Prefix of the name of a tool call effect, followed by the tool name.
 */
const TOOL_EFFECT_NAME_PREFIX = 'tool.';

/**
 * Returns the tool call ID and the tool name of an effect recorded by
 * `executeHostTool()` or `executeBuiltinTool()`, from its key
 * (`tool:${toolCallId}`) and name (`tool.${toolName}`). Returns `undefined`
 * for any other effect.
 */
export function parseToolEffect(options: {
  /**
   * Key of the effect.
   */
  key: string;

  /**
   * Name of the effect.
   */
  name: string;
}):
  | {
      /**
       * ID of the tool call.
       */
      toolCallId: string;

      /**
       * Name of the called tool.
       */
      toolName: string;
    }
  | undefined {
  const { key, name } = options;
  if (
    !key.startsWith(TOOL_EFFECT_KEY_PREFIX) ||
    !name.startsWith(TOOL_EFFECT_NAME_PREFIX)
  ) {
    return undefined;
  }
  return {
    toolCallId: key.slice(TOOL_EFFECT_KEY_PREFIX.length),
    toolName: name.slice(TOOL_EFFECT_NAME_PREFIX.length),
  };
}

/**
 * Returns the tool registered under the name as an own property, if any.
 */
function getTool(options: {
  /**
   * Tools to look the tool up in.
   */
  tools: ToolSet;

  /**
   * Name of the tool to look up.
   */
  toolName: string;
}): Tool | undefined {
  return Object.hasOwn(options.tools, options.toolName)
    ? options.tools[options.toolName]
    : undefined;
}

/**
 * Returns whether a tool is executed by the provider rather than the host.
 */
function isProviderExecuted(tool: Tool): boolean {
  return tool.type === 'provider' && tool.isProviderExecuted;
}

/**
 * Converts an in-process tool output to a plain JSON value, the same way the
 * AI SDK converts tool outputs for the model: applies `toJSON` (e.g. a `Date`
 * becomes an ISO string), drops `undefined` object properties, and turns a
 * top-level `undefined` into `null`.
 *
 * The value is round-tripped through `JSON.stringify`, so the parsed text is
 * produced from a value that is already materialized in this process and is
 * not untrusted input. `JSON.parse` is used deliberately instead of the
 * secure parser from `@ai-sdk/provider-utils`: the secure parser rejects own
 * `__proto__` and `constructor.prototype` keys, which are valid data in tool
 * outputs (e.g. rows from an external API). `JSON.parse` defines `__proto__`
 * as an own data property and never modifies the prototype chain, so
 * preserving these keys here is safe. Do not reuse this pattern for text that
 * comes from outside the process; use `parseJSON` / `safeParseJSON` instead.
 */
function toJSONValue(options: {
  /**
   * Tool output to convert.
   */
  value: unknown;
}): JSONValue {
  if (options.value === undefined) {
    return null;
  }

  const serialized = JSON.stringify(options.value);
  // oxlint-disable-next-line ai-sdk/no-direct-json-parse -- see the function comment.
  return serialized === undefined ? null : JSON.parse(serialized);
}

/**
 * Rejects tool call input that is not a plain JSON value.
 *
 * `input` is typed `JSONValue`, but adapters often hold runtime payloads
 * typed `any` (e.g. from `JSON.parse`), which bypass the type. Rejecting them
 * here reports the contract violation clearly instead of failing later while
 * recording the effect.
 */
function assertJSONInput(options: {
  /**
   * Tool call input passed by the adapter.
   */
  input: JSONValue;

  /**
   * Name of the drive context function, for the error message.
   */
  functionName: 'executeHostTool' | 'executeBuiltinTool' | 'executeMcpTool';
}): void {
  if (!isPlainJSONValue({ value: options.input })) {
    throw new Error(
      `HarnessAgent.${options.functionName}: \`input\` must be a JSON value.`,
    );
  }
}

/**
 * Rejects a value produced by an adapter's `execute` that cannot be recorded
 * as a tool value. Thrown inside the attempt, so it becomes the call's
 * `error` outcome.
 */
function validateBuiltinToolValue(options: {
  /**
   * Partial or final value produced by `execute`.
   */
  value: HarnessV2ToolExecutionValue;
  functionName: 'executeBuiltinTool' | 'executeMcpTool';
}): void {
  const { value } = options;
  if (
    value == null ||
    typeof value !== 'object' ||
    !Object.hasOwn(value, 'raw') ||
    !isPlainJSONValue({ value: value.raw })
  ) {
    throw new Error(
      `HarnessAgent.${options.functionName}: \`raw\` must be a JSON value.`,
    );
  }
  if (
    value.modelOutput !== undefined &&
    !isSerializableValue(value.modelOutput)
  ) {
    throw new Error(
      `HarnessAgent.${options.functionName}: \`modelOutput\` must be serializable.`,
    );
  }
}

/**
 * Returns whether a tool call is dynamic, matching its translated `tool-call`
 * part: its tool is neither one of the agent's tools nor one of the harness's
 * built-in tools (e.g. an MCP tool), or it is a dynamic tool.
 */
export function isDynamicToolCall(options: {
  /**
   * Name of the called tool.
   */
  toolName: string;

  /**
   * The agent's tools.
   */
  tools: ToolSet;

  /**
   * The harness's built-in tools.
   */
  builtinTools: HarnessV2BuiltinToolSet;
}): boolean {
  const { toolName, tools, builtinTools } = options;
  const tool = Object.hasOwn(tools, toolName)
    ? tools[toolName]
    : Object.hasOwn(builtinTools, toolName)
      ? builtinTools[toolName]
      : undefined;
  return tool == null || tool.type === 'dynamic';
}

/**
 * Returns the error message of a failed attempt for its `tool-error` part, or
 * `undefined` if the attempt was aborted or the drive state is invalid, which
 * are not tool failures and emit no part. A `HarnessCancellationError` keeps
 * its message unchanged, so the call shows as ended by the cancel.
 */
function getToolErrorMessage(options: {
  /**
   * Context of the attempt that failed.
   */
  context: HarnessAgentEffectContext;

  /**
   * What the attempt threw.
   */
  error: unknown;
}): string | undefined {
  const { context, error } = options;
  if (
    context.abortSignal.aborted ||
    HarnessInvalidDriveStateError.isInstance(error) ||
    HarnessAdapterContractError.isInstance(error)
  ) {
    return undefined;
  }
  try {
    return HarnessCancellationError.isInstance(error)
      ? error.message
      : (getErrorMessage(error) ?? String(error));
  } catch {
    return 'Unknown effect error';
  }
}

/**
 * Creates the drive context's `executeHostTool()` and `executeBuiltinTool()`
 * for one drive.
 *
 * Both run each call as the effect `tool:${toolCallId}` named
 * `tool.${toolName}`, with the tool's `replay` policy (`'never'` when
 * omitted). A call already recorded returns its recorded outcome: the tool
 * does not run again and no stream parts are emitted again. A recorded
 * retryable interruption runs the tool again in a new attempt. Every
 * preliminary, final and error `tool-result` part is emitted through the
 * attempt's `emit()`, so readers can retract them if the attempt is
 * interrupted. An aborted attempt emits no error part and resolves
 * `interrupted`. Input that is not a JSON value rejects without recording,
 * since it can only come from an adapter bug. Concurrent calls with the same
 * `toolCallId` reject through `effect()`.
 *
 * `executeHostTool()` runs one of the app's own tools. Inside a fresh
 * attempt, the call is validated (unknown or provider-executed tools, input
 * that does not match the input schema, tool context), the sandbox is
 * resolved, a `tool-execution-start` event is committed, and the tool is
 * executed. Validation failures and thrown errors become recorded `error`
 * outcomes. A tool that sets `needsApproval` is refused with a
 * `HarnessCapabilityUnsupportedError` before validation, the sandbox lookup
 * and the execution, since the engine cannot request the consent it asks for.
 * Preliminary values of a generator tool are recorded as partial output.
 * Values are converted to JSON, and `modelOutput` is computed from the raw
 * output only when the tool defines `toModelOutput`. A tool without `execute`
 * that the provider does not execute is a client tool: the call resolves
 * `suspended` without being recorded.
 *
 * Before running a valid call (a known executable tool without
 * `needsApproval`, with input that matches its input schema) that the
 * `toolApproval` setting gives a status other than `not-applicable`, or that
 * already has a recorded approval, `executeHostTool()` resolves its approval.
 * A `toolApproval` function is called for a call without a recorded approval
 * only. Calls that are already recorded and invalid calls skip this, so
 * invalid calls are recorded as `error` outcomes without asking. The
 * approval request is recorded once per tool
 * call (ID `tool-approval-request:${toolCallId}`, with a generated approval
 * ID) and its `tool-approval-request` part is emitted when it is new.
 * `approved` and `denied` statuses record an automatic response right away
 * (`isAutomatic` on the request) and emit `tool-approval-response`.
 * A `user-approval` call resolves `suspended` (reason `approval`) until the
 * log has a `tool-approval-response` submission for it, which the recorded
 * response (ID `tool-approval-response:${toolCallId}`) then delivers; no
 * response part is emitted for it, since the app sent it. An approved call
 * runs like any other call. A denied call resolves `denied` without being
 * recorded as an effect, and emits `tool-output-denied` along with its
 * newly recorded response. Once the drive stopped, a call whose approval
 * would need a new record resolves a retryable `interrupted` instead.
 *
 * `executeBuiltinTool()` runs one of the harness's built-in tools with the
 * implementation the adapter passes as `execute`, with the attempt's abort
 * signal, after committing a `tool-execution-start` event. Each value an
 * async iterable yields is recorded as partial output and emitted as a
 * preliminary `tool-result` part; the last one is the final value, emitted as
 * the final `tool-result` part once the iterable is done. A promise's value is
 * emitted as the final `tool-result` part and recorded as partial output once,
 * then as the final value. A value that is not a valid tool value, an
 * iterable that yields nothing and a thrown error become recorded `error`
 * outcomes. A call to a tool that is not one of the harness's built-in tools
 * is recorded as an `error` without running `execute`.
 *
 * The `tool-execution-start` event (ID `tool-execution-start:${startId}`) is
 * committed right before the tool runs. An attempt that a crashed drive left
 * unfinished without it provably never ran its tool, so recovery records it
 * as retryable regardless of the tool's replay policy.
 */
export function createExecuteToolFunctions(options: {
  /**
   * Engine log of the session, used to record `tool-execution-start` events.
   */
  log: HarnessAgentLog;

  /**
   * The agent's own tools, without the harness's built-in tools.
   */
  tools: ToolSet;

  /**
   * Host-only context for the agent's own tools.
   */
  toolsContext?: Readonly<Record<string, unknown>>;

  /**
   * Resolves the active turn's host-only `runtimeContext` and `toolsContext`,
   * from one resolution, so that `toolApproval` functions decide on the same
   * context the host tools run with. Takes precedence over static
   * `toolsContext` when provided; defaults to an empty `runtimeContext`.
   */
  getTurnContext?: () => Promise<{
    runtimeContext: Context;
    toolsContext: Readonly<Record<string, unknown>>;
  }>;

  /**
   * The harness's built-in tools.
   */
  builtinTools: HarnessV2BuiltinToolSet;

  /**
   * Effect function of the current drive.
   */
  effect: HarnessAgentEffectFunction;

  /**
   * Writer for the session's stream, owned by the current drive, used for
   * the approval parts of host tools.
   */
  writer: HarnessAgentStreamWriter;

  /**
   * The agent's normalized `toolApproval` setting. Defaults to no approvals.
   */
  toolApproval?: ToolApprovalPolicy;

  /**
   * The agent's normalized `builtinToolApprovalPolicy` setting. Defaults to
   * `{ status: { type: 'not-applicable' }, overrides: {} }`.
   */
  builtinToolApprovalPolicy?: NormalizedBuiltinToolApprovalPolicy;

  /**
   * Returns the active built-in tool names for the current turn when tool
   * filtering disables one or more built-in tools, or `undefined` when all
   * built-in tools are active.
   */
  getActiveBuiltinToolNames?: () => ReadonlyArray<string> | undefined;

  /**
   * Returns the names of the host tools that are active in the current turn.
   * A call for a configured host tool that is missing from this list was
   * filtered out by `activeTools`, `inactiveTools` or `prepareCall`, so it is
   * denied instead of running the tool. Returns `undefined` when the active
   * host tools are unknown, which keeps the call allowed.
   */
  getActiveHostToolNames?: () => ReadonlyArray<string> | undefined;

  /**
   * Resolves the session's absolute POSIX work directory when needed for file
   * path policy rules.
   */
  getWorkDir?: () => Promise<string>;

  /**
   * Resolves the sandbox user's `$HOME` directory when needed for `$HOME/...`
   * policy rules or `~` tool paths.
   */
  getHomeDir?: () => Promise<string | undefined>;

  /**
   * Aborts once the drive ended. Approval records are not written anymore
   * afterwards.
   */
  stopAbortSignal: AbortSignal;

  /**
   * Resolves the session's sandbox session. Called only inside a fresh
   * attempt of an executable host tool.
   */
  getSandboxSession: () => Promise<
    SandboxSession | HarnessV2NetworkSandboxSession
  >;
}): {
  executeHostTool: HarnessAgentExecuteHostToolFunction;
  executeBuiltinTool: HarnessAgentExecuteBuiltinToolFunction;
  executeMcpTool: HarnessV2ExecuteMcpToolFunction;
} {
  const {
    log,
    tools,
    toolsContext = {},
    getTurnContext = async () => ({ runtimeContext: {}, toolsContext }),
    builtinTools,
    effect,
    writer,
    toolApproval = {},
    builtinToolApprovalPolicy = {
      status: { type: 'not-applicable' },
      overrides: {},
    },
    getActiveBuiltinToolNames,
    getActiveHostToolNames,
    getWorkDir = async () => '/',
    getHomeDir = async () => undefined,
    stopAbortSignal,
    getSandboxSession,
  } = options;

  /**
   * Commits the `tool-execution-start` event of an attempt, right before its
   * tool runs.
   */
  async function markExecutionStart(
    context: HarnessAgentEffectContext,
  ): Promise<void> {
    await log.append({
      type: 'tool-execution-start',
      id: `tool-execution-start:${context.startId}`,
      data: { startId: context.startId },
    });
  }

  /**
   * Returns the validated input of a valid host tool call, i.e. of a call
   * whose run would reach the tool's `execute`: a known executable tool that
   * does not set `needsApproval`, with input that matches its input schema.
   * Returns `undefined` for an invalid call. Approval is only asked for valid
   * calls; invalid ones are recorded as errors.
   */
  async function parseHostToolInput(options: {
    /**
     * The called tool, if it is one of the agent's own tools.
     */
    tool?: Tool;

    /**
     * Tool input, already parsed from the model's JSON.
     */
    toolInput: JSONValue;
  }): Promise<{ value: unknown } | undefined> {
    const { tool, toolInput } = options;
    if (
      tool == null ||
      isProviderExecuted(tool) ||
      !isExecutableTool(tool) ||
      requiresApproval(tool)
    ) {
      return undefined;
    }
    const parsed = await safeValidateTypes({
      value: toolInput,
      schema: tool.inputSchema,
    });
    return parsed.success ? { value: parsed.value } : undefined;
  }

  /**
   * Runs one attempt of a host tool call, emitting its `tool-result` parts
   * and yielding its partial and final values for the effect to record.
   *
   * @yields A `HarnessV2ToolExecutionValue` per preliminary value, then the
   * final value with its model output. The effect records them as partial
   * and final output, so they are exactly what `executeHostTool()` returns.
   */
  async function* runHostTool(options: {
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
     * The called tool, if it is one of the agent's own tools.
     */
    tool?: Tool;

    /**
     * Tool input as validated before the call's approval, if it was. The tool
     * runs with it instead of validating again, so that a schema with dynamic
     * defaults or transforms cannot run the tool with input other than the
     * one its `toolApproval` function decided on.
     */
    validatedInput?: { value: unknown };

    /**
     * Context of the current effect attempt.
     */
    context: HarnessAgentEffectContext;

    /**
     * Optional harness metadata to attach as `providerMetadata` on emitted
     * `tool-result` and `tool-error` stream parts.
     */
    harnessMetadata?: HarnessV2Metadata;
  }): AsyncGenerator<SerializableValue> {
    const {
      toolCallId,
      toolName,
      toolInput,
      tool,
      validatedInput,
      context,
      harnessMetadata,
    } = options;
    const toolMetadata = resolveToolMetadata({
      toolName,
      tools,
      input: toolInput,
    });
    const toolCallFields = isDynamicToolCall({ toolName, tools, builtinTools })
      ? {
          toolCallId,
          toolName,
          input: toolInput,
          dynamic: true as const,
          ...(toolMetadata != null && { toolMetadata }),
          ...(harnessMetadata != null && { providerMetadata: harnessMetadata }),
        }
      : {
          toolCallId,
          toolName,
          input: toolInput,
          ...(toolMetadata != null && { toolMetadata }),
          ...(harnessMetadata != null && { providerMetadata: harnessMetadata }),
        };

    let toolExecutionMs: number | undefined;
    let emittedError = false;
    try {
      /*
       * Fails closed for a tool that asks for consent: the agent may have been
       * built before the requirement was added, or its tool set may have been
       * changed after construction. The refusal is recorded as an error tool
       * result like any other tool failure, so the call never runs the tool.
       */
      if (tool != null && requiresApproval(tool)) {
        /*
         * TODO: Implement host-tool approval requests and responses before
         * launching HarnessV2 instead of rejecting approval-requiring tools.
         */
        throw createToolApprovalUnsupportedError({ toolName });
      }

      if (tool == null || isProviderExecuted(tool) || !isExecutableTool(tool)) {
        throw new NoSuchToolError({
          toolName,
          availableTools: Object.keys(tools).filter(name => {
            const candidate = getTool({ tools, toolName: name });
            return (
              candidate != null &&
              !isProviderExecuted(candidate) &&
              isExecutableTool(candidate)
            );
          }),
        });
      }

      const parsedInput =
        validatedInput != null
          ? { success: true as const, value: validatedInput.value }
          : await safeValidateTypes({
              value: toolInput,
              schema: tool.inputSchema,
            });
      if (!parsedInput.success) {
        throw new InvalidToolInputError({
          toolName,
          toolInput: JSON.stringify(toolInput),
          cause: parsedInput.error,
        });
      }

      let toolContext: unknown;
      try {
        const resolvedToolsContext = (await getTurnContext()).toolsContext;
        toolContext = await validateToolContext({
          toolName,
          context: Object.hasOwn(resolvedToolsContext, toolName)
            ? resolvedToolsContext[toolName]
            : undefined,
          contextSchema: tool.contextSchema,
        });
      } catch {
        /*
         * Tool context is host-only and can contain credentials, so neither
         * its value nor schema diagnostics may reach the recorded error or the
         * model.
         */
        throw new Error('Tool context validation failed.');
      }

      const sandboxSession = await getSandboxSession();
      await markExecutionStart(context);

      let rawOutput: unknown;
      const executionStart = nowTimestamp();
      try {
        for await (const part of executeTool({
          tool,
          input: parsedInput.value,
          options: {
            toolCallId,
            // TODO: Pass the turn's messages once the engine tracks them.
            messages: [],
            abortSignal: context.abortSignal,
            context: toolContext as never,
            experimental_sandbox: restrictSandboxSession({
              session: sandboxSession,
            }),
          },
        })) {
          if (part.type === 'preliminary') {
            const raw = toJSONValue({ value: part.output });
            const partialModelOutput =
              tool.toModelOutput == null
                ? undefined
                : await createToolModelOutput({
                    toolCallId,
                    input: parsedInput.value,
                    output: part.output,
                    tool,
                    errorMode: 'none',
                  });
            if (
              partialModelOutput != null &&
              !isSerializableValue(partialModelOutput)
            ) {
              throw new Error(
                `The model output of tool '${toolName}' is not serializable.`,
              );
            }
            const partialToolResultPart: {
              type: 'tool-result';
              toolCallId: string;
              toolName: string;
              input: unknown;
              output: JSONValue;
              preliminary: true;
              modelOutput?: typeof partialModelOutput;
            } = {
              type: 'tool-result',
              ...toolCallFields,
              output: raw,
              preliminary: true,
            };
            if (partialModelOutput != null) {
              partialToolResultPart.modelOutput = partialModelOutput;
            }
            context.emit(partialToolResultPart);
            const partialValue: HarnessV2ToolExecutionValue =
              partialModelOutput != null
                ? { raw, modelOutput: partialModelOutput }
                : { raw };
            yield partialValue as SerializableValue;
          } else {
            rawOutput = part.output;
          }
        }
      } catch (error) {
        toolExecutionMs = Math.max(0, nowTimestamp() - executionStart);
        const message = getToolErrorMessage({ context, error });
        if (message != null) {
          emittedError = true;
          context.emit({
            type: 'tool-error',
            ...toolCallFields,
            error: message,
            toolExecutionMs,
          });
        }
        throw error;
      }
      toolExecutionMs = Math.max(0, nowTimestamp() - executionStart);

      const raw = toJSONValue({ value: rawOutput });
      const modelOutput =
        tool.toModelOutput == null
          ? undefined
          : await createToolModelOutput({
              toolCallId,
              input: parsedInput.value,
              output: rawOutput,
              tool,
              errorMode: 'none',
            });
      if (modelOutput != null && !isSerializableValue(modelOutput)) {
        throw new Error(
          `The model output of tool '${toolName}' is not serializable.`,
        );
      }

      const toolResultPart: {
        type: 'tool-result';
        toolCallId: string;
        toolName: string;
        input: unknown;
        output: JSONValue;
        modelOutput?: typeof modelOutput;
        toolExecutionMs?: number;
      } = {
        type: 'tool-result',
        ...toolCallFields,
        output: raw,
        toolExecutionMs,
      };
      if (modelOutput != null) {
        toolResultPart.modelOutput = modelOutput;
      }
      context.emit(toolResultPart);
      /*
       * The cast is needed because `ToolResultOutput` contains interfaces,
       * which TypeScript never treats as `SerializableValue`; the value was
       * verified to be serializable at runtime above.
       */
      yield (
        modelOutput == null
          ? { raw }
          : {
              raw,
              modelOutput,
            }
      ) satisfies HarnessV2ToolExecutionValue;
    } catch (error) {
      if (!emittedError) {
        const message = getToolErrorMessage({ context, error });
        if (message != null) {
          context.emit({
            type: 'tool-error',
            ...toolCallFields,
            error: message,
            ...(toolExecutionMs != null && { toolExecutionMs }),
          });
        }
      }
      throw error;
    }
  }

  /**
   * Runs one attempt of an adapter-managed built-in or MCP tool call. Built-in
   * calls require a declared built-in tool; MCP calls have already been
   * resolved by the adapter. Commits the attempt's `tool-execution-start`
   * event before running the adapter's `execute`.
   *
   * If `execute` returns an async iterable, each value it produces is emitted
   * as a preliminary `tool-result` part and yielded, and the last one is
   * emitted as the final `tool-result` part once the iterable is done. If it
   * returns a promise, its value is emitted as the final `tool-result` part
   * and yielded once. Errors emit the error `tool-result` part and rethrow.
   *
   * @yields Each value the tool produces. The effect records every yielded
   * value as partial output and the last one as the final output, so the
   * recorded output is exactly what the drive context executor returns.
   */
  async function* runBuiltinTool(options: {
    /**
     * ID of the tool call.
     */
    toolCallId: string;

    /**
     * Name of the called tool.
     */
    toolName: string;

    /**
     * The called built-in tool, if it is one.
     */
    tool?: HarnessV2BuiltinToolSet[string];

    /**
     * Runs the tool, supplied by the adapter.
     */
    execute: NonNullable<
      Parameters<HarnessAgentExecuteBuiltinToolFunction>[0]['execute']
    >;

    /**
     * Tool input, already parsed from the model's JSON.
     */
    input: JSONValue;

    /**
     * Context of the current effect attempt.
     */
    context: HarnessAgentEffectContext;

    /**
     * Whether the call is an MCP tool call rather than a built-in tool call.
     */
    mcp?: boolean;

    /**
     * Optional harness metadata to attach as `providerMetadata` on emitted
     * `tool-result` and `tool-error` stream parts.
     */
    harnessMetadata?: HarnessV2Metadata;
  }): AsyncGenerator<SerializableValue> {
    const {
      toolCallId,
      toolName,
      tool,
      execute,
      input,
      context,
      mcp,
      harnessMetadata,
    } = options;
    /*
     * MCP tools are defined at runtime, so their calls are dynamic. Built-in
     * tools are executed by the harness runtime, so their calls are reported
     * as provider-executed on AI SDK stream parts.
     */
    const toolMetadata = mcp
      ? undefined
      : resolveToolMetadata({
          toolName,
          tools,
          builtinTools,
          input,
        });
    const toolCallFields = mcp
      ? {
          toolCallId,
          toolName,
          input,
          dynamic: true as const,
          ...(harnessMetadata != null && { providerMetadata: harnessMetadata }),
        }
      : isDynamicToolCall({ toolName, tools, builtinTools })
        ? {
            toolCallId,
            toolName,
            input,
            dynamic: true as const,
            providerExecuted: true,
            ...(toolMetadata != null && { toolMetadata }),
            ...(harnessMetadata != null && {
              providerMetadata: harnessMetadata,
            }),
          }
        : {
            toolCallId,
            toolName,
            input,
            providerExecuted: true,
            ...(toolMetadata != null && { toolMetadata }),
            ...(harnessMetadata != null && {
              providerMetadata: harnessMetadata,
            }),
          };

    /**
     * Emits the `tool-result` part of a value the tool produced, or its
     * `tool-error` part if the value is an error.
     */
    function emitValue(options: {
      /**
       * Value the tool produced.
       */
      value: HarnessV2ToolExecutionValue;

      /**
       * Whether the value is a preliminary result.
       */
      preliminary?: boolean;

      /**
       * Measured execution duration in milliseconds for the final value.
       */
      toolExecutionMs?: number;
    }): void {
      const { value, preliminary, toolExecutionMs } = options;
      context.emit(
        value.isError
          ? {
              type: 'tool-error',
              ...toolCallFields,
              error: value.raw,
              ...(toolExecutionMs != null && { toolExecutionMs }),
            }
          : {
              type: 'tool-result',
              ...toolCallFields,
              output: value.raw,
              ...(preliminary && { preliminary }),
              ...(toolExecutionMs != null && { toolExecutionMs }),
            },
      );
    }
    const functionName = mcp ? 'executeMcpTool' : 'executeBuiltinTool';
    let executionStart: number | undefined;
    try {
      if (!mcp && tool == null) {
        throw new NoSuchToolError({
          toolName,
          availableTools: Object.keys(builtinTools),
        });
      }
      await markExecutionStart(context);
      executionStart = nowTimestamp();
      const result = execute({ abortSignal: context.abortSignal });

      if (!(Symbol.asyncIterator in result)) {
        const value = await result;
        const toolExecutionMs = Math.max(0, nowTimestamp() - executionStart);
        validateBuiltinToolValue({ value, functionName });
        emitValue({ value, toolExecutionMs });
        /*
         * The cast is needed because `ToolResultOutput` contains interfaces,
         * which TypeScript never treats as `SerializableValue`; the value was
         * verified to be serializable above.
         */
        yield value as SerializableValue;
        return;
      }

      let last: HarnessV2ToolExecutionValue | undefined;
      for await (const value of result) {
        validateBuiltinToolValue({ value, functionName });
        emitValue({ value, preliminary: true });
        last = value;
        /*
         * The cast is needed because `ToolResultOutput` contains interfaces,
         * which TypeScript never treats as `SerializableValue`; the value was
         * verified to be serializable above.
         */
        yield value as SerializableValue;
      }
      const toolExecutionMs = Math.max(0, nowTimestamp() - executionStart);
      if (last == null) {
        throw new Error(
          `The ${mcp ? 'MCP' : 'built-in'} tool '${toolName}' produced no value.`,
        );
      }
      emitValue({ value: last, toolExecutionMs });
    } catch (error) {
      const toolExecutionMs =
        executionStart == null
          ? undefined
          : Math.max(0, nowTimestamp() - executionStart);
      const message = getToolErrorMessage({ context, error });
      if (message != null) {
        context.emit({
          type: 'tool-error',
          ...toolCallFields,
          error: message,
          ...(toolExecutionMs != null && { toolExecutionMs }),
        });
      }
      throw error;
    }
  }

  return {
    async executeMcpTool<T extends JSONValue = JSONValue>(call: {
      toolCallId: string;
      toolName: string;
      input: JSONValue;
      execute: (options: {
        abortSignal: AbortSignal;
      }) =>
        | PromiseLike<HarnessV2ToolExecutionValue<T>>
        | AsyncIterable<HarnessV2ToolExecutionValue<T>>;
      harnessMetadata?: HarnessV2Metadata;
    }): Promise<HarnessV2ToolExecutionOutput<T>> {
      const { toolCallId, toolName, input, execute, harnessMetadata } = call;
      assertJSONInput({ input, functionName: 'executeMcpTool' });
      const output = await effect({
        key: `${TOOL_EFFECT_KEY_PREFIX}${toolCallId}`,
        name: `${TOOL_EFFECT_NAME_PREFIX}${toolName}`,
        replay: 'never',
        input,
        fn: context =>
          runBuiltinTool({
            toolCallId,
            toolName,
            execute,
            input,
            context,
            mcp: true,
            harnessMetadata,
          }),
      });
      return output as HarnessV2ToolExecutionOutput<T>;
    },

    async executeHostTool<T extends JSONValue = JSONValue>(call: {
      toolCallId: string;
      toolName: string;
      input: JSONValue;
      harnessMetadata?: HarnessV2Metadata;
    }): Promise<HarnessV2ToolExecutionOutput<T>> {
      const { toolCallId, toolName, input: toolInput, harnessMetadata } = call;
      const tool = getTool({ tools, toolName });

      assertJSONInput({ input: toolInput, functionName: 'executeHostTool' });

      const key = `${TOOL_EFFECT_KEY_PREFIX}${toolCallId}`;
      const recordedEffect = log.getEffect({ key });
      const recordedCall =
        recordedEffect == null
          ? undefined
          : parseToolEffect({
              key: recordedEffect.start.data.key,
              name: recordedEffect.start.data.name,
            });
      /*
       * The turn's settings decide which host tools are active. An adapter may
       * still forward a call for a tool that `activeTools`, `inactiveTools` or
       * `prepareCall` filtered out, for example when the sandboxed runtime
       * controls the tool call it reports. Deny such a call before asking for
       * approval and before running the tool, like a filtered built-in tool.
       * Only a finished record of the same tool is left to replay its result. A
       * recorded interruption would retry and run the tool, and a record of
       * another tool comes from a runtime that reused the tool call ID, so both
       * are denied.
       */
      const activeHostToolNames = getActiveHostToolNames?.();
      const isDisabledByFiltering =
        tool != null &&
        activeHostToolNames != null &&
        !activeHostToolNames.includes(toolName);
      const replaysRecordedCall =
        recordedEffect?.end != null &&
        !canRetry(recordedEffect) &&
        recordedCall?.toolName === toolName;
      if (isDisabledByFiltering && !replaysRecordedCall) {
        /*
         * Record and emit the denial like a filtered built-in call, but stay
         * denied whatever the recording says: a runtime that controls the tool
         * call ID it reports can reuse the ID of an approval it obtained for
         * another tool, so an existing approval must not approve this call.
         *
         * It is technically already impossible for an agent to call such a tool
         * because it won't even see host tools that aren't active. However,
         * gating against it here ensures correct behavior at the root.
         */
        const response = await resolveToolCallApproval({
          log,
          writer,
          tools,
          builtinTools,
          stopAbortSignal,
          functionName: 'executeHostTool',
          toolCallId,
          toolName,
          toolInput,
          status: {
            type: 'denied',
            reason: `Tool '${toolName}' is disabled by tool filtering.`,
          },
        });
        if (response === 'stopped') {
          return { type: 'interrupted', retryable: true };
        }
        return {
          type: 'denied',
          reason: describeToolCallDenial({
            reason: `Tool '${toolName}' is disabled by tool filtering.`,
          }),
        };
      }

      if (
        tool != null &&
        !isProviderExecuted(tool) &&
        !isExecutableTool(tool)
      ) {
        const parsed = await safeValidateTypes({
          value: toolInput,
          schema: tool.inputSchema,
        });
        if (parsed.success) {
          return resolveClientToolCall<T>({
            log,
            writer,
            stopAbortSignal,
            toolCallId,
            toolName,
            input: toolInput,
            harnessMetadata,
          });
        }
      }

      /*
       * Ask for approval unless the call replays a terminal record of the same
       * tool. Any other record under the tool call ID is not that call's
       * result: an unfinished record or a retryable interruption would run the
       * tool again, and a record of another tool comes from a runtime that
       * reused the ID, so those calls are approved as a first attempt.
       */
      const parsedInput = replaysRecordedCall
        ? undefined
        : await parseHostToolInput({ tool, toolInput });
      const recordedApproval =
        parsedInput == null ? undefined : log.getToolApproval({ toolCallId });
      /*
       * A recorded approval decides the call, so the status is only resolved
       * for a call without one, or for an automatic request whose response a
       * crash kept from being recorded. A `toolApproval` function is thus
       * called once per tool call, and a later answer of it cannot undo a
       * user's decision. Without a recorded response, an automatic request
       * whose tool no longer has a status is denied, like one whose status
       * changed to `user-approval`.
       */
      const status =
        parsedInput == null
          ? undefined
          : (getRecordedToolApprovalStatus({ approval: recordedApproval }) ??
            (await resolveToolApprovalStatus({
              policy: toolApproval,
              tools,
              builtinTools,
              toolCallId,
              toolName,
              toolInput,
              input: parsedInput.value,
              getContext: getTurnContext,
            })));
      if (
        status != null &&
        (status.type !== 'not-applicable' || recordedApproval != null)
      ) {
        const response = await resolveToolCallApproval({
          log,
          writer,
          tools,
          builtinTools,
          stopAbortSignal,
          functionName: 'executeHostTool',
          toolCallId,
          toolName,
          toolInput,
          status:
            status.type === 'not-applicable' ? { type: 'denied' } : status,
        });
        if (response === 'suspended') {
          return { type: 'suspended', reason: 'approval' };
        }
        if (response === 'stopped') {
          return { type: 'interrupted', retryable: true };
        }
        if (!response.approved) {
          return {
            type: 'denied',
            reason: describeToolCallDenial({ reason: response.reason }),
          };
        }
      }

      const output = await effect({
        key,
        name: `${TOOL_EFFECT_NAME_PREFIX}${toolName}`,
        replay: tool?.replay ?? 'never',
        input: toolInput,
        fn: context =>
          runHostTool({
            toolCallId,
            toolName,
            toolInput,
            tool,
            validatedInput: parsedInput,
            context,
            harnessMetadata,
          }),
      });

      /*
       * Every partial and final value the effect records is yielded by
       * `runHostTool()` as a `HarnessV2ToolExecutionValue`, so the recorded
       * output already has the shape adapters receive.
       */
      return output as HarnessV2ToolExecutionOutput<T>;
    },

    async executeBuiltinTool<T extends JSONValue = JSONValue>(call: {
      toolCallId: string;
      toolName: string;
      input: JSONValue;
      execute?: (options: {
        abortSignal: AbortSignal;
      }) =>
        | PromiseLike<HarnessV2ToolExecutionValue<T>>
        | AsyncIterable<HarnessV2ToolExecutionValue<T>>;
      harnessMetadata?: HarnessV2Metadata;
    }): Promise<HarnessV2ToolExecutionOutput<T>> {
      const { toolCallId, toolName, input, execute, harnessMetadata } = call;

      assertJSONInput({ input, functionName: 'executeBuiltinTool' });

      const tool = Object.hasOwn(builtinTools, toolName)
        ? builtinTools[toolName]
        : undefined;
      const key = `${TOOL_EFFECT_KEY_PREFIX}${toolCallId}`;
      const existingEffect = log.getEffect({ key });
      if (
        existingEffect != null &&
        existingEffect.end != null &&
        !canRetry(existingEffect) &&
        (existingEffect.start.data.name !==
          `${TOOL_EFFECT_NAME_PREFIX}${toolName}` ||
          !isPlainJSONValue({ value: existingEffect.start.data.input }) ||
          !isSameJSONValue({
            left: existingEffect.start.data.input as JSONValue,
            right: input,
          }))
      ) {
        return {
          type: 'denied',
          reason:
            'This tool call ID was already used by a different tool call.',
        };
      }
      const needsPolicyCheck =
        existingEffect?.end == null || canRetry(existingEffect);

      if (execute == null) {
        if (tool == null) {
          const output = await effect({
            key,
            name: `${TOOL_EFFECT_NAME_PREFIX}${toolName}`,
            replay: 'never',
            input,
            fn: async context => {
              const error = new NoSuchToolError({
                toolName,
                availableTools: Object.keys(builtinTools),
              });
              const message = getToolErrorMessage({ context, error });
              if (message != null) {
                context.emit({
                  type: 'tool-error',
                  toolCallId,
                  toolName,
                  input,
                  dynamic: true as const,
                  error: message,
                  ...(harnessMetadata != null && {
                    providerMetadata: harnessMetadata,
                  }),
                });
              }
              throw error;
            },
          });
          return output;
        }

        const activeBuiltinToolNames = getActiveBuiltinToolNames?.();
        const isDisabledByFiltering =
          activeBuiltinToolNames != null &&
          !activeBuiltinToolNames.includes(toolName);
        if (isDisabledByFiltering && needsPolicyCheck) {
          const response = await resolveToolCallApproval({
            log,
            writer,
            tools,
            builtinTools,
            stopAbortSignal,
            functionName: 'executeBuiltinTool',
            toolCallId,
            toolName,
            toolInput: input,
            status: {
              type: 'denied',
              reason: `Tool '${toolName}' is disabled by tool filtering.`,
            },
          });
          if (response === 'stopped') {
            return { type: 'interrupted', retryable: true };
          }
          return {
            type: 'denied',
            reason: describeToolCallDenial({
              reason: `Tool '${toolName}' is disabled by tool filtering.`,
            }),
          };
        }

        const parsed = await safeValidateTypes({
          value: input,
          schema: tool.inputSchema,
        });
        if (parsed.success) {
          return resolveClientToolCall<T>({
            log,
            writer,
            stopAbortSignal,
            toolCallId,
            toolName,
            input,
            harnessMetadata,
          });
        }

        const output = await effect({
          key,
          name: `${TOOL_EFFECT_NAME_PREFIX}${toolName}`,
          replay: tool.replay ?? 'never',
          input,
          fn: async context => {
            const error = new InvalidToolInputError({
              toolName,
              toolInput: JSON.stringify(input),
              cause: parsed.error,
            });
            const message = getToolErrorMessage({ context, error });
            if (message != null) {
              context.emit({
                type: 'tool-error',
                toolCallId,
                toolName,
                input,
                error: message,
                ...(harnessMetadata != null && {
                  providerMetadata: harnessMetadata,
                }),
              });
            }
            throw error;
          },
        });
        return output;
      }

      if (tool != null && needsPolicyCheck) {
        const activeBuiltinToolNames = getActiveBuiltinToolNames?.();
        const isDisabledByFiltering =
          activeBuiltinToolNames != null &&
          !activeBuiltinToolNames.includes(toolName);
        let validatedInput: unknown = input;
        if (!isDisabledByFiltering) {
          const parsed = await safeValidateTypes({
            value: input,
            schema: tool.inputSchema,
          });
          if (!parsed.success) {
            const output = await effect({
              key,
              name: `${TOOL_EFFECT_NAME_PREFIX}${toolName}`,
              replay: tool.replay ?? 'never',
              input,
              fn: async context => {
                const error = new InvalidToolInputError({
                  toolName,
                  toolInput: JSON.stringify(input),
                  cause: parsed.error,
                });
                const message = getToolErrorMessage({ context, error });
                if (message != null) {
                  context.emit({
                    type: 'tool-error',
                    toolCallId,
                    toolName,
                    input,
                    error: message,
                    ...(harnessMetadata != null && {
                      providerMetadata: harnessMetadata,
                    }),
                  });
                }
                throw error;
              },
            });
            return output;
          }
          validatedInput = parsed.value;
        }
        const canonicalTool =
          !isDisabledByFiltering && tool.canonicalTool != null
            ? resolveCanonicalToolCall({
                canonicalTool: tool.canonicalTool,
                input: validatedInput,
              })
            : undefined;
        const status = isDisabledByFiltering
          ? ({
              type: 'denied',
              reason: `Tool '${toolName}' is disabled by tool filtering.`,
            } as const)
          : await evaluateBuiltinToolApprovalPolicy({
              policy: builtinToolApprovalPolicy,
              canonicalTool,
              getWorkDir,
              getHomeDir,
              getSandboxSession,
              abortSignal: stopAbortSignal,
            });
        if (status.type !== 'not-applicable') {
          const response = await resolveToolCallApproval({
            log,
            writer,
            tools,
            builtinTools,
            stopAbortSignal,
            functionName: 'executeBuiltinTool',
            toolCallId,
            toolName,
            toolInput: input,
            status,
          });
          if (response === 'stopped') {
            return { type: 'interrupted', retryable: true };
          }
          if (isDisabledByFiltering) {
            return {
              type: 'denied',
              reason: describeToolCallDenial({
                reason: `Tool '${toolName}' is disabled by tool filtering.`,
              }),
            };
          }
          if (response === 'suspended') {
            return { type: 'suspended', reason: 'approval' };
          }
          if (!response.approved) {
            return {
              type: 'denied',
              reason: describeToolCallDenial({ reason: response.reason }),
            };
          }
        }
      }

      const output = await effect({
        key,
        name: `${TOOL_EFFECT_NAME_PREFIX}${toolName}`,
        replay: tool?.replay ?? 'never',
        input,
        fn: context =>
          runBuiltinTool({
            toolCallId,
            toolName,
            tool,
            execute,
            input,
            context,
            harnessMetadata,
          }),
      });

      /*
       * Every partial and final value the effect records is yielded or
       * returned by `runBuiltinTool()` as a `HarnessV2ToolExecutionValue`, so
       * the recorded output already has the shape adapters receive.
       */
      return output as HarnessV2ToolExecutionOutput<T>;
    },
  };
}
