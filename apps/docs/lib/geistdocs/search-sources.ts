/**
 * The sources `/api/search` indexes.
 *
 * Builds read them from the prebuilt search index. `next dev` has no index
 * and reads them from the compiled pages, which loads the MDX of every page
 * and makes the first search several seconds slower.
 */
export const loadSearchSources = async () => {
  // `next.config.ts` inlines this flag, so a build bundles only the branch it
  // takes: a deployment must not ship the compiled pages with the search
  // route, and the index module does not exist in development.
  if (process.env.DOCS_PREBUILT_SEARCH_INDEX === 'true') {
    const { loadSearchIndexSources } = await import('./search-index-sources');
    return loadSearchIndexSources();
  }

  const source = await import('./source');
  return source.sources;
};
