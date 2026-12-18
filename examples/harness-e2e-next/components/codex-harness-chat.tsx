'use client';

import type { CodexHarnessAgentMessage } from '@/agent/harness/codex/basic-agent';
import type { WeatherApprovalCodexHarnessAgentMessage } from '@/agent/harness/codex/weather-approval-agent';
import HarnessChat, { CommonPartView } from '@/components/harness-chat';
import HarnessBashToolView from '@/components/tool/harness-bash-tool-view';
import HarnessToolView from '@/components/tool/harness-tool-view';

type CodexPart =
  | CodexHarnessAgentMessage['parts'][number]
  | WeatherApprovalCodexHarnessAgentMessage['parts'][number];

export function CodexPartView({ part }: { part: CodexPart }) {
  switch (part.type) {
    case 'tool-shell': {
      return <HarnessBashToolView label="Shell" invocation={part} />;
    }
    case 'tool-apply_patch': {
      return (
        <HarnessToolView
          toolName="ApplyPatch"
          input={part.input}
          state={part.state}
          output={part.state === 'output-available' ? part.output : undefined}
          errorText={part.state === 'output-error' ? part.errorText : undefined}
          approval={'approval' in part ? part.approval : undefined}
        />
      );
    }
    case 'dynamic-tool': {
      // Codex does not expose file edits as tool calls, but they're instead tracked via these dynamic fileChange events.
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

export default function CodexHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<CodexHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Codex — ${exampleLabel}`}
      PartView={CodexPartView}
    />
  );
}
