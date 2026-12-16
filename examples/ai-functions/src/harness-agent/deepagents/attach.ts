import {
  HarnessAgent,
  type HarnessAgentResumeSessionState,
} from '@ai-sdk/harness/agent';
import { createDeepAgents } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox } from 'ai';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

// Cross-process ATTACH: detach parks the live bridge + sandbox and returns
// coordinates; a fresh HarnessAgent reattaches and continues mid-conversation
// (the in-memory conversation survives because the bridge stays alive).
run(async () => {
  const harness = createDeepAgents();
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
      const agent = new HarnessAgent({ harness });
      const session = await agent.createSession({
        sandbox: activeSandbox,
      });
      sessionId = session.sessionId;
      console.log('--- turn 1 ---');
      const result = await agent.stream({
        session,
        prompt: 'My name is Felix. Remember it.',
      });
      await printFullStream({ result });
      resumeState = await session.detach();
      console.log('[handle] live coords:');
    }

    {
      activeSandbox = await experimental_getSandbox({
        provider: vercelSandbox,
        sandboxId: sandboxName,
      });
      await activeSandbox.resume();
      const agent = new HarnessAgent({ harness });
      const session = await agent.createSession({
        sandbox: activeSandbox,
        sessionId,
        resumeFrom: resumeState,
      });
      console.log('--- turn 2 ---');
      if (!session.isResume) {
        throw new Error('expected resumed session');
      }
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
      await session.destroy();
      if (!secondTurnText.includes('Felix')) {
        throw new Error(
          'Second turn did not retain context from previous turn',
        );
      }
    }

    process.exitCode = 0;
  } finally {
    await activeSandbox.delete();
  }
});
