/**
 * Warnings are written to plain-text logs (e.g. `process.emitWarning`), so
 * caller-controlled values interpolated into warning text must not be able to
 * add log lines. Control characters are replaced with their visible escape
 * sequences; other text is returned unchanged.
 */
// `\p{Cc}` covers the C0 and C1 control characters; U+2028/U+2029 are line
// separators that also break plain-text log lines.
const UNSAFE_CHARACTERS = /[\p{Cc}\u2028\u2029]/gu;

const NAMED_ESCAPES: Record<string, string> = {
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
};

export function sanitizeWarningText(value: string): string {
  return value.replace(
    UNSAFE_CHARACTERS,
    character =>
      NAMED_ESCAPES[character] ??
      `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}
