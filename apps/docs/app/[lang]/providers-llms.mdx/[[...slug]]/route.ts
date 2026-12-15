import { createDocsMarkdownRoute } from '@vercel/geistdocs/routes/llms';
import { providersSource } from '@/lib/geistdocs/source';

const markdownRoute = createDocsMarkdownRoute({ source: providersSource });

export const GET = markdownRoute.GET;
export const generateStaticParams = markdownRoute.generateStaticParams;
