'use client';

import type { CodexACPHarnessAgentMessage } from '@/agent/harness/acp-codex/basic-agent';
import type { WeatherApprovalCodexACPHarnessAgentMessage } from '@/agent/harness/acp-codex/weather-approval-agent';
import type { GrokBuildACPHarnessAgentMessage } from '@/agent/harness/acp-grok-build/basic-agent';
import type { WeatherApprovalGrokBuildACPHarnessAgentMessage } from '@/agent/harness/acp-grok-build/weather-approval-agent';
import HarnessChat, { CommonPartView } from '@/components/harness-chat';
import HarnessBashToolView from '@/components/tool/harness-bash-tool-view';
import HarnessFileToolView from '@/components/tool/harness-file-tool-view';

type ACPPart =
  | CodexACPHarnessAgentMessage['parts'][number]
  | GrokBuildACPHarnessAgentMessage['parts'][number]
  | WeatherApprovalCodexACPHarnessAgentMessage['parts'][number]
  | WeatherApprovalGrokBuildACPHarnessAgentMessage['parts'][number];

export function ACPPartView({ part }: { part: ACPPart }) {
  switch (part.type) {
    case 'tool-bash': {
      return <HarnessBashToolView invocation={part} />;
    }
    case 'tool-write':
    case 'tool-edit': {
      return <HarnessFileToolView invocation={part} />;
    }
    default: {
      return <CommonPartView part={part} />;
    }
  }
}

export default function ACPHarnessChat({
  apiRoute,
  exampleLabel,
  harnessLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
  harnessLabel: string;
}) {
  return (
    <HarnessChat<CodexACPHarnessAgentMessage | GrokBuildACPHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`${harnessLabel} — ${exampleLabel}`}
      PartView={ACPPartView}
    />
  );
}
