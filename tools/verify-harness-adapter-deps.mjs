#!/usr/bin/env node

/*
 * LEGACY HARNESS V1 ONLY
 *
 * This verification script only covers legacy HarnessV1 adapter packages
 * (packages/harness-acp, harness-cline, harness-cursor, harness-deepagents,
 * harness-github-copilot, harness-grok-build) and their bridge manifests.
 * HarnessV2 adapters are verified by `.agents/verifiers/harness-dependencies.ts`
 * (governed by `.agents/guidelines/harness-dependencies.md`).
 *
 * TODO: Remove this script once no HarnessV1 adapters remain in the repository.
 */

import { existsSync, globSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const updateSkillPath = 'skills/update-harness-dependencies/SKILL.md';

const sdkPackagesToSync = [
  '@agentclientprotocol/sdk',
  '@modelcontextprotocol/sdk',
];

/*
 * ACP adapters with an npm-locked source replace the harness-acp bridge
 * manifest with their own bridge manifest, so their manifests must declare
 * every harness-acp bridge dependency at the same version.
 */
const acpBridgeManifestPath = 'packages/harness-acp/src/v1/bridge/package.json';
const acpNpmLockedBridgeManifestPaths = [
  'packages/harness-github-copilot/src/bridge/package.json',
  'packages/harness-grok-build/src/bridge/package.json',
  'examples/ai-functions/src/lib/codex-acp-bridge/package.json',
  'examples/harness-e2e-next/agent/harness/acp-codex/bridge/package.json',
];

const adapterConfigs = [
  {
    name: 'ACP',
    packageDir: 'packages/harness-acp',
    bridgePath: 'src/v1/bridge',
    primarySdk: '@agentclientprotocol/sdk',
    sdkPackages: ['@modelcontextprotocol/sdk'],
  },
  {
    name: 'Cline',
    packageDir: 'packages/harness-cline',
    primarySdk: '@cline/agents',
    sdkPackages: ['@cline/agents'],
  },
  {
    name: 'Cursor',
    packageDir: 'packages/harness-cursor',
  },
  {
    name: 'Deep Agents',
    packageDir: 'packages/harness-deepagents',
    primarySdk: 'deepagents',
    sdkPackages: [
      '@langchain/anthropic',
      '@langchain/core',
      '@langchain/langgraph',
      'deepagents',
      'langchain',
      'langsmith',
    ],
  },
  {
    name: 'GitHub Copilot',
    packageDir: 'packages/harness-github-copilot',
    primarySdk: '@github/copilot',
    sdkPackages: ['@github/copilot'],
  },
  {
    name: 'Grok Build',
    packageDir: 'packages/harness-grok-build',
    primarySdk: '@xai-official/grok',
    sdkPackages: [
      '@agentclientprotocol/sdk',
      '@modelcontextprotocol/sdk',
      '@xai-official/grok',
    ],
  },
];

const installDependencySections = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
];

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function getDependencySpec({ manifest, packageName }) {
  for (const section of installDependencySections) {
    const spec = manifest[section]?.[packageName];
    if (spec != null) return spec;
  }
  return undefined;
}

function findInstalledPackageJson({ fromPackageJsonPath, packageName }) {
  const directPackageJsonPath = resolve(
    dirname(fromPackageJsonPath),
    'node_modules',
    packageName,
    'package.json',
  );
  if (existsSync(directPackageJsonPath)) return directPackageJsonPath;

  const localRequire = createRequire(fromPackageJsonPath);
  try {
    return localRequire.resolve(`${packageName}/package.json`);
  } catch {
    let currentDir;
    try {
      currentDir = dirname(localRequire.resolve(packageName));
    } catch {
      return undefined;
    }

    while (true) {
      const packageJsonPath = join(currentDir, 'package.json');
      if (existsSync(packageJsonPath)) {
        const manifest = readJson(packageJsonPath);
        if (manifest.name === packageName) return packageJsonPath;
      }
      const parentDir = dirname(currentDir);
      if (parentDir === currentDir) return undefined;
      currentDir = parentDir;
    }
  }
}

export function validatePeerRanges({
  adapterName,
  manifest,
  manifestPath,
  primaryMetadata,
  sdkPackages,
}) {
  const errors = [];
  const peerDependencies = primaryMetadata.peerDependencies ?? {};

  for (const packageName of sdkPackages) {
    const supportedRange = peerDependencies[packageName];
    if (supportedRange == null) continue;

    const declaredRange = getDependencySpec({ manifest, packageName });
    if (declaredRange == null) continue;

    if (semver.validRange(declaredRange) == null) {
      errors.push(
        `${adapterName} (${manifestPath}) declares ${packageName}@${declaredRange}, ` +
          'which is not a valid semantic-version range.',
      );
      continue;
    }
    if (semver.validRange(supportedRange) == null) {
      errors.push(
        `${primaryMetadata.name}@${primaryMetadata.version} declares an invalid ` +
          `peer range for ${packageName}: ${supportedRange}.`,
      );
      continue;
    }
    if (!semver.subset(declaredRange, supportedRange)) {
      errors.push(
        `${adapterName} (${manifestPath}) declares ${packageName}@${declaredRange}, ` +
          `but ${primaryMetadata.name}@${primaryMetadata.version} supports ` +
          `${packageName}@${supportedRange}.`,
      );
    }
  }

  return errors;
}

export function validatePrimaryVersionAlignment({
  adapterName,
  bridgeManifest,
  bridgeManifestPath,
  primarySdk,
  rootManifest,
  rootManifestPath,
}) {
  const rootSpec = getDependencySpec({
    manifest: rootManifest,
    packageName: primarySdk,
  });
  const bridgeSpec = getDependencySpec({
    manifest: bridgeManifest,
    packageName: primarySdk,
  });

  if (rootSpec == null || bridgeSpec == null || rootSpec === bridgeSpec) {
    return [];
  }

  return [
    `${adapterName} uses ${primarySdk}@${rootSpec} in ${rootManifestPath}, ` +
      `but ${primarySdk}@${bridgeSpec} in ${bridgeManifestPath}.`,
  ];
}

export function validateSynchronizedSdkVersions({ manifests }) {
  const errors = [];

  for (const packageName of sdkPackagesToSync) {
    const declarations = manifests.flatMap(
      ({ adapterName, manifest, manifestPath }) => {
        const spec = getDependencySpec({ manifest, packageName });
        return spec == null ? [] : [{ adapterName, manifestPath, spec }];
      },
    );

    if (declarations.length < 2) continue;

    const [firstDeclaration, ...otherDeclarations] = declarations;
    for (const declaration of otherDeclarations) {
      if (declaration.spec === firstDeclaration.spec) continue;

      errors.push(
        `Harness adapter manifests declare different versions of ${packageName}: ` +
          `${firstDeclaration.spec} in ${firstDeclaration.adapterName} ` +
          `(${firstDeclaration.manifestPath}) and ${declaration.spec} in ` +
          `${declaration.adapterName} (${declaration.manifestPath}).`,
      );
    }
  }

  return errors;
}

export function validateACPBridgeDependencies({
  acpBridgeManifest,
  acpBridgeManifestPath,
  manifests,
}) {
  const errors = [];

  for (const [packageName, expectedSpec] of Object.entries(
    acpBridgeManifest.dependencies ?? {},
  )) {
    for (const { manifest, manifestPath } of manifests) {
      const spec = manifest.dependencies?.[packageName];
      if (spec == null) {
        errors.push(
          `${manifestPath} does not declare ${packageName}@${expectedSpec} ` +
            `from ${acpBridgeManifestPath} in its dependencies.`,
        );
      } else if (spec !== expectedSpec) {
        errors.push(
          `${manifestPath} declares ${packageName}@${spec}, but ` +
            `${acpBridgeManifestPath} declares ${packageName}@${expectedSpec}.`,
        );
      }
    }
  }

  return errors;
}

export function parseSkillUpdateCommands({ skillContent }) {
  const packagesByTarget = new Map();

  for (const line of skillContent.split(/\r?\n/)) {
    const match = /^pnpm (--filter|--dir) (\S+) update (.+?) --latest\b/.exec(
      line.trim(),
    );
    if (match == null) continue;

    const [, flag, target, packageList] = match;
    const key = `${flag} ${target}`;
    const packages = packagesByTarget.get(key) ?? new Set();
    for (const packageName of packageList.split(/\s+/)) {
      packages.add(packageName);
    }
    packagesByTarget.set(key, packages);
  }

  return packagesByTarget;
}

/*
 * The update-harness-dependencies skill lists the exact update commands to
 * run. Every configured SDK package that a harness or bridge manifest declares
 * must be covered by one of those commands, otherwise that dependency silently
 * stops being updated.
 */
export function validateSkillUpdateCommands({ manifests, skillContent }) {
  const errors = [];
  const packagesByTarget = parseSkillUpdateCommands({ skillContent });

  for (const { adapterName, command, manifest, manifestPath, sdkPackages } of
    manifests) {
    const coveredPackages = packagesByTarget.get(command) ?? new Set();
    for (const packageName of sdkPackages) {
      if (getDependencySpec({ manifest, packageName }) == null) continue;
      if (coveredPackages.has(packageName)) continue;

      errors.push(
        `${adapterName} (${manifestPath}) declares ${packageName}, but no ` +
          `\`pnpm ${command} update ... ${packageName} --latest\` command ` +
          `exists in ${updateSkillPath}.`,
      );
    }
  }

  return errors;
}

function isHarnessV2AdapterDir(packageDir) {
  const sourceFiles = globSync(`${packageDir}/src/**/*.ts`, {
    cwd: repoRoot,
  });
  return sourceFiles.some(
    filePath =>
      !filePath.endsWith('.test.ts') &&
      !filePath.endsWith('.test-d.ts') &&
      readFileSync(resolve(repoRoot, filePath), 'utf8').includes(
        "specificationVersion: 'harness-v2'",
      ),
  );
}

function discoverAdapterPackageDirs() {
  return globSync('packages/harness-*/package.json', {
    cwd: repoRoot,
  })
    .map(packageJsonPath => dirname(packageJsonPath))
    .filter(packageDir => !isHarnessV2AdapterDir(packageDir))
    .sort();
}

function reportErrors({ heading, errors }) {
  console.error(`\n✖ ${heading}:\n`);
  for (const error of errors) {
    console.error(`  - ${error}`);
  }
  console.error();
}

function main() {
  const configuredPackageDirs = new Set(
    adapterConfigs.map(adapter => adapter.packageDir),
  );
  const unconfiguredPackageDirs = discoverAdapterPackageDirs().filter(
    packageDir => !configuredPackageDirs.has(packageDir),
  );
  if (unconfiguredPackageDirs.length > 0) {
    reportErrors({
      heading: 'Harness adapter dependency verification is not configured',
      errors: unconfiguredPackageDirs.map(
        packageDir =>
          `${packageDir}/package.json has no entry in adapterConfigs in ` +
          'tools/verify-harness-adapter-deps.mjs.',
      ),
    });
    process.exitCode = 1;
    return;
  }

  const acpBridgeDependencyErrors = validateACPBridgeDependencies({
    acpBridgeManifest: readJson(resolve(repoRoot, acpBridgeManifestPath)),
    acpBridgeManifestPath,
    manifests: acpNpmLockedBridgeManifestPaths.map(manifestPath => ({
      manifest: readJson(resolve(repoRoot, manifestPath)),
      manifestPath,
    })),
  });
  if (acpBridgeDependencyErrors.length > 0) {
    reportErrors({
      heading: 'ACP bridge dependency alignment failed',
      errors: acpBridgeDependencyErrors,
    });
    process.exitCode = 1;
    return;
  }

  const adapterData = [];
  const synchronizedSdkManifests = [];
  const skillUpdateManifests = [];
  const peerCompatibilityErrors = [];
  let verifiedManifestCount = 0;

  for (const adapter of adapterConfigs) {
    const rootPackageJsonPath = resolve(
      repoRoot,
      adapter.packageDir,
      'package.json',
    );
    if (!existsSync(rootPackageJsonPath)) {
      peerCompatibilityErrors.push(
        `${adapter.name} is configured at ${adapter.packageDir}, but its ` +
          'package.json does not exist.',
      );
      continue;
    }

    const rootManifest = readJson(rootPackageJsonPath);
    synchronizedSdkManifests.push({
      adapterName: adapter.name,
      manifest: rootManifest,
      manifestPath: relative(repoRoot, rootPackageJsonPath),
    });

    const bridgePackageJsonPath = resolve(
      repoRoot,
      adapter.packageDir,
      adapter.bridgePath ?? 'src/bridge',
      'package.json',
    );
    const bridgeManifest = existsSync(bridgePackageJsonPath)
      ? readJson(bridgePackageJsonPath)
      : undefined;
    if (bridgeManifest != null) {
      synchronizedSdkManifests.push({
        adapterName: `${adapter.name} bridge`,
        manifest: bridgeManifest,
        manifestPath: relative(repoRoot, bridgePackageJsonPath),
      });
    }

    if (adapter.primarySdk == null) {
      continue;
    }

    skillUpdateManifests.push({
      adapterName: adapter.name,
      command: `--filter ${basename(adapter.packageDir)}`,
      manifest: rootManifest,
      manifestPath: relative(repoRoot, rootPackageJsonPath),
      sdkPackages: adapter.sdkPackages,
    });
    if (bridgeManifest != null) {
      skillUpdateManifests.push({
        adapterName: `${adapter.name} bridge`,
        command: `--dir ${relative(repoRoot, dirname(bridgePackageJsonPath))}`,
        manifest: bridgeManifest,
        manifestPath: relative(repoRoot, bridgePackageJsonPath),
        sdkPackages: adapter.sdkPackages,
      });
    }

    const primarySpec = getDependencySpec({
      manifest: rootManifest,
      packageName: adapter.primarySdk,
    });
    if (primarySpec == null) {
      peerCompatibilityErrors.push(
        `${adapter.name} (${adapter.packageDir}/package.json) does not declare ` +
          `its configured primary SDK, ${adapter.primarySdk}.`,
      );
      continue;
    }

    const primaryPackageJsonPath = findInstalledPackageJson({
      fromPackageJsonPath: rootPackageJsonPath,
      packageName: adapter.primarySdk,
    });
    if (primaryPackageJsonPath == null) {
      peerCompatibilityErrors.push(
        `${adapter.name} could not resolve the installed ${adapter.primarySdk} ` +
          `package from ${adapter.packageDir}/package.json. Run pnpm install ` +
          'before this verification.',
      );
      continue;
    }

    const primaryMetadata = readJson(primaryPackageJsonPath);
    if (!semver.satisfies(primaryMetadata.version, primarySpec)) {
      peerCompatibilityErrors.push(
        `${adapter.name} declares ${adapter.primarySdk}@${primarySpec}, but ` +
          `${adapter.primarySdk}@${primaryMetadata.version} is installed.`,
      );
      continue;
    }

    peerCompatibilityErrors.push(
      ...validatePeerRanges({
        adapterName: adapter.name,
        manifest: rootManifest,
        manifestPath: relative(repoRoot, rootPackageJsonPath),
        primaryMetadata,
        sdkPackages: adapter.sdkPackages,
      }),
    );
    verifiedManifestCount++;

    if (bridgeManifest != null) {
      peerCompatibilityErrors.push(
        ...validatePeerRanges({
          adapterName: `${adapter.name} bridge`,
          manifest: bridgeManifest,
          manifestPath: relative(repoRoot, bridgePackageJsonPath),
          primaryMetadata,
          sdkPackages: adapter.sdkPackages,
        }),
      );
      verifiedManifestCount++;
    }

    adapterData.push({
      adapter,
      bridgeManifest,
      bridgePackageJsonPath,
      rootManifest,
      rootPackageJsonPath,
    });
  }

  const synchronizedSdkVersionErrors = validateSynchronizedSdkVersions({
    manifests: synchronizedSdkManifests,
  });
  if (synchronizedSdkVersionErrors.length > 0) {
    reportErrors({
      heading: 'Harness adapter shared SDK version alignment failed',
      errors: synchronizedSdkVersionErrors,
    });
    process.exitCode = 1;
    return;
  }

  if (peerCompatibilityErrors.length > 0) {
    reportErrors({
      heading: 'Harness adapter SDK peer compatibility failed',
      errors: peerCompatibilityErrors,
    });
    process.exitCode = 1;
    return;
  }

  const versionAlignmentErrors = [];
  for (const data of adapterData) {
    if (data.bridgeManifest == null) continue;
    versionAlignmentErrors.push(
      ...validatePrimaryVersionAlignment({
        adapterName: data.adapter.name,
        bridgeManifest: data.bridgeManifest,
        bridgeManifestPath: relative(repoRoot, data.bridgePackageJsonPath),
        primarySdk: data.adapter.primarySdk,
        rootManifest: data.rootManifest,
        rootManifestPath: relative(repoRoot, data.rootPackageJsonPath),
      }),
    );
  }

  if (versionAlignmentErrors.length > 0) {
    reportErrors({
      heading: 'Harness adapter primary SDK version alignment failed',
      errors: versionAlignmentErrors,
    });
    process.exitCode = 1;
    return;
  }

  const skillUpdateCommandErrors = validateSkillUpdateCommands({
    manifests: skillUpdateManifests,
    skillContent: readFileSync(resolve(repoRoot, updateSkillPath), 'utf8'),
  });
  if (skillUpdateCommandErrors.length > 0) {
    reportErrors({
      heading: 'Harness adapter dependency update commands are incomplete',
      errors: skillUpdateCommandErrors,
    });
    process.exitCode = 1;
    return;
  }

  console.log(
    `✓ Verified SDK peer compatibility for ${verifiedManifestCount} harness ` +
      `adapter manifest${verifiedManifestCount === 1 ? '' : 's'}.`,
  );
  console.log('✓ Verified primary SDK versions match across bridge manifests.');
  console.log('✓ Verified shared SDK versions match across harness manifests.');
  console.log(
    '✓ Verified npm-locked ACP bridge manifests include the harness-acp ' +
      'bridge dependencies.',
  );
  console.log(
    `✓ Verified ${updateSkillPath} updates every configured harness SDK.`,
  );
}

if (
  process.argv[1] != null &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
