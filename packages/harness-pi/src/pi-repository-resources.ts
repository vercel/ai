import {
  createSyntheticSourceInfo,
  parseFrontmatter,
  type ResourceDiagnostic,
  type Skill,
  type SkillFrontmatter,
} from '@earendil-works/pi-coding-agent';
import {
  resolveSandboxDefaultWorkingDirectory,
  shellQuote,
} from '@ai-sdk/harness/utils';
import type { Experimental_SandboxWorkspace } from '@ai-sdk/provider-utils';
import path from 'node:path';
import { createPiPathMapper } from './pi-paths';
import {
  PiSandboxPathResolutionError,
  resolvePiSandboxPathOrParent,
  resolvePiSandboxPaths,
} from './pi-remote-ops';

const LIST_DIRECTORY_MARKER = '__PI_LIST_DIR__';
const LIST_DIRECTORY_NOT_FOUND_EXIT = 44;

type SandboxDirectoryEntry = {
  readonly name: string;
  readonly type: 'file' | 'directory' | 'symlink' | 'other';
};

async function listSandboxDirectory({
  sandbox,
  directory,
  abortSignal,
}: {
  sandbox: Experimental_SandboxWorkspace;
  directory: string;
  abortSignal?: AbortSignal;
}): Promise<SandboxDirectoryEntry[] | null> {
  const result = await sandbox.run({
    command: [
      `pi_list_dir_marker=${shellQuote(LIST_DIRECTORY_MARKER)}`,
      `dir=${shellQuote(directory)}`,
      `if [ ! -d "$dir" ]; then exit ${LIST_DIRECTORY_NOT_FOUND_EXIT}; fi`,
      'shopt -s dotglob nullglob',
      'for entry in "$dir"/*; do',
      '  name=${entry##*/}',
      '  if [ "$name" = "." ] || [ "$name" = ".." ]; then continue; fi',
      '  if [ -L "$entry" ]; then type=symlink',
      '  elif [ -d "$entry" ]; then type=directory',
      '  elif [ -f "$entry" ]; then type=file',
      '  else type=other; fi',
      '  printf \'%s\\t%s\\0\' "$type" "$name"',
      'done',
    ].join('\n'),
    ...(abortSignal ? { abortSignal } : {}),
  });
  if (result.exitCode === LIST_DIRECTORY_NOT_FOUND_EXIT) {
    return null;
  }
  if (result.exitCode !== 0) {
    throw new Error(
      result.stderr.trim() || `Failed to list sandbox directory: ${directory}`,
    );
  }
  if (!result.stdout) {
    return [];
  }
  const entries: SandboxDirectoryEntry[] = [];
  for (const record of result.stdout.split('\0')) {
    if (!record) continue;
    const tabIndex = record.indexOf('\t');
    if (tabIndex === -1) continue;
    const rawType = record.slice(0, tabIndex);
    const name = record.slice(tabIndex + 1);
    if (!name) continue;
    const type: SandboxDirectoryEntry['type'] =
      rawType === 'file' || rawType === 'directory' || rawType === 'symlink'
        ? rawType
        : 'other';
    entries.push({ name, type });
  }
  return entries;
}

export async function loadPiRepositoryResources({
  sandbox,
  workDir,
  deniedRoots = [],
  abortSignal,
}: {
  sandbox: Experimental_SandboxWorkspace;
  workDir: string;
  deniedRoots?: ReadonlyArray<string>;
  abortSignal?: AbortSignal;
}): Promise<{
  agentsFiles: Array<{ path: string; content: string }>;
  skills: Skill[];
  diagnostics: ResourceDiagnostic[];
}> {
  abortSignal?.throwIfAborted();
  const effectiveWorkDir = path.posix.isAbsolute(workDir)
    ? workDir
    : path.posix.resolve(
        await resolveSandboxDefaultWorkingDirectory({ sandbox, abortSignal }),
        workDir,
      );
  let canonicalWorkDir: string;
  let canonicalDeniedRoots: string[];
  try {
    canonicalWorkDir = await resolvePiSandboxPathOrParent({
      sandbox,
      remotePath: effectiveWorkDir,
      inputPath: workDir,
      abortSignal,
    });
    canonicalDeniedRoots = await Promise.all(
      deniedRoots.map(deniedRoot =>
        resolvePiSandboxPathOrParent({
          sandbox,
          remotePath: path.posix.normalize(deniedRoot),
          inputPath: deniedRoot,
          abortSignal,
        }),
      ),
    );
  } catch (error) {
    if (error instanceof PiSandboxPathResolutionError) {
      return { agentsFiles: [], skills: [], diagnostics: [] };
    }
    throw error;
  }
  const normalizedDeniedRoots = [
    ...new Set([
      ...deniedRoots.map(deniedRoot => path.posix.normalize(deniedRoot)),
      ...canonicalDeniedRoots,
    ]),
  ];
  const paths = createPiPathMapper({
    sandboxWorkDir: effectiveWorkDir,
    readableRoots: [{ sandboxDir: canonicalWorkDir }],
    deniedRoots: normalizedDeniedRoots,
  });

  async function resolveAllowedResourcePath(
    inputPath: string,
  ): Promise<string | null> {
    let remotePath: string;
    try {
      remotePath = paths.toReadableSandboxPath(inputPath);
    } catch {
      return null;
    }

    let resolved: Awaited<ReturnType<typeof resolvePiSandboxPaths>>;
    try {
      resolved = await resolvePiSandboxPaths({
        sandbox,
        targets: [
          { remotePath, inputPath, mustExist: false },
          ...normalizedDeniedRoots.map(deniedRoot => ({
            remotePath: deniedRoot,
            inputPath: deniedRoot,
            mustExist: false,
          })),
        ],
        ...(normalizedDeniedRoots.length > 0
          ? {
              deniedTargetIndices: normalizedDeniedRoots.map(
                (_, index) => index + 1,
              ),
            }
          : {}),
        abortSignal,
      });
    } catch (error) {
      if (error instanceof PiSandboxPathResolutionError) return null;
      throw error;
    }

    const [canonicalPath, ...resolvedDeniedRoots] = resolved.resolvedPaths;
    const allDeniedRoots = [
      ...new Set([...normalizedDeniedRoots, ...resolvedDeniedRoots]),
    ];
    if (resolved.isDenied) {
      return null;
    }
    const checkedPaths = createPiPathMapper({
      sandboxWorkDir: effectiveWorkDir,
      readableRoots: [{ sandboxDir: canonicalWorkDir }],
      deniedRoots: allDeniedRoots,
    });

    try {
      return checkedPaths.assertReadableSandboxPath(canonicalPath);
    } catch {
      return null;
    }
  }

  const agentsPath = path.posix.join(effectiveWorkDir, 'AGENTS.md');
  const resolvedAgentsPath = await resolveAllowedResourcePath(agentsPath);
  const instructions =
    resolvedAgentsPath == null
      ? null
      : await sandbox.readTextFile({
          path: resolvedAgentsPath,
          abortSignal,
        });
  const skills = new Map<string, Skill>();
  const diagnostics: ResourceDiagnostic[] = [];

  async function loadSkillsDirectory(directory: string): Promise<void> {
    abortSignal?.throwIfAborted();
    const resolvedDirectory = await resolveAllowedResourcePath(directory);
    if (resolvedDirectory == null) return;
    const entries = await listSandboxDirectory({
      sandbox,
      directory: resolvedDirectory,
      abortSignal,
    });
    abortSignal?.throwIfAborted();
    if (entries == null) return;

    if (
      entries.some(entry => entry.name === 'SKILL.md' && entry.type === 'file')
    ) {
      const filePath = path.posix.join(directory, 'SKILL.md');
      const resolvedFilePath = await resolveAllowedResourcePath(filePath);
      if (resolvedFilePath == null) return;
      const content = await sandbox.readTextFile({
        path: resolvedFilePath,
        abortSignal,
      });
      abortSignal?.throwIfAborted();
      if (content == null) return;

      let frontmatter: SkillFrontmatter;
      try {
        ({ frontmatter } = parseFrontmatter<SkillFrontmatter>(content));
      } catch (error) {
        diagnostics.push({
          type: 'warning',
          message: error instanceof Error ? error.message : String(error),
          path: filePath,
        });
        return;
      }

      const description = frontmatter.description;
      if (typeof description !== 'string' || description.trim() === '') {
        diagnostics.push({
          type: 'warning',
          message: 'description is required',
          path: filePath,
        });
        return;
      }

      const name =
        (typeof frontmatter.name === 'string' && frontmatter.name) ||
        path.posix.basename(directory);
      const existing = skills.get(name);
      if (existing != null) {
        diagnostics.push({
          type: 'collision',
          message: `name "${name}" collision`,
          path: filePath,
          collision: {
            resourceType: 'skill',
            name,
            winnerPath: existing.filePath,
            loserPath: filePath,
          },
        });
        return;
      }

      skills.set(name, {
        name,
        description,
        filePath,
        baseDir: directory,
        sourceInfo: createSyntheticSourceInfo(filePath, {
          source: 'local',
          scope: 'project',
          baseDir: directory,
        }),
        disableModelInvocation:
          frontmatter['disable-model-invocation'] === true,
      });
      return;
    }

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (
        entry.type === 'directory' &&
        !entry.name.startsWith('.') &&
        entry.name !== 'node_modules'
      ) {
        await loadSkillsDirectory(path.posix.join(directory, entry.name));
      }
    }
  }

  await loadSkillsDirectory(
    path.posix.join(effectiveWorkDir, '.agents', 'skills'),
  );
  return {
    agentsFiles: instructions
      ? [{ path: agentsPath, content: instructions }]
      : [],
    skills: [...skills.values()],
    diagnostics,
  };
}
