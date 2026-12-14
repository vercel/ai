const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/**
 * Returns the UTF-8 byte length of a string without relying on Node's `Buffer`.
 */
export function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength;
}

/**
 * Slices the trailing `maxBytes` UTF-8 bytes of `text`, advancing to the next
 * valid UTF-8 character boundary when the cut lands inside a multi-byte
 * sequence.
 */
export function utf8SliceTail(options: {
  /**
   * Input string to slice from the end.
   */
  text: string;

  /**
   * Maximum number of trailing UTF-8 bytes to retain.
   */
  maxBytes: number;
}): string {
  const { text, maxBytes } = options;
  const bytes = textEncoder.encode(text);
  if (bytes.byteLength <= maxBytes) return text;
  let start = bytes.byteLength - maxBytes;
  while (start < bytes.byteLength && (bytes[start] & 0xc0) === 0x80) {
    start++;
  }
  return textDecoder.decode(bytes.subarray(start));
}

/**
 * Decodes a base64 string into a `Uint8Array` using Web-standard `atob`.
 */
export function base64ToUint8Array(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
