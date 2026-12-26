'use client';

import type { OpenCodeHarnessAgentMessage as OpenCodeAiSdkCodingHarnessAgentMessage } from '@/agent/opencode/ai-sdk-coding';
import type { OpenCodeHarnessAgentMessage as OpenCodeBasicHarnessAgentMessage } from '@/agent/opencode/basic';
import type { OpenCodeHarnessAgentMessage as OpenCodeBuiltinToolApprovalHarnessAgentMessage } from '@/agent/opencode/builtin-tool-approval';
import type { OpenCodeHarnessAgentMessage as OpenCodeMcpContext7HarnessAgentMessage } from '@/agent/opencode/mcp-context7';
import type { OpenCodeHarnessAgentMessage as OpenCodeRecipeStructuredOutputHarnessAgentMessage } from '@/agent/opencode/recipe-structured-output';
import type { OpenCodeHarnessAgentMessage as OpenCodeStockPriceSkillHarnessAgentMessage } from '@/agent/opencode/stock-price-skill';
import type { OpenCodeHarnessAgentMessage as OpenCodeWeatherToolApprovalHarnessAgentMessage } from '@/agent/opencode/weather-tool-approval';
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

type OpenCodeHarnessAgentMessage = {
  basic: OpenCodeBasicHarnessAgentMessage;
  'builtin-tool-approval': OpenCodeBuiltinToolApprovalHarnessAgentMessage;
  'mcp-context7': OpenCodeMcpContext7HarnessAgentMessage;
  'weather-tool-approval': OpenCodeWeatherToolApprovalHarnessAgentMessage;
  'stock-price-skill': OpenCodeStockPriceSkillHarnessAgentMessage;
  'ai-sdk-coding': OpenCodeAiSdkCodingHarnessAgentMessage;
  'recipe-structured-output': OpenCodeRecipeStructuredOutputHarnessAgentMessage;
}[AgentConfigurationName];

/**
 * Extracts plain text from structured OpenCode built-in tool outputs for the
 * tool views.
 */
function toOutputText(output: unknown): unknown {
  if (typeof output !== 'object' || output == null) {
    return output;
  }
  const record = output as Record<string, unknown>;
  if (typeof record.output === 'string') {
    return record.output;
  }
  if (typeof record.content === 'string') {
    return record.content;
  }
  if (Array.isArray(record.entries)) {
    return record.entries.join('\n');
  }
  return output;
}

function OpenCodePartView({
  part,
}: {
  part: OpenCodeHarnessAgentMessage['parts'][number];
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
                  part.state === 'output-available'
                    ? toOutputText(part.output)
                    : undefined,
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
                part.state === 'output-available'
                  ? toOutputText(part.output)
                  : undefined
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

export default function OpenCodeHarnessChat({
  exampleLabel,
}: {
  exampleLabel: string;
}) {
  return (
    <HarnessChat<OpenCodeHarnessAgentMessage>
      exampleLabel={exampleLabel}
      PartView={OpenCodePartView}
    />
  );
}
