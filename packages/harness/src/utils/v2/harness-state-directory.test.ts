import { describe, expect, test } from 'vitest';
import {
  harnessDataDirectoryPath,
  harnessSessionDataDirectoryPath,
} from './harness-state-directory';

describe('harnessSessionDataDirectoryPath', () => {
  test('builds the per-session path under agent-runs with optional relativePath', () => {
    expect(
      harnessSessionDataDirectoryPath({
        homeDir: '/home/user',
        sessionId: 'session-1',
      }),
    ).toBe('/home/user/.ai-sdk-harness/agent-runs/session-1');

    expect(
      harnessSessionDataDirectoryPath({
        homeDir: '/home/user',
        sessionId: 'session-1',
        relativePath: 'skills',
      }),
    ).toBe('/home/user/.ai-sdk-harness/agent-runs/session-1/skills');
  });

  test('encodes path separators and dot segments in sessionId', () => {
    expect(
      harnessSessionDataDirectoryPath({
        homeDir: '/home/user',
        sessionId: '../escape/id',
      }),
    ).toBe('/home/user/.ai-sdk-harness/agent-runs/..%2Fescape%2Fid');

    expect(
      harnessSessionDataDirectoryPath({
        homeDir: '/home/user',
        sessionId: '..',
      }),
    ).toBe('/home/user/.ai-sdk-harness/agent-runs/%2E%2E');
  });
});

describe('harnessDataDirectoryPath', () => {
  test('builds the per-harness path under harness with optional relativePath', () => {
    expect(
      harnessDataDirectoryPath({
        homeDir: '/home/user',
        harnessId: 'pi',
      }),
    ).toBe('/home/user/.ai-sdk-harness/harness/pi');

    expect(
      harnessDataDirectoryPath({
        homeDir: '/home/user',
        harnessId: 'pi',
        relativePath: 'cache/models',
      }),
    ).toBe('/home/user/.ai-sdk-harness/harness/pi/cache/models');
  });

  test('encodes path separators and dot segments in harnessId', () => {
    expect(
      harnessDataDirectoryPath({
        homeDir: '/home/user',
        harnessId: '../bad/id',
      }),
    ).toBe('/home/user/.ai-sdk-harness/harness/..%2Fbad%2Fid');
  });
});
