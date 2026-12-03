'use client';

import type { World } from '@workflow/world';
import { createWorld } from 'workflow-world-browser';

const WORLD_GLOBAL_KEY = '__harnessArenaBrowserWorldPromise';
const STREAM_POLL_INTERVAL_MS = 100;

type WorldWithOptionalRegister = World & {
  registerHandler?: (
    prefix: string,
    handler: (request: Request) => Promise<Response>,
  ) => void;
};

type RawStreamRow = Uint8Array | { data: Uint8Array };

function toUint8Array(row: RawStreamRow): Uint8Array {
  return row instanceof Uint8Array ? row : row.data;
}

/*
 * Wraps `workflow-world-browser`'s `streams` to guard against a cancel race in
 * `workflow-world-browser@0.1.0` where an in-flight IndexedDB read calls
 * `controller.enqueue()` after `cancel()` has already closed the stream.
 */
function wrapBrowserStreams(streams: World['streams']): World['streams'] {
  const listeners = new Map<string, Set<() => void>>();

  function notify(name: string): void {
    const set = listeners.get(name);
    if (set == null) return;
    for (const listener of set) {
      listener();
    }
  }

  function subscribe(name: string, listener: () => void): () => void {
    let set = listeners.get(name);
    if (set == null) {
      set = new Set();
      listeners.set(name, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) {
        listeners.delete(name);
      }
    };
  }

  const rawGetChunks = (
    streams as unknown as {
      getChunks?: (
        runId: string,
        name: string,
        options?: { cursor?: string; limit?: number },
      ) => Promise<{
        data: RawStreamRow[];
        cursor: string | null;
        hasMore: boolean;
        done: boolean;
      }>;
    }
  ).getChunks;

  if (typeof rawGetChunks !== 'function') {
    return streams;
  }

  const wrapped: World['streams'] = {
    ...streams,
    async write(runId, name, chunk) {
      await streams.write(runId, name, chunk);
      notify(name);
    },
    ...(streams.writeMulti != null
      ? {
          async writeMulti(
            runId: string,
            name: string,
            chunks: Array<string | Uint8Array>,
          ) {
            await streams.writeMulti!(runId, name, chunks);
            notify(name);
          },
        }
      : {}),
    async close(runId, name) {
      await streams.close(runId, name);
      notify(name);
    },
    async get(runId, name, startIndex = 0) {
      let next = startIndex;
      let cancelled = false;
      let pulling = false;
      let again = false;
      let unsubscribe = () => {};
      let pollTimer: ReturnType<typeof setInterval> | undefined;

      const cleanup = () => {
        cancelled = true;
        unsubscribe();
        unsubscribe = () => {};
        if (pollTimer != null) {
          clearInterval(pollTimer);
          pollTimer = undefined;
        }
      };

      return new ReadableStream<Uint8Array>({
        async start(controller) {
          if (next < 0) {
            const getInfo = (
              streams as unknown as {
                getInfo?: (
                  runId: string,
                  name: string,
                ) => Promise<{ tailIndex: number; done: boolean }>;
              }
            ).getInfo;
            if (typeof getInfo === 'function') {
              const info = await getInfo.call(streams, runId, name);
              next = Math.max(0, info.tailIndex + 1 + next);
            } else {
              next = 0;
            }
          }
          const pull = async () => {
            if (cancelled) return;
            if (pulling) {
              again = true;
              return;
            }
            pulling = true;
            try {
              do {
                again = false;
                if (cancelled) return;
                let page: {
                  data: RawStreamRow[];
                  cursor: string | null;
                  hasMore: boolean;
                  done: boolean;
                };
                try {
                  page = await rawGetChunks.call(streams, runId, name, {
                    cursor: String(Math.max(0, next)),
                    limit: 256,
                  });
                } catch (error) {
                  const status =
                    typeof error === 'object' && error !== null
                      ? (error as { status?: number }).status
                      : undefined;
                  if (status === 404) {
                    continue;
                  }
                  if (!cancelled) {
                    cleanup();
                    controller.error(error);
                  }
                  return;
                }
                if (cancelled) return;
                for (const row of page.data) {
                  if (cancelled) return;
                  controller.enqueue(toUint8Array(row));
                }
                next += page.data.length;
                if (page.hasMore) {
                  again = true;
                } else if (page.done) {
                  cleanup();
                  controller.close();
                  return;
                }
              } while (again);
            } finally {
              pulling = false;
            }
          };

          unsubscribe = subscribe(name, () => {
            void pull();
          });
          pollTimer = setInterval(() => {
            void pull();
          }, STREAM_POLL_INTERVAL_MS);
          await pull();
        },
        cancel() {
          cleanup();
        },
      });
    },
  };

  return wrapped;
}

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
      adapted.streams = wrapBrowserStreams(adapted.streams);
      return adapted;
    });
    globalRecord[WORLD_GLOBAL_KEY] = promise;
  }
  return promise;
}
