'use client';

import type { WeatherApprovalClineHarnessAgentMessage } from '@/agent/harness/cline/weather-approval-agent';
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
    <HarnessChat<WeatherApprovalClineHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Cline — ${exampleLabel}`}
      PartView={ClinePartView}
    />
  );
}
