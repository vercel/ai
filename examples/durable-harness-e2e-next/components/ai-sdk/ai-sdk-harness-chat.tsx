'use client';

import type { AiSdkHarnessAgentMessage as AiSdkAiSdkCodingHarnessAgentMessage } from '@/agent/ai-sdk/ai-sdk-coding';
import type { AiSdkHarnessAgentMessage as AiSdkBasicHarnessAgentMessage } from '@/agent/ai-sdk/basic';
import type { AiSdkHarnessAgentMessage as AiSdkBuiltinToolApprovalHarnessAgentMessage } from '@/agent/ai-sdk/builtin-tool-approval';
import type { AiSdkHarnessAgentMessage as AiSdkMcpContext7HarnessAgentMessage } from '@/agent/ai-sdk/mcp-context7';
import type { AiSdkHarnessAgentMessage as AiSdkRecipeStructuredOutputHarnessAgentMessage } from '@/agent/ai-sdk/recipe-structured-output';
import type { AiSdkHarnessAgentMessage as AiSdkStockPriceSkillHarnessAgentMessage } from '@/agent/ai-sdk/stock-price-skill';
import type { AiSdkHarnessAgentMessage as AiSdkWeatherToolApprovalHarnessAgentMessage } from '@/agent/ai-sdk/weather-tool-approval';
import HarnessChat, { CommonPartView } from '@/components/harness-chat';
import {
  getCanonicalToolArg,
  getCanonicalToolCall,
} from '@/components/tool/canonical-tool';
import HarnessBashToolView from '@/components/tool/harness-bash-tool-view';
import HarnessFileToolView from '@/components/tool/harness-file-tool-view';
import HarnessToolView from '@/components/tool/harness-tool-view';
import type { AgentConfigurationName } from '@/lib/harness';
import { isToolUIPart } from 'ai';

type AiSdkHarnessAgentMessage = {
  basic: AiSdkBasicHarnessAgentMessage;
  'builtin-tool-approval': AiSdkBuiltinToolApprovalHarnessAgentMessage;
  'mcp-context7': AiSdkMcpContext7HarnessAgentMessage;
  'weather-tool-approval': AiSdkWeatherToolApprovalHarnessAgentMessage;
  'stock-price-skill': AiSdkStockPriceSkillHarnessAgentMessage;
  'ai-sdk-coding': AiSdkAiSdkCodingHarnessAgentMessage;
  'recipe-structured-output': AiSdkRecipeStructuredOutputHarnessAgentMessage;
}[AgentConfigurationName];

function AiSdkPartView({
  part,
}: {
  part: AiSdkHarnessAgentMessage['parts'][number];
}) {
  if (isToolUIPart(part)) {
    const canonicalTool = getCanonicalToolCall(part.toolMetadata);
    if (canonicalTool != null) {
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
              }}
            />
          );
        }
        default:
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
            />
          );
      }
    }
  }

  switch (part.type) {
    case 'tool-badMarker':
    case 'tool-addNote':
    case 'tool-weather': {
      return (
        <HarnessToolView
          toolName={part.type.replace(/^tool-/, '')}
          input={part.input}
          state={part.state}
          output={part.state === 'output-available' ? part.output : undefined}
          errorText={part.state === 'output-error' ? part.errorText : undefined}
          approval={part.approval}
        />
      );
    }
    default: {
      return <CommonPartView part={part} />;
    }
  }
}

export default function AiSdkHarnessChat({
  exampleLabel,
}: {
  exampleLabel: string;
}) {
  return (
    <HarnessChat<AiSdkHarnessAgentMessage>
      exampleLabel={exampleLabel}
      PartView={AiSdkPartView}
    />
  );
}
