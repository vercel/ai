import type {
  GeistdocsSourceBundle,
  GeistdocsSourcePage,
} from '@vercel/geistdocs/source';
import Link from 'next/link';
import { config } from '@/lib/geistdocs/config';
import {
  type ReadMoreItem,
  selectReadMorePages,
} from '@/lib/geistdocs/read-more';
import { v5Sources, v6Sources, v7Sources } from '@/lib/geistdocs/source';

const HEADING_ID = 'ai-sdk-read-more';

const versionSourcesByPrefix: Record<string, readonly GeistdocsSourceBundle[]> =
  {
    '/v5': v5Sources,
    '/v6': v6Sources,
    '': v7Sources,
  };

const getCuratedSources = (
  source: GeistdocsSourceBundle,
  versionPrefix: string,
): readonly GeistdocsSourceBundle[] => {
  const familySources = versionSourcesByPrefix[versionPrefix];
  if (!familySources) {
    return [source];
  }
  if (familySources.includes(source)) {
    return familySources;
  }
  // Recipe alias bundles mirror cookbook content; keep the active alias
  // instead of mixing both `/resources/recipes` and `/cookbook` copies.
  return [
    source,
    ...familySources.filter(bundle => !bundle.baseUrl.endsWith('/cookbook')),
  ];
};

export interface ReadMoreSectionProps {
  pages: ReadMoreItem[];
}

export const ReadMoreSection = ({ pages }: ReadMoreSectionProps) => {
  if (pages.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby={HEADING_ID}
      className="not-prose mt-12 border-gray-alpha-400 border-t pt-8"
      data-ai-sdk-read-more=""
      data-nosnippet=""
    >
      <h2
        className="mb-4 font-[450]! font-sans text-[20px]! text-gray-1000 leading-[26px]! tracking-[-0.4px]!"
        id={HEADING_ID}
      >
        Read more
      </h2>
      <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2">
        {pages.map(item => (
          <li className="flex min-w-0" key={item.url}>
            <Link
              className="group flex w-full min-w-0 flex-col gap-1.5 rounded-lg border border-gray-alpha-400 bg-background-100 p-4 no-underline transition-colors hover:border-gray-alpha-600 hover:bg-gray-100 focus-visible:outline-hidden focus-visible:shadow-[var(--ds-focus-ring)] motion-reduce:transition-none"
              href={item.url}
              prefetch={true}
            >
              <span className="break-words font-medium text-gray-1000 text-sm">
                {item.title}
              </span>
              {item.description ? (
                <span className="line-clamp-2 text-gray-900 text-sm leading-5">
                  {item.description}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};

export interface DocsReadMoreProps {
  page: GeistdocsSourcePage;
  source: GeistdocsSourceBundle;
  versionPrefix: string;
}

export const DocsReadMore = ({
  page,
  source,
  versionPrefix,
}: DocsReadMoreProps) => {
  const defaultLanguage = config.defaultLanguage ?? 'en';
  const lang = page.locale ?? defaultLanguage;
  const pages = getCuratedSources(source, versionPrefix).flatMap(bundle =>
    bundle.source.getPages(lang),
  );
  const items = selectReadMorePages({
    defaultLanguage,
    page,
    pages,
    tree: source.source.getPageTree(lang),
    versionPrefix,
  });

  return <ReadMoreSection pages={items} />;
};
