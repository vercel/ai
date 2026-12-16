'use client';

import type { WeatherOpenCodeHarnessAgentMessage } from '@/agent/harness/opencode/weather-agent';
import HarnessChat from '@/components/harness-chat';
import { OpenCodePartView } from '@/components/opencode-harness-chat';

export default function WeatherOpenCodeHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<WeatherOpenCodeHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`OpenCode — ${exampleLabel}`}
      PartView={OpenCodePartView}
    />
  );
}
