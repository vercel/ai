import {
  createSource,
  type FumadocsCollection,
} from '@vercel/geistdocs/source';
import { cookbook, docs, providers } from '@/.source/server';
import { docsVersion } from '@/geistdocs';
import { config } from './config';

const createFamilySource = (family: FumadocsCollection, baseUrl: string) =>
  createSource({
    config,
    docs: family,
    baseUrl,
    id: docsVersion,
    label: docsVersion,
  });

export const docsSource = createFamilySource(docs, '/docs');
export const providersSource = createFamilySource(providers, '/providers');
export const cookbookSource = createFamilySource(cookbook, '/cookbook');

/** Every content family of the archived version. */
export const sources = [docsSource, providersSource, cookbookSource];
