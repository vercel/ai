import { tool } from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod/v4';
import { InMemoryWorld } from '../in-memory-world';
import { createLog } from './create-log';
import {
  createDriveLifecycleObserver,
  hasLifecycleCallbacks,
} from './create-drive-lifecycle';

const encryption = {
  encrypt: async ({ data }: { data: Uint8Array }) => data,
  decrypt: async ({ data }: { data: Uint8Array }) => data,
};

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: 0,
    cacheWrite: 0,
  },
  outputTokens: {
    total: 5,
    text: 5,
    reasoning: 0,
  },
};

const weatherTool = tool({
  description: 'Get weather.',
  inputSchema: z.object({ city: z.string() }),
});

describe('hasLifecycleCallbacks', () => {
  test('returns false when no callbacks are defined and true when any callback is defined', () => {
    expect(hasLifecycleCallbacks({})).toBe(false);
    expect(hasLifecycleCallbacks({ callbacks: {} })).toBe(false);
    expect(
      hasLifecycleCallbacks({
        callbacks: { onEnd: () => {} },
      }),
    ).toBe(true);
  });
});

describe('createDriveLifecycleObserver', () => {
  test('discards retracted attempt parts and reset-step parts before firing step callbacks', async () => {
    const world = new InMemoryWorld();
    const runId = 'wrun_lifecycle_retract';
    await world.events.create(runId, {
      eventType: 'run_created',
      specVersion: world.specVersion,
      eventData: {
        deploymentId: 'dep',
        workflowName: 'wf',
        input: new Uint8Array(),
      },
    });
    const log = createLog({ world, runId, encryption });
    await log.append({
      type: 'submission',
      id: 'p1',
      data: {
        type: 'prompt',
        message: { role: 'user', content: 'hi' },
        settings: {
          model: 'model-1',
          instructions: 'Be brief.',
          skills: [],
          activeTools: [{ name: 'weather', description: 'Get weather.' }],
          activeBuiltinToolNames: [],
        },
      },
    });

    const onStart = vi.fn();
    const onLanguageModelCallEnd = vi.fn();
    const onToolExecutionStart = vi.fn();
    const onToolExecutionEnd = vi.fn();
    const onStepEnd = vi.fn();
    const onEnd = vi.fn();

    const observer = createDriveLifecycleObserver({
      log,
      harnessId: 'test-harness',
      tools: { weather: weatherTool },
      builtinTools: {},
      headers: { 'x-tenant': 'acme' },
      callbacks: {
        onStart,
        onLanguageModelCallEnd,
        onToolExecutionStart,
        onToolExecutionEnd,
        onStepEnd,
        onEnd,
      },
      resolveTurnContext: async () => ({
        runtimeContext: { tenantId: 'acme' },
        toolsContext: {},
      }),
    });

    observer.observe({ part: { type: 'start-turn', submissionIds: ['p1'] } });
    observer.observe({
      part: { type: 'text-start', id: 'bad' },
      startId: 'attempt-1',
    });
    observer.observe({
      part: { type: 'text-delta', id: 'bad', delta: 'retracted text' },
      startId: 'attempt-1',
    });
    observer.retract({ startIds: ['attempt-1'] });
    observer.observe({
      part: { type: 'text-delta', id: 'bad', delta: 'late retracted text' },
      startId: 'attempt-1',
    });
    observer.observe({
      part: { type: 'text-start', id: 'good' },
      startId: 'attempt-2',
    });
    observer.observe({
      part: { type: 'text-delta', id: 'good', delta: 'final text' },
      startId: 'attempt-2',
    });
    observer.observe({
      part: { type: 'text-end', id: 'good' },
      startId: 'attempt-2',
    });
    observer.observe({
      part: {
        type: 'finish-step',
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
      },
    });
    observer.observe({
      part: {
        type: 'finish-turn',
        finishReason: { unified: 'stop', raw: 'stop' },
        totalUsage: usage,
      },
    });

    await observer.flush();

    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'harness:test-harness',
        modelId: 'model-1',
        instructions: 'Be brief.',
        activeTools: ['weather'],
        headers: { 'x-tenant': 'acme' },
        runtimeContext: { tenantId: 'acme' },
      }),
    );
    expect(onLanguageModelCallEnd).toHaveBeenCalledWith(
      expect.objectContaining({
        content: [{ type: 'text', text: 'final text' }],
      }),
    );
    expect(onToolExecutionStart).not.toHaveBeenCalled();
    expect(onToolExecutionEnd).not.toHaveBeenCalled();
    expect(onStepEnd).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'final text',
        runtimeContext: { tenantId: 'acme' },
      }),
    );
    expect(onEnd).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'final text',
      }),
    );
  });

  test('fires tool execution callbacks for tool-error outputs and resets state across turns', async () => {
    const world = new InMemoryWorld();
    const runId = 'wrun_lifecycle_error';
    await world.events.create(runId, {
      eventType: 'run_created',
      specVersion: world.specVersion,
      eventData: {
        deploymentId: 'dep',
        workflowName: 'wf',
        input: new Uint8Array(),
      },
    });
    const log = createLog({ world, runId, encryption });
    await log.append({
      type: 'submission',
      id: 'p1',
      data: {
        type: 'prompt',
        message: { role: 'user', content: 'turn 1' },
        settings: { skills: [], activeTools: [{ name: 'weather' }] },
      },
    });
    await log.append({
      type: 'submission',
      id: 'p2',
      data: {
        type: 'prompt',
        message: { role: 'user', content: 'turn 2' },
        settings: { skills: [], activeTools: [] },
      },
    });

    const toolEnds: Array<unknown> = [];
    const stepNumbers: Array<number> = [];
    const observer = createDriveLifecycleObserver({
      log,
      harnessId: 'test-harness',
      tools: { weather: weatherTool },
      builtinTools: {},
      callbacks: {
        onToolExecutionEnd: event => {
          toolEnds.push(event.toolOutput);
        },
        onStepEnd: step => {
          stepNumbers.push(step.stepNumber);
        },
      },
      resolveTurnContext: async () => ({
        runtimeContext: {},
        toolsContext: {},
      }),
    });

    observer.observe({ part: { type: 'start-turn', submissionIds: ['p1'] } });
    observer.observe({
      part: {
        type: 'tool-call',
        toolCallId: 'c1',
        toolName: 'weather',
        input: JSON.stringify({ city: 'Paris' }),
      },
    });
    observer.observe({
      part: {
        type: 'tool-error',
        toolCallId: 'c1',
        toolName: 'weather',
        input: { city: 'Paris' },
        error: 'lookup failed',
      },
    });
    observer.observe({
      part: {
        type: 'finish-step',
        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
        usage,
      },
    });
    observer.observe({
      part: {
        type: 'finish-turn',
        finishReason: { unified: 'stop', raw: 'stop' },
        totalUsage: usage,
      },
    });

    observer.observe({ part: { type: 'start-turn', submissionIds: ['p2'] } });
    observer.observe({ part: { type: 'text-start', id: 't2' } });
    observer.observe({ part: { type: 'text-delta', id: 't2', delta: 'ok' } });
    observer.observe({ part: { type: 'text-end', id: 't2' } });
    observer.observe({
      part: {
        type: 'finish-step',
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
      },
    });
    observer.observe({
      part: {
        type: 'finish-turn',
        finishReason: { unified: 'stop', raw: 'stop' },
        totalUsage: usage,
      },
    });

    await observer.flush();

    expect(toolEnds).toEqual([
      expect.objectContaining({
        type: 'tool-error',
        toolCallId: 'c1',
        toolName: 'weather',
        error: 'lookup failed',
      }),
    ]);
    expect(stepNumbers).toEqual([0, 0]);
  });
});
