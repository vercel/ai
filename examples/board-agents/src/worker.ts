import { BoardError, type Board, type ClaimedTask } from '@vercel/board';
import type { LanguageModel } from 'ai';
import { createSubagent, DEFAULT_MODEL } from './agents';
import { asAgent, WORK_CHANNEL, type SubagentRole } from './board';

export interface SubagentWorkerOptions {
  /** Base board handle. The worker derives a narrowed profile handle via `asAgent`. */
  team: Board;
  /** Subagent role to run; matches tasks labeled `role=<role>`. */
  role: SubagentRole;
  /** Profile name written to the board (defaults to `role`, e.g. `researcher-1` for pools). */
  profile?: string;
  /** Channel or subtree (with trailing `/`) to claim ready tasks from. Defaults to `work/`. */
  channel?: string;
  /** Seconds to long-poll for the next ready task before stopping (0 checks once). */
  waitSeconds?: number;
  /** Maximum number of tasks to handle before returning. Defaults to Infinity. */
  maxTasks?: number;
  /** Claim lease duration in seconds (Vercel Board caps leases at 300s). */
  leaseSeconds?: number;
  /** Optional actor IDs of other task owners whose tasks this worker may claim. */
  from?: string[];
  /** Model passed to the subagent `ToolLoopAgent`. */
  model?: LanguageModel;
  /** AbortSignal for graceful shutdown (releases any in-flight claim). */
  signal?: AbortSignal;
  /** Optional callback for progress logs. */
  onEvent?: (message: string) => void;
}

export interface CompletedWorkerTask {
  taskId: string;
  role: SubagentRole;
  profile: string;
  result: string;
}

/**
 * Build the prompt passed to a subagent from the claimed task's thread and any
 * completed prerequisite tasks referenced in `task.needs`.
 */
async function buildTaskPrompt(
  workerBoard: Board,
  claim: ClaimedTask,
): Promise<string> {
  const { message, replies } = await workerBoard.thread(claim.task.id);
  const sections: string[] = [
    `# Board Task ${message.id}`,
    `## Brief\n${message.text}`,
  ];

  const needs = message.task?.needs ?? [];
  if (needs.length > 0) {
    const prerequisites = await Promise.all(
      needs.map(async depId => {
        const dep = await workerBoard.thread(depId);
        const role = dep.message.labels.role ?? 'worker';
        const outcome =
          dep.message.task?.result ??
          dep.replies.at(-1)?.text ??
          '(no result recorded)';
        return `### Prerequisite ${depId} (${role})\nBrief: ${dep.message.text}\nResult:\n${outcome}`;
      }),
    );
    sections.push(`## Prerequisite Results\n${prerequisites.join('\n\n')}`);
  }

  if (replies.length > 0) {
    const history = replies
      .map(reply => `- ${reply.author?.name ?? reply.by.actor}: ${reply.text}`)
      .join('\n');
    sections.push(`## Existing Thread Replies\n${history}`);
  }

  return sections.join('\n\n');
}

/**
 * Run a subagent worker loop that claims ready tasks matching `role`, executes
 * an AI SDK `ToolLoopAgent` for each task while renewing the claim lease, and
 * settles the task (`complete`, `fail`, or `release` on abort).
 */
export async function runSubagentWorker(
  options: SubagentWorkerOptions,
): Promise<CompletedWorkerTask[]> {
  const {
    team,
    role,
    profile = role,
    channel = `${WORK_CHANNEL}/`,
    waitSeconds = 30,
    maxTasks = Number.POSITIVE_INFINITY,
    leaseSeconds = 120,
    from,
    model = DEFAULT_MODEL,
    signal,
    onEvent = () => {},
  } = options;

  const workerBoard = asAgent(team, profile);
  const completed: CompletedWorkerTask[] = [];

  while (completed.length < maxTasks) {
    if (signal?.aborted) {
      break;
    }
    const claim = await workerBoard.tasks.claim(
      {
        channel,
        label: { role },
        wait: waitSeconds,
        lease: leaseSeconds,
        ...(from?.length ? { from } : {}),
      },
      signal ? { signal } : undefined,
    );

    if (!claim) {
      break;
    }

    const taskId = claim.task.id;
    onEvent(`[${profile}] claimed task ${taskId}`);

    const taskAbort = new AbortController();
    const onParentAbort = () => taskAbort.abort(signal?.reason);
    signal?.addEventListener('abort', onParentAbort, { once: true });

    // Renew the claim at one third of its lease so long-running agent loops
    // keep ownership, and abort the agent if the lease is lost.
    const renewEveryMs = Math.max(
      10_000,
      Math.floor((leaseSeconds * 1000) / 3),
    );
    const renewTimer = setInterval(() => {
      void claim.renew(leaseSeconds).catch((error: unknown) => {
        if (error instanceof BoardError && error.code === 'claim_lost') {
          onEvent(`[${profile}] lost claim on ${taskId}; aborting run`);
          taskAbort.abort(error);
        }
      });
    }, renewEveryMs);
    renewTimer.unref?.();

    try {
      const prompt = await buildTaskPrompt(workerBoard, claim);
      const subagent = createSubagent(role, workerBoard, taskId, model);

      const { text } = await subagent.generate({
        prompt,
        abortSignal: taskAbort.signal,
      });

      const resultText = text.trim() || 'Task completed.';
      await claim.complete(resultText);
      onEvent(`[${profile}] completed task ${taskId}`);

      completed.push({
        taskId,
        role,
        profile,
        result: resultText,
      });
    } catch (error) {
      if (signal?.aborted) {
        // Release the task back to `ready` so another worker can pick it up.
        await claim.release().catch(() => {});
        onEvent(`[${profile}] released task ${taskId} on shutdown`);
        break;
      }

      if (error instanceof BoardError && error.code === 'claim_lost') {
        onEvent(`[${profile}] stopped task ${taskId} after losing claim`);
        continue;
      }

      const reason = error instanceof Error ? error.message : String(error);
      await claim.fail(reason).catch(() => {});
      onEvent(`[${profile}] failed task ${taskId}: ${reason}`);
    } finally {
      clearInterval(renewTimer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  return completed;
}
