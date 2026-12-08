import type { SerializableValue } from '@ai-sdk/provider';

/**
 * Durable, session-scoped key-value store exposed to a harness adapter on
 * `HarnessV2DriveContext`.
 *
 * Backed by the session's encrypted append-only log, so values persisted by
 * one drive are available to later drives of the same session. Lookups return
 * independent copies of stored values.
 */
export type HarnessV2Store = {
  /**
   * Returns the latest value stored under `key`, or `undefined` if absent or
   * deleted.
   */
  get<T extends SerializableValue = SerializableValue>(options: {
    /**
     * Key to look up.
     */
    readonly key: string;
  }): T | undefined;

  /**
   * Persists `value` under `key`. Rejects once the drive is aborted.
   */
  set(options: {
    /**
     * Key to write.
     */
    readonly key: string;

    /**
     * Serializable value to store.
     */
    readonly value: SerializableValue;
  }): Promise<void>;

  /**
   * Removes `key` from the store. Rejects once the drive is aborted.
   */
  delete(options: {
    /**
     * Key to remove.
     */
    readonly key: string;
  }): Promise<void>;

  /**
   * Returns all currently set keys, optionally filtered by `prefix`.
   */
  keys(options?: {
    /**
     * Optional key prefix filter.
     */
    readonly prefix?: string;
  }): readonly string[];
};
