import { describe, expect, it } from 'vitest';
import type { HarnessV2CallWarning } from '../../v2/harness-v2-stream-part';
import {
  isCustomReasoning,
  mapReasoningToHarnessEffort,
} from './map-reasoning-to-harness-effort';

describe('isCustomReasoning', () => {
  it('returns false for undefined and provider-default', () => {
    expect(isCustomReasoning(undefined)).toBe(false);
    expect(isCustomReasoning('provider-default')).toBe(false);
  });

  it('returns true for concrete levels and none', () => {
    expect(isCustomReasoning('none')).toBe(true);
    expect(isCustomReasoning('minimal')).toBe(true);
    expect(isCustomReasoning('low')).toBe(true);
    expect(isCustomReasoning('medium')).toBe(true);
    expect(isCustomReasoning('high')).toBe(true);
    expect(isCustomReasoning('xhigh')).toBe(true);
    expect(isCustomReasoning('max')).toBe(true);
  });
});

describe('mapReasoningToHarnessEffort', () => {
  const fullMap = {
    low: 'low',
    medium: 'medium',
    high: 'high',
    max: 'max',
  } as const;

  it('returns undefined without warnings for undefined and provider-default', () => {
    const warnings: HarnessV2CallWarning[] = [];

    expect(
      mapReasoningToHarnessEffort({
        reasoning: undefined,
        effortMap: fullMap,
        warnings,
      }),
    ).toBeUndefined();
    expect(
      mapReasoningToHarnessEffort({
        reasoning: 'provider-default',
        effortMap: fullMap,
        warnings,
      }),
    ).toBeUndefined();
    expect(warnings).toStrictEqual([]);
  });

  it('maps directly supported levels without warnings', () => {
    const warnings: HarnessV2CallWarning[] = [];

    expect(
      mapReasoningToHarnessEffort({
        reasoning: 'high',
        effortMap: fullMap,
        warnings,
      }),
    ).toBe('high');
    expect(warnings).toStrictEqual([]);
  });

  it('does not warn when a directly supported level uses a harness-specific alias', () => {
    const warnings: HarnessV2CallWarning[] = [];

    expect(
      mapReasoningToHarnessEffort({
        reasoning: 'none',
        effortMap: { none: 'off', low: 'low' },
        warnings,
      }),
    ).toBe('off');
    expect(warnings).toStrictEqual([]);
  });

  it('maps unsupported levels to the next lower supported level with a compatibility warning', () => {
    const warnings: HarnessV2CallWarning[] = [];

    expect(
      mapReasoningToHarnessEffort({
        reasoning: 'xhigh',
        effortMap: fullMap,
        warnings,
      }),
    ).toBe('high');
    expect(warnings).toStrictEqual([
      {
        type: 'compatibility',
        feature: 'reasoning',
        details:
          'reasoning "xhigh" is not directly supported by this harness. mapped to effort "high".',
      },
    ]);
  });

  it('maps unsupported levels upward when no lower supported level exists', () => {
    const warnings: HarnessV2CallWarning[] = [];

    expect(
      mapReasoningToHarnessEffort({
        reasoning: 'minimal',
        effortMap: fullMap,
        warnings,
      }),
    ).toBe('low');
    expect(warnings).toStrictEqual([
      {
        type: 'compatibility',
        feature: 'reasoning',
        details:
          'reasoning "minimal" is not directly supported by this harness. mapped to effort "low".',
      },
    ]);
  });

  it('never falls back to none and maps unsupported none to the lowest supported level', () => {
    const warnings: HarnessV2CallWarning[] = [];

    expect(
      mapReasoningToHarnessEffort({
        reasoning: 'none',
        effortMap: fullMap,
        warnings,
      }),
    ).toBe('low');
    expect(
      mapReasoningToHarnessEffort({
        reasoning: 'minimal',
        effortMap: { none: 'off', medium: 'medium' },
        warnings,
      }),
    ).toBe('medium');
    expect(warnings).toStrictEqual([
      {
        type: 'compatibility',
        feature: 'reasoning',
        details:
          'reasoning "none" is not directly supported by this harness. mapped to effort "low".',
      },
      {
        type: 'compatibility',
        feature: 'reasoning',
        details:
          'reasoning "minimal" is not directly supported by this harness. mapped to effort "medium".',
      },
    ]);
  });

  it('returns undefined and pushes an unsupported-setting warning when effortMap is empty', () => {
    const warnings: HarnessV2CallWarning[] = [];

    expect(
      mapReasoningToHarnessEffort({
        reasoning: 'high',
        effortMap: {},
        warnings,
      }),
    ).toBeUndefined();
    expect(warnings).toStrictEqual([
      {
        type: 'unsupported-setting',
        setting: 'reasoning',
        details: 'reasoning "high" is not supported by this harness.',
      },
    ]);
  });
});
