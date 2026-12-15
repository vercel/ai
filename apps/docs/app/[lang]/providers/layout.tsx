import type { ReactNode } from 'react';
import { DocsLayout } from '@/components/docs/docs-layout';
import { providersSource } from '@/lib/geistdocs/source';

const Layout = ({ children }: { children: ReactNode }) => (
  <DocsLayout source={providersSource}>{children}</DocsLayout>
);

export default Layout;
