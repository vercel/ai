import { describe, expect, test } from 'vitest';
import { formatToolExecutionValueText } from './format-tool-execution-value-text';

describe('formatToolExecutionValueText', () => {
  test('prefers modelOutput text over raw when modelOutput is present', () => {
    const text = formatToolExecutionValueText({
      value: {
        raw: { secret: 'TOP_SECRET', status: 'working' },
        modelOutput: { type: 'text', value: 'status:working' },
      },
    });
    expect(text).toBe('status:working');
    expect(text).not.toContain('TOP_SECRET');
  });

  test('extracts text parts from content modelOutput', () => {
    const text = formatToolExecutionValueText({
      value: {
        raw: { secret: 'TOP_SECRET' },
        modelOutput: {
          type: 'content',
          value: [
            { type: 'text', text: 'line 1' },
            { type: 'text', text: 'line 2' },
          ],
        },
      },
    });
    expect(text).toBe('line 1\nline 2');
  });

  test('falls back to JSON-stringified raw when modelOutput is absent', () => {
    expect(
      formatToolExecutionValueText({
        value: { raw: { stdout: 'partial' } },
      }),
    ).toBe('{"stdout":"partial"}');
  });
});
