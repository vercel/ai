'use client';

import type { WeatherClineHarnessAgentMessage } from '@/agent/harness/cline/weather-agent';
import { ClinePartView } from '@/components/cline-harness-chat';
import HarnessChat from '@/components/harness-chat';

export default function WeatherClineHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<WeatherClineHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Cline — ${exampleLabel}`}
      PartView={ClinePartView}
    />
  );
}
