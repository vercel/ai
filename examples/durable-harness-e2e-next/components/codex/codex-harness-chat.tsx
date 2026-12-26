'use client';

import type { CodexHarnessAgentMessage as CodexAiSdkCodingHarnessAgentMessage } from '@/agent/codex/ai-sdk-coding';
import type { CodexHarnessAgentMessage as CodexBasicHarnessAgentMessage } from '@/agent/codex/basic';
import type { CodexHarnessAgentMessage as CodexBuiltinToolApprovalHarnessAgentMessage } from '@/agent/codex/builtin-tool-approval';
import type { CodexHarnessAgentMessage as CodexMcpContext7HarnessAgentMessage } from '@/agent/codex/mcp-context7';
import type { CodexHarnessAgentMessage as CodexRecipeStructuredOutputHarnessAgentMessage } from '@/agent/codex/recipe-structured-output';
import type { CodexHarnessAgentMessage as CodexStockPriceSkillHarnessAgentMessage } from '@/agent/codex/stock-price-skill';
import type { CodexHarnessAgentMessage as CodexWeatherToolApprovalHarnessAgentMessage } from '@/agent/codex/weather-tool-approval';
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

type CodexHarnessAgentMessage = {
  basic: CodexBasicHarnessAgentMessage;
  'builtin-tool-approval': CodexBuiltinToolApprovalHarnessAgentMessage;
  'mcp-context7': CodexMcpContext7HarnessAgentMessage;
  'stock-price-skill': CodexStockPriceSkillHarnessAgentMessage;
  'ai-sdk-coding': CodexAiSdkCodingHarnessAgentMessage;
  'weather-tool-approval': CodexWeatherToolApprovalHarnessAgentMessage;
  'recipe-structured-output': CodexRecipeStructuredOutputHarnessAgentMessage;
}[AgentConfigurationName];

/**
 * Converts the output Codex reports for one of its built-in tools to the
 * plain text the tool views render.
 */
function toOutputText(output: unknown): unknown {
  if (typeof output !== 'object' || output == null) return output;
  const value = output as { output?: unknown; paths?: unknown };
  if (typeof value.output === 'string') return value.output;
  if (Array.isArray(value.paths)) return value.paths.join('\n');
  return output;
}

function CodexPartView({
  part,
}: {
  part: CodexHarnessAgentMessage['parts'][number];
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
          approval={'approval' in part ? part.approval : undefined}
        />
      );
    }
    default: {
      return <CommonPartView part={part} />;
    }
  }
}

export default function CodexHarnessChat({
  exampleLabel,
}: {
  exampleLabel: string;
}) {
  return (
    <HarnessChat<CodexHarnessAgentMessage>
      exampleLabel={exampleLabel}
      PartView={CodexPartView}
    />
  );
}
