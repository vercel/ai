import {
  aiSdkInstructions,
  aiSdkSandboxBootstrapHash,
  aiSdkSandboxWorkDir,
  bootstrapAiSdkRepo,
  refreshAiSdkRepo,
} from '@/lib/ai-sdk-repo';
import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex';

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
  telemetry: { functionId: 'codex-ai-sdk-coding' },
  harness: codex,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: codex, sandboxConfig }),
  instructions: aiSdkInstructions,
  sandboxConfig,
});
