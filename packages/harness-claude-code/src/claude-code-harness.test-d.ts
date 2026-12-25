import type { HarnessV2 } from '@ai-sdk/harness';
import { describe, expectTypeOf, test } from 'vitest';
import {
  claudeCode,
  createClaudeCode,
  type ClaudeCodeAgentDefinition,
  type ClaudeCodeAutoModeConfig,
  type ClaudeCodeBackgroundTasksConfig,
  type ClaudeCodeHarnessSettings,
  type ClaudeCodeManagedSettings,
} from './index';

describe('createClaudeCode types', () => {
  test('createClaudeCode returns a HarnessV2 adapter', () => {
    expectTypeOf(createClaudeCode()).toExtend<HarnessV2>();
    expectTypeOf(claudeCode).toExtend<HarnessV2>();
  });

  test('createClaudeCode accepts boolean or object autoMode', () => {
    expectTypeOf<ClaudeCodeHarnessSettings['autoMode']>().toEqualTypeOf<
      ClaudeCodeAutoModeConfig | undefined
    >();
    expectTypeOf(createClaudeCode({ autoMode: true })).toExtend<HarnessV2>();
    createClaudeCode({ autoMode: false });
    createClaudeCode({
      autoMode: {
        enabled: true,
        additionalDirectories: ['/shared'],
      },
    });
    // @ts-expect-error - autoMode must be a boolean or config object, not a permission mode string
    createClaudeCode({ autoMode: 'auto' });
  });

  test('createClaudeCode accepts restored settings and deprecated additionalDirectories', () => {
    const settings: ClaudeCodeHarnessSettings = {
      autoMode: { enabled: true, additionalDirectories: ['/opt/data'] },
      additionalDirectories: ['/legacy'],
      skillOverrides: { init: 'off', review: 'name-only' },
      maxBudgetUsd: 2.5,
      fallbackModel: 'anthropic/claude-sonnet-4.6',
      excludeDynamicSections: true,
      agentProgressSummaries: true,
      forwardSubagentText: true,
      backgroundTasks: true,
      env: { DEPLOYMENT_ENV: 'staging' },
      managedSettings: {
        permissions: { deny: ['Bash(rm -rf *)'] },
        availableModels: ['claude-sonnet-4-5'],
        sandbox: { network: { allowManagedDomainsOnly: true } },
      },
    };
    expectTypeOf(createClaudeCode(settings)).toExtend<HarnessV2>();
    expectTypeOf<ClaudeCodeHarnessSettings['backgroundTasks']>().toEqualTypeOf<
      ClaudeCodeBackgroundTasksConfig | undefined
    >();
    createClaudeCode({ backgroundTasks: false });
    createClaudeCode({ backgroundTasks: { enabled: true } });
    createClaudeCode({ backgroundTasks: { enabled: true, waitMs: 30_000 } });
    expectTypeOf<ClaudeCodeHarnessSettings['managedSettings']>().toEqualTypeOf<
      ClaudeCodeManagedSettings | undefined
    >();
    expectTypeOf<ClaudeCodeHarnessSettings['fallbackModel']>().toEqualTypeOf<
      string | undefined
    >();

    // @ts-expect-error - fallbackModel must be a string
    createClaudeCode({ fallbackModel: ['claude-sonnet-4-6'] });

    // @ts-expect-error - backgroundTasks must be a boolean or config object
    createClaudeCode({ backgroundTasks: 'true' });
    // @ts-expect-error - backgroundTasks object requires enabled
    createClaudeCode({ backgroundTasks: { waitMs: 30_000 } });
    // @ts-expect-error - settingSources is intentionally not supported
    createClaudeCode({ settingSources: ['project'] });
    // @ts-expect-error - settings is intentionally not supported
    createClaudeCode({ settings: { permissions: { allow: ['Bash'] } } });

    // @ts-expect-error - invalid skillOverrides value
    createClaudeCode({ skillOverrides: { init: 'disabled' } });
    // @ts-expect-error - maxTurns is not supported in V2
    createClaudeCode({ maxTurns: 10 });
    // @ts-expect-error - toolHints is not supported in V2
    createClaudeCode({ toolHints: { lookup: { readOnly: true } } });
  });

  test('createClaudeCode accepts programmatic agent definitions with safe subset of fields', () => {
    expectTypeOf<ClaudeCodeHarnessSettings['agents']>().toEqualTypeOf<
      Readonly<Record<string, ClaudeCodeAgentDefinition>> | undefined
    >();

    const agent: ClaudeCodeAgentDefinition = {
      description: 'Reviews diffs for bugs',
      prompt: 'Inspect the diff and list bugs.',
      tools: ['Read', 'Grep', 'mcp__harness__lookup'],
      disallowedTools: ['Bash'],
      model: 'sonnet',
      skills: ['code-review'],
      maxTurns: 10,
      effort: 'high',
    };
    expectTypeOf(
      createClaudeCode({ agents: { reviewer: agent } }),
    ).toExtend<HarnessV2>();

    createClaudeCode({
      agents: {
        numericEffort: {
          description: 'Uses numeric effort',
          prompt: 'Help.',
          effort: 3,
        },
      },
    });

    createClaudeCode({
      agents: {
        unsafe: {
          description: 'Unsafe',
          prompt: 'Unsafe',
          // @ts-expect-error - permissionMode is intentionally omitted
          permissionMode: 'bypassPermissions',
        },
      },
    });

    createClaudeCode({
      agents: {
        unsafe: {
          description: 'Unsafe',
          prompt: 'Unsafe',
          // @ts-expect-error - mcpServers is intentionally omitted
          mcpServers: ['custom'],
        },
      },
    });

    createClaudeCode({
      agents: {
        unsafe: {
          description: 'Unsafe',
          prompt: 'Unsafe',
          // @ts-expect-error - memory is intentionally omitted
          memory: 'project',
        },
      },
    });

    createClaudeCode({
      agents: {
        outOfScope: {
          description: 'Out of scope',
          prompt: 'Out of scope',
          // @ts-expect-error - background is intentionally omitted
          background: true,
        },
      },
    });
  });
});
