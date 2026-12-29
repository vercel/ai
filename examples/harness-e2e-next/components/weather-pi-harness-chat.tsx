'use client';

import type { WeatherApprovalPiHarnessAgentMessage } from '@/agent/harness/pi/weather-approval-agent';
import HarnessChat from '@/components/harness-chat';
import { PiPartView } from '@/components/pi-harness-chat';

export default function WeatherPiHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<WeatherApprovalPiHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Pi — ${exampleLabel}`}
      PartView={PiPartView}
    />
  );
}
