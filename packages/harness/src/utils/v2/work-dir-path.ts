import { posix } from 'node:path';

/**
 * Shared POSIX shell prelude providing:
 * - `resolve_canon <path>`: resolves an existing path (following symlinks) to
 *   its canonical absolute path using `realpath` or `readlink -f`.
 * - `is_confined <canonical_path>`: returns 0 iff `<canonical_path>` equals or
 *   is nested inside `$CANONICAL_ROOT`.
 * - `encode_b64_str <string>` / `encode_b64_file <path>`: single-line base64.
 */
export const WORK_DIR_SHELL_PRELUDE = `
resolve_canon() {
  [ -e "$1" ] || return 1
  if command -v realpath >/dev/null 2>&1; then
    canon=$(realpath "$1" 2>/dev/null) || return 1
  else
    canon=$(readlink -f "$1" 2>/dev/null) || return 1
  fi
  case "$canon" in
    /*) ;;
    *) return 1 ;;
  esac
  if [ "$canon" != "/" ]; then
    canon=\${canon%/}
  fi
  printf '%s' "$canon"
}

is_confined() {
  if [ "$1" = "$CANONICAL_ROOT" ]; then
    return 0
  fi
  case "$1" in
    "$CANONICAL_PREFIX"*) return 0 ;;
    *) return 1 ;;
  esac
}

encode_b64_str() {
  printf '%s' "$1" | base64 | tr -d '\\r\\n'
}

encode_b64_file() {
  base64 < "$1" | tr -d '\\r\\n'
}

CANONICAL_ROOT=$(resolve_canon .) || exit 0
if [ "$CANONICAL_ROOT" = "/" ]; then
  CANONICAL_PREFIX="/"
else
  CANONICAL_PREFIX="$CANONICAL_ROOT/"
fi
`;

/**
 * Validates and normalizes a relative POSIX path that must stay within
 * `workDir`.
 */
export function normalizeRelativeWorkDirPath(options: {
  /**
   * Caller-supplied relative POSIX path.
   */
  relativePath: string;

  /**
   * Label used in validation error messages.
   */
  optionName: string;
}): string {
  const { relativePath, optionName } = options;
  if (relativePath.length === 0) {
    throw new Error(`${optionName}: path must not be empty.`);
  }
  if (relativePath.includes('\0')) {
    throw new Error(`${optionName}: path must not contain NUL bytes.`);
  }
  if (relativePath.includes('\\')) {
    throw new Error(`${optionName}: path must use POSIX path separators.`);
  }
  if (posix.isAbsolute(relativePath)) {
    throw new Error(
      `${optionName}: path must be relative to workDir, received ${JSON.stringify(relativePath)}.`,
    );
  }
  const normalized = posix.normalize(relativePath).replace(/\/+$/, '');
  if (normalized === '..' || normalized.startsWith('../')) {
    throw new Error(
      `${optionName}: path must stay inside workDir, received ${JSON.stringify(relativePath)}.`,
    );
  }
  return normalized === '' ? '.' : normalized;
}

/**
 * Quotes a string for safe single-quoted POSIX shell interpolation.
 */
export function shellQuote(options: {
  /**
   * String value to quote.
   */
  value: string;
}): string {
  return `'${options.value.replace(/'/g, "'\\''")}'`;
}

const utf8Decoder = new TextDecoder('utf-8');

/**
 * Decodes a base64-encoded UTF-8 string without relying on Node-only `Buffer`,
 * so the helper works in both Node.js and Edge runtimes.
 */
export function decodeBase64Utf8(options: {
  /**
   * Base64-encoded string.
   */
  value: string;
}): string {
  if (options.value.length === 0) {
    return '';
  }
  const binary = atob(options.value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return utf8Decoder.decode(bytes);
}
