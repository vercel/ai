'use client';

import { GeistdocsRouteSelect } from '@vercel/geistdocs/versions';
import { docsVersion, latestVersion, versions } from '@/geistdocs';

/** Version glyph from the production ai-sdk.dev version switcher. */
const VersionGlyph = () => (
  <svg
    aria-hidden
    height="16"
    strokeLinejoin="round"
    style={{ color: 'currentcolor' }}
    viewBox="0 0 16 16"
    width="16"
  >
    <path
      clipRule="evenodd"
      d="M1 1.5H1.75H14.25H15V2.25V6.25V7H14.25H8.75V14.25V15H7.25V14.25V7H1.75H1V6.25V2.25V1.5ZM2.5 5.5V3H13.5V5.5H2.5Z"
      fill="currentColor"
      fillRule="evenodd"
    />
  </svg>
);

/**
 * Switches to the same path in another version. Every other version is on
 * the current site, which redirects paths that no longer exist there.
 */
export const VersionSelect = () => (
  <GeistdocsRouteSelect
    ariaLabel="Select documentation version"
    current={docsVersion}
    getDescription={({ item }) => item.description}
    items={versions.items}
    renderIcon={({ item }) => (
      <span
        className={`flex size-8 shrink-0 items-center justify-center rounded-md border ${
          // Production colors the latest version blue and the others gray.
          item.id === latestVersion
            ? 'border-blue-400 bg-blue-100 text-blue-700'
            : 'border-gray-300 bg-gray-200 text-gray-900'
        }`}
      >
        <VersionGlyph />
      </span>
    )}
  />
);
