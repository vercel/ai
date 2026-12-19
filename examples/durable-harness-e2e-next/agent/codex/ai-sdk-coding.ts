import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex';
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
  id: 'codex-ai-sdk-coding',
  harness: codex,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: codex, sandboxConfig }),
  instructions: aiSdkInstructions,
  sandboxConfig,
});

export type CodexHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
