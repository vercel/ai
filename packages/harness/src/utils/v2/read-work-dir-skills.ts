import { posix } from 'node:path';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import type {
  HarnessV2Skill,
  HarnessV2SkillFile,
} from '../../v2/harness-v2-turn-settings';
import {
  normalizeRelativeWorkDirPath,
  resolveCanonicalWorkDir,
  resolveConfinedWorkDirPath,
} from './work-dir-path';

/**
 * Reads skills from direct subdirectories (`<directoryPath>/<skillName>/SKILL.md`)
 * inside the sandbox session's `workDir`.
 *
 * Every entry in `directoryPaths` must be a relative POSIX path inside
 * `workDir`. Symlinks are followed and any directory, `SKILL.md`, or
 * supporting reference file whose canonical target resolves outside `workDir`
 * is skipped.
 */
export async function readWorkDirSkills(options: {
  /**
   * Sandbox session whose default working directory is the session `workDir`.
   */
  sandboxSession: SandboxSession;

  /**
   * Relative POSIX directory paths within `workDir` to scan (e.g.
   * `['.agents/skills']`).
   */
  directoryPaths: readonly string[];

  /**
   * Optional abort signal for sandbox operations.
   */
  abortSignal?: AbortSignal;
}): Promise<Record<string, HarnessV2Skill[]>> {
  const { sandboxSession, directoryPaths, abortSignal } = options;
  const normalizedDirectories = directoryPaths.map(directoryPath =>
    normalizeRelativeWorkDirPath({
      relativePath: directoryPath,
      optionName: 'readWorkDirSkills',
    }),
  );
  if (normalizedDirectories.length === 0) {
    return {};
  }

  abortSignal?.throwIfAborted();
  const canonicalWorkDir = await resolveCanonicalWorkDir({
    sandboxSession,
    abortSignal,
  });
  if (canonicalWorkDir == null) {
    return {};
  }

  const skillsByDirectory: Record<string, HarnessV2Skill[]> = {};
  for (const directoryPath of normalizedDirectories) {
    abortSignal?.throwIfAborted();
    const canonicalDir = await resolveConfinedWorkDirPath({
      sandboxSession,
      canonicalWorkDir,
      relativePath: directoryPath,
      abortSignal,
    });
    if (canonicalDir == null) {
      continue;
    }
    const dirStat = await sandboxSession.stat({
      path: canonicalDir,
      abortSignal,
    });
    if (dirStat?.type !== 'directory') {
      continue;
    }

    const entries = await sandboxSession.listDirectory({
      path: canonicalDir,
      abortSignal,
    });
    if (entries == null) {
      continue;
    }

    const skills: HarnessV2Skill[] = [];
    const sortedEntries = [...entries].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of sortedEntries) {
      if (
        (entry.type !== 'directory' && entry.type !== 'symlink') ||
        entry.name.startsWith('.') ||
        entry.name === 'node_modules'
      ) {
        continue;
      }

      abortSignal?.throwIfAborted();
      const skillRelativeDir = posix.join(directoryPath, entry.name);
      const canonicalSkillDir = await resolveConfinedWorkDirPath({
        sandboxSession,
        canonicalWorkDir,
        relativePath: skillRelativeDir,
        abortSignal,
      });
      if (canonicalSkillDir == null) {
        continue;
      }
      const skillDirStat = await sandboxSession.stat({
        path: canonicalSkillDir,
        abortSignal,
      });
      if (skillDirStat?.type !== 'directory') {
        continue;
      }

      const skillFileRelativePath = posix.join(skillRelativeDir, 'SKILL.md');
      const canonicalSkillFile = await resolveConfinedWorkDirPath({
        sandboxSession,
        canonicalWorkDir,
        relativePath: skillFileRelativePath,
        abortSignal,
      });
      if (canonicalSkillFile == null) {
        continue;
      }
      const skillFileStat = await sandboxSession.stat({
        path: canonicalSkillFile,
        abortSignal,
      });
      if (skillFileStat?.type !== 'file') {
        continue;
      }

      const rawSkillContent = await sandboxSession.readTextFile({
        path: canonicalSkillFile,
        abortSignal,
      });
      if (rawSkillContent == null) {
        continue;
      }

      const parsed = parseSkillMarkdown({
        source: rawSkillContent,
        folderName: entry.name,
      });
      if (parsed == null) {
        continue;
      }

      const files = await readSkillReferenceFiles({
        sandboxSession,
        canonicalWorkDir,
        skillRelativeDir,
        visitedCanonicalDirs: new Set([canonicalSkillDir]),
        abortSignal,
      });

      skills.push({
        name: parsed.name,
        description: parsed.description,
        content: parsed.content,
        ...(files.length > 0 && { files }),
      });
    }

    if (skills.length > 0) {
      skillsByDirectory[directoryPath] = skills;
    }
  }

  return skillsByDirectory;
}

/**
 * Recursively collects all non-`SKILL.md` supporting files inside a skill
 * directory, following symlinks only when their canonical target stays inside
 * `canonicalWorkDir`.
 */
async function readSkillReferenceFiles(options: {
  /**
   * Sandbox session whose default working directory is `workDir`.
   */
  sandboxSession: SandboxSession;

  /**
   * Canonical absolute path of `workDir`.
   */
  canonicalWorkDir: string;

  /**
   * Relative path of the skill directory within `workDir`.
   */
  skillRelativeDir: string;

  /**
   * Relative subdirectory within the skill directory currently being scanned.
   */
  subDir?: string;

  /**
   * Canonical directories already visited, preventing symlink cycles.
   */
  visitedCanonicalDirs: Set<string>;

  /**
   * Optional abort signal.
   */
  abortSignal?: AbortSignal;
}): Promise<HarnessV2SkillFile[]> {
  const {
    sandboxSession,
    canonicalWorkDir,
    skillRelativeDir,
    subDir = '',
    visitedCanonicalDirs,
    abortSignal,
  } = options;
  const currentRelativeDir = subDir
    ? posix.join(skillRelativeDir, subDir)
    : skillRelativeDir;
  const canonicalCurrentDir = await resolveConfinedWorkDirPath({
    sandboxSession,
    canonicalWorkDir,
    relativePath: currentRelativeDir,
    abortSignal,
  });
  if (canonicalCurrentDir == null) {
    return [];
  }
  const entries = await sandboxSession.listDirectory({
    path: canonicalCurrentDir,
    abortSignal,
  });
  if (entries == null) {
    return [];
  }

  const files: HarnessV2SkillFile[] = [];
  const sortedEntries = [...entries].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of sortedEntries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') {
      continue;
    }
    if (subDir === '' && entry.name === 'SKILL.md') {
      continue;
    }

    abortSignal?.throwIfAborted();
    const relativeWithinSkill = subDir
      ? posix.join(subDir, entry.name)
      : entry.name;
    const relativeWithinWorkDir = posix.join(
      skillRelativeDir,
      relativeWithinSkill,
    );
    const canonicalEntry = await resolveConfinedWorkDirPath({
      sandboxSession,
      canonicalWorkDir,
      relativePath: relativeWithinWorkDir,
      abortSignal,
    });
    if (canonicalEntry == null) {
      continue;
    }
    const stat = await sandboxSession.stat({
      path: canonicalEntry,
      abortSignal,
    });
    if (stat?.type === 'directory') {
      if (visitedCanonicalDirs.has(canonicalEntry)) {
        continue;
      }
      visitedCanonicalDirs.add(canonicalEntry);
      const nested = await readSkillReferenceFiles({
        sandboxSession,
        canonicalWorkDir,
        skillRelativeDir,
        subDir: relativeWithinSkill,
        visitedCanonicalDirs,
        abortSignal,
      });
      files.push(...nested);
      continue;
    }
    if (stat?.type === 'file') {
      const content = await sandboxSession.readTextFile({
        path: canonicalEntry,
        abortSignal,
      });
      if (content != null) {
        files.push({
          path: relativeWithinSkill,
          content,
        });
      }
    }
  }
  return files;
}

/**
 * Parses a `SKILL.md` file's YAML frontmatter and markdown body.
 *
 * Requires a non-empty `description`. `name` defaults to `folderName`; if
 * frontmatter specifies `name` and it differs from `folderName`, returns
 * `undefined` so the skill's directory name and skill name stay aligned.
 */
function parseSkillMarkdown(options: {
  /**
   * Raw text of `SKILL.md`.
   */
  source: string;

  /**
   * Name of the parent directory containing `SKILL.md`.
   */
  folderName: string;
}):
  | {
      readonly name: string;
      readonly description: string;
      readonly content: string;
    }
  | undefined {
  const normalized = options.source.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return undefined;
  }
  const endMarkerIndex = normalized.indexOf('\n---', 4);
  if (endMarkerIndex === -1) {
    return undefined;
  }
  const afterEndMarker = endMarkerIndex + 4;
  if (
    afterEndMarker < normalized.length &&
    normalized[afterEndMarker] !== '\n'
  ) {
    return undefined;
  }

  const frontmatterBlock = normalized.slice(4, endMarkerIndex);
  const body = normalized.slice(afterEndMarker).trim();
  const metadata = parseSimpleFrontmatter({ block: frontmatterBlock });

  const description = metadata.description?.trim();
  if (!description) {
    return undefined;
  }
  const declaredName = metadata.name?.trim();
  if (declaredName && declaredName !== options.folderName) {
    return undefined;
  }

  return {
    name: options.folderName,
    description,
    content: body,
  };
}

/**
 * Parses simple key-value YAML frontmatter lines, supporting quoted scalar
 * values (`"..."` / `'...'`) and block scalars (`|` / `>`).
 */
function parseSimpleFrontmatter(options: {
  /**
   * Frontmatter text between the opening and closing `---` lines.
   */
  block: string;
}): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = options.block.split('\n');
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    index += 1;
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const colonIndex = line.indexOf(':');
    if (colonIndex <= 0) {
      continue;
    }
    const key = line.slice(0, colonIndex).trim();
    const rawValue = line.slice(colonIndex + 1).trim();

    if (
      rawValue === '|' ||
      rawValue === '|-' ||
      rawValue === '>' ||
      rawValue === '>-'
    ) {
      const blockLines: string[] = [];
      let indent: number | undefined;
      while (index < lines.length) {
        const nextLine = lines[index];
        if (nextLine.trim() === '') {
          blockLines.push('');
          index += 1;
          continue;
        }
        const leadingSpaces = nextLine.length - nextLine.trimStart().length;
        if (leadingSpaces === 0) {
          break;
        }
        indent ??= leadingSpaces;
        blockLines.push(nextLine.slice(Math.min(indent, leadingSpaces)));
        index += 1;
      }
      result[key] = (
        rawValue.startsWith('>') ? blockLines.join(' ') : blockLines.join('\n')
      ).trim();
      continue;
    }

    result[key] = unquoteScalar({ value: rawValue });
  }

  return result;
}

/**
 * Removes surrounding matching YAML single or double quotes from a scalar
 * value.
 */
function unquoteScalar(options: {
  /**
   * Raw scalar string from a frontmatter line.
   */
  value: string;
}): string {
  const { value } = options;
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\n/g, '\n')
      .replace(/\\\\/g, '\\');
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}
