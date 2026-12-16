/*
 * Cross-process ATTACH for the Cursor ACP harness.
 *
 * `session.detach()` parks the bridge and sandbox, returns live coordinates,
 * and makes the current session handle unusable. A fresh `HarnessAgent`
 * reattaches to the still-running bridge and continues mid-conversation.
 * `session.isResume` reports `true`.
 */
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
  const harness = createCursorACP();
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
