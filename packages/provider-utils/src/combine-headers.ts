/**
 * Combines header records into a single record.
 *
 * Header names are case-insensitive, so a later value replaces an earlier
 * value for the same header even when the casing differs. Without this,
 * both entries survive in the record and consumers that build a `Headers`
 * object from it end up sending the combined value (e.g. two
 * `Authorization` values joined with a comma) instead of the override.
 */
export function combineHeaders(
  ...headers: Array<Record<string, string | undefined> | undefined>
): Record<string, string | undefined> {
  // Null-prototype record so a header named `__proto__` is stored as a
  // regular entry instead of being swallowed by the Object.prototype setter.
  const combinedHeaders: Record<string, string | undefined> =
    Object.create(null);
  const keysByLowerCaseName = new Map<string, string>();

  for (const currentHeaders of headers) {
    if (currentHeaders != null) {
      for (const [key, value] of Object.entries(currentHeaders)) {
        const lowerCaseName = key.toLowerCase();
        const existingKey = keysByLowerCaseName.get(lowerCaseName);

        if (existingKey !== undefined && existingKey !== key) {
          delete combinedHeaders[existingKey];
        }

        keysByLowerCaseName.set(lowerCaseName, key);
        combinedHeaders[key] = value;
      }
    }
  }

  return combinedHeaders;
}
