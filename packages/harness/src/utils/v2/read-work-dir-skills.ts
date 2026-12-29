import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import type {
  HarnessV2Skill,
  HarnessV2SkillFile,
} from '../../v2/harness-v2-turn-settings';
import { normalizeSkillNameKey } from './merge-skills';
import {
  decodeBase64Utf8,
  normalizeRelativeWorkDirPath,
  shellQuote,
  WORK_DIR_SHELL_PRELUDE,
} from './work-dir-path';

const DEFAULT_MAX_FILE_BYTES = 256 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_FILES = 200;
const DEFAULT_MAX_DEPTH = 8;

/*
 * Batched shell script used to walk skill directories, resolve symlinks,
 * enforce `workDir` confinement, and read `SKILL.md` (plus optional reference
 * files) in a single sandbox round-trip. This exists because
 * `Experimental_SandboxSession` does not yet support batch-reading files (nor
 * symlink-target inspection) natively, and issuing sequential per-file calls
 * over a remote sandbox is prohibitively slow.
 *
 * TODO: Migrate to native batch file reading once `Experimental_SandboxSession`
 * supports it.
 */
function buildReadSkillsScript(options: {
  maxFileBytes: number;
  maxTotalBytes: number;
  maxFiles: number;
  maxDepth: number;
}): string {
  return `${WORK_DIR_SHELL_PRELUDE}
MAX_FILE_BYTES=${options.maxFileBytes}
MAX_TOTAL_BYTES=${options.maxTotalBytes}
MAX_FILES=${options.maxFiles}
MAX_DEPTH=${options.maxDepth}
TOTAL_BYTES=0
TOTAL_FILES=0
NL='
'
include_refs=$1
shift

walk_refs() {
  walk_dir=$1
  walk_prefix=$2
  walk_skill_dir=$3
  walk_folder=$4
  walk_depth=$5
  if [ "$walk_depth" -ge "$MAX_DEPTH" ]; then
    return 0
  fi
  for item in "$walk_dir"/*; do
    if [ "$TOTAL_FILES" -ge "$MAX_FILES" ] || [ "$TOTAL_BYTES" -ge "$MAX_TOTAL_BYTES" ]; then
      return 0
    fi
    [ -e "$item" ] || continue
    item_name=\${item##*/}
    [ "$item_name" != "node_modules" ] || continue
    if [ -z "$walk_prefix" ] && [ "$item_name" = "SKILL.md" ]; then
      continue
    fi
    if [ -z "$walk_prefix" ]; then
      rel_item="$item_name"
    else
      rel_item="$walk_prefix/$item_name"
    fi
    resolve_canon "$item" || continue
    item_canon=$resolved_canon
    is_confined "$item_canon" || continue
    if [ -d "$item_canon" ]; then
      case "$VISITED_DIRS" in
        *"\${NL}\${item_canon}\${NL}"*) continue ;;
      esac
      VISITED_DIRS="\${VISITED_DIRS}\${item_canon}\${NL}"
      walk_refs "$item_canon" "$rel_item" "$walk_skill_dir" "$walk_folder" "$((walk_depth + 1))"
    elif [ -f "$item_canon" ]; then
      remaining=$((MAX_TOTAL_BYTES - TOTAL_BYTES))
      if [ "$remaining" -le 0 ]; then
        return 0
      fi
      file_limit=$MAX_FILE_BYTES
      if [ "$remaining" -lt "$file_limit" ]; then
        file_limit=$remaining
      fi
      raw_len=$(file_byte_size_bounded "$item_canon" "$file_limit") || continue
      if [ "$raw_len" -gt "$file_limit" ]; then
        continue
      fi
      encoded=$(encode_b64_file_bounded "$item_canon" "$file_limit") || continue
      TOTAL_BYTES=$((TOTAL_BYTES + raw_len))
      TOTAL_FILES=$((TOTAL_FILES + 1))
      printf 'F\\t%s\\t%s\\t%s\\t%s\\n' \\
        "$(encode_b64_str "$walk_skill_dir")" \\
        "$(encode_b64_str "$walk_folder")" \\
        "$(encode_b64_str "$rel_item")" \\
        "$encoded"
    fi
  done
}

for dir in "$@"; do
  if [ "$TOTAL_FILES" -ge "$MAX_FILES" ] || [ "$TOTAL_BYTES" -ge "$MAX_TOTAL_BYTES" ]; then
    break
  fi
  [ -d "$dir" ] || continue
  resolve_canon "$dir" || continue
  dir_canon=$resolved_canon
  is_confined "$dir_canon" || continue
  for entry in "$dir_canon"/*; do
    if [ "$TOTAL_FILES" -ge "$MAX_FILES" ] || [ "$TOTAL_BYTES" -ge "$MAX_TOTAL_BYTES" ]; then
      break
    fi
    [ -e "$entry" ] || continue
    folder=\${entry##*/}
    [ "$folder" != "node_modules" ] || continue
    resolve_canon "$entry" || continue
    skill_canon=$resolved_canon
    is_confined "$skill_canon" || continue
    [ -d "$skill_canon" ] || continue
    skill_md="$skill_canon/SKILL.md"
    [ -f "$skill_md" ] || continue
    resolve_canon "$skill_md" || continue
    skill_md_canon=$resolved_canon
    is_confined "$skill_md_canon" || continue
    remaining=$((MAX_TOTAL_BYTES - TOTAL_BYTES))
    if [ "$remaining" -le 0 ]; then
      break
    fi
    file_limit=$MAX_FILE_BYTES
    if [ "$remaining" -lt "$file_limit" ]; then
      file_limit=$remaining
    fi
    raw_len=$(file_byte_size_bounded "$skill_md_canon" "$file_limit") || continue
    if [ "$raw_len" -gt "$file_limit" ]; then
      continue
    fi
    encoded=$(encode_b64_file_bounded "$skill_md_canon" "$file_limit") || continue
    TOTAL_BYTES=$((TOTAL_BYTES + raw_len))
    TOTAL_FILES=$((TOTAL_FILES + 1))
    printf 'S\\t%s\\t%s\\t%s\\n' \\
      "$(encode_b64_str "$dir")" \\
      "$(encode_b64_str "$folder")" \\
      "$encoded"
    if [ "$include_refs" = "1" ]; then
      VISITED_DIRS="\${NL}\${skill_canon}\${NL}"
      walk_refs "$skill_canon" "" "$dir" "$folder" 0
    fi
  done
done
`;
}

/**
 * Reads skills from direct subdirectories (`<directoryPath>/<skillName>/SKILL.md`)
 * inside the sandbox session's `workDir` in a single batched sandbox command.
 *
 * Every entry in `directoryPaths` must be a relative POSIX path inside
 * `workDir`. Symlinks are followed and any directory, `SKILL.md`, or
 * supporting reference file whose canonical target resolves outside `workDir`
 * is skipped.
 *
 * No skill with the same `name` is returned in more than one list within the
 * returned record. When multiple directories in `directoryPaths` contain a
 * valid skill with the same `name`, the directory passed earlier in
 * `directoryPaths` wins.
 *
 * Supporting reference files inside each skill directory are only read when
 * `includeReferenceFiles` is `true` (default `false`).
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
   * Whether to also read supporting reference files inside each skill
   * directory into `skill.files`. Defaults to `false`.
   */
  includeReferenceFiles?: boolean;

  /**
   * Maximum bytes to read per skill or reference file. Defaults to 256 KiB.
   */
  maxFileBytes?: number;

  /**
   * Maximum total bytes to read across all discovered skill files. Defaults to 4 MiB.
   */
  maxTotalBytes?: number;

  /**
   * Maximum number of files (`SKILL.md` + reference files) to read. Defaults to 200.
   */
  maxFiles?: number;

  /**
   * Maximum subdirectory recursion depth for reference files. Defaults to 8.
   */
  maxDepth?: number;

  /**
   * Optional abort signal for sandbox operations.
   */
  abortSignal?: AbortSignal;
}): Promise<Record<string, HarnessV2Skill[]>> {
  const {
    sandboxSession,
    directoryPaths,
    includeReferenceFiles = false,
    maxFileBytes = DEFAULT_MAX_FILE_BYTES,
    maxTotalBytes = DEFAULT_MAX_TOTAL_BYTES,
    maxFiles = DEFAULT_MAX_FILES,
    maxDepth = DEFAULT_MAX_DEPTH,
    abortSignal,
  } = options;
  const safeMaxFileBytes = Math.max(0, Math.floor(maxFileBytes));
  const safeMaxTotalBytes = Math.max(0, Math.floor(maxTotalBytes));
  const safeMaxFiles = Math.max(0, Math.floor(maxFiles));
  const safeMaxDepth = Math.max(0, Math.floor(maxDepth));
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
  const script = buildReadSkillsScript({
    maxFileBytes: safeMaxFileBytes,
    maxTotalBytes: safeMaxTotalBytes,
    maxFiles: safeMaxFiles,
    maxDepth: safeMaxDepth,
  });
  const args = [
    shellQuote({ value: includeReferenceFiles ? '1' : '0' }),
    ...normalizedDirectories.map(directoryPath =>
      shellQuote({ value: directoryPath }),
    ),
  ].join(' ');
  const maxOutputLength = Math.ceil(safeMaxTotalBytes / 3) * 4 + 128 * 1024;
  const result = await sandboxSession.run({
    command: `sh -c ${shellQuote({ value: script })} -- ${args}`,
    maxOutputLength,
    abortSignal,
  });
  if (result.exitCode !== 0 || result.stdout.length === 0) {
    return {};
  }

  type RawSkillEntry = {
    readonly dir: string;
    readonly folder: string;
    readonly source: string;
    readonly files: HarnessV2SkillFile[];
  };
  const rawSkills = new Map<string, RawSkillEntry>();

  for (const line of result.stdout.split('\n')) {
    if (line.length === 0) continue;
    const parts = line.split('\t');
    const kind = parts[0];
    try {
      if (kind === 'S' && parts.length === 4) {
        const dir = decodeBase64Utf8({ value: parts[1] });
        const folder = decodeBase64Utf8({ value: parts[2] });
        const source = decodeBase64Utf8({ value: parts[3] });
        rawSkills.set(`${dir}\0${folder}`, { dir, folder, source, files: [] });
      } else if (kind === 'F' && parts.length === 5) {
        const dir = decodeBase64Utf8({ value: parts[1] });
        const folder = decodeBase64Utf8({ value: parts[2] });
        const entry = rawSkills.get(`${dir}\0${folder}`);
        if (entry != null) {
          entry.files.push({
            path: decodeBase64Utf8({ value: parts[3] }),
            content: decodeBase64Utf8({ value: parts[4] }),
          });
        }
      }
    } catch {
      continue;
    }
  }

  const directoryOrder = new Map<string, number>();
  for (const directoryPath of normalizedDirectories) {
    if (!directoryOrder.has(directoryPath)) {
      directoryOrder.set(directoryPath, directoryOrder.size);
    }
  }

  const skillsByDirectory: Record<string, HarnessV2Skill[]> = {};
  const seenSkillNames = new Set<string>();
  const sortedEntries = [...rawSkills.values()].sort(
    (a, b) =>
      (directoryOrder.get(a.dir) ?? 0) - (directoryOrder.get(b.dir) ?? 0) ||
      a.folder.localeCompare(b.folder),
  );
  for (const entry of sortedEntries) {
    const parsed = parseSkillMarkdown({
      source: entry.source,
      folderName: entry.folder,
    });
    if (parsed == null) {
      continue;
    }
    const skillNameKey = normalizeSkillNameKey(parsed.name);
    if (seenSkillNames.has(skillNameKey)) {
      continue;
    }
    seenSkillNames.add(skillNameKey);
    const sortedFiles = [...entry.files].sort((a, b) =>
      a.path.localeCompare(b.path),
    );
    const skill: HarnessV2Skill = {
      name: parsed.name,
      description: parsed.description,
      content: parsed.content,
      ...(sortedFiles.length > 0 && { files: sortedFiles }),
    };
    skillsByDirectory[entry.dir] ??= [];
    skillsByDirectory[entry.dir].push(skill);
  }

  return skillsByDirectory;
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
  if (
    declaredName &&
    declaredName.normalize('NFC') !== options.folderName.normalize('NFC')
  ) {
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
