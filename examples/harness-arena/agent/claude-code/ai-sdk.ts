import {
  aiSdkInstructions,
  aiSdkSandboxBootstrapHash,
  aiSdkSandboxWorkDir,
  bootstrapAiSdkRepo,
  refreshAiSdkRepo,
} from '@/lib/ai-sdk-repo';
import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code-v2';

export const agent = new HarnessAgent({
  id: 'claude-code-ai-sdk',
  telemetry: { functionId: 'claude-code-ai-sdk' },
  harness: claudeCode,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession,
  instructions: aiSdkInstructions,
  sandboxConfig: {
    workDir: aiSdkSandboxWorkDir,
    bootstrapHash: aiSdkSandboxBootstrapHash,
    onBootstrap: bootstrapAiSdkRepo,
    onSession: refreshAiSdkRepo,
    trustPolicy: {
      workDirAgentInstructions: true,
      workDirAgentSkills: true,
    },
  },
});
