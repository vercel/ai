'use client';

import type { FxHarnessAgentMessage as FxAiSdkCodingHarnessAgentMessage } from '@/agent/fx/ai-sdk-coding';
import type { FxHarnessAgentMessage as FxBasicHarnessAgentMessage } from '@/agent/fx/basic';
import type { FxHarnessAgentMessage as FxBuiltinToolApprovalHarnessAgentMessage } from '@/agent/fx/builtin-tool-approval';
import type { FxHarnessAgentMessage as FxMcpContext7HarnessAgentMessage } from '@/agent/fx/mcp-context7';
import type { FxHarnessAgentMessage as FxRecipeStructuredOutputHarnessAgentMessage } from '@/agent/fx/recipe-structured-output';
import type { FxHarnessAgentMessage as FxStockPriceSkillHarnessAgentMessage } from '@/agent/fx/stock-price-skill';
import type { FxHarnessAgentMessage as FxWeatherToolApprovalHarnessAgentMessage } from '@/agent/fx/weather-tool-approval';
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

type FxHarnessAgentMessage = {
  basic: FxBasicHarnessAgentMessage;
  'builtin-tool-approval': FxBuiltinToolApprovalHarnessAgentMessage;
  'mcp-context7': FxMcpContext7HarnessAgentMessage;
  'weather-tool-approval': FxWeatherToolApprovalHarnessAgentMessage;
  'stock-price-skill': FxStockPriceSkillHarnessAgentMessage;
  'ai-sdk-coding': FxAiSdkCodingHarnessAgentMessage;
  'recipe-structured-output': FxRecipeStructuredOutputHarnessAgentMessage;
}[AgentConfigurationName];

/**
 * Output of an fx built-in tool: the text fx shows the model, and whether it
 * is an error result.
 */
type FxBuiltinToolOutput = {
  text: string;
  isError?: true;
};

function isFxBuiltinToolOutput(output: unknown): output is FxBuiltinToolOutput {
  return (
    typeof output === 'object' &&
    output != null &&
    typeof (output as { text?: unknown }).text === 'string'
  );
}

/**
 * Converts the output of an fx built-in tool to the plain text the tool
 * views render.
 */
function toOutputText(output: unknown): unknown {
  return isFxBuiltinToolOutput(output) ? output.text : output;
}

/**
 * Converts the output of an fx shell call to what the bash tool view
 * renders, showing an error result as its error output.
 */
function toShellOutput(output: unknown): unknown {
  if (!isFxBuiltinToolOutput(output)) return output;
  return output.isError === true ? { stderr: output.text } : output.text;
}

function FxPartView({
  part,
}: {
  part: FxHarnessAgentMessage['parts'][number];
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
                    ? toShellOutput(part.output)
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

export default function FxHarnessChat({
  exampleLabel,
}: {
  exampleLabel: string;
}) {
  return (
    <HarnessChat<FxHarnessAgentMessage>
      exampleLabel={exampleLabel}
      PartView={FxPartView}
    />
  );
}
