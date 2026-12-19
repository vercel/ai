import type { HarnessV2CallWarning } from '../../v2/harness-v2-stream-part';
import type { HarnessV2Reasoning } from '../../v2/harness-v2-turn-settings';

export type HarnessReasoningLevel = Exclude<
  HarnessV2Reasoning,
  'none' | 'provider-default'
>;

/**
 * Reasoning levels in ascending order.
 */
const REASONING_LEVELS: readonly HarnessReasoningLevel[] = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

export function isCustomReasoning(
  reasoning: HarnessV2Reasoning | undefined,
): reasoning is HarnessReasoningLevel | 'none' {
  return reasoning !== undefined && reasoning !== 'provider-default';
}

/**
 * Maps a top-level `HarnessV2Reasoning` value to a harness-specific effort
 * string, mirroring AI SDK's `mapReasoningToProviderEffort`.
 *
 * `undefined` and `'provider-default'` return `undefined` so the harness
 * inherits its own default reasoning behavior. Other values are mapped with
 * `effortMap`.
 *
 * `effortMap` should only contain the levels that the harness (and selected
 * model, when known) supports. An unsupported value maps to the next lower
 * supported level, or the next higher one if there is no lower level. `'none'`
 * is never used as a fallback, so an unsupported `'none'` maps to the lowest
 * supported level.
 *
 * Pushes a `compatibility` warning if the requested level was adapted to a
 * different level, or an `unsupported-setting` warning if `effortMap` is empty.
 */
export function mapReasoningToHarnessEffort<T extends string>({
  reasoning,
  effortMap,
  warnings,
}: {
  reasoning: HarnessV2Reasoning | undefined;
  effortMap: Partial<Record<HarnessReasoningLevel | 'none', T>>;
  warnings?: HarnessV2CallWarning[];
}): T | undefined {
  if (!isCustomReasoning(reasoning)) {
    return undefined;
  }

  /*
   * indexOf is -1 for 'none', so every level in REASONING_LEVELS becomes a
   * higher fallback candidate when 'none' is not present in effortMap.
   */
  const index = REASONING_LEVELS.indexOf(reasoning as HarnessReasoningLevel);
  const level = [
    reasoning,
    ...REASONING_LEVELS.slice(0, Math.max(index, 0)).reverse(),
    ...REASONING_LEVELS.slice(index + 1),
  ].find(candidate => effortMap[candidate] != null);

  if (level == null) {
    warnings?.push({
      type: 'unsupported-setting',
      setting: 'reasoning',
      details: `reasoning "${reasoning}" is not supported by this harness.`,
    });
    return undefined;
  }

  const mapped = effortMap[level]!;

  if (level !== reasoning) {
    warnings?.push({
      type: 'compatibility',
      feature: 'reasoning',
      details: `reasoning "${reasoning}" is not directly supported by this harness. mapped to effort "${mapped}".`,
    });
  }

  return mapped;
}
