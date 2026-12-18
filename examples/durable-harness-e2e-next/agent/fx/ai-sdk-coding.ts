import { HarnessAgent } from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx';
import type { InferUITools, UIMessage } from 'ai';
import {
  aiSdkInstructions,
  aiSdkSandboxBootstrapHash,
  aiSdkSandboxWorkDir,
  bootstrapAiSdkRepo,
  refreshAiSdkRepo,
} from '@/lib/ai-sdk-repo';
import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';

const sandboxConfig = {
  workDir: aiSdkSandboxWorkDir,
  bootstrapHash: aiSdkSandboxBootstrapHash,
  onBootstrap: bootstrapAiSdkRepo,
  onSession: refreshAiSdkRepo,
  trustPolicy: {
    workDirAgentInstructions: true,
    workDirAgentSkills: true,
  },
};

export const agent = new HarnessAgent({
  id: 'fx-ai-sdk-coding',
  harness: fx,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: fx, sandboxConfig }),
  instructions: aiSdkInstructions,
  sandboxConfig,
});

export type FxHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
