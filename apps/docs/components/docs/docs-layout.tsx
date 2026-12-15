import { GeistdocsDocsLayout } from '@vercel/geistdocs/layout';
import type { GeistdocsSourceBundle } from '@vercel/geistdocs/source';
import type { ReactNode } from 'react';
import { VersionSelect } from '@/components/docs/version-select';
import { config } from '@/lib/geistdocs/config';
import { getRootLang } from '@/lib/geistdocs/root-params';

/** Sidebar layout shared by the docs, providers, and cookbook families. */
export const DocsLayout = async ({
  children,
  source,
}: {
  children: ReactNode;
  source: GeistdocsSourceBundle;
}) => {
  const lang = await getRootLang();
  return (
    <GeistdocsDocsLayout
      config={config}
      containerProps={{
        className: 'mx-auto max-w-[1448px] bg-background-200',
      }}
      sidebarTop={
        <div className="mb-4">
          <VersionSelect />
        </div>
      }
      tree={source.source.pageTree[lang]}
    >
      {children}
    </GeistdocsDocsLayout>
  );
};
