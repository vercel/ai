/**
 * The selected models are in the URL path, such as
 * `/anthropic:claude-haiku-5.5,openai:gpt-6-luna`, so that a comparison can
 * be shared and survives a reload. The format is the one of the AI SDK
 * playground that this replaces, so that its links keep working: IDs are
 * separated by commas and use `:` instead of the `/` of AI Gateway model IDs.
 */
export function formatModelPath(modelIds: string[]): string {
  const segment = modelIds.map(id => id.replace('/', ':')).join(',');

  return `/${encodeURIComponent(segment)
    .replace(/%2C/g, ',')
    .replace(/%3A/g, ':')}`;
}

/** Reads the model IDs from the path segment of a URL. */
export function parseModelPath(segment: string): string[] {
  let decoded: string;

  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return [];
  }

  return decoded
    .split(',')
    .map(id => id.trim())
    .filter(Boolean)
    .map(id => (id.includes('/') ? id : id.replace(':', '/')));
}
