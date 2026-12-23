import { generateId } from '@ai-sdk/provider-utils';

const GLOBAL_PID_KEY = '__aiSdkHarnessProcessId';

/**
 * Identifier for the current JS realm, attached to stream records alongside
 * `timestamp` so performance calculations never subtract timestamps recorded
 * on different machines' clocks.
 */
export const PROCESS_ID: string = (() => {
  const g = globalThis as Record<string, unknown>;
  if (typeof g[GLOBAL_PID_KEY] !== 'string') {
    g[GLOBAL_PID_KEY] = `p_${generateId()}`;
  }
  return g[GLOBAL_PID_KEY] as string;
})();

/**
 * Returns wall-clock epoch milliseconds with sub-millisecond resolution when
 * `performance.timeOrigin` and `performance.now()` are available.
 */
export function nowTimestamp(): number {
  const perf = globalThis.performance;
  if (perf != null && typeof perf.timeOrigin === 'number') {
    return perf.timeOrigin + perf.now();
  }
  return Date.now();
}
