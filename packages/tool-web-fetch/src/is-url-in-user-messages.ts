import type { ModelMessage } from 'ai';

/**
 * Checks whether a URL appears in the text of a user message.
 *
 * Only user messages count. Assistant messages, tool calls, and tool results
 * are excluded because the model controls their content, directly or through
 * tool inputs that are reflected in outputs. Otherwise, a model could make a
 * URL fetchable by first writing it, e.g. a URL that encodes private data in
 * its query string.
 */
/**
 * Parses a URL and removes the fragment, which is not sent to the server.
 * The parser also normalizes it, e.g. `https://Example.com` becomes
 * `https://example.com/`.
 */
function normalizeUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    return parsed.href;
  } catch {
    return undefined;
  }
}

/**
 * Ideographic and full-width punctuation such as "。", "，" and "）". Chinese
 * and Japanese text has no space after it, so it can directly follow a URL.
 */
const CJK_PUNCTUATION =
  /[\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/g;

/**
 * Finds http(s) URLs in text. Each match is also tried cut before every
 * ideographic or full-width punctuation mark, since the URL may end there, or
 * may contain one, as in "https://ja.wikipedia.org/wiki/佐々木". Punctuation
 * at the end, as in "see https://example.com/docs.", is also tried without
 * it, one character at a time, so a closing parenthesis that belongs to the
 * URL is kept.
 */
function extractUrls(text: string): string[] {
  const urls: string[] = [];

  for (const [match] of text.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    const ends = [match.length];
    for (const { index } of match.matchAll(CJK_PUNCTUATION)) {
      ends.push(index);
    }

    for (const end of ends) {
      const url = match.slice(0, end);
      urls.push(url);

      for (let i = url.length; i > 0 && '.,;:!?)]}'.includes(url[i - 1]); i--) {
        urls.push(url.slice(0, i - 1));
      }
    }
  }

  return urls;
}

export function isUrlInUserMessages({
  url,
  messages,
}: {
  url: string;
  messages: ModelMessage[];
}): boolean {
  const texts: string[] = [];

  for (const message of messages) {
    if (message.role !== 'user') {
      continue;
    }

    if (typeof message.content === 'string') {
      texts.push(message.content);
    } else {
      for (const part of message.content) {
        if (part.type === 'text') {
          texts.push(part.text);
        }
      }
    }
  }

  const requested = normalizeUrl(url);
  if (requested === undefined) {
    return false;
  }

  // Compare whole parsed URLs, not substrings: a substring check would let
  // `https://example.com` match `https://example.com.attacker.org/`.
  for (const text of texts) {
    for (const candidate of extractUrls(text)) {
      if (normalizeUrl(candidate) === requested) {
        return true;
      }
    }
  }

  return false;
}
