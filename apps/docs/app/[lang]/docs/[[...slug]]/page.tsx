import { createArchivePage } from '@/lib/geistdocs/docs-page';
import { docsSource } from '@/lib/geistdocs/source';

const page = createArchivePage({ source: docsSource });

export const generateMetadata = page.generateMetadata;
export const generateStaticParams = page.generateStaticParams;
export default page.Page;
