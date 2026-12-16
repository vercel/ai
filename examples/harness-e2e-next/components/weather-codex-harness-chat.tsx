'use client';

import type { WeatherCodexHarnessAgentMessage } from '@/agent/harness/codex/weather-agent';
import { CodexPartView } from '@/components/codex-harness-chat';
import HarnessChat from '@/components/harness-chat';

export default function WeatherCodexHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<WeatherCodexHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Codex — ${exampleLabel}`}
      PartView={CodexPartView}
    />
  );
}
