import { createEmptyHarnessV2Usage } from '@ai-sdk/harness';
import { describe, expect, test } from 'vitest';
import {
  createErrorStepSummary,
  toFxStepFinishReason,
  toHarnessFinishReason,
  toHarnessUsage,
} from './fx-usage';

describe('toHarnessUsage', () => {
  test('reads the usage of a finish part', () => {
    expect(
      toHarnessUsage({
        usage: {
          inputTokens: { total: 10, noCache: 8, cacheRead: 2 },
          outputTokens: { total: 5, reasoning: 1 },
          raw: { input_tokens: 10 },
        },
      }),
    ).toMatchInlineSnapshot(`
      {
        "inputTokens": {
          "cacheRead": 2,
          "cacheWrite": undefined,
          "noCache": 8,
          "total": 10,
        },
        "outputTokens": {
          "reasoning": 1,
          "text": undefined,
          "total": 5,
        },
        "raw": {
          "input_tokens": 10,
        },
      }
    `);
  });
});

describe('toFxStepFinishReason', () => {
  test('reads the finish reason of a finish part', () => {
    expect(
      toFxStepFinishReason({
        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
      }),
    ).toEqual({ unified: 'tool-calls', raw: 'tool_use' });
  });

  test('maps an unknown finish reason to other', () => {
    expect(
      toFxStepFinishReason({
        finishReason: { unified: 'odd' },
      }),
    ).toEqual({ unified: 'other', raw: undefined });
  });
});

describe('toHarnessFinishReason', () => {
  test('uses the last step reason for a normal end of turn', () => {
    expect(
      toHarnessFinishReason({
        stopReason: 'end_turn',
        lastStep: {
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage: createEmptyHarnessV2Usage(),
        },
      }),
    ).toEqual({ unified: 'stop', raw: 'end_turn' });
  });

  test('finishes with an error when the last model call failed', () => {
    expect(
      toHarnessFinishReason({
        stopReason: 'refused',
        lastStep: createErrorStepSummary(),
      }),
    ).toEqual({ unified: 'error', raw: undefined });
  });

  test('maps the other libfx stop reasons', () => {
    expect(
      ['max_output_tokens', 'refused', 'cancelled', 'max_turns'].map(
        stopReason => toHarnessFinishReason({ stopReason }),
      ),
    ).toMatchInlineSnapshot(`
      [
        {
          "raw": "max_output_tokens",
          "unified": "length",
        },
        {
          "raw": "refused",
          "unified": "content-filter",
        },
        {
          "raw": "cancelled",
          "unified": "interrupted",
        },
        {
          "raw": "max_turns",
          "unified": "other",
        },
      ]
    `);
  });
});
