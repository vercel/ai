import { BUILTIN_TOOL_NAMES } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, test } from 'vitest';
import {
  CLAUDE_CODE_BUILTIN_TOOLS,
  CLAUDE_CODE_DISABLED_BUILTIN_TOOLS,
  isClaudeCodeBuiltinToolName,
} from './claude-code-builtin-tools';

describe('CLAUDE_CODE_BUILTIN_TOOLS', () => {
  test('declares every built-in tool that the Claude Agent SDK lists except disabled tools', () => {
    expect(
      BUILTIN_TOOL_NAMES.map(name =>
        name === 'AskUserQuestion' ? 'askUserQuestions' : name,
      ).filter(name => !isClaudeCodeBuiltinToolName(name)),
    ).toEqual([...CLAUDE_CODE_DISABLED_BUILTIN_TOOLS]);

    expect(isClaudeCodeBuiltinToolName('PowerShell')).toBe(false);
    expect(Object.hasOwn(CLAUDE_CODE_BUILTIN_TOOLS, 'PowerShell')).toBe(false);
  });

  test("declares the tools of Claude Code's default preset", () => {
    const presetTools = [
      'Agent',
      'askUserQuestions',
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

  test('describes Monitor and NotebookEdit canonically', () => {
    const { Monitor, NotebookEdit } = CLAUDE_CODE_BUILTIN_TOOLS;

    expect(Monitor.canonicalTool?.kind).toBe('shell');
    expect(
      Monitor.canonicalTool?.kind === 'shell' &&
        Monitor.canonicalTool.getCommand({
          command: 'tail -f app.log',
          description: 'watch logs',
        } as never),
    ).toBe('tail -f app.log');
    expect(
      Monitor.canonicalTool?.kind === 'shell' &&
        Monitor.canonicalTool.getCommand({
          ws: { url: 'wss://example.com' },
          description: 'watch ws',
        } as never),
    ).toBeUndefined();

    expect(NotebookEdit.canonicalTool?.kind).toBe('editFile');
    expect(
      NotebookEdit.canonicalTool?.kind === 'editFile' &&
        NotebookEdit.canonicalTool.getFilePath({
          notebook_path: '/workspace/demo.ipynb',
          new_source: 'print(1)',
        }),
    ).toBe('/workspace/demo.ipynb');
  });
});
