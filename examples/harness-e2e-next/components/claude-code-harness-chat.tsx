'use client';

import type { ClaudeCodeHarnessAgentMessage } from '@/agent/harness/claude-code/basic-agent';
import type { WeatherApprovalClaudeCodeHarnessAgentMessage } from '@/agent/harness/claude-code/weather-approval-agent';
import HarnessChat, { CommonPartView } from '@/components/harness-chat';
import HarnessBashToolView from '@/components/tool/harness-bash-tool-view';
import HarnessFileToolView from '@/components/tool/harness-file-tool-view';
import HarnessToolView from '@/components/tool/harness-tool-view';

type ClaudeCodePart =
  | ClaudeCodeHarnessAgentMessage['parts'][number]
  | WeatherApprovalClaudeCodeHarnessAgentMessage['parts'][number];

export function ClaudeCodePartView({ part }: { part: ClaudeCodePart }) {
  switch (part.type) {
    case 'tool-Bash': {
      return <HarnessBashToolView invocation={part} />;
    }
    case 'tool-Agent': {
      return (
        <HarnessToolView
          toolName="Agent"
          toolArg={part.input?.subagent_type}
          state={part.state}
          output={part.state === 'output-available' ? part.output : undefined}
          errorText={part.state === 'output-error' ? part.errorText : undefined}
          approval={'approval' in part ? part.approval : undefined}
        />
      );
    }
    case 'tool-Skill': {
      return (
        <HarnessToolView
          toolName="Skill"
          toolArg={part.input?.skill}
          state={part.state}
          output={part.state === 'output-available' ? part.output : undefined}
          errorText={part.state === 'output-error' ? part.errorText : undefined}
          approval={'approval' in part ? part.approval : undefined}
        />
      );
    }
    case 'tool-Read':
    case 'tool-Write':
    case 'tool-Edit': {
      return <HarnessFileToolView invocation={part} />;
    }
    default: {
      return <CommonPartView part={part} />;
    }
  }
}

export default function ClaudeCodeHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<ClaudeCodeHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Claude Code — ${exampleLabel}`}
      PartView={ClaudeCodePartView}
    />
  );
}
