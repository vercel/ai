import { createProxy } from '@vercel/geistdocs/proxy';
import { config as geistdocsConfig } from '@/lib/geistdocs/config';

// Markdown requests are not reported to the Geistdocs platform: the archive
// sends it no events.
export default createProxy({
  config: geistdocsConfig,
  markdownRoutes: [
    { from: '/docs/*path', to: '/[lang]/llms.mdx/*path' },
    { from: '/providers/*path', to: '/[lang]/providers-llms.mdx/*path' },
    { from: '/cookbook/*path', to: '/[lang]/cookbook-llms.mdx/*path' },
  ],
});

export const config = {
  matcher: [
    '/((?!api(?:/|$)|_next/static|_next/image|favicon.ico|icon.svg|images(?:/|$)|sitemap.xml|robots.txt|llms.txt|[.]well-known/atproto-did).*)',
  ],
};
