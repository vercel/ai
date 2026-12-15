import type { ReactNode } from 'react';
import { DocsLayout } from '@/components/docs/docs-layout';
import { docsSource } from '@/lib/geistdocs/source';

const Layout = ({ children }: { children: ReactNode }) => (
  <DocsLayout source={docsSource}>{children}</DocsLayout>
);

export default Layout;
