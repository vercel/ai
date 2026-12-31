/**
 * Detects whether a complete or streaming text response looks like raw JSON
 * (an object or array) and pretty-prints it with 2-space indentation. Returns
 * `undefined` when the text does not look like pure JSON.
 */
export function formatPartialJson(options: {
  text: string;
}): string | undefined {
  const trimmed = options.text.trimStart();
  if (trimmed.length === 0) return undefined;

  const first = trimmed[0];
  if (first !== '{' && first !== '[') return undefined;

  let afterOpenIndex = 1;
  while (
    afterOpenIndex < trimmed.length &&
    /\s/.test(trimmed[afterOpenIndex])
  ) {
    afterOpenIndex++;
  }
  if (afterOpenIndex < trimmed.length) {
    const next = trimmed[afterOpenIndex];
    if (first === '{' && next !== '"' && next !== '}') {
      return undefined;
    }
    if (
      first === '[' &&
      next !== '{' &&
      next !== '[' &&
      next !== '"' &&
      next !== ']' &&
      next !== '-' &&
      next !== 't' &&
      next !== 'f' &&
      next !== 'n' &&
      (next < '0' || next > '9')
    ) {
      return undefined;
    }
  }

  let result = '';
  let indent = 0;
  let inString = false;
  let escaped = false;
  let rootClosed = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];

    if (rootClosed) {
      if (!/\s/.test(ch)) return undefined;
      continue;
    }

    if (inString) {
      result += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (/\s/.test(ch)) continue;

    if (ch === '"') {
      inString = true;
      result += ch;
      continue;
    }

    if (ch === '{' || ch === '[') {
      result += ch;
      indent++;
      const closing = ch === '{' ? '}' : ']';
      let peek = i + 1;
      while (peek < trimmed.length && /\s/.test(trimmed[peek])) peek++;
      if (peek < trimmed.length && trimmed[peek] !== closing) {
        result += `\n${'  '.repeat(indent)}`;
      }
      continue;
    }

    if (ch === '}' || ch === ']') {
      indent--;
      if (indent < 0) return undefined;
      const last = result[result.length - 1];
      if (last !== '{' && last !== '[') {
        result += `\n${'  '.repeat(indent)}`;
      }
      result += ch;
      if (indent === 0) {
        rootClosed = true;
      }
      continue;
    }

    if (ch === ',') {
      result += `,\n${'  '.repeat(indent)}`;
      continue;
    }

    if (ch === ':') {
      result += ': ';
      continue;
    }

    result += ch;
  }

  return result;
}
