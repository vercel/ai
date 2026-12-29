import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import {
  createEmptyHarnessV2Usage,
  HARNESS_V2_QUESTIONS_TOOL_NAME,
  HarnessCancellationError,
  HarnessCapabilityUnsupportedError,
  HarnessEffectError,
  mergeHarnessV2Usage,
  type HarnessV2DriveContext,
  type HarnessV2EffectContext,
  type HarnessV2FinishReason,
  type HarnessV2QuestionsToolOutput,
  type HarnessV2Skill,
  type HarnessV2StreamPart,
  type HarnessV2ToolExecutionOutput,
  type HarnessV2TurnSettings,
  type HarnessV2Usage,
  type HarnessV2UserMessage,
} from '@ai-sdk/harness';
import {
  extractHarnessPromptContent,
  formatToolExecutionValueTextV2,
  mergeSkillsV2,
  readWorkDirInstructionsV2,
  readWorkDirSkillsV2,
  resolveSandboxHomeDir,
} from '@ai-sdk/harness/utils';
import type { JSONValue } from '@ai-sdk/provider';
import {
  convertUint8ArrayToBase64,
  getErrorMessage,
  safeParseJSON,
} from '@ai-sdk/provider-utils';
import { mapOpenCodePatchFilePaths } from './opencode-builtin-tools';
import {
  createOpenCodeHost,
  type OpenCodeHostCallbacks,
  type OpenCodeHostInstance,
  type OpenCodeToolCallbackResult,
  type OpenCodeToolContentPart,
} from './opencode-host';
import {
  OPENCODE_NATIVE_QUESTION_TOOL_NAME,
  toHarnessQuestionsInput,
  toOpenCodeQuestionResult,
} from './opencode-question-tool';
import {
  collectPendingTurnPrompts,
  type OpenCodeCheckpointValue,
  type OpenCodeLogState,
  type OpenCodeModelEffectInput,
  type OpenCodeModelEffectValue,
  type OpenCodePromptSubmission,
  readOpenCodeLogState,
} from './opencode-log-state';
import {
  createOpenCodeMcpRuntime,
  formatOpenCodeMcpInstructions,
  type OpenCodeMcpCatalog,
  type OpenCodeMcpRuntime,
  type OpenCodeMcpTool,
} from './opencode-mcp';
import {
  createOpenCodeModelRuntime,
  type OpenCodeModelRuntime,
  toOpenCodeModelId,
} from './opencode-model-runtime';
import {
  type OpenCodeTokenUsage,
  toHarnessFinishReason,
  toHarnessUsage,
} from './opencode-usage';
import { hydrateOpenCodeSandboxSkills } from './opencode-skills';

/**
 * Formats a `HarnessV2` submission ID as an OpenCode message ID (`msg_...`).
 */
function toOpenCodeMessageId(options: {
  /**
   * Submission event ID from `HarnessV2Log`.
   */
  submissionId?: string;
}): string | undefined {
  if (options.submissionId == null) return undefined;
  const sanitized = options.submissionId.replace(/[^A-Za-z0-9_-]/g, '_');
  if (sanitized.startsWith('msg_')) {
    return sanitized.slice(0, 200);
  }
  return `msg_${sanitized}`.slice(0, 200);
}

/**
 * OpenCode prompt file attachment shape.
 */
type OpenCodePromptFile = {
  /**
   * Data URI of the inline attachment.
   */
  readonly uri: string;

  /**
   * Source descriptor indicating inline data URI content.
   */
  readonly source: {
    /**
     * Inline source discriminator.
     */
    readonly type: 'inline';
  };
};

/**
 * Formats a `HarnessV2UserMessage` into OpenCode prompt text and optional file
 * attachments.
 */
export function formatOpenCodePrompt(options: {
  /**
   * User message from a `HarnessV2` submission.
   */
  message: HarnessV2UserMessage;
}): {
  readonly text: string;
  readonly files: OpenCodePromptFile[];
} {
  const extracted = extractHarnessPromptContent({ prompt: options.message });
  if (typeof extracted === 'string') {
    return { text: extracted, files: [] };
  }
  const textParts: string[] = [];
  const files: OpenCodePromptFile[] = [];

  for (const part of extracted) {
    if (part.type === 'text') {
      textParts.push(part.text);
    } else if (part.type === 'image') {
      files.push({
        uri: `data:${part.mediaType};base64,${part.data}`,
        source: { type: 'inline' },
      });
    } else if (part.type === 'image-url') {
      throw new HarnessCapabilityUnsupportedError({
        harnessId: 'opencode',
        message:
          "Harness 'opencode' does not support remote image URLs in user messages. Pass inline images as bytes, base64 strings, or data URLs.",
      });
    }
  }
  return {
    text: textParts.join('\n'),
    files,
  };
}

/**
 * Strips OpenCode's virtual `workspaceDir` prefix from a path field so the
 * engine evaluates `$WORKDIR` rules against the session's real work directory.
 *
 * Every non-empty relative result is anchored with `./` so it can only be read
 * back as a path in the session work directory. It is also written back into
 * `patch` text and parsed again by the canonical tool reader, whose trimming
 * would otherwise drop significant leading whitespace or read a `~` prefix as
 * the sandbox home directory.
 */
export function stripOpenCodeWorkspacePrefix(options: {
  value: string;
  workspaceDir: string;
  homeDir?: string;
  resolveRelativeAgainstWorkspace?: boolean;
}): string {
  const {
    value,
    workspaceDir,
    homeDir,
    resolveRelativeAgainstWorkspace = true,
  } = options;
  if (value.startsWith('skill://')) {
    return value;
  }
  if (value === '~' || value.startsWith('~/')) {
    if (homeDir == null || !posix.isAbsolute(homeDir)) {
      throw new Error(
        'Cannot resolve `~` path without an absolute sandbox home directory.',
      );
    }
    return posix.resolve(homeDir, value === '~' ? '.' : value.slice(2));
  }
  if (
    !value.startsWith('/') &&
    (!resolveRelativeAgainstWorkspace || !value.split('/').includes('..'))
  ) {
    return value;
  }
  const normalizedWorkspace = posix.resolve('/', workspaceDir);
  const normalizedValue = value.startsWith('/')
    ? posix.resolve('/', value)
    : posix.resolve(normalizedWorkspace, value);
  const workspaceSegments =
    normalizedWorkspace === '/' ? [] : normalizedWorkspace.slice(1).split('/');
  const valueSegments =
    normalizedValue === '/' ? [] : normalizedValue.slice(1).split('/');
  if (valueSegments.length < workspaceSegments.length) {
    return value.startsWith('/') ? value : normalizedValue;
  }
  for (let i = 0; i < workspaceSegments.length; i++) {
    if (valueSegments[i].toLowerCase() !== workspaceSegments[i].toLowerCase()) {
      return value.startsWith('/') ? value : normalizedValue;
    }
  }
  const remaining = valueSegments.slice(workspaceSegments.length);
  return remaining.length === 0 ? '.' : `./${remaining.join('/')}`;
}

/**
 * Maps one `patch` header path onto the session work directory.
 *
 * The mapped path is written back into the patch text and read again by the
 * canonical tool reader, which trims it. A whitespace-terminated last segment
 * therefore needs a trailing separator, which survives that trim and resolves to
 * the same file in the approval engine and in the sandbox. `path` and `workdir`
 * fields are read back without trimming, so they keep the plain mapping.
 */
export function toOpenCodePatchHeaderPath(options: {
  value: string;
  workspaceDir: string;
  homeDir?: string;
}): string {
  const mapped = stripOpenCodeWorkspacePrefix(options);
  return mapped === mapped.trim() ? mapped : `${mapped}/`;
}

/**
 * Normalizes OpenCode's virtual `workspaceDir` paths, relative traversals, and
 * `~` paths on a built-in tool input so `executeBuiltinTool()` and OpenCode's
 * native executor operate on the exact same resolved path.
 */
export function normalizeOpenCodeBuiltinInput(options: {
  input: JSONValue;
  workspaceDir: string;
  homeDir?: string;
}): JSONValue {
  const { input, workspaceDir, homeDir } = options;
  if (input == null || typeof input !== 'object' || Array.isArray(input)) {
    return input;
  }
  const record = input as Record<string, JSONValue>;
  let changed = false;
  const copy: Record<string, JSONValue> = Object.assign(
    Object.create(null),
    record,
  );
  for (const field of ['path', 'workdir'] as const) {
    const value = record[field];
    if (typeof value === 'string') {
      const stripped = stripOpenCodeWorkspacePrefix({
        value,
        workspaceDir,
        homeDir,
        resolveRelativeAgainstWorkspace: field !== 'workdir',
      });
      if (stripped !== value) {
        copy[field] = stripped;
        changed = true;
      }
    }
  }
  if (typeof record.patchText === 'string') {
    const mapped = mapOpenCodePatchFilePaths({
      patchText: record.patchText,
      mapPath: value =>
        toOpenCodePatchHeaderPath({ value, workspaceDir, homeDir }),
    });
    if (mapped !== record.patchText) {
      copy.patchText = mapped;
      changed = true;
    }
  }
  return changed ? copy : input;
}

/**
 * Returns whether a raw built-in tool input contains a `~` path that requires
 * resolving the sandbox home directory before normalization.
 */
function inputHasTildePath(input: JSONValue): boolean {
  if (input == null || typeof input !== 'object' || Array.isArray(input)) {
    return false;
  }
  const record = input as Record<string, JSONValue>;
  for (const field of ['path', 'workdir'] as const) {
    const value = record[field];
    if (
      typeof value === 'string' &&
      (value === '~' || value.startsWith('~/'))
    ) {
      return true;
    }
  }
  if (typeof record.patchText === 'string') {
    let found = false;
    mapOpenCodePatchFilePaths({
      patchText: record.patchText,
      mapPath: value => {
        if (value === '~' || value.startsWith('~/')) found = true;
        return value;
      },
    });
    return found;
  }
  return false;
}

/**
 * Extracts text from a `HarnessV2ToolExecutionValue` for OpenCode's tool
 * result payload.
 */
function toOpenCodeToolResult(options: {
  /**
   * Completed tool execution output from `HarnessV2DriveContext`.
   */
  output: HarnessV2ToolExecutionOutput;

  /**
   * Tool name for error diagnostics.
   */
  toolName: string;

  /**
   * Callback invoked when the tool call is suspended for approval or client
   * execution.
   */
  onSuspended: () => void;
}): OpenCodeToolCallbackResult {
  const { output, toolName, onSuspended } = options;
  switch (output.type) {
    case 'result': {
      const { raw, modelOutput, isError } = output.value;
      if (isError) {
        const text = formatModelOutputText({ raw, modelOutput });
        return { ok: false, message: text || `Tool "${toolName}" failed.` };
      }
      return {
        ok: true,
        output: raw,
        content: formatModelOutputContent({ raw, modelOutput }),
      };
    }
    case 'denied':
      return {
        ok: false,
        message: output.reason || `Tool "${toolName}" was denied.`,
      };
    case 'suspended':
      onSuspended();
      return {
        ok: false,
        message:
          output.reason === 'approval'
            ? 'This call waits for approval.'
            : 'This call waits for a client tool result.',
      };
    case 'error':
      return {
        ok: false,
        message: output.error.message || `Tool "${toolName}" failed.`,
      };
    case 'interrupted': {
      const message = `The ${toolName} call was interrupted before it finished.`;
      if (output.partial == null) {
        return { ok: false, message };
      }
      return {
        ok: false,
        message: `${message}\nPartial output before the interruption:\n${formatToolExecutionValueTextV2({ value: output.partial })}`,
      };
    }
  }
}

/**
 * Converts a `HarnessV2ToolExecutionValue` into OpenCode `Tool.Content` parts,
 * preserving inline image files alongside text parts.
 */
function formatModelOutputContent(options: {
  /**
   * Raw tool result value.
   */
  raw: JSONValue;

  /**
   * Optional model-facing `ToolResultOutput`.
   */
  modelOutput?: {
    /**
     * Output variant discriminator.
     */
    readonly type: string;
    /**
     * Optional payload value.
     */
    readonly value?: unknown;
  };
}): ReadonlyArray<OpenCodeToolContentPart> {
  const { raw, modelOutput } = options;
  if (modelOutput?.type === 'content' && Array.isArray(modelOutput.value)) {
    const parts: OpenCodeToolContentPart[] = [];
    for (const part of modelOutput.value) {
      if (typeof part !== 'object' || part === null) continue;
      const record = part as Record<string, unknown>;
      if (record.type === 'text' && typeof record.text === 'string') {
        parts.push({ type: 'text', text: record.text });
        continue;
      }
      if (
        record.type === 'file' &&
        typeof record.mediaType === 'string' &&
        typeof record.data === 'object' &&
        record.data !== null
      ) {
        const dataRecord = record.data as Record<string, unknown>;
        if (
          dataRecord.type === 'data' &&
          (typeof dataRecord.data === 'string' ||
            dataRecord.data instanceof Uint8Array)
        ) {
          const base64 =
            typeof dataRecord.data === 'string'
              ? dataRecord.data
              : convertUint8ArrayToBase64(dataRecord.data);
          parts.push({
            type: 'file',
            uri: `data:${record.mediaType};base64,${base64}`,
            mime: record.mediaType,
          });
          continue;
        }
      }
    }
    if (parts.length > 0) {
      return parts;
    }
  }
  const text = formatModelOutputText({ raw, modelOutput });
  return [{ type: 'text', text: text || '(no output)' }];
}

/**
 * Extracts a text representation from a `HarnessV2ToolExecutionValue`.
 */
function formatModelOutputText(options: {
  /**
   * Raw tool result value.
   */
  raw: JSONValue;

  /**
   * Optional model-facing `ToolResultOutput`.
   */
  modelOutput?: {
    /**
     * Output variant discriminator.
     */
    readonly type: string;
    /**
     * Optional payload value.
     */
    readonly value?: unknown;
  };
}): string {
  const { raw, modelOutput } = options;
  if (modelOutput != null) {
    if (
      (modelOutput.type === 'text' || modelOutput.type === 'error-text') &&
      typeof modelOutput.value === 'string'
    ) {
      return modelOutput.value;
    }
    if (
      (modelOutput.type === 'json' || modelOutput.type === 'error-json') &&
      modelOutput.value !== undefined
    ) {
      return JSON.stringify(modelOutput.value);
    }
    if (modelOutput.type === 'content' && Array.isArray(modelOutput.value)) {
      const texts: string[] = [];
      for (const part of modelOutput.value) {
        if (
          typeof part === 'object' &&
          part !== null &&
          (part as { type?: unknown }).type === 'text' &&
          typeof (part as { text?: unknown }).text === 'string'
        ) {
          texts.push((part as { text: string }).text);
        }
      }
      if (texts.length > 0) {
        return texts.join('\n');
      }
    }
  }
  if (typeof raw === 'string') return raw;
  return JSON.stringify(raw ?? null);
}

/**
 * Options for constructing an `OpenCodeDrive` instance.
 */
export type OpenCodeDriveOptions = {
  /**
   * Session ID.
   */
  sessionId: string;

  /**
   * Drive context provided by `HarnessAgent`.
   */
  context: HarnessV2DriveContext;

  /**
   * Additional native OpenCode configuration merged beneath adapter-managed
   * settings.
   */
  openCodeConfig?: Readonly<Record<string, unknown>>;

  /**
   * Explicit OpenCode provider ID override.
   */
  provider?: string;
};

/**
 * Coordinates one durable `HarnessV2.drive` pass using OpenCode 2.4.x.
 */
export class OpenCodeDrive {
  private readonly sessionId: string;
  private readonly context: HarnessV2DriveContext;
  private readonly openCodeConfig:
    | Readonly<Record<string, unknown>>
    | undefined;
  private readonly provider: string | undefined;
  private readonly state: OpenCodeLogState;
  private modelRuntime: OpenCodeModelRuntime | undefined;
  private workDirTrustResources:
    | Promise<{
        readonly instructions: string;
        readonly skills: readonly HarnessV2Skill[];
      }>
    | undefined;
  private halted = false;

  /**
   * Creates a drive coordinator for one `HarnessV2.drive` invocation.
   */
  constructor(options: OpenCodeDriveOptions) {
    this.sessionId = options.sessionId;
    this.context = options.context;
    this.openCodeConfig =
      options.openCodeConfig != null
        ? { ...options.openCodeConfig }
        : undefined;
    this.provider = options.provider;
    this.state = readOpenCodeLogState({ log: options.context.log });
  }

  /**
   * Runs the drive until all pending work completes, yields, cancels, or
   * suspends for tool approval.
   */
  async run(): Promise<void> {
    const onStop = () => {
      this.halted = true;
    };
    this.context.stopAbortSignal.addEventListener('abort', onStop, {
      once: true,
    });
    this.context.yieldAbortSignal.addEventListener('abort', onStop, {
      once: true,
    });

    try {
      let latestCheckpoint: OpenCodeCheckpointValue | undefined;
      for (const turn of this.state.turns) {
        if (turn.ended && turn.checkpoint != null) {
          latestCheckpoint = turn.checkpoint;
        }
      }

      const openTurn = this.state.turns.find(turn => !turn.ended);
      let nextTurnIndex = this.state.turns.length;

      if (openTurn != null) {
        const result = await this.runTurn({
          turnIndex: openTurn.index,
          prompts: openTurn.prompts,
          checkpoint: latestCheckpoint,
          alreadyStarted: true,
        });
        if (result == null) {
          return;
        }
        latestCheckpoint = result;
      }

      let lastSettings =
        openTurn?.prompts.at(-1)?.settings ?? this.state.lastSettings;

      while (!this.halted) {
        const pendingPrompts = collectPendingTurnPrompts({
          undelivered: this.context.log.getUndeliveredSubmissions(),
          fallbackSettings: lastSettings,
        });
        if (pendingPrompts.length === 0) {
          return;
        }
        lastSettings = pendingPrompts.at(-1)?.settings ?? lastSettings;
        const checkpoint = await this.runTurn({
          turnIndex: nextTurnIndex,
          prompts: pendingPrompts,
          checkpoint: latestCheckpoint,
          alreadyStarted: false,
        });
        if (checkpoint == null) {
          return;
        }
        latestCheckpoint = checkpoint;
        nextTurnIndex += 1;
      }
    } finally {
      this.context.stopAbortSignal.removeEventListener('abort', onStop);
      this.context.yieldAbortSignal.removeEventListener('abort', onStop);
    }
  }

  /**
   * Loads trusted work directory instructions and skills according to
   * `context.trustPolicy`, cached once per drive.
   *
   * `harness-opencode` intentionally does not support
   * `trustPolicy.workDirHarnessSettings`: OpenCode has settings files
   * (`opencode.json` / `opencode.jsonc` and `.opencode/`), but they include
   * things that are unreliable to use in this context because they may execute
   * logic on the host. When neither `workDirAgentInstructions` nor
   * `workDirAgentSkills` is enabled, returns empty results without touching
   * `context.sandbox()`.
   */
  private loadWorkDirTrustResources(): Promise<{
    readonly instructions: string;
    readonly skills: readonly HarnessV2Skill[];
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
              `<project-rules from="${filePath}">\n${content}\n</project-rules>`,
          );
        if (sections.length > 0) {
          instructions = [
            '<project-instructions-guidance>\nDirect user instructions take precedence over project instructions. When project instructions conflict, follow the narrowest applicable project scope.\n</project-instructions-guidance>',
            ...sections,
          ].join('\n\n');
        }
      }
      const skills: HarnessV2Skill[] = [];
      if (workDirAgentSkills) {
        const skillsByDir = await readWorkDirSkillsV2({
          sandboxSession: session,
          directoryPaths: ['.agents/skills', '.opencode/skills'],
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
   * Ensures the model runtime is initialized once per drive from centralized
   * authentication.
   */
  private async getModelRuntime(): Promise<OpenCodeModelRuntime> {
    this.modelRuntime ??= createOpenCodeModelRuntime({
      authentication: await this.context.authentication(),
      headers: this.context.headers,
      provider: this.provider,
    });
    return this.modelRuntime;
  }

  /**
   * Executes or replays one turn and returns its checkpoint if the turn
   * finished normally, or `undefined` if the drive halted or suspended.
   */
  private async runTurn(options: {
    readonly turnIndex: number;
    readonly prompts: readonly OpenCodePromptSubmission[];
    readonly checkpoint?: OpenCodeCheckpointValue;
    readonly alreadyStarted: boolean;
  }): Promise<OpenCodeCheckpointValue | undefined> {
    const { turnIndex, prompts, checkpoint, alreadyStarted } = options;
    const settings: HarnessV2TurnSettings = prompts.at(-1)?.settings ?? {
      skills: [],
      activeTools: [],
    };
    const promptIds = prompts.map(prompt => prompt.id);

    if (!alreadyStarted) {
      await this.context.effect({
        key: `turn:${turnIndex}`,
        name: 'turn',
        replay: 'safe',
        input: { turnIndex },
        deliveredSubmissionIds: promptIds,
        fn: async () => true,
      });
    }

    const turnAbortController = new AbortController();
    const onStopAbort = () => turnAbortController.abort(new Error('stopped'));
    this.context.stopAbortSignal.addEventListener('abort', onStopAbort, {
      once: true,
    });

    let cancelled = false;
    let suspended = false;
    const modelKeyPrefix = `model:${turnIndex}:`;
    const modelEffects = alreadyStarted
      ? this.context.log.getEffects({ keyPrefix: modelKeyPrefix })
      : [];
    const recordedRequests = modelEffects
      .map(({ start: { data }, end }) => ({
        ordinal: Number(data.key.slice(modelKeyPrefix.length)),
        input: data.input as OpenCodeModelEffectInput,
        deliveredSubmissionIds: data.deliveredSubmissionIds,
        completed: end?.data.output.type === 'result',
      }))
      .sort((a, b) => a.ordinal - b.ordinal);
    let nextOrdinal = (recordedRequests.at(-1)?.ordinal ?? -1) + 1;
    const nextPrimary = () =>
      recordedRequests.find(({ input }) => input.primary !== false);
    let turnUsage: HarnessV2Usage = createEmptyHarnessV2Usage();
    /**
     * Live model effect kept open until OpenCode finishes emitting stream parts
     * for its step.
     */
    type ActiveModelEffectEntry = {
      /**
       * Last durable OpenCode event before this primary request.
       */
      afterSequence: number;

      /**
       * Effect context used to emit stream parts for this step.
       */
      effectContext: HarnessV2EffectContext;

      /**
       * Resolves the step's completion barrier so the effect can commit.
       */
      resolveStepDone: () => void;

      /**
       * Promise that settles once the effect's committed output is handled.
       */
      promise: Promise<void>;
    };
    const pendingStepEffects: ActiveModelEffectEntry[] = [];
    const pendingModelEffects = new Set<Promise<void>>();
    let activeStep: ActiveModelEffectEntry | undefined;
    let lastPrimaryEffect: Promise<void> | undefined;
    const commitStepEffect = async () => {
      const entry = activeStep;
      activeStep = undefined;
      if (entry == null) return;
      entry.resolveStepDone();
      await entry.promise;
    };
    const drainActiveModelEffects = async (beforeSequence: number) => {
      while (
        activeStep != null ||
        (pendingStepEffects.length > 0 &&
          pendingStepEffects[0].afterSequence < beforeSequence)
      ) {
        activeStep ??= pendingStepEffects.shift();
        await commitStepEffect();
      }
    };
    const stopModelEffects = async () => {
      turnAbortController.abort(new HarnessCancellationError());
      await drainActiveModelEffects(Infinity);
      await Promise.all(pendingModelEffects);
    };
    let modelEffectFailed = false;
    let executionErrorMessage: string | undefined;
    let activeHost: OpenCodeHostInstance | undefined;
    let mcpRuntime: OpenCodeMcpRuntime | undefined;

    const pendingSteerIds: string[] = [];
    const deliveredSteers = new Set<string>();
    let steerQueue: Promise<void> = Promise.resolve();

    const sendSteerToHost = (steerOptions: {
      readonly host: OpenCodeHostInstance;
      readonly id: string;
      readonly message: HarnessV2UserMessage;
    }): Promise<void> => {
      const formatted = formatOpenCodePrompt({ message: steerOptions.message });
      const next = steerQueue.then(() =>
        steerOptions.host.client.session
          .prompt({
            sessionID: steerOptions.host.openCodeSessionId,
            id: toOpenCodeMessageId({ submissionId: steerOptions.id }),
            text: formatted.text,
            files: formatted.files.length > 0 ? formatted.files : undefined,
            delivery: 'steer',
          })
          .then(() => undefined)
          .catch(() => undefined),
      );
      steerQueue = next;
      return next;
    };

    const injectRecordedSteers = async (steerOptions: {
      readonly steerIds: readonly string[];
    }): Promise<void> => {
      if (activeHost == null) return;
      for (const id of steerOptions.steerIds) {
        if (deliveredSteers.has(id)) continue;
        const steer = this.state.steersById.get(id);
        if (steer == null) continue;
        deliveredSteers.add(id);
        sendSteerToHost({ host: activeHost, id, message: steer.message });
      }
      await steerQueue;
    };

    const checkCancel = () => {
      const undelivered = this.context.log.getUndeliveredSubmissions();
      for (const item of undelivered) {
        if (item.data.type === 'cancel') {
          cancelled = true;
          turnAbortController.abort(new HarnessCancellationError());
          if (activeHost != null) {
            void activeHost.client.session
              .interrupt({ sessionID: activeHost.openCodeSessionId })
              .catch(() => {});
          }
          return true;
        }
      }
      return cancelled;
    };

    const enqueueLiveSteers = (): Promise<void> => {
      if (cancelled || suspended || this.halted || activeHost == null) {
        return steerQueue;
      }
      if (nextPrimary()?.completed) {
        return steerQueue;
      }
      const undelivered = this.context.log.getUndeliveredSubmissions();
      for (const item of undelivered) {
        if (item.data.type === 'steer' && !deliveredSteers.has(item.id)) {
          deliveredSteers.add(item.id);
          pendingSteerIds.push(item.id);
          sendSteerToHost({
            host: activeHost,
            id: item.id,
            message: item.data.message,
          });
        }
      }
      return steerQueue;
    };

    const unsubscribeLog = this.context.log.onAppend(() => {
      if (!checkCancel()) {
        void enqueueLiveSteers();
      }
    });

    try {
      const modelRuntime = await this.getModelRuntime();
      const workDirResources = await this.loadWorkDirTrustResources();

      let mcpCatalog: OpenCodeMcpCatalog | undefined;
      let mcpTools: OpenCodeMcpTool[] = [];
      if (
        settings.mcpServers != null &&
        Object.keys(settings.mcpServers).length > 0
      ) {
        mcpRuntime = createOpenCodeMcpRuntime({
          mcpServers: settings.mcpServers,
          abortSignal: turnAbortController.signal,
        });
        const discoveryKey = `mcp-discovery:${promptIds.at(-1) ?? turnIndex}`;
        const discoveryOutcome = await this.context.effect<OpenCodeMcpCatalog>({
          key: discoveryKey,
          name: 'mcp.discovery',
          replay: 'safe',
          input: { servers: Object.keys(settings.mcpServers) },
          fn: ({ abortSignal }) => mcpRuntime!.discover({ abortSignal }),
        });
        if (discoveryOutcome.type === 'result') {
          mcpCatalog = discoveryOutcome.value;
          mcpTools = mcpRuntime.createTools({ catalog: mcpCatalog });
        } else {
          return undefined;
        }
      }

      const combinedInstructions = [
        settings.instructions,
        workDirResources.instructions,
        formatOpenCodeMcpInstructions({ catalog: mcpCatalog }),
      ]
        .filter(
          (part): part is string => part != null && part.trim().length > 0,
        )
        .join('\n\n');

      const hydratedSkills = await hydrateOpenCodeSandboxSkills({
        sessionId: this.sessionId,
        skills: settings.skills,
        context: this.context,
        abortSignal: turnAbortController.signal,
      });
      const hydratedSkillPaths = new Map(
        hydratedSkills.map(entry => [entry.skill.name, entry.filePath]),
      );
      const allSkills = mergeSkillsV2({
        configured: settings.skills,
        workDir: workDirResources.skills,
      });

      const resolvedModelId = toOpenCodeModelId({
        modelId: settings.model,
        authentication: modelRuntime.authentication,
      });
      const workspaceDir = checkpoint?.directory ?? '/workspace';

      const checkModelRequest = () => {
        if (turnAbortController.signal.aborted || suspended || this.halted) {
          throw new HarnessCancellationError();
        }
      };
      const modelFetch: OpenCodeHostCallbacks['fetch'] = async ({
        request,
        afterSequence,
      }) => {
        checkModelRequest();
        const rawBody = await request.clone().text();
        const digest = createHash('sha256').update(rawBody).digest('hex');
        const primary = afterSequence != null;
        let match: number;
        if (primary) {
          match = recordedRequests.findIndex(
            ({ input }) => input.primary !== false,
          );
          if (match !== -1 && recordedRequests[match].input.primary == null) {
            const exact = recordedRequests.findIndex(
              ({ input }) => input.primary == null && input.digest === digest,
            );
            if (exact !== -1) match = exact;
          }
        } else {
          match = recordedRequests.findIndex(
            ({ input }) => input.primary !== true && input.digest === digest,
          );
          if (match === -1) {
            match = recordedRequests.findIndex(
              ({ input }) => input.primary == null,
            );
          }
        }
        const recorded =
          match === -1 ? undefined : recordedRequests.splice(match, 1)[0];
        const effectKey = `${modelKeyPrefix}${recorded?.ordinal ?? nextOrdinal++}`;
        const nextRecorded = nextPrimary();
        const claimedSteers =
          primary && !recorded?.completed
            ? [
                ...(recorded?.deliveredSubmissionIds ?? []),
                ...pendingSteerIds.splice(0),
              ]
            : [];
        if (recorded?.deliveredSubmissionIds.length) {
          await injectRecordedSteers({
            steerIds: recorded.deliveredSubmissionIds,
          });
        }

        checkModelRequest();

        let resolveResponse!: (response: Response) => void;
        let rejectResponse!: (error: unknown) => void;
        let responseSettled = false;
        const responsePromise = new Promise<Response>((resolve, reject) => {
          resolveResponse = response => {
            if (responseSettled) return;
            if (primary && recorded == null) recordedRequests.length = 0;
            responseSettled = true;
            resolve(response);
          };
          rejectResponse = error => {
            if (responseSettled) return;
            responseSettled = true;
            reject(error);
          };
        });

        let resolveEffectSettled!: () => void;
        const effectSettled = new Promise<void>(resolve => {
          resolveEffectSettled = resolve;
        });
        const precedingPrimary = lastPrimaryEffect;
        pendingModelEffects.add(effectSettled);

        const effectPromise = this.context.effect<OpenCodeModelEffectValue>({
          key: effectKey,
          name: 'model',
          replay: 'safe',
          input: {
            url: request.url,
            digest,
            model: resolvedModelId,
            primary,
          },
          deliveredSubmissionIds:
            claimedSteers.length > 0 ? claimedSteers : undefined,
          fn: async effectContext => {
            checkModelRequest();
            const liveAbort = AbortSignal.any([
              effectContext.abortSignal,
              turnAbortController.signal,
            ]);
            let response: Response;
            let body: string;
            try {
              response = await modelRuntime.fetch(request.url, {
                method: request.method,
                headers: request.headers,
                body:
                  request.method === 'GET' || request.method === 'HEAD'
                    ? undefined
                    : rawBody,
                signal: liveAbort,
              });
              body = await response.text();
            } catch (error) {
              liveAbort.throwIfAborted();
              throw error;
            }
            if (!response.ok) {
              const targetLabel =
                modelRuntime.authentication.mode === 'ai-gateway'
                  ? 'AI Gateway'
                  : `Provider '${modelRuntime.providerId}'`;
              const message = `${targetLabel} request failed with HTTP ${response.status}${body ? `: ${body.slice(0, 1000)}` : ''}`;
              throw new HarnessEffectError({
                message,
                isRetryable: response.status === 429 || response.status >= 500,
              });
            }
            const sseError = await extractOpenCodeSseError({ body });
            liveAbort.throwIfAborted();
            if (sseError != null) {
              throw new HarnessEffectError({
                message: sseError,
                isRetryable: true,
              });
            }
            const headers: Array<readonly [string, string]> = [];
            response.headers.forEach((value, key) => {
              headers.push([key, value]);
            });
            const value: OpenCodeModelEffectValue = {
              status: response.status,
              statusText: response.statusText,
              headers,
              body,
            };

            if (!primary) {
              await precedingPrimary;
              return value;
            }

            let resolveStepDone!: () => void;
            const stepDone = new Promise<void>(resolve => {
              resolveStepDone = resolve;
            });
            lastPrimaryEffect = effectSettled;
            pendingStepEffects.push({
              afterSequence,
              effectContext,
              resolveStepDone,
              promise: effectSettled,
            });
            const onAbort = () => resolveStepDone();
            liveAbort.addEventListener('abort', onAbort, { once: true });
            try {
              resolveResponse(
                new Response(value.body, {
                  status: value.status,
                  statusText: value.statusText,
                  headers: new Headers(value.headers as [string, string][]),
                }),
              );
              await stepDone;
            } finally {
              liveAbort.removeEventListener('abort', onAbort);
            }
            return value;
          },
        });

        void effectPromise
          .then(async outcome => {
            if (outcome.type === 'result') {
              /*
               * During replay, OpenCode's inbox does not hold steering messages
               * that were already delivered to the next recorded model step.
               * Inject them before resolving this step's response so OpenCode
               * promotes them at the next step boundary instead of ending the
               * turn early.
               */
              if (nextRecorded?.deliveredSubmissionIds.length) {
                await injectRecordedSteers({
                  steerIds: nextRecorded.deliveredSubmissionIds,
                });
              }
              const value = outcome.value;
              resolveResponse(
                new Response(value.body, {
                  status: value.status,
                  statusText: value.statusText,
                  headers: new Headers(value.headers as [string, string][]),
                }),
              );
              return;
            }
            if (outcome.type === 'interrupted') {
              rejectResponse(new HarnessCancellationError());
              return;
            }
            modelEffectFailed = true;
            rejectResponse(new Error(outcome.error.message));
          })
          .catch(error => {
            rejectResponse(error);
          })
          .finally(() => {
            pendingModelEffects.delete(effectSettled);
            resolveEffectSettled();
          });

        return responsePromise;
      };

      const host = await createOpenCodeHost({
        sessionId: this.sessionId,
        modelId: resolvedModelId,
        reasoning: settings.reasoning,
        providerOptions: settings.providerOptions,
        openCodeConfig: this.openCodeConfig,
        provider: {
          id: modelRuntime.providerId,
          apiKey: modelRuntime.apiKey,
          baseUrl: modelRuntime.baseUrl,
        },
        workspaceDir,
        sandboxAccessor: {
          getSandbox: () => this.context.sandbox(),
          getAbortSignal: () => turnAbortController.signal,
        },
        instructions: combinedInstructions,
        hostTools: settings.activeTools,
        activeBuiltinToolNames: settings.activeBuiltinToolNames,
        mcpTools,
        skills: allSkills,
        hydratedSkillPaths,
        checkpoint,
        callbacks: {
          fetch: modelFetch,
          onBeforeModelRequest: async () => {
            checkCancel();
            checkModelRequest();
          },
          executeHostTool: async ({ toolCallId, toolName, input }) => {
            const output = await this.context.executeHostTool({
              toolCallId,
              toolName,
              input: (input ?? {}) as JSONValue,
            });
            const result = toOpenCodeToolResult({
              output,
              toolName,
              onSuspended: () => {
                suspended = true;
              },
            });
            if (!suspended) {
              await enqueueLiveSteers();
            }
            return result;
          },
          executeMcpTool: async ({ toolCallId, tool, input }) => {
            const output = await this.context.executeMcpTool({
              toolCallId,
              toolName: tool.name,
              input: (input ?? {}) as JSONValue,
              execute: ({ abortSignal }) =>
                tool.execute({ input, abortSignal }),
            });
            const result = toOpenCodeToolResult({
              output,
              toolName: tool.name,
              onSuspended: () => {
                suspended = true;
              },
            });
            if (!suspended) {
              await enqueueLiveSteers();
            }
            return result;
          },
          executeBuiltinTool: async ({
            toolCallId,
            toolName,
            input,
            runNative,
          }) => {
            if (toolName === HARNESS_V2_QUESTIONS_TOOL_NAME) {
              const translatedInput = toHarnessQuestionsInput({
                nativeInput: input,
              });
              const output = await this.context.executeBuiltinTool({
                toolCallId,
                toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
                input: translatedInput ?? {},
              });
              if (output.type === 'suspended') {
                suspended = true;
                return {
                  ok: false,
                  message: 'This call waits for a client tool result.',
                };
              }
              if (output.type === 'result') {
                const result = toOpenCodeQuestionResult({
                  nativeInput: input,
                  output: output.value.raw as HarnessV2QuestionsToolOutput,
                });
                await enqueueLiveSteers();
                return result;
              }
              const result = toOpenCodeToolResult({
                output,
                toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
                onSuspended: () => {
                  suspended = true;
                },
              });
              if (!suspended) {
                await enqueueLiveSteers();
              }
              return result;
            }
            const rawInput = (input ?? {}) as JSONValue;
            let normalizedInput: JSONValue = rawInput;
            let normalizationError: string | undefined;
            try {
              const homeDir = inputHasTildePath(rawInput)
                ? await this.context.sandbox().then(({ session }) =>
                    resolveSandboxHomeDir({
                      sandbox: session,
                      abortSignal: turnAbortController.signal,
                    }),
                  )
                : undefined;
              normalizedInput = normalizeOpenCodeBuiltinInput({
                input: rawInput,
                workspaceDir,
                homeDir,
              });
            } catch (error) {
              normalizationError = getErrorMessage(error);
            }
            const pinnedReadPath =
              toolName === 'read' &&
              normalizedInput != null &&
              typeof normalizedInput === 'object' &&
              !Array.isArray(normalizedInput) &&
              typeof (normalizedInput as Record<string, unknown>).path ===
                'string' &&
              !(
                (normalizedInput as Record<string, unknown>).path as string
              ).startsWith('skill://')
                ? ((normalizedInput as Record<string, unknown>).path as string)
                : undefined;
            const output = await this.context.executeBuiltinTool({
              toolCallId,
              toolName,
              input: normalizedInput,
              execute: async ({ abortSignal }) => {
                if (normalizationError != null) {
                  return {
                    raw: { error: normalizationError } as JSONValue,
                    modelOutput: {
                      type: 'error-text',
                      value: normalizationError,
                    },
                    isError: true,
                  };
                }
                const nativeResult = await runNative({
                  abortSignal,
                  input: normalizedInput,
                  pinnedReadPath,
                });
                if (!nativeResult.ok) {
                  return {
                    raw: { error: nativeResult.message } as JSONValue,
                    modelOutput: {
                      type: 'error-text',
                      value: nativeResult.message,
                    },
                    isError: true,
                  };
                }
                const text =
                  nativeResult.content
                    ?.flatMap(part => (part.type === 'text' ? [part.text] : []))
                    .join('\n') ??
                  (typeof nativeResult.output === 'string'
                    ? nativeResult.output
                    : JSON.stringify(nativeResult.output ?? null));
                return {
                  raw: (nativeResult.output ?? text) as JSONValue,
                  modelOutput: {
                    type: 'text',
                    value: text,
                  },
                };
              },
            });
            const result = toOpenCodeToolResult({
              output,
              toolName,
              onSuspended: () => {
                suspended = true;
              },
            });
            if (!suspended) {
              await enqueueLiveSteers();
            }
            return result;
          },
        },
      });
      activeHost = host;

      let eventStepIndex = 0;
      let emittedWarningCount = 0;
      const emitStreamPart = (part: HarnessV2StreamPart) => {
        if (activeStep == null) return;
        if (host.warnings.length > emittedWarningCount) {
          const nextWarnings = host.warnings.slice(emittedWarningCount);
          emittedWarningCount = host.warnings.length;
          activeStep.effectContext.emit({
            type: 'stream-start',
            warnings: nextWarnings,
          });
        }
        activeStep.effectContext.emit(part);
      };

      const hostToolNameSet = new Set(settings.activeTools.map(t => t.name));
      const mcpToolNameSet = new Set(mcpTools.map(t => t.name));
      const toolNameByCallId = new Map<string, string>();

      const eventAbort = new AbortController();
      let executionDoneResolve: (() => void) | undefined;
      let eventStreamConnectedResolve: (() => void) | undefined;
      let turnFinishReason: HarnessV2FinishReason = {
        unified: 'stop',
        raw: undefined,
      };
      const eventStreamConnected = new Promise<void>(resolve => {
        eventStreamConnectedResolve = resolve;
      });
      const executionDone = new Promise<void>(resolve => {
        executionDoneResolve = resolve;
      });

      const eventLoop = (async () => {
        try {
          for await (const event of host.client.event.subscribe({
            signal: eventAbort.signal,
          })) {
            if (event.type === 'server.connected') {
              eventStreamConnectedResolve?.();
              continue;
            }
            const data = (event.data ?? {}) as Record<string, unknown>;
            if (data.sessionID !== host.openCodeSessionId) {
              continue;
            }
            const assistantId = String(data.assistantMessageID ?? '');
            const ordinal = String(data.ordinal ?? 0);
            const partId = `${assistantId}:${ordinal}`;

            switch (event.type) {
              case 'session.compaction.started':
                await drainActiveModelEffects(event.durable.seq);
                break;
              case 'session.step.started':
                await commitStepEffect();
                while (
                  pendingStepEffects.length > 0 &&
                  pendingStepEffects[0].afterSequence < event.durable.seq
                ) {
                  await commitStepEffect();
                  activeStep = pendingStepEffects.shift();
                }
                break;
              case 'session.text.started':
                emitStreamPart({ type: 'text-start', id: partId });
                break;
              case 'session.text.delta':
                if (typeof data.delta === 'string' && data.delta.length > 0) {
                  emitStreamPart({
                    type: 'text-delta',
                    id: partId,
                    delta: data.delta,
                  });
                }
                break;
              case 'session.text.ended':
                emitStreamPart({ type: 'text-end', id: partId });
                break;
              case 'session.reasoning.started':
                emitStreamPart({ type: 'reasoning-start', id: partId });
                break;
              case 'session.reasoning.delta':
                if (typeof data.delta === 'string' && data.delta.length > 0) {
                  emitStreamPart({
                    type: 'reasoning-delta',
                    id: partId,
                    delta: data.delta,
                  });
                }
                break;
              case 'session.reasoning.ended':
                emitStreamPart({ type: 'reasoning-end', id: partId });
                break;
              case 'session.tool.input.started': {
                const callId = String(data.id ?? '');
                const toolName = String(data.name ?? '');
                if (callId.length > 0 && toolName.length > 0) {
                  toolNameByCallId.set(callId, toolName);
                }
                if (
                  toolName === OPENCODE_NATIVE_QUESTION_TOOL_NAME &&
                  !hostToolNameSet.has(OPENCODE_NATIVE_QUESTION_TOOL_NAME) &&
                  !hostToolNameSet.has(HARNESS_V2_QUESTIONS_TOOL_NAME)
                ) {
                  break;
                }
                emitStreamPart({
                  type: 'tool-input-start',
                  id: callId,
                  toolName,
                  harnessExecuted: !hostToolNameSet.has(toolName),
                  dynamic: mcpToolNameSet.has(toolName),
                });
                break;
              }
              case 'session.tool.input.delta': {
                const callId = String(data.id ?? '');
                if (
                  toolNameByCallId.get(callId) ===
                    OPENCODE_NATIVE_QUESTION_TOOL_NAME &&
                  !hostToolNameSet.has(OPENCODE_NATIVE_QUESTION_TOOL_NAME) &&
                  !hostToolNameSet.has(HARNESS_V2_QUESTIONS_TOOL_NAME)
                ) {
                  break;
                }
                if (typeof data.delta === 'string' && data.delta.length > 0) {
                  emitStreamPart({
                    type: 'tool-input-delta',
                    id: callId,
                    delta: data.delta,
                  });
                }
                break;
              }
              case 'session.tool.input.ended': {
                const callId = String(data.id ?? '');
                if (
                  toolNameByCallId.get(callId) ===
                    OPENCODE_NATIVE_QUESTION_TOOL_NAME &&
                  !hostToolNameSet.has(OPENCODE_NATIVE_QUESTION_TOOL_NAME) &&
                  !hostToolNameSet.has(HARNESS_V2_QUESTIONS_TOOL_NAME)
                ) {
                  break;
                }
                emitStreamPart({
                  type: 'tool-input-end',
                  id: callId,
                });
                break;
              }
              case 'session.tool.called': {
                const callId = String(data.id ?? '');
                const toolName =
                  toolNameByCallId.get(callId) ?? String(data.name ?? '');
                if (
                  toolName === OPENCODE_NATIVE_QUESTION_TOOL_NAME &&
                  !hostToolNameSet.has(OPENCODE_NATIVE_QUESTION_TOOL_NAME) &&
                  !hostToolNameSet.has(HARNESS_V2_QUESTIONS_TOOL_NAME)
                ) {
                  let rawInput: unknown = data.input;
                  if (typeof rawInput === 'string') {
                    const parsed = await safeParseJSON({ text: rawInput });
                    rawInput = parsed.success ? parsed.value : {};
                  }
                  const translatedInput = toHarnessQuestionsInput({
                    nativeInput: rawInput,
                  });
                  emitStreamPart({
                    type: 'tool-call',
                    toolCallId: callId,
                    toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
                    input: JSON.stringify(translatedInput ?? {}),
                  });
                  break;
                }
                const inputJson =
                  typeof data.input === 'string'
                    ? data.input
                    : JSON.stringify(data.input ?? {});
                emitStreamPart({
                  type: 'tool-call',
                  toolCallId: callId,
                  toolName,
                  input: inputJson,
                  harnessExecuted: !hostToolNameSet.has(toolName),
                  dynamic: mcpToolNameSet.has(toolName),
                });
                break;
              }
              case 'session.step.ended': {
                const stepUsage = toHarnessUsage({
                  tokens: data.tokens as OpenCodeTokenUsage | undefined,
                });
                const stepFinishReason = toHarnessFinishReason({
                  finish:
                    typeof data.finish === 'string' ? data.finish : undefined,
                  rawFinish:
                    typeof data.rawFinish === 'string'
                      ? data.rawFinish
                      : undefined,
                });
                turnUsage = mergeHarnessV2Usage([turnUsage, stepUsage]);
                turnFinishReason = stepFinishReason;
                await commitStepEffect();
                await this.context.finishStep({
                  stepNumber: eventStepIndex,
                  finishReason: stepFinishReason,
                  usage: stepUsage,
                });
                eventStepIndex += 1;
                if (suspended) {
                  void host.client.session
                    .interrupt({ sessionID: host.openCodeSessionId })
                    .catch(() => {});
                }
                break;
              }
              case 'session.execution.succeeded':
                executionDoneResolve?.();
                return;
              case 'session.execution.failed': {
                const err = data.error as { message?: unknown } | undefined;
                if (!cancelled && !suspended && !this.halted) {
                  executionErrorMessage =
                    typeof err?.message === 'string'
                      ? err.message
                      : 'OpenCode execution failed.';
                }
                turnFinishReason = { unified: 'error', raw: undefined };
                executionDoneResolve?.();
                return;
              }
              case 'session.execution.interrupted':
                if (cancelled) {
                  turnFinishReason = { unified: 'cancelled', raw: undefined };
                }
                executionDoneResolve?.();
                return;
            }
          }
        } catch {
          eventStreamConnectedResolve?.();
          executionDoneResolve?.();
        }
      })();

      await eventStreamConnected;

      const mergedTextParts: string[] = [];
      const mergedFiles: OpenCodePromptFile[] = [];
      for (const prompt of prompts) {
        const formatted = formatOpenCodePrompt({ message: prompt.message });
        if (formatted.text.length > 0) {
          mergedTextParts.push(formatted.text);
        }
        mergedFiles.push(...formatted.files);
      }

      await host.client.session.prompt({
        sessionID: host.openCodeSessionId,
        id: toOpenCodeMessageId({ submissionId: promptIds.at(-1) }),
        text: mergedTextParts.join('\n\n'),
        files: mergedFiles.length > 0 ? mergedFiles : undefined,
        delivery: 'queue',
      });

      await executionDone;
      eventAbort.abort();
      await eventLoop;

      await stopModelEffects();

      if (this.halted && !cancelled) {
        return undefined;
      }
      if (suspended && !cancelled) {
        return undefined;
      }

      const finalFinishReason: HarnessV2FinishReason = cancelled
        ? { unified: 'cancelled', raw: undefined }
        : turnFinishReason;

      const snapshot = await host.captureCheckpoint();
      const checkpointValue: OpenCodeCheckpointValue = {
        ...snapshot,
        finishReason: finalFinishReason,
        totalUsage: turnUsage,
      };

      await this.context.effect<OpenCodeCheckpointValue>({
        key: `checkpoint:${turnIndex}`,
        name: 'checkpoint',
        replay: 'safe',
        input: { turnIndex },
        fn: async () => checkpointValue,
      });

      await this.context.finishTurn({
        finishReason: finalFinishReason,
        totalUsage: turnUsage,
        ...(executionErrorMessage != null &&
          !modelEffectFailed && {
            error: { message: executionErrorMessage },
          }),
      });

      return checkpointValue;
    } finally {
      unsubscribeLog();
      this.context.stopAbortSignal.removeEventListener('abort', onStopAbort);
      await stopModelEffects();
      await mcpRuntime?.close().catch(() => {});
      await activeHost?.dispose().catch(() => {});
    }
  }
}

/**
 * Scans a buffered SSE response body for an `{ type: 'error' }` event and
 * returns its message if present.
 */
async function extractOpenCodeSseError(options: {
  body: string;
}): Promise<string | undefined> {
  for (const rawLine of options.body.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (payload.length === 0 || payload === '[DONE]') continue;
    const parsed = await safeParseJSON({ text: payload });
    if (
      !parsed.success ||
      parsed.value == null ||
      typeof parsed.value !== 'object'
    ) {
      continue;
    }
    const record = parsed.value as { type?: unknown; error?: unknown };
    if (record.type === 'error') {
      return getErrorMessage(record.error);
    }
  }
  return undefined;
}
