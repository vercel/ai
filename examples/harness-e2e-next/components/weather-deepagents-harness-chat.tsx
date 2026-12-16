'use client';

import type { WeatherApprovalDeepAgentsHarnessAgentMessage } from '@/agent/harness/deepagents/weather-approval-agent';
import { DeepAgentsPartView } from '@/components/deepagents-harness-chat';
import HarnessChat from '@/components/harness-chat';

export default function WeatherDeepAgentsHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<WeatherApprovalDeepAgentsHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Deep Agents — ${exampleLabel}`}
      PartView={DeepAgentsPartView}
    />
  );
}
