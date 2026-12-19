import { describe, expect, it } from 'vitest';
import { htmlToMarkdown } from './html-to-markdown';

const MAX_HTML_LENGTH = 2_000_000;

const isWellFormed = (s: string) =>
  !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(
    s,
  );

describe('htmlToMarkdown truncation', () => {
  it('does not leave a lone surrogate when the cut lands inside a pair', async () => {
    const prefix = '<html><body><p>';
    const padding = 'x'.repeat(MAX_HTML_LENGTH - prefix.length - 1);
    const html = `${prefix}${padding}😀</p></body></html>`;

    // The 2,000,000th code unit is the high half of the emoji.
    expect(html.charCodeAt(MAX_HTML_LENGTH - 1)).toBe(0xd83d);
    expect(html.length).toBeGreaterThan(MAX_HTML_LENGTH);

    const { content } = await htmlToMarkdown({
      html,
      url: 'https://example.com',
    });

    console.log(
      'content length',
      content.length,
      'well formed',
      isWellFormed(content),
      'tail',
      JSON.stringify(content.slice(-20)),
    );
    expect(isWellFormed(content)).toBe(true);
  });
});
