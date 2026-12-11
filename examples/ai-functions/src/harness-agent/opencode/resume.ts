/*
 * Cross-process resume smoke test for the OpenCode harness.
 *
 * Within a single Node process this example simulates the REST-server
 * flow: turn 1 runs, the session is stopped, the agent reference is dropped,
 * and a fresh `HarnessAgent` instance picks the conversation back up using
 * the persisted `HarnessAgentResumeSessionState`. The resume payload carries
 * the OpenCode session id so the bridge can reconnect the second turn to the
 * existing OpenCode session and the model remembers the name from turn 1.
 */
import {
  HarnessAgent,
  type HarnessAgentResumeSessionState,
} from '@ai-sdk/harness/agent';
import { createOpenCode } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox } from 'ai';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

const openCode = createOpenCode();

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
    // Turn 1: introduce the name.
    let sessionId: string;
    let resumeState: HarnessAgentResumeSessionState;
    {
      const agent = new HarnessAgent({ harness: openCode });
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
      resumeState = await session.stop();
      console.log('\n[stopped] resume state:');
    }

    // Turn 2: a new agent resumes with the persisted state and reattached sandbox.
    {
      activeSandbox = await experimental_getSandbox({
        provider: vercelSandbox,
        sandboxId: sandboxName,
      });
      await activeSandbox.resume();
      const agent = new HarnessAgent({ harness: openCode });
      const session = await agent.createSession({
        sandbox: activeSandbox,
        sessionId,
        resumeFrom: resumeState,
      });
      console.log('\n--- turn 2 (resumed) ---');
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
