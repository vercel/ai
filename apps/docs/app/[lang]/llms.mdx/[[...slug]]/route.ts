import { createDocsMarkdownRoute } from '@vercel/geistdocs/routes/llms';
import { docsSource } from '@/lib/geistdocs/source';

const markdownRoute = createDocsMarkdownRoute({ source: docsSource });

export const GET = markdownRoute.GET;
export const generateStaticParams = markdownRoute.generateStaticParams;
