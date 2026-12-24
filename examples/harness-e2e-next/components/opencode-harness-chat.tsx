'use client';

import type { OpenCodeHarnessAgentMessage } from '@/agent/harness/opencode/basic-agent';
import type { WeatherApprovalOpenCodeHarnessAgentMessage } from '@/agent/harness/opencode/weather-approval-agent';
import HarnessChat, { CommonPartView } from '@/components/harness-chat';
import HarnessBashToolView from '@/components/tool/harness-bash-tool-view';
import HarnessFileToolView from '@/components/tool/harness-file-tool-view';
import HarnessToolView from '@/components/tool/harness-tool-view';

type OpenCodePart =
  | OpenCodeHarnessAgentMessage['parts'][number]
  | WeatherApprovalOpenCodeHarnessAgentMessage['parts'][number];

export function OpenCodePartView({ part }: { part: OpenCodePart }) {
  switch (part.type) {
    case 'tool-shell': {
      return <HarnessBashToolView label="Shell" invocation={part} />;
    }
    case 'tool-skill': {
      return (
        <HarnessToolView
          toolName="Skill"
          toolArg={part.input?.id}
          state={part.state}
          output={part.state === 'output-available' ? part.output : undefined}
          errorText={part.state === 'output-error' ? part.errorText : undefined}
          approval={'approval' in part ? part.approval : undefined}
        />
      );
    }
    case 'tool-read':
    case 'tool-write':
    case 'tool-edit': {
      return <HarnessFileToolView invocation={part} />;
    }
    case 'tool-glob':
    case 'tool-grep': {
      return (
        <HarnessToolView
          toolName={part.type.slice('tool-'.length)}
          toolArg={
            typeof part.input === 'object' && part.input != null
              ? ((part.input as { pattern?: string; path?: string }).pattern ??
                (part.input as { pattern?: string; path?: string }).path ??
                '')
              : ''
          }
          state={part.state}
          output={part.state === 'output-available' ? part.output : undefined}
          errorText={part.state === 'output-error' ? part.errorText : undefined}
          approval={'approval' in part ? part.approval : undefined}
        />
      );
    }
    case 'dynamic-tool': {
      if (part.toolName === 'fileChange') {
        if (typeof part.input !== 'object' || part.input === null) {
          return null;
        }
        return (
          <HarnessToolView
            toolName={
              'event' in part.input && part.input.event === 'create'
                ? 'Write'
                : 'Edit'
            }
            toolArg={'path' in part.input ? String(part.input.path) : undefined}
            state={part.state}
            errorText={
              part.state === 'output-error' ? part.errorText : undefined
            }
            approval={'approval' in part ? part.approval : undefined}
          />
        );
      }
      return <CommonPartView part={part} />;
    }
    default: {
      return <CommonPartView part={part} />;
    }
  }
}

export default function OpenCodeHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<OpenCodeHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`OpenCode — ${exampleLabel}`}
      PartView={OpenCodePartView}
    />
  );
}
