import { tool } from '@ai-sdk/provider-utils';
import type { Telemetry } from 'ai';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod/v4';
import { InMemoryWorld } from '../in-memory-world';
import { createStorageEncryption } from './create-storage-encryption';
import { createStreamWriter } from './create-stream-writer';
import {
  captureTurnTelemetryContext,
  hasActiveTelemetry,
  reportFinishedTurnTelemetry,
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

describe('reportFinishedTurnTelemetry', () => {
  test('re-anchors replayed step and model-call start timestamps after an approval suspension', async () => {
    const world = new InMemoryWorld();
    const session = {
      sessionId: 'session-approval',
      runId: 'run-approval',
      getStreamName: () => 'stream',
    } as never;
    const encryption = await createStorageEncryption({
      world,
      runId: 'run-approval',
      deploymentId: 'd1',
      warnIfUnencrypted: false,
    });
    const abortController = new AbortController();
    const writer = createStreamWriter({
      encryption,
      world,
      session,
      abortSignal: abortController.signal,
    });
    const usage = {
      inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 20, text: 20, reasoning: 0 },
    };

    writer.emit({
      part: { type: 'start-turn', submissionIds: ['sub-1'] },
      key: 'turn-start:turn-1',
      timestamp: 1000,
      pid: 'pid-1',
    });
    writer.emit({
      part: {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'weather',
        input: '{}',
      },
      startId: 'a1',
      timestamp: 1150,
      pid: 'pid-1',
    });
    writer.emit({
      part: {
        type: 'finish-step',
        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
        usage,
      },
      key: 'finish-step:turn-1:0',
      timestamp: 1200,
      pid: 'pid-1',
    });
    writer.emit({
      part: {
        type: 'tool-approval-request',
        approvalId: 'app-1',
        toolCall: {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'weather',
          input: {},
        },
      },
      key: 'tool-approval-request:call-1',
      timestamp: 1210,
      pid: 'pid-1',
    });
    writer.emit({
      part: { type: 'session-idle', stoppedBy: 'approval' },
      key: 'idle:1',
      timestamp: 1220,
      pid: 'pid-1',
    });
    writer.emit({
      part: {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'weather',
        input: {},
        output: { celsius: 21 },
        toolExecutionMs: 5,
      },
      startId: 'a2',
      timestamp: 60000,
      pid: 'pid-1',
    });
    writer.emit({
      part: { type: 'text-delta', id: 't1', delta: '21C' },
      startId: 'a3',
      timestamp: 60200,
      pid: 'pid-1',
    });
    writer.emit({
      part: {
        type: 'finish-step',
        finishReason: { unified: 'stop', raw: 'end_turn' },
        usage,
      },
      key: 'finish-step:turn-1:1',
      timestamp: 60300,
      pid: 'pid-1',
    });
    writer.emit({
      part: {
        type: 'finish-turn',
        finishReason: { unified: 'stop', raw: 'end_turn' },
        totalUsage: usage,
      },
      key: 'finish-turn:turn-1',
      timestamp: 60310,
      pid: 'pid-1',
    });
    await writer.flush();

    const stepStarts: Array<{ stepNumber: number; timestamp?: number }> = [];
    const modelCallStarts: Array<{ timestamp?: number }> = [];
    const modelCallEnds: Array<{
      timestamp?: number;
      responseTimeMs: number;
    }> = [];

    const log = {
      getTurnTelemetryContext: () => undefined,
      getTurns: () => [],
    };

    await reportFinishedTurnTelemetry({
      world,
      session,
      encryption,
      log: log as never,
      turnId: 'turn-1',
      finishReason: { unified: 'stop', raw: 'end_turn' },
      harnessId: 'test',
      telemetry: {
        integrations: {
          onStepStart: event => {
            stepStarts.push({
              stepNumber: event.stepNumber,
              timestamp: event.timestamp,
            });
          },
          onLanguageModelCallStart: event => {
            modelCallStarts.push({ timestamp: event.timestamp });
          },
          onLanguageModelCallEnd: event => {
            modelCallEnds.push({
              timestamp: event.timestamp,
              responseTimeMs: event.performance.responseTimeMs,
            });
          },
        },
      },
      tools: {},
      builtinTools: {},
      resolveTurnContext: async () => ({
        runtimeContext: {},
        toolsContext: {},
      }),
    });

    expect(stepStarts).toEqual([
      { stepNumber: 0, timestamp: 1000 },
      { stepNumber: 1, timestamp: 60000 },
    ]);
    expect(modelCallStarts).toEqual([
      { timestamp: 1000 },
      { timestamp: 60000 },
    ]);
    expect(modelCallEnds).toEqual([
      { timestamp: 1200, responseTimeMs: 200 },
      { timestamp: 60300, responseTimeMs: 300 },
    ]);
  });

  test('dispatches step and model-call start telemetry for an unfinished failed step', async () => {
    const world = new InMemoryWorld();
    const session = {
      sessionId: 'session-failed',
      runId: 'run-failed',
      getStreamName: () => 'stream',
    } as never;
    const encryption = await createStorageEncryption({
      world,
      runId: 'run-failed',
      deploymentId: 'd1',
      warnIfUnencrypted: false,
    });
    const abortController = new AbortController();
    const writer = createStreamWriter({
      encryption,
      world,
      session,
      abortSignal: abortController.signal,
    });
    const usage = {
      inputTokens: { total: 50, noCache: 50, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 5, text: 5, reasoning: 0 },
    };

    writer.emit({
      part: { type: 'start-turn', submissionIds: ['sub-1'] },
      key: 'turn-start:turn-err',
      timestamp: 1000,
      pid: 'pid-1',
    });
    writer.emit({
      part: { type: 'text-delta', id: 't1', delta: 'partial' },
      startId: 'a1',
      timestamp: 1100,
      pid: 'pid-1',
    });
    writer.emit({
      part: {
        type: 'finish-turn',
        finishReason: { unified: 'error', raw: 'error' },
        totalUsage: usage,
      },
      key: 'finish-turn:turn-err',
      timestamp: 1200,
      pid: 'pid-1',
    });
    await writer.flush();

    const events: string[] = [];
    await reportFinishedTurnTelemetry({
      world,
      session,
      encryption,
      log: {
        getTurnTelemetryContext: () => undefined,
        getTurns: () => [],
      } as never,
      turnId: 'turn-err',
      finishReason: { unified: 'error', raw: 'error' },
      error: new Error('stream failed'),
      harnessId: 'test',
      telemetry: {
        integrations: {
          onStepStart: event => {
            events.push(`onStepStart:${event.stepNumber}:${event.timestamp}`);
          },
          onLanguageModelCallStart: event => {
            events.push(`onLanguageModelCallStart:${event.timestamp}`);
          },
          onError: () => {
            events.push('onError');
          },
        },
      },
      tools: {},
      builtinTools: {},
      resolveTurnContext: async () => ({
        runtimeContext: {},
        toolsContext: {},
      }),
    });

    expect(events).toEqual([
      'onStepStart:0:1000',
      'onLanguageModelCallStart:1000',
      'onError',
    ]);
  });
});
