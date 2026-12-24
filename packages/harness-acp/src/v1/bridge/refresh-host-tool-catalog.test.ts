import { HarnessBridgeCapabilityUnsupportedError } from '@ai-sdk/harness/bridge';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CATALOG_REFRESH_TIMEOUT_MS,
  INITIAL_CATALOG_REFRESH_TIMEOUT_MS,
  promptAndRefreshInitialHostToolCatalog,
  refreshHostToolCatalog,
} from './refresh-host-tool-catalog';

describe('refreshHostToolCatalog', () => {
  it('starts the initial prompt before waiting for lazy MCP discovery', async () => {
    let promptStarted = false;
    const startPrompt = vi.fn(async () => {
      promptStarted = true;
    });
    const waitForCatalogRefresh = vi.fn(async () => promptStarted);

    await promptAndRefreshInitialHostToolCatalog({
      startPrompt,
      relay: {
        updateCatalog: () => ({ changed: false, revision: 1 }),
        waitForCatalogRefresh,
      },
      tools: [{ name: 'weather', inputSchema: { type: 'object' } }],
      harnessId: 'lazy-acp',
      timeoutMs: 100,
    });

    expect(startPrompt).toHaveBeenCalledOnce();
    expect(waitForCatalogRefresh).toHaveBeenCalledWith({
      revision: 1,
      timeoutMs: 100,
    });
  });

  it('waits when a non-empty catalog is unchanged but may not be loaded', async () => {
    const waitForCatalogRefresh = vi.fn(async () => true);

    await refreshHostToolCatalog({
      relay: {
        updateCatalog: () => ({ changed: false, revision: 4 }),
        waitForCatalogRefresh,
      },
      tools: [{ name: 'weather', inputSchema: { type: 'object' } }],
      harnessId: 'generic-acp',
      timeoutMs: 100,
    });

    expect(waitForCatalogRefresh).toHaveBeenCalledWith({
      revision: 4,
      timeoutMs: 100,
    });
  });

  it('does not wait when an empty catalog is unchanged', async () => {
    const waitForCatalogRefresh = vi.fn(async () => true);

    await refreshHostToolCatalog({
      relay: {
        updateCatalog: () => ({ changed: false, revision: 4 }),
        waitForCatalogRefresh,
      },
      tools: [],
      harnessId: 'generic-acp',
      timeoutMs: 100,
    });

    expect(waitForCatalogRefresh).not.toHaveBeenCalled();
  });

  it('waits for a changed catalog revision', async () => {
    const waitForCatalogRefresh = vi.fn(async () => true);

    await refreshHostToolCatalog({
      relay: {
        updateCatalog: () => ({ changed: true, revision: 5 }),
        waitForCatalogRefresh,
      },
      tools: [],
      harnessId: 'generic-acp',
      timeoutMs: 100,
    });

    expect(waitForCatalogRefresh).toHaveBeenCalledWith({
      revision: 5,
      timeoutMs: 100,
    });
  });

  it('fails precisely when an agent does not refresh', async () => {
    const promise = refreshHostToolCatalog({
      relay: {
        updateCatalog: () => ({ changed: true, revision: 6 }),
        waitForCatalogRefresh: async () => false,
      },
      tools: [],
      harnessId: 'generic-acp',
      timeoutMs: 100,
    });

    await expect(promise).rejects.toSatisfy(error => {
      expect(HarnessBridgeCapabilityUnsupportedError.isInstance(error)).toBe(
        true,
      );
      expect(error).toMatchObject({
        name: 'AI_HarnessBridgeCapabilityUnsupportedError',
        harnessId: 'generic-acp',
        message:
          'The ACP agent did not load the active harness-owned MCP tool catalog to revision 6 before the next prompt, so host tools cannot be exposed safely.',
      });
      return true;
    });
  });
});

describe('host tool catalog wait', () => {
  const tools = [{ name: 'weather', inputSchema: { type: 'object' } }];
  const unsupported = {
    name: 'AI_HarnessBridgeCapabilityUnsupportedError',
    harnessId: 'lazy-acp',
  };

  // A relay whose catalog is loaded once `load` is called, like an agent that
  // lists the host tools some time after it starts its MCP servers.
  function createLazyRelay() {
    let loaded = false;
    const waiters = new Set<() => void>();
    return {
      load: () => {
        loaded = true;
        for (const resolve of waiters) resolve();
      },
      relay: {
        updateCatalog: () => ({ changed: false, revision: 1 }),
        waitForCatalogRefresh: ({ timeoutMs }: { timeoutMs: number }) =>
          loaded
            ? Promise.resolve(true)
            : Promise.race([
                new Promise<boolean>(resolve => {
                  waiters.add(() => resolve(true));
                }),
                new Promise<boolean>(resolve => {
                  setTimeout(() => resolve(false), timeoutMs);
                }),
              ]),
      },
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives the initial prompt time for a cold MCP start', async () => {
    const { relay, load } = createLazyRelay();

    const refreshed = promptAndRefreshInitialHostToolCatalog({
      // The agent lists the host tools 12 seconds after it is prompted.
      startPrompt: async () => {
        setTimeout(load, 12_000);
      },
      relay,
      tools,
      harnessId: 'lazy-acp',
    });
    await vi.advanceTimersByTimeAsync(12_000);

    await expect(refreshed).resolves.toBeUndefined();
  });

  it('fails the initial prompt when the agent never loads the catalog', async () => {
    const { relay } = createLazyRelay();

    const rejected = expect(
      promptAndRefreshInitialHostToolCatalog({
        startPrompt: async () => {},
        relay,
        tools,
        harnessId: 'lazy-acp',
      }),
    ).rejects.toMatchObject(unsupported);
    await vi.advanceTimersByTimeAsync(INITIAL_CATALOG_REFRESH_TIMEOUT_MS);

    await rejected;
  });

  it('stops waiting for the initial catalog when the prompt is aborted', async () => {
    const { relay } = createLazyRelay();
    const abortController = new AbortController();

    const refreshed = promptAndRefreshInitialHostToolCatalog({
      startPrompt: async () => {},
      relay,
      tools,
      harnessId: 'lazy-acp',
      abortSignal: abortController.signal,
    });
    abortController.abort();

    await expect(refreshed).resolves.toBeUndefined();
  });

  it('keeps the shorter wait for a refresh before a later prompt', async () => {
    const { relay } = createLazyRelay();

    const rejected = expect(
      refreshHostToolCatalog({ relay, tools, harnessId: 'lazy-acp' }),
    ).rejects.toMatchObject(unsupported);
    await vi.advanceTimersByTimeAsync(CATALOG_REFRESH_TIMEOUT_MS);

    await rejected;
  });
});
