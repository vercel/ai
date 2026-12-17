import { InvalidArgumentError } from '../error/invalid-argument-error';

// atob needs to be invoked as a function call, not as a method call.
// Otherwise Cloudflare will throw a
// "TypeError: Illegal invocation: function called with incorrect this reference"
const { atob } = globalThis;

/**
 * Converts a data URL of type text/* to a text string.
 *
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
      return decodeURIComponent(content);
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
