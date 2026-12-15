import { createSearchRoute } from '@vercel/geistdocs/routes/search';
import { config } from '@/lib/geistdocs/config';
import { loadSearchSources } from '@/lib/geistdocs/search-sources';

type Search = ReturnType<typeof createSearchRoute>;

// Creating a search route builds its index, which takes seconds on a cold
// function instance. Build it on the first request instead of at startup.
let search: Promise<Search> | undefined;

const getSearch = () => {
  if (!search) {
    search = loadSearchSources().then(sources =>
      createSearchRoute({ config, sources }),
    );
    // Let the next request retry instead of caching a failed load.
    search.catch(() => {
      search = undefined;
    });
  }
  return search;
};

export const GET = async (request: Request) => {
  const url = new URL(request.url);
  // The client sends the docs version as `tag` to scope its cache. It is not
  // a content tag: passing it to Geistdocs would filter out every result.
  url.searchParams.delete('tag');
  return (await getSearch())(new Request(url, request));
};
