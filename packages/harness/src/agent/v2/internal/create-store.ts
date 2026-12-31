import { cloneSerializableValue, generateId } from '@ai-sdk/provider-utils';
import type {
  HarnessV2Store,
  HarnessV2StoreValue,
} from '../../../v2/harness-v2-store';
import type { HarnessAgentLog } from './create-log';

/**
 * Durable, session-scoped key-value store used by the HarnessAgent engine.
 * Shares the same interface shape as `HarnessV2Store`, scoped to either the
 * `'engine'` or `'harness'` namespace in the session log.
 */
export type HarnessAgentStore = HarnessV2Store;

/**
 * Projects the latest key-value state for one store namespace from the log.
 */
function projectNamespace(options: {
  readonly log: HarnessAgentLog;
  readonly namespace: 'engine' | 'harness';
}): Map<string, HarnessV2StoreValue> {
  const entries = new Map<string, HarnessV2StoreValue>();
  for (const event of options.log.getStoreEvents({
    namespace: options.namespace,
  })) {
    if (event.type === 'store:set' && event.data.value !== undefined) {
      entries.set(event.data.key, event.data.value);
    } else {
      entries.delete(event.data.key);
    }
  }
  return entries;
}

/**
 * Creates a durable key-value store backed by `store:set` and `store:delete`
 * events on `HarnessAgentLog`.
 */
export function createStore(options: {
  readonly log: HarnessAgentLog;
  readonly namespace: 'engine' | 'harness';
  readonly abortSignal: AbortSignal;
}): HarnessAgentStore {
  const { log, namespace, abortSignal } = options;

  return {
    get<T extends HarnessV2StoreValue = HarnessV2StoreValue>({
      key,
    }: {
      readonly key: string;
    }): T | undefined {
      const value = projectNamespace({ log, namespace }).get(key);
      if (value === undefined) return undefined;
      return cloneSerializableValue({ value }) as T;
    },

    async set({ key, value }) {
      if (abortSignal.aborted) throw abortSignal.reason;
      if (value === undefined) {
        throw new TypeError(
          'HarnessV2Store.set: `value` must not be `undefined`; use `delete()` to remove a key.',
        );
      }
      await log.append({
        type: 'store:set',
        data: {
          namespace,
          key,
          value: cloneSerializableValue({ value }),
        },
        id: generateId(),
      });
    },

    async delete({ key }) {
      if (abortSignal.aborted) throw abortSignal.reason;
      await log.append({
        type: 'store:delete',
        data: {
          namespace,
          key,
        },
        id: generateId(),
      });
    },

    keys(keysOptions) {
      const prefix = keysOptions?.prefix;
      const result: string[] = [];
      for (const key of projectNamespace({ log, namespace }).keys()) {
        if (prefix == null || key.startsWith(prefix)) {
          result.push(key);
        }
      }
      return result;
    },
  };
}
