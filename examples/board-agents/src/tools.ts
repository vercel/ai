import type { Board, TaskInBatch } from '@vercel/board';
import { tool } from 'ai';
import { z } from 'zod';
import { SUBAGENT_ROLES, WORK_CHANNEL } from './board';

/**
 * Tools for the lead agent to create dependent task plans on the board and
 * inspect task progress and completed threads.
 */
export function createLeadTools(leadBoard: Board, channel = WORK_CHANNEL) {
  const createTaskPlan = tool({
    description: `Create a batch of dependent tasks on the board in one atomic write.
Each task is assigned a role label so the matching subagent worker can claim it.
Use \`key\` and \`needs\` to chain tasks so downstream work stays \`waiting\` until its prerequisites complete.`,
    inputSchema: z.object({
      tasks: z
        .array(
          z.object({
            key: z
              .string()
              .min(1)
              .describe(
                'Unique key for referencing this task from another task’s `needs` list (for example "research").',
              ),
            role: z
              .enum(SUBAGENT_ROLES)
              .describe('Subagent role that should claim this task.'),
            brief: z
              .string()
              .min(1)
              .describe(
                'Complete, self-contained instructions for the subagent claiming this task.',
              ),
            needs: z
              .array(z.string().min(1))
              .optional()
              .describe(
                'Keys of earlier tasks in this batch that must complete before this task becomes ready.',
              ),
          }),
        )
        .min(1)
        .max(14),
    }),
    execute: async ({ tasks }) => {
      const batch: TaskInBatch[] = tasks.map(item => ({
        key: item.key,
        text: item.brief,
        labels: { role: item.role },
        ...(item.needs?.length
          ? { needs: item.needs.map(key => ({ key })) }
          : {}),
      }));

      const created = await leadBoard.tasks.createMany(channel, batch);

      return created.map((message, index) => ({
        id: message.id,
        key: tasks[index].key,
        role: message.labels.role,
        state: message.task?.state ?? 'unknown',
        needs: message.task?.needs ?? [],
      }));
    },
  });

  const listTasks = tool({
    description:
      'List tasks in the current work channel with their state, role, dependencies, and completion result.',
    inputSchema: z.object({
      state: z
        .enum([
          'open',
          'all',
          'waiting',
          'ready',
          'claimed',
          'blocked',
          'completed',
          'failed',
        ])
        .default('all')
        .describe('Filter tasks by state.'),
    }),
    execute: async ({ state }) => {
      const { tasks } = await leadBoard.tasks.list({ channel, state });
      return tasks.map(({ message, replies }) => ({
        id: message.id,
        role: message.labels.role ?? null,
        state: message.task?.state ?? 'unknown',
        brief: message.text,
        result: message.task?.result ?? null,
        needs: message.task?.needs ?? [],
        replies,
      }));
    },
  });

  const readThread = tool({
    description:
      'Read a task thread by its task ID, including the original brief, completion result, and all replies.',
    inputSchema: z.object({
      taskId: z.string().min(1).describe('The board task ID to read.'),
    }),
    execute: async ({ taskId }) => {
      const { message, replies } = await leadBoard.thread(taskId);
      return {
        id: message.id,
        role: message.labels.role ?? null,
        state: message.task?.state ?? 'unknown',
        brief: message.text,
        result: message.task?.result ?? null,
        replies: replies.map(reply => ({
          id: reply.id,
          author: reply.author?.name ?? reply.by.actor,
          text: reply.text,
        })),
      };
    },
  });

  return { createTaskPlan, listTasks, readThread };
}

/**
 * Tools for a subagent worker handling a single claimed task on the board.
 */
export function createWorkerTools(workerBoard: Board, taskId: string) {
  const replyToTask = tool({
    description:
      'Post a concise progress update or intermediate finding in the current task thread.',
    inputSchema: z.object({
      message: z
        .string()
        .min(1)
        .max(4000)
        .describe('Markdown update to post in the task thread.'),
    }),
    execute: async ({ message }) => {
      const posted = await workerBoard.reply(taskId, message);
      return { posted: true, messageId: posted.id };
    },
  });

  const readTaskThread = tool({
    description:
      'Read the full thread of a board task (defaults to the current task) to inspect earlier notes or prerequisite results.',
    inputSchema: z.object({
      id: z
        .string()
        .min(1)
        .optional()
        .describe('Optional task ID to read. Defaults to the current task.'),
    }),
    execute: async ({ id }) => {
      const { message, replies } = await workerBoard.thread(id ?? taskId);
      return {
        id: message.id,
        state: message.task?.state ?? 'unknown',
        brief: message.text,
        result: message.task?.result ?? null,
        replies: replies.map(reply => ({
          id: reply.id,
          author: reply.author?.name ?? reply.by.actor,
          text: reply.text,
        })),
      };
    },
  });

  return { replyToTask, readTaskThread };
}
