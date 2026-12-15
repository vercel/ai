import type { ReactNode } from 'react';
import { DocsLayout } from '@/components/docs/docs-layout';
import { cookbookSource } from '@/lib/geistdocs/source';

const Layout = ({ children }: { children: ReactNode }) => (
  <DocsLayout source={cookbookSource}>{children}</DocsLayout>
);

export default Layout;
