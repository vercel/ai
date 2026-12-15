import { docsVersion } from '@/geistdocs';

const MIGRATION_GUIDE_URL =
  'https://ai-sdk.dev/docs/migration-guides/migration-guide-5-0';

/**
 * Site-wide notice that the archived version is unsupported, with the same
 * copy and link as the banner on the previous v4 site.
 */
export const ArchiveBanner = () => (
  <aside className="flex min-h-10 items-center justify-center border-amber-400 border-b bg-amber-100 px-6 py-2 text-amber-900 text-sm leading-5">
    <p>
      AI SDK {docsVersion.slice(1)} is no longer supported.{' '}
      <a
        className="font-medium underline decoration-amber-400 underline-offset-[5px] hover:decoration-amber-500"
        href={MIGRATION_GUIDE_URL}
        rel="noopener noreferrer"
        target="_blank"
      >
        Migrate to AI SDK 5
      </a>
    </p>
  </aside>
);
