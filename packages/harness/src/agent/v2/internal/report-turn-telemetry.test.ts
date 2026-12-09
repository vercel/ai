import { tool } from '@ai-sdk/provider-utils';
import type { Telemetry } from 'ai';
import { describe, expect, test } from 'vitest';
import { z } from 'zod/v4';
import { hasActiveTelemetry } from './report-turn-telemetry';

describe('hasActiveTelemetry', () => {
  test('returns false when telemetry is disabled or no integrations are registered', () => {
    expect(hasActiveTelemetry({})).toBe(false);
    expect(
      hasActiveTelemetry({
        telemetry: {
          isEnabled: false,
          integrations: { onStart: () => {} },
        },
      }),
    ).toBe(false);
  });

  test('returns true when per-agent integrations provide lifecycle hooks', () => {
    const integration: Telemetry = {
      onStart: () => {},
      onEnd: () => {},
    };
    expect(
      hasActiveTelemetry({
        telemetry: { integrations: integration },
      }),
    ).toBe(true);
    expect(
      hasActiveTelemetry({
        telemetry: {
          integrations: [{}],
        },
      }),
    ).toBe(false);
  });

  test('keeps tool set types compatible with Telemetry', () => {
    const t = tool({
      description: 'Test',
      inputSchema: z.object({ a: z.string() }),
      execute: async ({ a }) => a,
    });
    expect(t).toBeDefined();
  });
});
