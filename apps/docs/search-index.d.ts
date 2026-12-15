// scripts/build-search-index.mjs generates this module during builds. Type
// checks and `next dev` run without it.
declare module '@/.search-index/*' {
  import type { SearchIndex } from '@/lib/geistdocs/search-index-sources';

  const index: SearchIndex;
  export default index;
}
