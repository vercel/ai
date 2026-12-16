'use client';

import type { WeatherCodexACPHarnessAgentMessage } from '@/agent/harness/acp-codex/weather-agent';
import type { WeatherGrokBuildACPHarnessAgentMessage } from '@/agent/harness/acp-grok-build/weather-agent';
import { ACPPartView } from '@/components/acp-harness-chat';
import HarnessChat from '@/components/harness-chat';

export default function WeatherACPHarnessChat({
  apiRoute,
  exampleLabel,
  harnessLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
  harnessLabel: string;
}) {
  return (
    <HarnessChat<
      | WeatherCodexACPHarnessAgentMessage
      | WeatherGrokBuildACPHarnessAgentMessage
    >
      apiRoute={apiRoute}
      heading={`${harnessLabel} — ${exampleLabel}`}
      PartView={ACPPartView}
    />
  );
}
