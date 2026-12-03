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
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';

export const agent = new HarnessAgent({
  id: 'ai-sdk-ai-sdk',
  harness: createAiSdk({
    tools: createAiSdkBuiltinTools(),
  }),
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
