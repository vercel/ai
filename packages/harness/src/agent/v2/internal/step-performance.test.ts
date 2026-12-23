import { describe, expect, test } from 'vitest';
import type { LanguageModelUsage } from 'ai';
import { InMemoryWorld } from '../in-memory-world';
import { createStorageEncryption } from './create-storage-encryption';
import { createStreamWriter } from './create-stream-writer';
import {
  computeStepPerformance,
  createDriveStepPerformanceTracker,
  createEmptyStepPerformance,
  type StepPerformanceRecord,
} from './step-performance';

const sampleUsage: LanguageModelUsage = {
  inputTokens: 200,
  inputTokenDetails: {
    noCacheTokens: 200,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  },
  outputTokens: 100,
  outputTokenDetails: {
    textTokens: 100,
    reasoningTokens: 0,
  },
  totalTokens: 300,
};

describe('computeStepPerformance', () => {
  test('computes all performance metrics for a streaming step without tools', () => {
    const records: StepPerformanceRecord[] = [
      {
        part: { type: 'text-start', id: 't1' },
        timestamp: 1050,
        pid: 'p1',
      },
      {
        part: { type: 'text-delta', id: 't1', text: '' },
        timestamp: 1080,
        pid: 'p1',
      },
      {
        part: { type: 'text-delta', id: 't1', text: 'Hel' },
        timestamp: 1100,
        pid: 'p1',
      },
      {
        part: { type: 'text-delta', id: 't1', text: 'lo' },
        timestamp: 1150,
        pid: 'p1',
      },
      {
        part: { type: 'text-delta', id: 't1', text: '!' },
        timestamp: 1250,
        pid: 'p1',
      },
      {
        part: { type: 'text-end', id: 't1' },
        timestamp: 1300,
        pid: 'p1',
      },
    ];

    const result = computeStepPerformance({
      stepStart: { timestamp: 1000, pid: 'p1' },
      stepEnd: { timestamp: 1500, pid: 'p1' },
      records,
      usage: sampleUsage,
    });

    expect(result.stepStartTimestamp).toBe(1000);
    expect(result.responseEndTimestamp).toBe(1500);
    expect(result.performance).toEqual({
      timeToFirstOutputMs: 100,
      responseTimeMs: 500,
      stepTimeMs: 500,
      effectiveOutputTokensPerSecond: 200,
      effectiveTotalTokensPerSecond: 600,
      outputTokensPerSecond: 250,
      inputTokensPerSecond: 2000,
      timeBetweenOutputChunksMs: {
        min: 50,
        p10: 50,
        median: 50,
        avg: 75,
        p90: 100,
        max: 100,
      },
      toolExecutionMs: {},
    });
  });

  test('separates responseEnd from stepEnd when a step executes tools', () => {
    const records: StepPerformanceRecord[] = [
      {
        part: { type: 'text-delta', id: 't1', text: 'Checking' },
        timestamp: 1200,
        pid: 'p1',
      },
      {
        part: {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'search',
          input: { q: 'ai' },
        },
        timestamp: 1400,
        pid: 'p1',
      },
      {
        part: {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'search',
          input: { q: 'ai' },
          output: { ok: true },
        },
        timestamp: 1900,
        pid: 'p1',
        toolExecutionMs: 420,
      },
    ];

    const result = computeStepPerformance({
      stepStart: { timestamp: 1000, pid: 'p1' },
      stepEnd: { timestamp: 2000, pid: 'p1' },
      records,
      usage: sampleUsage,
    });

    expect(result.responseEndTimestamp).toBe(1400);
    expect(result.performance.timeToFirstOutputMs).toBe(200);
    expect(result.performance.responseTimeMs).toBe(400);
    expect(result.performance.stepTimeMs).toBe(1000);
    expect(result.performance.outputTokensPerSecond).toBe(500);
    expect(result.performance.toolExecutionMs).toEqual({
      'call-1': 420,
    });
  });

  test('omits client tools from toolExecutionMs and excludes suspension pauses from stepTimeMs', () => {
    const records: StepPerformanceRecord[] = [
      {
        part: {
          type: 'tool-call',
          toolCallId: 'client-1',
          toolName: 'askUser',
          input: {},
        },
        timestamp: 1200,
        pid: 'p1',
      },
      {
        suspension: 'session-idle',
        timestamp: 1250,
        pid: 'p1',
      },
      {
        part: {
          type: 'tool-result',
          toolCallId: 'client-1',
          toolName: 'askUser',
          input: {},
          output: 'yes',
        },
        key: 'client-tool-result:client-1',
        timestamp: 61250,
        pid: 'p1',
      },
    ];

    const result = computeStepPerformance({
      stepStart: { timestamp: 1000, pid: 'p1' },
      stepEnd: { timestamp: 61350, pid: 'p1' },
      records,
      usage: sampleUsage,
    });

    expect(result.performance.toolExecutionMs).toEqual({});
    expect(result.performance.responseTimeMs).toBe(200);
    expect(result.performance.stepTimeMs).toBe(300);
  });

  test('guards subtractions by pid and sums intra-pid active segments across drives', () => {
    const records: StepPerformanceRecord[] = [
      {
        part: { type: 'text-delta', id: 't1', text: 'Plan' },
        timestamp: 1100,
        pid: 'p1',
      },
      {
        part: {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'deploy',
          input: {},
        },
        timestamp: 1300,
        pid: 'p1',
      },
      {
        part: {
          type: 'tool-approval-request',
          approvalId: 'app-1',
          toolCall: {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'deploy',
            input: {},
          },
        },
        timestamp: 1310,
        pid: 'p1',
      },
      {
        suspension: 'session-idle',
        timestamp: 1320,
        pid: 'p1',
      },
      {
        part: {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'deploy',
          input: {},
          output: 'deployed',
        },
        timestamp: 500,
        pid: 'p2',
        toolExecutionMs: 80,
      },
    ];

    const result = computeStepPerformance({
      stepStart: { timestamp: 1000, pid: 'p1' },
      stepEnd: { timestamp: 620, pid: 'p2' },
      records,
      usage: sampleUsage,
    });

    expect(result.performance.timeToFirstOutputMs).toBe(100);
    expect(result.performance.responseTimeMs).toBe(300);
    expect(result.performance.toolExecutionMs).toEqual({ 'call-1': 80 });
    expect(result.performance.stepTimeMs).toBe(510);
  });

  test('falls back to 0 and undefined when stepStart and responseEnd have mismatched pids', () => {
    const records: StepPerformanceRecord[] = [
      {
        part: { type: 'text-delta', id: 't1', text: 'hi' },
        timestamp: 500,
        pid: 'p2',
      },
    ];

    const result = computeStepPerformance({
      stepStart: { timestamp: 1000, pid: 'p1' },
      stepEnd: { timestamp: 600, pid: 'p2' },
      records,
      usage: sampleUsage,
    });

    expect(result.performance.timeToFirstOutputMs).toBeUndefined();
    expect(result.performance.responseTimeMs).toBe(0);
    expect(result.performance.effectiveOutputTokensPerSecond).toBe(0);
    expect(result.performance.effectiveTotalTokensPerSecond).toBe(0);
    expect(result.performance.inputTokensPerSecond).toBeUndefined();
    expect(result.performance.outputTokensPerSecond).toBe(1000);
    expect(result.performance.stepTimeMs).toBe(100);
  });

  test('createEmptyStepPerformance returns zeroed defaults', () => {
    expect(createEmptyStepPerformance()).toEqual({
      effectiveOutputTokensPerSecond: 0,
      outputTokensPerSecond: undefined,
      inputTokensPerSecond: undefined,
      effectiveTotalTokensPerSecond: 0,
      stepTimeMs: 0,
      responseTimeMs: 0,
      toolExecutionMs: {},
      timeToFirstOutputMs: undefined,
      timeBetweenOutputChunksMs: undefined,
    });
  });

  test('createDriveStepPerformanceTracker reconstructs resumed step metrics from the World stream', async () => {
    const world = new InMemoryWorld();
    const session = {
      sessionId: 'session-1',
      runId: 'run-1',
      getStreamName: () => 'stream',
    } as never;
    const encryption = await createStorageEncryption({
      world,
      runId: 'run-1',
      deploymentId: 'd1',
      warnIfUnencrypted: false,
    });
    const abortController = new AbortController();

    const drive1Writer = createStreamWriter({
      encryption,
      world,
      session,
      abortSignal: abortController.signal,
    });
    drive1Writer.emit({
      part: { type: 'start-turn', submissionIds: ['sub-1'] },
      key: 'turn-start:turn-1',
      timestamp: 1000,
      pid: 'pid-1',
    });
    drive1Writer.emit({
      part: { type: 'text-delta', id: 't1', delta: 'Calling tool' },
      startId: 'attempt-1',
      timestamp: 1150,
      pid: 'pid-1',
    });
    drive1Writer.emit({
      part: {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'deploy',
        input: '{}',
      },
      startId: 'attempt-1',
      timestamp: 1300,
      pid: 'pid-1',
    });
    drive1Writer.emit({
      part: { type: 'session-idle', stoppedBy: 'approval' },
      key: 'idle:1',
      timestamp: 1320,
      pid: 'pid-1',
    });
    await drive1Writer.flush();

    const drive2Tracker = createDriveStepPerformanceTracker({
      world,
      session,
      encryption,
      tools: {},
    });
    const drive2Writer = createStreamWriter({
      encryption,
      world,
      session,
      abortSignal: abortController.signal,
      observer: {
        observe: entry => drive2Tracker.observe(entry),
      },
    });
    drive2Writer.emit({
      part: {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'deploy',
        input: {},
        output: 'ok',
        toolExecutionMs: 95,
      },
      startId: 'attempt-2',
      timestamp: 500,
      pid: 'pid-2',
    });

    const performance = await drive2Tracker.resolveStepPerformance({
      turnId: 'turn-1',
      stepNumber: 0,
      usage: {
        inputTokens: {
          total: 200,
          noCache: 200,
          cacheRead: 0,
          cacheWrite: 0,
        },
        outputTokens: {
          total: 100,
          text: 100,
          reasoning: 0,
        },
      },
      stepEndTimestamp: 620,
      stepEndPid: 'pid-2',
      flushStream: () => drive2Writer.flush(),
    });

    expect(performance?.timeToFirstOutputMs).toBe(150);
    expect(performance?.responseTimeMs).toBe(300);
    expect(performance?.toolExecutionMs).toEqual({ 'call-1': 95 });
    expect(performance?.stepTimeMs).toBe(515);
  });

  test('re-anchors modelCallStart after a pre-output approval suspension across pids', () => {
    const records: StepPerformanceRecord[] = [
      {
        part: {
          type: 'tool-approval-request',
          approvalId: 'app-1',
          toolCall: {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'weather',
            input: { city: 'Reykjavik' },
          },
        },
        timestamp: 1010,
        pid: 'p1',
      },
      {
        suspension: 'session-idle',
        timestamp: 1020,
        pid: 'p1',
      },
      {
        part: {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'weather',
          input: { city: 'Reykjavik' },
          output: { celsius: 3 },
        },
        timestamp: 5000,
        pid: 'p2',
        toolExecutionMs: 12,
      },
      {
        part: { type: 'text-delta', id: 't1', text: 'It is 3C.' },
        timestamp: 5700,
        pid: 'p2',
      },
    ];

    const result = computeStepPerformance({
      stepStart: { timestamp: 1000, pid: 'p1' },
      stepEnd: { timestamp: 5800, pid: 'p2' },
      records,
      usage: sampleUsage,
    });

    expect(result.stepStartTimestamp).toBe(5000);
    expect(result.performance.timeToFirstOutputMs).toBe(700);
    expect(result.performance.responseTimeMs).toBe(800);
    expect(result.performance.stepTimeMs).toBe(822);
    expect(result.performance.toolExecutionMs).toEqual({ 'call-1': 12 });
    expect(result.performance.effectiveOutputTokensPerSecond).toBe(125);
    expect(result.performance.outputTokensPerSecond).toBe(1000);
  });

  test('does not sum concurrent tool durations above elapsed stepTimeMs', () => {
    const records: StepPerformanceRecord[] = [
      {
        part: {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'fetch',
          input: {},
        },
        timestamp: 1100,
        pid: 'p1',
      },
      {
        part: {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'fetch',
          input: {},
          output: '1',
        },
        timestamp: 2100,
        pid: 'p1',
        toolExecutionMs: 1000,
      },
      {
        part: {
          type: 'tool-result',
          toolCallId: 'c2',
          toolName: 'fetch',
          input: {},
          output: '2',
        },
        timestamp: 2120,
        pid: 'p1',
        toolExecutionMs: 1000,
      },
      {
        part: {
          type: 'tool-result',
          toolCallId: 'c3',
          toolName: 'fetch',
          input: {},
          output: '3',
        },
        timestamp: 2150,
        pid: 'p1',
        toolExecutionMs: 1000,
      },
    ];

    const result = computeStepPerformance({
      stepStart: { timestamp: 1000, pid: 'p1' },
      stepEnd: { timestamp: 2200, pid: 'p1' },
      records,
      usage: sampleUsage,
    });

    expect(result.performance.stepTimeMs).toBe(1200);
    expect(result.performance.toolExecutionMs).toEqual({
      c1: 1000,
      c2: 1000,
      c3: 1000,
    });
  });

  test('ignores synthetic compaction and file-change tool parts for response timing', () => {
    const records: StepPerformanceRecord[] = [
      {
        part: {
          type: 'tool-call',
          toolCallId: 'harness-compaction-1',
          toolName: 'compaction',
          input: {},
          dynamic: true,
          providerExecuted: true,
        },
        timestamp: 1100,
        pid: 'p1',
      },
      {
        part: {
          type: 'tool-result',
          toolCallId: 'harness-compaction-1',
          toolName: 'compaction',
          input: {},
          output: { trigger: 'auto', summary: 'compacted' },
          dynamic: true,
          providerExecuted: true,
        },
        timestamp: 1100,
        pid: 'p1',
      },
      {
        part: { type: 'text-delta', id: 't1', text: 'Answer' },
        timestamp: 1400,
        pid: 'p1',
      },
    ];

    const result = computeStepPerformance({
      stepStart: { timestamp: 1000, pid: 'p1' },
      stepEnd: { timestamp: 1600, pid: 'p1' },
      records,
      usage: sampleUsage,
    });

    expect(result.performance.timeToFirstOutputMs).toBe(400);
    expect(result.performance.responseTimeMs).toBe(600);
    expect(result.responseEndTimestamp).toBe(1600);
    expect(result.performance.toolExecutionMs).toEqual({});
  });

  test('createDriveStepPerformanceTracker paginates World stream chunks across pages', async () => {
    const world = new InMemoryWorld();
    const session = {
      sessionId: 'session-paginated',
      runId: 'run-paginated',
      getStreamName: () => 'stream',
    } as never;
    const encryption = await createStorageEncryption({
      world,
      runId: 'run-paginated',
      deploymentId: 'd1',
      warnIfUnencrypted: false,
    });
    const abortController = new AbortController();

    const drive1Writer = createStreamWriter({
      encryption,
      world,
      session,
      abortSignal: abortController.signal,
    });
    drive1Writer.emit({
      part: { type: 'start-turn', submissionIds: ['sub-1'] },
      key: 'turn-start:turn-p',
      timestamp: 1000,
      pid: 'pid-1',
    });
    await drive1Writer.flush();
    drive1Writer.emit({
      part: { type: 'text-delta', id: 't1', delta: 'hello' },
      startId: 'a1',
      timestamp: 1200,
      pid: 'pid-1',
    });
    await drive1Writer.flush();

    const origGetChunks = world.streams.getChunks.bind(world.streams);
    let pageCalls = 0;
    world.streams.getChunks = async (runId, name, pagination) => {
      pageCalls += 1;
      return origGetChunks(runId, name, { ...pagination, limit: 1 });
    };

    const drive2Tracker = createDriveStepPerformanceTracker({
      world,
      session,
      encryption,
      tools: {},
    });
    const performance = await drive2Tracker.resolveStepPerformance({
      turnId: 'turn-p',
      stepNumber: 0,
      usage: {
        inputTokens: {
          total: 200,
          noCache: 200,
          cacheRead: 0,
          cacheWrite: 0,
        },
        outputTokens: {
          total: 100,
          text: 100,
          reasoning: 0,
        },
      },
      stepEndTimestamp: 1500,
      stepEndPid: 'pid-1',
      flushStream: async () => {},
    });

    expect(pageCalls).toBeGreaterThan(1);
    expect(performance?.timeToFirstOutputMs).toBe(200);
    expect(performance?.responseTimeMs).toBe(500);
  });

  test('createDriveStepPerformanceTracker skips reconstruction when cumulative stream bytes exceed budget', async () => {
    const world = new InMemoryWorld();
    const session = {
      sessionId: 'session-budget',
      runId: 'run-budget',
      getStreamName: () => 'stream',
    } as never;
    const encryption = await createStorageEncryption({
      world,
      runId: 'run-budget',
      deploymentId: 'd1',
      warnIfUnencrypted: false,
    });
    const abortController = new AbortController();

    const drive1Writer = createStreamWriter({
      encryption,
      world,
      session,
      abortSignal: abortController.signal,
    });
    drive1Writer.emit({
      part: { type: 'start-turn', submissionIds: ['sub-1'] },
      key: 'turn-start:turn-b',
      timestamp: 1000,
      pid: 'pid-1',
    });
    drive1Writer.emit({
      part: { type: 'text-delta', id: 't1', delta: 'x'.repeat(500) },
      startId: 'a1',
      timestamp: 1200,
      pid: 'pid-1',
    });
    await drive1Writer.flush();

    const drive2Tracker = createDriveStepPerformanceTracker({
      world,
      session,
      encryption,
      tools: {},
      maxReconstructionBytes: 128,
    });
    const performance = await drive2Tracker.resolveStepPerformance({
      turnId: 'turn-b',
      stepNumber: 0,
      usage: {
        inputTokens: {
          total: 200,
          noCache: 200,
          cacheRead: 0,
          cacheWrite: 0,
        },
        outputTokens: {
          total: 100,
          text: 100,
          reasoning: 0,
        },
      },
      stepEndTimestamp: 1500,
      stepEndPid: 'pid-1',
      flushStream: async () => {},
    });

    expect(performance).toBeUndefined();
  });

  test('includes pre-record resumed tool execution time in stepTimeMs', () => {
    const records: StepPerformanceRecord[] = [
      {
        part: {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'deploy',
          input: {},
        },
        timestamp: 1100,
        pid: 'p1',
      },
      {
        suspension: 'session-idle',
        timestamp: 1100,
        pid: 'p1',
      },
      {
        part: {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'deploy',
          input: {},
          output: 'ok',
        },
        timestamp: 5000,
        pid: 'p2',
        toolExecutionMs: 1000,
      },
    ];

    const result = computeStepPerformance({
      stepStart: { timestamp: 1000, pid: 'p1' },
      stepEnd: { timestamp: 5100, pid: 'p2' },
      records,
      usage: sampleUsage,
    });

    expect(result.performance.stepTimeMs).toBe(1200);
  });

  test('does not include pre-output deadline yield wait in responseTimeMs or timeToFirstOutputMs', () => {
    const records: StepPerformanceRecord[] = [
      {
        suspension: 'yield',
        timestamp: 1050,
        pid: 'p1',
      },
      {
        part: { type: 'text-delta', id: 't1', text: 'Resumed' },
        timestamp: 60200,
        pid: 'p1',
      },
    ];

    const result = computeStepPerformance({
      stepStart: { timestamp: 1000, pid: 'p1' },
      stepEnd: { timestamp: 60300, pid: 'p1' },
      records,
      usage: sampleUsage,
    });

    expect(result.stepStartTimestamp).toBeUndefined();
    expect(result.performance.timeToFirstOutputMs).toBeUndefined();
    expect(result.performance.responseTimeMs).toBe(0);
    expect(result.performance.stepTimeMs).toBe(100);
    expect(result.performance.outputTokensPerSecond).toBe(1000);
  });
});
