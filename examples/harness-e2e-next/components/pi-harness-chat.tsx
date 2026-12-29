'use client';

import type { PiHarnessAgentMessage } from '@/agent/harness/pi/basic-agent';
import type { WeatherApprovalPiHarnessAgentMessage } from '@/agent/harness/pi/weather-approval-agent';
import HarnessChat, { CommonPartView } from '@/components/harness-chat';
import HarnessBashToolView from '@/components/tool/harness-bash-tool-view';
import HarnessFileToolView from '@/components/tool/harness-file-tool-view';
import HarnessToolView from '@/components/tool/harness-tool-view';

type PiPart =
  | PiHarnessAgentMessage['parts'][number]
  | WeatherApprovalPiHarnessAgentMessage['parts'][number];

export function PiPartView({ part }: { part: PiPart }) {
  switch (part.type) {
    case 'tool-bash': {
      return <HarnessBashToolView invocation={part} />;
    }
    case 'tool-read':
    case 'tool-write':
    case 'tool-edit': {
      return <HarnessFileToolView invocation={part} />;
    }
    case 'tool-find':
    case 'tool-grep':
    case 'tool-ls': {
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
      // Pi already emits Write tool calls, so we don't need to surface these dynamic fileChange events, which effectively show the same thing.
      if (part.toolName === 'fileChange') {
        return null;
      }
      return <CommonPartView part={part} />;
    }
    default: {
      return <CommonPartView part={part} />;
    }
  }
}

export default function PiHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<PiHarnessAgentMessage>
      apiRoute={apiRoute}
      heading={`Pi — ${exampleLabel}`}
      PartView={PiPartView}
    />
  );
}
