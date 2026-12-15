import { LogoAiSdk } from '@vercel/geistdocs/assets/logos/logo-ai-sdk';
import type { GeistdocsConfig } from '@vercel/geistdocs/config';

export const title = 'AI SDK';

/**
 * The AI SDK version this archive serves. Its content is this branch's
 * `content/` directory; see the README before reusing the app for another
 * version.
 */
export const docsVersion = 'v4';

/** The domain this branch is deployed to. */
export const archiveOrigin = 'https://v4.ai-sdk.dev';

/**
 * Origin of the current documentation. Archived pages keep the canonical URL
 * they had on the previous v4 site: the same path on the current site.
 */
export const currentDocsOrigin = 'https://ai-sdk.dev';

/**
 * Label for events sent to the Geistdocs platform. The archive sends none
 * (feedback, Ask AI, and markdown-request tracking are off); the id only
 * keeps it apart from the current site should one be turned on.
 */
export const siteId = 'ai-sdk-v4';

// The logo SVG is aria-hidden; the visually hidden text keeps an
// accessible name on the wordmark link.
export const Logo = () => (
  <>
    <LogoAiSdk />
    <span className="sr-only">AI SDK</span>
  </>
);

export const nav: NonNullable<GeistdocsConfig['nav']> = [
  { label: 'Docs', href: '/docs/introduction' },
  { label: 'Cookbook', href: '/cookbook' },
  { label: 'Providers', href: '/providers/ai-sdk-providers' },
  { label: 'Playground', href: 'https://playground.ai-sdk.dev' },
  { label: 'AI Gateway', href: 'https://vercel.com/ai-gateway' },
];

export const content: NonNullable<GeistdocsConfig['content']> = [
  { id: 'docs', label: 'Docs', dir: 'content/docs', route: '/docs' },
  {
    id: 'providers',
    label: 'Providers',
    dir: 'content/providers',
    route: '/providers',
  },
  {
    id: 'cookbook',
    label: 'Cookbook',
    dir: 'content/cookbook',
    route: '/cookbook',
  },
];

// Every other version lives on the current site, so the selector links
// there and keeps the path.
export const versions: NonNullable<GeistdocsConfig['versions']> = {
  current: docsVersion,
  items: [
    {
      id: 'v7',
      label: 'v7',
      description: 'Latest documentation',
      href: `${currentDocsOrigin}/:path*`,
    },
    {
      id: 'v6',
      label: 'v6',
      description: 'v6 maintenance documentation',
      href: `${currentDocsOrigin}/v6/:path*`,
    },
    {
      id: 'v5',
      label: 'v5',
      description: 'v5 maintenance documentation',
      href: `${currentDocsOrigin}/v5/:path*`,
    },
    {
      id: docsVersion,
      label: docsVersion,
      description: 'No longer supported',
      routePrefix: '',
    },
  ],
};

/** The version the selector highlights as current. */
export const latestVersion = 'v7';

export const translations = {
  en: { displayName: 'English' },
};
