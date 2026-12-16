'use client';

import type { WeatherApprovalCodexHarnessAgentMessage } from '@/agent/harness/codex/weather-approval-agent';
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
    <HarnessChat<WeatherApprovalCodexHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Codex — ${exampleLabel}`}
      PartView={CodexPartView}
    />
  );
}
