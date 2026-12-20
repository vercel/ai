import { tool } from '@ai-sdk/provider-utils';
import type { Telemetry } from 'ai';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod/v4';
import {
  captureTurnTelemetryContext,
  hasActiveTelemetry,
} from './report-turn-telemetry';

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

describe('captureTurnTelemetryContext', () => {
  test('filters runtimeContext and toolsContext by inclusion allowlists', async () => {
    const capturedEvents: Array<{
      runtimeContext?: unknown;
      toolsContext?: unknown;
    }> = [];
    const captureContext = vi.fn(
      async (event: { runtimeContext?: unknown; toolsContext?: unknown }) => {
        capturedEvents.push(event);
        return {
          traceId: 'trace-1',
          rootSpanId: 'span-1',
          traceFlags: 1,
          samplingDecision: 2 as const,
        };
      },
    );
    const append = vi.fn(async () => {});
    const log = {
      getTurnTelemetryContext: () => undefined,
      getTurns: () => [],
      append,
    };

    await captureTurnTelemetryContext({
      log: log as never,
      turnId: 'turn-1',
      harnessId: 'test',
      telemetry: {
        integrations: {
          experimental_durable: { captureContext },
        },
        includeRuntimeContext: { allowed: true },
        includeToolsContext: {
          myTool: { publicKey: true },
        },
      },
      tools: {},
      runtimeContext: { allowed: 'ok', secret: 'hidden' },
      toolsContext: {
        myTool: { publicKey: 'visible', privateToken: 'secret-token' },
        otherTool: { privateToken: 'secret-other' },
      },
    });

    expect(captureContext).toHaveBeenCalledTimes(1);
    expect(capturedEvents[0]?.runtimeContext).toEqual({ allowed: 'ok' });
    expect(capturedEvents[0]?.toolsContext).toEqual({
      myTool: { publicKey: 'visible' },
      otherTool: {},
    });
  });
});
