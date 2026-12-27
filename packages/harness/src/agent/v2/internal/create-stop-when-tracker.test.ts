import { tool } from '@ai-sdk/provider-utils';
import { hasToolCall, stepCountIs } from 'ai';
import { describe, expect, test } from 'vitest';
import { z } from 'zod/v4';
import type { HarnessV2Usage } from '../../../v2/harness-v2-stream-part';
import { createStopWhenTracker } from './create-stop-when-tracker';

const sampleUsage: HarnessV2Usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: {
    total: 5,
    text: 5,
    reasoning: undefined,
  },
};

describe('createStopWhenTracker', () => {
  const tools = {
    lookup: tool({
      description: 'Look up a value.',
      inputSchema: z.object({ key: z.string() }),
      execute: async ({ key }) => ({ value: key }),
    }),
  };

  test('triggers stepCountIs on non-terminal tool-calls steps and skips terminal steps', async () => {
    const tracker = createStopWhenTracker({
      stopConditions: [stepCountIs(1)],
      harnessId: 'test',
      tools,
      builtinTools: {},
      resolveTurnContext: async () => ({
        runtimeContext: {},
        toolsContext: {},
      }),
    });

    tracker.observe({
      part: {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'lookup',
        input: JSON.stringify({ key: 'a' }),
      },
      startId: 'start-1',
    });
    tracker.observe({
      part: {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'lookup',
        input: { key: 'a' },
        output: { value: 'a' },
      },
      startId: 'start-1',
    });

    await expect(
      tracker.evaluateAfterFinishStep({
        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
        usage: sampleUsage,
      }),
    ).resolves.toBe(true);

    tracker.observe({
      part: { type: 'text-start', id: 't1' },
      startId: 'start-2',
    });
    tracker.observe({
      part: { type: 'text-delta', id: 't1', delta: 'done' },
      startId: 'start-2',
    });
    tracker.observe({
      part: { type: 'text-end', id: 't1' },
      startId: 'start-2',
    });

    await expect(
      tracker.evaluateAfterFinishStep({
        finishReason: { unified: 'stop', raw: 'end_turn' },
        usage: sampleUsage,
      }),
    ).resolves.toBe(false);
  });

  test('supports hasToolCall and ignores retracted attempt parts', async () => {
    const tracker = createStopWhenTracker({
      stopConditions: [hasToolCall('lookup')],
      harnessId: 'test',
      tools,
      builtinTools: {},
      resolveTurnContext: async () => ({
        runtimeContext: {},
        toolsContext: {},
      }),
    });

    tracker.observe({
      part: {
        type: 'tool-call',
        toolCallId: 'call-retracted',
        toolName: 'lookup',
        input: JSON.stringify({ key: 'old' }),
      },
      startId: 'retracted-1',
    });
    tracker.retract({ startIds: ['retracted-1'] });

    await expect(
      tracker.evaluateAfterFinishStep({
        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
        usage: sampleUsage,
      }),
    ).resolves.toBe(false);

    tracker.observe({
      part: {
        type: 'tool-call',
        toolCallId: 'call-live',
        toolName: 'lookup',
        input: JSON.stringify({ key: 'live' }),
      },
      startId: 'live-1',
    });

    await expect(
      tracker.evaluateAfterFinishStep({
        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
        usage: sampleUsage,
      }),
    ).resolves.toBe(true);
  });
});
