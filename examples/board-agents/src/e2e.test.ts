import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { createBoard } from './board';
import { runBoardWorkflow } from './index';

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: {
    total: 20,
    text: 20,
    reasoning: undefined,
  },
};

function toolCallResult(
  toolCallId: string,
  toolName: string,
  input: Record<string, unknown>,
) {
  return {
    content: [
      {
        type: 'tool-call' as const,
        toolCallId,
        toolName,
        input: JSON.stringify(input),
      },
    ],
    finishReason: { unified: 'tool-calls' as const, raw: 'tool_calls' },
    usage,
    warnings: [],
  };
}

function textResult(text: string) {
  return {
    content: [{ type: 'text' as const, text }],
    finishReason: { unified: 'stop' as const, raw: 'stop' },
    usage,
    warnings: [],
  };
}

describe('Vercel Board + AI SDK subagents e2e', () => {
  it('plans dependent tasks on the board, runs subagent workers in dependency order, and summarizes results', async () => {
    const { team, close } = createBoard({
      name: 'e2e-test',
      useLocal: true,
      memory: true,
    });

    const executionOrder: string[] = [];
    let writerPromptSeen = '';
    let reviewerPromptSeen = '';

    const leadModel = new MockLanguageModelV4({
      doGenerate: [
        // Step 1: Lead calls createTaskPlan with a 3-stage DAG
        toolCallResult('call-plan', 'createTaskPlan', {
          tasks: [
            {
              key: 'research',
              role: 'researcher',
              brief: 'Gather core facts about ToolLoopAgent and stopWhen.',
            },
            {
              key: 'draft',
              role: 'writer',
              brief: 'Draft a short tip based on the research notes.',
              needs: ['research'],
            },
            {
              key: 'review',
              role: 'reviewer',
              brief: 'Review the draft for clarity and accuracy.',
              needs: ['draft'],
            },
          ],
        }),
        // Step 2: Lead confirms the plan
        textResult('Queued 3 dependent tasks: research -> draft -> review.'),
        // Step 3: Lead inspects finished tasks with listTasks
        toolCallResult('call-list', 'listTasks', { state: 'all' }),
        // Step 4: Lead synthesizes final output
        textResult(
          'Final summary: ToolLoopAgent runs tools in a loop until stopWhen (such as isStepCount(20)) is reached.',
        ),
      ],
    });

    const researcherModel = new MockLanguageModelV4({
      doGenerate: async () => {
        if (researcherModel.doGenerateCalls.length === 1) {
          executionOrder.push('researcher');
          return toolCallResult('call-r-reply', 'replyToTask', {
            message: 'Plan: collect ToolLoopAgent loop and stopWhen facts.',
          });
        }
        return textResult(
          'Research notes: ToolLoopAgent defaults to stopWhen: isStepCount(20) and executes tool calls in sequence.',
        );
      },
    });

    const writerModel = new MockLanguageModelV4({
      doGenerate: async options => {
        if (writerModel.doGenerateCalls.length === 1) {
          executionOrder.push('writer');
          writerPromptSeen = JSON.stringify(options.prompt);
          return toolCallResult('call-w-reply', 'replyToTask', {
            message: 'Drafting tip from prerequisite research notes.',
          });
        }
        return textResult(
          'Draft tip: Configure ToolLoopAgent with tools and stopWhen: isStepCount(n) to bound agent loops.',
        );
      },
    });

    const reviewerModel = new MockLanguageModelV4({
      doGenerate: async options => {
        if (reviewerModel.doGenerateCalls.length === 1) {
          executionOrder.push('reviewer');
          reviewerPromptSeen = JSON.stringify(options.prompt);
          return toolCallResult('call-rev-reply', 'replyToTask', {
            message: 'Verified accuracy and clarity of the draft.',
          });
        }
        return textResult(
          'Reviewed tip: Use ToolLoopAgent with typed tools and stopWhen: isStepCount(n) to control loop depth cleanly.',
        );
      },
    });

    try {
      const result = await runBoardWorkflow({
        team,
        channel: 'work/e2e',
        goal: 'Explain how ToolLoopAgent uses stop conditions.',
        workerWaitSeconds: 10,
        leadModel,
        subagentModels: {
          researcher: researcherModel,
          writer: writerModel,
          reviewer: reviewerModel,
        },
      });

      // Dependency order enforced by Vercel Board (`needs`)
      expect(executionOrder).toEqual(['researcher', 'writer', 'reviewer']);
      expect(result.completedTasks).toHaveLength(3);

      // Downstream subagents automatically received upstream task results
      expect(writerPromptSeen).toContain('ToolLoopAgent defaults to stopWhen');
      expect(reviewerPromptSeen).toContain(
        'Configure ToolLoopAgent with tools',
      );

      // Every task on the board reached `completed` with its thread reply recorded
      const { tasks } = await team.tasks.list({
        channel: 'work/e2e',
        state: 'all',
      });
      expect(tasks).toHaveLength(3);
      for (const summary of tasks) {
        expect(summary.message.task?.state).toBe('completed');
        expect(summary.message.task?.result).toBeTruthy();
        expect(summary.replies).toBeGreaterThanOrEqual(1);
      }

      expect(result.finalSummary).toContain('ToolLoopAgent');
    } finally {
      await close();
    }
  });
});
