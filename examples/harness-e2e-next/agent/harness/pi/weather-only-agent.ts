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
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import type { InferUITools, UIMessage } from 'ai';

export const weatherPiHarnessAgent = new HarnessAgent({
  harness: pi,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: pi,
      sandboxId,
      abortSignal,
    }),
  instructions: weatherInstructions,
  skills: [weatherForecastSkill, weatherCodesSkill],
  tools: { get_weather: weatherTool },
  activeTools: ['get_weather'],
  sandboxConfig: {
    onSession: async ({ session, sessionWorkDir, abortSignal }) => {
      await session.writeTextFile({
        path: `${sessionWorkDir}/weather-codes.md`,
        content: WEATHER_CODES_REFERENCE,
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
