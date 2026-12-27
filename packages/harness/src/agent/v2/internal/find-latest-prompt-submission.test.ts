import { describe, expect, test } from 'vitest';
import type {
  HarnessAgentLog,
  HarnessAgentLogSubmissionEvent,
} from './create-log';
import type { HarnessV2LogSubmissionEvent } from '../../../v2/harness-v2-log';
import {
  findLatestPromptSubmission,
  type HarnessAgentPromptSubmissionEvent,
} from './find-latest-prompt-submission';

function prompt(id: string): HarnessAgentPromptSubmissionEvent {
  return {
    type: 'submission',
    id,
    data: {
      type: 'prompt',
      message: { content: id },
      settings: { skills: [], activeTools: [], activeBuiltinToolNames: [] },
      callInput: { prompt: id, options: { customer: id } },
    },
  };
}

function steer(id: string): HarnessV2LogSubmissionEvent {
  return {
    type: 'submission',
    id,
    data: { type: 'steer', message: { content: id } },
  };
}

function createTestLog(options: {
  submissions: HarnessAgentLogSubmissionEvent[];
  turnSubmissions?: HarnessV2LogSubmissionEvent[];
}): Pick<HarnessAgentLog, 'getSubmissions' | 'getLatestTurn'> {
  const { submissions, turnSubmissions } = options;
  return {
    getSubmissions: () => submissions,
    getLatestTurn: () =>
      turnSubmissions == null
        ? undefined
        : {
            submissions: turnSubmissions,
            steps: [],
            start: {
              type: 'turn-start',
              id: 'turn-start:test',
              data: {
                turnId: 'test',
                submissionIds: turnSubmissions.map(submission => submission.id),
              },
            },
          },
  };
}

const first = prompt('first');
const second = prompt('second');
const late = steer('late');
const next = prompt('next');

describe('findLatestPromptSubmission', () => {
  test.each([undefined, ['late']])(
    'inherits the preceding prompt, not a queued prompt (%j)',
    submissionIds => {
      const log = createTestLog({
        submissions: [first, second, late, next],
        turnSubmissions: [late],
      });
      expect(findLatestPromptSubmission({ log, submissionIds })).toBe(second);
    },
  );

  test('uses the latest prompt in a merged turn', () => {
    const log = createTestLog({
      submissions: [first, second, late, next],
      turnSubmissions: [first, second, late],
    });
    expect(findLatestPromptSubmission({ log })).toBe(second);
  });

  test('resolves historical steering turns without using the latest turn', () => {
    const log = createTestLog({
      submissions: [first, late, second, next],
      turnSubmissions: [next],
    });
    expect(findLatestPromptSubmission({ log, submissionIds: ['late'] })).toBe(
      first,
    );
  });

  test('inherits through consecutive steering-only turns', () => {
    const later = steer('later');
    const log = createTestLog({
      submissions: [first, late, later, next],
      turnSubmissions: [later],
    });
    expect(findLatestPromptSubmission({ log })).toBe(first);
  });

  test('does not inherit a prompt when no turn has started', () => {
    expect(
      findLatestPromptSubmission({
        log: createTestLog({ submissions: [first] }),
      }),
    ).toBeUndefined();
  });

  test('does not inherit a later prompt when no earlier prompt exists', () => {
    const log = createTestLog({
      submissions: [late, next],
      turnSubmissions: [late],
    });
    expect(findLatestPromptSubmission({ log })).toBeUndefined();
  });

  test('leaves unknown submission IDs unresolved for the caller to refresh', () => {
    const log = createTestLog({
      submissions: [first, late, next],
      turnSubmissions: [next],
    });
    expect(
      findLatestPromptSubmission({
        log,
        submissionIds: ['not-loaded', 'late'],
      }),
    ).toBeUndefined();
  });
});
