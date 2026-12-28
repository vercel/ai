import { Marked } from 'marked';

const ESCAPED: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, character => ESCAPED[character]);
}

const SAFE_URL = /^(https?:|mailto:)/i;

function renderLink(href: string, content: string): string {
  return `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${content}</a>`;
}

// Model output is untrusted, so the HTML that it becomes must not run code or
// load anything:
// - Raw HTML in the markdown is shown as text.
// - Links only keep http, https, and mailto URLs.
// - Images become links, because loading an image URL can leak data that a
//   prompt injection put into it.
const marked = new Marked({
  async: false,
  gfm: true,
  breaks: true,
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    link({ href, tokens }) {
      const content = this.parser.parseInline(tokens);
      return SAFE_URL.test(href) ? renderLink(href, content) : content;
    },
    image({ href, text }) {
      const label = escapeHtml(text || href);
      return SAFE_URL.test(href) ? renderLink(href, label) : label;
    },
  },
});

/** Turns the markdown of a model reply into HTML that is safe to render. */
export function renderMarkdown(text: string): string {
  return marked.parse(text) as string;
}
