import { createArchivePage } from '@/lib/geistdocs/docs-page';
import { providersSource } from '@/lib/geistdocs/source';

const page = createArchivePage({ source: providersSource });

export const generateMetadata = page.generateMetadata;
export const generateStaticParams = page.generateStaticParams;
export default page.Page;
