import { BUILTIN_TOOL_NAMES } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, test } from 'vitest';
import {
  CLAUDE_CODE_BUILTIN_TOOLS,
  isClaudeCodeBuiltinToolName,
} from './claude-code-builtin-tools';

describe('CLAUDE_CODE_BUILTIN_TOOLS', () => {
  test('declares every built-in tool that the Claude Agent SDK lists', () => {
    expect(
      BUILTIN_TOOL_NAMES.filter(name => !isClaudeCodeBuiltinToolName(name)),
    ).toEqual([]);
  });

  test("declares the tools of Claude Code's default preset", () => {
    const presetTools = [
      'Agent',
      'AskUserQuestion',
      'Bash',
      'CronCreate',
      'CronDelete',
      'CronList',
      'DesignSync',
      'Edit',
      'EnterPlanMode',
      'EnterWorktree',
      'ExitPlanMode',
      'ExitWorktree',
      'ListAgents',
      'Monitor',
      'NotebookEdit',
      'PushNotification',
      'Read',
      'ReportFindings',
      'ScheduleWakeup',
      'SendMessage',
      'Skill',
      'TaskStop',
      'ToolSearch',
      'WebFetch',
      'WebSearch',
      'Workflow',
      'Write',
    ];

    expect(
      presetTools.filter(name => !isClaudeCodeBuiltinToolName(name)),
    ).toEqual([]);
  });

  test('describes web tools canonically', () => {
    const { WebFetch, WebSearch } = CLAUDE_CODE_BUILTIN_TOOLS;

    expect(WebFetch.canonicalTool).toMatchObject({ kind: 'webFetch' });
    expect(
      WebFetch.canonicalTool?.kind === 'webFetch' &&
        WebFetch.canonicalTool.getUrl({
          url: 'https://example.com',
          prompt: 'Summarize.',
        }),
    ).toBe('https://example.com');
    expect(WebSearch.canonicalTool).toMatchObject({ kind: 'webSearch' });
    expect(
      WebSearch.canonicalTool?.kind === 'webSearch' &&
        WebSearch.canonicalTool.getQuery({ query: 'ai sdk' }),
    ).toBe('ai sdk');
  });
});
