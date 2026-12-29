import {
  createEmptyHarnessV2Usage,
  HarnessCancellationError,
  HarnessCapabilityUnsupportedError,
  HarnessEffectError,
  mergeHarnessV2Usage,
  type HarnessV2CallWarning,
  type HarnessV2DriveContext,
  type HarnessV2EffectContext,
  type HarnessV2FinishReason,
  type HarnessV2ProviderOptions,
  type HarnessV2ResponseFormat,
  type HarnessV2ToolExecutionValue,
  type HarnessV2TurnSettings,
  type HarnessV2UserMessage,
} from '@ai-sdk/harness';
import {
  extractHarnessPromptContent,
  isCustomReasoningV2,
  mapReasoningToHarnessEffortV2,
  mergeSkillsV2,
  readWorkDirInstructionsV2,
  readWorkDirSkillsV2,
  type HarnessPromptContentPart,
  type HarnessReasoningLevelV2,
} from '@ai-sdk/harness/utils';
import type { JSONValue, SerializableValue } from '@ai-sdk/provider';
import { parseJSON, safeParseJSON } from '@ai-sdk/provider-utils';
import {
  createFxEngine,
  type FxEffort,
  type FxEngine,
  type FxEngineOptions,
  type FxEngineTurn,
  type FxModelCatalogEntry,
  type FxPromptInput,
  type FxHostTool,
} from 'libfx';
import { createSkillsAdapter } from 'libfx/skills';
import { createHash } from 'node:crypto';
import {
  createFxBuiltinToolExecutors,
  isFxBuiltinToolName,
  type FxBuiltinToolExecutors,
  type FxBuiltinToolOutput,
} from './fx-builtin-tools';
import { createFxEngineTools } from './fx-engine-tools';
import {
  createFxMcpRuntime,
  executeFxMcpTool,
  type FxMcpCatalog,
  type FxMcpRuntime,
} from './fx-mcp';
import { readFxSandboxHome } from './fx-sandbox-home';
import {
  getFxCatalogEffectKey,
  getFxModelEffectKey,
  getPendingSteers,
  hasPendingCancel,
  readFxLogState,
  type FxCatalogEffectValue,
  type FxCheckpointValue,
  type FxLogState,
  type FxModelEffectInput,
  type FxModelEffectValue,
  type FxPromptSubmission,
  type FxTurnRecord,
} from './fx-log-state';
import { readFxModelResponse } from './fx-model-response';
import {
  DEFAULT_FX_PROVIDER_MODEL_IDS,
  FX_GATEWAY_ORIGIN,
  type FxModelRuntime,
} from './fx-model-runtime';
import { createFxSseParser } from './fx-sse';
import { hydrateFxSandboxSkills } from './fx-skills';
import { translateFxStreamPart } from './fx-stream-parts';
import { toFxErrorResult, toFxToolResult } from './fx-tool-results';
import {
  createErrorStepSummary,
  toFxStepFinishReason,
  toHarnessFinishReason,
  toHarnessUsage,
  type FxStepSummary,
} from './fx-usage';

const MAX_FX_STEERING_BYTES = 64 * 1024;
const textEncoder = new TextEncoder();

/**
 * Finish reason of a turn the user cancelled, and of the step whose model
 * call the cancel cut off.
 */
const CANCELLED_FINISH_REASON: HarnessV2FinishReason = {
  unified: 'cancelled',
  raw: undefined,
};

/*
 * Path of AI Gateway's model catalog, which libfx's core requests for the
 * metadata of the turn's model.
 */
const MODEL_CATALOG_PATH = '/coding-agent/v1/models';
const GATEWAY_MODEL_CATALOG_URL = `https://ai-gateway.vercel.sh${MODEL_CATALOG_PATH}`;

const FX_EFFORT_MAP = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'xhigh',
} as const satisfies Partial<Record<HarnessReasoningLevelV2, FxEffort>>;

const FX_KNOWN_REASONING_LEVELS: ReadonlySet<HarnessReasoningLevelV2 | 'none'> =
  new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

/**
 * Extracts supported reasoning efforts for a model from a Gateway
 * `/coding-agent/v1/models` catalog response.
 */
function buildFxCatalogEffortMap(options: {
  entries: ReadonlyArray<FxModelCatalogEntry>;
  modelId: string;
}): Partial<Record<HarnessReasoningLevelV2 | 'none', FxEffort>> | undefined {
  const entry = options.entries.find(item => item.id === options.modelId);
  if (entry == null) return undefined;
  const reasoningOptions = entry.reasoning_options;
  if (!Array.isArray(reasoningOptions)) return {};
  const effortMap: Partial<Record<HarnessReasoningLevelV2 | 'none', FxEffort>> =
    {};
  for (const option of reasoningOptions) {
    if (
      option != null &&
      typeof option === 'object' &&
      (option as { type?: unknown }).type === 'effort' &&
      Array.isArray((option as { values?: unknown }).values)
    ) {
      for (const value of (option as { values: unknown[] }).values) {
        if (
          typeof value === 'string' &&
          FX_KNOWN_REASONING_LEVELS.has(
            value as HarnessReasoningLevelV2 | 'none',
          )
        ) {
          effortMap[value as HarnessReasoningLevelV2 | 'none'] = value;
        }
      }
    }
  }
  return effortMap;
}

/*
 * libfx accepts a session ID for AI Gateway session affinity only in this
 * shape. Other session IDs are not passed, and libfx generates its own; the
 * session ID is only sent as a header, never in a request body, so this does
 * not affect replay.
 */
const FX_SESSION_ID_PATTERN = /^[A-Za-z0-9._-]{1,255}$/;

/**
 * Converts a normalized harness prompt content part into a libfx prompt block.
 */
function toFxPromptContentPart(
  part: HarnessPromptContentPart,
):
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string } {
  switch (part.type) {
    case 'text':
      return { type: 'text', text: part.text };
    case 'image':
      return { type: 'image', data: part.data, mimeType: part.mediaType };
    case 'image-url':
      throw new HarnessCapabilityUnsupportedError({
        harnessId: 'fx',
        message:
          "Harness 'fx' does not support remote image URLs in user messages. Pass inline images as bytes, base64 strings, or data URLs.",
      });
  }
}

/**
 * Converts a prompt's user message into libfx prompt input: a string for a
 * text-only message, otherwise text and image blocks in their original
 * order. Images must be inline (bytes, base64 or a base64 data URL); other
 * content throws a `HarnessCapabilityUnsupportedError`.
 */
export function toFxPromptInput(options: {
  /**
   * User message of the prompt submission.
   */
  message: HarnessV2UserMessage;
}): FxPromptInput {
  const content = extractHarnessPromptContent({ prompt: options.message });
  if (typeof content === 'string') return content;
  return content.map(toFxPromptContentPart);
}

/**
 * Merges one or more prompt user messages into a single libfx prompt input.
 * Text-only messages are concatenated with a blank line (`\n\n`); when any
 * message contains image parts, all parts are combined into one content array
 * with `\n\n` text separators between prompts.
 */
function toMergedFxPromptInput(options: {
  /**
   * User messages of the merged prompt submissions, in log order.
   */
  messages: readonly HarnessV2UserMessage[];
}): FxPromptInput {
  const { messages } = options;
  if (messages.length === 1) {
    return toFxPromptInput({ message: messages[0] });
  }
  const extracted = messages.map(message =>
    extractHarnessPromptContent({ prompt: message }),
  );
  if (extracted.every(content => typeof content === 'string')) {
    return extracted.join('\n\n');
  }
  const parts: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; data: string; mimeType: string }
  > = [];
  for (let index = 0; index < extracted.length; index++) {
    if (index > 0) parts.push({ type: 'text', text: '\n\n' });
    const content = extracted[index];
    if (typeof content === 'string') {
      parts.push({ type: 'text', text: content });
    } else {
      for (const part of content) {
        parts.push(toFxPromptContentPart(part));
      }
    }
  }
  return parts;
}

/**
 * Converts one or more steering user messages into libfx steering text.
 * Multiple messages are joined with a blank line (`\n\n`). Non-text content
 * (such as images or files), empty text, and payloads exceeding libfx's
 * 64 KiB UTF-8 byte limit throw `HarnessCapabilityUnsupportedError`.
 */
export function toFxSteeringInput(options: {
  /**
   * User messages of the steering submissions, in log order.
   */
  messages: readonly HarnessV2UserMessage[];
}): string {
  const texts: string[] = [];
  for (const message of options.messages) {
    const content = extractHarnessPromptContent({ prompt: message });
    if (typeof content !== 'string') {
      throw new HarnessCapabilityUnsupportedError({
        message: 'fx harness: steering messages support text content only.',
      });
    }
    texts.push(content);
  }
  const text = texts.join('\n\n');
  if (text.length === 0) {
    throw new HarnessCapabilityUnsupportedError({
      message: 'fx harness: steering messages cannot be empty.',
    });
  }
  if (textEncoder.encode(text).length > MAX_FX_STEERING_BYTES) {
    throw new HarnessCapabilityUnsupportedError({
      message: `fx harness: steering message exceeds the ${MAX_FX_STEERING_BYTES} byte limit.`,
    });
  }
  return text;
}

/**
 * Injects JSON `responseFormat` and/or `providerOptions` into an AI Gateway
 * language-model request body.
 */
async function injectLanguageModelRequestOptions(options: {
  body: string;
  responseFormat?: HarnessV2ResponseFormat;
  providerOptions?: HarnessV2ProviderOptions;
}): Promise<string> {
  const hasJsonResponseFormat = options.responseFormat?.type === 'json';
  const hasProviderOptions = options.providerOptions != null;
  if (!hasJsonResponseFormat && !hasProviderOptions) return options.body;

  const parsed = (await parseJSON({ text: options.body })) as Record<
    string,
    unknown
  >;
  const next: Record<string, unknown> = Object.assign(
    Object.create(null),
    parsed,
  );
  if (hasJsonResponseFormat) {
    next.responseFormat = options.responseFormat;
  }
  if (hasProviderOptions) {
    const existingRaw = parsed.providerOptions;
    const existing =
      existingRaw != null &&
      typeof existingRaw === 'object' &&
      !Array.isArray(existingRaw)
        ? (existingRaw as Record<string, unknown>)
        : {};
    const merged: Record<string, unknown> = Object.assign(
      Object.create(null),
      existing,
    );
    for (const [namespace, incomingValue] of Object.entries(
      options.providerOptions!,
    )) {
      const existingValue = existing[namespace];
      if (
        existingValue != null &&
        typeof existingValue === 'object' &&
        !Array.isArray(existingValue) &&
        incomingValue != null &&
        typeof incomingValue === 'object' &&
        !Array.isArray(incomingValue)
      ) {
        merged[namespace] = {
          ...(existingValue as Record<string, unknown>),
          ...incomingValue,
        };
      } else {
        merged[namespace] = incomingValue;
      }
    }
    next.providerOptions = merged;
  }
  return JSON.stringify(next);
}

/**
 * Counts the executable tool calls in an AI Gateway SSE model response body
 * for a given turn run.
 */
async function countModelResponseToolCalls(options: {
  /**
   * Exact SSE body of the model response.
   */
  body: string;

  /**
   * Turn run whose registered tools determine which calls libfx executes.
   */
  run: FxTurnRun;
}): Promise<number> {
  const { body, run } = options;
  const parser = createFxSseParser();
  const events = [...parser.push(body), ...parser.flush()];
  let count = 0;
  for (const event of events) {
    const parsed = await safeParseJSON({ text: event });
    if (!parsed.success) continue;
    const part = parsed.value;
    if (
      typeof part !== 'object' ||
      part === null ||
      Array.isArray(part) ||
      (part as { type?: unknown }).type !== 'tool-call'
    ) {
      continue;
    }
    const toolName = (part as { toolName?: unknown }).toolName;
    if (
      typeof toolName === 'string' &&
      (run.hostToolNames.has(toolName) ||
        isFxBuiltinToolName(toolName) ||
        run.mcpTools.has(toolName))
    ) {
      count++;
    }
  }
  return count;
}

/**
 * Returns the message of an unknown thrown value.
 */
function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Returns the error libfx's `fetch` rejects with when the drive stopped.
 */
function createAbortError(): DOMException {
  return new DOMException('The drive stopped.', 'AbortError');
}

/**
 * Returns the response libfx is given for a model call that failed or has no
 * recorded response. libfx makes no further attempt after an HTTP 400 and
 * ends its turn, so the failure ends the turn after a single request.
 */
function createRejectedModelResponse(options: {
  /**
   * Error message.
   */
  message: string;
}): Response {
  return new Response(
    JSON.stringify({
      error: { message: options.message, type: 'model_call_failed' },
    }),
    { status: 400, headers: { 'content-type': 'application/json' } },
  );
}

/**
 * Returns the response libfx is given for a recorded model response.
 */
function createModelResponse(options: {
  /**
   * Exact body of the model response.
   */
  body: string;
}): Response {
  return new Response(options.body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

/**
 * Reads the body of a request libfx made as text.
 */
async function readRequestBody(init: RequestInit): Promise<string> {
  if (typeof init.body === 'string') return init.body;
  if (init.body == null) return '';
  return new Response(init.body).text();
}

/**
 * Running one turn on one libfx engine.
 */
type FxTurnRun = {
  /**
   * Index of the turn.
   */
  index: number;

  /**
   * `live` runs the turn through the drive context, replaying what the log
   * recorded and running the rest. `offline` rebuilds an ended turn's
   * conversation from the log alone, without any drive context call.
   */
  mode: 'live' | 'offline';

  /**
   * Settings of the turn.
   */
  settings: HarnessV2TurnSettings;

  /**
   * Names of the turn's own tools, which take precedence over built-in
   * tools of the same name.
   */
  hostToolNames: Set<string>;

  /**
   * Position of the next model call within the turn.
   */
  nextOrdinal: number;

  /**
   * Position of the next model catalog request within the turn.
   */
  nextCatalogOrdinal: number;

  /**
   * Summaries of the turn's model calls so far, by position.
   */
  steps: FxStepSummary[];

  /**
   * Pending reasoning compatibility warnings emitted on the first model step.
   */
  reasoningWarnings: HarnessV2CallWarning[];

  /**
   * libfx's turn, while it runs.
   */
  engineTurn?: FxEngineTurn;

  /**
   * Whether the user cancelled the turn.
   */
  cancelled: boolean;

  /**
   * Whether a host tool call of the turn waits for a user's approval, so the
   * turn's run ends before its next model request.
   */
  suspended: boolean;

  /**
   * Aborted when the user cancels the turn, to stop its model requests,
   * model catalog requests and built-in tools.
   */
  abortController: AbortController;

  /**
   * Work of a live turn that libfx may stop waiting for when its turn is
   * cancelled: model requests, model catalog requests and tool calls. A
   * cancelled turn only finishes once all of it settled.
   */
  inFlight: Set<Promise<unknown>>;
  /**
   * Connections owned by this turn, including while discovery is pending.
   */
  mcpRuntime?: FxMcpRuntime;
  /**
   * Native MCP tools indexed by their recorded, model-facing names.
   */
  mcpTools: Map<string, FxHostTool>;
  /**
   * Initialization instructions restored alongside the tool catalog.
   */
  mcpInstructions?: string;

  /**
   * Remaining tool calls of the current step that libfx has yet to finish.
   */
  remainingToolCalls: number;

  /**
   * Steering submission IDs already handed to libfx for the next model call,
   * to be recorded in that model effect's `deliveredSubmissionIds`.
   */
  pendingSteerIds: string[];

  /**
   * Steering submission IDs already handed to libfx in this turn run.
   */
  givenSteerIds: Set<string>;
};

/**
 * Options for constructing an `FxDrive` instance.
 */
export type FxDriveOptions = {
  /**
   * ID of the driven session.
   */
  sessionId: string;

  /**
   * Host capabilities of this drive.
   */
  context: HarnessV2DriveContext;

  /**
   * Network access of this drive.
   */
  runtime: FxModelRuntime;

  /**
   * Service tier requested for model calls (`'default'`, `'fast'`, or
   * `'ultrafast'`).
   */
  serviceTier?: 'default' | 'fast' | 'ultrafast';

  /**
   * Execution backend used by libfx (`'auto'`, `'native'`, or `'wasm'`).
   */
  backend?: 'auto' | 'native' | 'wasm';
};

/**
 * One drive of an fx session: finishes or reruns the latest turn if it is
 * unfinished, then runs a turn for every pending prompt.
 *
 * Every turn runs on a new libfx engine that starts from the conversation
 * after the previous turn: the checkpoint the log recorded after it, or, for
 * turns the agent ended without one, the conversation rebuilt from the log.
 * The effect `turn:${index}` delivers the turn's prompt, every model request
 * is the effect `model:${index}:${ordinal}` holding the exact response
 * body, every model catalog request is the effect
 * `catalog:${index}:${ordinal}` holding the exact response, every tool call
 * goes through `executeBuiltinTool()` or
 * `executeHostTool()` or `executeMcpTool()`, and the effect `checkpoint:${index}` records the
 * conversation and how the turn finished before `finishTurn()`.
 *
 * A rerun turn replays against its recorded effects: libfx sends
 * byte-identical requests for the same conversation and model catalog, so
 * recorded responses are given back to libfx without network requests and
 * recorded tool calls return their recorded outcomes. A replayed request
 * whose body digest differs from the recorded one fails the drive.
 *
 * The drive halts, without finishing the current turn, when the drive must
 * stop, when an effect reports that the drive is yielding, or when a drive
 * context call rejects. A rejection is rethrown from `run()` once libfx
 * settled.
 *
 * A cancel of the running turn, noticed through the log's `onAppend()`,
 * cancels libfx's turn and aborts the turn's model requests and built-in
 * tools, while host tools finish. Effects it cuts off throw
 * `HarnessCancellationError`, so they are recorded as interrupted. Once the
 * turn's work settled, the turn finishes with finish reason `cancelled`,
 * without a checkpoint, so the next turn rebuilds the conversation from the
 * log. A cancel that is already waiting when the drive starts finishes the
 * unfinished turn without running it.
 *
 * A host tool call that waits for a user's approval suspends the turn: the
 * call gets a placeholder result, libfx still runs the step's other tool
 * calls (so each call that needs approval requests it in this drive), and
 * the next model request finishes the step and then cancels libfx's turn
 * without running, which ends the drive without finishing the turn. A later
 * drive reruns the turn against its recorded effects, and the step's tool
 * calls run again with their approval responses. The placeholder results
 * never reach the log.
 */
export class FxDrive {
  /**
   * Host capabilities of this drive.
   */
  private readonly context: HarnessV2DriveContext;

  /**
   * ID of the driven session, forwarded to libfx for AI Gateway session
   * affinity.
   */
  private readonly sessionId: string;

  /**
   * Network access of this drive.
   */
  private readonly runtime: FxModelRuntime;

  /**
   * Service tier requested for model calls.
   */
  private readonly serviceTier: 'default' | 'fast' | 'ultrafast' | undefined;

  /**
   * Execution backend used by libfx.
   */
  private readonly backend: 'auto' | 'native' | 'wasm' | undefined;

  /**
   * Session state read from the log, refreshed before each new prompt.
   */
  private state: FxLogState = {
    prompts: [],
    pendingPrompts: [],
    steersById: new Map(),
    turns: [],
    modelEffects: new Map(),
    catalogOutputs: new Map(),
    toolOutputs: new Map(),
  };

  /**
   * Conversation the next turn starts from, cached once restored: the
   * checkpoint bytes before the turn `beforeTurn`, or none for a new
   * session.
   */
  private base: { beforeTurn: number; data?: Uint8Array } | undefined;

  /**
   * The live turn run, while it runs.
   */
  private liveRun: FxTurnRun | undefined;

  /**
   * Whether the drive halted and must start no more work.
   */
  private halted = false;

  /**
   * First drive context rejection, rethrown from `run()`.
   */
  private driveError: { error: unknown } | undefined;

  /**
   * fx's kernel tools operating on the sandbox of this drive, created on
   * the first built-in tool call.
   */
  private builtinToolExecutors: Promise<FxBuiltinToolExecutors> | undefined;

  /**
   * Creates the drive of a session.
   */
  constructor(options: FxDriveOptions) {
    this.sessionId = options.sessionId;
    this.context = options.context;
    this.runtime = options.runtime;
    this.serviceTier = options.serviceTier;
    this.backend = options.backend;
  }

  /**
   * Runs the drive. Resolves when no work is left, or when the drive halted
   * for a stop or a yield; rejects when a drive context call rejected or
   * libfx failed unexpectedly.
   */
  async run(): Promise<void> {
    const { context } = this;
    if (context.stopAbortSignal.aborted) return;
    const stopListening = context.log.onAppend(() => this.checkCancel());
    const onStop = () => this.halt();
    context.stopAbortSignal.addEventListener('abort', onStop);
    try {
      await this.runTurns();
    } finally {
      context.stopAbortSignal.removeEventListener('abort', onStop);
      stopListening();
    }
    if (this.driveError != null) throw this.driveError.error;
  }

  /**
   * Finishes or reruns the latest turn if it is unfinished, then runs a turn
   * for each pending prompt until none is left or the drive halts or yields.
   * An unfinished turn without a checkpoint whose cancel is waiting is
   * finished as cancelled instead of being rerun.
   */
  private async runTurns(): Promise<void> {
    this.state = this.readState();
    const latest = this.state.turns.at(-1);
    if (latest != null && !latest.ended) {
      if (latest.checkpoint != null) {
        /*
         * The drive that ran this turn recorded its checkpoint but stopped
         * before finishing it, so only the finish is left.
         */
        await this.guard(
          this.context.finishTurn({
            finishReason: latest.checkpoint.finishReason,
            totalUsage: latest.checkpoint.totalUsage,
          }),
        );
      } else if (hasPendingCancel({ log: this.context.log })) {
        await this.finishCancelledRecordedTurn({ turnIndex: latest.index });
      } else if (
        !(await this.runTurn({ index: latest.index, prompts: latest.prompts }))
      ) {
        return;
      }
    }
    for (;;) {
      if (this.halted || this.context.yieldAbortSignal.aborted) return;
      this.state = this.readState();
      const prompts = this.state.pendingPrompts;
      if (prompts.length === 0) return;
      if (!(await this.runTurn({ index: this.state.turns.length, prompts }))) {
        return;
      }
    }
  }

  /**
   * Looks up the session state in the log.
   */
  private readState(): FxLogState {
    return readFxLogState({ log: this.context.log });
  }

  /**
   * Runs one turn live: delivers its merged prompts, runs libfx's turn on an
   * engine restored from the previous turn, finishes its last step, records
   * the checkpoint and finishes the turn. Returns `false` without finishing
   * the turn when the drive halted. A cancelled turn is finished by
   * `finishCancelledTurn()` instead.
   */
  private async runTurn(options: {
    /**
     * Index of the turn.
     */
    index: number;

    /**
     * Prompts that start the turn, in log order.
     */
    prompts: readonly FxPromptSubmission[];
  }): Promise<boolean> {
    const { index, prompts } = options;
    const submissionIds = prompts.map(prompt => prompt.id);
    const settings = prompts.at(-1)!.settings;
    const delivery = await this.guard(
      this.context.effect({
        key: `turn:${index}`,
        name: 'turn',
        replay: 'safe',
        input: { submissionIds },
        deliveredSubmissionIds: submissionIds,
        fn: async () => null,
      }),
    );
    if (delivery.type === 'interrupted') {
      this.halt();
      return false;
    }
    if (delivery.type === 'error') throw new Error(delivery.error.message);

    const base = await this.restoreBase({ beforeTurn: index });
    const run = this.createRun({
      index,
      mode: 'live',
      settings,
    });
    this.liveRun = run;
    this.checkCancel();
    let engine: FxEngine | undefined;
    try {
      if (!(await this.prepareMcp({ run, prompts }))) {
        return run.cancelled && !this.halted
          ? this.finishCancelledTurn({ run })
          : false;
      }
      engine = await this.createEngine({ run, base });
      const stopReason = await this.promptEngine({ run, engine, prompts });
      if (stopReason == null) {
        return run.cancelled && !this.halted
          ? this.finishCancelledTurn({ run })
          : false;
      }

      const lastStepNumber = run.steps.length - 1;
      if (lastStepNumber >= 0) {
        await this.finishStep({ run, stepNumber: lastStepNumber });
      }
      if (this.halted) return false;
      const finishReason = toHarnessFinishReason({
        stopReason,
        lastStep: run.steps.at(-1),
      });
      const totalUsage = mergeHarnessV2Usage(run.steps.map(step => step.usage));
      const data = await engine.checkpoint();
      const checkpoint = await this.guard(
        this.context.effect<FxCheckpointValue>({
          key: `checkpoint:${index}`,
          name: 'checkpoint',
          replay: 'safe',
          input: null,
          fn: async () => ({ data, finishReason, totalUsage }),
        }),
      );
      if (checkpoint.type === 'interrupted') {
        this.halt();
        return false;
      }
      if (checkpoint.type === 'error') {
        throw new Error(checkpoint.error.message);
      }
      await this.guard(
        this.context.finishTurn({
          finishReason: checkpoint.value.finishReason,
          totalUsage: checkpoint.value.totalUsage,
        }),
      );
      this.base = { beforeTurn: index + 1, data };
      return true;
    } finally {
      this.liveRun = undefined;
      try {
        await engine?.close();
      } finally {
        await run.mcpRuntime?.close();
      }
    }
  }

  /**
   * Finishes a cancelled live turn once all its work settled: finishes its
   * last step and the turn, with finish reason `cancelled` and the summed
   * usage of its model calls. Records no checkpoint. Returns `false` without
   * finishing the turn when the drive halted meanwhile.
   */
  private async finishCancelledTurn(options: {
    /**
     * The cancelled turn.
     */
    run: FxTurnRun;
  }): Promise<boolean> {
    const { run } = options;
    await Promise.allSettled(run.inFlight);
    if (this.halted) return false;
    const lastStepNumber = run.steps.length - 1;
    if (lastStepNumber >= 0) {
      await this.finishStep({ run, stepNumber: lastStepNumber });
    }
    if (this.halted) return false;
    await this.guard(
      this.context.finishTurn({
        finishReason: CANCELLED_FINISH_REASON,
        totalUsage: mergeHarnessV2Usage(run.steps.map(step => step.usage)),
      }),
    );
    return true;
  }

  /**
   * Finishes an unfinished turn whose cancel waits when the drive starts,
   * without running it: every recorded model call of the turn finishes its
   * step (already finished steps record nothing new), and the turn finishes
   * with finish reason `cancelled` and the summed usage of those calls.
   */
  private async finishCancelledRecordedTurn(options: {
    /**
     * Index of the turn.
     */
    turnIndex: number;
  }): Promise<void> {
    const steps: FxStepSummary[] = [...this.state.modelEffects.values()]
      .filter(record => record.turnIndex === options.turnIndex)
      .sort((left, right) => left.ordinal - right.ordinal)
      .map(record => {
        switch (record.output?.type) {
          case 'result':
            return {
              finishReason: record.output.value.finishReason,
              usage: record.output.value.usage,
            };
          case 'error':
            return createErrorStepSummary();
          default:
            return {
              finishReason: CANCELLED_FINISH_REASON,
              usage: createEmptyHarnessV2Usage(),
            };
        }
      });
    for (const [stepNumber, step] of steps.entries()) {
      await this.guard(
        this.context.finishStep({
          stepNumber,
          finishReason: step.finishReason,
          usage: step.usage,
        }),
      );
    }
    await this.guard(
      this.context.finishTurn({
        finishReason: CANCELLED_FINISH_REASON,
        totalUsage: mergeHarnessV2Usage(steps.map(step => step.usage)),
      }),
    );
  }

  /**
   * Cancels the live turn if the log has a cancel waiting for it: its model
   * requests and built-in tools are aborted and libfx's turn is cancelled.
   */
  private checkCancel(): void {
    const run = this.liveRun;
    if (
      run == null ||
      run.cancelled ||
      !hasPendingCancel({ log: this.context.log })
    ) {
      return;
    }
    run.cancelled = true;
    run.abortController.abort();
    run.engineTurn?.cancel();
  }

  /**
   * Tracks work of a live turn until it settled, so a cancelled turn only
   * finishes after it.
   */
  private track<T>(options: {
    /**
     * Turn the work belongs to.
     */
    run: FxTurnRun;

    /**
     * Work to track.
     */
    work: Promise<T>;
  }): Promise<T> {
    const { run, work } = options;
    run.inFlight.add(work);
    void work.catch(() => {}).finally(() => run.inFlight.delete(work));
    return work;
  }

  /**
   * Runs effect work, turning any failure while the turn is cancelled into a
   * `HarnessCancellationError`, so the effect records it as interrupted.
   */
  private async translateCancel<T>(options: {
    /**
     * Turn the work belongs to.
     */
    run: FxTurnRun;

    /**
     * Work to run.
     */
    work: () => Promise<T>;
  }): Promise<T> {
    const { run, work } = options;
    try {
      return await work();
    } catch (error) {
      if (run.cancelled) throw new HarnessCancellationError({ cause: error });
      throw error;
    }
  }

  /**
   * Returns the conversation a turn starts from: the latest checkpoint the
   * log recorded before the turn, with the turns after it that the agent
   * ended without a checkpoint rebuilt offline on top. `undefined` means a
   * new conversation.
   */
  private async restoreBase(options: {
    /**
     * Index of the turn about to run.
     */
    beforeTurn: number;
  }): Promise<Uint8Array | undefined> {
    const { beforeTurn } = options;
    if (this.base?.beforeTurn === beforeTurn) return this.base.data;
    const turns = this.state.turns.slice(0, beforeTurn);
    let data: Uint8Array | undefined;
    let start = 0;
    for (let index = turns.length - 1; index >= 0; index--) {
      const checkpoint = turns[index].checkpoint;
      if (checkpoint != null) {
        data = checkpoint.data;
        start = index + 1;
        break;
      }
    }
    for (const turn of turns.slice(start)) {
      data = await this.replayTurnOffline({ turn, base: data });
    }
    this.base = { beforeTurn, data };
    return data;
  }

  /**
   * Rebuilds the conversation after an ended turn that has no checkpoint,
   * e.g. a turn the agent ended after a failed drive.
   *
   * libfx runs the turn again with only what the log recorded: recorded
   * model responses and tool outcomes are given back to it, and a model call
   * without a recorded response (or with a different request) is rejected,
   * which ends the turn there. Nothing is recorded or emitted.
   */
  private async replayTurnOffline(options: {
    /**
     * Turn to rebuild.
     */
    turn: FxTurnRecord;

    /**
     * Conversation before the turn.
     */
    base?: Uint8Array;
  }): Promise<Uint8Array | undefined> {
    const { turn, base } = options;
    const settings = turn.prompts.at(-1)!.settings;
    if (
      Object.keys(settings.mcpServers ?? {}).length > 0 &&
      ![...this.state.modelEffects.values()].some(
        effect => effect.turnIndex === turn.index,
      )
    )
      return base;
    const run = this.createRun({
      index: turn.index,
      mode: 'offline',
      settings,
    });
    let engine: FxEngine | undefined;
    try {
      await this.prepareMcp({ run, prompts: turn.prompts });
      engine = await this.createEngine({ run, base });
      await this.promptEngine({ run, engine, prompts: turn.prompts });
      return await engine.checkpoint();
    } finally {
      try {
        await engine?.close();
      } finally {
        await run.mcpRuntime?.close();
      }
    }
  }

  /**
   * Creates the state of running one turn.
   */
  private createRun(options: {
    /**
     * Index of the turn.
     */
    index: number;

    /**
     * How the turn runs.
     */
    mode: FxTurnRun['mode'];

    /**
     * Settings of the turn.
     */
    settings: HarnessV2TurnSettings;
  }): FxTurnRun {
    const { index, mode, settings } = options;
    return {
      index,
      mode,
      settings,
      hostToolNames: new Set(settings.activeTools.map(spec => spec.name)),
      nextOrdinal: 0,
      nextCatalogOrdinal: 0,
      steps: [],
      reasoningWarnings: [],
      cancelled: false,
      suspended: false,
      abortController: new AbortController(),
      inFlight: new Set(),
      mcpTools: new Map(),
      remainingToolCalls: 0,
      pendingSteerIds: [],
      givenSteerIds: new Set(),
    };
  }

  /**
   * Restores the turn's catalog without network access, or records discovery
   * for a new turn. Offline conversation reconstruction never starts effects.
   */
  private async prepareMcp(options: {
    run: FxTurnRun;
    prompts: readonly FxPromptSubmission[];
  }): Promise<boolean> {
    const { run, prompts } = options;
    const { mcpServers } = run.settings;
    if (mcpServers == null || Object.keys(mcpServers).length === 0) return true;
    const runtime = createFxMcpRuntime({
      mcpServers,
      abortSignal: AbortSignal.any([
        this.context.stopAbortSignal,
        run.abortController.signal,
      ]),
    });
    run.mcpRuntime = runtime;
    const lastPromptId = prompts.at(-1)!.id;
    const submissionIds = prompts.map(prompt => prompt.id);
    let catalog: FxMcpCatalog;
    if (run.mode === 'offline') {
      const recorded = this.context.log.getEffect({
        key: `mcp-discovery:${lastPromptId}`,
      })?.end?.data.output;
      if (recorded?.type !== 'result')
        throw new Error('fx MCP discovery has no recorded catalog.');
      catalog = recorded.value as FxMcpCatalog;
    } else {
      const output = await this.guard(
        this.context.effect({
          key: `mcp-discovery:${lastPromptId}`,
          name: 'mcp.discovery',
          replay: 'safe',
          input: { submissionIds },
          fn: ({ abortSignal }) =>
            this.translateCancel({
              run,
              work: async () =>
                (await runtime.discover({
                  abortSignal: AbortSignal.any([
                    abortSignal,
                    run.abortController.signal,
                  ]),
                })) as SerializableValue,
            }),
        }),
      );
      if (output.type === 'error') throw new Error(output.error.message);
      if (output.type === 'interrupted') {
        if (!run.cancelled) this.halt();
        return false;
      }
      catalog = output.value as FxMcpCatalog;
    }
    for (const tool of await runtime.createTools({ catalog })) {
      if (run.hostToolNames.has(tool.name)) continue;
      if (isFxBuiltinToolName(tool.name) || run.mcpTools.has(tool.name))
        throw new Error('fx MCP tool names collide with another tool.');
      run.mcpTools.set(tool.name, tool);
    }
    run.mcpInstructions = catalog.servers
      .map(server => server.instructions ?? '')
      .filter(Boolean)
      .join('\n\n');
    return true;
  }

  /**
   * Creates the libfx engine of a turn, with the turn's model, instructions
   * and tools, starting from the given conversation.
   */
  private async createEngine(options: {
    /**
     * Turn the engine runs.
     */
    run: FxTurnRun;

    /**
     * Conversation to start from, or none for a new conversation.
     */
    base?: Uint8Array;
  }): Promise<FxEngine> {
    const { run, base } = options;
    if (
      run.settings.providerOptions != null &&
      this.runtime.provider !== 'gateway'
    ) {
      throw new HarnessCapabilityUnsupportedError({
        harnessId: 'fx',
        message: `fx harness: \`providerOptions\` is only supported with AI Gateway authentication, not '${this.runtime.provider}' login.`,
      });
    }
    const workDirResources = await this.loadWorkDirTrustResources();
    const tools = [
      ...createFxEngineTools({
        settings: run.settings,
        execute: call => this.executeTool({ run, ...call }),
      }),
      ...[...run.mcpTools.values()].map(tool => ({
        ...tool,
        execute: (input: unknown, context: { executionId: string }) =>
          this.executeTool({
            run,
            toolName: tool.name,
            builtin: false,
            input,
            executionId: context.executionId,
          }),
      })),
    ];
    const engineFetch = this.createEngineFetch({ run });
    const modelId =
      run.settings.model ??
      DEFAULT_FX_PROVIDER_MODEL_IDS[this.runtime.provider];
    const reasoningWarnings: HarnessV2CallWarning[] = [];
    let modelCatalog: readonly FxModelCatalogEntry[] | undefined;
    let effortMap: Partial<Record<HarnessReasoningLevelV2 | 'none', FxEffort>> =
      FX_EFFORT_MAP;
    if (
      this.runtime.provider === 'gateway' &&
      isCustomReasoningV2(run.settings.reasoning)
    ) {
      const catalogResponse = await this.fetchModelCatalog({
        run,
        input: GATEWAY_MODEL_CATALOG_URL,
        init: {
          method: 'GET',
          headers: { authorization: `Bearer ${this.runtime.apiKey}` },
        },
      });
      if (catalogResponse.ok) {
        const parsed = await safeParseJSON({
          text: await catalogResponse.text(),
        });
        if (
          parsed.success &&
          parsed.value != null &&
          typeof parsed.value === 'object' &&
          Array.isArray((parsed.value as { data?: unknown }).data)
        ) {
          const entries = (
            parsed.value as { data: FxModelCatalogEntry[] }
          ).data.filter(
            item =>
              item != null &&
              typeof item === 'object' &&
              typeof item.id === 'string',
          );
          modelCatalog = entries;
          const catalogEffortMap = buildFxCatalogEffortMap({
            entries,
            modelId,
          });
          if (catalogEffortMap != null) {
            effortMap = catalogEffortMap;
          }
        }
      }
    }
    const effort = mapReasoningToHarnessEffortV2({
      reasoning: run.settings.reasoning,
      effortMap,
      warnings: reasoningWarnings,
    });
    run.reasoningWarnings = reasoningWarnings;
    const model: {
      id: string;
      effort?: FxEffort;
      fast?: boolean;
      ultrafast?: boolean;
    } = { id: modelId };
    if (effort !== undefined) {
      model.effort = effort;
    }
    if (this.serviceTier === 'fast') {
      model.fast = true;
    } else if (this.serviceTier === 'ultrafast') {
      model.ultrafast = true;
    }
    let engineOptions: FxEngineOptions;
    if (this.runtime.provider === 'gateway') {
      engineOptions = {
        apiKey: this.runtime.apiKey,
        model,
        tools,
        fetch: engineFetch,
      };
      if (modelCatalog !== undefined) {
        engineOptions.modelCatalog = modelCatalog;
      }
    } else {
      engineOptions =
        this.runtime.provider === 'codex'
          ? {
              provider: 'codex',
              credentials: this.runtime.credentials,
              model,
              tools,
              fetch: engineFetch,
            }
          : {
              provider: 'grok',
              credentials: this.runtime.credentials,
              model,
              tools,
              fetch: engineFetch,
            };
    }
    if (this.backend !== undefined) {
      const nodeEngineOptions: FxEngineOptions & {
        backend?: 'auto' | 'native' | 'wasm';
      } = engineOptions;
      nodeEngineOptions.backend = this.backend;
    }
    await hydrateFxSandboxSkills({
      sessionId: this.sessionId,
      skills: run.settings.skills,
      context: this.context,
      abortSignal: this.context.stopAbortSignal,
    });
    const mergedSkills = mergeSkillsV2({
      configured: run.settings.skills,
      workDir: workDirResources.skills,
    });
    const skillsInstructions =
      mergedSkills.length > 0
        ? [
            'The following skills and their referenced files are embedded inline below as `<resource uri="...">` blocks rather than stored on the filesystem. When a skill tells you to read one of its referenced files, read the matching `<resource>` block directly instead of calling filesystem tools.',
            createSkillsAdapter(
              mergedSkills.map(skill => ({
                name: skill.name,
                description: skill.description,
                instructions: skill.content,
                ...(skill.files != null &&
                  skill.files.length > 0 && {
                    resources: skill.files.map(file => ({
                      uri: file.path,
                      text: file.content,
                    })),
                  }),
              })),
            ).instructions,
          ].join('\n\n')
        : '';
    if (
      run.settings.instructions != null ||
      workDirResources.instructions ||
      skillsInstructions ||
      run.mcpInstructions
    ) {
      engineOptions.instructions = [
        run.settings.instructions ?? '',
        workDirResources.instructions,
        skillsInstructions,
        run.mcpInstructions ?? '',
      ]
        .filter(Boolean)
        .join('\n\n');
    }
    if (FX_SESSION_ID_PATTERN.test(this.sessionId)) {
      engineOptions.sessionId = this.sessionId;
    }
    if (base != null) engineOptions.checkpoint = base;
    return createFxEngine(engineOptions);
  }

  /**
   * Cached per-drive work-directory trust resources (`AGENTS.md` and
   * `.agents/skills/`), resolved at most once per drive.
   */
  private workDirTrustResources?: Promise<{
    instructions: string;
    skills: HarnessV2TurnSettings['skills'][number][];
  }>;

  /**
   * Discovers trusted project-level instructions (`AGENTS.md`) and skills
   * (`.agents/skills/`) from the session's `workDir` according to
   * `context.trustPolicy`, cached once per drive.
   *
   * `harness-fx` has no file-based harness settings and therefore ignores
   * `trustPolicy.workDirHarnessSettings`. When neither
   * `workDirAgentInstructions` nor `workDirAgentSkills` is enabled, returns
   * empty results without touching `context.sandbox()`.
   */
  private loadWorkDirTrustResources(): Promise<{
    instructions: string;
    skills: HarnessV2TurnSettings['skills'][number][];
  }> {
    this.workDirTrustResources ??= (async () => {
      const { workDirAgentInstructions, workDirAgentSkills } =
        this.context.trustPolicy;
      if (!workDirAgentInstructions && !workDirAgentSkills) {
        return { instructions: '', skills: [] };
      }
      const { session } = await this.context.sandbox();
      let instructions = '';
      if (workDirAgentInstructions) {
        const files = await readWorkDirInstructionsV2({
          sandboxSession: session,
          filePaths: ['AGENTS.md'],
          abortSignal: this.context.stopAbortSignal,
        });
        const sections = Object.entries(files)
          .filter(([, content]) => content.trim().length > 0)
          .map(
            ([filePath, content]) =>
              `<project-rules from="${escapeFxAttr({ value: filePath })}">\n${content}\n</project-rules>`,
          );
        if (sections.length > 0) {
          /*
           * Mirrors `project_instruction_guidance` and `<project-rules>` in
           * `vercel-labs/fx`:
           * https://github.com/vercel-labs/fx/blob/main/src/builtins/context.zig
           */
          instructions = [
            '<project-instructions-guidance>\nDirect user instructions take precedence over project instructions. When project instructions conflict, follow the narrowest applicable project scope.\n</project-instructions-guidance>',
            ...sections,
          ].join('\n\n');
        }
      }
      const skills: HarnessV2TurnSettings['skills'][number][] = [];
      if (workDirAgentSkills) {
        const skillsByDir = await readWorkDirSkillsV2({
          sandboxSession: session,
          directoryPaths: ['.agents/skills'],
          includeReferenceFiles: true,
          abortSignal: this.context.stopAbortSignal,
        });
        for (const discoveredSkills of Object.values(skillsByDir)) {
          skills.push(...discoveredSkills);
        }
      }
      return { instructions, skills };
    })();
    return this.workDirTrustResources;
  }

  /**
   * Runs libfx's turn for a prompt and returns libfx's stop reason, or
   * `undefined` when a live drive halted or the live turn was cancelled.
   * Rethrows a drive context rejection, and libfx failures that are not the
   * result of halting or cancelling.
   */
  private async promptEngine(options: {
    /**
     * Turn being run.
     */
    run: FxTurnRun;

    /**
     * Engine of the turn.
     */
    engine: FxEngine;

    /**
     * Prompts of the turn, in log order.
     */
    prompts: readonly FxPromptSubmission[];
  }): Promise<string | undefined> {
    const { run, engine, prompts } = options;
    const live = run.mode === 'live';
    const stopped = () =>
      live && (this.halted || run.cancelled || run.suspended);
    if (live) {
      const steerMessages = prompts
        .filter(prompt => this.state.steersById.has(prompt.id))
        .map(prompt => prompt.message);
      if (steerMessages.length > 0) {
        toFxSteeringInput({ messages: steerMessages });
      }
    }
    const turn = engine.prompt(
      toMergedFxPromptInput({
        messages: prompts.map(prompt => prompt.message),
      }),
    );
    run.engineTurn = turn;
    if (stopped()) turn.cancel();
    let stopReason: string;
    try {
      for await (const event of turn) void event;
      stopReason = (await turn.result).stopReason;
    } catch (error) {
      if (this.driveError != null) throw this.driveError.error;
      if (stopped()) return undefined;
      throw error;
    } finally {
      run.engineTurn = undefined;
    }
    if (this.driveError != null) throw this.driveError.error;
    if (stopped()) return undefined;
    return stopReason;
  }

  /**
   * Creates the `fetch` libfx uses for a turn.
   *
   * Model requests (POST to AI Gateway's `/ai/language-model`) are numbered
   * within the turn. A live run first finishes the previous step, then runs
   * the request as the effect `model:${index}:${ordinal}` and gives libfx
   * the recorded response body only once the effect committed; a failed
   * effect is answered with a rejection that ends libfx's turn, and an
   * interrupted one halts the drive, unless the turn was cancelled: then the
   * request becomes a step with finish reason `cancelled`, and libfx's
   * request is aborted. Once a tool call of the turn waits for approval, the
   * request finishes the previous step and then cancels libfx's turn and is
   * aborted without running. A request whose body differs from the
   * recorded one fails the drive. Model catalog requests are recorded the
   * same way by `fetchModelCatalog()`, since the catalog's model metadata
   * shapes later model requests. An offline run answers from the log
   * alone. Every other request goes to the network unrecorded.
   */
  private createEngineFetch(options: {
    /**
     * Turn being run.
     */
    run: FxTurnRun;
  }): (input: string | URL | Request, init?: RequestInit) => Promise<Response> {
    const { run } = options;
    return async (input, init = {}) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const method = (
        init.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      if (
        method === 'GET' &&
        url.origin === FX_GATEWAY_ORIGIN &&
        url.pathname === MODEL_CATALOG_PATH
      ) {
        return this.fetchModelCatalog({ run, input, init });
      }
      if (
        method !== 'POST' ||
        url.origin !== FX_GATEWAY_ORIGIN ||
        !url.pathname.endsWith('/ai/language-model')
      ) {
        return this.runtime.fetch(input, init);
      }

      const ordinal = run.nextOrdinal++;
      const rawBody = await readRequestBody(init);
      const body = await injectLanguageModelRequestOptions({
        body: rawBody,
        responseFormat: run.settings.responseFormat,
        providerOptions: run.settings.providerOptions,
      });
      const digest = createHash('sha256').update(body).digest('hex');
      const key = getFxModelEffectKey({ turnIndex: run.index, ordinal });
      const recorded = this.state.modelEffects.get(key);
      const matches = recorded == null || recorded.input.digest === digest;

      if (run.mode === 'offline') {
        if (matches && recorded?.output?.type === 'result') {
          const {
            body: responseBody,
            finishReason,
            usage,
          } = recorded.output.value;
          run.steps.push({ finishReason, usage });
          run.remainingToolCalls = await countModelResponseToolCalls({
            body: responseBody,
            run,
          });
          return createModelResponse({ body: responseBody });
        }
        run.steps.push(createErrorStepSummary());
        return createRejectedModelResponse({
          message: 'The model call has no recorded response.',
        });
      }

      return this.track({
        run,
        work: (async () => {
          if (this.halted || run.cancelled) throw createAbortError();
          if (ordinal > 0) {
            await this.finishStep({ run, stepNumber: ordinal - 1 });
          }
          if (this.halted || run.cancelled) throw createAbortError();
          if (run.suspended) {
            run.engineTurn?.cancel();
            throw createAbortError();
          }
          if (!matches) {
            const error = new Error(
              `fx harness: the model call ${key} replayed with a different request than it recorded.`,
            );
            this.halt({ error });
            throw error;
          }
          const effectInput: FxModelEffectInput = { digest };
          const model = new Headers(init.headers).get('ai-language-model-id');
          if (model != null) effectInput.model = model;
          const pendingSteerIds = run.pendingSteerIds.splice(0);
          const deliveredSubmissionIds = recorded?.deliveredSubmissionIds.length
            ? [...recorded.deliveredSubmissionIds]
            : pendingSteerIds;
          const output = await this.guard(
            this.context.effect<FxModelEffectValue>({
              key,
              name: 'model',
              replay: 'safe',
              input: effectInput,
              deliveredSubmissionIds:
                deliveredSubmissionIds.length > 0
                  ? deliveredSubmissionIds
                  : undefined,
              fn: effectContext =>
                this.translateCancel({
                  run,
                  work: () =>
                    this.callModel({ run, input, init, body, effectContext }),
                }),
            }),
          );
          switch (output.type) {
            case 'result': {
              const { finishReason, usage } = output.value;
              run.steps.push({ finishReason, usage });
              run.remainingToolCalls = await countModelResponseToolCalls({
                body: output.value.body,
                run,
              });
              return createModelResponse({ body: output.value.body });
            }
            case 'error':
              run.steps.push(createErrorStepSummary());
              return createRejectedModelResponse({
                message: output.error.message,
              });
            case 'interrupted':
              if (run.cancelled) {
                run.steps.push({
                  finishReason: CANCELLED_FINISH_REASON,
                  usage: createEmptyHarnessV2Usage(),
                });
              } else {
                this.halt();
              }
              throw createAbortError();
          }
        })(),
      });
    };
  }

  /**
   * Answers one of libfx's model catalog requests with a recorded response.
   *
   * A live run performs the request as the effect
   * `catalog:${index}:${ordinal}`, recording the response's status and
   * body; a failed effect is answered with an HTTP 502 response, which
   * libfx treats as an unavailable catalog, and an interrupted one halts the
   * drive, unless the turn was cancelled. An offline run answers from the
   * log alone, with an HTTP 502 response when nothing was recorded.
   */
  private async fetchModelCatalog(options: {
    /**
     * Turn being run.
     */
    run: FxTurnRun;

    /**
     * URL libfx requested.
     */
    input: string | URL | Request;

    /**
     * Request options libfx passed.
     */
    init: RequestInit;
  }): Promise<Response> {
    const { run, input, init } = options;
    const key = getFxCatalogEffectKey({
      turnIndex: run.index,
      ordinal: run.nextCatalogOrdinal++,
    });
    const toResponse = (value: FxCatalogEffectValue) =>
      new Response(value.body, {
        status: value.status,
        headers: { 'content-type': 'application/json' },
      });
    const unavailable = () =>
      new Response('', { status: 502, statusText: 'Bad Gateway' });

    if (run.mode === 'offline') {
      const recorded = this.state.catalogOutputs.get(key);
      return recorded?.type === 'result'
        ? toResponse(recorded.value)
        : unavailable();
    }
    if (this.halted || run.cancelled) throw createAbortError();
    return this.track({
      run,
      work: (async () => {
        const output = await this.guard(
          this.context.effect<FxCatalogEffectValue>({
            key,
            name: 'model-catalog',
            replay: 'safe',
            input: null,
            fn: ({ abortSignal }) =>
              this.translateCancel({
                run,
                work: async () => {
                  try {
                    const response = await this.runtime.fetch(input, {
                      ...init,
                      signal: AbortSignal.any([
                        abortSignal,
                        run.abortController.signal,
                      ]),
                    });
                    return {
                      status: response.status,
                      body: await response.text(),
                    };
                  } catch (error) {
                    if (
                      abortSignal.aborted ||
                      run.abortController.signal.aborted
                    ) {
                      throw error;
                    }
                    return { status: 502, body: '' };
                  }
                },
              }),
          }),
        );
        switch (output.type) {
          case 'result':
            return toResponse(output.value);
          case 'error':
            return unavailable();
          case 'interrupted':
            if (!run.cancelled) this.halt();
            throw createAbortError();
        }
      })(),
    });
  }

  /**
   * Runs a new attempt of a model call effect: up to three requests,
   * retrying after a growing delay when a request throws, gets HTTP 429 or
   * 5xx, or its response breaks off or ends without a `finish` part. Other
   * HTTP errors fail at once.
   *
   * Each response's parts are emitted as they arrive, with a `reset-step`
   * part before a retry that follows emitted parts. When every request
   * failed, an `error` part is emitted and the attempt fails with the last
   * error.
   */
  private async callModel(options: {
    /**
     * Turn of the model call.
     */
    run: FxTurnRun;

    /**
     * URL libfx requested.
     */
    input: string | URL | Request;

    /**
     * Request options libfx passed.
     */
    init: RequestInit;

    /**
     * Exact request body.
     */
    body: string;

    /**
     * Context of the effect attempt.
     */
    effectContext: HarnessV2EffectContext;
  }): Promise<FxModelEffectValue> {
    const { run, input, init, body, effectContext } = options;
    const signal = AbortSignal.any([
      effectContext.abortSignal,
      run.abortController.signal,
    ]);
    const response = await this.runtime.fetch(input, {
      method: 'POST',
      headers: init.headers,
      body,
      signal,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      const message = `AI Gateway request failed with HTTP ${response.status}${text ? `: ${text.slice(0, 1000)}` : ''}`;
      throw new HarnessEffectError({
        message,
        isRetryable: response.status === 429 || response.status >= 500,
      });
    }

    let sseErrorMessage: string | undefined;
    if (run.reasoningWarnings.length > 0) {
      effectContext.emit({
        type: 'stream-start',
        warnings: run.reasoningWarnings,
      });
      run.reasoningWarnings = [];
    }
    const read = await readFxModelResponse({
      response,
      onPart: part => {
        if (part.type === 'error') {
          sseErrorMessage ??= getErrorMessage(part.error);
          return;
        }
        for (const translated of translateFxStreamPart({
          part,
          isBuiltinTool: toolName => this.isBuiltinTool({ run, toolName }),
        })) {
          effectContext.emit(translated);
        }
      },
    });
    if (sseErrorMessage != null) {
      throw new HarnessEffectError({
        message: sseErrorMessage,
        isRetryable: true,
      });
    }
    if (read.finishPart != null) {
      return {
        body: read.body,
        finishReason: toFxStepFinishReason({
          finishReason: read.finishPart.finishReason,
        }),
        usage: toHarnessUsage({ usage: read.finishPart.usage }),
      };
    }
    throw new HarnessEffectError({
      message: 'The model response ended before it finished.',
      isRetryable: true,
    });
  }

  /**
   * Runs one tool call for libfx and returns what the libfx tool returns.
   *
   * A live run executes the call through `executeBuiltinTool()` or
   * `executeHostTool()`, which replay recorded calls; an interrupted call
   * halts the drive when the drive is stopping or yielding. A call of a
   * cancelled turn does not run. An offline run returns the call's recorded
   * outcome. A host tool call that waits for approval suspends the turn and
   * gets a placeholder result, which never reaches the model since the next
   * model request does not run. Other outcomes than results become error
   * results.
   */
  private async executeTool(options: {
    /**
     * Turn of the call.
     */
    run: FxTurnRun;

    /**
     * Name of the called tool.
     */
    toolName: string;

    /**
     * Whether the tool is one of the harness's built-in tools.
     */
    builtin: boolean;

    /**
     * Tool input, parsed from the model's JSON by libfx.
     */
    input: unknown;

    /**
     * libfx's ID of the call, which is the model's tool call ID.
     */
    executionId: string;
  }): Promise<unknown> {
    const { run, toolName, builtin, input, executionId } = options;
    if (run.mode === 'offline') {
      const result = toFxToolResult({
        output: this.state.toolOutputs.get(executionId),
        toolName,
        builtin: builtin && isFxBuiltinToolName(toolName),
      });
      await this.finishToolCall({ run });
      return result;
    }
    if (this.halted) {
      return toFxErrorResult({
        text: 'The drive stopped before this call ran.',
      });
    }
    if (run.cancelled) {
      return toFxErrorResult({
        text: 'The turn was cancelled before this call ran.',
      });
    }

    /*
     * libfx parses tool input from the model's JSON before calling a tool,
     * so the input is a JSON value.
     */
    const jsonInput = input as JSONValue;
    const output = await this.track({
      run,
      work: this.guard(
        run.mcpTools.has(toolName)
          ? this.context.executeMcpTool({
              toolCallId: executionId,
              toolName,
              input: jsonInput,
              execute: ({ abortSignal }) =>
                this.translateCancel({
                  run,
                  work: () =>
                    executeFxMcpTool({
                      tool: run.mcpTools.get(toolName)!,
                      input,
                      executionId,
                      sessionId: this.sessionId,
                      abortSignal: AbortSignal.any([
                        abortSignal,
                        run.abortController.signal,
                      ]),
                    }),
                }),
            })
          : builtin
            ? isFxBuiltinToolName(toolName)
              ? this.context.executeBuiltinTool({
                  toolCallId: executionId,
                  toolName,
                  input: jsonInput,
                  execute: ({ abortSignal }) =>
                    this.translateCancel({
                      run,
                      work: () =>
                        this.runBuiltinTool({
                          run,
                          toolName,
                          toolCallId: executionId,
                          input,
                          abortSignal,
                        }),
                    }),
                })
              : this.context.executeBuiltinTool({
                  toolCallId: executionId,
                  toolName,
                  input: jsonInput,
                })
            : this.context.executeHostTool({
                toolCallId: executionId,
                toolName,
                input: jsonInput,
              }),
      ),
    });
    if (
      output.type === 'interrupted' &&
      (this.context.stopAbortSignal.aborted ||
        this.context.yieldAbortSignal.aborted)
    ) {
      this.halt();
    }
    if (output.type === 'suspended') {
      run.suspended = true;
      return toFxErrorResult({
        text:
          output.reason === 'client-tool'
            ? 'This call waits for a client tool result.'
            : 'This call waits for approval.',
      });
    }
    const result = toFxToolResult({
      output,
      toolName,
      builtin: builtin && isFxBuiltinToolName(toolName),
    });
    await this.finishToolCall({ run });
    return result;
  }

  /**
   * Accounts for one completed tool call in the current step and, once the
   * step's last tool call finishes, injects any steering submissions due
   * before the next model call.
   *
   * On replay (`offline` mode or when the next model effect is already
   * recorded), re-injects the exact steering submissions recorded in that
   * model effect's `deliveredSubmissionIds` so libfx produces a
   * byte-identical request body and matching SHA-256 digest. On a live new
   * step, reads currently undelivered steering submissions from the log and
   * queues their IDs to be recorded on the next model effect.
   */
  private async finishToolCall(options: {
    /**
     * Turn of the completed tool call.
     */
    run: FxTurnRun;
  }): Promise<void> {
    const { run } = options;
    if (run.remainingToolCalls > 0) {
      run.remainingToolCalls--;
    }
    if (run.remainingToolCalls !== 0) return;
    if (
      run.mode === 'live' &&
      (this.halted || run.cancelled || run.suspended)
    ) {
      return;
    }
    if (run.engineTurn == null) return;

    const nextKey = getFxModelEffectKey({
      turnIndex: run.index,
      ordinal: run.nextOrdinal,
    });
    const recordedNext = this.state.modelEffects.get(nextKey);

    if (run.mode === 'offline' || recordedNext != null) {
      const steerIds =
        recordedNext?.deliveredSubmissionIds.filter(id =>
          this.state.steersById.has(id),
        ) ?? [];
      if (steerIds.length === 0) return;
      const text = toFxSteeringInput({
        messages: steerIds.map(id => this.state.steersById.get(id)!.message),
      });
      for (const id of steerIds) run.givenSteerIds.add(id);
      /*
       * `turn.steer()` writes the `libfx/steer` request to the core
       * synchronously, then waits for the core to consume the steer after
       * this tool call returns its result. Awaiting the promise here would
       * deadlock the tool handler.
       */
      void run.engineTurn.steer(text).catch(error => {
        if (this.halted || run.cancelled) return;
        this.halt({ error });
      });
      return;
    }

    const pending = getPendingSteers({ log: this.context.log }).filter(
      steer => !run.givenSteerIds.has(steer.id),
    );
    if (pending.length === 0) return;
    let text: string;
    try {
      text = toFxSteeringInput({
        messages: pending.map(steer => steer.message),
      });
    } catch (error) {
      this.halt({ error });
      throw error;
    }
    for (const steer of pending) {
      run.givenSteerIds.add(steer.id);
      run.pendingSteerIds.push(steer.id);
    }
    try {
      /*
       * `turn.steer()` writes the `libfx/steer` request to the core
       * synchronously, then waits for the core to consume the steer after
       * this tool call returns its result. Awaiting the promise here would
       * deadlock the tool handler.
       */
      void run.engineTurn.steer(text).catch(error => {
        if (this.halted || run.cancelled) return;
        this.halt({ error });
      });
    } catch (error) {
      if (this.halted || run.cancelled) return;
      this.halt({ error });
      throw error;
    }
  }

  /**
   * Runs a built-in tool on the drive's sandbox for a new attempt of its
   * effect. The tool is aborted when its attempt must stop or the turn is
   * cancelled.
   */
  private async runBuiltinTool(options: {
    /**
     * Turn of the call.
     */
    run: FxTurnRun;

    /**
     * Name of the built-in tool.
     */
    toolName: string;

    /**
     * ID of the tool call.
     */
    toolCallId: string;

    /**
     * Tool input given by the model.
     */
    input: unknown;

    /**
     * Aborts the tool when its attempt is cancelled.
     */
    abortSignal: AbortSignal;
  }): Promise<HarnessV2ToolExecutionValue> {
    const { run, toolName, toolCallId, input } = options;
    const abortSignal = AbortSignal.any([
      options.abortSignal,
      run.abortController.signal,
    ]);
    if (!isFxBuiltinToolName(toolName)) {
      throw new Error(`fx harness: ${toolName} is not a built-in tool.`);
    }
    let output: FxBuiltinToolOutput;
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      output = {
        text: `${toolName} arguments must be an object`,
        isError: true,
      };
    } else {
      const executors = await this.getBuiltinToolExecutors();
      /*
       * The input's shape is only checked by the executors, which validate
       * the fields they read, so it is passed with the type the executor
       * declares.
       */
      const execute = executors[toolName] as (options: {
        toolCallId: string;
        input: unknown;
        abortSignal: AbortSignal;
      }) => Promise<FxBuiltinToolOutput>;
      output = await execute({ toolCallId, input, abortSignal });
    }
    return { raw: output as JSONValue };
  }

  /**
   * Resolves the drive's sandbox and the sandbox user's home directory, and
   * creates fx's kernel tools on them, once per drive.
   */
  private getBuiltinToolExecutors(): Promise<FxBuiltinToolExecutors> {
    this.builtinToolExecutors ??= (async () => {
      const { session, workDir } = await this.context.sandbox();
      const home = await readFxSandboxHome({ session, workDir });
      return createFxBuiltinToolExecutors({
        sandbox: {
          session,
          workDir,
          home: home ?? workDir,
        },
      });
    })();
    return this.builtinToolExecutors;
  }

  /**
   * Returns whether a tool name refers to one of fx's kernel tools in a
   * turn, i.e. one that no tool of the turn overrides.
   */
  private isBuiltinTool(options: {
    /**
     * Turn of the call.
     */
    run: FxTurnRun;

    /**
     * Name of the tool.
     */
    toolName: string;
  }): boolean {
    const { run, toolName } = options;
    return isFxBuiltinToolName(toolName) && !run.hostToolNames.has(toolName);
  }

  /**
   * Finishes a step of a live turn with its model call's summary. Replayed
   * steps record nothing new.
   */
  private async finishStep(options: {
    /**
     * Turn of the step.
     */
    run: FxTurnRun;

    /**
     * Zero-based number of the step within the turn.
     */
    stepNumber: number;
  }): Promise<void> {
    const { run, stepNumber } = options;
    const step = run.steps[stepNumber] ?? createErrorStepSummary();
    await this.guard(
      this.context.finishStep({
        stepNumber,
        finishReason: step.finishReason,
        usage: step.usage,
      }),
    );
  }

  /**
   * Stops the drive: the live libfx turn is cancelled and no further work
   * starts. The first error passed is rethrown from `run()`.
   */
  private halt(options: { error?: unknown } = {}): void {
    if (options.error !== undefined && this.driveError == null) {
      this.driveError = { error: options.error };
    }
    this.halted = true;
    this.liveRun?.engineTurn?.cancel();
  }

  /**
   * Awaits a drive context call, halting the drive when it rejects.
   */
  private async guard<T>(promise: PromiseLike<T>): Promise<T> {
    try {
      return await promise;
    } catch (error) {
      this.halt({ error });
      throw error;
    }
  }
}

/**
 * Escapes an XML attribute value for `<project-rules from="...">`.
 */
function escapeFxAttr(options: {
  /**
   * Raw attribute string.
   */
  value: string;
}): string {
  return options.value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
