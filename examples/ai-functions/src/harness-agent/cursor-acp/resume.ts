import {
  HarnessAgent,
  type HarnessAgentResumeSessionState,
} from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox } from 'ai';
import { createCursorACP } from './_create';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const sandboxName = `harness-${crypto.randomUUID()}`;
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    ports: [4319],
    timeout: 10 * 60 * 1000,
    providerOptions: {
      vercel: {
        name: sandboxName,
        runtime: 'node24',
      },
    },
  });
  let activeSandbox = sandbox;
  try {
    let sessionId: string;
    let resumeState: HarnessAgentResumeSessionState;
    {
      const agent = new HarnessAgent({
        harness: createCursorACP(),
      });
      const session = await agent.createSession({
        sandbox: activeSandbox,
      });
      sessionId = session.sessionId;
      const result = await agent.stream({
        session,
        prompt: 'My name is Felix. Remember it.',
      });
      await printFullStream({ result });
      resumeState = await session.stop();
    }

    activeSandbox = await experimental_getSandbox({
      provider: vercelSandbox,
      sandboxId: sandboxName,
    });
    await activeSandbox.resume();
    const agent = new HarnessAgent({
      harness: createCursorACP(),
    });
    const session = await agent.createSession({
      sandbox: activeSandbox,
      sessionId,
      resumeFrom: resumeState,
    });
    try {
      const result = await agent.stream({
        session,
        prompt: 'What is my name? Answer in one word.',
      });
      let secondTurnText = '';
      await printFullStream({
        result,
        onText: text => {
          secondTurnText += text.text;
        },
      });
      if (!secondTurnText.includes('Felix')) {
        throw new Error(
          'Second turn did not retain context from previous turn',
        );
      }
    } finally {
      await session.destroy();
    }
  } finally {
    await activeSandbox.delete();
  }
});
