/*
 * Cross-process resume smoke test for HarnessV2.
 *
 * Within a single Node process this example simulates the REST-server
 * flow: turn 1 runs against one `InMemoryWorld` and `HarnessAgent`, its
 * run state is exported as JSON, and a fresh `InMemoryWorld` and
 * `HarnessAgent` seed that checkpoint and resume the session with a
 * reattached sandbox.
 */
import { HarnessAgent, InMemoryWorld } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code-v2';
import type { JSONValue } from '@ai-sdk/provider';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { getHarnessAgentAuth } from '../_auth';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const sandboxName = `harness-${crypto.randomUUID()}`;
  const sandboxSession = await createVercelNetworkSandboxSession({
    sandboxId: sandboxName,
    runtime: 'node24',
    timeout: 10 * 60 * 1000,
  });
  let activeSandboxSession = sandboxSession;
  try {
    let runId: string;
    let checkpoint: JSONValue;
    {
      const world = new InMemoryWorld();
      const agent = new HarnessAgent({
        auth: getHarnessAgentAuth(),
        harness: createClaudeCode(),
        world,
        getSandboxSession: ({ sandboxId }) =>
          resumeVercelNetworkSandboxSession({ sandboxId }),
      });
      const session = await agent.createSession({
        sandboxSession: activeSandboxSession,
      });
      runId = session.runId;
      console.log('--- turn 1 ---');
      const result = await agent.stream({
        session,
        prompt: 'My name is Felix. Remember it.',
      });
      await printFullStream({ result });
      checkpoint = await world.exportJson({ runId });
      console.log(
        '[exported] checkpoint size:',
        JSON.stringify(checkpoint).length,
      );
    }

    {
      activeSandboxSession = await resumeVercelNetworkSandboxSession({
        sandboxId: sandboxName,
      });
      const world = new InMemoryWorld();
      await world.seedJson({ runId, data: checkpoint });
      const agent = new HarnessAgent({
        auth: getHarnessAgentAuth(),
        harness: createClaudeCode(),
        world,
        getSandboxSession: ({ sandboxId }) =>
          resumeVercelNetworkSandboxSession({ sandboxId }),
      });
      const session = await agent.createSession({
        runId,
        sandboxSession: activeSandboxSession,
      });
      console.log('--- turn 2 (resumed) ---');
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
    }
  } finally {
    await activeSandboxSession.destroy();
  }
});
