import { createGeistdocs } from '@vercel/geistdocs/next';
import type { NextConfig } from 'next';
import { archivedRedirects } from './lib/redirects';

// createGeistdocs composes Fumadocs MDX and discovers App Router pages and
// route handlers so createProxy can recover unknown agent/Markdown requests.
// Restart `next dev` after adding, deleting, or renaming routes.
const withGeistdocs = createGeistdocs();

/**
 * Sections whose card-grid landing page (`index.mdx`) the content sync drops
 * because the section has an Overview page (see
 * scripts/sync-content-utils.mjs). The same sections redirect on ai-sdk.dev.
 */
const overviewSections = 'foundations|ai-sdk-core|ai-sdk-ui|ai-sdk-rsc';

const config: NextConfig = {
  cacheComponents: true,
  env: {
    // Inlined at build time so `lib/geistdocs/search-sources.ts` bundles
    // either the prebuilt search index or the compiled pages, never both.
    // `build:site` generates the index before `next build`; `next dev` runs
    // without it.
    DOCS_PREBUILT_SEARCH_INDEX: String(process.env.NODE_ENV === 'production'),
  },
  experimental: {
    // Cap static-generation workers: the Vercel build machine exposes 30
    // cores, and ~29 concurrent prerender workers OOM the container during
    // "Generating static pages".
    cpus: 8,
  },
  images: {
    remotePatterns: [
      {
        hostname: 'langfuse.com',
        pathname: '/images/docs/**',
        protocol: 'https',
      },
      {
        hostname: 'mintlify.s3.us-west-1.amazonaws.com',
        pathname: '/langwatch/images/integration/**',
        protocol: 'https',
      },
    ],
  },
  headers: () => [
    {
      source: '/llms.txt',
      headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
    },
  ],
  redirects: () => [
    ...archivedRedirects,
    // The archive has no landing page. See the README for this and the
    // other differences from the previous v4 site.
    {
      source: '/',
      destination: '/docs/introduction',
      permanent: false,
    },
    {
      source: '/getting-started',
      destination: '/docs/getting-started',
      permanent: false,
    },
    {
      source: '/showcase',
      destination: 'https://ai-sdk.dev/showcase',
      permanent: false,
    },
    {
      source: `/docs/:section(${overviewSections})`,
      destination: '/docs/:section/overview',
      permanent: true,
    },
    {
      source: `/docs/:section(${overviewSections}).md`,
      destination: '/docs/:section/overview.md',
      permanent: true,
    },
    // Cookbook section landing pages have no content; lib/redirects.ts
    // sends each section to its first recipe. These cover the Markdown URLs.
    {
      source: '/cookbook/:section(next|node|rsc).md',
      destination: '/cookbook/:section/generate-text.md',
      permanent: false,
    },
    {
      source: '/cookbook/api-servers.md',
      destination: '/cookbook/api-servers/node-http-server.md',
      permanent: false,
    },
  ],
  rewrites: () => ({
    // As on the previous v4 site, which never had a sitemap of its own:
    // robots.txt names the current site's sitemap, and this URL serves a
    // crawl of the current site.
    beforeFiles: [
      {
        source: '/sitemap.xml',
        destination: 'https://crawled-sitemap.vercel.sh/ai-sdk-sitemap.xml',
      },
    ],
    afterFiles: [],
    fallback: [],
  }),
};

export default withGeistdocs(config);
