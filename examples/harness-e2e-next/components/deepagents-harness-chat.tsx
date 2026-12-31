'use client';

import type { DeepAgentsHarnessAgentMessage } from '@/agent/harness/deepagents/basic-agent';
import type { WeatherApprovalDeepAgentsHarnessAgentMessage } from '@/agent/harness/deepagents/weather-approval-agent';
import HarnessChat, { CommonPartView } from '@/components/harness-chat';
import HarnessBashToolView from '@/components/tool/harness-bash-tool-view';
import HarnessFileToolView from '@/components/tool/harness-file-tool-view';
import HarnessToolView from '@/components/tool/harness-tool-view';

type DeepAgentsPart =
  | DeepAgentsHarnessAgentMessage['parts'][number]
  | WeatherApprovalDeepAgentsHarnessAgentMessage['parts'][number];

export function DeepAgentsPartView({ part }: { part: DeepAgentsPart }) {
  switch (part.type) {
    case 'tool-bash': {
      return <HarnessBashToolView invocation={part} />;
    }
    case 'tool-read':
    case 'tool-write':
    case 'tool-edit': {
      return <HarnessFileToolView invocation={part} />;
    }
    case 'tool-grep': {
      return (
        <HarnessToolView
          toolName="grep"
          toolArg={
            typeof part.input === 'object' &&
            part.input &&
            'pattern' in part.input
              ? String(part.input.pattern)
              : undefined
          }
          state={part.state}
          output={part.state === 'output-available' ? part.output : undefined}
          errorText={part.state === 'output-error' ? part.errorText : undefined}
          approval={'approval' in part ? part.approval : undefined}
        />
      );
    }
    default: {
      return <CommonPartView part={part} />;
    }
  }
}

export default function DeepAgentsHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<DeepAgentsHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Deep Agents — ${exampleLabel}`}
      PartView={DeepAgentsPartView}
    />
  );
}
