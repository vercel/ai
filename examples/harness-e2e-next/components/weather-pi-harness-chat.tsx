'use client';

import type { WeatherPiHarnessAgentMessage } from '@/agent/harness/pi/weather-agent';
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
    <HarnessChat<WeatherPiHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Pi — ${exampleLabel}`}
      PartView={PiPartView}
    />
  );
}
