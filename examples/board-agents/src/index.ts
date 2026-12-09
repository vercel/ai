import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import type { Board } from '@vercel/board';
import type { LanguageModel } from 'ai';
import { createLeadAgent, DEFAULT_MODEL } from './agents';
import {
  asAgent,
  createBoard,
  SUBAGENT_ROLES,
  WORK_CHANNEL,
  type SubagentRole,
} from './board';
import { runSubagentWorker, type CompletedWorkerTask } from './worker';

export interface RunBoardWorkflowOptions {
  team: Board;
  goal: string;
  /** Channel for this run (defaults to a fresh subchannel under `work/`). */
  channel?: string;
  /** Wait timeout in seconds for each subagent worker waiting on dependencies. */
  workerWaitSeconds?: number;
  /** Model for the lead agent (defaults to `DEFAULT_MODEL`). */
  leadModel?: LanguageModel;
  /** Optional per-role model overrides for subagents (defaults to `DEFAULT_MODEL`). */
  subagentModels?: Partial<Record<SubagentRole, LanguageModel>>;
  onEvent?: (message: string) => void;
}

export interface RunBoardWorkflowResult {
  channel: string;
  planSummary: string;
  completedTasks: CompletedWorkerTask[];
  finalSummary: string;
}

/**
 * End-to-end multi-agent workflow over Vercel Board:
 * 1. The lead agent creates a dependent task plan (`research` -> `draft` -> `review`).
 * 2. Specialized subagent workers run concurrently, claiming ready tasks for their role
 *    as upstream dependencies complete.
 * 3. The lead agent reads the completed board tasks and returns the final summary.
 */
export async function runBoardWorkflow(
  options: RunBoardWorkflowOptions,
): Promise<RunBoardWorkflowResult> {
  const {
    team,
    goal,
    channel = `${WORK_CHANNEL}/run-${randomUUID().slice(0, 8)}`,
    workerWaitSeconds = 60,
    leadModel = DEFAULT_MODEL,
    subagentModels = {},
    onEvent = () => {},
  } = options;

  const leadBoard = asAgent(team, 'lead');
  const { principal: leadOwner } = await leadBoard.me();
  const lead = createLeadAgent(leadBoard, channel, leadModel);

  onEvent(`[lead] planning tasks in #${channel}...`);
  const plan = await lead.generate({
    prompt: `Plan the work for this goal and queue the tasks on the board:\n\n${goal}`,
  });

  const { tasks: openTasks } = await leadBoard.tasks.list({
    channel,
    state: 'open',
  });

  if (openTasks.length === 0) {
    throw new Error(`Lead agent did not create any tasks in #${channel}.`);
  }

  // Count how many tasks each subagent role needs to process in this run so
  // every worker exits as soon as its work is done.
  const countsByRole = new Map<SubagentRole, number>();
  for (const { message } of openTasks) {
    const role = message.labels.role as SubagentRole | undefined;
    if (role && SUBAGENT_ROLES.includes(role)) {
      countsByRole.set(role, (countsByRole.get(role) ?? 0) + 1);
    }
  }

  onEvent(
    `[lead] queued ${openTasks.length} tasks: ${openTasks
      .map(
        ({ message }) =>
          `${message.id} (${message.labels.role}, ${message.task?.state})`,
      )
      .join(', ')}`,
  );

  // Start all subagent workers concurrently. Downstream workers block in
  // `tasks.claim({ wait })` until upstream prerequisites complete.
  const workerResults = await Promise.all(
    SUBAGENT_ROLES.flatMap(role => {
      const count = countsByRole.get(role) ?? 0;
      if (count === 0) return [];
      return [
        runSubagentWorker({
          team,
          role,
          channel,
          waitSeconds: workerWaitSeconds,
          maxTasks: count,
          from: [leadOwner],
          model: subagentModels[role] ?? DEFAULT_MODEL,
          onEvent,
        }),
      ];
    }),
  );

  const completedTasks = workerResults.flat();

  onEvent('[lead] all subagents finished; summarizing results...');
  const summary = await lead.generate({
    prompt: `All subagent tasks in #${channel} have finished. Inspect the completed tasks with \`listTasks\` (and \`readThread\` if needed) and deliver the final polished result for the user's goal:\n\n${goal}`,
  });

  return {
    channel,
    planSummary: plan.text,
    completedTasks,
    finalSummary: summary.text,
  };
}

async function main() {
  const goal =
    process.argv.slice(2).join(' ').trim() ||
    'Write a concise developer tip explaining how AI SDK ToolLoopAgent uses tool calls and stop conditions.';

  const { team, close } = createBoard();

  try {
    const result = await runBoardWorkflow({
      team,
      goal,
      onEvent: message => console.log(message),
    });

    console.log('\n=== Final Result ===\n');
    console.log(result.finalSummary);
    console.log(
      `\nInspect the full audit log with: vercel board tasks ${result.channel} --state all`,
    );
  } finally {
    await close();
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  void main().catch(error => {
    console.error(error);
    process.exit(1);
  });
}
