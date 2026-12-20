export function combineHeaders(
  ...headers: Array<Record<string, string | undefined> | undefined>
): Record<string, string | undefined> {
  const combinedHeaders: Record<string, string | undefined> = {};
  for (const currentHeaders of headers) {
    if (currentHeaders != null) {
      Object.assign(combinedHeaders, currentHeaders);
    }
  }
  return combinedHeaders;
}
