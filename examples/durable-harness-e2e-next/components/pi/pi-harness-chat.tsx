'use client';

import type { PiHarnessAgentMessage as PiAiSdkCodingHarnessAgentMessage } from '@/agent/pi/ai-sdk-coding';
import type { PiHarnessAgentMessage as PiBasicHarnessAgentMessage } from '@/agent/pi/basic';
import type { PiHarnessAgentMessage as PiBuiltinToolApprovalHarnessAgentMessage } from '@/agent/pi/builtin-tool-approval';
import type { PiHarnessAgentMessage as PiMcpContext7HarnessAgentMessage } from '@/agent/pi/mcp-context7';
import type { PiHarnessAgentMessage as PiRecipeStructuredOutputHarnessAgentMessage } from '@/agent/pi/recipe-structured-output';
import type { PiHarnessAgentMessage as PiStockPriceSkillHarnessAgentMessage } from '@/agent/pi/stock-price-skill';
import type { PiHarnessAgentMessage as PiWeatherToolApprovalHarnessAgentMessage } from '@/agent/pi/weather-tool-approval';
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

type PiHarnessAgentMessage = {
  basic: PiBasicHarnessAgentMessage;
  'builtin-tool-approval': PiBuiltinToolApprovalHarnessAgentMessage;
  'mcp-context7': PiMcpContext7HarnessAgentMessage;
  'weather-tool-approval': PiWeatherToolApprovalHarnessAgentMessage;
  'stock-price-skill': PiStockPriceSkillHarnessAgentMessage;
  'ai-sdk-coding': PiAiSdkCodingHarnessAgentMessage;
  'recipe-structured-output': PiRecipeStructuredOutputHarnessAgentMessage;
}[AgentConfigurationName];

/**
 * Converts the output of a Pi built-in tool (the content Pi shows the model)
 * to the plain text the tool views render.
 */
function toOutputText(output: unknown): unknown {
  if (
    typeof output !== 'object' ||
    output == null ||
    !Array.isArray((output as { content?: unknown }).content)
  ) {
    return output;
  }
  return (
    output as { content: Array<{ type?: string; text?: unknown }> }
  ).content
    .filter(item => item.type === 'text')
    .map(item => String(item.text ?? ''))
    .join('\n');
}

function PiPartView({
  part,
}: {
  part: PiHarnessAgentMessage['parts'][number];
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
  exampleLabel,
}: {
  exampleLabel: string;
}) {
  return (
    <HarnessChat<PiHarnessAgentMessage>
      exampleLabel={exampleLabel}
      PartView={PiPartView}
    />
  );
}
