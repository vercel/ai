import { archiveOrigin, currentDocsOrigin } from '@/geistdocs';

/**
 * The archive's own origin. It is a constant rather than
 * `NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL`: this branch is deployed to a
 * branch domain of the Vercel project that serves ai-sdk.dev, so that
 * variable names the current site, not this one.
 */
export const siteUrl = new URL(archiveOrigin);

export const absoluteUrl = (path: string) => new URL(path, siteUrl).toString();

/**
 * Canonical URL of an archived page: the same path on the current site, as
 * on the previous v4 site.
 */
export const canonicalUrl = (path: string) =>
  new URL(path, currentDocsOrigin).toString();
