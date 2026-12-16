import { weatherTool } from '@/lib/tools/weather-tool';
import {
  WEATHER_CODES_REFERENCE,
  weatherCodesSkill,
  weatherForecastSkill,
  weatherInstructions,
} from '@/lib/weather-utils';
import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_getSandbox, type InferUITools, type UIMessage } from 'ai';

export const weatherApprovalOpenCodeHarnessAgent = new HarnessAgent({
  harness: openCode,
  getSandboxSession: async ({ sandboxId, abortSignal }) => {
    const sandbox = await experimental_getSandbox({
      provider: vercelSandbox,
      sandboxId,
      abortSignal,
    });
    await sandbox.resume({ abortSignal });
    return sandbox;
  },
  instructions: weatherInstructions,
  skills: [weatherForecastSkill, weatherCodesSkill],
  tools: { get_weather: weatherTool },
  toolApproval: {
    get_weather: 'user-approval',
  },
  builtinToolApprovalPolicy: {
    status: 'user-approval',
    overrides: {
      fileReads: { status: 'approved' },
      fileEdits: { status: 'approved' },
    },
  },
  sandboxConfig: {
    onSession: async ({ workspace, sessionWorkDir, abortSignal }) => {
      await workspace.writeFiles({
        files: [
          {
            path: `${sessionWorkDir}/weather-codes.md`,
            content: WEATHER_CODES_REFERENCE,
          },
        ],
        abortSignal,
      });
    },
  },
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/opencode/weather-approval',
      }),
    ],
  },
});

export type WeatherApprovalOpenCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof weatherApprovalOpenCodeHarnessAgent.tools>
>;
