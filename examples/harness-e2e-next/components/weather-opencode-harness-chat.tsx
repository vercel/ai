'use client';

import type { WeatherApprovalOpenCodeHarnessAgentMessage } from '@/agent/harness/opencode/weather-approval-agent';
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
    <HarnessChat<WeatherApprovalOpenCodeHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`OpenCode — ${exampleLabel}`}
      PartView={OpenCodePartView}
    />
  );
}
