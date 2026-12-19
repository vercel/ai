import { HarnessAgent } from '@ai-sdk/harness/agent';
import { pi } from '@ai-sdk/harness-pi';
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
  id: 'pi-ai-sdk-coding',
  harness: pi,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: pi, sandboxConfig }),
  instructions: aiSdkInstructions,
  sandboxConfig,
});

export type PiHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
