import { createArchivePage } from '@/lib/geistdocs/docs-page';
import { cookbookSource } from '@/lib/geistdocs/source';

const page = createArchivePage({
  // The landing page owns /cookbook.
  rendersRoot: false,
  source: cookbookSource,
  // Every recipe title is prefixed, as on the previous v4 site.
  titlePrefix: 'Cookbook',
});

export const generateMetadata = page.generateMetadata;
export const generateStaticParams = page.generateStaticParams;
export default page.Page;
