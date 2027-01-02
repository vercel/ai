import type { JSONValue, SerializableValue } from '@ai-sdk/provider';
import type { ToolResultOutput } from '@ai-sdk/provider-utils';
import type { HarnessV2ResolvedAuthentication } from './harness-v2-authentication';
import type {
  HarnessV2Effect,
  HarnessV2EffectContext,
  HarnessV2EffectError,
  HarnessV2EffectOutput,
} from './harness-v2-effect';
import type { HarnessV2Log } from './harness-v2-log';
import type { HarnessV2ScopedSandboxSession } from './harness-v2-scoped-sandbox-session';
import type { HarnessV2Store } from './harness-v2-store';
import type {
  HarnessV2FinishReason,
  HarnessV2Metadata,
  HarnessV2StreamPart,
  HarnessV2Usage,
} from './harness-v2-stream-part';
import type { HarnessV2TrustPolicy } from './harness-v2-trust-policy';

/**
 * Options of one `effect()` call: the effect's identity and replay policy,
 * plus the work to run for a new attempt.
 */
export type HarnessV2EffectOptions<
  T extends SerializableValue = SerializableValue,
> = Pick<HarnessV2Effect, 'key' | 'name' | 'replay' | 'input'> &
  Partial<Pick<HarnessV2Effect, 'deliveredSubmissionIds'>> & {
    /**
     * Work to run for a new attempt: an async function whose return value is
     * the output, or an async generator whose yielded values are recorded as
     * partial results and whose last yielded value is the output.
     */
    fn: (context: HarnessV2EffectContext) => PromiseLike<T> | AsyncIterable<T>;
  };

/**
 * Host-provided function that runs a keyed effect under its replay policy and
 * records its output. Terminal outputs are replayed; retryable interruptions
 * permit another attempt. Callback failures become error outputs, except a
 * thrown `HarnessCancellationError`, which the adapter throws for work it
 * stopped because the user cancelled the turn: it becomes an `interrupted`
 * output (retryable for `replay: 'safe'`, with the last partial output).
 * Serialization and persistence failures reject the call.
 */
export type HarnessV2EffectFunction = <
  T extends SerializableValue = SerializableValue,
>(
  options: HarnessV2EffectOptions<T>,
) => Promise<HarnessV2EffectOutput<T>>;

/**
 * Model-facing output of a host tool result, as produced by a tool's
 * `toModelOutput()`.
 */
export type HarnessV2ToolResultOutput = ToolResultOutput;

/**
 * Value of a host tool execution: the `value` of a `result` outcome and the
 * `partial` of an `interrupted` one.
 */
export type HarnessV2ToolExecutionValue<T extends JSONValue = JSONValue> = {
  /**
   * Tool output converted to JSON.
   */
  readonly raw: T;

  /**
   * Model-facing output, present only on a final value and only when the tool
   * transforms its output for the model (`toModelOutput`). When absent, the
   * adapter sends `raw` to its runtime.
   */
  readonly modelOutput?: HarnessV2ToolResultOutput;

  /**
   * Whether the tool returned an error with content, rather than throwing.
   */
  readonly isError?: boolean;
};

/**
 * Result of executing a tool through the host, including non-result outcomes.
 * Tool values are always JSON: the host converts tool outputs the same way the
 * AI SDK converts them for the model (e.g. a `Date` becomes an ISO string,
 * `undefined` properties are dropped, and a top-level `undefined` becomes
 * `null`). An `error` also covers invalid calls (e.g. an unknown tool or input
 * that does not match the tool's input schema), and an `interrupted` call that
 * is not retryable may have acted, so its output is unknown.
 */
export type HarnessV2ToolExecutionOutput<T extends JSONValue = JSONValue> =
  | HarnessV2EffectOutput<HarnessV2ToolExecutionValue<T>>
  | {
      /**
       * The host denied execution before the tool completed. The adapter
       * passes `reason` to its runtime as the call's error result.
       */
      readonly type: 'denied';

      /**
       * Explanation supplied for the denial.
       */
      readonly reason: string;
    }
  | {
      /**
       * Execution is suspended pending an external action.
       *
       * For `approval`, the call waits for a user's approval response that
       * won't arrive while this drive runs. The adapter processes the step's
       * remaining tool calls, finishes the step, and returns without starting
       * another model call or finishing the turn. A later drive retries the
       * suspended calls through the host. No placeholder result may reach
       * the model.
       */
      readonly type: 'suspended';

      /**
       * Whether approval or a client-side tool call is required to resume.
       */
      readonly reason: 'approval' | 'client-tool';
    };

/**
 * Outcome of gating a built-in tool before the runtime runs it. The adapter
 * translates it into the runtime's own permission decision, e.g. a
 * `PreToolUse` hook's allow or deny.
 */
export type HarnessV2ToolGateOutput =
  | {
      /**
       * The runtime may run the call. Its start event is already committed,
       * so a crash while the runtime runs it is recorded as `interrupted`.
       */
      readonly type: 'approved';

      /**
       * Reports a partial value of the running call, e.g. streamed command
       * output. Each value is complete and replaces the previous one; it is
       * not a delta. The agent records it as the call's latest partial
       * output. Resolves once the value is committed; does nothing once the
       * call ended.
       */
      partial(value: HarnessV2ToolExecutionValue): Promise<void>;

      /**
       * Ends the call with the result the runtime reported, e.g. from its
       * after-hook (`PostToolUse`). The agent records it. Resolves once the
       * end is committed.
       *
       * Call exactly one of `result()` and `error()`: the first call wins, and
       * later calls (including `partial()`) do nothing. A call that never
       * ends is recorded as `interrupted` when the drive stops. Rejects if the
       * value is not serializable (nothing is recorded, the call stays open)
       * or if recording the call failed.
       */
      result(value: HarnessV2ToolExecutionValue): Promise<void>;

      /**
       * Ends the call with the failure the runtime reported, e.g. from its
       * failure hook (`PostToolUseFailure`). The agent records it. Same rules
       * as `result()`.
       */
      error(error: HarnessV2EffectError): Promise<void>;

      /**
       * Hands the running call over to a later drive, for a drive that yields
       * while its runtime goes on running the call in the sandbox. Ends the
       * call for this drive as a retryable `interrupted` output whatever the
       * tool's `replay` policy is, so that `gateBuiltinTool()` approves the
       * same call again. Only use this if the later drive can reconnect to the
       * runtime and report the outcome of this very run: it must never make
       * the runtime run the call a second time. If it cannot reconnect, it
       * still gates the call, and ends it with `error()`.
       *
       * Resolves once the handover is committed. Same rules as `result()`.
       */
      handOver(): Promise<void>;
    }
  | {
      /**
       * The runtime must not run the call. The adapter passes `reason` to it,
       * e.g. as a `PreToolUse` deny reason.
       */
      readonly type: 'denied';

      /**
       * Text for the model written by the agent, e.g. for a call that is
       * already recorded, a tool that is not a built-in tool of the harness,
       * or a drive that stopped.
       */
      readonly reason: string;
    }
  | {
      /**
       * The call waits for an approval response that won't arrive while this
       * drive runs. The adapter stops the runtime and ends its turn work.
       */
      readonly type: 'suspended';

      /**
       * Built-in tools have no client tool results, so approval is the only
       * reason.
       */
      readonly reason: 'approval';
    };

/**
 * Common fields of a tool call passed to the drive context's tool execution
 * and gating functions.
 */
type HarnessV2BaseToolCall = {
  /**
   * ID of the tool call, unique across all tool calls.
   */
  toolCallId: string;

  /**
   * Name of the tool to execute or gate.
   */
  toolName: string;

  /**
   * Tool input, already parsed from the model's JSON.
   */
  input: JSONValue;

  /**
   * Optional harness metadata to attach as `providerMetadata` on emitted
   * `tool-result` and `tool-error` stream parts.
   */
  harnessMetadata?: HarnessV2Metadata;
};

/**
 * Executes one of the app's own tools and returns its outcome.
 *
 * Each call is recorded as the effect `tool:${toolCallId}` named
 * `tool.${toolName}`, with the tool's `replay` policy (`'never'` when
 * omitted): a call already recorded returns its recorded outcome without
 * running the tool again. `input` must already be parsed from the model's
 * JSON. Invalid calls (an unknown tool or input that does not match the
 * tool's input schema) are recorded as `error` outcomes too.
 *
 * A tool without `execute` (a client tool) resolves `suspended` without
 * being recorded. Calls may also resolve `denied` or `suspended` for
 * approval.
 */
export type HarnessV2ExecuteHostToolFunction = <
  T extends JSONValue = JSONValue,
>(
  call: HarnessV2BaseToolCall,
) => Promise<HarnessV2ToolExecutionOutput<T>>;

/**
 * Executes one of the harness's built-in tools whose implementation the
 * adapter runs itself (e.g. an in-process runtime's tools operating on the
 * sandbox), and returns its outcome. Built-in tools that a closed runtime
 * runs go through `gateBuiltinTool()` instead.
 *
 * Each call is recorded as the effect `tool:${toolCallId}` named
 * `tool.${toolName}`, with the built-in tool's `replay` policy (`'never'`
 * when omitted), and `execute` runs inside that effect. A call already
 * recorded returns its recorded outcome without running `execute` again;
 * a recorded retryable interruption (a `replay: 'safe'` tool) runs it in a
 * new attempt. A tool that is not one of the harness's built-in tools is
 * recorded as an `error` outcome without running `execute`. `input` must
 * already be parsed from the model's JSON.
 *
 * `execute` is either an async function, whose return value is the final
 * value, or an async iterable, whose yielded values are recorded as partial
 * values and whose last yielded value is the final value. Every value is
 * complete, not a delta. A thrown error becomes an `error` outcome, except a
 * `HarnessCancellationError`, which becomes `interrupted`.
 *
 * Omitting `execute` runs the built-in tool as a client-executed tool (for
 * example, `askUserQuestions`): `input` is validated against the tool's
 * `inputSchema`, built-in tool filtering still applies, tool approval policy
 * is bypassed, and the call suspends with `reason: 'client-tool'` until the
 * client provides the tool result.
 */
export type HarnessV2ExecuteBuiltinToolFunction = <
  T extends JSONValue = JSONValue,
>(
  call: HarnessV2BaseToolCall & {
    /**
     * Runs the tool for a new attempt. Omit for client-executed built-in tools
     * whose result is provided by the client.
     */
    execute?: (options: {
      /**
       * Aborts the execution when its attempt must stop.
       */
      abortSignal: AbortSignal;
    }) =>
      | PromiseLike<HarnessV2ToolExecutionValue<T>>
      | AsyncIterable<HarnessV2ToolExecutionValue<T>>;
  },
) => Promise<HarnessV2ToolExecutionOutput<T>>;

/**
 * Executes an adapter-managed MCP tool as a durable `tool:${toolCallId}`
 * effect named `tool.${toolName}`. Calls use `replay: 'never'`: a recorded
 * outcome is returned without invoking the callback again, and an execution
 * interrupted after it started is not retried automatically. MCP annotations
 * do not change this policy.
 *
 * The callback receives the attempt's abort signal and returns a final value
 * or yields complete partial values followed by the final value. Returned
 * MCP errors retain their content through `isError`. No sandbox is resolved
 * for remote MCP execution.
 */
export type HarnessV2ExecuteMcpToolFunction = <T extends JSONValue = JSONValue>(
  call: HarnessV2BaseToolCall & {
    execute: (options: {
      abortSignal: AbortSignal;
    }) =>
      | PromiseLike<HarnessV2ToolExecutionValue<T>>
      | AsyncIterable<HarnessV2ToolExecutionValue<T>>;
  },
) => Promise<HarnessV2ToolExecutionOutput<T>>;

/**
 * Gates one of the harness's built-in tools, called from the runtime's
 * permission point before the tool runs.
 *
 * Each call is recorded as the effect `tool:${toolCallId}` named
 * `tool.${toolName}`, with the built-in tool's `replay` policy (`'never'`
 * when omitted). A new call resolves `approved` once its start event is
 * committed; the adapter then reports the runtime's outcome through the
 * returned `result()` or `error()`. A call that is already recorded is
 * `denied` and must not run again, unless it was interrupted with a
 * retryable output (a `replay: 'safe'` tool), which approves a new attempt.
 * A tool that is not one of the harness's built-in tools is recorded as an
 * `error` and `denied` too. `input` must already be parsed from the model's
 * JSON.
 */
export type HarnessV2GateBuiltinToolFunction = (
  call: HarnessV2BaseToolCall & {
    /**
     * Whether the adapter can suspend this call for user approval. Defaults to
     * `true`. When `false`, a call that would require `user-approval` returns
     * `{ type: 'suspended', reason: 'approval' }` without recording or emitting
     * a `tool-approval-request`, so the adapter can deny it instead of leaving
     * an orphaned approval request on the stream.
     */
    canSuspend?: boolean;
  },
) => Promise<HarnessV2ToolGateOutput>;

/**
 * Finishes the current AI SDK step (one model call plus the tool calls
 * resulting from it, however many effects that spans); every step must end
 * this way. `stepNumber` is counted by the adapter, zero-based within the
 * current turn, including across drives: after a resume, the adapter must
 * continue counting from the steps the turn already finished.
 *
 * Records the step and emits `finish-step` only on the first call for its
 * `stepNumber` in the turn; a call replayed after a crash records and emits
 * nothing, even if its other options differ. The current turn is the one
 * started by the latest delivered prompt, even once it finished, so replays
 * of a finished turn's last step still resolve. A `stepNumber` beyond the
 * next unrecorded step, a new step for a finished turn, or a call before any
 * prompt was delivered is rejected. Resolves after the
 * step is recorded and `stopWhen` was evaluated (which may abort
 * `yieldAbortSignal`), so it must be awaited before starting the next step.
 */
export type HarnessV2FinishStepFunction = (options: {
  /**
   * Zero-based number of the step within the current turn.
   */
  stepNumber: number;

  /**
   * Reason reported for the step's completion.
   */
  finishReason: HarnessV2FinishReason;

  /**
   * Usage attributed to this step.
   */
  usage: HarnessV2Usage;

  /**
   * Optional provider metadata associated with this step.
   */
  harnessMetadata?: HarnessV2Metadata;
}) => Promise<void>;

/**
 * Finishes the current turn (`finishReason: 'error'` for a turn the runtime
 * failed); every turn must end this way. The turn's identity is derived from
 * the prompt submission that started it.
 *
 * Records the finish and emits `finish` only on the first call for the turn;
 * a call replayed after a crash records and emits nothing, even if its
 * options differ. The current turn is the one started by the latest
 * delivered prompt, even once it finished. A call before any prompt was
 * delivered is rejected. The finish is recorded as a `finish-turn` log
 * event, which the agent also writes when it ends a turn itself.
 */
export type HarnessV2FinishTurnFunction = (options: {
  /**
   * Reason reported for the turn's completion.
   */
  finishReason: HarnessV2FinishReason;

  /**
   * Aggregate usage across all steps in the turn.
   */
  totalUsage: HarnessV2Usage;

  /**
   * Optional provider metadata associated with the turn.
   */
  harnessMetadata?: HarnessV2Metadata;

  /**
   * Optional terminal error for a turn finishing with `unified: 'error'` when
   * no effect already emitted an error stream part (e.g. a closed runtime).
   */
  error?: HarnessV2EffectError;
}) => Promise<void>;

/**
 * Host capabilities exposed to a harness while it drives a session.
 */
export interface HarnessV2DriveContext {
  /**
   * Durable log used to read prior submissions and record harness events.
   */
  log: HarnessV2Log;

  /**
   * Durable, session-scoped key-value store backed by the encrypted log.
   */
  readonly store: HarnessV2Store;

  /**
   * Resolves authentication for this drive. Resolution happens lazily on the
   * first call and is memoized for the drive (failed resolutions are not
   * cached).
   */
  authentication(): Promise<HarnessV2ResolvedAuthentication>;

  /**
   * Runs a keyed effect under the supplied replay policy and records its output.
   */
  effect: HarnessV2EffectFunction;

  /**
   * Executes one of the app's own tools and returns its outcome.
   */
  executeHostTool: HarnessV2ExecuteHostToolFunction;

  /**
   * Executes one of the harness's built-in tools whose implementation the
   * adapter runs itself, and returns its outcome.
   */
  executeBuiltinTool: HarnessV2ExecuteBuiltinToolFunction;

  /**
   * Executes an adapter-managed MCP tool with durable, non-retrying execution.
   */
  executeMcpTool: HarnessV2ExecuteMcpToolFunction;

  /**
   * Gates one of the harness's built-in tools, called from the runtime's
   * permission point before the tool runs.
   */
  gateBuiltinTool: HarnessV2GateBuiltinToolFunction;

  /**
   * Resolves the session's sandbox session and its absolute working directory
   * for this drive. The returned `session` always uses `workDir` as its
   * default working directory: relative paths in file methods resolve against
   * it, and `run` / `spawn` default `workingDirectory` to it, so adapters do
   * not need to pass `workDir` to sandbox calls. The returned `session` also
   * enforces host-side resource safeguards on every call: bounded `run()`
   * output (8 MiB per stream by default), bounded `readFile()` /
   * `readBinaryFile()` / `readTextFile()` reads (10 MiB by default), and
   * bounded `listDirectory()` results (10,000 entries by default). Resolution
   * happens lazily on the first call and once per drive: every call returns
   * the same session and working directory, and the directory exists once this
   * resolves. A network sandbox session stays one, with `workDir` as its
   * `defaultWorkingDirectory`. Adapters must not stop or destroy the sandbox
   * themselves.
   */
  sandbox(): Promise<{
    session: HarnessV2ScopedSandboxSession;
    workDir: string;
  }>;

  /**
   * Work-directory trust policy for this drive. Every flag defaults to
   * `false`; adapters must ignore work-directory files whose corresponding
   * flag is `false`, and avoid touching `sandbox()` during turn setup when no
   * trust flag requires reading from the sandbox.
   */
  readonly trustPolicy: HarnessV2TrustPolicy;

  /**
   * Whether the session's built-in tool approval policy approves all built-in
   * tools unconditionally, allowing the adapter to enable runtime-native tools
   * that cannot be gated through `gateBuiltinTool()`. Omitted or `false` means
   * ungated built-in tools must not be enabled.
   */
  readonly allowUngatedBuiltinTools?: boolean;

  /**
   * Normalized additional HTTP headers configured on `HarnessAgentSettings` to
   * send with every model request. Managed headers (`authorization`,
   * `x-api-key`, `user-agent`, `x-client-app`) are rejected by the engine.
   */
  readonly headers?: Readonly<Record<string, string>>;

  /**
   * Finishes the current AI SDK step; every step must end this way.
   */
  finishStep: HarnessV2FinishStepFunction;

  /**
   * Finishes the current turn; every turn must end this way.
   */
  finishTurn: HarnessV2FinishTurnFunction;

  /**
   * Undesirable exception: only ever call this if the harness is unable to run
   * its steps within an effect boundary via `effect()`, e.g. a closed runtime
   * whose model calls happen inside its own process.
   *
   * Emits a stream part outside any effect attempt. It is fenced to this
   * drive, but never restored after a crash, so the harness must never emit
   * parts again that it already emitted before (e.g. from replayed journal
   * records). Step and turn ends go through `finishStep()` and `finishTurn()`.
   * The regular way to emit stream parts is the effect context's `emit()`.
   */
  unsafeEmit(part: HarnessV2StreamPart): void;

  /**
   * Fires when this drive must stop right away, e.g. because it ended. Stop
   * all work immediately and write nothing more.
   */
  stopAbortSignal: AbortSignal;

  /**
   * Fires when this drive is running out of time. Let the work that is
   * already running finish, start nothing new, and return from `drive()`.
   * The turn is not over: a later drive picks it up where this one stopped.
   *
   * Once it fired, `effect()` no longer starts new work (it returns a
   * retryable `interrupted` output instead, while already recorded outputs
   * still replay), and `gateBuiltinTool()` denies new tool calls.
   */
  yieldAbortSignal: AbortSignal;
}
