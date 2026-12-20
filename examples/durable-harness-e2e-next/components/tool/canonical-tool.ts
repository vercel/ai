import type { HarnessV2CanonicalToolCall } from '@ai-sdk/harness';

/**
 * Extracts a validated `HarnessV2CanonicalToolCall` from a tool part's
 * `toolMetadata`, or returns `undefined` if none is present.
 */
export function getCanonicalToolCall(
  toolMetadata: Record<string, unknown> | undefined,
): HarnessV2CanonicalToolCall | undefined {
  const value = toolMetadata?.canonicalTool;
  if (typeof value !== 'object' || value == null || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  switch (record.kind) {
    case 'readFile':
    case 'writeFile':
    case 'editFile':
    case 'deleteFile':
      return typeof record.filePath === 'string'
        ? { kind: record.kind, filePath: record.filePath }
        : undefined;
    case 'patchFiles':
      return Array.isArray(record.filePaths) &&
        record.filePaths.every(p => typeof p === 'string')
        ? { kind: 'patchFiles', filePaths: record.filePaths }
        : undefined;
    case 'listDirectory':
      return typeof record.dirPath === 'string'
        ? { kind: 'listDirectory', dirPath: record.dirPath }
        : undefined;
    case 'glob':
    case 'grep':
      return typeof record.pattern === 'string'
        ? { kind: record.kind, pattern: record.pattern }
        : undefined;
    case 'shell':
      return typeof record.command === 'string'
        ? { kind: 'shell', command: record.command }
        : undefined;
    case 'webSearch':
      return typeof record.query === 'string'
        ? { kind: 'webSearch', query: record.query }
        : undefined;
    case 'webFetch':
      return typeof record.url === 'string'
        ? { kind: 'webFetch', url: record.url }
        : undefined;
    case 'skill':
      return typeof record.name === 'string'
        ? { kind: 'skill', name: record.name }
        : undefined;
    default:
      return undefined;
  }
}

/**
 * Returns the primary argument string of a `HarnessV2CanonicalToolCall`.
 */
export function getCanonicalToolArg(
  canonicalTool: HarnessV2CanonicalToolCall,
): string {
  switch (canonicalTool.kind) {
    case 'readFile':
    case 'writeFile':
    case 'editFile':
    case 'deleteFile':
      return canonicalTool.filePath;
    case 'patchFiles':
      return canonicalTool.filePaths.join(', ');
    case 'listDirectory':
      return canonicalTool.dirPath;
    case 'glob':
    case 'grep':
      return canonicalTool.pattern;
    case 'shell':
      return canonicalTool.command;
    case 'webSearch':
      return canonicalTool.query;
    case 'webFetch':
      return canonicalTool.url;
    case 'skill':
      return canonicalTool.name;
  }
}
