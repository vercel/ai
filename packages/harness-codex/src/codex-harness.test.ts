import type { HarnessV2DriveContext } from '@ai-sdk/harness';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createCodex } from './codex-harness';

const { driveConstructorMock, driveRunMock } = vi.hoisted(() => ({
  driveConstructorMock: vi.fn(),
  driveRunMock: vi.fn(async () => {}),
}));

vi.mock('./codex-drive', () => ({
  CodexDrive: class MockCodexDrive {
    constructor(options: unknown) {
      driveConstructorMock(options);
    }

    run = driveRunMock;
  },
}));

describe('createCodex', () => {
  beforeEach(() => {
    driveConstructorMock.mockReset();
    driveRunMock.mockClear();
  });

  test('forwards codexConfig, webSearch, backgroundTerminals, and subAgents to CodexDrive', async () => {
    const harness = createCodex({
      codexConfig: { model_reasoning_summary: 'concise' },
      webSearch: true,
      backgroundTerminals: true,
      subAgents: true,
    });
    const context = {} as HarnessV2DriveContext;

    await harness.drive({ sessionId: 'session-1', context });

    expect(driveConstructorMock).toHaveBeenCalledWith({
      context,
      sessionId: 'session-1',
      codexConfig: { model_reasoning_summary: 'concise' },
      webSearch: true,
      backgroundTerminals: true,
      subAgents: true,
    });
  });

  test('ignores removed V1 settings at runtime without throwing', async () => {
    const harness = createCodex({
      port: 4000,
      reasoningEffort: 'high',
      mcpServers: {},
    } as never);

    await harness.drive({
      sessionId: 'session-1',
      context: {} as HarnessV2DriveContext,
    });

    expect(driveConstructorMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'session-1',
        codexConfig: undefined,
        webSearch: undefined,
      }),
    );
  });
});
