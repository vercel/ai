import { posix } from 'node:path';

/**
 * Shared POSIX shell prelude providing:
 * - `resolve_canon <path>`: resolves an existing path (following symlinks) to
 *   its canonical absolute path using `realpath` or `readlink -f`, setting
 *   `resolved_canon`. Call directly, not through command substitution, which
 *   would strip filename-owned trailing newlines.
 * - `is_confined <canonical_path>`: returns 0 iff `<canonical_path>` equals or
 *   is nested inside `$CANONICAL_ROOT`.
 * - `encode_b64_str <string>` / `encode_b64_file <path>`: single-line base64.
 */
export const WORK_DIR_SHELL_PRELUDE = `
CANON_FRAME=__AI_SDK_WORK_DIR_PATH_FRAME__
CANON_NL='
'
resolve_canon() {
  resolved_canon=
  [ -e "$1" ] || return 1
  if command -v realpath >/dev/null 2>&1; then
    canon_framed=$(realpath "$1" 2>/dev/null; canon_status=$?; printf '%s' "$CANON_FRAME"; exit "$canon_status") || return 1
  else
    canon_framed=$(readlink -f "$1" 2>/dev/null; canon_status=$?; printf '%s' "$CANON_FRAME"; exit "$canon_status") || return 1
  fi
  # Require and remove the tool-owned newline plus frame suffix together so
  # filename-owned trailing newlines are never stripped on malformed output.
  case "$canon_framed" in
    *"$CANON_NL$CANON_FRAME")
      resolved_canon=\${canon_framed%"$CANON_NL$CANON_FRAME"}
      ;;
    *)
      return 1
      ;;
  esac
  case "$resolved_canon" in
    /*) ;;
    *) return 1 ;;
  esac
  if [ "$resolved_canon" != "/" ]; then
    resolved_canon=\${resolved_canon%/}
  fi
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

encode_b64_file_bounded() {
  _path=$1
  _limit=$2
  _probe_limit=$((_limit + 1))
  _raw_len=$(head -c "$_probe_limit" < "$_path" 2>/dev/null | wc -c | tr -d '[:space:]') || return 1
  if [ "$_raw_len" -gt "$_limit" ]; then
    return 2
  fi
  head -c "$_limit" < "$_path" 2>/dev/null | base64 | tr -d '\\r\\n'
}

file_byte_size_bounded() {
  _path=$1
  _limit=$2
  _probe_limit=$((_limit + 1))
  head -c "$_probe_limit" < "$_path" 2>/dev/null | wc -c | tr -d '[:space:]'
}

resolve_canon . || exit 0
CANONICAL_ROOT=$resolved_canon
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
