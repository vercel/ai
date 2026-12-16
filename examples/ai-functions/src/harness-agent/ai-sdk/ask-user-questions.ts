import type {
  HarnessV2QuestionsToolInput,
  HarnessV2QuestionsToolOutput,
} from '@ai-sdk/harness';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  experimental_getSandbox,
  type ModelMessage,
} from 'ai';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
  });
  try {
    const agent = new HarnessAgent({
      harness: createAiSdk({
        tools: createAiSdkBuiltinTools(),
      }),
      auth: getHarnessAgentAuth(),
      getSandboxSession: async ({ sandboxId, abortSignal }) => {
        const sandbox = await experimental_getSandbox({
          provider: vercelSandbox,
          sandboxId,
          abortSignal,
        });
        await sandbox.resume({ abortSignal });
        return sandbox;
      },
    });

    const session = await agent.createSession({ sandbox });
    const prompt =
      'Use your built-in question tool to ask me a 3-question quiz about movie trivia. Do not continue until I answer, then tell me my score.';
    const messages: ModelMessage[] = [{ role: 'user', content: prompt }];

    let response = await agent.generate({
      session,
      prompt,
    });
    let questionCallCount = 0;

    for (
      let round = 0;
      round < 6 && response.stoppedBy === 'tool-without-execute';
      round++
    ) {
      const questionCalls = response.toolCalls.filter(
        call => call.toolName === 'askUserQuestions',
      );
      if (questionCalls.length === 0) {
        throw new Error(
          `Expected askUserQuestions tool call when stoppedBy='tool-without-execute', got: ${response.toolCalls.map(c => c.toolName).join(', ')}`,
        );
      }

      messages.push({
        role: 'assistant',
        content: questionCalls.map(call => ({
          type: 'tool-call' as const,
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          input: call.input,
        })),
      });

      const toolResults = questionCalls.map(call => {
        questionCallCount += 1;
        const input = call.input as HarnessV2QuestionsToolInput;
        const answers: Record<
          string,
          { optionIds: string[]; freeform?: string }
        > = Object.create(null);

        for (const question of input.questions) {
          const firstOption = question.options?.[0];
          if (firstOption != null) {
            answers[question.id] = { optionIds: [firstOption.id] };
          } else {
            answers[question.id] = { optionIds: [], freeform: 'The Matrix' };
          }
        }

        const output: HarnessV2QuestionsToolOutput = {
          action: 'answered',
          answers,
        };
        return {
          type: 'tool-result' as const,
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          output: { type: 'json' as const, value: output },
        };
      });

      messages.push({
        role: 'tool',
        content: toolResults,
      });

      response = await agent.generate({
        session,
        messages,
      });
    }

    console.log(
      `Completed after ${questionCallCount} askUserQuestions call(s). Final text:`,
      response.text,
    );
    if (questionCallCount === 0) {
      throw new Error('Expected askUserQuestions to be called at least once.');
    }
    if (response.stoppedBy !== 'model') {
      throw new Error(`Expected stoppedBy='model', got ${response.stoppedBy}`);
    }
  } finally {
    await sandbox.delete();
  }
});
