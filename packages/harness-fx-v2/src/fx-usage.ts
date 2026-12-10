import {
  createEmptyHarnessV2Usage,
  type HarnessV2FinishReason,
  type HarnessV2Usage,
} from '@ai-sdk/harness';
import type { JSONObject } from '@ai-sdk/provider';

/**
 * Finish reason and usage of one step, i.e. of one model response.
 */
export type FxStepSummary = {
  /**
   * Reason the model response finished.
   */
  finishReason: HarnessV2FinishReason;

  /**
   * Usage of the model response.
   */
  usage: HarnessV2Usage;
};

/**
 * Returns a value as a plain object, or `undefined`.
 */
function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Returns a value as a number, or `undefined`.
 */
function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

const UNIFIED_FINISH_REASONS = new Set<HarnessV2FinishReason['unified']>([
  'stop',
  'length',
  'content-filter',
  'tool-calls',
  'error',
  'interrupted',
  'other',
]);

/**
 * Converts the `usage` object of an AI Gateway `finish` stream part into
 * `HarnessV2Usage`. Missing token counts stay `undefined`.
 */
export function toHarnessUsage(options: {
  /**
   * Raw usage object from the response's `finish` stream part.
   */
  usage: unknown;
}): HarnessV2Usage {
  const usage = asObject(options.usage);
  const inputTokens = asObject(usage?.inputTokens);
  const outputTokens = asObject(usage?.outputTokens);
  const raw = asObject(usage?.raw);
  const result: HarnessV2Usage = {
    inputTokens: {
      total: asNumber(inputTokens?.total),
      noCache: asNumber(inputTokens?.noCache),
      cacheRead: asNumber(inputTokens?.cacheRead),
      cacheWrite: asNumber(inputTokens?.cacheWrite),
    },
    outputTokens: {
      total: asNumber(outputTokens?.total),
      text: asNumber(outputTokens?.text),
      reasoning: asNumber(outputTokens?.reasoning),
    },
  };
  if (raw != null) result.raw = raw as JSONObject;
  return result;
}

/**
 * Converts the `finishReason` object of an AI Gateway `finish` stream part
 * into `HarnessV2FinishReason`, mapping unrecognized values to `other`.
 */
export function toFxStepFinishReason(options: {
  /**
   * Raw finish reason object from the response's `finish` stream part.
   */
  finishReason: unknown;
}): HarnessV2FinishReason {
  const finishReason = asObject(options.finishReason);
  const unified = finishReason?.unified;
  return {
    unified:
      typeof unified === 'string' &&
      UNIFIED_FINISH_REASONS.has(unified as HarnessV2FinishReason['unified'])
        ? (unified as HarnessV2FinishReason['unified'])
        : 'other',
    raw: typeof finishReason?.raw === 'string' ? finishReason.raw : undefined,
  };
}

/**
 * Returns the summary of a step whose model call failed.
 */
export function createErrorStepSummary(): FxStepSummary {
  return {
    finishReason: { unified: 'error', raw: undefined },
    usage: createEmptyHarnessV2Usage(),
  };
}

/**
 * Maps how libfx ended a turn to the turn's finish reason.
 *
 * A turn whose last model call failed finishes with `error`. Otherwise a
 * turn libfx ended normally (`end_turn`) finishes with its last step's
 * reason, and the other stop reasons map to `length`, `content-filter`,
 * `other` and `interrupted`, keeping libfx's stop reason as the raw reason.
 */
export function toHarnessFinishReason(options: {
  /**
   * libfx's stop reason of the turn.
   */
  stopReason: string;

  /**
   * Summary of the turn's last step, if it had any.
   */
  lastStep?: FxStepSummary;
}): HarnessV2FinishReason {
  const { stopReason, lastStep } = options;
  if (lastStep?.finishReason.unified === 'error') return lastStep.finishReason;
  switch (stopReason) {
    case 'end_turn':
      return lastStep?.finishReason ?? { unified: 'other', raw: stopReason };
    case 'max_output_tokens':
      return { unified: 'length', raw: stopReason };
    case 'refused':
      return { unified: 'content-filter', raw: stopReason };
    case 'cancelled':
      return { unified: 'interrupted', raw: stopReason };
    default:
      return { unified: 'other', raw: stopReason };
  }
}
