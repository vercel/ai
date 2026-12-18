import { randomUUID } from 'node:crypto';
import { run } from '../lib/run';
import { createLeadAgent } from './agents';
import { asAgent, createBoard, ROLES, WORK_CHANNEL } from './board';
import { runWorker } from './worker';

run(async () => {
  const goal =
    process.argv.slice(2).join(' ').trim() ||
    'Write a concise developer tip explaining how AI SDK ToolLoopAgent uses tools and stopWhen.';

  const channel = `${WORK_CHANNEL}/run-${randomUUID().slice(0, 8)}`;
  const { team, close } = createBoard();

  try {
    const leadBoard = asAgent(team, 'lead');
    const { principal: owner } = await leadBoard.me();
    const lead = createLeadAgent(leadBoard, channel);

    // 1. Lead breaks the goal into dependent tasks on the board.
    console.log(`[lead] planning tasks in #${channel}...`);
    await lead.generate({ prompt: `Plan tasks for this goal:\n\n${goal}` });

    const { tasks: queued } = await leadBoard.tasks.list({
      channel,
      state: 'open',
    });
    if (queued.length === 0) {
      throw new Error(`Lead did not create any tasks in #${channel}.`);
    }

    // 2. Run subagent workers concurrently; board dependencies control order.
    await Promise.all(
      ROLES.flatMap(role => {
        const count = queued.filter(
          ({ message }) => message.labels.role === role,
        ).length;
        return count > 0 ? [runWorker(team, role, channel, owner, count)] : [];
      }),
    );

    // 3. Confirm every task completed, then ask the lead to summarize.
    const { tasks: allTasks } = await leadBoard.tasks.list({
      channel,
      state: 'all',
    });
    const incomplete = allTasks.filter(
      ({ message }) => message.task?.state !== 'completed',
    );
    if (incomplete.length > 0) {
      throw new Error(`${incomplete.length} task(s) did not complete.`);
    }

    const { text } = await lead.generate({
      prompt: `Inspect the completed tasks with listTasks and return the final result for:\n\n${goal}`,
    });

    console.log('\n=== Final Result ===\n');
    console.log(text);
    console.log(
      `\nInspect the board: vercel board tasks ${channel} --state all`,
    );
  } finally {
    await close();
  }
});
