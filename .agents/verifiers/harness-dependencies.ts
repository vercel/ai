#!/usr/bin/env node

import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import semver from 'semver';
import { runVerifier } from '../../tools/verifiers/api.ts';
import { readTextFile } from '../../tools/verifiers/utils.ts';

const BINARY_VERSION_REGEX =
  /export\s+const\s+([A-Z0-9_]+_BINARY_VERSION)\s*=\s*['"]([^'"]+)['"]/;

const LEGACY_V1_ADAPTER_DIRS = new Set([
  'packages/harness-acp',
  'packages/harness-cline',
  'packages/harness-cursor',
  'packages/harness-deepagents',
  'packages/harness-github-copilot',
  'packages/harness-grok-build',
]);

function extractDeclaredThirdPartyDeps(manifest: {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}): Map<string, string> {
  const declared = new Map<string, string>();
  for (const section of [
    manifest.dependencies ?? {},
    manifest.devDependencies ?? {},
  ]) {
    for (const [name, spec] of Object.entries(section)) {
      if (
        spec.startsWith('workspace:') ||
        spec.startsWith('npm:') ||
        name.startsWith('@ai-sdk/') ||
        name.startsWith('@vercel/') ||
        name.startsWith('@types/') ||
        name === 'zod' ||
        name === 'typescript' ||
        name === 'tsdown'
      ) {
        continue;
      }
      declared.set(name, spec);
    }
  }
  return declared;
}

function getAdapterDir(file: string): string | undefined {
  const match = /^packages\/(harness-[^/]+)\//.exec(file);
  return match != null ? `packages/${match[1]}` : undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractSandboxPinnedPackages(
  content: string,
): Array<{ packageName: string; version: string }> {
  const versionMatch = BINARY_VERSION_REGEX.exec(content);
  if (versionMatch == null) return [];

  const [, constName, version] = versionMatch;
  const depRegex = new RegExp(
    `['"]([^'"]+)['"]\\s*:\\s*${escapeRegExp(constName)}\\b`,
    'g',
  );

  const results: Array<{ packageName: string; version: string }> = [];
  for (const match of content.matchAll(depRegex)) {
    results.push({ packageName: match[1], version });
  }
  return results;
}

function readInstalledManifest(
  adapterDir: string,
  packageName: string,
):
  | {
      version?: string;
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      claudeCodeVersion?: string;
    }
  | undefined {
  const manifestPath = join(
    adapterDir,
    'node_modules',
    packageName,
    'package.json',
  );
  if (!existsSync(manifestPath)) return undefined;
  return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

function isCompatibleSpecifier(options: {
  declaredSpec: string;
  installedVersion?: string;
  requiredRange: string;
}): boolean {
  const { declaredSpec, installedVersion, requiredRange } = options;
  if (!semver.validRange(requiredRange)) return true;

  if (installedVersion != null && semver.valid(installedVersion)) {
    if (!semver.satisfies(installedVersion, requiredRange)) {
      return false;
    }
  }

  if (semver.validRange(declaredSpec)) {
    return semver.intersects(declaredSpec, requiredRange);
  }

  return true;
}

await runVerifier(async ({ files, reportViolation }) => {
  const checkedAdapterDirs = new Set<string>();
  const manifestsByDir = new Map<
    string,
    {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    }
  >();

  async function loadManifest(adapterDir: string) {
    let manifest = manifestsByDir.get(adapterDir);
    if (manifest == null) {
      manifest = JSON.parse(
        await readTextFile(join(adapterDir, 'package.json')),
      );
      manifestsByDir.set(adapterDir, manifest!);
    }
    return manifest!;
  }

  for (const file of files) {
    const adapterDir = getAdapterDir(file);
    if (adapterDir == null) continue;

    if (!checkedAdapterDirs.has(adapterDir)) {
      checkedAdapterDirs.add(adapterDir);
      const manifestPath = join(adapterDir, 'package.json');
      const manifest = await loadManifest(adapterDir);

      // HVD-2: Interdependent third-party dependencies must satisfy each other's declared ranges.
      const declaredThirdParty = extractDeclaredThirdPartyDeps(manifest);

      const installedManifests = new Map<
        string,
        ReturnType<typeof readInstalledManifest>
      >();
      for (const name of declaredThirdParty.keys()) {
        installedManifests.set(name, readInstalledManifest(adapterDir, name));
      }

      let hasCompatibilityViolation = false;
      for (const [pkgA, specA] of declaredThirdParty) {
        const installedA = installedManifests.get(pkgA);
        if (installedA == null) continue;

        if (
          installedA.version != null &&
          semver.valid(installedA.version) &&
          semver.validRange(specA) &&
          !semver.satisfies(installedA.version, specA)
        ) {
          hasCompatibilityViolation = true;
        }

        for (const [pkgB, specB] of declaredThirdParty) {
          if (pkgA === pkgB) continue;
          const installedB = installedManifests.get(pkgB);

          const requiredRanges: string[] = [];
          const depRange = installedA.dependencies?.[pkgB];
          if (depRange != null) requiredRanges.push(depRange);
          const peerRange = installedA.peerDependencies?.[pkgB];
          if (peerRange != null) requiredRanges.push(peerRange);
          if (
            pkgB === '@anthropic-ai/claude-code' &&
            typeof installedA.claudeCodeVersion === 'string'
          ) {
            requiredRanges.push(installedA.claudeCodeVersion);
          }

          for (const requiredRange of requiredRanges) {
            if (
              !isCompatibleSpecifier({
                declaredSpec: specB,
                installedVersion: installedB?.version,
                requiredRange,
              })
            ) {
              hasCompatibilityViolation = true;
            }
          }
        }
      }

      if (hasCompatibilityViolation) {
        reportViolation({ file: manifestPath, violationCode: 'HVD-2' });
      }

      // HVD-3: HarnessV2 adapters must not ship legacy bridge manifests.
      for (const legacyBridgeManifest of [
        join(adapterDir, 'src/bridge/package.json'),
        join(adapterDir, 'src/v1/bridge/package.json'),
      ]) {
        if (existsSync(legacyBridgeManifest)) {
          reportViolation({ file: manifestPath, violationCode: 'HVD-3' });
        }
      }
      // HVD-1: Every sandbox-pinned *_BINARY_VERSION package in src/*-binary.ts must match devDependencies.
      const binaryFiles = globSync(`${adapterDir}/src/*-binary.ts`).filter(
        binaryFile => !binaryFile.endsWith('.test.ts'),
      );
      const devDeps = manifest.devDependencies ?? {};
      for (const binaryFile of binaryFiles) {
        const content = await readTextFile(binaryFile);
        const pinnedPackages = extractSandboxPinnedPackages(content);
        for (const { packageName, version } of pinnedPackages) {
          if (devDeps[packageName] !== version) {
            reportViolation({ file: binaryFile, violationCode: 'HVD-1' });
          }
        }
      }
    }
  }

  // HVD-4: Keep harness example SDK versions aligned with HarnessV2 adapters.
  if (files.length > 0) {
    const adapterSdkSpecs = new Map<string, Set<string>>();
    for (const manifestPath of globSync('packages/harness-*/package.json')) {
      const adapterDir = getAdapterDir(manifestPath);
      if (adapterDir == null || LEGACY_V1_ADAPTER_DIRS.has(adapterDir)) {
        continue;
      }
      const manifest = await loadManifest(adapterDir);
      for (const [name, spec] of extractDeclaredThirdPartyDeps(manifest)) {
        let specs = adapterSdkSpecs.get(name);
        if (specs == null) {
          specs = new Set();
          adapterSdkSpecs.set(name, specs);
        }
        specs.add(spec);
      }
    }

    for (const exampleManifestPath of globSync(
      'examples/*harness*/package.json',
    )) {
      const exampleManifest = JSON.parse(
        await readTextFile(exampleManifestPath),
      ) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      let hasMismatch = false;
      for (const [name, spec] of extractDeclaredThirdPartyDeps(
        exampleManifest,
      )) {
        const expectedSpecs = adapterSdkSpecs.get(name);
        if (expectedSpecs != null && !expectedSpecs.has(spec)) {
          hasMismatch = true;
        }
      }
      if (hasMismatch) {
        reportViolation({
          file: exampleManifestPath,
          violationCode: 'HVD-4',
        });
      }
    }
  }
});
