import { HarnessAgent } from '@ai-sdk/harness/agent';
import { deepAgents } from '@ai-sdk/harness-deepagents';
import type { InferUITools, UIMessage } from 'ai';
import {
  aiSdkSandboxBootstrapHash,
  aiSdkSandboxWorkDir,
  bootstrapAiSdkRepo,
  refreshAiSdkRepo,
} from '../ai-sdk-repo';

// Default sandbox resources won't allow a full parallel build of all packages;
// guide the harness to use a lower turbo concurrency instead.
const instructions = `
Building all packages at once (e.g. running \`pnpm build\` or \`pnpm build:packages\`)
will exceed sandbox memory. When asked to do this, use the corresponding
\`pnpm exec turbo\` call directly with a lower \`--concurrency=4\` flag.
`;

export const aiSdkCodingDeepAgentsHarnessAgent = new HarnessAgent({
  harness: deepAgents,
  instructions,
  sandboxConfig: {
    workDir: aiSdkSandboxWorkDir,
    bootstrapHash: aiSdkSandboxBootstrapHash,
    onBootstrap: bootstrapAiSdkRepo,
    onSession: refreshAiSdkRepo,
  },
});

// See basic-agent.ts for why the UIMessage type derives from agent.tools.
export type AiSdkCodingDeepAgentsHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof aiSdkCodingDeepAgentsHarnessAgent.tools>
>;
