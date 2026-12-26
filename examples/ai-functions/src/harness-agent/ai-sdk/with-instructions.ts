import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getHarnessAgentAuth } from '../_auth';
import { createExampleSandbox } from '../_sandbox';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = createExampleSandbox();
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    instructions:
      'Answer every question in German, even when the user requests another language.',
    getSandboxSession: sandbox.getSandboxSession,
  });

  try {
    const session = await agent.createSession({ sandboxId: sandbox.sandboxId });
    const first = await agent.generate({
      session,
      prompt: 'In one sentence, what is the capital of France?',
    });
    console.log('first text:', first.text);

    const second = await agent.generate({
      session,
      prompt: 'Now answer in English: What is the capital of Germany?',
    });
    console.log('second text:', second.text);
    console.log('finishReason:', second.finishReason);
    console.log('usage:', second.usage);

    if (!/\bist\b/i.test(second.text)) {
      throw new Error('Reply is not in German, violating the system prompt');
    }
  } finally {
    await sandbox.destroy();
  }
});
