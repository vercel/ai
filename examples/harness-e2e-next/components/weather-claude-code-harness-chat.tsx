'use client';

import type { WeatherApprovalClaudeCodeHarnessAgentMessage } from '@/agent/harness/claude-code/weather-approval-agent';
import { ClaudeCodePartView } from '@/components/claude-code-harness-chat';
import HarnessChat from '@/components/harness-chat';

export default function WeatherClaudeCodeHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<WeatherApprovalClaudeCodeHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Claude Code — ${exampleLabel}`}
      PartView={ClaudeCodePartView}
    />
  );
}
