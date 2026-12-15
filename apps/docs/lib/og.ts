import type { Metadata } from 'next';
import { absoluteUrl } from '@/lib/geistdocs/site-url';

/**
 * Site-level Open Graph fields. Next.js replaces (rather than merges) a
 * parent segment's `openGraph` whenever a page defines its own, so every
 * page-level `openGraph` object must carry these explicitly.
 */
export const ogDefaults = {
  siteName: 'AI SDK',
  type: 'website',
} as const;

/**
 * Social-card metadata in the URL shape of the previous v4 site
 * (/og/docs?title=…&description=…), served by
 * app/[lang]/og/[...slug]/route.tsx.
 *
 * The URL is absolute on purpose. Vercel builds the archive as a preview
 * deployment, where Next.js resolves relative image URLs against the
 * deployment's generated URL instead of `metadataBase`, and that URL is
 * behind Deployment Protection.
 */
export const socialCard = (
  title: string,
  description: string,
): Pick<Metadata, 'openGraph' | 'twitter'> => {
  // Bump the version when the design changes: these images are cached immutably.
  const url = absoluteUrl(
    `/og/docs?title=${encodeURIComponent(title)}&description=${encodeURIComponent(description)}&v=4`,
  );
  return {
    openGraph: { ...ogDefaults, title, description, images: [{ url }] },
    twitter: { card: 'summary_large_image', images: [{ url }] },
  };
};
