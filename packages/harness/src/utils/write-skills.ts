import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  safeParseJSON,
  type Experimental_SandboxSession,
} from '@ai-sdk/provider-utils';
import type { HarnessV1Skill } from '../v1';
import { MAX_DIAGNOSTIC_OUTPUT_LENGTH } from './sandbox-output-limits';
import { normalizeSkillNameKey } from './v2/merge-skills';
import { shellQuote } from './shell-quote';

const SKILLS_MANIFEST_FILENAME = '.ai-sdk-harness-skills.json';
const SKILLS_MANIFEST_VERSION = 1;
const SAFE_MANIFEST_SKILL_NAME = /^[A-Za-z0-9._-]+$/;
const COLLISION_EXIT_CODE = 42;
/*
 * Linux caps a single `argv` string (`bash -c <command>`) at `MAX_ARG_STRLEN`
 * (128 KiB). Keeping each batched shell script under 64 KiB leaves ample
 * headroom while still writing typical skill sets in a single round-trip.
 */
const MAX_SHELL_SCRIPT_BYTES = 64 * 1024;

export type SkillFilePathMode = 'relative' | 'strip-leading-slashes';

export type WriteSkillsOptions = {
  sandbox: Experimental_SandboxSession;
  homePath: string;
  skillsDir: string;
  skills: ReadonlyArray<HarnessV1Skill>;
  abortSignal?: AbortSignal;
  skillNamePattern?: RegExp;
  invalidSkillNameMessage?: (input: { name: string }) => string;
  filePathMode?: SkillFilePathMode;
  invalidSkillFilePathMessage?: (input: {
    skillName: string;
    filePath: string;
  }) => string;
  trailingNewline?: boolean;
};

export type WriteSkillsResult = {
  changed: boolean;
  written: string[];
  removed: string[];
  unchanged: string[];
};

type ProjectedSkill = {
  readonly name: string;
  readonly hash: string;
  readonly files: ReadonlyArray<{
    readonly path: string;
    readonly content: string;
  }>;
};

type SkillsManifestEntry = {
  readonly name: string;
  readonly hash: string;
};

type SkillsManifest = {
  readonly version: typeof SKILLS_MANIFEST_VERSION;
  readonly state: 'complete' | 'pending';
  readonly skills: ReadonlyArray<SkillsManifestEntry>;
};

export async function writeSkills({
  sandbox,
  homePath,
  skillsDir,
  skills,
  abortSignal,
  skillNamePattern = /^[A-Za-z0-9._-]+$/,
  invalidSkillNameMessage = ({ name }) => `Invalid skill name: ${name}`,
  filePathMode = 'relative',
  invalidSkillFilePathMessage = ({ skillName, filePath }) =>
    `Invalid skill file path for ${skillName}: ${filePath}`,
  trailingNewline = false,
}: WriteSkillsOptions): Promise<WriteSkillsResult> {
  const rootDir = resolveSkillsRootDir({ homePath, skillsDir });
  const projectedSkills = skills
    .map(skill =>
      projectSkill({
        skill,
        skillNamePattern,
        invalidSkillNameMessage,
        filePathMode,
        invalidSkillFilePathMessage,
        trailingNewline,
      }),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  assertUniqueSkillNames(projectedSkills);

  const manifestPath = path.posix.join(rootDir, SKILLS_MANIFEST_FILENAME);
  const existingManifest = await readSkillsManifest({
    sandbox,
    manifestPath,
    abortSignal,
  });
  const nextEntries = projectedSkills.map(({ name, hash }) => ({ name, hash }));
  const nextByName = new Map(nextEntries.map(entry => [entry.name, entry]));

  /*
   * Delete pending-manifest directories before rewriting the requested skills;
   * any listed directory may contain only part of its intended files.
   */
  if (existingManifest?.state === 'pending') {
    const recoveryNames = existingManifest.skills.map(skill => skill.name);
    const removed = recoveryNames
      .filter(name => !nextByName.has(name))
      .sort((a, b) => a.localeCompare(b));
    await executeBatchedSkillUpdate({
      sandbox,
      rootDir,
      manifestPath,
      unownedSkillNames: [],
      skillNamesToRemove: recoveryNames,
      skillsToWrite: projectedSkills,
      completeManifest: {
        version: SKILLS_MANIFEST_VERSION,
        state: 'complete',
        skills: nextEntries,
      },
      abortSignal,
    });
    return {
      changed: recoveryNames.length > 0 || projectedSkills.length > 0,
      written: projectedSkills.map(skill => skill.name),
      removed,
      unchanged: [],
    };
  }

  const previousEntries = existingManifest?.skills ?? [];
  const previousByName = new Map(
    previousEntries.map(entry => [entry.name, entry]),
  );
  const removed = previousEntries
    .filter(entry => !nextByName.has(entry.name))
    .map(entry => entry.name)
    .sort((a, b) => a.localeCompare(b));
  const written = projectedSkills
    .filter(skill => previousByName.get(skill.name)?.hash !== skill.hash)
    .map(skill => skill.name)
    .sort((a, b) => a.localeCompare(b));
  const unchanged = projectedSkills
    .filter(skill => previousByName.get(skill.name)?.hash === skill.hash)
    .map(skill => skill.name)
    .sort((a, b) => a.localeCompare(b));
  const changed = removed.length > 0 || written.length > 0;

  if (!changed && existingManifest != null) {
    return { changed: false, written, removed, unchanged };
  }

  const previouslyOwned = new Set(previousEntries.map(entry => entry.name));
  const unownedSkillNames = written.filter(
    skillName => !previouslyOwned.has(skillName),
  );
  const pendingNames = Array.from(
    new Set([
      ...previousEntries.map(entry => entry.name),
      ...nextEntries.map(entry => entry.name),
    ]),
  ).sort((a, b) => a.localeCompare(b));
  const writtenSet = new Set(written);

  await executeBatchedSkillUpdate({
    sandbox,
    rootDir,
    manifestPath,
    unownedSkillNames,
    skillNamesToRemove: [
      ...removed,
      ...written.filter(name => previouslyOwned.has(name)),
    ],
    skillsToWrite: projectedSkills.filter(skill => writtenSet.has(skill.name)),
    pendingManifest: {
      version: SKILLS_MANIFEST_VERSION,
      state: 'pending',
      skills: pendingNames.map(name => ({
        name,
        hash: nextByName.get(name)?.hash ?? previousByName.get(name)!.hash,
      })),
    },
    completeManifest: {
      version: SKILLS_MANIFEST_VERSION,
      state: 'complete',
      skills: nextEntries,
    },
    abortSignal,
  });

  return { changed, written, removed, unchanged };
}

function projectSkill({
  skill,
  skillNamePattern,
  invalidSkillNameMessage,
  filePathMode,
  invalidSkillFilePathMessage,
  trailingNewline,
}: {
  skill: HarnessV1Skill;
  skillNamePattern: RegExp;
  invalidSkillNameMessage: (input: { name: string }) => string;
  filePathMode: SkillFilePathMode;
  invalidSkillFilePathMessage: (input: {
    skillName: string;
    filePath: string;
  }) => string;
  trailingNewline: boolean;
}): ProjectedSkill {
  const name = validateSkillName({
    name: skill.name,
    pattern: skillNamePattern,
    message: invalidSkillNameMessage,
  });
  const files = new Map<string, string>();
  const seenFileKeys = new Set<string>([normalizeSkillNameKey('SKILL.md')]);
  files.set('SKILL.md', renderSkillFile({ skill, trailingNewline }));
  for (const file of skill.files ?? []) {
    const normalizedFilePath = normalizeSkillFilePath({
      skillName: skill.name,
      filePath: file.path,
      mode: filePathMode,
      message: invalidSkillFilePathMessage,
    });
    const fileKey = normalizeSkillNameKey(normalizedFilePath);
    if (seenFileKeys.has(fileKey)) {
      throw new Error(
        invalidSkillFilePathMessage({
          skillName: skill.name,
          filePath: file.path,
        }),
      );
    }
    seenFileKeys.add(fileKey);
    files.set(normalizedFilePath, file.content);
  }
  const projectedFiles = Array.from(files, ([filePath, content]) => ({
    path: filePath,
    content,
  })).sort((a, b) => a.path.localeCompare(b.path));
  const hash = createHash('sha256');
  for (const file of projectedFiles) {
    hash.update(String(Buffer.byteLength(file.path)));
    hash.update(':');
    hash.update(file.path);
    hash.update(String(Buffer.byteLength(file.content)));
    hash.update(':');
    hash.update(file.content);
  }
  return { name, hash: hash.digest('hex'), files: projectedFiles };
}

async function readSkillsManifest({
  sandbox,
  manifestPath,
  abortSignal,
}: {
  sandbox: Experimental_SandboxSession;
  manifestPath: string;
  abortSignal?: AbortSignal;
}): Promise<SkillsManifest | undefined> {
  const content = await sandbox.readTextFile({
    path: manifestPath,
    abortSignal,
  });
  if (content == null) return undefined;
  const parsed = await safeParseJSON({ text: content });
  if (!parsed.success || !isSkillsManifest(parsed.value)) {
    throw new Error(`Invalid AI SDK harness skills manifest: ${manifestPath}`);
  }
  return parsed.value;
}

function isSkillsManifest(value: unknown): value is SkillsManifest {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const manifest = value as Record<string, unknown>;
  if (
    manifest.version !== SKILLS_MANIFEST_VERSION ||
    (manifest.state !== 'complete' && manifest.state !== 'pending') ||
    !Array.isArray(manifest.skills)
  ) {
    return false;
  }
  const names = new Set<string>();
  for (const entry of manifest.skills) {
    if (entry == null || typeof entry !== 'object' || Array.isArray(entry)) {
      return false;
    }
    const skill = entry as Record<string, unknown>;
    if (
      typeof skill.name !== 'string' ||
      !isSafeManifestSkillName(skill.name) ||
      typeof skill.hash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(skill.hash) ||
      names.has(skill.name)
    ) {
      return false;
    }
    names.add(skill.name);
  }
  return true;
}

/*
 * Batched shell script used to check unowned skill directories, create parent
 * directories, remove replaced or deleted skills, write all skill files, and
 * update the ownership manifest in constant sandbox round-trips. This exists
 * because `Experimental_SandboxSession` does not yet support batch-writing
 * files natively, and issuing sequential per-file `writeTextFile` calls over a
 * remote sandbox is prohibitively slow (for example, `VercelSandboxSession`
 * turns each `writeTextFile` into separate `mkdir -p` and `writeFiles` API
 * calls).
 *
 * TODO: Migrate to native batch file writing once `Experimental_SandboxSession`
 * supports it.
 */
async function executeBatchedSkillUpdate({
  sandbox,
  rootDir,
  manifestPath,
  unownedSkillNames,
  skillNamesToRemove,
  skillsToWrite,
  pendingManifest,
  completeManifest,
  abortSignal,
}: {
  sandbox: Experimental_SandboxSession;
  rootDir: string;
  manifestPath: string;
  unownedSkillNames: ReadonlyArray<string>;
  skillNamesToRemove: ReadonlyArray<string>;
  skillsToWrite: ReadonlyArray<ProjectedSkill>;
  pendingManifest?: SkillsManifest;
  completeManifest: SkillsManifest;
  abortSignal?: AbortSignal;
}): Promise<void> {
  const prepStatements: string[] = [];

  const collisionCheck = buildCollisionCheckStatement({
    rootDir,
    skillNames: unownedSkillNames,
  });
  if (collisionCheck != null) {
    prepStatements.push(collisionCheck);
  }

  prepStatements.push(`mkdir -p ${shellQuote(rootDir)}`);

  if (pendingManifest != null) {
    prepStatements.push(
      buildManifestWriteStatement({ manifestPath, manifest: pendingManifest }),
    );
  }

  const removeStatement = buildRemoveDirectoriesStatement({
    rootDir,
    skillNames: skillNamesToRemove,
  });
  if (removeStatement != null) {
    prepStatements.push(removeStatement);
  }

  const completeStatement = buildManifestWriteStatement({
    manifestPath,
    manifest: completeManifest,
  });

  const filesToWrite: Array<{ path: string; content: string }> = [];
  for (const skill of skillsToWrite) {
    const skillDir = path.posix.join(rootDir, skill.name);
    for (const file of skill.files) {
      filesToWrite.push({
        path: path.posix.join(skillDir, file.path),
        content: file.content,
      });
    }
  }

  const inlineFiles: Array<{
    path: string;
    dir: string;
    statement: string;
    bytes: number;
  }> = [];
  const fallbackFiles: Array<{ path: string; content: string }> = [];
  const maxSingleFileBytes = MAX_SHELL_SCRIPT_BYTES - 1024;

  for (const file of filesToWrite) {
    if (file.content.includes('\0')) {
      fallbackFiles.push(file);
      continue;
    }
    const statement = buildFileWriteStatement(file);
    const bytes = Buffer.byteLength(statement);
    if (bytes > maxSingleFileBytes) {
      fallbackFiles.push(file);
      continue;
    }
    inlineFiles.push({
      path: file.path,
      dir: path.posix.dirname(file.path),
      statement,
      bytes,
    });
  }

  if (fallbackFiles.length === 0) {
    const singleScriptParts = ['set -e', ...prepStatements];
    const mkdirStatement = buildMkdirStatement({
      directories: inlineFiles.map(file => file.dir),
    });
    if (mkdirStatement != null) {
      singleScriptParts.push(mkdirStatement);
    }
    for (const file of inlineFiles) {
      singleScriptParts.push(file.statement);
    }
    singleScriptParts.push(completeStatement);
    const combinedScript = singleScriptParts.join('\n');
    if (Buffer.byteLength(combinedScript) <= MAX_SHELL_SCRIPT_BYTES) {
      await runSkillScript({
        sandbox,
        rootDir,
        command: combinedScript,
        unownedSkillNames,
        abortSignal,
        errorMessage: `Failed to update harness skills in: ${rootDir}`,
      });
      return;
    }
  }

  const prepScript = ['set -e', ...prepStatements].join('\n');
  if (Buffer.byteLength(prepScript) <= MAX_SHELL_SCRIPT_BYTES) {
    await runSkillScript({
      sandbox,
      rootDir,
      command: prepScript,
      unownedSkillNames,
      abortSignal,
      errorMessage: `Failed to prepare harness skills in: ${rootDir}`,
    });
  } else {
    for (const nameChunk of chunkStringsByQuotedBytes({
      values: unownedSkillNames,
      baseOverheadBytes:
        Buffer.byteLength(
          [
            'set -e',
            'for skill_name in ; do',
            `  if [ -e ${shellQuote(rootDir)}"/$skill_name" ]; then`,
            `    printf '%s\\n' "$skill_name"`,
            `    exit ${COLLISION_EXIT_CODE}`,
            '  fi',
            'done',
          ].join('\n'),
        ) + 64,
    })) {
      const checkStatement = buildCollisionCheckStatement({
        rootDir,
        skillNames: nameChunk,
      });
      if (checkStatement != null) {
        await runSkillScript({
          sandbox,
          rootDir,
          command: ['set -e', checkStatement].join('\n'),
          unownedSkillNames: nameChunk,
          abortSignal,
          errorMessage: `Failed to check harness skill directories in: ${rootDir}`,
        });
      }
    }

    await runSkillScript({
      sandbox,
      rootDir,
      command: ['set -e', `mkdir -p ${shellQuote(rootDir)}`].join('\n'),
      unownedSkillNames: [],
      abortSignal,
      errorMessage: `Failed to create skills directory: ${rootDir}`,
    });

    if (pendingManifest != null) {
      await writeManifestBounded({
        sandbox,
        rootDir,
        manifestPath,
        manifest: pendingManifest,
        abortSignal,
      });
    }

    const uniqueRemovals = Array.from(new Set(skillNamesToRemove)).sort(
      (a, b) => a.localeCompare(b),
    );
    const removalPaths = uniqueRemovals.map(name =>
      path.posix.join(rootDir, name),
    );
    for (const pathChunk of chunkStringsByQuotedBytes({
      values: removalPaths,
      baseOverheadBytes: Buffer.byteLength('set -e\nrm -rf -- ') + 64,
    })) {
      await runSkillScript({
        sandbox,
        rootDir,
        command: [
          'set -e',
          `rm -rf -- ${pathChunk.map(shellQuote).join(' ')}`,
        ].join('\n'),
        unownedSkillNames: [],
        abortSignal,
        errorMessage: `Failed to replace harness skills in: ${rootDir}`,
      });
    }
  }

  const chunks = chunkInlineFiles({ files: inlineFiles });
  for (const chunk of chunks) {
    const chunkParts = ['set -e'];
    const mkdirStatement = buildMkdirStatement({
      directories: chunk.map(file => file.dir),
    });
    if (mkdirStatement != null) {
      chunkParts.push(mkdirStatement);
    }
    for (const file of chunk) {
      chunkParts.push(file.statement);
    }
    await runSkillScript({
      sandbox,
      rootDir,
      command: chunkParts.join('\n'),
      unownedSkillNames: [],
      abortSignal,
      errorMessage: `Failed to write harness skill files in: ${rootDir}`,
    });
  }

  for (const file of fallbackFiles) {
    await sandbox.writeTextFile({
      path: file.path,
      content: file.content,
      abortSignal,
    });
  }

  await writeManifestBounded({
    sandbox,
    rootDir,
    manifestPath,
    manifest: completeManifest,
    abortSignal,
  });
}

async function writeManifestBounded({
  sandbox,
  rootDir,
  manifestPath,
  manifest,
  abortSignal,
}: {
  sandbox: Experimental_SandboxSession;
  rootDir: string;
  manifestPath: string;
  manifest: SkillsManifest;
  abortSignal?: AbortSignal;
}): Promise<void> {
  const inlineScript = [
    'set -e',
    buildManifestWriteStatement({ manifestPath, manifest }),
  ].join('\n');
  if (Buffer.byteLength(inlineScript) <= MAX_SHELL_SCRIPT_BYTES) {
    await runSkillScript({
      sandbox,
      rootDir,
      command: inlineScript,
      unownedSkillNames: [],
      abortSignal,
      errorMessage: `Failed to update skills manifest: ${manifestPath}`,
    });
    return;
  }

  const temporaryPath = `${manifestPath}.tmp`;
  await sandbox.writeTextFile({
    path: temporaryPath,
    content: `${JSON.stringify(manifest, null, 2)}\n`,
    abortSignal,
  });
  await runSkillScript({
    sandbox,
    rootDir,
    command: `mv -f ${shellQuote(temporaryPath)} ${shellQuote(manifestPath)}`,
    unownedSkillNames: [],
    abortSignal,
    errorMessage: `Failed to update skills manifest: ${manifestPath}`,
  });
}

function chunkStringsByQuotedBytes({
  values,
  baseOverheadBytes,
}: {
  values: ReadonlyArray<string>;
  baseOverheadBytes: number;
}): Array<Array<string>> {
  const chunks: Array<Array<string>> = [];
  let current: Array<string> = [];
  let currentBytes = baseOverheadBytes;

  for (const value of values) {
    const entryBytes = Buffer.byteLength(shellQuote(value)) + 1;
    if (
      current.length > 0 &&
      currentBytes + entryBytes > MAX_SHELL_SCRIPT_BYTES
    ) {
      chunks.push(current);
      current = [];
      currentBytes = baseOverheadBytes;
    }
    current.push(value);
    currentBytes += entryBytes;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function buildCollisionCheckStatement({
  rootDir,
  skillNames,
}: {
  rootDir: string;
  skillNames: ReadonlyArray<string>;
}): string | undefined {
  if (skillNames.length === 0) return undefined;
  const quotedNames = skillNames.map(shellQuote).join(' ');
  return [
    `for skill_name in ${quotedNames}; do`,
    `  if [ -e ${shellQuote(rootDir)}"/$skill_name" ]; then`,
    `    printf '%s\\n' "$skill_name"`,
    `    exit ${COLLISION_EXIT_CODE}`,
    '  fi',
    'done',
  ].join('\n');
}

function buildManifestWriteStatement({
  manifestPath,
  manifest,
}: {
  manifestPath: string;
  manifest: SkillsManifest;
}): string {
  const temporaryPath = `${manifestPath}.tmp`;
  const content = `${JSON.stringify(manifest, null, 2)}\n`;
  return [
    buildFileWriteStatement({ path: temporaryPath, content }),
    `mv -f ${shellQuote(temporaryPath)} ${shellQuote(manifestPath)}`,
  ].join('\n');
}

function buildRemoveDirectoriesStatement({
  rootDir,
  skillNames,
}: {
  rootDir: string;
  skillNames: ReadonlyArray<string>;
}): string | undefined {
  if (skillNames.length === 0) return undefined;
  const directories = Array.from(new Set(skillNames))
    .sort((a, b) => a.localeCompare(b))
    .map(name => shellQuote(path.posix.join(rootDir, name)))
    .join(' ');
  return `rm -rf -- ${directories}`;
}

function buildMkdirStatement({
  directories,
}: {
  directories: ReadonlyArray<string>;
}): string | undefined {
  const unique = Array.from(new Set(directories)).sort((a, b) =>
    a.localeCompare(b),
  );
  if (unique.length === 0) return undefined;
  return `mkdir -p ${unique.map(shellQuote).join(' ')}`;
}

function buildFileWriteStatement({
  path: filePath,
  content,
}: {
  path: string;
  content: string;
}): string {
  return `printf '%s' ${shellQuote(content)} > ${shellQuote(filePath)}`;
}

function chunkInlineFiles({
  files,
}: {
  files: ReadonlyArray<{
    path: string;
    dir: string;
    statement: string;
    bytes: number;
  }>;
}): Array<
  Array<{
    path: string;
    dir: string;
    statement: string;
    bytes: number;
  }>
> {
  const chunks: Array<
    Array<{
      path: string;
      dir: string;
      statement: string;
      bytes: number;
    }>
  > = [];
  let current: Array<{
    path: string;
    dir: string;
    statement: string;
    bytes: number;
  }> = [];
  let currentDirs = new Set<string>();
  let currentBytes = Buffer.byteLength('set -e\nmkdir -p');

  for (const file of files) {
    const dirBytes = currentDirs.has(file.dir)
      ? 0
      : Buffer.byteLength(shellQuote(file.dir)) + 1;
    const nextBytes = currentBytes + dirBytes + file.bytes + 1;
    if (current.length > 0 && nextBytes > MAX_SHELL_SCRIPT_BYTES) {
      chunks.push(current);
      current = [];
      currentDirs = new Set<string>();
      currentBytes = Buffer.byteLength('set -e\nmkdir -p');
    }
    if (!currentDirs.has(file.dir)) {
      currentDirs.add(file.dir);
      currentBytes += Buffer.byteLength(shellQuote(file.dir)) + 1;
    }
    current.push(file);
    currentBytes += file.bytes + 1;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

async function runSkillScript({
  sandbox,
  rootDir,
  command,
  unownedSkillNames,
  abortSignal,
  errorMessage,
}: {
  sandbox: Experimental_SandboxSession;
  rootDir: string;
  command: string;
  unownedSkillNames: ReadonlyArray<string>;
  abortSignal?: AbortSignal;
  errorMessage: string;
}): Promise<void> {
  const result = await sandbox.run({
    command,
    maxOutputLength: MAX_DIAGNOSTIC_OUTPUT_LENGTH,
    abortSignal,
  });
  if (result.exitCode === COLLISION_EXIT_CODE && unownedSkillNames.length > 0) {
    const collidingSkill = result.stdout.trim();
    const skillName = unownedSkillNames.includes(collidingSkill)
      ? collidingSkill
      : unownedSkillNames[0];
    const skillDir = path.posix.join(rootDir, skillName);
    throw new Error(
      `Cannot write harness skill '${skillName}': ${skillDir} already exists and is not owned by the AI SDK harness.`,
    );
  }
  if (result.exitCode !== 0) {
    throw new Error(
      `${errorMessage} (exit ${result.exitCode})${result.stderr ? `: ${result.stderr}` : ''}`,
    );
  }
}

function assertUniqueSkillNames(skills: ReadonlyArray<ProjectedSkill>): void {
  const seen = new Set<string>();
  for (const skill of skills) {
    const key = normalizeSkillNameKey(skill.name);
    if (seen.has(key)) {
      throw new Error(`Duplicate skill name: ${skill.name}`);
    }
    seen.add(key);
  }
}

function isSafeManifestSkillName(name: string): boolean {
  SAFE_MANIFEST_SKILL_NAME.lastIndex = 0;
  const matches = SAFE_MANIFEST_SKILL_NAME.test(name);
  SAFE_MANIFEST_SKILL_NAME.lastIndex = 0;
  return matches && name !== '.' && name !== '..' && !name.includes('/');
}

function validateSkillName({
  name,
  pattern,
  message,
}: {
  name: string;
  pattern: RegExp;
  message?: (input: { name: string }) => string;
}): string {
  pattern.lastIndex = 0;
  const matches = pattern.test(name);
  pattern.lastIndex = 0;
  if (!matches || name === '.' || name === '..') {
    throw new Error(message?.({ name }) ?? `Invalid skill name: ${name}`);
  }
  return name;
}

function normalizeSkillFilePath({
  skillName,
  filePath,
  mode,
  message,
}: {
  skillName?: string;
  filePath: string;
  mode: SkillFilePathMode;
  message?: (input: { skillName: string; filePath: string }) => string;
}): string {
  const normalized =
    mode === 'strip-leading-slashes'
      ? filePath.replace(/^\/+/, '')
      : path.posix.normalize(filePath);
  const invalid =
    normalized === '' ||
    (mode === 'relative' && normalized === '.') ||
    normalized.startsWith('../') ||
    normalized.includes('/../') ||
    normalized.endsWith('/..') ||
    (mode === 'relative' && path.posix.isAbsolute(normalized));

  if (invalid) {
    throw new Error(
      message?.({ skillName: skillName ?? '', filePath }) ??
        `Invalid skill file path for ${skillName}: ${filePath}`,
    );
  }
  return normalized;
}

function renderSkillFile({
  skill,
  trailingNewline,
}: {
  skill: HarnessV1Skill;
  trailingNewline: boolean;
}): string {
  // Keep descriptions as data: line breaks must not introduce frontmatter keys.
  const content = `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${skill.content}`;
  return trailingNewline ? `${content}\n` : content;
}

function resolveSkillsRootDir({
  homePath,
  skillsDir,
}: {
  homePath: string;
  skillsDir: string;
}): string {
  if (typeof homePath !== 'string' || homePath.trim().length === 0) {
    throw new Error('Invalid homePath: expected a non-empty string.');
  }
  if (!path.posix.isAbsolute(homePath)) {
    throw new Error(
      `Invalid homePath ${JSON.stringify(homePath)}: expected an absolute POSIX path.`,
    );
  }
  if (typeof skillsDir !== 'string' || skillsDir.trim().length === 0) {
    throw new Error(
      `Invalid skillsDir ${JSON.stringify(skillsDir)}: expected a relative POSIX path without traversal.`,
    );
  }
  const containsTraversal = skillsDir
    .split(/[\\/]/)
    .some(segment => segment === '..');
  const normalizedSkillsDir = path.posix.normalize(skillsDir.trim());
  const normalizedNoTrailingSlash = normalizedSkillsDir.replace(/\/+$/, '');
  if (
    skillsDir.includes('\\') ||
    path.posix.isAbsolute(skillsDir) ||
    path.win32.isAbsolute(skillsDir) ||
    containsTraversal ||
    normalizedNoTrailingSlash === '' ||
    normalizedNoTrailingSlash === '.' ||
    normalizedSkillsDir.startsWith('../') ||
    normalizedSkillsDir.includes('/../') ||
    normalizedSkillsDir.endsWith('/..')
  ) {
    throw new Error(
      `Invalid skillsDir ${JSON.stringify(skillsDir)}: expected a relative POSIX path without traversal.`,
    );
  }
  const rootDir = path.posix.join(homePath, normalizedNoTrailingSlash);
  const relative = path.posix.relative(homePath, rootDir);
  if (
    relative === '' ||
    relative.startsWith('..') ||
    path.posix.isAbsolute(relative)
  ) {
    throw new Error(
      `Invalid skillsDir ${JSON.stringify(skillsDir)}: must be a subpath within homePath ${JSON.stringify(homePath)}.`,
    );
  }
  return rootDir;
}
