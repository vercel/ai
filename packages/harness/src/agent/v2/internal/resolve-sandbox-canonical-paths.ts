import type {
  Experimental_Sandbox as Sandbox,
  Experimental_SandboxWorkspace as SandboxWorkspace,
} from '@ai-sdk/provider-utils';
import {
  runBoundedSandboxCommand,
  type BoundedSandboxCommandResult,
} from '../../../utils/run-sandbox-command';
import { isSandboxOutputTruncated } from '../../../utils/sandbox-output-limits';

const MAX_CANONICAL_PATHS_OUTPUT_LENGTH = 256 * 1024;

/*
 * Portable POSIX shell helpers for canonicalizing paths inside a sandbox
 * without relying on host filesystem access or non-POSIX flags:
 * - `canonical` resolves an existing entry via `realpath` or `readlink -f`,
 *   framing output so trailing newlines in filenames survive command
 *   substitution.
 * - `resolve` walks up to the nearest existing ancestor for non-existent
 *   targets (e.g. `writeFile`), rejecting dangling symlinks, symlink loops,
 *   and unresolved `.` / `..` segments above missing entries.
 */
const CANONICAL_PATH_SHELL_PRELUDE = [
  'frame=__AI_SDK_CANONICAL_PATH_FRAME__',
  "nl='\n'",
  "b64() { printf '%s' \"$1\" | base64 | tr -d '\\r\\n'; }",
  'canonical() {',
  '  if command -v realpath >/dev/null 2>&1; then',
  '    canonical_framed=$(realpath "$1" 2>/dev/null; canonical_status=$?; printf \'%s\' "$frame"; exit "$canonical_status") || return 1',
  '  elif command -v readlink >/dev/null 2>&1; then',
  '    canonical_framed=$(readlink -f "$1" 2>/dev/null; canonical_status=$?; printf \'%s\' "$frame"; exit "$canonical_status") || return 1',
  '  else',
  '    return 1',
  '  fi',
  '  canonical_path=${canonical_framed%"$frame"}',
  '  canonical_path=${canonical_path%"$nl"}',
  '  case "$canonical_path" in /*) ;; *) return 1 ;; esac',
  '}',
  'resolve() {',
  '  resolve_target=$1',
  '  resolve_missing=',
  '  while [ ! -e "$resolve_target" ] && [ ! -L "$resolve_target" ]; do',
  '    resolve_parent=${resolve_target%/*}',
  '    [ -n "$resolve_parent" ] || resolve_parent=/',
  '    resolve_segment=${resolve_target##*/}',
  '    if [ "$resolve_parent" = "$resolve_target" ] || [ -z "$resolve_segment" ] || [ "$resolve_segment" = . ] || [ "$resolve_segment" = .. ]; then',
  '      return 1',
  '    fi',
  '    resolve_missing=/$resolve_segment$resolve_missing',
  '    resolve_target=$resolve_parent',
  '  done',
  '  if [ -L "$resolve_target" ] && [ ! -e "$resolve_target" ]; then return 1; fi',
  '  canonical "$resolve_target" || return 1',
  '  resolved=${canonical_path%/}$resolve_missing',
  '  [ -n "$resolved" ] || resolved=/',
  '}',
].join('\n');

/**
 * Canonicalized sandbox roots and target paths returned by
 * `resolveSandboxCanonicalPaths()`.
 */
export type ResolvedSandboxCanonicalPaths = {
  /**
   * Canonicalized absolute POSIX path of `workDir`.
   */
  readonly workDir: string;

  /**
   * Canonicalized absolute POSIX path of `homeDir`, when requested.
   */
  readonly homeDir?: string;

  /**
   * Map from each successfully resolved input target path to its canonical
   * absolute POSIX path. Missing keys indicate targets that could not be
   * resolved (for example dangling or looping symlinks).
   */
  readonly targets: Readonly<Record<string, string>>;
};

/**
 * Single-quotes a string for POSIX shells without performing any expansion.
 */
function quotePosixShellArg(options: { readonly value: string }): string {
  return `'${options.value.replace(/'/g, "'\\''")}'`;
}

const textDecoder = new TextDecoder();

/**
 * Decodes a base64-encoded absolute POSIX path, returning `undefined` for
 * malformed or non-absolute values.
 */
function decodeAbsolutePosixPath(options: {
  readonly encoded: string;
}): string | undefined {
  if (
    options.encoded.length === 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(options.encoded)
  ) {
    return undefined;
  }
  let binary: string;
  try {
    binary = atob(options.encoded);
  } catch {
    return undefined;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const decoded = textDecoder.decode(bytes);
  if (!decoded.startsWith('/') || decoded.includes('\0')) {
    return undefined;
  }
  return decoded.length > 1 && decoded.endsWith('/')
    ? decoded.slice(0, -1)
    : decoded;
}

/**
 * Resolves `workDir`, optional `homeDir`, and deduplicated `targetPaths` to
 * their canonical symlink-resolved POSIX paths inside `sandbox` in a single
 * bounded shell invocation.
 *
 * Returns `undefined` when the sandbox probe fails, output is truncated, or
 * required root records / sentinel are missing so callers can fail closed.
 */
export async function resolveSandboxCanonicalPaths(options: {
  /**
   * Sandbox or workspace whose filesystem is probed.
   */
  readonly sandbox: Sandbox | SandboxWorkspace;

  /**
   * Absolute POSIX work directory of the session.
   */
  readonly workDir: string;

  /**
   * Optional absolute POSIX home directory of the sandbox user.
   */
  readonly homeDir?: string;

  /**
   * Uncollapsed absolute target paths to canonicalize.
   */
  readonly targetPaths: ReadonlyArray<string>;

  /**
   * Optional abort signal cancelling the sandbox command.
   */
  readonly abortSignal?: AbortSignal;
}): Promise<ResolvedSandboxCanonicalPaths | undefined> {
  const { sandbox, workDir, homeDir, targetPaths, abortSignal } = options;
  const workspace = 'workspace' in sandbox ? sandbox.workspace : sandbox;

  const uniqueTargets: string[] = [];
  const seenTargets = new Set<string>();
  for (const target of targetPaths) {
    if (
      target.length === 0 ||
      target.includes('\0') ||
      target.includes('\\') ||
      seenTargets.has(target)
    ) {
      continue;
    }
    seenTargets.add(target);
    uniqueTargets.push(target);
  }

  const lines: string[] = [
    CANONICAL_PATH_SHELL_PRELUDE,
    `resolve ${quotePosixShellArg({ value: workDir })} || exit 3`,
    'printf "W %s\\n" "$(b64 "$resolved")"',
  ];

  if (homeDir != null) {
    lines.push(
      `resolve ${quotePosixShellArg({ value: homeDir })} || exit 3`,
      'printf "H %s\\n" "$(b64 "$resolved")"',
    );
  }

  for (let index = 0; index < uniqueTargets.length; index++) {
    const quoted = quotePosixShellArg({ value: uniqueTargets[index] });
    lines.push(
      `if resolve ${quoted}; then printf "T ${index} %s\\n" "$(b64 "$resolved")"; fi`,
    );
  }

  lines.push('printf "E\\n"');

  let result: BoundedSandboxCommandResult;
  try {
    result = await runBoundedSandboxCommand({
      workspace,
      command: lines.join('\n'),
      maxOutputLength: MAX_CANONICAL_PATHS_OUTPUT_LENGTH,
      abortSignal,
    });
  } catch {
    return undefined;
  }

  if (result.exitCode !== 0 || isSandboxOutputTruncated(result)) {
    return undefined;
  }

  let canonicalWorkDir: string | undefined;
  let canonicalHomeDir: string | undefined;
  let sawEndSentinel = false;
  const targets: Record<string, string> = Object.create(null);

  for (const rawLine of result.stdout.split(/\r?\n/)) {
    if (rawLine.length === 0) continue;
    if (rawLine === 'E') {
      sawEndSentinel = true;
      break;
    }
    const parts = rawLine.split(' ');
    if (parts[0] === 'W' && parts.length === 2) {
      canonicalWorkDir = decodeAbsolutePosixPath({ encoded: parts[1] });
    } else if (parts[0] === 'H' && parts.length === 2) {
      canonicalHomeDir = decodeAbsolutePosixPath({ encoded: parts[1] });
    } else if (parts[0] === 'T' && parts.length === 3) {
      const idx = Number(parts[1]);
      if (Number.isInteger(idx) && idx >= 0 && idx < uniqueTargets.length) {
        const decoded = decodeAbsolutePosixPath({ encoded: parts[2] });
        if (decoded != null) {
          targets[uniqueTargets[idx]] = decoded;
        }
      }
    }
  }

  if (!sawEndSentinel || canonicalWorkDir == null) {
    return undefined;
  }
  if (homeDir != null && canonicalHomeDir == null) {
    return undefined;
  }

  const resolved: {
    workDir: string;
    homeDir?: string;
    targets: Readonly<Record<string, string>>;
  } = {
    workDir: canonicalWorkDir,
    targets,
  };
  if (canonicalHomeDir != null) {
    resolved.homeDir = canonicalHomeDir;
  }
  return resolved;
}
