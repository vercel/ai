import type { Board } from '@vercel/board';
import { ToolLoopAgent, isStepCount, tool } from 'ai';
import { z } from 'zod';
import { ROLES, type Role } from './board';

const MODEL = 'anthropic/claude-sonnet-5.5';

const ROLE_INSTRUCTIONS: Record<Role, string> = {
  researcher:
    'You are a researcher. Post a short one-line plan with replyToTask, then return concise technical research notes covering the brief.',
  writer:
    'You are a technical writer. Post a short progress note with replyToTask, then write a clear deliverable based on the prerequisite research.',
  reviewer:
    'You are a reviewer. Post your review findings with replyToTask, then return the final polished deliverable with any fixes applied.',
};

export function createLeadAgent(leadBoard: Board, channel: string) {
  return new ToolLoopAgent({
    model: MODEL,
    stopWhen: isStepCount(6),
    instructions: `You coordinate specialized subagents on Vercel Board.
When given a goal, call createTaskPlan once with 3 dependent tasks:
1. key: "research", role: "researcher"
2. key: "draft", role: "writer", needs: ["research"]
3. key: "review", role: "reviewer", needs: ["draft"]
Make each brief self-contained. When asked to summarize, call listTasks and return the final result.`,
    tools: {
      createTaskPlan: tool({
        description: 'Create dependent tasks on the board in one atomic batch.',
        inputSchema: z.object({
          tasks: z
            .array(
              z.object({
                key: z.string().min(1),
                role: z.enum(ROLES),
                brief: z.string().min(1),
                needs: z.array(z.string().min(1)).optional(),
              }),
            )
            .min(1)
            .max(14),
        }),
        execute: async ({ tasks }) => {
          const created = await leadBoard.tasks.createMany(
            channel,
            tasks.map(t => ({
              key: t.key,
              text: t.brief,
              labels: { role: t.role },
              needs: t.needs?.map(key => ({ key })),
            })),
          );

          return created.map((msg, i) => ({
            id: msg.id,
            key: tasks[i].key,
            role: msg.labels.role,
            state: msg.task?.state,
          }));
        },
      }),

      listTasks: tool({
        description: 'List all tasks in this channel and their results.',
        inputSchema: z.object({}),
        execute: async () => {
          const { tasks } = await leadBoard.tasks.list({
            channel,
            state: 'all',
          });

          return tasks.map(({ message }) => ({
            id: message.id,
            role: message.labels.role,
            state: message.task?.state,
            result: message.task?.result ?? null,
          }));
        },
      }),
    },
  });
}

export function createSubagent(role: Role, workerBoard: Board, taskId: string) {
  return new ToolLoopAgent({
    model: MODEL,
    stopWhen: isStepCount(5),
    instructions: ROLE_INSTRUCTIONS[role],
    tools: {
      replyToTask: tool({
        description: 'Post a progress update in the current task thread.',
        inputSchema: z.object({ message: z.string().min(1) }),
        execute: async ({ message }) => {
          const posted = await workerBoard.reply(taskId, message);
          return { messageId: posted.id };
        },
      }),
    },
  });
}
