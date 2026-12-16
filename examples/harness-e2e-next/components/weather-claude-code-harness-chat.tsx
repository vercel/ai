'use client';

import type { WeatherClaudeCodeHarnessAgentMessage } from '@/agent/harness/claude-code/weather-agent';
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
    <HarnessChat<WeatherClaudeCodeHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Claude Code — ${exampleLabel}`}
      PartView={ClaudeCodePartView}
    />
  );
}
