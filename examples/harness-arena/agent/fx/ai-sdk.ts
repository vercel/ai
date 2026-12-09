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
import { fx } from '@ai-sdk/harness-fx-v2';

export const agent = new HarnessAgent({
  id: 'fx-ai-sdk',
  telemetry: { functionId: 'fx-ai-sdk' },
  harness: fx,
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
