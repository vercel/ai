import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { shellQuote } from '@ai-sdk/harness/utils';
import type { Experimental_SandboxSession } from '@ai-sdk/provider-utils';
import {
  createPiPathMapper,
  isDeniedMissingPath,
  isInsidePosixPathFolded,
  relativePosixPathsUnderFolded,
  type PiPathMapper,
} from './pi-paths';

export type PiRemoteFileChangeKind = 'create' | 'modify';

export interface PiRemoteOpsOptions {
  readonly sandbox: Experimental_SandboxSession;
  readonly paths: PiPathMapper;
  readonly env?: Record<string, string>;
  readonly onFileChange?: (
    event: PiRemoteFileChangeKind,
    relativePath: string,
    content: Buffer,
  ) => void;
}

export interface PiRemoteOps {
  readonly paths: PiPathMapper;
  readBuffer(inputPath: string): Promise<Buffer>;
  writeFile(inputPath: string, content: string): Promise<void>;
  editFile(
    inputPath: string,
    oldText: string,
    newText: string,
  ): Promise<string>;
  listDirectory(inputPath?: string, limit?: number): Promise<string[]>;
  findFiles(
    pattern: string,
    inputPath?: string,
    limit?: number,
  ): Promise<string[]>;
  grepFiles(
    pattern: string,
    input: {
      path?: string;
      glob?: string;
      ignoreCase?: boolean;
      literal?: boolean;
      context?: number;
      limit?: number;
    },
  ): Promise<string>;
  access(inputPath: string): Promise<void>;
  exec(
    command: string,
    cwd: string,
    input: {
      onData: (data: Buffer) => void;
      signal?: AbortSignal;
      timeout?: number;
    },
  ): Promise<{ exitCode: number | null }>;
}

interface RunShellInput {
  cwd?: string;
  signal?: AbortSignal;
  onData?: (data: Buffer) => void;
}

interface RunShellResult {
  exitCode: number | null;
  output: Buffer;
  stdout: string;
  stderr: string;
}

function escapeFindPathPattern(input: string): string {
  return [...input]
    .map(character => {
      switch (character) {
        case '\\':
          return '[\\\\]';
        case '*':
          return '[*]';
        case '?':
          return '[?]';
        case '[':
          return '[[]';
        case ']':
          return '[]]';
        default:
          return character;
      }
    })
    .join('');
}

const MAX_GREP_DIAGNOSTIC_BYTES = 8_192;
const REALPATH_FRAME = '__PI_REALPATH_FRAME__';
const DENIED_META_MARKER = '__PI_DENIED_META__';
const DENIED_META_END = '__PI_DENIED_META_END__';
const BASE64_PATH_PATTERN =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export class PiSandboxPathResolutionError extends Error {
  constructor({ message }: { message: string }) {
    super(message);
    this.name = 'PiSandboxPathResolutionError';
  }
}

/*
 * Shell helpers (bash 3.2+ and just-bash compatible):
 * - `pi_check_denied_ef` walks every existing ancestor of a candidate path and
 *   compares it against every existing denied root using `-ef` (kernel dev:ino
 *   identity on POSIX bash), catching case-insensitive, Unicode-normalized or
 *   folded, symlinked, and hard-linked denied files without false positives on
 *   case-sensitive disks.
 * - `pi_existing_depth` / `pi_ancestor_match_mask` find the deepest existing
 *   prefix of a candidate path and check whether each denied root shares that
 *   existing ancestor without already having a distinct existing next segment.
 * - `pi_detect_kernel_identity` runs a single `stat -L` probe on `/` to check
 *   whether the sandbox exposes real dev:ino identity (failing closed in
 *   sandboxes like just-bash where `-ef` is lexical).
 */
const DENIED_CHECK_SHELL_FUNCTIONS = String.raw`
pi_check_denied_ef() {
  local candidate=$1
  shift
  while :; do
    if [ -e "$candidate" ]; then
      for pi_denied in "$@"; do
        if [ -e "$pi_denied" ] && [ "$candidate" -ef "$pi_denied" ]; then
          return 0
        fi
      done
    fi
    [ "$candidate" != / ] || break
    candidate=${'$'}{candidate%/*}
    [ -n "$candidate" ] || candidate=/
  done
  return 1
}
pi_existing_depth() {
  local rest=${'$'}{1#/}
  local prefix=
  local seg
  pi_depth=0
  pi_existing_prefix=/
  while [ -n "$rest" ]; do
    case "$rest" in
      */*) seg=${'$'}{rest%%/*}; rest=${'$'}{rest#*/} ;;
      *) seg=$rest; rest= ;;
    esac
    prefix="$prefix/$seg"
    if [ -e "$prefix" ]; then
      pi_depth=$((pi_depth + 1))
      pi_existing_prefix=$prefix
    else
      break
    fi
  done
}
pi_prefix_at_depth() {
  local rest=${'$'}{1#/}
  local target_depth=$2
  local d=0
  local seg
  pi_prefix=
  while [ "$d" -lt "$target_depth" ] && [ -n "$rest" ]; do
    case "$rest" in
      */*) seg=${'$'}{rest%%/*}; rest=${'$'}{rest#*/} ;;
      *) seg=$rest; rest= ;;
    esac
    pi_prefix="$pi_prefix/$seg"
    d=$((d + 1))
  done
  if [ "$d" -lt "$target_depth" ]; then pi_prefix=; return 1; fi
  [ -n "$pi_prefix" ] || pi_prefix=/
  return 0
}
pi_ancestor_match_mask() {
  local cand_prefix=$1
  local cand_depth=$2
  shift 2
  pi_mask=
  for pi_denied in "$@"; do
    if pi_prefix_at_depth "$pi_denied" "$cand_depth" && [ -e "$pi_prefix" ] && [ "$cand_prefix" -ef "$pi_prefix" ]; then
      if pi_prefix_at_depth "$pi_denied" $((cand_depth + 1)) && [ -e "$pi_prefix" ]; then
        pi_mask="${'$'}{pi_mask}0"
      else
        pi_mask="${'$'}{pi_mask}1"
      fi
    else
      pi_mask="${'$'}{pi_mask}0"
    fi
  done
}
pi_detect_kernel_identity() {
  pi_has_kernel_identity=0
  local pi_stat_probe
  if pi_stat_probe=$(stat -L -c '%d:%i' / 2>/dev/null) || pi_stat_probe=$(stat -L -f '%d:%i' / 2>/dev/null); then
    case "$pi_stat_probe" in
      *[!0-9:]*|*:*:*|''|:|*:|*:0) ;;
      *:*) pi_has_kernel_identity=1 ;;
    esac
  fi
}
`;

function realpathShellLines(targetVariable: string): string[] {
  return [
    'set -o pipefail',
    `realpath_marker=${shellQuote(REALPATH_FRAME)}`,
    `realpath_framed=$(realpath "$${targetVariable}" 2>/dev/null; realpath_status=$?; printf '%s' "$realpath_marker"; exit "$realpath_status")`,
    'realpath_status=$?',
    'if [ "$realpath_status" -ne 0 ]; then echo "__PI_REALPATH_FAILED__"; exit 3; fi',
    'resolved=${realpath_framed%$realpath_marker}',
    "resolved=${resolved%$'\\n'}",
  ];
}

function framePathShell(pathExpression: string): string {
  return `if ! printf '%s' ${pathExpression} | base64 | tr -d '\\r\\n'; then exit 4; fi; printf '%s' "$realpath_marker"`;
}

function resolveTargetOrParentShellLines(): string[] {
  return [
    'if [ -e "$target" ] || [ -L "$target" ]; then',
    ...realpathShellLines('target'),
    'else',
    'dir=${target%/*}',
    'base=${target##*/}',
    '[ -n "$dir" ] || dir=/',
    'missing="$base"',
    'while [ ! -e "$dir" ] && [ ! -L "$dir" ]; do parent=${dir%/*}; [ -n "$parent" ] || parent=/; if [ "$parent" = "$dir" ]; then echo "__PI_REALPATH_NOT_FOUND__"; exit 2; fi; missing=${dir##*/}/$missing; dir=$parent; done',
    ...realpathShellLines('dir'),
    'resolved="${resolved%/}/$missing"',
    'fi',
  ];
}

function parseFramedPath(output: string): string | undefined {
  if (!output.endsWith(REALPATH_FRAME)) return undefined;

  const encodedPath = output.slice(0, -REALPATH_FRAME.length);
  if (!encodedPath || !BASE64_PATH_PATTERN.test(encodedPath)) {
    return undefined;
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Buffer.from(encodedPath, 'base64'),
    );
  } catch {
    return undefined;
  }
}

interface PiDeniedCheckResult {
  readonly efDenied: boolean;
  readonly targetExists: boolean;
  readonly hasKernelIdentity: boolean;
  readonly rawExistingDepth: number;
  readonly resolvedExistingDepth: number;
  readonly rawMatchingDeniedRoots: ReadonlyArray<string>;
  readonly resolvedMatchingDeniedRoots: ReadonlyArray<string>;
}

function isDeniedBySandboxCheck({
  deniedCheck,
  allDeniedRoots,
  rawCandidate,
  resolvedCandidate,
}: {
  deniedCheck: PiDeniedCheckResult;
  allDeniedRoots: ReadonlyArray<string>;
  rawCandidate: string;
  resolvedCandidate: string;
}): boolean {
  if (deniedCheck.efDenied) return true;
  if (!deniedCheck.hasKernelIdentity) {
    return allDeniedRoots.some(
      root =>
        isInsidePosixPathFolded(root, rawCandidate) ||
        isInsidePosixPathFolded(root, resolvedCandidate),
    );
  }
  return (
    isDeniedMissingPath({
      deniedRoots: deniedCheck.rawMatchingDeniedRoots,
      candidate: rawCandidate,
      existingDepth: deniedCheck.rawExistingDepth,
    }) ||
    isDeniedMissingPath({
      deniedRoots: deniedCheck.resolvedMatchingDeniedRoots,
      candidate: resolvedCandidate,
      existingDepth: deniedCheck.resolvedExistingDepth,
    })
  );
}

function filterGrepStdoutByDeniedRoots({
  stdout,
  sandboxWorkDir,
  deniedRoots,
}: {
  stdout: string;
  sandboxWorkDir: string;
  deniedRoots: ReadonlyArray<string>;
}): string {
  if (!stdout || deniedRoots.length === 0) return stdout;
  const kept: string[] = [];
  for (const line of stdout.split('\n')) {
    if (line === '--') {
      if (kept.length > 0 && kept.at(-1) !== '--') kept.push(line);
      continue;
    }
    const match = /^(.*?)[:-]\d+[:-]/.exec(line);
    if (match != null) {
      const displayPath = match[1];
      const absolutePath = path.posix.isAbsolute(displayPath)
        ? displayPath
        : path.posix.join(sandboxWorkDir, displayPath);
      if (
        deniedRoots.some(root => isInsidePosixPathFolded(root, absolutePath))
      ) {
        continue;
      }
    }
    kept.push(line);
  }
  while (kept.at(-1) === '--') kept.pop();
  return kept.join('\n');
}

function parseDeniedMetaLine(
  section: string,
  checkedDeniedRoots: ReadonlyArray<string>,
): PiDeniedCheckResult | undefined {
  const trimmed = section.endsWith('\n') ? section.slice(0, -1) : section;
  const parts = trimmed.split(' ');
  if (
    parts.length !== 9 ||
    parts[0] !== DENIED_META_MARKER ||
    parts[8] !== DENIED_META_END ||
    (parts[1] !== '0' && parts[1] !== '1') ||
    (parts[2] !== '0' && parts[2] !== '1') ||
    (parts[3] !== '0' && parts[3] !== '1') ||
    !/^\d+$/.test(parts[4]) ||
    !/^\d+$/.test(parts[5]) ||
    parts[6].length !== checkedDeniedRoots.length ||
    parts[7].length !== checkedDeniedRoots.length ||
    !/^[01]+$/.test(parts[6]) ||
    !/^[01]+$/.test(parts[7])
  ) {
    return undefined;
  }
  return {
    efDenied: parts[1] === '1',
    targetExists: parts[2] === '1',
    hasKernelIdentity: parts[3] === '1',
    rawExistingDepth: Number(parts[4]),
    resolvedExistingDepth: Number(parts[5]),
    rawMatchingDeniedRoots: checkedDeniedRoots.filter(
      (_, index) => parts[6][index] === '1',
    ),
    resolvedMatchingDeniedRoots: checkedDeniedRoots.filter(
      (_, index) => parts[7][index] === '1',
    ),
  };
}

function expandUnicodeNormalizationVariants(
  patterns: ReadonlyArray<string>,
): string[] {
  return [
    ...new Set(
      patterns.flatMap(pattern => [
        pattern,
        pattern.normalize('NFC'),
        pattern.normalize('NFD'),
      ]),
    ),
  ];
}

function buildFindPruneSetup({
  searchRoot,
  relativeDeniedRoots,
  foldedRelativeDeniedRoots,
  samefileDeniedRoots,
}: {
  searchRoot: string;
  relativeDeniedRoots: ReadonlyArray<string>;
  foldedRelativeDeniedRoots: ReadonlyArray<string>;
  samefileDeniedRoots: ReadonlyArray<string>;
}): string[] {
  if (
    relativeDeniedRoots.length === 0 &&
    foldedRelativeDeniedRoots.length === 0 &&
    samefileDeniedRoots.length === 0
  ) {
    return [];
  }
  const prefix = searchRoot.endsWith('/') ? searchRoot : `${searchRoot}/`;
  const exactPatterns = relativeDeniedRoots.map(root =>
    escapeFindPathPattern(`${prefix}${root}`),
  );
  const fallbackPatterns = expandUnicodeNormalizationVariants([
    ...relativeDeniedRoots,
    ...foldedRelativeDeniedRoots,
  ]).map(root => escapeFindPathPattern(`${prefix}${root}`));
  const exactBranch = [
    ...(samefileDeniedRoots.length > 0
      ? [
          `for pi_denied in ${samefileDeniedRoots.map(shellQuote).join(' ')}; do if [ -e "$pi_denied" ]; then if [ "\${#pi_prune[@]}" -gt 0 ]; then pi_prune+=(-o); fi; pi_prune+=(-samefile "$pi_denied"); fi; done`,
        ]
      : []),
    ...(exactPatterns.length > 0
      ? [
          `for pi_pattern in ${exactPatterns.map(shellQuote).join(' ')}; do if [ "\${#pi_prune[@]}" -gt 0 ]; then pi_prune+=(-o); fi; pi_prune+=(-path "$pi_pattern"); done`,
        ]
      : []),
  ].join('; ');
  const fallbackBranch =
    fallbackPatterns.length > 0
      ? `for pi_pattern in ${fallbackPatterns.map(shellQuote).join(' ')}; do if [ "\${#pi_prune[@]}" -gt 0 ]; then pi_prune+=(-o); fi; pi_prune+=(-ipath "$pi_pattern"); done`
      : ':';
  return [
    'pi_prune=()',
    // Capture probe output in a variable so just-bash does not leak unknown-predicate diagnostics.
    `if _pi_samefile=$(find /dev/null -samefile /dev/null 2>&1); then ${exactBranch || ':'}; else ${fallbackBranch}; fi`,
    'if [ "${#pi_prune[@]}" -gt 0 ]; then pi_prune=(\'(\' "${pi_prune[@]}" \')\' -prune -o); fi',
  ];
}

export async function resolvePiSandboxPaths(input: {
  sandbox: Experimental_SandboxSession;
  targets: ReadonlyArray<{
    remotePath: string;
    inputPath: string;
    mustExist: boolean;
  }>;
  deniedTargetIndices?: ReadonlyArray<number>;
  env?: Record<string, string>;
  abortSignal?: AbortSignal;
}): Promise<{
  resolvedPaths: string[];
  isDenied: boolean;
  targetExists: boolean;
  hasKernelIdentity: boolean;
}> {
  const deniedIndices = new Set(input.deniedTargetIndices);
  const withDeniedCheck = deniedIndices.size > 0;
  const commandLines: string[] = [
    ...(withDeniedCheck
      ? [
          DENIED_CHECK_SHELL_FUNCTIONS,
          'pi_denied_roots=()',
          'pi_target_exists=0',
        ]
      : []),
    ...input.targets.flatMap((target, index) => [
      `target=${shellQuote(target.remotePath)}`,
      ...(target.mustExist && !withDeniedCheck
        ? [
            ...realpathShellLines('target'),
            'if [ ! -e "$resolved" ]; then echo "__PI_REALPATH_NOT_FOUND__"; exit 2; fi',
          ]
        : resolveTargetOrParentShellLines()),
      ...(withDeniedCheck && index === 0
        ? [
            'pi_raw_target=$target',
            'pi_resolved_target=$resolved',
            'if [ -e "$resolved" ]; then pi_target_exists=1; fi',
          ]
        : []),
      ...(deniedIndices.has(index)
        ? ['pi_denied_roots+=("$target" "$resolved")']
        : []),
      framePathShell('"$resolved"'),
    ]),
    ...(withDeniedCheck
      ? [
          'pi_ef_denied=0',
          'if pi_check_denied_ef "$pi_raw_target" "${pi_denied_roots[@]}" || pi_check_denied_ef "$pi_resolved_target" "${pi_denied_roots[@]}"; then pi_ef_denied=1; fi',
          'pi_detect_kernel_identity',
          'pi_existing_depth "$pi_raw_target"; pi_raw_depth=$pi_depth; pi_raw_prefix=$pi_existing_prefix',
          'pi_existing_depth "$pi_resolved_target"; pi_resolved_depth=$pi_depth; pi_resolved_prefix=$pi_existing_prefix',
          'pi_ancestor_match_mask "$pi_raw_prefix" "$pi_raw_depth" "${pi_denied_roots[@]}"; pi_raw_mask=$pi_mask',
          'pi_ancestor_match_mask "$pi_resolved_prefix" "$pi_resolved_depth" "${pi_denied_roots[@]}"; pi_resolved_mask=$pi_mask',
          `printf '%s %s %s %s %s %s %s %s %s\\n' ${shellQuote(DENIED_META_MARKER)} "$pi_ef_denied" "$pi_target_exists" "$pi_has_kernel_identity" "$pi_raw_depth" "$pi_resolved_depth" "$pi_raw_mask" "$pi_resolved_mask" ${shellQuote(DENIED_META_END)}`,
        ]
      : []),
  ];

  const result = await input.sandbox.run({
    command: commandLines.join('\n'),
    ...(input.env ? { env: input.env } : {}),
    ...(input.abortSignal ? { abortSignal: input.abortSignal } : {}),
  });

  const metaIndex = withDeniedCheck
    ? result.stdout.indexOf(DENIED_META_MARKER)
    : -1;
  const pathSection =
    metaIndex === -1 ? result.stdout : result.stdout.slice(0, metaIndex);
  const records = pathSection.split(REALPATH_FRAME);
  const failedTarget =
    input.targets[Math.min(records.length - 1, input.targets.length - 1)];
  const output = result.stdout + result.stderr;
  if (output.includes('__PI_REALPATH_NOT_FOUND__')) {
    throw new PiSandboxPathResolutionError({
      message: `Path not found: ${failedTarget.inputPath}`,
    });
  }
  if (
    result.exitCode !== 0 ||
    (withDeniedCheck && metaIndex === -1) ||
    records.pop() !== '' ||
    records.length !== input.targets.length
  ) {
    throw new PiSandboxPathResolutionError({
      message: `Unable to resolve path: ${failedTarget.inputPath}`,
    });
  }

  const resolvedPaths = records.map((record, index) => {
    const resolved = parseFramedPath(record + REALPATH_FRAME);
    if (!resolved || !path.posix.isAbsolute(resolved)) {
      throw new PiSandboxPathResolutionError({
        message: `Unable to resolve path: ${input.targets[index].inputPath}`,
      });
    }
    return resolved;
  });

  if (!withDeniedCheck) {
    return {
      resolvedPaths,
      isDenied: false,
      targetExists: true,
      hasKernelIdentity: true,
    };
  }

  const checkedDeniedRoots = input.targets.flatMap((target, index) =>
    deniedIndices.has(index) ? [target.remotePath, resolvedPaths[index]] : [],
  );
  const deniedCheck = parseDeniedMetaLine(
    result.stdout.slice(metaIndex),
    checkedDeniedRoots,
  );
  if (deniedCheck == null) {
    throw new PiSandboxPathResolutionError({
      message: `Unable to resolve path: ${input.targets[0].inputPath}`,
    });
  }
  const allDeniedRoots = [...new Set(checkedDeniedRoots)];
  return {
    resolvedPaths,
    isDenied: isDeniedBySandboxCheck({
      deniedCheck,
      allDeniedRoots,
      rawCandidate: input.targets[0].remotePath,
      resolvedCandidate: resolvedPaths[0],
    }),
    targetExists: deniedCheck.targetExists,
    hasKernelIdentity: deniedCheck.hasKernelIdentity,
  };
}

export async function resolvePiSandboxPathOrParent(input: {
  sandbox: Experimental_SandboxSession;
  remotePath: string;
  inputPath: string;
  env?: Record<string, string>;
  abortSignal?: AbortSignal;
}): Promise<string> {
  const {
    resolvedPaths: [resolved],
  } = await resolvePiSandboxPaths({
    sandbox: input.sandbox,
    targets: [
      {
        remotePath: input.remotePath,
        inputPath: input.inputPath,
        mustExist: false,
      },
    ],
    ...(input.env ? { env: input.env } : {}),
    ...(input.abortSignal ? { abortSignal: input.abortSignal } : {}),
  });
  return resolved;
}

interface ResolvedSandboxPath {
  readonly path: string;
  readonly paths: PiPathMapper;
  readonly hasKernelIdentity: boolean;
}

export function createPiRemoteOps(options: PiRemoteOpsOptions): PiRemoteOps {
  const runShell = async (
    command: string,
    input: RunShellInput = {},
  ): Promise<RunShellResult> => {
    // `sandbox.run({ command })` already wraps in `bash -c`; we pass the
    // shell snippet directly. shellQuote is still used inside `command`
    // for path/value interpolation by the callers.
    const result = await options.sandbox.run({
      command,
      ...(input.cwd
        ? { workingDirectory: options.paths.toSandboxPath(input.cwd) }
        : {}),
      ...(options.env ? { env: options.env } : {}),
      ...(input.signal ? { abortSignal: input.signal } : {}),
    });

    const output = Buffer.from(`${result.stdout}${result.stderr}`, 'utf8');
    if (output.length > 0) {
      input.onData?.(output);
    }

    return {
      exitCode: result.exitCode,
      output,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  };

  const resolveSandboxPath = async (input: {
    remotePath: string;
    inputPath: string;
    mustExist: boolean;
  }): Promise<ResolvedSandboxPath> => {
    const roots = [
      ...new Set([
        options.paths.sandboxWorkDir,
        ...options.paths.readableSandboxRoots,
        ...options.paths.writableSandboxRoots,
        ...options.paths.deniedSandboxRoots,
      ]),
    ];
    const deniedTargetIndices = options.paths.deniedSandboxRoots.map(
      deniedRoot => 1 + roots.indexOf(deniedRoot),
    );
    const {
      resolvedPaths: [resolvedTarget, ...resolvedRoots],
      isDenied,
      targetExists,
      hasKernelIdentity,
    } = await resolvePiSandboxPaths({
      sandbox: options.sandbox,
      targets: [
        input,
        ...roots.map(remotePath => ({
          remotePath,
          inputPath: remotePath,
          mustExist: false,
        })),
      ],
      ...(deniedTargetIndices.length > 0 ? { deniedTargetIndices } : {}),
      ...(options.env ? { env: options.env } : {}),
    });

    const resolvedRoot = (root: string): string =>
      resolvedRoots[roots.indexOf(root)];
    const allDeniedRoots = [
      ...new Set([
        ...options.paths.deniedSandboxRoots,
        ...options.paths.deniedSandboxRoots.map(resolvedRoot),
      ]),
    ];
    const paths = createPiPathMapper({
      sandboxWorkDir: resolvedRoot(options.paths.sandboxWorkDir),
      readableRoots: options.paths.readableSandboxRoots.map(root => ({
        sandboxDir: resolvedRoot(root),
      })),
      writableRoots: options.paths.writableSandboxRoots.map(resolvedRoot),
      deniedRoots: allDeniedRoots,
    });

    if (isDenied) {
      throw new Error(`Pi path is inside a denied root: ${input.inputPath}`);
    }

    const checkedPath = input.mustExist
      ? paths.assertReadableSandboxPath(resolvedTarget)
      : paths.assertSandboxPath(resolvedTarget);

    if (input.mustExist && !targetExists) {
      throw new PiSandboxPathResolutionError({
        message: `Path not found: ${input.inputPath}`,
      });
    }

    return {
      path: checkedPath,
      paths,
      hasKernelIdentity,
    };
  };

  const getRelativeDeniedRoots = (input: {
    remotePath: string;
    resolved: ResolvedSandboxPath;
  }): string[] => [
    ...new Set([
      ...options.paths.relativeDeniedRootsUnder(input.remotePath),
      ...input.resolved.paths.relativeDeniedRootsUnder(input.resolved.path),
    ]),
  ];

  const getFoldedRelativeDeniedRoots = (input: {
    remotePath: string;
    resolved: ResolvedSandboxPath;
  }): string[] => [
    ...new Set([
      ...relativePosixPathsUnderFolded(
        input.remotePath,
        input.resolved.paths.deniedSandboxRoots,
      ),
      ...relativePosixPathsUnderFolded(
        input.resolved.path,
        input.resolved.paths.deniedSandboxRoots,
      ),
    ]),
  ];

  const readBuffer = async (inputPath: string): Promise<Buffer> => {
    const remotePath = options.paths.toReadableSandboxPath(inputPath);
    const resolved = await resolveSandboxPath({
      remotePath,
      inputPath,
      mustExist: true,
    });
    const resolvedPath = resolved.path;
    const bytes = await options.sandbox.readBinaryFile({
      path: resolvedPath,
    });
    if (!bytes) {
      throw new Error(`Path not found: ${inputPath}`);
    }
    return Buffer.from(bytes);
  };

  const writeFile = async (
    inputPath: string,
    content: string,
  ): Promise<void> => {
    const remotePath = options.paths.toSandboxPath(inputPath);
    const resolved = await resolveSandboxPath({
      remotePath,
      inputPath,
      mustExist: false,
    });
    const resolvedPath = resolved.path;
    const previous = await options.sandbox.readBinaryFile({
      path: resolvedPath,
    });
    await runShell(`mkdir -p ${shellQuote(path.posix.dirname(resolvedPath))}`);
    await options.sandbox.writeTextFile({ path: resolvedPath, content });
    if (resolved.paths.isWorkspacePath(resolvedPath)) {
      options.onFileChange?.(
        previous ? 'modify' : 'create',
        resolved.paths.toRelativePath(resolvedPath),
        Buffer.from(content, 'utf8'),
      );
    }
  };

  const editFile = async (
    inputPath: string,
    oldText: string,
    newText: string,
  ): Promise<string> => {
    const current = (await readBuffer(inputPath)).toString('utf8');
    const index = current.indexOf(oldText);
    if (index === -1) {
      throw new Error(`Text to replace was not found in ${inputPath}`);
    }
    const updated = `${current.slice(0, index)}${newText}${current.slice(
      index + oldText.length,
    )}`;
    await writeFile(inputPath, updated);
    return updated;
  };

  const listDirectory = async (
    inputPath: string = '.',
    limit: number = 500,
  ): Promise<string[]> => {
    const remotePath = options.paths.toReadableSandboxPath(inputPath);
    const resolved = await resolveSandboxPath({
      remotePath,
      inputPath,
      mustExist: true,
    });
    const resolvedPath = resolved.path;
    const deniedRootPaths = resolved.paths.deniedSandboxRoots;
    const lsCommand =
      deniedRootPaths.length === 0
        ? ['ls -1AF']
        : [
            'pi_existing_denied=()',
            `for pi_denied in ${deniedRootPaths.map(shellQuote).join(' ')}; do if [ -e "$pi_denied" ]; then pi_existing_denied+=("$pi_denied"); fi; done`,
            'if [ "${#pi_existing_denied[@]}" -gt 0 ]; then ls -1AF | while IFS= read -r pi_line; do case "$pi_line" in */) pi_name=${pi_line%/} ;; *[*=@\\|]) pi_name=${pi_line%?} ;; *) pi_name=$pi_line ;; esac; pi_skip=0; for pi_denied in "${pi_existing_denied[@]}"; do if [ "./$pi_name" -ef "$pi_denied" ]; then pi_skip=1; break; fi; done; if [ "$pi_skip" -eq 0 ]; then printf \'%s\\n\' "$pi_line"; fi; done; else ls -1AF; fi',
          ];
    const result = await runShell(
      [
        `if [ ! -e ${shellQuote(resolvedPath)} ]; then echo "__PI_LS_NOT_FOUND__"; exit 2; fi`,
        `if [ ! -d ${shellQuote(resolvedPath)} ]; then echo "__PI_LS_NOT_DIR__"; exit 3; fi`,
        `cd ${shellQuote(resolvedPath)}`,
        ...lsCommand,
      ].join('; '),
    );

    const output = result.output.toString('utf8').trim();
    if (output.includes('__PI_LS_NOT_FOUND__')) {
      throw new Error(`Path not found: ${inputPath}`);
    }
    if (output.includes('__PI_LS_NOT_DIR__')) {
      throw new Error(`Not a directory: ${inputPath}`);
    }

    const deniedEntries = new Set(
      getRelativeDeniedRoots({ remotePath, resolved }).filter(
        root => root !== '' && !root.includes('/'),
      ),
    );
    return output
      .split('\n')
      .filter(Boolean)
      .filter(line => {
        const entryName = line.endsWith('/')
          ? line.slice(0, -1)
          : line.replace(/[*=@|]$/, '');
        if (deniedEntries.has(entryName)) return false;
        if (!resolved.hasKernelIdentity && deniedRootPaths.length > 0) {
          const resolvedEntry = path.posix.join(resolvedPath, entryName);
          const rawEntry = path.posix.join(remotePath, entryName);
          return !deniedRootPaths.some(
            root =>
              isInsidePosixPathFolded(root, resolvedEntry) ||
              isInsidePosixPathFolded(root, rawEntry),
          );
        }
        return true;
      })
      .map(line => line.replace(/[*=@|]$/, ''))
      .sort((left, right) =>
        left.toLowerCase().localeCompare(right.toLowerCase()),
      )
      .slice(0, limit);
  };

  const findFiles = async (
    pattern: string,
    inputPath: string = '.',
    limit: number = 1_000,
  ): Promise<string[]> => {
    const remotePath = options.paths.toReadableSandboxPath(inputPath);
    const resolved = await resolveSandboxPath({
      remotePath,
      inputPath,
      mustExist: true,
    });
    const resolvedPath = resolved.path;
    const relativeDeniedRoots = getRelativeDeniedRoots({
      remotePath,
      resolved,
    });
    const foldedRelativeDeniedRoots = getFoldedRelativeDeniedRoots({
      remotePath,
      resolved,
    });
    const samefileDeniedRoots = resolved.paths.deniedSandboxRoots;
    const pruneSetup = buildFindPruneSetup({
      searchRoot: resolvedPath,
      relativeDeniedRoots,
      foldedRelativeDeniedRoots,
      samefileDeniedRoots,
    });
    const findCommand = `find ${shellQuote(resolvedPath)} ${pruneSetup.length > 0 ? '"${pi_prune[@]}" ' : ''}-type f -print`;
    const result = await runShell(
      [
        `if [ ! -e ${shellQuote(resolvedPath)} ]; then echo "__PI_FIND_NOT_FOUND__"; exit 2; fi`,
        ...pruneSetup,
        `if [ -d ${shellQuote(resolvedPath)} ]; then ${findCommand}; else printf '%s\\n' ${shellQuote(resolvedPath)}; fi`,
      ].join('; '),
    );

    const output = result.output.toString('utf8').trim();
    if (output.includes('__PI_FIND_NOT_FOUND__')) {
      throw new Error(`Path not found: ${inputPath}`);
    }

    const searchRoot = resolvedPath;
    return output
      .split('\n')
      .filter(Boolean)
      .map(absolutePath => {
        if (absolutePath === searchRoot) {
          return path.posix.basename(absolutePath);
        }
        return path.posix.relative(searchRoot, absolutePath);
      })
      .filter(candidate => {
        if (candidate.length === 0 || !path.matchesGlob(candidate, pattern)) {
          return false;
        }
        if (
          !resolved.hasKernelIdentity &&
          resolved.paths.deniedSandboxRoots.length > 0
        ) {
          const candidatePath = path.posix.join(searchRoot, candidate);
          return !resolved.paths.deniedSandboxRoots.some(root =>
            isInsidePosixPathFolded(root, candidatePath),
          );
        }
        return true;
      })
      .sort((left, right) =>
        left.toLowerCase().localeCompare(right.toLowerCase()),
      )
      .slice(0, limit);
  };

  const grepFiles = async (
    pattern: string,
    input: {
      path?: string;
      glob?: string;
      ignoreCase?: boolean;
      literal?: boolean;
      context?: number;
      limit?: number;
    },
  ): Promise<string> => {
    const remotePath = options.paths.toReadableSandboxPath(input.path ?? '.');
    const resolved = await resolveSandboxPath({
      remotePath,
      inputPath: input.path ?? '.',
      mustExist: true,
    });
    const resolvedPath = resolved.path;
    const relativeTarget = resolved.paths.toRelativePath(resolvedPath);
    const targetPath =
      relativeTarget.startsWith('../') || path.posix.isAbsolute(relativeTarget)
        ? resolvedPath
        : relativeTarget.startsWith('-')
          ? `./${relativeTarget}`
          : relativeTarget;
    // just-bash's `find` only matches `-path`/`-ipath` patterns when relative
    // search roots start with `./` (or `.`), not bare subdirectory names.
    const findTargetPath =
      targetPath === '.' ||
      targetPath.startsWith('./') ||
      path.posix.isAbsolute(targetPath)
        ? targetPath
        : `./${targetPath}`;
    const relativeDeniedRoots = getRelativeDeniedRoots({
      remotePath,
      resolved,
    });
    const foldedRelativeDeniedRoots = getFoldedRelativeDeniedRoots({
      remotePath,
      resolved,
    });
    const samefileDeniedRoots = resolved.paths.deniedSandboxRoots;
    const pruneSetup = buildFindPruneSetup({
      searchRoot: findTargetPath,
      relativeDeniedRoots,
      foldedRelativeDeniedRoots,
      samefileDeniedRoots,
    });
    const hasDeniedRootsUnderTarget = pruneSetup.length > 0;
    const limit = Math.max(1, input.limit ?? 100);
    const commonFlags = [
      '-n',
      ...(input.ignoreCase ? ['-i'] : []),
      ...(input.literal ? ['-F'] : []),
      ...(typeof input.context === 'number' && input.context > 0
        ? ['-C', String(input.context)]
        : []),
    ];
    const recursiveFlags = [
      '-r',
      ...commonFlags,
      '-m',
      String(limit),
      ...(input.glob ? [`--include=${input.glob}`] : []),
    ];
    const temporaryPathPrefix = `/tmp/.ai-sdk-harness-pi-grep-${randomUUID()}`;
    const outputPath = `${temporaryPathPrefix}.stdout`;
    const stderrPath = `${temporaryPathPrefix}.stderr`;
    const statusPath = `${temporaryPathPrefix}.status`;
    const fileOutputPath = `${temporaryPathPrefix}.file.stdout`;
    const fileStderrPath = `${temporaryPathPrefix}.file.stderr`;
    const findStderrPath = `${temporaryPathPrefix}.find.stderr`;
    const boundedFileGrepScript = [
      `grep_limit=${limit}`,
      `grep_output=${shellQuote(outputPath)}`,
      `grep_stderr=${shellQuote(stderrPath)}`,
      `grep_status=${shellQuote(statusPath)}`,
      `grep_file_output=${shellQuote(fileOutputPath)}`,
      `grep_file_stderr=${shellQuote(fileStderrPath)}`,
      'grep_output_lines=$(wc -l < "$grep_output")',
      'grep_overall_status=$(cat "$grep_status")',
      'for grep_file in "$@"; do',
      'grep_remaining=$((grep_limit - grep_output_lines))',
      'if [ "$grep_remaining" -le 0 ]; then break; fi',
      `grep $binary_option ${commonFlags.map(shellQuote).join(' ')} -m "$grep_remaining" -e ${shellQuote(pattern)} "$grep_file" > "$grep_file_output" 2> "$grep_file_stderr"`,
      'grep_file_status=$?',
      'if [ "$grep_file_status" -eq 0 ]; then',
      'grep_display_file=${grep_file#./}',
      'grep_file_lines=0',
      'while IFS= read -r grep_line; do',
      'if [ "$grep_file_lines" -ge "$grep_remaining" ]; then break; fi',
      'case "$grep_line" in',
      `'--') printf '%s\\n' "$grep_line" ;;`,
      `[0-9]*:*) printf '%s:%s\\n' "$grep_display_file" "$grep_line" ;;`,
      `[0-9]*-*) printf '%s-%s\\n' "$grep_display_file" "$grep_line" ;;`,
      `*) printf '%s:%s\\n' "$grep_display_file" "$grep_line" ;;`,
      'esac',
      'grep_file_lines=$((grep_file_lines + 1))',
      'done < "$grep_file_output" >> "$grep_output"',
      'grep_output_lines=$((grep_output_lines + grep_file_lines))',
      'grep_overall_status=0',
      'elif [ "$grep_file_status" -gt 1 ]; then',
      `grep_diagnostic_size=$(wc -c < "$grep_stderr")`,
      `grep_diagnostic_remaining=$((${MAX_GREP_DIAGNOSTIC_BYTES} - grep_diagnostic_size))`,
      'if [ "$grep_diagnostic_remaining" -gt 0 ]; then head -c "$grep_diagnostic_remaining" "$grep_file_stderr" >> "$grep_stderr"; fi',
      'grep_overall_status=2',
      'break',
      'fi',
      'done',
      'printf \'%s\\n\' "$grep_overall_status" > "$grep_status"',
    ].join('\n');
    const findFlags = [
      shellQuote(findTargetPath),
      ...(hasDeniedRootsUnderTarget ? ['"${pi_prune[@]}"'] : []),
      '-type',
      'f',
      ...(input.glob ? ['-name', shellQuote(input.glob)] : []),
    ].join(' ');
    const result = await runShell(
      [
        `if [ ! -e ${shellQuote(resolvedPath)} ]; then echo "__PI_GREP_NOT_FOUND__"; exit 2; fi`,
        `cd ${shellQuote(resolved.paths.sandboxWorkDir)}`,
        // Preserve binary skipping where grep supports it without passing an
        // unsupported option to just-bash.
        `binary_option_error=$(grep --binary-files=without-match -e '' /dev/null 2>&1)`,
        `if [ -z "$binary_option_error" ]; then binary_option='--binary-files=without-match'; else binary_option=''; fi`,
        'export binary_option',
        `grep_stderr=${shellQuote(stderrPath)}`,
        `grep_output=${shellQuote(outputPath)}`,
        `grep_status_file=${shellQuote(statusPath)}`,
        `grep_find_stderr=${shellQuote(findStderrPath)}`,
        ': > "$grep_stderr"',
        ...pruneSetup,
        /*
         * - Real grep with no denied roots (or single file): `grep -r ... | head`.
         * - Real grep with denied roots: batch `find ... -exec grep -H ... {} + | sed | head`
         *   so pruning uses `-samefile`/`-path` without per-file bash/grep forks.
         * - just-bash (no `--binary-files`): buffers every pipeline stage and
         *   applies `grep -m` per file, so search files individually with a
         *   global remaining-line budget.
         */
        `if { [ -n "$binary_option" ] && [ ${hasDeniedRootsUnderTarget ? 1 : 0} -eq 0 ]; } || [ ! -d ${shellQuote(targetPath)} ]; then set -o pipefail; grep $binary_option ${recursiveFlags.map(shellQuote).join(' ')} -e ${shellQuote(pattern)} ${shellQuote(targetPath)} 2>"$grep_stderr" | head -n ${limit}; grep_status=$?; elif [ -n "$binary_option" ]; then set -o pipefail; find ${findFlags} -exec grep $binary_option -H ${commonFlags.map(shellQuote).join(' ')} -m ${limit} -e ${shellQuote(pattern)} {} + 2>"$grep_stderr" | sed 's|^\\./||' | head -n ${limit}; grep_status=$?; else : > "$grep_output"; printf '1\\n' > "$grep_status_file"; find ${findFlags} -exec bash -c ${shellQuote(boundedFileGrepScript)} bash {} + 2>"$grep_find_stderr"; find_status=$?; grep_diagnostic_size=$(wc -c < "$grep_stderr"); grep_diagnostic_remaining=$((${MAX_GREP_DIAGNOSTIC_BYTES} - grep_diagnostic_size)); if [ "$grep_diagnostic_remaining" -gt 0 ]; then head -c "$grep_diagnostic_remaining" "$grep_find_stderr" >> "$grep_stderr"; fi; grep_status=$(cat "$grep_status_file"); if [ "$find_status" -ne 0 ]; then grep_status=2; fi; cat "$grep_output"; fi`,
        `head -c ${MAX_GREP_DIAGNOSTIC_BYTES} "$grep_stderr" >&2`,
        `rm -f ${[
          outputPath,
          stderrPath,
          statusPath,
          fileOutputPath,
          fileStderrPath,
          findStderrPath,
        ]
          .map(shellQuote)
          .join(' ')}`,
        'exit "$grep_status"',
      ].join('; '),
    );

    const output = result.output.toString('utf8').trim();
    if (output.includes('__PI_GREP_NOT_FOUND__')) {
      throw new Error(`Path not found: ${input.path ?? '.'}`);
    }
    const rawStdout = result.stdout.trim();
    const stdout =
      !resolved.hasKernelIdentity &&
      resolved.paths.deniedSandboxRoots.length > 0
        ? filterGrepStdoutByDeniedRoots({
            stdout: rawStdout,
            sandboxWorkDir: resolved.paths.sandboxWorkDir,
            deniedRoots: resolved.paths.deniedSandboxRoots,
          })
        : rawStdout;
    const stderr = result.stderr.trim();

    if (
      result.exitCode === 0 ||
      result.exitCode === 1 ||
      // GNU grep can receive SIGPIPE after head reaches the requested limit.
      result.exitCode === 141
    ) {
      if (stdout) {
        return [stdout, stderr].filter(Boolean).join('\n');
      }
      if (stderr) {
        throw new Error(stderr);
      }
      return 'No matches found';
    }

    // GNU grep exits 2 when recursive traversal encounters unreadable entries,
    // even if it also found useful matches in readable files.
    if (result.exitCode === 2 && stdout && stderr) {
      return `${stdout}\n${stderr}`;
    }
    if (stderr) {
      throw new Error(stderr);
    }
    throw new Error(output || `grep failed with exit code ${result.exitCode}`);
  };

  return {
    paths: options.paths,
    readBuffer,
    writeFile,
    editFile,
    listDirectory,
    findFiles,
    grepFiles,
    async access(inputPath: string) {
      await readBuffer(inputPath);
    },
    async exec(command, cwd, input): Promise<{ exitCode: number | null }> {
      const controller = new AbortController();
      // `input.timeout` is expressed in seconds (Pi's `bash` tool contract),
      // so convert to milliseconds for `setTimeout`.
      const timeoutId =
        typeof input.timeout === 'number' && input.timeout > 0
          ? setTimeout(() => controller.abort(), input.timeout * 1000)
          : undefined;

      const forwardedSignal = input.signal;
      const onAbort = () => controller.abort();
      forwardedSignal?.addEventListener('abort', onAbort, { once: true });

      try {
        const result = await runShell(command, {
          cwd,
          signal: controller.signal,
          onData: input.onData,
        });
        return { exitCode: result.exitCode };
      } finally {
        forwardedSignal?.removeEventListener('abort', onAbort);
        if (timeoutId) {
          clearTimeout(timeoutId);
        }
      }
    },
  };
}
