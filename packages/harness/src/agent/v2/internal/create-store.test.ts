import { describe, expect, it } from 'vitest';
import { InMemoryWorld } from '../in-memory-world';
import { createLog } from './create-log';
import { createStorageEncryption } from './create-storage-encryption';
import { createStore } from './create-store';

async function setupLog() {
  const world = new InMemoryWorld();
  const created = await world.events.create(null, {
    eventType: 'run_created',
    specVersion: world.specVersion,
    eventData: {
      deploymentId: 'dpl_test',
      workflowName: 'test',
      input: [],
    },
  });
  const runId = created.run.runId;
  const encryption = await createStorageEncryption({
    world,
    runId,
    deploymentId: 'dpl_test',
  });
  const log = createLog({ world, runId, encryption });
  return { world, runId, encryption, log };
}

describe('createStore', () => {
  it('persists, updates, deletes, and lists keys across log reloads', async () => {
    const { world, runId, encryption, log } = await setupLog();
    const controller = new AbortController();
    const store = createStore({
      log,
      namespace: 'harness',
      abortSignal: controller.signal,
    });

    expect(store.get({ key: 'token' })).toBeUndefined();
    expect(store.keys()).toEqual([]);

    await store.set({ key: 'token', value: { accessToken: 'v1' } });
    expect(store.get({ key: 'token' })).toEqual({ accessToken: 'v1' });

    await store.set({ key: 'token', value: { accessToken: 'v2' } });
    await store.set({ key: 'auth:user', value: 'alice' });
    expect(store.get({ key: 'token' })).toEqual({ accessToken: 'v2' });
    expect(store.keys()).toEqual(['token', 'auth:user']);
    expect(store.keys({ prefix: 'auth:' })).toEqual(['auth:user']);

    await store.delete({ key: 'token' });
    expect(store.get({ key: 'token' })).toBeUndefined();
    expect(store.keys()).toEqual(['auth:user']);

    const reloadedLog = createLog({ world, runId, encryption });
    await reloadedLog.refresh();
    const reloadedStore = createStore({
      log: reloadedLog,
      namespace: 'harness',
      abortSignal: controller.signal,
    });
    expect(reloadedStore.get({ key: 'token' })).toBeUndefined();
    expect(reloadedStore.get({ key: 'auth:user' })).toBe('alice');
  });

  it('isolates engine and harness namespaces and keeps store events out of adapterEvents', async () => {
    const { log } = await setupLog();
    const controller = new AbortController();
    const engineStore = createStore({
      log,
      namespace: 'engine',
      abortSignal: controller.signal,
    });
    const harnessStore = createStore({
      log,
      namespace: 'harness',
      abortSignal: controller.signal,
    });

    await engineStore.set({ key: 'shared', value: 'engine-secret' });
    await harnessStore.set({ key: 'shared', value: 'harness-value' });

    expect(engineStore.get({ key: 'shared' })).toBe('engine-secret');
    expect(harnessStore.get({ key: 'shared' })).toBe('harness-value');
    expect(log.getAdapterEvents()).toEqual([]);
  });

  it('rejects writes after abortSignal fires', async () => {
    const { log } = await setupLog();
    const controller = new AbortController();
    const store = createStore({
      log,
      namespace: 'harness',
      abortSignal: controller.signal,
    });

    controller.abort(new Error('drive stopped'));
    await expect(store.set({ key: 'k', value: 'v' })).rejects.toThrow(
      'drive stopped',
    );
    await expect(store.delete({ key: 'k' })).rejects.toThrow('drive stopped');
  });

  it('rejects undefined values in set()', async () => {
    const { log } = await setupLog();
    const controller = new AbortController();
    const store = createStore({
      log,
      namespace: 'harness',
      abortSignal: controller.signal,
    });

    await expect(
      store.set({
        key: 'k',
        value: undefined as never,
      }),
    ).rejects.toThrow('must not be `undefined`');
    expect(store.keys()).toEqual([]);
  });
});
