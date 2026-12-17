import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import type { InferUITools, UIMessage } from 'ai';
import {
  aiSdkCodingSandboxBootstrapHash,
  aiSdkCodingSandboxWorkDir,
  bootstrapAiSdkCodingRepo,
  refreshAiSdkCodingRepo,
} from '../ai-sdk-coding-repo';

const instructions = `
Building all packages at once (e.g. running \`pnpm build\` or \`pnpm build:packages\`)
will exceed sandbox memory. When asked to do this, use the corresponding
\`pnpm exec turbo\` call directly with a lower \`--concurrency=4\` flag.
`;

const harness = createAiSdk({ tools: createAiSdkBuiltinTools() });

export const aiSdkAiSdkCodingHarnessAgent = new HarnessAgent({
  harness,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness,
      sandboxConfig: {
        workDir: aiSdkCodingSandboxWorkDir,
        bootstrapHash: aiSdkCodingSandboxBootstrapHash,
        onBootstrap: bootstrapAiSdkCodingRepo,
      },
      sandboxId,
      abortSignal,
    }),
  instructions,
  sandboxConfig: {
    workDir: aiSdkCodingSandboxWorkDir,
    bootstrapHash: aiSdkCodingSandboxBootstrapHash,
    onBootstrap: bootstrapAiSdkCodingRepo,
    onSession: refreshAiSdkCodingRepo,
    trustPolicy: {
      workDirAgentInstructions: true,
      workDirAgentSkills: true,
    },
  },
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/ai-sdk/ai-sdk-coding',
      }),
    ],
  },
});

export type AiSdkAiSdkCodingHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof aiSdkAiSdkCodingHarnessAgent.tools>
>;
