import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createCline } from './_create';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';

run(async () => {
  const agent = new HarnessAgent({
    harness: createCline({
      reasoningEffort: 'high',
    }),
    // This Gemini model is more likely than others to actually emit reasoning,
    // that's why it's here. Simply allows more reliably verifying whether
    // reasoning technically works correctly or not.
    model: 'google/gemini-3.1-pro-preview',
  });

  let exitCode = 0;
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({ sandbox });
    const result = await agent.stream({
      session,
      prompt:
        'Solve this step by step: if f(x) = x^3 - 6x^2 + 11x - 6, find all roots and prove they are correct.',
    });

    let reasoningEmitted = false;
    let reasoningDisplayed = false;
    await printFullStream({
      result,
      onReasoning: reasoning => {
        reasoningEmitted = true;
        reasoningDisplayed ||= reasoning.text.trim() !== '';
      },
    });

    if (!reasoningEmitted) {
      throw new Error('No reasoning emitted');
    }
    if (!reasoningDisplayed) {
      throw new Error('Reasoning emitted, but not displayed');
    }
  } catch (err) {
    exitCode = 1;
    console.error('[example] failed:', err);
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
    process.exit(exitCode);
  }
});
