import type { HarnessV2DriveContext } from '@ai-sdk/harness';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createClaudeCode } from './claude-code-harness';

const { driveConstructorMock, driveRunMock } = vi.hoisted(() => ({
  driveConstructorMock: vi.fn(),
  driveRunMock: vi.fn(async () => {}),
}));

vi.mock('./claude-code-drive', () => ({
  ClaudeCodeDrive: class MockClaudeCodeDrive {
    constructor(options: unknown) {
      driveConstructorMock(options);
    }

    run = driveRunMock;
  },
}));

describe('createClaudeCode', () => {
  beforeEach(() => {
    driveConstructorMock.mockReset();
    driveRunMock.mockClear();
  });

  test('forwards settings to ClaudeCodeDrive', async () => {
    const managedSettings = {
      permissions: { deny: ['Bash(rm -rf *)'] },
      availableModels: ['claude-sonnet-4-5'],
    };
    const harness = createClaudeCode({
      autoMode: { enabled: true, additionalDirectories: ['/shared'] },
      skillOverrides: { init: 'off' },
      maxBudgetUsd: 1.5,
      excludeDynamicSections: true,
      agentProgressSummaries: true,
      forwardSubagentText: true,
      backgroundTasks: true,
      env: { DEPLOYMENT_ENV: 'staging' },
      managedSettings,
    });
    const context = {} as HarnessV2DriveContext;

    managedSettings.permissions.deny.push('Bash(curl *)');
    managedSettings.availableModels.push('claude-opus-4-5');

    await harness.drive({ sessionId: 'session-1', context });

    expect(driveConstructorMock).toHaveBeenCalledWith({
      context,
      sessionId: 'session-1',
      autoMode: { enabled: true, additionalDirectories: ['/shared'] },
      skillOverrides: { init: 'off' },
      maxBudgetUsd: 1.5,
      excludeDynamicSections: true,
      agentProgressSummaries: true,
      forwardSubagentText: true,
      backgroundTasks: true,
      env: { DEPLOYMENT_ENV: 'staging' },
      managedSettings: {
        permissions: { deny: ['Bash(rm -rf *)'] },
        availableModels: ['claude-sonnet-4-5'],
      },
    });
  });

  test('folds deprecated top-level additionalDirectories into autoMode and logs a warning', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const harness = createClaudeCode({
        autoMode: true,
        additionalDirectories: ['/shared'],
      });
      await harness.drive({
        sessionId: 'session-1',
        context: {} as HarnessV2DriveContext,
      });

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('`additionalDirectories` is deprecated'),
      );
      expect(driveConstructorMock).toHaveBeenCalledWith(
        expect.objectContaining({
          autoMode: { enabled: true, additionalDirectories: ['/shared'] },
        }),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('prefers autoMode.additionalDirectories over deprecated top-level additionalDirectories', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const harness = createClaudeCode({
        autoMode: { enabled: true, additionalDirectories: ['/preferred'] },
        additionalDirectories: ['/legacy'],
      });
      await harness.drive({
        sessionId: 'session-1',
        context: {} as HarnessV2DriveContext,
      });

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('`additionalDirectories` is deprecated'),
      );
      expect(driveConstructorMock).toHaveBeenCalledWith(
        expect.objectContaining({
          autoMode: { enabled: true, additionalDirectories: ['/preferred'] },
        }),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('ignores removed V1 settings at runtime without throwing', async () => {
    const legacySettings = {
      maxTurns: 10,
      toolHints: { lookup: { readOnly: true } },
      port: 4000,
      strictMcpConfig: true,
      questionTimeoutMs: 5000,
    };
    const harness = createClaudeCode(legacySettings as never);

    await harness.drive({
      sessionId: 'session-1',
      context: {} as HarnessV2DriveContext,
    });

    expect(driveConstructorMock).toHaveBeenCalledWith(
      expect.objectContaining({
        autoMode: { enabled: false },
      }),
    );
  });
});
