import { localizeHref } from '@vercel/geistdocs/localize-href';
import {
  type GeistdocsPageVisibilityData,
  isPageVisibleForSurface,
} from '@vercel/geistdocs/page-visibility';

export interface ReadMoreTreePage {
  external?: boolean;
  type: 'page';
  url: string;
}

export interface ReadMoreTreeSeparator {
  type: 'separator';
}

export interface ReadMoreTreeFolder {
  children: readonly ReadMoreTreeNode[];
  index?: ReadMoreTreePage;
  root?: boolean;
  type: 'folder';
}

export type ReadMoreTreeNode =
  | ReadMoreTreePage
  | ReadMoreTreeSeparator
  | ReadMoreTreeFolder;

export interface ReadMoreTreeRoot {
  children: readonly ReadMoreTreeNode[];
  fallback?: ReadMoreTreeRoot;
}

export interface ReadMoreTocItem {
  depth: number;
  title: unknown;
}

export interface ReadMoreCandidatePage {
  data: {
    description?: string;
    prerequisites?: string[];
    related?: string[];
    title?: string;
    toc?: readonly ReadMoreTocItem[];
  } & GeistdocsPageVisibilityData;
  locale?: string;
  url: string;
}

export interface ReadMoreItem {
  description?: string;
  title: string;
  url: string;
}

export interface SelectReadMorePagesOptions {
  defaultLanguage?: string;
  page: ReadMoreCandidatePage;
  pages: readonly ReadMoreCandidatePage[];
  tree: ReadMoreTreeRoot;
  versionPrefix?: string;
}

const DEFAULT_LANGUAGE = 'en';
const READ_MORE_COUNT = 4;
const TRAILING_SLASH_PATTERN = /\/$/;
const AUTHORED_CLOSING_HEADING_PATTERN =
  /^(?:what to read next|read more|related(?: \w+){0,2}|next steps|see also|learn more|further reading|more information|where to (?:go )?next\??|what['’]?s next\??|(?:(?:additional|recommended|community|more) )?resources|references?)$/i;

const normalizeUrl = (url: string): string =>
  url.length > 1 ? url.replace(TRAILING_SLASH_PATTERN, '') : url;

const flattenTree = (
  nodes: readonly ReadMoreTreeNode[],
): ReadMoreTreePage[] => {
  const out: ReadMoreTreePage[] = [];
  for (const node of nodes) {
    if (node.type === 'folder') {
      if (node.index) {
        out.push(node.index);
      }
      out.push(...flattenTree(node.children));
    } else if (node.type === 'page') {
      out.push(node);
    }
  }
  return out;
};

const getPageTreeRoots = (
  pageTree: ReadMoreTreeRoot | ReadMoreTreeFolder,
): (ReadMoreTreeRoot | ReadMoreTreeFolder)[] => {
  const result = pageTree.children.flatMap(child => {
    if (child.type !== 'folder') {
      return [];
    }
    const roots = getPageTreeRoots(child);
    if (child.root) {
      roots.push(child);
    }
    return roots;
  });
  if (!('type' in pageTree)) {
    result.push(pageTree);
  }
  return result;
};

const tocTitleText = (node: unknown): string => {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(tocTitleText).join('');
  }
  if (node && typeof node === 'object' && 'props' in node) {
    return tocTitleText(
      (node as { props?: { children?: unknown } }).props?.children,
    );
  }
  return '';
};

const hasAuthoredClosingSection = (
  toc: readonly ReadMoreTocItem[] | undefined,
): boolean => {
  if (!toc || toc.length === 0) {
    return false;
  }
  for (let i = toc.length - 1; i >= 0; i -= 1) {
    if (toc[i].depth === 2) {
      return AUTHORED_CLOSING_HEADING_PATTERN.test(
        tocTitleText(toc[i].title).trim(),
      );
    }
  }
  return false;
};

const collectReadMoreRuns = (
  root: ReadMoreTreeRoot | ReadMoreTreeFolder,
): string[][] => {
  const runs: string[][] = [];
  const walk = (
    children: readonly ReadMoreTreeNode[],
    indexItem?: ReadMoreTreePage,
  ) => {
    let current: string[] =
      indexItem && !indexItem.external ? [normalizeUrl(indexItem.url)] : [];
    const closeRun = () => {
      if (current.length > 0) {
        runs.push(current);
      }
      current = [];
    };
    for (const node of children) {
      if (node.type === 'page') {
        if (!node.external) {
          current.push(normalizeUrl(node.url));
        }
      } else if (node.type === 'separator') {
        closeRun();
      } else {
        closeRun();
        if (!node.root) {
          walk(node.children, node.index);
        }
      }
    }
    closeRun();
  };
  walk(root.children, 'type' in root ? root.index : undefined);
  return runs;
};

const flattenOwnedPageUrls = (
  root: ReadMoreTreeRoot | ReadMoreTreeFolder,
): string[] => {
  const urls: string[] = [];
  const walk = (
    children: readonly ReadMoreTreeNode[],
    indexItem?: ReadMoreTreePage,
  ) => {
    if (indexItem && !indexItem.external) {
      urls.push(normalizeUrl(indexItem.url));
    }
    for (const node of children) {
      if (node.type === 'page') {
        if (!node.external) {
          urls.push(normalizeUrl(node.url));
        }
      } else if (node.type === 'folder' && !node.root) {
        walk(node.children, node.index);
      }
    }
  };
  walk(root.children, 'type' in root ? root.index : undefined);
  return urls;
};

const rotateAfter = (urls: string[], currentUrl: string): string[] => {
  const index = urls.indexOf(currentUrl);
  if (index === -1) {
    return urls;
  }
  return [...urls.slice(index + 1), ...urls.slice(0, index)];
};

const isEligibleCandidate = (page: ReadMoreCandidatePage): boolean =>
  isPageVisibleForSurface(page, 'sitemap');

const getOwnedRoots = (
  tree: ReadMoreTreeRoot,
): (ReadMoreTreeRoot | ReadMoreTreeFolder)[] => {
  const roots: (ReadMoreTreeRoot | ReadMoreTreeFolder)[] =
    getPageTreeRoots(tree);
  if (tree.fallback) {
    roots.push(...getPageTreeRoots(tree.fallback));
  }
  return roots;
};

const findOwnedRoot = (
  tree: ReadMoreTreeRoot,
  currentUrl: string,
):
  | { ownedUrls: string[]; root: ReadMoreTreeRoot | ReadMoreTreeFolder }
  | undefined => {
  for (const root of getOwnedRoots(tree)) {
    const ownedUrls = flattenOwnedPageUrls(root);
    if (ownedUrls.includes(currentUrl)) {
      return { ownedUrls, root };
    }
  }
  return undefined;
};

// Matches `@vercel/geistdocs`'s `getPageFooterItems` traversal order and exact URL match.
const getPageFooterNeighborUrls = (
  tree: ReadMoreTreeRoot,
  pageUrl: string,
): string[] => {
  const roots: (ReadMoreTreeRoot | ReadMoreTreeFolder)[] =
    getPageTreeRoots(tree);
  if (tree.fallback) {
    roots.push(tree.fallback);
  }
  for (const root of roots) {
    const items = flattenTree(root.children).filter(item => !item.external);
    const index = items.findIndex(item => item.url === pageUrl);
    if (index !== -1) {
      const neighbors: string[] = [];
      if (items[index - 1]) {
        neighbors.push(normalizeUrl(items[index - 1].url));
      }
      if (items[index + 1]) {
        neighbors.push(normalizeUrl(items[index + 1].url));
      }
      return neighbors;
    }
  }
  return [];
};

const expandCuratedCandidates = (
  normalized: string,
  currentUrl: string,
  versionPrefix: string,
): string[] => {
  const candidates = [normalized];
  if (versionPrefix && !normalized.startsWith(`${versionPrefix}/`)) {
    candidates.push(normalizeUrl(`${versionPrefix}${normalized}`));
  }

  // Cookbook pages also render under `/resources/recipes` (and `/vN/resources/recipes`).
  const isRecipesSurface =
    currentUrl.startsWith('/resources/recipes/') ||
    currentUrl.includes('/resources/recipes/');
  if (isRecipesSurface) {
    const aliases: string[] = [];
    for (const candidate of candidates) {
      const recipesPath = candidate.replace(
        /^(\/v\d+)?\/cookbook(\/|$)/,
        '$1/resources/recipes$2',
      );
      if (recipesPath !== candidate) {
        aliases.push(normalizeUrl(recipesPath));
      }
    }
    return [...aliases, ...candidates];
  }

  return candidates;
};

const resolveCuratedUrl = ({
  currentUrl,
  defaultLanguage,
  knownUrls,
  lang,
  url,
  versionPrefix,
}: {
  currentUrl: string;
  defaultLanguage: string;
  knownUrls: Set<string>;
  lang?: string;
  url: string;
  versionPrefix: string;
}): string | undefined => {
  const normalized = normalizeUrl(url);
  const candidates = expandCuratedCandidates(
    normalized,
    currentUrl,
    versionPrefix,
  );
  for (const candidate of candidates) {
    if (knownUrls.has(candidate)) {
      return candidate;
    }
    if (lang && lang !== defaultLanguage) {
      const localized = normalizeUrl(
        localizeHref(candidate, lang, defaultLanguage),
      );
      if (knownUrls.has(localized)) {
        return localized;
      }
    }
  }
  return undefined;
};

/**
 * Picks up to 4 pages for a docs page's "Read more" section in priority order:
 * `related` frontmatter, then `prerequisites`, then section siblings
 * (same `meta.json` run), then the rest of the current page-tree root.
 * Skips automatic fallback when the page already ends with an authored closing
 * `<h2>`, and excludes the pages already linked by Previous/Next from fallback.
 */
export const selectReadMorePages = ({
  defaultLanguage = DEFAULT_LANGUAGE,
  page,
  pages,
  tree,
  versionPrefix = '',
}: SelectReadMorePagesOptions): ReadMoreItem[] => {
  const knownUrls = new Set<string>();
  const byUrl = new Map<string, ReadMoreCandidatePage>();
  for (const candidate of pages) {
    const normalized = normalizeUrl(candidate.url);
    knownUrls.add(normalized);
    if (isEligibleCandidate(candidate)) {
      byUrl.set(normalized, candidate);
    }
  }

  const currentUrl = normalizeUrl(page.url);
  const selected: ReadMoreItem[] = [];
  const seen = new Set<string>([currentUrl]);

  const add = (url: string) => {
    const normalized = normalizeUrl(url);
    const candidate = byUrl.get(normalized);
    if (
      !candidate ||
      seen.has(normalized) ||
      selected.length >= READ_MORE_COUNT
    ) {
      return;
    }
    seen.add(normalized);
    selected.push({
      description: candidate.data.description,
      title: candidate.data.title ?? candidate.url,
      url: candidate.url,
    });
  };

  const curated = [
    ...(page.data.related ?? []),
    ...(page.data.prerequisites ?? []),
  ];
  for (const rawUrl of curated) {
    const resolved = resolveCuratedUrl({
      currentUrl,
      defaultLanguage,
      knownUrls,
      lang: page.locale,
      url: rawUrl,
      versionPrefix,
    });
    if (resolved) {
      add(resolved);
    } else if (process.env.NODE_ENV === 'development') {
      console.warn(`read-more: ${page.url} references unknown page ${rawUrl}`);
    }
  }

  // Only allow automatic fallback if the page does not end with an authored
  // closing section, or if at least one curated entry resolved above.
  if (selected.length === 0 && hasAuthoredClosingSection(page.data.toc)) {
    return [];
  }

  if (selected.length < READ_MORE_COUNT) {
    const owned = findOwnedRoot(tree, currentUrl);
    if (owned) {
      for (const neighborUrl of getPageFooterNeighborUrls(tree, page.url)) {
        seen.add(neighborUrl);
      }

      const siblings =
        collectReadMoreRuns(owned.root).find(run => run.includes(currentUrl)) ??
        [];
      for (const url of rotateAfter(siblings, currentUrl)) {
        add(url);
      }

      for (const url of rotateAfter(owned.ownedUrls, currentUrl)) {
        add(url);
      }
    }
  }

  return selected;
};
