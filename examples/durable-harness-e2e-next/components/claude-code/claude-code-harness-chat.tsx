'use client';

import type { ClaudeCodeHarnessAgentMessage as ClaudeCodeAiSdkCodingHarnessAgentMessage } from '@/agent/claude-code/ai-sdk-coding';
import type { ClaudeCodeHarnessAgentMessage as ClaudeCodeBasicHarnessAgentMessage } from '@/agent/claude-code/basic';
import type { ClaudeCodeHarnessAgentMessage as ClaudeCodeBuiltinToolApprovalHarnessAgentMessage } from '@/agent/claude-code/builtin-tool-approval';
import type { ClaudeCodeHarnessAgentMessage as ClaudeCodeMcpContext7HarnessAgentMessage } from '@/agent/claude-code/mcp-context7';
import type { ClaudeCodeHarnessAgentMessage as ClaudeCodeRecipeStructuredOutputHarnessAgentMessage } from '@/agent/claude-code/recipe-structured-output';
import type { ClaudeCodeHarnessAgentMessage as ClaudeCodeStockPriceSkillHarnessAgentMessage } from '@/agent/claude-code/stock-price-skill';
import type { ClaudeCodeHarnessAgentMessage as ClaudeCodeWeatherToolApprovalHarnessAgentMessage } from '@/agent/claude-code/weather-tool-approval';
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

type ClaudeCodeHarnessAgentMessage = {
  basic: ClaudeCodeBasicHarnessAgentMessage;
  'builtin-tool-approval': ClaudeCodeBuiltinToolApprovalHarnessAgentMessage;
  'mcp-context7': ClaudeCodeMcpContext7HarnessAgentMessage;
  'stock-price-skill': ClaudeCodeStockPriceSkillHarnessAgentMessage;
  'ai-sdk-coding': ClaudeCodeAiSdkCodingHarnessAgentMessage;
  'weather-tool-approval': ClaudeCodeWeatherToolApprovalHarnessAgentMessage;
  'recipe-structured-output': ClaudeCodeRecipeStructuredOutputHarnessAgentMessage;
}[AgentConfigurationName];

/**
 * Converts the output Claude Code reports for one of its built-in tools to the
 * plain text the tool views render.
 */
function toOutputText(output: unknown): unknown {
  if (typeof output !== 'object' || output == null) return output;
  const value = output as {
    stdout?: unknown;
    stderr?: unknown;
    file?: { content?: unknown };
    filenames?: unknown;
    content?: unknown;
  };
  if (typeof value.stdout === 'string' || typeof value.stderr === 'string') {
    return [value.stdout, value.stderr]
      .filter(text => typeof text === 'string' && text.length > 0)
      .join('\n');
  }
  if (typeof value.file?.content === 'string') return value.file.content;
  if (Array.isArray(value.filenames)) return value.filenames.join('\n');
  if (typeof value.content === 'string') return value.content;
  return output;
}

function ClaudeCodePartView({
  part,
}: {
  part: ClaudeCodeHarnessAgentMessage['parts'][number];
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
    case 'tool-TodoWrite':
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

export default function ClaudeCodeHarnessChat({
  exampleLabel,
}: {
  exampleLabel: string;
}) {
  return (
    <HarnessChat<ClaudeCodeHarnessAgentMessage>
      exampleLabel={exampleLabel}
      PartView={ClaudeCodePartView}
    />
  );
}
