import type { SerializableValue } from '@ai-sdk/provider';

/**
 * Defined serializable value that can be persisted in a `HarnessV2Store`.
 *
 * `undefined` is reserved to represent an absent or deleted key from `get()`.
 */
export type HarnessV2StoreValue = Exclude<SerializableValue, undefined>;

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
  get<T extends HarnessV2StoreValue = HarnessV2StoreValue>(options: {
    /**
     * Key to look up.
     */
    readonly key: string;
  }): T | undefined;

  /**
   * Persists `value` under `key`. Rejects if `value` is `undefined` (use
   * `delete()` to remove a key) or once the drive is aborted.
   */
  set(options: {
    /**
     * Key to write.
     */
    readonly key: string;

    /**
     * Serializable value to store (must not be `undefined`).
     */
    readonly value: HarnessV2StoreValue;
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
