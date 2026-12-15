import type { Metadata } from 'next';
import { CookbookLanding } from '@/components/recipes/cookbook-landing';
import { canonicalUrl } from '@/lib/geistdocs/site-url';
import { socialCard } from '@/lib/og';

const title = 'AI SDK Cookbook';
const description =
  'Open-source collection of examples, guides, and templates for building with the AI SDK.';

export const metadata: Metadata = {
  alternates: { canonical: canonicalUrl('/cookbook') },
  title,
  description,
  ...socialCard(title, description),
};

export default CookbookLanding;
