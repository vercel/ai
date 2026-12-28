import {
  safeParseJSON,
  safeValidateTypes,
  type Schema,
} from '@ai-sdk/provider-utils';
import type { Output } from '../generate-text/output';

// The parser only appends to elements. Capturing its length keeps each
// published prefix stable without retaining a copy for every replay event.
export class ArrayOutputSnapshot<ELEMENT> {
  readonly length: number;

  constructor(
    readonly elements: readonly ELEMENT[],
    private readonly previousCount: number | undefined,
    private readonly done: boolean,
  ) {
    this.length = elements.length;
  }

  get partial() {
    return this.elements.slice(0, this.length);
  }

  // Only streamObject needs a JSON delta. streamText already has the raw text.
  get textDelta() {
    const start = this.previousCount ?? 0;
    return (
      (this.previousCount == null ? '[' : start > 0 ? ',' : '') +
      this.elements
        .slice(start, this.length)
        .map(value => JSON.stringify(value))
        .join(',') +
      (this.done ? ']' : '')
    );
  }
}

// Retry boundaries are internal. Mark the next enriched chunk so each
// element stream (including late readers) can restart its own counter.
export const arrayRetryStarts = new WeakSet<object>();

// Let the built-in element transform read the prefix directly without
// exposing the growing array to custom transforms or partial output readers.
const arrayOutputSnapshots = new WeakMap<
  object,
  ArrayOutputSnapshot<unknown>
>();

export function createArrayOutputChunk<PART, ELEMENT>(
  part: PART,
  snapshot: ArrayOutputSnapshot<ELEMENT>,
) {
  const chunk = {
    part,
    get partialOutput() {
      return snapshot.partial;
    },
  };
  arrayOutputSnapshots.set(chunk, snapshot);
  return chunk;
}

export function getArrayOutputSnapshot<ELEMENT>(chunk: {
  partialOutput: ELEMENT[] | undefined;
}) {
  return arrayOutputSnapshots.get(chunk) as
    | ArrayOutputSnapshot<ELEMENT>
    | undefined;
}

export type ArrayOutputStreamParser<ELEMENT> = (
  textDelta: string,
) => Promise<ArrayOutputSnapshot<ELEMENT> | undefined | 'fallback'>;

// Parser state belongs to a stream, not to the reusable output specification.
export const arrayStreamParserFactories = new WeakMap<
  Output,
  () => ArrayOutputStreamParser<any> | undefined
>();

export function createArrayStreamParser(output: Output) {
  return arrayStreamParserFactories.get(output)?.();
}

enum Phase {
  Prefix,
  Elements,
  Suffix,
  Done,
}

/**
 * Scan only new text and parse/validate each delimited element once. Keep the
 * last element pending until another starts or the enclosing object closes,
 * matching the partial JSON parser's treatment of an incomplete response.
 * Nonstandard envelopes and malformed JSON use the existing partial parser.
 */
export function createArrayOutputStreamParser<ELEMENT>(
  schema: Schema<ELEMENT>,
  skipInvalidElements: boolean,
): ArrayOutputStreamParser<ELEMENT> {
  let phase = Phase.Prefix;
  let prefix = '';
  let elementText = '';
  let depth = 0;
  let inString = false;
  let escaped = false;
  let afterComma = false;
  let pending: [] | [ELEMENT] = [];
  const elements: ELEMENT[] = [];
  let publishedCount: number | undefined;

  async function finishElement() {
    const parsed = await safeParseJSON({ text: elementText });
    if (!parsed.success) {
      return false;
    }

    const validated = await safeValidateTypes({ value: parsed.value, schema });
    if (validated.success) {
      pending = [validated.value];
    } else if (!skipInvalidElements) {
      return false;
    }
    elementText = '';
    return true;
  }

  function publishPending() {
    elements.push(...pending);
    pending = [];
  }

  return async textDelta => {
    for (const char of textDelta) {
      if (phase === Phase.Prefix) {
        prefix += char;
        if (char === '[') {
          // Bound prefix scanning; other valid object shapes retain their
          // existing behavior through the stateless parser.
          if (!/^\s*\{\s*"elements"\s*:\s*\[$/.test(prefix)) {
            return 'fallback';
          }
          phase = Phase.Elements;
        } else if (prefix.length > 256) {
          return 'fallback';
        }
        continue;
      }

      if (phase === Phase.Suffix || phase === Phase.Done) {
        if (/\s/.test(char)) {
          continue;
        }
        if (phase === Phase.Suffix && char === '}') {
          publishPending();
          phase = Phase.Done;
          continue;
        }
        return 'fallback';
      }

      if (!inString && depth === 0 && (char === ',' || char === ']')) {
        if (elementText.length > 0) {
          if (!(await finishElement())) {
            return 'fallback';
          }
        } else if (char === ',' || afterComma) {
          return 'fallback';
        }
        afterComma = char === ',';
        if (char === ']') {
          phase = Phase.Suffix;
        }
        continue;
      }

      if (elementText.length === 0) {
        if (/\s/.test(char)) {
          continue;
        }
        publishPending();
        afterComma = false;
      }
      elementText += char;

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === '\\') {
          escaped = true;
        } else if (char === '"') {
          inString = false;
        }
      } else if (char === '"') {
        inString = true;
      } else if (char === '{' || char === '[') {
        depth++;
      } else if (char === '}' || char === ']') {
        depth--;
      }
    }

    if (phase === Phase.Prefix || publishedCount === elements.length) {
      return;
    }

    const snapshot = new ArrayOutputSnapshot(
      elements,
      publishedCount,
      phase === Phase.Done,
    );
    publishedCount = elements.length;
    return snapshot;
  };
}
