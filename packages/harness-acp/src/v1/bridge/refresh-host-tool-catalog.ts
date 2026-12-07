import type { HarnessV1BridgeToolWire } from '@ai-sdk/harness';
import { HarnessBridgeCapabilityUnsupportedError } from '@ai-sdk/harness/bridge';
import type { HostToolRelay } from './host-tool-relay';

/**
 * How long a prompt waits for the agent to reload the host tool catalog of an
 * MCP server that is already running.
 */
export const CATALOG_REFRESH_TIMEOUT_MS = 10_000;

/**
 * How long the first prompt of a session waits for the agent to load the host
 * tool catalog. The agent has to start its session MCP servers first, which
 * takes longer than a reload, in particular on a cold sandbox.
 */
export const INITIAL_CATALOG_REFRESH_TIMEOUT_MS = 60_000;

/*
 * Some ACP agents start session MCP servers only after receiving the first
 * prompt. Starting that prompt before waiting lets those agents discover the
 * initial catalog, while the relay's revision checks still reject stale or
 * unknown tool invocations.
 *
 * The wait ends without an error when `abortSignal` is aborted: a cancelled
 * prompt does not need the catalog. The agent may not have loaded it then.
 */
export async function promptAndRefreshInitialHostToolCatalog({
  startPrompt,
  relay,
  tools,
  harnessId,
  timeoutMs = INITIAL_CATALOG_REFRESH_TIMEOUT_MS,
  abortSignal,
}: {
  startPrompt: () => Promise<unknown>;
  relay: Pick<HostToolRelay, 'updateCatalog' | 'waitForCatalogRefresh'>;
  tools: ReadonlyArray<HarnessV1BridgeToolWire>;
  harnessId: string;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
}): Promise<void> {
  void startPrompt();
  await refreshHostToolCatalog({
    relay,
    tools,
    harnessId,
    timeoutMs,
    abortSignal,
  });
}

export async function refreshHostToolCatalog({
  relay,
  tools,
  harnessId,
  timeoutMs = CATALOG_REFRESH_TIMEOUT_MS,
  abortSignal,
}: {
  relay: Pick<HostToolRelay, 'updateCatalog' | 'waitForCatalogRefresh'>;
  tools: ReadonlyArray<HarnessV1BridgeToolWire>;
  harnessId: string;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
}): Promise<void> {
  const catalog = relay.updateCatalog({ tools });
  if (!catalog.changed && tools.length === 0) return;
  const refreshed = relay.waitForCatalogRefresh({
    revision: catalog.revision,
    timeoutMs,
  });
  if (
    await (abortSignal == null
      ? refreshed
      : raceWithAbort({ promise: refreshed, abortSignal }))
  ) {
    return;
  }
  throw new HarnessBridgeCapabilityUnsupportedError({
    harnessId,
    message:
      'The ACP agent did not load the active harness-owned MCP ' +
      `tool catalog to revision ${catalog.revision} before the next ` +
      'prompt, so host tools cannot be exposed safely.',
  });
}

/** Resolves to `true` as soon as `abortSignal` is aborted. */
async function raceWithAbort({
  promise,
  abortSignal,
}: {
  promise: Promise<boolean>;
  abortSignal: AbortSignal;
}): Promise<boolean> {
  if (abortSignal.aborted) return true;
  let onAbort!: () => void;
  const aborted = new Promise<boolean>(resolve => {
    onAbort = () => resolve(true);
  });
  abortSignal.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    abortSignal.removeEventListener('abort', onAbort);
  }
}
