import { generateId } from '@ai-sdk/provider-utils';

/**
 * OS process that runs a drive, recorded on its `drive-start`. Recovery uses
 * it to prove that a drive which left attempts unfinished is gone, without
 * any record written by the drive itself.
 */
export type HarnessAgentDriveProcess = {
  /**
   * `process.pid` of the process.
   */
  readonly pid: number;

  /**
   * Random ID minted once per process start. Tells this process apart from
   * any later process, including one that reuses the pid.
   */
  readonly bootId: string;

  /**
   * Host name of the machine the process runs on. A process on another host
   * is never judged.
   */
  readonly hostname: string;

  /**
   * Start time of the process in epoch milliseconds, compared with the start
   * time the OS reports for the pid to detect pid reuse.
   */
  readonly startedAt: number;
};

/**
 * Process-wide state, kept on `globalThis` under a registered symbol, since
 * bundlers may load several copies of this module into one process (e.g. one
 * per Next.js route), and they must all agree on the process's identity and
 * on the drives running in it.
 */
type DriveProcessState = {
  /**
   * Whether this process's identity was determined, so that it is
   * determined only once, including when it cannot be identified.
   */
  identified: boolean;

  /**
   * Identity of this process, if it can be identified.
   */
  identity?: HarnessAgentDriveProcess;

  /**
   * IDs of the drives that run in this process.
   */
  runningDriveIds: Set<string>;
};

const STATE_KEY = Symbol.for('ai-sdk.harness-agent.drive-process');

/**
 * Tolerance for comparing a recorded process start time with the one
 * derived from the OS, which reports elapsed time in whole seconds.
 */
const START_TIME_TOLERANCE_MS = 3000;

/**
 * Returns Node's `process`, read from `globalThis` so that this module loads
 * in runtimes without it. Its members may still be missing in runtimes that
 * only emulate parts of it.
 */
function getNodeProcess(): Partial<NodeJS.Process> | undefined {
  return (globalThis as { process?: Partial<NodeJS.Process> }).process;
}

/**
 * Returns the process-wide state, created on first use.
 */
function getState(): DriveProcessState {
  const holder = globalThis as { [STATE_KEY]?: DriveProcessState };
  holder[STATE_KEY] ??= { identified: false, runningDriveIds: new Set() };
  return holder[STATE_KEY];
}

const BROWSER_TAB_HOST_PREFIX = 'browser-tab:';
const BROWSER_TAB_ID_STORAGE_KEY = 'ai-sdk.harness-agent.tab-id';

/**
 * Returns a stable host identifier scoped to the current browser tab via
 * `sessionStorage`, or `undefined` outside a browser or when storage is
 * unavailable.
 */
function getBrowserTabHost(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    let tabId = window.sessionStorage.getItem(BROWSER_TAB_ID_STORAGE_KEY);
    if (!tabId) {
      tabId = generateId();
      window.sessionStorage.setItem(BROWSER_TAB_ID_STORAGE_KEY, tabId);
    }
    return `${BROWSER_TAB_HOST_PREFIX}${tabId}`;
  } catch {
    return undefined;
  }
}

/**
 * Returns the identity of this process, computed once per process, or
 * `undefined` where processes cannot be identified and checked: outside
 * Node/browsers, and on Vercel, where a function instance's process cannot be
 * checked from another instance and recovery relies on queue redelivery and
 * the runtime deadline instead.
 */
export function getDriveProcess(): HarnessAgentDriveProcess | undefined {
  const state = getState();
  if (state.identified) return state.identity;
  state.identified = true;

  const nodeProcess = getNodeProcess();
  const os = nodeProcess?.getBuiltinModule?.('node:os');
  if (
    !nodeProcess?.env?.VERCEL &&
    typeof nodeProcess?.pid === 'number' &&
    typeof nodeProcess.uptime === 'function' &&
    os != null
  ) {
    state.identity = {
      pid: nodeProcess.pid,
      bootId: generateId(),
      hostname: os.hostname(),
      startedAt: Math.round(Date.now() - nodeProcess.uptime() * 1000),
    };
    return state.identity;
  }

  const browserTabHost = getBrowserTabHost();
  if (browserTabHost != null) {
    state.identity = {
      pid: 0,
      bootId: generateId(),
      hostname: browserTabHost,
      startedAt: Date.now(),
    };
    return state.identity;
  }

  return undefined;
}

/**
 * Registers a drive as running in this process until the returned function
 * is called.
 */
export function trackRunningDrive(options: {
  /**
   * Identifier of the drive.
   */
  driveId: string;
}): () => void {
  const { runningDriveIds } = getState();
  runningDriveIds.add(options.driveId);
  return () => {
    runningDriveIds.delete(options.driveId);
  };
}

/**
 * Returns whether the drive recorded with the given process is provably
 * gone because its process is. Returns `false` whenever that cannot be told
 * for certain, since a live drive must never be taken for gone:
 *
 * - This process cannot be identified, or the drive ran on another host.
 * - The drive ran in this very process (same `bootId`): it is gone unless it
 *   is still running here.
 * - Otherwise its process is gone if its pid is free, belongs to a zombie, or
 *   now belongs to a process that started at another time (a reused pid).
 */
export function isDriveProcessGone(options: {
  /**
   * Identifier of the drive.
   */
  driveId: string;

  /**
   * Process recorded on the drive's `drive-start`.
   */
  process: HarnessAgentDriveProcess;
}): boolean {
  const { driveId, process: driveProcess } = options;
  const self = getDriveProcess();
  if (self == null || driveProcess.hostname !== self.hostname) return false;
  if (driveProcess.bootId === self.bootId) {
    return !getState().runningDriveIds.has(driveId);
  }
  if (driveProcess.hostname.startsWith(BROWSER_TAB_HOST_PREFIX)) {
    return true;
  }
  return isProcessGone({ process: driveProcess });
}

/**
 * Returns whether a process with the given pid exists, including a zombie.
 * A process that exists but cannot be signaled by this one counts as alive.
 */
function isAlive(options: {
  /**
   * Pid of the process.
   */
  pid: number;
}): boolean {
  try {
    getNodeProcess()?.kill?.(options.pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: unknown }).code === 'EPERM';
  }
}

/**
 * Parses an elapsed time as `ps` reports it (`[[dd-]hh:]mm:ss`) into
 * seconds.
 */
function parseElapsedSeconds(options: {
  /**
   * Elapsed time as `ps` reports it.
   */
  elapsed: string;
}): number {
  const [days, clock] = options.elapsed.includes('-')
    ? options.elapsed.split('-')
    : ['0', options.elapsed];
  const parts = clock.split(':').map(Number);
  while (parts.length < 3) parts.unshift(0);
  const [hours, minutes, seconds] = parts;
  return Number(days) * 86_400 + hours * 3600 + minutes * 60 + seconds;
}

/**
 * Parses `/proc/<pid>/stat` and `/proc/stat` into the process state and start
 * time in epoch milliseconds, or `undefined` if either input cannot be parsed.
 *
 * Linux defines `USER_HZ` as 100 ticks per second for `/proc/<pid>/stat`
 * field 22 (`starttime`), which is measured from the boot time reported by
 * `/proc/stat`'s `btime` line.
 */
export function parseLinuxProcStat(options: {
  /**
   * Contents of `/proc/<pid>/stat`.
   */
  pidStat: string;

  /**
   * Contents of `/proc/stat`.
   */
  procStat: string;
}): { readonly state: string; readonly startedAt: number } | undefined {
  const closeParen = options.pidStat.lastIndexOf(')');
  if (closeParen === -1) return undefined;
  const fields = options.pidStat
    .slice(closeParen + 1)
    .trim()
    .split(/\s+/);
  const state = fields[0];
  const startTicks = Number(fields[19]);
  if (!state || !Number.isFinite(startTicks)) return undefined;

  const btimeMatch = /^btime\s+(\d+)\b/m.exec(options.procStat);
  if (btimeMatch == null) return undefined;
  const bootTimeSeconds = Number(btimeMatch[1]);
  if (!Number.isFinite(bootTimeSeconds)) return undefined;

  return {
    state,
    startedAt: Math.round((bootTimeSeconds + startTicks / 100) * 1000),
  };
}

/**
 * Checks whether a Linux process is gone via `/proc/<pid>/stat` and
 * `/proc/stat` without spawning `ps`, or returns `undefined` if `/proc` is
 * unavailable or unparseable.
 */
function isLinuxProcProcessGone(options: {
  /**
   * Recorded process.
   */
  process: HarnessAgentDriveProcess;
}): boolean | undefined {
  const nodeProcess = getNodeProcess();
  if (nodeProcess?.platform !== 'linux') return undefined;
  const fs = nodeProcess.getBuiltinModule?.('node:fs');
  if (fs == null) return undefined;

  let pidStat: string;
  try {
    pidStat = fs.readFileSync(`/proc/${options.process.pid}/stat`, 'utf8');
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ENOENT') return true;
    return undefined;
  }

  let procStat: string;
  try {
    procStat = fs.readFileSync('/proc/stat', 'utf8');
  } catch {
    return undefined;
  }

  const info = parseLinuxProcStat({ pidStat, procStat });
  if (info == null) return undefined;
  if (info.state === 'Z' || info.state === 'X') return true;
  return (
    Math.abs(info.startedAt - options.process.startedAt) >
    START_TIME_TOLERANCE_MS
  );
}

/**
 * Returns whether the recorded process is gone, as the OS reports it at
 * this moment: its pid is free, belongs to a zombie, or belongs to a
 * process that started at another time. Returns `false` if that cannot be
 * told, e.g. because neither `/proc` nor `ps` is available.
 */
function isProcessGone(options: {
  /**
   * Recorded process.
   */
  process: HarnessAgentDriveProcess;
}): boolean {
  const { pid, startedAt } = options.process;
  if (!isAlive({ pid })) return true;

  const linuxGone = isLinuxProcProcessGone({ process: options.process });
  if (linuxGone !== undefined) return linuxGone;

  const childProcess =
    getNodeProcess()?.getBuiltinModule?.('node:child_process');
  if (childProcess == null) return false;

  let output: string;
  try {
    output = childProcess
      .execFileSync('ps', ['-o', 'stat=,etime=', '-p', String(pid)], {
        encoding: 'utf8',
        timeout: 2000,
      })
      .trim();
  } catch {
    /*
     * `ps` exits with an error for a pid that is gone by now, but also when
     * it is unavailable, so only a failed liveness check counts as gone.
     */
    return !isAlive({ pid });
  }
  if (output === '') return true;

  const [state = '', elapsed = ''] = output.split(/\s+/);
  if (state.startsWith('Z')) return true;
  const pidStartedAt = Date.now() - parseElapsedSeconds({ elapsed }) * 1000;
  return Math.abs(pidStartedAt - startedAt) > START_TIME_TOLERANCE_MS;
}
