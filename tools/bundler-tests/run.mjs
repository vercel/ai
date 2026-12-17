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
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('.', import.meta.url));
const repository = join(directory, '../..');
const readJson = async filePath => JSON.parse(await readFile(filePath, 'utf8'));
const { packageManager } = await readJson(join(repository, 'package.json'));
const fixtureManifest = await readJson(join(directory, 'fixture/package.json'));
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

function run(command, args, cwd, options = {}) {
  return execFileSync(command, args, {
    cwd,
    stdio: 'inherit',
    timeout: 5 * 60_000,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
    ...options,
  });
}

async function runStrictCheck(consumer, fixtureFile) {
  const tsconfig = `tsconfig.${fixtureFile}.json`;
  await cp(join(directory, 'tests', fixtureFile), join(consumer, fixtureFile));
  await writeFile(
    join(consumer, tsconfig),
    JSON.stringify({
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
    }),
  );
  run(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', tsconfig],
    consumer,
  );
  run(process.execPath, [fixtureFile], consumer);
}

async function verifyIsolatedCoreClosure(consumer) {
  const root = await realpath(consumer);
  const paths = run(
    'pnpm',
    ['list', '--parseable', '--depth', '100'],
    consumer,
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  )
    .trim()
    .split(/\r?\n/)
    .filter(Boolean);

  const installed = new Map();
  for (const pkgPath of paths) {
    const dir = await realpath(pkgPath);
    if (dir === root) continue;
    assert(dir.startsWith(root + sep), `Resolved outside consumer: ${dir}`);
    const manifest = await readJson(join(dir, 'package.json'));
    assert(
      !forbiddenCoreDeps.test(manifest.name),
      `Forbidden package installed: ${manifest.name}`,
    );
    for (const dep of Object.keys({
      ...manifest.dependencies,
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
    })) {
      assert(
        !forbiddenCoreDeps.test(dep),
        `Forbidden dependency ${dep} in ${manifest.name}`,
      );
    }
    installed.set(manifest.name, dir);
  }

  for (const name of [
    '@ai-sdk/core',
    '@ai-sdk/provider-utils-core',
    '@ai-sdk/provider',
  ]) {
    const dir = installed.get(name);
    assert(dir, `Isolated core missing ${name}`);
    await access(join(dir, 'dist/index.js'));
  }
}

// Follow workspace dependencies so a newly added SDK dependency cannot silently
// resolve to a published version instead of this checkout.
const packages = new Map();
for (const entry of await readdir(join(repository, 'packages'), {
  withFileTypes: true,
})) {
  if (!entry.isDirectory()) continue;
  const cwd = join(repository, 'packages', entry.name);
  const manifest = await readJson(join(cwd, 'package.json'));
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

  async function installConsumer(
    name,
    manifest,
    workspace,
    verifyPackages,
    fixture,
  ) {
    const consumer = join(temporary, name);
    if (fixture) await cp(fixture, consumer, { recursive: true });
    else await mkdir(consumer);
    await writeFile(
      join(consumer, 'package.json'),
      JSON.stringify({ ...manifest, packageManager }, null, 2),
    );
    // This is an independent workspace, outside the repository and its node_modules.
    await writeFile(
      join(consumer, 'pnpm-workspace.yaml'),
      JSON.stringify(
        { packages: ['.'], enableGlobalVirtualStore: false, ...workspace },
        null,
        2,
      ),
    );
    console.log(`\nTesting ${name}`);
    run(
      'pnpm',
      ['install', '--ignore-scripts', '--no-frozen-lockfile'],
      consumer,
    );
    await cp(
      join(directory, 'verify-install.mjs'),
      join(consumer, 'verify-install.mjs'),
    );
    run(process.execPath, ['verify-install.mjs', ...verifyPackages], consumer);
    return consumer;
  }

  const isolated = await installConsumer(
    'core-isolated',
    {
      name: 'ai-sdk-core-isolated-fixture',
      private: true,
      type: 'module',
      dependencies: { '@ai-sdk/core': overrides['@ai-sdk/core'] },
      devDependencies: {
        '@ai-sdk/provider': overrides['@ai-sdk/provider'],
        '@standard-schema/spec': standardSchemaSpecVersion,
        '@types/json-schema': jsonSchemaTypesVersion,
        '@types/node': fixtureManifest.devDependencies['@types/node'],
        typescript: fixtureManifest.devDependencies.typescript,
      },
    },
    { overrides },
    ['@ai-sdk/core', '@ai-sdk/provider'],
  );
  await verifyIsolatedCoreClosure(isolated);
  await runStrictCheck(isolated, 'core-isolated.mts');

  for (const version of selectedVersions) {
    const consumer = await installConsumer(
      `zod-${version}`,
      {
        ...fixtureManifest,
        dependencies: {
          ...fixtureManifest.dependencies,
          ...overrides,
          zod: version,
        },
        devDependencies: {
          ...fixtureManifest.devDependencies,
          '@types/json-schema': jsonSchemaTypesVersion,
        },
      },
      {
        overrides: { ...overrides, zod: version },
        // This consumer doesn't inherit the root workspace's release-age exclusions.
        minimumReleaseAgeExclude: [
          '@vercel/oidc@6.0.3',
          '@vercel/cli-config@0.6.1',
          '@vercel/cli-exec@2.0.2',
        ],
      },
      selected.keys(),
      join(directory, 'fixture'),
    );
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
    await runStrictCheck(consumer, 'core-mixed.mts');
  }
  succeeded = true;
} finally {
  if (succeeded) await rm(temporary, { recursive: true, force: true });
  else
    console.error(`Consumer fixtures retained for investigation: ${temporary}`);
}
