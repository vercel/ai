import { createDocsMarkdownRoute } from '@vercel/geistdocs/routes/llms';
import { cookbookSource } from '@/lib/geistdocs/source';

const markdownRoute = createDocsMarkdownRoute({ source: cookbookSource });

export const GET = markdownRoute.GET;
export const generateStaticParams = markdownRoute.generateStaticParams;
