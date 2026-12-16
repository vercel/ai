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
import { codex } from '@ai-sdk/harness-codex';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import type { InferUITools, UIMessage } from 'ai';

export const weatherApprovalCodexHarnessAgent = new HarnessAgent({
  harness: codex,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: codex,
      sandboxId,
      abortSignal,
    }),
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
        dir: '.harness-observability/codex/weather-approval',
      }),
    ],
  },
});

export type WeatherApprovalCodexHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof weatherApprovalCodexHarnessAgent.tools>
>;
