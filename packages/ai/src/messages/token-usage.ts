import type { ModelMessage } from '@ai-sdk/provider-utils';
import type { LanguageModelUsage } from '../types/usage';

const DEFAULT_IMAGE_TOKENS = 1_000;
const DEFAULT_FILE_TOKENS = 500;
const MIN_CALIBRATION_RATIO = 0.25;
const MAX_CALIBRATION_RATIO = 4;
const MIN_DELTA_RAW_TOKENS = 50;

const textEncoder = new TextEncoder();

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeForSizing(
  value: unknown,
  mediaCounter: { tokens: number },
): unknown {
  if (value == null || typeof value !== 'object') {
    return value;
  }

  if (value instanceof URL) {
    return value.href;
  }

  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return { type: 'binary', byteLength: value.byteLength };
  }

  if (Array.isArray(value)) {
    return value.map(item => sanitizeForSizing(item, mediaCounter));
  }

  const record = value as Record<string, unknown>;

  if (record.type === 'custom' && isRecord(record.providerOptions)) {
    const cleanedProviderOptions: Record<string, unknown> = {};
    for (const [provider, options] of Object.entries(record.providerOptions)) {
      if (isRecord(options)) {
        const { encryptedContent: _ignored, ...rest } = options;
        cleanedProviderOptions[provider] = sanitizeForSizing(
          rest,
          mediaCounter,
        );
      } else {
        cleanedProviderOptions[provider] = options;
      }
    }
    return {
      ...record,
      providerOptions: cleanedProviderOptions,
    };
  }

  if (record.type === 'image') {
    mediaCounter.tokens += DEFAULT_IMAGE_TOKENS;
    return { type: 'image', mediaType: record.mediaType };
  }

  if (record.type === 'file' || record.type === 'reasoning-file') {
    const mediaType =
      typeof record.mediaType === 'string' ? record.mediaType : '';
    mediaCounter.tokens += mediaType.startsWith('image/')
      ? DEFAULT_IMAGE_TOKENS
      : DEFAULT_FILE_TOKENS;
    return {
      type: record.type,
      mediaType: record.mediaType,
      filename: record.filename,
    };
  }

  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(record)) {
    if (child !== undefined) {
      out[key] = sanitizeForSizing(child, mediaCounter);
    }
  }
  return out;
}

function defaultEstimateTokens(messages: readonly ModelMessage[]): number {
  if (messages.length === 0) {
    return 0;
  }

  const mediaCounter = { tokens: 0 };
  const sanitized = messages.map(m =>
    sanitizeForSizing(
      { role: m.role, content: m.content, providerOptions: m.providerOptions },
      mediaCounter,
    ),
  );
  const serialized = JSON.stringify(sanitized);
  const bytes = textEncoder.encode(serialized).byteLength;
  return Math.ceil(bytes / 4) + mediaCounter.tokens;
}

function fingerprintMessage(message: ModelMessage): string {
  const mediaCounter = { tokens: 0 };
  return JSON.stringify(
    sanitizeForSizing(
      {
        role: message.role,
        content: message.content,
        providerOptions: message.providerOptions,
      },
      mediaCounter,
    ),
  );
}

/**
 * Actual provider-reported token consumption for a single model request.
 */
export interface TokenUsageRecord {
  /** Number of messages sent in the request, if known. */
  messageCount: number | undefined;
  /** Provider-reported input tokens (includes instructions, tools, and messages). */
  inputTokens: number;
  /** Provider-reported output tokens. */
  outputTokens: number;
  /** Total tokens (`inputTokens + outputTokens`). */
  totalTokens: number;
  /** Cached input tokens read, when reported by the provider. */
  cachedInputTokens?: number;
}

/**
 * Input token measurement for a candidate next request.
 */
export interface TokenMeasurement {
  /**
   * Expected input tokens for the next request with the given `messages`
   * (including fixed overhead such as instructions and tool definitions).
   */
  inputTokens: number;
  /**
   * Learned fixed overhead outside `messages` (instructions, tool schemas, etc.).
   */
  fixedTokens: number;
  /**
   * Measured calibration ratio (`actualDelta / estimatedDelta`), defaulting to `1`
   * until calibrated by provider usage.
   */
  calibrationRatio: number;
  /**
   * - `'provider'`: exact match against the last recorded provider request.
   * - `'calibrated'`: anchored to recorded provider usage (exact prefix + calibrated delta,
   *   or learned fixed overhead + calibrated rewrite).
   * - `'estimated'`: before any provider response has been recorded.
   */
  source: 'provider' | 'calibrated' | 'estimated';
}

/**
 * Serializable snapshot of a `TokenUsage` tracker so usage history and
 * calibration state can persist across turns or durable workflows.
 */
export interface TokenUsageSnapshot {
  version: 1;
  records: TokenUsageRecord[];
  fixedTokens: number;
  calibrationRatio: number;
  calibratedByDelta: boolean;
  lastInputTokens?: number;
  lastRawTokens?: number;
  lastMessageKeys?: string[];
}

/**
 * Options for `tokenUsage()`.
 */
export interface TokenUsageOptions {
  /**
   * Optional custom base estimator used before provider usage is recorded and
   * for unmeasured message deltas. Defaults to a lightweight UTF-8 byte + media
   * estimator.
   */
  estimate?: (messages: readonly ModelMessage[]) => number;

  /**
   * Optional snapshot previously produced by `toJSON()` to resume tracking
   * across requests or durable sessions.
   */
  snapshot?: TokenUsageSnapshot;
}

/**
 * Composable per-request token usage tracker and provider-calibrated context
 * measurer.
 */
export interface TokenUsage {
  /**
   * Records actual provider-reported usage for a completed request.
   *
   * When `messages` is omitted, pairs with the messages captured by the most
   * recent `onStepStart` call (if any).
   */
  record(entry: {
    messages?: readonly ModelMessage[];
    usage: LanguageModelUsage;
  }): TokenUsageRecord;

  /**
   * Measures expected input tokens for a full next request given `messages`.
   */
  measure(messages: readonly ModelMessage[]): TokenMeasurement;

  /**
   * Counts tokens for any message slice using the tracker's calibrated ratio.
   * Bound so it can be passed directly as `splitMessages({ countTokens: usage.countTokens })`.
   */
  countTokens: (messages: readonly ModelMessage[]) => number;

  /**
   * Bound callback assignable directly to `onStepStart` on `generateText`,
   * `streamText`, or `ToolLoopAgent`.
   */
  onStepStart: (event: { readonly messages: readonly ModelMessage[] }) => void;

  /**
   * Bound callback assignable directly to `onStepEnd` on `generateText`,
   * `streamText`, or `ToolLoopAgent`.
   */
  onStepEnd: (event: { readonly usage: LanguageModelUsage }) => void;

  /**
   * All recorded per-request usage entries, in chronological order.
   */
  readonly records: readonly TokenUsageRecord[];

  /**
   * Cumulative tokens consumed across all recorded requests.
   */
  readonly totals: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly totalTokens: number;
  };

  /**
   * Returns a JSON-serializable snapshot of all recorded usage and calibration state.
   */
  toJSON(): TokenUsageSnapshot;
}

/**
 * Creates a composable token usage tracker that records actual per-request
 * input/output token consumption from provider responses and calibrates
 * next-request and message-slice token measurements against real usage.
 */
export function tokenUsage(options: TokenUsageOptions = {}): TokenUsage {
  const baseEstimate = options.estimate ?? defaultEstimateTokens;
  const initial = options.snapshot;

  const records: TokenUsageRecord[] = initial
    ? initial.records.map(record => ({ ...record }))
    : [];

  let fixedTokens = initial?.fixedTokens ?? 0;
  let calibrationRatio = initial?.calibrationRatio ?? 1;
  let calibratedByDelta = initial?.calibratedByDelta ?? false;
  let lastInputTokens: number | undefined = initial?.lastInputTokens;
  let lastRawTokens: number | undefined = initial?.lastRawTokens;
  let lastMessageKeys: string[] | undefined = initial?.lastMessageKeys
    ? [...initial.lastMessageKeys]
    : undefined;
  let capturedMessages: readonly ModelMessage[] | undefined;

  const countTokens = (messages: readonly ModelMessage[]): number => {
    if (messages.length === 0) {
      return 0;
    }
    return Math.ceil(baseEstimate(messages) * calibrationRatio);
  };

  const record = ({
    messages,
    usage,
  }: {
    messages?: readonly ModelMessage[];
    usage: LanguageModelUsage;
  }): TokenUsageRecord => {
    const resolvedMessages = messages ?? capturedMessages;
    capturedMessages = undefined;

    const inputTokens = usage.inputTokens ?? 0;
    const outputTokens = usage.outputTokens ?? 0;
    const totalTokens = usage.totalTokens ?? inputTokens + outputTokens;
    const cachedInputTokens = usage.inputTokenDetails?.cacheReadTokens;

    const entry: TokenUsageRecord = {
      messageCount: resolvedMessages?.length,
      inputTokens,
      outputTokens,
      totalTokens,
      ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
    };
    records.push(entry);

    if (resolvedMessages !== undefined && inputTokens > 0) {
      const rawTokens = baseEstimate(resolvedMessages);
      const keys = resolvedMessages.map(fingerprintMessage);

      if (lastRawTokens !== undefined && lastInputTokens !== undefined) {
        const deltaRaw = rawTokens - lastRawTokens;
        const deltaActual = inputTokens - lastInputTokens;

        if (deltaRaw >= MIN_DELTA_RAW_TOKENS && deltaActual > 0) {
          const observedRatio = clamp(
            deltaActual / deltaRaw,
            MIN_CALIBRATION_RATIO,
            MAX_CALIBRATION_RATIO,
          );
          calibrationRatio = calibratedByDelta
            ? 0.5 * calibrationRatio + 0.5 * observedRatio
            : observedRatio;
          calibratedByDelta = true;
        }
      }

      if (
        !calibratedByDelta &&
        rawTokens > 0 &&
        inputTokens < rawTokens * calibrationRatio
      ) {
        calibrationRatio = clamp(
          inputTokens / rawTokens,
          MIN_CALIBRATION_RATIO,
          MAX_CALIBRATION_RATIO,
        );
      }

      fixedTokens = Math.max(
        0,
        Math.round(inputTokens - rawTokens * calibrationRatio),
      );
      lastInputTokens = inputTokens;
      lastRawTokens = rawTokens;
      lastMessageKeys = keys;
    }

    return entry;
  };

  const measure = (messages: readonly ModelMessage[]): TokenMeasurement => {
    if (lastMessageKeys !== undefined && lastInputTokens !== undefined) {
      const keys = messages.map(fingerprintMessage);

      const isPrefix =
        keys.length >= lastMessageKeys.length &&
        lastMessageKeys.every((key, idx) => keys[idx] === key);

      if (isPrefix) {
        if (keys.length === lastMessageKeys.length) {
          return {
            inputTokens: lastInputTokens,
            fixedTokens,
            calibrationRatio,
            source: 'provider',
          };
        }

        const appended = messages.slice(lastMessageKeys.length);
        return {
          inputTokens: lastInputTokens + countTokens(appended),
          fixedTokens,
          calibrationRatio,
          source: 'calibrated',
        };
      }

      return {
        inputTokens: fixedTokens + countTokens(messages),
        fixedTokens,
        calibrationRatio,
        source: 'calibrated',
      };
    }

    return {
      inputTokens: fixedTokens + countTokens(messages),
      fixedTokens,
      calibrationRatio,
      source: 'estimated',
    };
  };

  const onStepStart = (event: {
    readonly messages: readonly ModelMessage[];
  }): void => {
    capturedMessages = event.messages;
  };

  const onStepEnd = (event: { readonly usage: LanguageModelUsage }): void => {
    record({ usage: event.usage });
  };

  const toJSON = (): TokenUsageSnapshot => ({
    version: 1,
    records: records.map(r => ({ ...r })),
    fixedTokens,
    calibrationRatio,
    calibratedByDelta,
    ...(lastInputTokens !== undefined ? { lastInputTokens } : {}),
    ...(lastRawTokens !== undefined ? { lastRawTokens } : {}),
    ...(lastMessageKeys !== undefined
      ? { lastMessageKeys: [...lastMessageKeys] }
      : {}),
  });

  return {
    record,
    measure,
    countTokens,
    onStepStart,
    onStepEnd,
    get records(): readonly TokenUsageRecord[] {
      return records;
    },
    get totals() {
      let inputTokens = 0;
      let outputTokens = 0;
      let totalTokens = 0;
      for (const r of records) {
        inputTokens += r.inputTokens;
        outputTokens += r.outputTokens;
        totalTokens += r.totalTokens;
      }
      return { inputTokens, outputTokens, totalTokens };
    },
    toJSON,
  };
}
