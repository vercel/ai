import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  access,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = dirname(fileURLToPath(import.meta.url));
const repository = join(directory, '../..');
const { packageManager } = JSON.parse(
  await readFile(join(repository, 'package.json'), 'utf8'),
);
const fixtureManifest = JSON.parse(
  await readFile(join(directory, 'fixture/package.json'), 'utf8'),
);
const versions = ['3.25.76', '4.1.8'];
const selectedVersions =
  process.argv.length > 2 ? process.argv.slice(2) : versions;
for (const version of selectedVersions) {
  if (!versions.includes(version)) {
    throw new Error(`Unsupported test version: ${version}`);
  }
}

const forbiddenCoreDeps =
  /^(?:zod|ai|@vercel\/oidc|@ai-sdk\/(?:gateway|provider-utils))(?:\/|$)/;
const depSections = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
];

function run(command, args, cwd, options = {}) {
  execFileSync(command, args, {
    cwd,
    stdio: 'inherit',
    timeout: 5 * 60_000,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
    ...options,
  });
}

async function runStrictTypeAndRuntime(consumer, fixtureFile) {
  const tsconfig = `tsconfig.${fixtureFile}.json`;
  await cp(join(directory, 'tests', fixtureFile), join(consumer, fixtureFile));
  await writeFile(
    join(consumer, tsconfig),
    JSON.stringify(
      {
        compilerOptions: {
          strict: true,
          skipLibCheck: false,
          noEmit: true,
          target: 'ES2023',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          types: ['node', 'json-schema'],
          typeRoots: ['./node_modules/@types'],
          verbatimModuleSyntax: true,
          erasableSyntaxOnly: true,
        },
        files: [fixtureFile],
      },
      null,
      2,
    ),
  );
  run(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', tsconfig],
    consumer,
  );
  run(process.execPath, [fixtureFile], consumer);
}

async function findInstalledPackage(name, fromDir, rootDir) {
  for (let cur = fromDir; cur.startsWith(rootDir); cur = dirname(cur)) {
    const candidate = join(cur, 'node_modules', name);
    try {
      await access(join(candidate, 'package.json'));
      return await realpath(candidate);
    } catch {}
    if (cur === rootDir) break;
  }
  throw new Error(`Missing installed dependency ${name} from ${fromDir}`);
}

async function verifyIsolatedCoreClosure(consumer) {
  const root = await realpath(consumer);
  const visited = new Set();

  async function visit(name, fromDir) {
    assert(
      !forbiddenCoreDeps.test(name),
      `Forbidden dependency in isolated core closure: ${name}`,
    );
    const pkgDir = await findInstalledPackage(name, fromDir, root);
    assert(
      pkgDir.startsWith(root + sep),
      `${name} resolved outside isolated consumer: ${pkgDir}`,
    );
    if (visited.has(name)) return;
    visited.add(name);
    const manifest = JSON.parse(
      await readFile(join(pkgDir, 'package.json'), 'utf8'),
    );
    for (const section of depSections) {
      for (const dep of Object.keys(manifest[section] ?? {})) {
        assert(
          !forbiddenCoreDeps.test(dep),
          `Forbidden ${section} entry ${dep} in ${name}`,
        );
      }
    }
    for (const dep of Object.keys(manifest.dependencies ?? {})) {
      await visit(dep, pkgDir);
    }
  }

  await visit('@ai-sdk/core', root);
  for (const required of ['@ai-sdk/provider-utils-core', '@ai-sdk/provider']) {
    assert(visited.has(required), `Isolated core closure missing ${required}`);
  }

  for (const entry of await readdir(join(root, 'node_modules/.pnpm'))) {
    const at = entry.indexOf('@', entry.startsWith('@') ? 1 : 0);
    if (at <= 0) continue;
    const pkgName = entry.startsWith('@')
      ? entry.slice(0, at).replace('+', '/')
      : entry.slice(0, at);
    assert(
      !forbiddenCoreDeps.test(pkgName),
      `Forbidden package installed in isolated core virtual store: ${entry}`,
    );
  }
}

// Follow workspace dependencies so a newly added SDK dependency cannot silently
// resolve to a published version instead of this checkout.
const packages = new Map();
const entries = await readdir(join(repository, 'packages'), {
  withFileTypes: true,
});
for (const entry of entries) {
  if (!entry.isDirectory()) continue;
  const cwd = join(repository, 'packages', entry.name);
  const manifest = JSON.parse(
    await readFile(join(cwd, 'package.json'), 'utf8'),
  );
  packages.set(manifest.name, { cwd, manifest, entry: entry.name });
}
const selected = new Map();
function select(name) {
  if (selected.has(name)) return;
  const pkg = packages.get(name);
  if (!pkg) throw new Error(`Missing workspace package: ${name}`);
  selected.set(name, pkg);
  for (const [dependency, version] of Object.entries({
    ...pkg.manifest.dependencies,
    ...pkg.manifest.optionalDependencies,
    ...pkg.manifest.peerDependencies,
  })) {
    if (version.startsWith('workspace:')) select(dependency);
  }
}
select('ai');
select('@ai-sdk/openai');
select('@ai-sdk/core');

const jsonSchemaTypesVersion =
  selected.get('@ai-sdk/provider').manifest.devDependencies[
    '@types/json-schema'
  ];
const standardSchemaSpecVersion = selected.get('@ai-sdk/provider-utils-core')
  .manifest.dependencies['@standard-schema/spec'];

const temporary = await mkdtemp(join(tmpdir(), 'ai-bundler-tests-'));
let succeeded = false;
try {
  const tarballs = join(temporary, 'tarballs');
  await mkdir(tarballs);
  const overrides = {};
  for (const [name, { cwd, entry }] of selected) {
    await access(join(cwd, 'dist/index.js'));
    const tarball = join(tarballs, `${entry}.tgz`);
    console.log(`Packing ${name}`);
    run('pnpm', ['pack', '--out', tarball], cwd, {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    overrides[name] = `file:${tarball}`;
  }

  const isolated = join(temporary, 'core-isolated');
  await mkdir(isolated);
  await writeFile(
    join(isolated, 'package.json'),
    JSON.stringify(
      {
        name: 'ai-sdk-core-isolated-fixture',
        private: true,
        type: 'module',
        packageManager,
        dependencies: {
          '@ai-sdk/core': overrides['@ai-sdk/core'],
        },
        devDependencies: {
          '@ai-sdk/provider': overrides['@ai-sdk/provider'],
          '@standard-schema/spec': standardSchemaSpecVersion,
          '@types/json-schema': jsonSchemaTypesVersion,
          '@types/node': fixtureManifest.devDependencies['@types/node'],
          typescript: fixtureManifest.devDependencies.typescript,
        },
      },
      null,
      2,
    ),
  );
  await writeFile(
    join(isolated, 'pnpm-workspace.yaml'),
    JSON.stringify(
      {
        packages: ['.'],
        enableGlobalVirtualStore: false,
        overrides,
      },
      null,
      2,
    ),
  );
  console.log('\nTesting isolated @ai-sdk/core consumer');
  run(
    'pnpm',
    ['install', '--ignore-scripts', '--no-frozen-lockfile'],
    isolated,
  );
  await cp(
    join(directory, 'verify-install.mjs'),
    join(isolated, 'verify-install.mjs'),
  );
  run(
    process.execPath,
    ['verify-install.mjs', '@ai-sdk/core', '@ai-sdk/provider'],
    isolated,
  );
  await verifyIsolatedCoreClosure(isolated);
  await runStrictTypeAndRuntime(isolated, 'core-isolated.mts');

  for (const version of selectedVersions) {
    const consumer = join(temporary, `zod-${version}`);
    await cp(join(directory, 'fixture'), consumer, { recursive: true });
    const manifest = JSON.parse(
      await readFile(join(consumer, 'package.json'), 'utf8'),
    );
    manifest.packageManager = packageManager;
    manifest.dependencies = {
      ...manifest.dependencies,
      ...overrides,
      zod: version,
    };
    manifest.devDependencies = {
      ...manifest.devDependencies,
      '@types/json-schema': jsonSchemaTypesVersion,
    };
    await writeFile(
      join(consumer, 'package.json'),
      JSON.stringify(manifest, null, 2),
    );
    // This is an independent workspace, outside the repository and its node_modules.
    await writeFile(
      join(consumer, 'pnpm-workspace.yaml'),
      JSON.stringify(
        {
          packages: ['.'],
          enableGlobalVirtualStore: false,
          overrides: { ...overrides, zod: version },
          // This consumer doesn't inherit the root workspace's release-age exclusions.
          minimumReleaseAgeExclude: [
            '@vercel/oidc@6.0.3',
            '@vercel/cli-config@0.6.1',
            '@vercel/cli-exec@2.0.2',
          ],
        },
        null,
        2,
      ),
    );
    console.log(
      `\nTesting Next.js production webpack bundles with zod@${version}`,
    );
    run(
      'pnpm',
      ['install', '--ignore-scripts', '--no-frozen-lockfile'],
      consumer,
    );
    await cp(
      join(directory, 'verify-install.mjs'),
      join(consumer, 'verify-install.mjs'),
    );
    run(process.execPath, ['verify-install.mjs', ...selected.keys()], consumer);
    run(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'build', '--webpack'],
      consumer,
    );

    await cp(
      join(directory, 'tests/consumer.test.mjs'),
      join(consumer, 'consumer.test.mjs'),
    );
    run(process.execPath, ['--test', 'consumer.test.mjs'], consumer);
    await runStrictTypeAndRuntime(consumer, 'core-mixed.mts');
  }
  succeeded = true;
} finally {
  if (succeeded) await rm(temporary, { recursive: true, force: true });
  else
    console.error(`Consumer fixtures retained for investigation: ${temporary}`);
}
