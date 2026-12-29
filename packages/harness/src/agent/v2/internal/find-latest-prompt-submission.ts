import type {
  HarnessAgentLog,
  HarnessAgentLogSubmissionEvent,
  HarnessAgentSubmission,
} from './create-log';

/**
 * Prompt submission event stored in the engine log.
 */
export type HarnessAgentPromptSubmissionEvent = Omit<
  HarnessAgentLogSubmissionEvent,
  'data'
> & {
  /**
   * Prompt submission payload.
   */
  readonly data: Extract<
    HarnessAgentSubmission,
    {
      /**
       * Prompt submission discriminant.
       */
      type: 'prompt';
    }
  >;
};

/**
 * Finds the latest prompt in a turn, falling back to the latest prompt before
 * that turn when it started from steering messages alone. Never use a later
 * queued prompt or a later turn's context when resolving historical turns.
 */
export function findLatestPromptSubmission(options: {
  log: Pick<
    HarnessAgentLog,
    'getSubmissions' | 'getLatestTurn' | 'getTurns' | 'isSubmissionWithdrawn'
  >;
  submissionIds?: readonly string[];
}): HarnessAgentPromptSubmissionEvent | undefined {
  const { log, submissionIds } = options;
  const submissions = log.getSubmissions();
  const submissionsById = new Map(
    submissions.map(submission => [submission.id, submission]),
  );
  const ids =
    submissionIds != null && submissionIds.length > 0
      ? submissionIds
      : log.getLatestTurn()?.submissions.map(submission => submission.id);
  if (ids == null || ids.length === 0) return undefined;

  // A stream reader can see a turn before its submissions have been loaded.
  // Leave it unresolved so the caller can refresh instead of using a default.
  if (ids.some(id => !submissionsById.has(id))) return undefined;

  for (let index = ids.length - 1; index >= 0; index--) {
    const candidate = submissionsById.get(ids[index]);
    if (candidate?.data.type === 'prompt') {
      return candidate as HarnessAgentPromptSubmissionEvent;
    }
  }

  /*
   * Only inherit from a prompt that actually started an earlier turn and was
   * not withdrawn, so queued-and-withdrawn or never-started prompts cannot
   * lend their `prepareCall` contexts or tool permissions to a steering turn.
   */
  const startedPromptIds = new Set<string>();
  for (const turn of log.getTurns()) {
    for (const submission of turn.submissions) {
      if (submission.data.type === 'prompt') {
        startedPromptIds.add(submission.id);
      }
    }
  }

  const start = submissions.findIndex(submission => submission.id === ids[0]);
  for (let index = start - 1; index >= 0; index--) {
    const candidate = submissions[index];
    if (
      candidate.data.type === 'prompt' &&
      startedPromptIds.has(candidate.id) &&
      !log.isSubmissionWithdrawn({ submissionId: candidate.id })
    ) {
      return candidate as HarnessAgentPromptSubmissionEvent;
    }
  }
  return undefined;
}
