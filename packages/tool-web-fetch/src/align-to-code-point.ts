/** Move a UTF-16 boundary back only if it splits a surrogate pair. */
export function alignToCodePoint(text: string, index: number): number {
  const previous = text.charCodeAt(index - 1);
  const next = text.charCodeAt(index);
  return previous >= 0xd800 &&
    previous <= 0xdbff &&
    next >= 0xdc00 &&
    next <= 0xdfff
    ? index - 1
    : index;
}
