import { InvalidArgumentError } from '../error/invalid-argument-error';

// atob needs to be invoked as a function call, not as a method call.
// Otherwise Cloudflare will throw a
// "TypeError: Illegal invocation: function called with incorrect this reference"
const { atob } = globalThis;

// TODO AI SDK 8: remove getTextFromDataUrl
/**
 * Converts a base64-encoded data URL of type text/* to a text string.
 *
 * @deprecated Use `await (await fetch(dataUrl)).text()` or decode the base64
 * payload directly. Will be removed in the next major version.
 * @throws {InvalidArgumentError} If the data URL is malformed or cannot be decoded.
 */
export function getTextFromDataUrl(dataUrl: string): string {
  const commaIndex = dataUrl.indexOf(',');
  const header = commaIndex === -1 ? dataUrl : dataUrl.slice(0, commaIndex);
  const content = commaIndex === -1 ? undefined : dataUrl.slice(commaIndex + 1);
  const mediaType = header.split(';')[0].split(':')[1];
  const charsetMatch = /(?:^|;)\s*charset\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(
    header,
  );
  const charset = charsetMatch?.[1] ?? charsetMatch?.[2];
  const isBase64 = /;\s*base64\s*$/i.test(header);

  if (mediaType == null || content == null) {
    throw new InvalidArgumentError({
      parameter: 'dataUrl',
      value: dataUrl,
      message: 'Invalid data URL format',
    });
  }

  try {
    if (!isBase64) {
      return charset == null
        ? decodeURIComponent(content)
        : new TextDecoder(charset, { fatal: true, ignoreBOM: true }).decode(
            percentDecodedBytes(content),
          );
    }

    const byteString = atob(content);

    if (charset == null) {
      return byteString;
    }

    return new TextDecoder(charset).decode(
      Uint8Array.from(byteString, byte => byte.codePointAt(0)!),
    );
  } catch {
    throw new InvalidArgumentError({
      parameter: 'dataUrl',
      value: dataUrl,
      message: 'Error decoding data URL',
    });
  }
}

function percentDecodedBytes(content: string): Uint8Array {
  const bytes = new TextEncoder().encode(content);
  let writeIndex = 0;

  for (let readIndex = 0; readIndex < bytes.length; readIndex++) {
    if (bytes[readIndex] !== 0x25) {
      bytes[writeIndex++] = bytes[readIndex];
      continue;
    }

    const hex = String.fromCharCode(
      ...bytes.subarray(readIndex + 1, readIndex + 3),
    );
    if (!/^[0-9a-f]{2}$/i.test(hex)) {
      throw new URIError('Malformed percent escape');
    }
    bytes[writeIndex++] = Number.parseInt(hex, 16);
    readIndex += 2;
  }

  return bytes.subarray(0, writeIndex);
}
