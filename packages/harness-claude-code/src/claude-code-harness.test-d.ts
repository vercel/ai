import type { HarnessV2 } from '@ai-sdk/harness';
import { describe, expectTypeOf, test } from 'vitest';
import {
  claudeCode,
  createClaudeCode,
  type ClaudeCodeAutoModeConfig,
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
      boolean | undefined
    >();
    expectTypeOf<ClaudeCodeHarnessSettings['managedSettings']>().toEqualTypeOf<
      ClaudeCodeManagedSettings | undefined
    >();

    // @ts-expect-error - backgroundTasks must be a boolean
    createClaudeCode({ backgroundTasks: 'true' });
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
});
