import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';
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
  id: 'opencode-ai-sdk-coding',
  harness: openCode,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({
    harness: openCode,
    sandboxConfig,
  }),
  instructions: aiSdkInstructions,
  sandboxConfig,
});

export type OpenCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
