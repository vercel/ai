/*
 * Cross-process resume smoke test for HarnessV2.
 *
 * Within a single Node process this example simulates the REST-server
 * flow: turn 1 runs against one non-durable `HarnessAgent`, its session
 * checkpoint is exported, and a fresh `HarnessAgent` restores that
 * checkpoint and lazily reattaches the sandbox via `getSandboxSession`.
 */
import {
  HarnessAgent,
  type HarnessAgentNonDurableCheckpoint,
} from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox } from 'ai';
import { getHarnessAgentAuth } from '../_auth';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const sandboxName = `harness-${crypto.randomUUID()}`;
  let sandboxCreated = false;
  try {
    let checkpoint: HarnessAgentNonDurableCheckpoint;
    {
      const sandbox = await experimental_createSandbox({
        provider: vercelSandbox,
        timeout: 10 * 60 * 1000,
        providerOptions: {
          vercel: {
            name: sandboxName,
            runtime: 'node24',
          },
        },
      });
      sandboxCreated = true;
      const agent = new HarnessAgent({
        auth: getHarnessAgentAuth(),
        harness: createClaudeCode(),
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
      console.log('--- turn 1 ---');
      const result = await agent.stream({
        session,
        prompt: 'My name is Felix. Remember it.',
      });
      await printFullStream({ result });
      checkpoint = await agent.exportCheckpoint({ session, evict: true });
      console.log(
        '[exported] checkpoint size:',
        JSON.stringify(checkpoint).length,
      );
    }

    {
      const agent = new HarnessAgent({
        auth: getHarnessAgentAuth(),
        harness: createClaudeCode(),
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
      const session = await agent.createSession({ resumeFrom: checkpoint });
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
    if (sandboxCreated) {
      const sandbox = await experimental_getSandbox({
        provider: vercelSandbox,
        sandboxId: sandboxName,
      });
      await sandbox.delete();
    }
  }
});
