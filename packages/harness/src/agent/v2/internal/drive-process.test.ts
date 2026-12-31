import { spawnSync } from 'node:child_process';
import { describe, expect, test, vi } from 'vitest';
import {
  getDriveProcess,
  isDriveProcessGone,
  parseLinuxProcStat,
  trackRunningDrive,
  type HarnessAgentDriveProcess,
} from './drive-process';

function getLocalDriveProcess() {
  // Vercel CI sets VERCEL even for test workers. Unset it just while
  // getDriveProcess caches the worker's real PID.
  vi.stubEnv('VERCEL', undefined);
  try {
    return getDriveProcess();
  } finally {
    vi.unstubAllEnvs();
  }
}

const self = getLocalDriveProcess();

describe.skipIf(self == null)('isDriveProcessGone', () => {
  const current = self as HarnessAgentDriveProcess;

  test('identifies this process once', () => {
    expect(getDriveProcess()).toBe(current);
    expect(current).toEqual({
      pid: process.pid,
      bootId: expect.any(String),
      hostname: expect.any(String),
      startedAt: expect.any(Number),
    });
  });

  test('treats a drive of this process as gone only once it no longer runs', () => {
    const untrack = trackRunningDrive({ driveId: 'drive' });
    expect(isDriveProcessGone({ driveId: 'drive', process: current })).toBe(
      false,
    );
    untrack();
    expect(isDriveProcessGone({ driveId: 'drive', process: current })).toBe(
      true,
    );
  });

  test('treats a live process of another boot as not gone', () => {
    expect(
      isDriveProcessGone({
        driveId: 'drive',
        process: { ...current, bootId: 'other-boot' },
      }),
    ).toBe(false);
  });

  test('treats an exited process as gone', () => {
    const { pid } = spawnSync(process.execPath, ['-e', '']);
    expect(
      isDriveProcessGone({
        driveId: 'drive',
        process: { ...current, pid, bootId: 'other-boot' },
      }),
    ).toBe(true);
  });

  test('treats a reused pid as gone', () => {
    expect(
      isDriveProcessGone({
        driveId: 'drive',
        process: { ...current, bootId: 'other-boot', startedAt: 0 },
      }),
    ).toBe(true);
  });

  test('never judges a process on another host', () => {
    const { pid } = spawnSync(process.execPath, ['-e', '']);
    expect(
      isDriveProcessGone({
        driveId: 'drive',
        process: {
          ...current,
          pid,
          bootId: 'other-boot',
          hostname: `${current.hostname}-other`,
        },
      }),
    ).toBe(false);
  });
});

describe('parseLinuxProcStat', () => {
  const procStat = [
    'cpu  100 0 50 1000 0 0 0 0 0 0',
    'btime 1700000000',
    'processes 42',
  ].join('\n');

  test('parses process state and start time even when comm contains spaces and parentheses', () => {
    const pidStat =
      '1234 (node (worker) 1) S 1 1234 1234 0 -1 4194304 0 0 0 0 0 0 0 0 20 0 1 0 12345 0';

    expect(parseLinuxProcStat({ pidStat, procStat })).toEqual({
      state: 'S',
      startedAt: (1_700_000_000 + 123.45) * 1000,
    });
  });

  test('parses zombie state', () => {
    const pidStat =
      '1234 (node) Z 1 1234 1234 0 -1 4194304 0 0 0 0 0 0 0 0 20 0 1 0 500 0';

    expect(parseLinuxProcStat({ pidStat, procStat })).toEqual({
      state: 'Z',
      startedAt: (1_700_000_000 + 5) * 1000,
    });
  });

  test('returns undefined when stat input is malformed or missing btime', () => {
    expect(
      parseLinuxProcStat({ pidStat: 'malformed', procStat }),
    ).toBeUndefined();
    expect(
      parseLinuxProcStat({
        pidStat: '1234 (node) S 1 2 3',
        procStat,
      }),
    ).toBeUndefined();
    expect(
      parseLinuxProcStat({
        pidStat:
          '1234 (node) S 1 1234 1234 0 -1 4194304 0 0 0 0 0 0 0 0 20 0 1 0 500 0',
        procStat: 'cpu 0 0 0 0',
      }),
    ).toBeUndefined();
  });
});
