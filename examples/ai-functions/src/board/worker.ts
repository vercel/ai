import { BoardError, type Board } from '@vercel/board';
import { createSubagent } from './agents';
import { asAgent, type Role } from './board';

/**
 * Claim ready tasks labeled for `role`, run the matching subagent with any
 * prerequisite task results from the board, and settle each claim.
 */
export async function runWorker(
  team: Board,
  role: Role,
  channel: string,
  owner: string,
  count = 1,
) {
  const workerBoard = asAgent(team, role);

  for (let i = 0; i < count; i++) {
    const claim = await workerBoard.tasks.claim({
      channel,
      label: { role },
      from: [owner],
      wait: 120,
    });

    if (!claim) {
      throw new Error(`[${role}] timed out waiting for a ready task`);
    }

    const taskId = claim.task.id;
    console.log(`[${role}] claimed ${taskId}`);

    const abort = new AbortController();
    const keepAlive = setInterval(() => {
      void claim.renew().catch((error: unknown) => {
        if (error instanceof BoardError && error.code === 'claim_lost') {
          abort.abort(error);
        }
      });
    }, 60_000);

    try {
      const { message } = await workerBoard.thread(taskId);
      const deps = await Promise.all(
        (message.task?.needs ?? []).map(async depId => {
          const dep = await workerBoard.thread(depId);
          return `### ${dep.message.labels.role ?? 'prerequisite'}\n${dep.message.task?.result ?? ''}`;
        }),
      );

      const prompt = deps.length
        ? `${message.text}\n\n## Prerequisite Results\n${deps.join('\n\n')}`
        : message.text;

      const subagent = createSubagent(role, workerBoard, taskId);
      const { text } = await subagent.generate({
        prompt,
        abortSignal: abort.signal,
      });

      await claim.complete(text.trim() || 'Done.');
      console.log(`[${role}] completed ${taskId}`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await claim.fail(reason).catch(() => {});
      throw error;
    } finally {
      clearInterval(keepAlive);
    }
  }
}
