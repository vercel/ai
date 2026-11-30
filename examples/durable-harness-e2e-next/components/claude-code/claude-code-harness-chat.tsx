'use client';

import type { ClaudeCodeHarnessAgentMessage as ClaudeCodeBasicHarnessAgentMessage } from '@/agent/claude-code/basic';
import type { ClaudeCodeHarnessAgentMessage as ClaudeCodeMcpContext7HarnessAgentMessage } from '@/agent/claude-code/mcp-context7';
import type { ClaudeCodeHarnessAgentMessage as ClaudeCodeWeatherToolApprovalHarnessAgentMessage } from '@/agent/claude-code/weather-tool-approval';
import HarnessChat, { CommonPartView } from '@/components/harness-chat';
import HarnessBashToolView from '@/components/tool/harness-bash-tool-view';
import HarnessFileToolView from '@/components/tool/harness-file-tool-view';
import HarnessToolView from '@/components/tool/harness-tool-view';
import type { AgentConfigurationName } from '@/lib/harness';

type ClaudeCodeHarnessAgentMessage = {
  basic: ClaudeCodeBasicHarnessAgentMessage;
  'mcp-context7': ClaudeCodeMcpContext7HarnessAgentMessage;
  'weather-tool-approval': ClaudeCodeWeatherToolApprovalHarnessAgentMessage;
}[AgentConfigurationName];

const FILE_TOOL_LABELS = {
  'tool-Read': 'Read',
  'tool-Write': 'Write',
  'tool-Edit': 'Edit',
} as const;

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
  switch (part.type) {
    case 'tool-Bash': {
      return (
        <HarnessBashToolView
          invocation={
            part.state === 'output-available'
              ? { ...part, output: toOutputText(part.output) }
              : part
          }
        />
      );
    }
    case 'tool-Read':
    case 'tool-Write':
    case 'tool-Edit': {
      return (
        <HarnessFileToolView
          label={FILE_TOOL_LABELS[part.type]}
          invocation={part}
        />
      );
    }
    case 'tool-Glob':
    case 'tool-Grep': {
      return (
        <HarnessToolView
          toolName={part.type.replace(/^tool-/, '').toLowerCase()}
          toolArg={
            typeof part.input === 'object' && part.input != null
              ? ((part.input as { pattern?: string }).pattern ?? '')
              : ''
          }
          state={part.state}
          output={
            part.state === 'output-available'
              ? toOutputText(part.output)
              : undefined
          }
        />
      );
    }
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
