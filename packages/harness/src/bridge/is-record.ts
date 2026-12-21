/**
 * Checks whether a value is a non-null, non-array object.
 *
 * Provided on `@ai-sdk/harness/bridge` so isolated harness bridges can share a
 * single guard without importing `@ai-sdk/provider-utils`.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}
