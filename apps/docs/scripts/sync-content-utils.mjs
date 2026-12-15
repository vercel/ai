import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

/** Returns { prefix, clean } for a `NN-name` path segment. */
export const parseSegment = segment => {
  const match = segment.match(/^(\d+)-(.+)$/);
  return match
    ? { prefix: Number(match[1]), clean: match[2] }
    : { prefix: null, clean: segment };
};

const frontmatterPattern = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

/** Text of a Markdown heading without inline code and link syntax. */
const plainText = markdown =>
  markdown
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .trim();

/**
 * Moves the first in-body `# H1` into the frontmatter, because Geistdocs
 * renders the frontmatter `title` as the page heading.
 *
 * The previous v4 site showed the in-body heading on the page and the
 * frontmatter title in navigation and in `<title>`, and the two differ on
 * about half of the pages (`# AI SDK Core` on a page titled `Overview`).
 * When they differ, the heading becomes `title` and the original title
 * becomes `navTitle`, which Geistdocs uses in the sidebar, breadcrumbs, and
 * previous/next links. lib/geistdocs/docs-page.tsx builds `<title>` from
 * `navTitle`.
 */
const promoteLeadingH1 = mdx => {
  const fmMatch = mdx.match(frontmatterPattern);
  const fmEnd = fmMatch ? fmMatch[0].length : 0;
  const body = mdx.slice(fmEnd);
  const h1Match = body.match(/^\s*#[ \t]([^\n]*)\n?/);
  if (!h1Match) {
    return mdx;
  }

  const stripped = `\n${body.slice(h1Match[0].length)}`;
  const heading = plainText(h1Match[1]);
  const titleLine = fmMatch?.[1].match(/^title:[ \t]*(.+)$/m);
  const title = titleLine?.[1].trim().replace(/^(['"])(.*)\1$/, "$2");
  if (!titleLine || !heading || heading === title) {
    return mdx.slice(0, fmEnd) + stripped;
  }

  const frontmatter = mdx
    .slice(0, fmEnd)
    .replace(
      titleLine[0],
      `title: ${JSON.stringify(heading)}\nnavTitle: ${titleLine[1].trim()}`,
    );
  return frontmatter + stripped;
};

/** Recipe tags that name an environment; the recipe's section shows it. */
const environmentTags = ["next", "node", "rsc", "api servers"];

/** Parses inline and multiline YAML flow arrays: `tags: ['a', 'b']`. */
const tagsOf = frontmatter => {
  const list = frontmatter.match(/^tags:\s*\r?\n?\s*\[([\s\S]*?)\]/m)?.[1];
  return list
    ? [...list.matchAll(/'([^']*)'|"([^"]*)"/g)].map(m => m[1] ?? m[2])
    : [];
};

/**
 * Shows a recipe's tags at the top of the page, as the previous v4 site did.
 * Geistdocs has no page-level tags, so the body starts with the
 * `<RecipeTags>` MDX component.
 */
const addRecipeTags = mdx => {
  const fmMatch = mdx.match(frontmatterPattern);
  if (!fmMatch) {
    return mdx;
  }
  const tags = tagsOf(fmMatch[1]).filter(tag => !environmentTags.includes(tag));
  if (tags.length === 0) {
    return mdx;
  }
  const fmEnd = fmMatch[0].length;
  return `${mdx.slice(0, fmEnd)}\n<RecipeTags tags={${JSON.stringify(tags)}} />\n${mdx.slice(fmEnd)}`;
};

/**
 * Rewrites code fence meta to fumadocs conventions and drops top-level MDX
 * imports that next-mdx-remote previously ignored.
 */
const rewriteLines = mdx => {
  let inFence = false;

  return mdx
    .split("\n")
    .map(line => {
      if (line.trimStart().startsWith("```")) {
        inFence = !inFence;
        let next = line.replace(
          /\b(?:filename|file)=(?:\{)?(["'])([^"']+)\1(?:\})?/g,
          'title=$1$2$1',
        );
        next = next.replace(
          /\bhighlight=(?:\{)?(["'])([^"']+)\1(?:\})?/g,
          '{$2}',
        );
        // Strip stray quotes attached to the fence language (upstream
        // content typos such as ```typescript").
        next = next.replace(/^(\s*```)([a-zA-Z-]+)["']+(\s*)$/, '$1$2$3');
        // Remap fence languages Shiki doesn't bundle.
        next = next.replace(/^(\s*```)prompt\b/, '$1txt');
        next = next.replace(/^(\s*```)env\b/, '$1dotenv');
        next = next.replace(/^(\s*```)rego\b/, '$1txt');
        return next;
      }
      if (!inFence && /^import\s/.test(line)) {
        return null;
      }
      if (!inFence && /^#{1,6}\s/.test(line) && /<[A-Z]/.test(line)) {
        // Heading JSX is unavailable in fumadocs' module-scope TOC export.
        return line
          .replace(/<([A-Z][\w.]*)[^>]*>([^<]*)<\/\1>/g, '($2)')
          .replace(/<[A-Z][\w.]*[^>]*\/>/g, '')
          .trimEnd();
      }
      return line;
    })
    .filter(line => line !== null)
    .join("\n");
};

export const transformMdx = mdx =>
  addRecipeTags(promoteLeadingH1(rewriteLines(mdx)));

const frontmatterOf = mdx => mdx.match(frontmatterPattern)?.[1] ?? "";

const bodyOf = mdx => mdx.slice(mdx.match(frontmatterPattern)?.[0].length ?? 0);

const titleOf = mdx => {
  const raw = frontmatterOf(mdx).match(/^title:\s*(.+)$/m)?.[1]?.trim();
  return raw?.replace(/^(['"])(.*)\1$/, "$2");
};

/**
 * Recursively transforms `srcDir` into `outDir`, returning the ordered list
 * of clean entry names for the parent meta.json.
 *
 * Folders that contain both an `index.mdx` and an `overview.mdx` drop the
 * index (legacy ai-sdk.dev card-grid landing pages): Geistdocs' sidebar
 * surfaces folder index pages as a synthetic "Overview" item, which would
 * duplicate the real Overview page. `next.config.ts` redirects the folder
 * URL to the overview page. Frontmatter signals on the dropped index (such
 * as `collapsed: true`) still apply to the folder's meta.json.
 *
 * Frontmatter-only index pages (cookbook sections) are dropped the same
 * way: the legacy app never rendered them (it redirected the section URL to
 * its first recipe, which `next.config.ts` mirrors), so keeping them would
 * add empty "Overview" pages to the sidebar, sitemap, and llms surfaces.
 */
export const transformDir = (srcDir, outDir, relPath = "") => {
  mkdirSync(outDir, { recursive: true });

  const entries = readdirSync(srcDir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith("."))
    .map((entry) => {
      const { prefix, clean } = parseSegment(
        entry.isDirectory() ? entry.name : entry.name.replace(/\.mdx$/, "")
      );
      return { entry, prefix, clean };
    })
    .sort(
      (a, b) =>
        (a.prefix ?? Number.MAX_SAFE_INTEGER) -
          (b.prefix ?? Number.MAX_SAFE_INTEGER) ||
        a.clean.localeCompare(b.clean)
    );

  const hasOverviewPage = entries.some(
    ({ entry, clean }) =>
      !entry.isDirectory() && entry.name.endsWith(".mdx") && clean === "overview"
  );

  const seen = new Map();
  const pages = [];
  let defaultOpen;
  let folderTitle;

  for (const { entry, clean } of entries) {
    const srcPath = join(srcDir, entry.name);

    if (seen.has(clean)) {
      throw new Error(
        `prefix-strip collision in ${relPath || "."}: "${entry.name}" and "${seen.get(clean)}" both map to "${clean}"`
      );
    }
    seen.set(clean, entry.name);

    if (entry.isDirectory()) {
      transformDir(srcPath, join(outDir, clean), join(relPath, clean));
      pages.push(clean);
    } else if (entry.name.endsWith(".mdx")) {
      const mdx = readFileSync(srcPath, "utf8");
      if (clean === "index" && /^collapsed:\s*true/m.test(frontmatterOf(mdx))) {
        defaultOpen = false;
      }
      if (clean === "index" && (hasOverviewPage || bodyOf(mdx).trim() === "")) {
        // Without an index page the folder would fall back to a
        // slug-derived display name; keep the index title on the folder.
        folderTitle = titleOf(mdx);
        continue;
      }
      writeFileSync(join(outDir, `${clean}.mdx`), transformMdx(mdx));
      // `index` is the folder page; fumadocs doesn't want it in `pages`.
      if (clean !== "index") {
        pages.push(clean);
      }
    } else {
      // Copy non-MDX assets verbatim.
      cpSync(srcPath, join(outDir, entry.name));
    }
  }

  const meta = { pages };
  if (folderTitle) {
    meta.title = folderTitle;
  }
  if (defaultOpen === false) {
    meta.defaultOpen = false;
  }
  writeFileSync(join(outDir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
};
