'use client';

import type { WeatherApprovalCodexACPHarnessAgentMessage } from '@/agent/harness/acp-codex/weather-approval-agent';
import type { WeatherApprovalGrokBuildACPHarnessAgentMessage } from '@/agent/harness/acp-grok-build/weather-approval-agent';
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
      | WeatherApprovalCodexACPHarnessAgentMessage
      | WeatherApprovalGrokBuildACPHarnessAgentMessage
    >
      apiRoute={apiRoute}
      heading={`${harnessLabel} — ${exampleLabel}`}
      PartView={ACPPartView}
    />
  );
}
