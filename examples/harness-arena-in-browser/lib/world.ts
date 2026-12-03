'use client';

import type { World } from '@workflow/world';
import { createWorld } from 'workflow-world-browser';

const WORLD_GLOBAL_KEY = '__harnessArenaBrowserWorldPromise';

type WorldWithOptionalRegister = World & {
  registerHandler?: (
    prefix: string,
    handler: (request: Request) => Promise<Response>,
  ) => void;
};

/*
 * Returns the singleton IndexedDB-backed `World` from `workflow-world-browser`.
 *
 * `HarnessAgent` V2's `connectDurableHarnessAgentQueue()` only evaluates
 * `world.createQueueHandler(...)` when `world.registerHandler` is defined.
 * Because `workflow-world-browser`'s `createQueueHandler()` already registers
 * the handler on the browser realm and starts its in-tab queue consumer, we
 * attach a no-op `registerHandler` bridge so `createQueueHandler()` runs
 * automatically on first durable agent use.
 */
export function getBrowserWorld(): Promise<World> {
  const globalRecord = globalThis as Record<string, unknown>;
  let promise = globalRecord[WORLD_GLOBAL_KEY] as Promise<World> | undefined;
  if (promise == null) {
    promise = createWorld({ name: 'harness-arena-in-browser' }).then(world => {
      const adapted = world as unknown as WorldWithOptionalRegister;
      adapted.registerHandler ??= () => {};
      return adapted;
    });
    globalRecord[WORLD_GLOBAL_KEY] = promise;
  }
  return promise;
}
