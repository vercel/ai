import { describe, expect, test } from 'vitest';
import {
  formatBackgroundWorkFollowUp,
  truncateOutputTail,
} from './codex-background-work';

describe('truncateOutputTail', () => {
  test('returns empty string for blank output', () => {
    expect(truncateOutputTail({ text: '   \n\n' })).toBe('');
  });

  test('returns short output unchanged', () => {
    expect(truncateOutputTail({ text: 'line 1\nline 2\n' })).toBe(
      'line 1\nline 2',
    );
  });

  test('truncates output exceeding maxLines or maxChars', () => {
    expect(
      truncateOutputTail({
        text: 'a\nb\nc\nd\ne',
        maxLines: 2,
      }),
    ).toBe('...(truncated)\nd\ne');

    expect(
      truncateOutputTail({
        text: '0123456789',
        maxChars: 4,
      }),
    ).toBe('...(truncated)\n6789');
  });
});

describe('formatBackgroundWorkFollowUp', () => {
  test('formats completed background commands and sub-agents together', () => {
    expect(
      formatBackgroundWorkFollowUp({
        completions: [
          {
            type: 'command',
            id: 'cmd-1',
            command: 'pnpm test',
            status: 'completed',
            exitCode: 0,
            output: 'all 12 tests passed\n',
          },
          {
            type: 'subAgent',
            agentThreadId: 'thread-2',
            agentPath: 'root/worker-1',
            status: 'completed',
          },
          {
            type: 'subAgent',
            agentThreadId: 'thread-3',
            status: 'failed',
            error: 'rate limit exceeded',
          },
        ],
      }),
    ).toMatchInlineSnapshot(`
      "Background command finished (exit code 0): \`pnpm test\`
      Output:
      all 12 tests passed

      Background sub-agent root/worker-1 (thread thread-2) completed.

      Background sub-agent thread thread-3 failed: rate limit exceeded.

      Review the completed background work above and respond with your update or continue as needed."
    `);
  });
});
