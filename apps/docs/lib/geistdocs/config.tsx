import { defineConfig } from '@vercel/geistdocs/config';
import {
  content,
  Logo,
  nav,
  siteId,
  title,
  translations,
  versions,
} from '@/geistdocs';
import { siteUrl } from './site-url';

export const config = defineConfig({
  title,
  defaultLanguage: 'en',
  logo: <Logo />,
  // The site root redirects to the introduction.
  logoHref: '/docs/introduction',
  nav,
  content,
  versions,
  translations,
  siteId,
  siteUrl: siteUrl.toString(),
  github: { owner: 'vercel', repo: 'ai' },
  navbarActiveProduct: 'ai-sdk',
  agent: {
    product: {
      name: 'AI SDK 4',
      description:
        'Archived documentation for AI SDK 4, which is no longer supported.',
      category: 'Developer tools',
      audience: ['JavaScript and TypeScript developers'],
    },
  },
  // The archive is static: it has no Ask AI (on the previous v4 site,
  // /api/chat redirects to the useChat reference; see lib/redirects.ts) and
  // collects no feedback for documentation that no longer changes.
  ai: { enabled: false },
  feedback: { enabled: false },
  pageActions: {
    askAI: false,
    editSource: false,
  },
});
