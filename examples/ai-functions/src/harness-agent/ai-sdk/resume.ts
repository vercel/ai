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
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { getHarnessAgentAuth } from '../_auth';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const sandboxName = `harness-${crypto.randomUUID()}`;
  let sandboxCreated = false;
  try {
    let checkpoint: HarnessAgentNonDurableCheckpoint;
    {
      const agent = new HarnessAgent({
        auth: getHarnessAgentAuth(),
        harness: createAiSdk({
          tools: createAiSdkBuiltinTools({ toolSearch: true }),
        }),
        getSandboxSession: ({ sandboxId }) =>
          resumeVercelNetworkSandboxSession({ sandboxId }),
      });
      const sandboxSession = await createVercelNetworkSandboxSession({
        sandboxId: sandboxName,
        timeout: 10 * 60 * 1000,
        template: await agent.getSandboxTemplate(),
      });
      sandboxCreated = true;
      const session = await agent.createSession({ sandboxSession });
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
        harness: createAiSdk({
          tools: createAiSdkBuiltinTools({ toolSearch: true }),
        }),
        getSandboxSession: ({ sandboxId }) =>
          resumeVercelNetworkSandboxSession({ sandboxId }),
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
      const sandboxSession = await resumeVercelNetworkSandboxSession({
        sandboxId: sandboxName,
      });
      await sandboxSession.destroy();
    }
  }
});
