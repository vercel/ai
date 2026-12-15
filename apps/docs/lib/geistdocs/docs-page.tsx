import { MobileDocsBar } from '@vercel/geistdocs/mobile-docs-bar';
import {
  createDocsPage,
  type DocsPageParams,
} from '@vercel/geistdocs/pages/docs';
import type { GeistdocsSourceBundle } from '@vercel/geistdocs/source';
import type { Metadata } from 'next';
import { translations } from '@/geistdocs';
import { Upsell } from '@/components/docs/upsell';
import { getMdxComponents } from '@/components/mdx-components';
import { socialCard } from '@/lib/og';
import { config } from './config';
import { canonicalUrl } from './site-url';

type PageTreeNode =
  GeistdocsSourceBundle['source']['pageTree'][string]['children'][number];

const firstPageUrl = (node: PageTreeNode): string | undefined => {
  if (node.type === 'page') {
    return node.url;
  }
  if (node.type === 'folder') {
    if (node.index) {
      return node.index.url;
    }
    for (const child of node.children) {
      const url = firstPageUrl(child);
      if (url) {
        return url;
      }
    }
  }
  return undefined;
};

/**
 * Sidebar titles of a source's folders, keyed by folder URL. A folder keeps
 * its title when the content sync drops its index page, so the page tree is
 * the one place that has every folder title.
 */
const collectFolderTitles = (source: GeistdocsSourceBundle) => {
  const titles = new Map<string, string>();
  const baseDepth = source.baseUrl.split('/').filter(Boolean).length;

  const walk = (nodes: PageTreeNode[], depth: number) => {
    for (const node of nodes) {
      if (node.type !== 'folder') {
        continue;
      }
      const url = firstPageUrl(node);
      if (url && typeof node.name === 'string') {
        const folderUrl = `/${url
          .split('/')
          .filter(Boolean)
          .slice(0, baseDepth + depth)
          .join('/')}`;
        titles.set(folderUrl, node.name);
      }
      walk(node.children, depth + 1);
    }
  };

  for (const lang of Object.keys(translations)) {
    walk(source.source.pageTree[lang]?.children ?? [], 1);
  }
  return titles;
};

/**
 * A docs page of the archive. Its metadata matches the previous v4 site:
 *
 * - The title is prefixed with the title of the folder the page is in
 *   (`AI SDK Core: Generating Text`), unless that folder is the family root.
 * - The canonical URL is the same path on the current site.
 * - Pages are indexable and share one social card design.
 */
export const createArchivePage = ({
  rendersRoot = true,
  source,
  titlePrefix,
}: {
  /** Set to false when another route renders the family root. */
  rendersRoot?: boolean;
  source: GeistdocsSourceBundle;
  /** Prefix for every title of the family, instead of the folder title. */
  titlePrefix?: string;
}) => {
  const folderTitles = collectFolderTitles(source);

  // The content sync keeps the authored title in `navTitle` when the page
  // heading differs from it (see scripts/sync-content-utils.mjs).
  const authoredTitle = (page: {
    data: { navTitle?: string; title?: string };
  }) => page.data.navTitle || page.data.title || config.title;

  const titleOf = (page: {
    data: { navTitle?: string; title?: string };
    url: string;
  }) => {
    const title = authoredTitle(page);
    const parentUrl = page.url.slice(0, page.url.lastIndexOf('/'));
    const prefix =
      titlePrefix ??
      (parentUrl === source.baseUrl ? undefined : folderTitles.get(parentUrl));
    return prefix ? `${prefix}: ${title}` : title;
  };

  return createDocsPage<DocsPageParams>({
    config,
    filterStaticParams: rendersRoot
      ? undefined
      : params => (params.slug?.length ?? 0) > 0,
    mdx: ({ link, page, source: pageSource }) =>
      getMdxComponents({ link, page, source: pageSource, versionPrefix: '' }),
    metadata: ({ metadata, page }): Metadata => {
      const title = authoredTitle(page);
      const description = page.data.description ?? '';
      const card = socialCard(title, description);
      return {
        ...metadata,
        title: { absolute: titleOf(page) },
        alternates: {
          ...metadata.alternates,
          canonical: canonicalUrl(page.url),
        },
        openGraph: card.openGraph,
        twitter: card.twitter,
      };
    },
    renderTop: ({ data }) => <MobileDocsBar toc={data.toc} />,
    source,
    tableOfContent: {
      footer: <Upsell />,
    },
    tableOfContentPopover: {
      enabled: false,
    },
  });
};
