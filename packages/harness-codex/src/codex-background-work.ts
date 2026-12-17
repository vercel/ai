/**
 * Background command execution started in a host turn whose `item/completed`
 * has not arrived yet.
 */
export type PendingBackgroundCommand = {
  /**
   * Codex item ID of the command execution.
   */
  readonly id: string;

  /**
   * Command line Codex executed.
   */
  readonly command: string;

  /**
   * Working directory of the command.
   */
  readonly cwd: string;
};

/**
 * Completed background terminal or sub-agent whose outcome landed after its
 * spawning Codex turn ended or while another Codex turn was running.
 */
export type CompletedBackgroundWork =
  | {
      /**
       * Background terminal command that exited.
       */
      readonly type: 'command';

      /**
       * Codex item ID of the command execution.
       */
      readonly id: string;

      /**
       * Command line Codex executed.
       */
      readonly command: string;

      /**
       * Final status reported by Codex (e.g. `completed`, `failed`, `declined`).
       */
      readonly status: string;

      /**
       * Exit code of the command, if reported.
       */
      readonly exitCode?: number;

      /**
       * Aggregated stdout/stderr output of the command.
       */
      readonly output: string;
    }
  | {
      /**
       * Spawned sub-agent that finished, was interrupted, or failed.
       */
      readonly type: 'subAgent';

      /**
       * Codex thread ID of the sub-agent.
       */
      readonly agentThreadId: string;

      /**
       * Logical path of the sub-agent, when reported by `subAgentActivity`.
       */
      readonly agentPath?: string;

      /**
       * Terminal state of the sub-agent.
       */
      readonly status: 'completed' | 'interrupted' | 'failed';

      /**
       * Error message from the sub-agent thread's failed `turn/completed`, if any.
       */
      readonly error?: string;
    };

const MAX_OUTPUT_LINES = 40;
const MAX_OUTPUT_CHARS = 4_000;

/**
 * Returns the trailing lines of `text`, bounded by both line count and
 * character length so large background terminal logs stay concise in the
 * follow-up prompt.
 */
export function truncateOutputTail(options: {
  text: string;
  maxLines?: number;
  maxChars?: number;
}): string {
  const {
    text,
    maxLines = MAX_OUTPUT_LINES,
    maxChars = MAX_OUTPUT_CHARS,
  } = options;
  const trimmed = text.trimEnd();
  if (trimmed.length === 0) return '';

  const lines = trimmed.split('\n');
  let truncated = false;
  let selected = trimmed;
  if (lines.length > maxLines) {
    selected = lines.slice(-maxLines).join('\n');
    truncated = true;
  }
  if (selected.length > maxChars) {
    selected = selected.slice(-maxChars);
    truncated = true;
  }
  return truncated ? `...(truncated)\n${selected}` : selected;
}

/**
 * Formats one or more completed background terminals or sub-agents into a
 * follow-up message for Codex's next `turn/start` on the same thread.
 */
export function formatBackgroundWorkFollowUp(options: {
  completions: ReadonlyArray<CompletedBackgroundWork>;
}): string {
  const sections = options.completions.map(completion => {
    if (completion.type === 'command') {
      const exitPart =
        completion.exitCode != null
          ? `exit code ${completion.exitCode}`
          : `status ${completion.status}`;
      const tail = truncateOutputTail({ text: completion.output });
      const header = `Background command finished (${exitPart}): \`${completion.command}\``;
      return tail.length > 0 ? `${header}\nOutput:\n${tail}` : header;
    }

    const label =
      completion.agentPath != null
        ? `${completion.agentPath} (thread ${completion.agentThreadId})`
        : `thread ${completion.agentThreadId}`;
    const errorPart =
      completion.error != null && completion.error.length > 0
        ? `: ${completion.error}`
        : '';
    return `Background sub-agent ${label} ${completion.status}${errorPart}.`;
  });

  return `${sections.join('\n\n')}\n\nReview the completed background work above and respond with your update or continue as needed.`;
}
