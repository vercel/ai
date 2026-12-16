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
import { pi } from '@ai-sdk/harness-pi';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_getSandbox, type InferUITools, type UIMessage } from 'ai';

export const weatherPiHarnessAgent = new HarnessAgent({
  harness: pi,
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
  activeTools: ['get_weather'],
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
      createFileReporter({ dir: '.harness-observability/pi/weather' }),
    ],
  },
});

/*
 * See `basic-agent.ts` for the rationale behind deriving the UIMessage type
 * from `agent.tools` instead of `InferAgentUIMessage<typeof agent>`.
 */
export type WeatherPiHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof weatherPiHarnessAgent.tools>
>;
