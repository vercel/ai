import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const packagesDir = `${repoRoot}packages/`;
const appHarnessDir = `${repoRoot}examples/harness-e2e-next/app/harness/`;

export const DEFAULT_HARNESS_ID = 'fx';

/**
 * A validated harness selection for `examples/harness-e2e-next`.
 */
export type HarnessSelection = {
  /**
   * Harness ID matching `packages/harness-<id>` and
   * `examples/harness-e2e-next/app/harness/<id>/`.
   */
  harnessId: string;
  /**
   * Name of the harness's package, e.g. `@ai-sdk/harness-fx`.
   */
  packageName: string;
  /**
   * Whether the harness adapter implements `HarnessV2` (as opposed to `HarnessV1`).
   */
  isV2: boolean;
  /**
   * App route path for the requested variant, e.g. `/harness/fx/basic`.
   */
  routePath: string;
};

/**
 * Parses `--harness <id>` (defaulting to `fx`), verifies that a matching
 * `packages/harness-<id>` package exists (supporting both `HarnessV1` and
 * `HarnessV2`), and verifies that `examples/harness-e2e-next` exposes the
 * requested variant route for that harness.
 */
export function parseHarnessArg({
  variant,
}: {
  variant: string;
}): HarnessSelection {
  const args = process.argv.slice(2);
  const index = args.indexOf('--harness');

  let harnessId = DEFAULT_HARNESS_ID;
  if (index !== -1) {
    const arg = args[index + 1];
    if (arg == null || arg.startsWith('--')) {
      throw new Error(
        '`--harness` must be followed by a harness ID, e.g. `pi` or `fx`.',
      );
    }
    harnessId = arg;
  }

  const packageDirName = `harness-${harnessId}`;
  const packageJsonPath = `${packagesDir}${packageDirName}/package.json`;
  if (!existsSync(packageJsonPath)) {
    throw new Error(
      `Unknown harness \`${harnessId}\`: there is no packages/${packageDirName} package.`,
    );
  }

  const pagePath = `${appHarnessDir}${harnessId}/${variant}/page.tsx`;
  if (!existsSync(pagePath)) {
    throw new Error(
      `Harness \`${harnessId}\` does not have a \`${variant}\` route in examples/harness-e2e-next.`,
    );
  }

  const { name } = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
    name: string;
  };

  const harnessFilePath = `${packagesDir}${packageDirName}/src/${harnessId}-harness.ts`;
  const isV2 =
    existsSync(harnessFilePath) &&
    /import\s+(?:type\s+)?\{[^}]*\bHarnessV2\b[^}]*\}\s+from\s+['"]@ai-sdk\/harness['"]/.test(
      readFileSync(harnessFilePath, 'utf8'),
    );

  return {
    harnessId,
    packageName: name,
    isV2,
    routePath: `/harness/${harnessId}/${variant}`,
  };
}
