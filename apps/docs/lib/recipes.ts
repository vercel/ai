import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** One cookbook recipe row on the /cookbook landing page. */
export interface RecipeItem {
  title: string;
  /** Family-relative path, e.g. `next/generate-text`. */
  path: string;
  tags: string[];
  isNew: boolean;
  /**
   * Global sort order: section-major, then the section's meta.json order.
   * Matches the legacy app's numeric-prefix ordering for every filter view.
   */
  order: number;
}

const frontmatterOf = (mdx: string) =>
  mdx.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';

const fieldOf = (frontmatter: string, field: string) =>
  frontmatter
    .match(new RegExp(`^${field}:\\s*(.+)$`, 'm'))?.[1]
    ?.trim()
    .replace(/^(['"])(.*)\1$/, '$2');

/**
 * The recipe's title in navigation. The content sync moves it to `navTitle`
 * when the page heading differs (see scripts/sync-content-utils.mjs).
 */
const titleOf = (frontmatter: string) =>
  fieldOf(frontmatter, 'navTitle') ?? fieldOf(frontmatter, 'title');

/** Parses inline and multiline YAML flow arrays: `tags: ['a', 'b']`. */
const tagsOf = (frontmatter: string) => {
  const list = frontmatter.match(/^tags:\s*\r?\n?\s*\[([\s\S]*?)\]/m)?.[1];
  if (!list) {
    return [];
  }
  return [...list.matchAll(/'([^']*)'|"([^"]*)"/g)].map(
    match => match[1] ?? match[2],
  );
};

const readMeta = (dir: string): { pages: string[] } =>
  JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as {
    pages: string[];
  };

let cache: RecipeItem[] | undefined;

/**
 * Flattened, ordered cookbook recipes, read from the generated
 * `content/cookbook` directory at build time.
 */
export const getRecipes = (): RecipeItem[] => {
  if (cache) {
    return cache;
  }

  const familyDir = join(process.cwd(), 'content', 'cookbook');
  const items: RecipeItem[] = [];

  readMeta(familyDir).pages.forEach((section, sectionIndex) => {
    const sectionDir = join(familyDir, section);
    if (!existsSync(join(sectionDir, 'meta.json'))) {
      return;
    }
    readMeta(sectionDir).pages.forEach((slug, pageIndex) => {
      const file = join(sectionDir, `${slug}.mdx`);
      if (!existsSync(file)) {
        return;
      }
      const frontmatter = frontmatterOf(readFileSync(file, 'utf8'));
      items.push({
        title: titleOf(frontmatter) ?? slug,
        path: `${section}/${slug}`,
        tags: tagsOf(frontmatter),
        isNew: /^new:\s*true/m.test(frontmatter),
        order: sectionIndex * 1000 + pageIndex,
      });
    });
  });

  cache = items;
  return items;
};
