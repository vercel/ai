# AI SDK 4 docs (archive)

This is the documentation site for AI SDK 4, served at `v4.ai-sdk.dev`. AI SDK
4 is no longer supported and its documentation no longer changes.

The site is the Geistdocs application that serves `ai-sdk.dev`, reduced to
one version. It was copied from `apps/docs` on `main` at
`a3cec8f379e8f74ef80a609957276250027aad11` and renders this branch's
`content/` directory. It replaces the previous v4 site, which was built from
the `sdk/v4` branch of `vercel/ai-studio`.

## Local development

The app is its own pnpm workspace with its own lockfile. It is not part of
the workspace at the repository root, which holds the AI SDK 4 packages. Use
Node.js 22 or newer and run every command from `apps/docs`:

```bash
pnpm install
pnpm dev:site
```

`dev:site` and `build:site` generate these ignored files before starting
Next.js:

- `content/`: this branch's `../../content`, transformed for Fumadocs by
  `scripts/sync-content.mjs`.
- `public/llms.txt`: see [llms.txt](#llmstxt).
- `.search-index/` (builds only): the frontmatter and search sections of
  every page, which `/api/search` reads instead of the compiled pages.

Run the tests and a production build with:

```bash
pnpm validate:site
```

## What the site keeps from the previous v4 site

- **URLs.** Every content page has the URL it had.
- **Redirects.** `lib/redirects.ts` is the previous site's redirect table,
  in its order.
- **Page metadata.** Titles (`AI SDK Core: Generating Text`), descriptions,
  and canonical URLs are the same. A page's canonical URL is the same path on
  `ai-sdk.dev`, and pages are indexable.
- **Page headings.** Where a page's `# Heading` differs from its frontmatter
  title, the page shows the heading and navigation shows the title. The
  content sync does this with `title` and `navTitle`
  (`scripts/sync-content-utils.mjs`).
- **Content the pages embed.** The provider cards, quickstart cards, provider
  code preview, templates, and featured guides list what the previous site
  listed, not what `ai-sdk.dev` lists today.
- **Recipe tags** at the top of cookbook pages.
- **The banner** that says AI SDK 4 is no longer supported.
- **`robots.txt`**, byte for byte, and **`sitemap.xml`**, which is a rewrite
  to a crawl of `ai-sdk.dev`. The previous site never had a sitemap of its
  own, and `robots.txt` names the sitemap of `ai-sdk.dev`.

### llms.txt

`scripts/build-llms-txt.mjs` generates `public/llms.txt` the way the previous
site did: the raw MDX of a fixed selection of pages, in path order. Run on the
content the previous site deployed, it reproduces that site's file byte for
byte. The selection leaves out whole sections, such as the AI SDK Core
reference. Every page is also available as Markdown at its URL with `.md`
appended.

## Where the site differs from the previous v4 site

- **Design.** The site looks like `ai-sdk.dev`. That includes parts the old
  design did not have: a "Read more" section, package manager tabs on
  install commands, and anchors on properties.
- **`/` redirects to `/docs/introduction`.** The previous landing page was a
  marketing page for the SDK (hero, feature list, testimonials), and the
  landing page of `ai-sdk.dev` advertises the current version.
- **`/getting-started` redirects to `/docs/getting-started`**, and
  **`/showcase` redirects to `https://ai-sdk.dev/showcase`.**
- **Four section pages redirect to their overview:** `/docs/foundations`,
  `/docs/ai-sdk-core`, `/docs/ai-sdk-ui`, and `/docs/ai-sdk-rsc`. Each was a
  grid of cards for the section's pages. Geistdocs lists a section's index as
  "Overview" in the sidebar, next to the section's own Overview page, so the
  content sync drops these indexes, as it does on `ai-sdk.dev`.
- **Search** is the Geistdocs search (`/api/search`). `/search-index.json` is
  gone.
- **No playground.** `/playground` still redirects to `ai-sdk.dev`, but the
  routes that belonged to it (`/api/generate`, `/user`, `/login-callback`,
  and others) return 404.
- **The version selector** lists v7, v6, and v5 and links to `ai-sdk.dev`.
- **Social card images** are served from `v4.ai-sdk.dev`. The previous site
  linked them on its deployment URL, which requires a Vercel login.
- **Markdown routes** are new: `.md` URLs, `/agents.md`, and `/sitemap.md`.
- **Two content changes.** This branch's `content/` has changes the previous
  site never deployed: three OpenAI model rows (`gpt-5`, `gpt-5-mini`,
  `gpt-5-nano`) and a link to the 5.0 guide on the migration guides page.

The site has no Ask AI and no feedback widget, and it reports nothing to the
Geistdocs platform.

## Vercel project

The site is deployed by the `ai-sdk-docs` Vercel project, which also deploys
`ai-sdk.dev` from `main`. The project's settings apply to every branch:

- Root Directory: `apps/docs`
- Include source files outside the Root Directory: enabled (the content sync
  reads `../../content`)
- Node.js: 22 or newer

`v4.ai-sdk.dev` is assigned to this branch in the project's domain settings
(Preview environment, Git branch `release-v4.3`). Vercel therefore builds the
site as a preview deployment. The app needs no environment variables, and
`vercel.json` sets the install and build commands so both run in this
directory.

A new deployment of this branch takes over the domain as soon as it is Ready.
Check the site after every merge into this branch.

### Public access and retention

Two things keep the site reachable, and both depend on the domain staying
assigned to this branch:

- **Public access.** The project puts every preview deployment behind Vercel
  Authentication, including a domain that is assigned to a branch.
  `v4.ai-sdk.dev` is public because it has a Deployment Protection Exception
  (project settings, Deployment Protection, Deployment Protection
  Exceptions).
- **Retention.** The project deletes preview deployments after a short
  retention period (one day when this was written). The latest Ready
  deployment of a branch with a domain is exempt, so the site stays up
  without new commits.

Removing the domain, adding it again, or moving it to another project drops
the exception. Every URL then redirects to `vercel.com/sso-api`, so the site
is no longer public. Add the exception again right after any such change, in
the dashboard or with the Vercel CLI:

```bash
printf '%s' '{"override":{"scope":"alias-protection-override","action":"create"}}' \
  | vercel api /aliases/v4.ai-sdk.dev/protection-bypass --scope vercel -X PATCH --input -
```

Then check that the site answers without a login:

```bash
curl -sI https://v4.ai-sdk.dev/docs/introduction | head -1
```

While the domain is not assigned to the branch, the current deployment loses
that exemption. If it has been deleted, the branch needs a new deployment. The project only builds pushes that change `apps/docs`,
`content`, or the package files at the repository root.

### Comparing a deployment with the live site

`scripts/compare-sites.mjs` compares two deployments URL by URL. For every
content page and every previous redirect it checks the status, the redirect
destination, and for pages the title, description, and canonical URL:

```bash
node scripts/compare-sites.mjs https://v4.ai-sdk.dev https://<deployment-url> \
  --header 'x-vercel-protection-bypass: <secret>'
```

It exits with 1 if something differs that the list at the top of the script
does not expect. That list holds the differences from the previous v4 site,
which the script was written to check before the domain moved here from the
`ai-studio` project on 2026-12-15. Run against a preview of a change to this
branch, it shows what the change alters on the live site.

## Archiving another version

To archive a version that `ai-sdk.dev` still serves, start from `apps/docs`
on `main` rather than from this branch, so the archive has that version's
design and components, then repeat what this branch did:

1. Serve one version from the release branch's own `content/` (`geistdocs.tsx`,
   `source.config.ts`, `lib/geistdocs/source.ts`, `scripts/sync-content.mjs`),
   and delete the routes of the other versions.
2. Make the app its own pnpm workspace (`pnpm-workspace.yaml`, lockfile) and
   remove it from the root workspace.
3. Set the archive's origin and canonical origin in `geistdocs.tsx`, and add
   the unsupported banner.
4. Keep the redirects that apply to the version.
5. Assign the version's domain to the release branch in the Vercel project
   and add the Deployment Protection Exception right after (see "Public
   access and retention"). Check that the domain answers without a login.
6. Only then, on `main`, remove the version and redirect its paths to the
   archive, as `/v4` redirects today. While the version's domain is still
   served from `main`, it redirects to `ai-sdk.dev`, and the two redirects
   would point at each other.

## Third-party logos

`public/images/icons/` contains third-party provider logos used nominatively
on the provider index pages, `components/docs/framework-icons.tsx` inlines
framework marks for the getting-started cards, and `components/docs/upsell.tsx`
inlines customer logos. The marks belong to their respective owners and are
not covered by this repository's license. The public-domain paintings in
`public/images/*.jpg` illustrate the generative UI demos.
