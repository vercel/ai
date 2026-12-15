import {
  createSource,
  type FumadocsCollection,
} from '@vercel/geistdocs/source';
import { docsVersion } from '@/geistdocs';
import { config } from './config';

/** Content families, in the order `source.ts` lists them. */
const families = ['docs', 'providers', 'cookbook'] as const;

type SearchFiles = ReturnType<FumadocsCollection['toFumadocsSource']>['files'];
export type SearchIndex = Record<(typeof families)[number], SearchFiles>;

/**
 * The sources, built from the search index that
 * scripts/build-search-index.mjs generates. It holds the frontmatter and
 * search sections of every page, without the compiled MDX that `source.ts`
 * imports. The sources resolve the same pages, URLs, and page tree as
 * `sources` in `source.ts`, which is why the base URLs below must match that
 * file.
 */
export const loadSearchIndexSources = async () => {
  const { default: index } = await import('@/.search-index/index');

  return families.map(family =>
    createSource({
      config,
      docs: { toFumadocsSource: () => ({ files: index[family] }) },
      baseUrl: `/${family}`,
      id: docsVersion,
      label: docsVersion,
    }),
  );
};
