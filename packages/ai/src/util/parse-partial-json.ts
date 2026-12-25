import type { JSONValue } from '@ai-sdk/provider';
import { safeParseJSON } from '@ai-sdk/provider-utils';
import { createJsonFixer, fixJson } from './fix-json';

type PartialJsonResult = {
  value: JSONValue | undefined;
  state:
    | 'undefined-input'
    | 'successful-parse'
    | 'repaired-parse'
    | 'failed-parse';
};

export async function parsePartialJson(
  jsonText: string | undefined,
): Promise<PartialJsonResult> {
  if (jsonText === undefined) {
    return { value: undefined, state: 'undefined-input' };
  }

  let result = await safeParseJSON({ text: jsonText });

  if (result.success) {
    return { value: result.value, state: 'successful-parse' };
  }

  result = await safeParseJSON({ text: fixJson(jsonText) });

  if (result.success) {
    return { value: result.value, state: 'repaired-parse' };
  }

  return { value: undefined, state: 'failed-parse' };
}

export type PartialJsonParser = {
  /** Adds a chunk and parses all text received so far. */
  append(chunk: string): Promise<PartialJsonResult>;
};

/**
 * Creates a parser for partial JSON that arrives in chunks. It returns the same
 * results as calling `parsePartialJson` with the accumulated text.
 *
 * Large inputs are mostly long strings, such as documents or source code. While
 * a chunk only continues a string, just that chunk is decoded. All other chunks
 * parse the accumulated text.
 */
export function createPartialJsonParser(): PartialJsonParser {
  const fixer = createJsonFixer();
  let text = '';
  // Set while the last result ends inside a string value.
  let openStringStart: number | undefined;
  // Set once a second chunk continues that string.
  let openString:
    | { root: JSONValue; path: string[]; value: string; decodedEnd: number }
    | undefined;
  let undecoded = '';

  /** Decodes the new part of the open string. */
  async function continueString(
    chunk: string,
    { start, end }: { start: number; end: number },
  ): Promise<JSONValue | undefined> {
    if (openString == null) {
      // Longer than the text so far, so no other value can be equal to it.
      const marker = '_'.repeat(text.length + 1);
      const result = await safeParseJSON({
        text: fixer.fix(`${text.slice(0, start + 1)}${marker}`),
      });
      const path = result.success ? findPath(result.value, marker) : undefined;

      if (!result.success || path == null) {
        return undefined;
      }

      openString = {
        root: result.value,
        path,
        value: '',
        decodedEnd: start + 1,
      };
      undecoded = text.slice(start + 1);
    } else {
      undecoded += chunk;
    }

    const length = end - openString.decodedEnd;
    const decoded = await safeParseJSON({
      text: `"${undecoded.slice(0, length)}"`,
    });

    if (!decoded.success) {
      return undefined;
    }

    undecoded = undecoded.slice(length);
    openString.decodedEnd = end;
    openString.value += decoded.value;
    openString.root = replaceAt(
      openString.root,
      openString.path,
      openString.value,
    );

    return openString.root;
  }

  return {
    async append(chunk) {
      text += chunk;
      fixer.append(chunk);

      const isOpen = fixer.isOpen();
      const currentString = isOpen ? fixer.getOpenString() : undefined;

      if (currentString != null && currentString.start === openStringStart) {
        const value = await continueString(chunk, currentString);

        if (value !== undefined) {
          return { value, state: 'repaired-parse' };
        }
      }

      openString = undefined;
      openStringStart = undefined;

      if (!isOpen) {
        const result = await safeParseJSON({ text });

        if (result.success) {
          return { value: result.value, state: 'successful-parse' };
        }
      }

      const result = await safeParseJSON({ text: fixer.fix() });

      if (!result.success) {
        return { value: undefined, state: 'failed-parse' };
      }

      openStringStart = currentString?.start;
      return { value: result.value, state: 'repaired-parse' };
    },
  };
}

function findPath(root: JSONValue, target: string): string[] | undefined {
  const pending = [{ value: root, path: [] as string[] }];

  for (let node = pending.pop(); node != null; node = pending.pop()) {
    if (node.value === target) {
      return node.path;
    }

    if (typeof node.value === 'object' && node.value !== null) {
      for (const [key, value] of Object.entries(node.value)) {
        if (value === target || typeof value === 'object') {
          pending.push({
            value: value as JSONValue,
            path: [...node.path, key],
          });
        }
      }
    }
  }
}

/** Copies only the objects and arrays that contain the replaced value. */
function replaceAt(root: JSONValue, path: string[], value: string): JSONValue {
  if (path.length === 0) {
    return value;
  }

  const copy = (node: any) => (Array.isArray(node) ? [...node] : { ...node });
  const newRoot = copy(root);
  let node = newRoot;

  for (const key of path.slice(0, -1)) {
    node[key] = copy(node[key]);
    node = node[key];
  }

  node[path[path.length - 1]] = value;
  return newRoot;
}
