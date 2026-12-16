'use client';

import type { WeatherDeepAgentsHarnessAgentMessage } from '@/agent/harness/deepagents/weather-agent';
import { DeepAgentsPartView } from '@/components/deepagents-harness-chat';
import HarnessChat from '@/components/harness-chat';

export default function WeatherDeepAgentsHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<WeatherDeepAgentsHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Deep Agents — ${exampleLabel}`}
      PartView={DeepAgentsPartView}
    />
  );
}
