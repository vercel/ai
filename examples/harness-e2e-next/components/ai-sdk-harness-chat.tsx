'use client';

import type { AiSdkHarnessAgentMessage } from '@/agent/harness/ai-sdk/basic-agent';
import type { WeatherApprovalAiSdkHarnessAgentMessage } from '@/agent/harness/ai-sdk/weather-approval-agent';
import HarnessChat, { CommonPartView } from '@/components/harness-chat';
import {
  getCanonicalToolArg,
  getCanonicalToolCall,
} from '@/components/tool/canonical-tool';
import HarnessBashToolView from '@/components/tool/harness-bash-tool-view';
import HarnessFileToolView from '@/components/tool/harness-file-tool-view';
import HarnessToolView from '@/components/tool/harness-tool-view';
import { isToolUIPart } from 'ai';

type AiSdkPart =
  | AiSdkHarnessAgentMessage['parts'][number]
  | WeatherApprovalAiSdkHarnessAgentMessage['parts'][number];

export function AiSdkPartView({ part }: { part: AiSdkPart }) {
  if (isToolUIPart(part)) {
    const canonicalTool = getCanonicalToolCall(part.toolMetadata);
    if (canonicalTool != null) {
      const approval = 'approval' in part ? part.approval : undefined;
      switch (canonicalTool.kind) {
        case 'shell': {
          const { kind, ...canonicalInput } = canonicalTool;
          return (
            <HarnessBashToolView
              label={kind}
              invocation={{
                state: part.state,
                input: canonicalInput,
                output:
                  part.state === 'output-available' ? part.output : undefined,
                errorText:
                  part.state === 'output-error' ? part.errorText : undefined,
                approval,
              }}
            />
          );
        }
        case 'readFile':
        case 'writeFile':
        case 'editFile':
        case 'deleteFile': {
          const { kind, ...canonicalInput } = canonicalTool;
          return (
            <HarnessFileToolView
              label={kind}
              invocation={{
                state: part.state,
                input: canonicalInput,
                errorText:
                  part.state === 'output-error' ? part.errorText : undefined,
                approval,
              }}
            />
          );
        }
        default: {
          return (
            <HarnessToolView
              toolName={canonicalTool.kind}
              toolArg={getCanonicalToolArg(canonicalTool)}
              state={part.state}
              output={
                part.state === 'output-available' ? part.output : undefined
              }
              errorText={
                part.state === 'output-error' ? part.errorText : undefined
              }
              approval={approval}
            />
          );
        }
      }
    }
  }

  return <CommonPartView part={part} />;
}

export default function AiSdkHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
}) {
  return (
    <HarnessChat<
      AiSdkHarnessAgentMessage | WeatherApprovalAiSdkHarnessAgentMessage
    >
      apiRoute={apiRoute}
      heading={`AI SDK — ${exampleLabel}`}
      PartView={AiSdkPartView}
    />
  );
}
