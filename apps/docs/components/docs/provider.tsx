'use client';

import { GeistdocsProvider } from '@vercel/geistdocs/layout';
import type { ComponentProps } from 'react';
import { docsVersion } from '@/geistdocs';

export const DocsProvider = (
  props: Omit<ComponentProps<typeof GeistdocsProvider>, 'search'>,
) => (
  <GeistdocsProvider
    {...props}
    // The tag becomes part of the search URL and the client's cache key.
    search={{ options: { tag: docsVersion } }}
  />
);
