import { createSitemapMarkdownRoute } from '@vercel/geistdocs/routes/sitemap';
import { config } from '@/lib/geistdocs/config';
import {
  cookbookSource,
  docsSource,
  providersSource,
} from '@/lib/geistdocs/source';

const sitemapRoute = createSitemapMarkdownRoute({
  config,
  sources: [
    { source: docsSource, title: 'Documentation' },
    { source: providersSource, title: 'Providers' },
    { source: cookbookSource, title: 'Cookbook' },
  ],
  title: 'AI SDK 4 documentation',
});

export const GET = sitemapRoute.GET;
export const generateStaticParams = sitemapRoute.generateStaticParams;
