export const PLAYGROUND_ORIGIN = 'https://playground.ai-sdk.dev';

/**
 * Resolves an authored playground link to the playground's own site. The
 * previous v4 site reached it through redirects (see lib/redirects.ts).
 * Preserves encoded model IDs, query parameters, and fragments.
 */
export const resolvePlaygroundHref = (href: string): string | undefined => {
  const match = /^(\/[^?#]*)([?#].*)?$/.exec(href);
  if (!match) return;

  const [, path, suffix = ''] = match;
  let destination: string;

  if (['/playground', '/playground/', '/play', '/prompt'].includes(path)) {
    destination = '/';
  } else if (/^\/(?:playground\/)?r\/[^/]+\/?$/.test(path)) {
    destination = '/';
  } else if (path.startsWith('/playground/')) {
    destination = path.slice('/playground'.length);
  } else if (
    path === '/user' ||
    path.startsWith('/user/') ||
    path.startsWith('/s/')
  ) {
    destination = path;
  } else {
    return;
  }

  return `${PLAYGROUND_ORIGIN}${destination}${suffix}`;
};
