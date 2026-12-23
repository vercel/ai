import type { SerializableValue } from '@ai-sdk/provider';
import {
  cloneSerializableValue,
  generateId,
  type Experimental_SandboxSession as SandboxSession,
} from '@ai-sdk/provider-utils';
import { getRootSandboxSession } from '../../../utils/sandbox-home-dir';
import { joinSandboxPath, normalizeSandboxRootPath } from './sandbox-path';
import type {
  HarnessV2DriveContext,
  HarnessV2ExecuteMcpToolFunction,
} from '../../../v2/harness-v2-drive-context';
import type {
  HarnessV2Log,
  HarnessV2LogEffectAttempt,
  HarnessV2LogEvent,
  HarnessV2LogSubmissionEvent,
  HarnessV2LogTurn,
} from '../../../v2/harness-v2-log';
import type { HarnessV2NetworkSandboxSession } from '../../../v2/harness-v2-network-sandbox-session';
import type { HarnessV2Store } from '../../../v2/harness-v2-store';
import type { HarnessV2TrustPolicy } from '../../../v2/harness-v2-trust-policy';
import type { HarnessAgentEffectFunction } from './create-effect-function';
import type {
  HarnessAgentExecuteBuiltinToolFunction,
  HarnessAgentExecuteHostToolFunction,
} from './create-execute-tool-functions';
import type {
  HarnessAgentFinishStepFunction,
  HarnessAgentFinishTurnFunction,
} from './create-finish-functions';
import type { HarnessAgentGateBuiltinToolFunction } from './create-gate-builtin-tool-function';
import type {
  HarnessAgentLog,
  HarnessAgentLogEffectAttempt,
  HarnessAgentLogSubmissionEvent,
  HarnessAgentLogTurn,
} from './create-log';
import type { HarnessAgentStreamWriter } from './create-stream-writer';

/**
 * Engine-written event types of `HarnessV2LogEvent`: every named type except
 * the adapter's own `harness:` namespace. The adapter-facing log's `onAppend()`
 * allowlists these, so engine-internal events of `HarnessAgentLogEvent` never
 * fire it, including ones added later. Adding a named type to
 * `HarnessV2LogEvent` requires updating this table.
 */
const engineEventTypes = {
  submission: true,
  'effect-start': true,
  'effect-end': true,
  'finish-turn': true,
} satisfies Record<
  Exclude<HarnessV2LogEvent['type'], `harness:${string}`>,
  true
>;

/**
 * Engine-written event types of `HarnessV2LogEvent`, as a listener allowlist.
 */
const engineEventTypeList = Object.keys(
  engineEventTypes,
) as (keyof typeof engineEventTypes)[];

/**
 * Returns whether an event type belongs to the adapter's `harness:` namespace.
 */
function isHarnessEventType(type: string): type is `harness:${string}` {
  return type.startsWith('harness:');
}

/**
 * Returns an independent copy of a log value, so the adapter cannot modify
 * the engine log's own objects.
 */
function clone<T>(value: T): T {
  return cloneSerializableValue({ value: value as SerializableValue }) as T;
}

/**
 * Narrows submissions to those the adapter handles. Approval responses are
 * consumed by the engine and must not appear in adapter-facing lookups or
 * trigger their append listeners.
 */
function isAdapterSubmission(
  submission: HarnessAgentLogSubmissionEvent,
): submission is HarnessV2LogSubmissionEvent {
  return (
    submission.data.type !== 'tool-approval-response' &&
    submission.data.type !== 'tool-result'
  );
}

/**
 * Maps an engine submission to its adapter-facing shape, stripping
 * engine-only fields such as `callInput`.
 */
function toAdapterSubmission(
  submission: HarnessAgentLogSubmissionEvent,
): HarnessV2LogSubmissionEvent {
  if (submission.data.type === 'prompt' && 'callInput' in submission.data) {
    const { callInput: _callInput, ...adapterData } = submission.data;
    return clone({
      ...submission,
      data: adapterData,
    }) as HarnessV2LogSubmissionEvent;
  }
  return clone(submission) as HarnessV2LogSubmissionEvent;
}

/**
 * Maps an engine effect attempt to its adapter-facing shape, without the
 * engine-only progress.
 */
function toEffectAttempt(
  attempt: HarnessAgentLogEffectAttempt,
): HarnessV2LogEffectAttempt {
  return attempt.end == null
    ? { start: clone(attempt.start) }
    : { start: clone(attempt.start), end: clone(attempt.end) };
}

/**
 * Maps an engine turn to its adapter-facing shape, without the engine-only
 * turn start and steps.
 */
function toTurn(turn: HarnessAgentLogTurn): HarnessV2LogTurn {
  const submissions = turn.submissions
    .filter(isAdapterSubmission)
    .map(toAdapterSubmission);
  return turn.finish == null
    ? { submissions }
    : { submissions, finish: clone(turn.finish) };
}

/**
 * Narrows the engine log to the adapter-facing `HarnessV2Log` of one drive.
 *
 * - The lookups delegate to the engine log's lookups and return copies in
 *   the adapter-facing shapes, leaving out what only the engine sees (effect
 *   progress, turn starts and steps).
 * - `append()` accepts only `harness:` events and assigns a generated ID when
 *   none is given, so such an event is always written. Once the drive is
 *   aborted it rejects with the abort reason without writing.
 * - `onAppend()` fires only for the engine-written `HarnessV2LogEvent` types.
 *   An adapter can only append `harness:` events, so these are exactly the
 *   events the adapter did not append itself; engine-internal events never
 *   fire it. Listeners are unsubscribed when the drive is aborted, and
 *   registering after that registers nothing.
 */
function adaptHarnessV2Log(options: {
  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * Abort signal of the drive that owns the returned log.
   */
  abortSignal: AbortSignal;
}): HarnessV2Log {
  const { log, abortSignal } = options;

  return {
    async append(event) {
      if (typeof event.type !== 'string' || !isHarnessEventType(event.type)) {
        throw new Error(
          `HarnessV2Log: only \`harness:\` events can be appended, received \`${String(event.type)}\`.`,
        );
      }
      if (abortSignal.aborted) throw abortSignal.reason;
      return log.append({
        type: event.type,
        data: event.data,
        id: event.id ?? generateId(),
      });
    },

    onAppend(listener) {
      if (abortSignal.aborted) return () => {};
      const unsubscribe = log.onAppend({
        listener: event => {
          if (event.type === 'submission' && !isAdapterSubmission(event)) {
            return;
          }
          listener();
        },
        config: { types: engineEventTypeList },
      });
      const release = () => {
        abortSignal.removeEventListener('abort', release);
        unsubscribe();
      };
      abortSignal.addEventListener('abort', release, { once: true });
      return release;
    },

    getSubmissions() {
      return log
        .getSubmissions()
        .filter(isAdapterSubmission)
        .map(toAdapterSubmission);
    },

    getUndeliveredSubmissions() {
      return log
        .getUndeliveredSubmissions()
        .filter(isAdapterSubmission)
        .map(toAdapterSubmission);
    },

    getEffect({ key }) {
      const attempt = log.getEffect({ key });
      return attempt == null ? undefined : toEffectAttempt(attempt);
    },

    getEffects(effectsOptions) {
      return log
        .getEffects({ keyPrefix: effectsOptions?.keyPrefix })
        .map(toEffectAttempt);
    },

    getLatestTurn() {
      const turn = log.getLatestTurn();
      return turn == null ? undefined : toTurn(turn);
    },

    getCurrentTurn() {
      const turn = log.getCurrentTurn();
      return turn == null ? undefined : toTurn(turn);
    },

    getTurns() {
      return log.getTurns().map(toTurn);
    },

    getAdapterEvents(eventsOptions) {
      return log.getAdapterEvents({ type: eventsOptions?.type }).map(clone);
    },
  };
}

/**
 * Assembles the `HarnessV2DriveContext` passed to the harness adapter's
 * `drive()` from the engine pieces created for one drive.
 *
 * The effect, finish, host tool and built-in tool gate functions and both
 * signals are passed through unchanged. `unsafeEmit()` writes an untagged part
 * through the writer, which drops it once the drive is aborted. The log is
 * narrowed to `HarnessV2Log` (see `adaptHarnessV2Log`).
 *
 * `sandbox()` lazily resolves the session's sandbox session and work directory
 * once per drive and returns the same result to every call. A failed
 * resolution is not cached, so a later call tries again. The work directory is
 * created if it does not exist (see `resolveSessionWorkDir`).
 */
export function createDriveContext(options: {
  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * Adapter-scoped durable key-value store for this drive.
   */
  store: HarnessV2Store;

  /**
   * Lazy per-drive authentication resolver.
   */
  authentication: HarnessV2DriveContext['authentication'];

  /**
   * Effect function of the drive.
   */
  effect: HarnessAgentEffectFunction;

  /**
   * Writer for the session's stream, owned by the drive.
   */
  writer: HarnessAgentStreamWriter;

  /**
   * Step finish function of the drive.
   */
  finishStep: HarnessAgentFinishStepFunction;

  /**
   * Turn finish function of the drive.
   */
  finishTurn: HarnessAgentFinishTurnFunction;

  /**
   * Host tool execution function of the drive.
   */
  executeHostTool: HarnessAgentExecuteHostToolFunction;

  /**
   * Built-in tool execution function of the drive, for built-in tools the
   * adapter implements itself.
   */
  executeBuiltinTool: HarnessAgentExecuteBuiltinToolFunction;

  executeMcpTool: HarnessV2ExecuteMcpToolFunction;

  /**
   * Built-in tool gate function of the drive.
   */
  gateBuiltinTool: HarnessAgentGateBuiltinToolFunction;

  /**
   * Per-drive sandbox resolver that returns the session's scoped sandbox
   * session and working directory.
   */
  sandbox: HarnessV2DriveContext['sandbox'];

  /**
   * Normalized work-directory trust policy for this drive.
   */
  trustPolicy: HarnessV2TrustPolicy;

  /**
   * Whether the session's built-in tool approval policy approves all built-in
   * tools unconditionally.
   */
  allowUngatedBuiltinTools: boolean;

  /**
   * Normalized additional HTTP headers for model requests, if configured.
   */
  headers?: Readonly<Record<string, string>>;

  /**
   * Aborts when the drive must stop at once.
   */
  stopAbortSignal: AbortSignal;

  /**
   * Aborts when the drive should stop at the next safe point.
   */
  yieldAbortSignal: AbortSignal;
}): HarnessV2DriveContext {
  const {
    log,
    store,
    authentication,
    effect,
    writer,
    finishStep,
    finishTurn,
    executeHostTool,
    executeBuiltinTool,
    executeMcpTool,
    gateBuiltinTool,
    sandbox,
    trustPolicy,
    allowUngatedBuiltinTools,
    headers,
    stopAbortSignal,
    yieldAbortSignal,
  } = options;

  return {
    log: adaptHarnessV2Log({ log, abortSignal: stopAbortSignal }),
    store,
    authentication,
    effect,
    executeHostTool,
    executeBuiltinTool,
    executeMcpTool,
    gateBuiltinTool,
    sandbox,
    trustPolicy,
    allowUngatedBuiltinTools,
    ...(headers != null && { headers }),
    finishStep,
    finishTurn,
    unsafeEmit: part => writer.unsafeEmit(part),
    stopAbortSignal,
    yieldAbortSignal,
  };
}

const createdWorkDirsBySession = new WeakMap<SandboxSession, Set<string>>();

/**
 * Resolves a session's absolute work directory in its sandbox and ensures it
 * exists.
 *
 * The base is the sandbox's default working directory: the session's
 * `defaultWorkingDirectory` when it has one, otherwise the output of `pwd` in
 * the sandbox. The work directory is the configured `workDir` relative to that
 * base, or `<harnessId>-<sessionId>` (each part URI-encoded as one path
 * segment) when none is configured, so sessions sharing a sandbox stay apart.
 * The directory is created with `mkdir -p`, so resolving it again is safe.
 * Rejects if `pwd` or `mkdir` fails or `pwd` reports a relative path.
 */
export async function resolveSessionWorkDir(options: {
  /**
   * Sandbox session the work directory belongs to.
   */
  sandboxSession: SandboxSession | HarnessV2NetworkSandboxSession;

  /**
   * Identifier of the harness adapter, part of the default work directory.
   */
  harnessId: string;

  /**
   * Identifier of the agent session, part of the default work directory.
   */
  sessionId: string;

  /**
   * Normalized work directory relative to the sandbox's default working
   * directory, if configured.
   */
  workDir?: string;

  /**
   * Aborts the sandbox commands.
   */
  abortSignal: AbortSignal;
}): Promise<string> {
  const { sandboxSession, harnessId, sessionId, workDir, abortSignal } =
    options;
  const base = await resolveDefaultWorkingDirectory({
    sandboxSession,
    abortSignal,
  });
  const sessionWorkDir = joinSandboxPath({
    base,
    paths: [
      workDir ??
        `${encodePathSegment({ value: harnessId })}-${encodePathSegment({ value: sessionId })}`,
    ],
  });

  const cacheKey = getRootSandboxSession(sandboxSession);
  if (createdWorkDirsBySession.get(cacheKey)?.has(sessionWorkDir)) {
    return sessionWorkDir;
  }

  const result = await sandboxSession.run({
    command: 'mkdir -p "$WORK_DIR"',
    env: { WORK_DIR: sessionWorkDir },
    abortSignal,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to create sandbox work directory ${sessionWorkDir} (exit ${result.exitCode}): ${result.stderr || result.stdout}`,
    );
  }
  let created = createdWorkDirsBySession.get(cacheKey);
  if (created == null) {
    created = new Set();
    createdWorkDirsBySession.set(cacheKey, created);
  }
  created.add(sessionWorkDir);
  return sessionWorkDir;
}

/**
 * Returns the sandbox's default working directory without a trailing slash.
 */
async function resolveDefaultWorkingDirectory(options: {
  /**
   * Sandbox session to inspect.
   */
  sandboxSession: SandboxSession | HarnessV2NetworkSandboxSession;

  /**
   * Aborts the `pwd` command.
   */
  abortSignal: AbortSignal;
}): Promise<string> {
  const { sandboxSession, abortSignal } = options;
  if ('defaultWorkingDirectory' in sandboxSession) {
    return sandboxSession.defaultWorkingDirectory;
  }

  const result = await sandboxSession.run({ command: 'pwd', abortSignal });
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to resolve sandbox default working directory (exit ${result.exitCode}): ${result.stderr || result.stdout}`,
    );
  }
  const rawCwd = result.stdout.trim();
  const cwd = normalizeSandboxRootPath(rawCwd);
  if (cwd == null) {
    throw new Error(
      `Failed to resolve sandbox default working directory: expected an absolute path, got ${JSON.stringify(rawCwd)}.`,
    );
  }
  return cwd;
}

/**
 * Encodes a value as exactly one path segment that cannot be empty or refer
 * to the current or parent directory.
 */
function encodePathSegment(options: {
  /**
   * Value to encode.
   */
  value: string;
}): string {
  const encoded = encodeURIComponent(options.value);
  if (encoded === '') return '%';
  if (encoded === '.') return '%2E';
  if (encoded === '..') return '%2E%2E';
  return encoded;
}
