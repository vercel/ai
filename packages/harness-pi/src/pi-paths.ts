import path from 'node:path';

export interface PiPathMapper {
  /** The sandbox-side working directory where tools actually operate. */
  readonly sandboxWorkDir: string;
  /** Additional sandbox roots accepted by read-only tools. */
  readonly readableSandboxRoots: ReadonlyArray<string>;
  /** Additional sandbox roots accepted by mutating tools. */
  readonly writableSandboxRoots: ReadonlyArray<string>;
  /** Sandbox roots rejected by every native file tool. */
  readonly deniedSandboxRoots: ReadonlyArray<string>;
  /**
   * Translate a tool path (relative to `sandboxWorkDir`, absolute, or
   * `~`-prefixed) to a normalized sandbox path. Throws if the path is inside a
   * denied root or outside the workspace and writable roots.
   */
  toSandboxPath(inputPath: string): string;
  /**
   * Translate a path for read-only tools. In addition to the workspace, this
   * allows explicitly configured sandbox roots such as `$HOME/.agents/skills`.
   */
  toReadableSandboxPath(inputPath: string): string;
  /** Verify that a sandbox-side path is writable under the configured policy. */
  assertSandboxPath(inputPath: string): string;
  /**
   * Verify that a sandbox-side path is inside `sandboxWorkDir` or an
   * explicitly configured readable root.
   */
  assertReadableSandboxPath(inputPath: string): string;
  /** Whether a sandbox-side path is inside `sandboxWorkDir`. */
  isWorkspacePath(inputPath: string): boolean;
  /** Denied roots nested within a sandbox-side path. */
  relativeDeniedRootsUnder(sandboxDir: string): string[];
  /** Translate any path to its POSIX-relative form under `sandboxWorkDir`. */
  toRelativePath(inputPath: string): string;
}

export interface PiReadablePathRoot {
  readonly sandboxDir: string;
}

/**
 * Additional sandbox paths exposed to Pi's native file tools. The session
 * workspace remains read-write and harness-provided skills remain read-only.
 * Writable roots are also readable, and denied roots take precedence over
 * every allowed root.
 *
 * This policy does not restrict Pi's `bash` tool. Shell filesystem access is
 * defined by the sandbox; the harness permission mode only controls approval.
 */
export interface PiFileToolPathPolicy {
  readonly readableRoots?: ReadonlyArray<string>;
  readonly writableRoots?: ReadonlyArray<string>;
  readonly deniedRoots?: ReadonlyArray<string>;
}

export interface CreatePiPathMapperOptions {
  readonly sandboxWorkDir: string;
  readonly readableRoots?: ReadonlyArray<PiReadablePathRoot>;
  readonly writableRoots?: ReadonlyArray<string>;
  readonly deniedRoots?: ReadonlyArray<string>;
  readonly homeDir?: string;
}

function isInsidePosixPath(parent: string, candidate: string): boolean {
  const relative = path.posix.relative(parent, candidate);
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith('../') &&
      !path.posix.isAbsolute(relative))
  );
}

function normalizeDeniedSegment(segment: string): string {
  return segment
    .normalize('NFKC')
    .toLowerCase()
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKC');
}

function posixSegments(filePath: string): string[] {
  return path.posix.normalize(filePath).split('/').filter(Boolean);
}

export function isInsidePosixPathFolded(
  parent: string,
  candidate: string,
): boolean {
  const parentSegments = posixSegments(parent);
  const candidateSegments = posixSegments(candidate);
  if (parentSegments.length > candidateSegments.length) return false;
  for (let index = 0; index < parentSegments.length; index++) {
    if (
      parentSegments[index] !== candidateSegments[index] &&
      normalizeDeniedSegment(parentSegments[index]) !==
        normalizeDeniedSegment(candidateSegments[index])
    ) {
      return false;
    }
  }
  return true;
}

/**
 * A name that folds to a denied path segment is at most about four times as long
 * in UTF-16 code units: NFKC composes a base code point plus combining marks
 * into a single code point (four units when the base is outside the BMP), and
 * case folding does not make a name shorter. The comparison bound applies
 * `MAX_SEGMENT_FOLD_EXPANSION` (twice that expansion) for margin, so a segment
 * that is skipped can never fold to a denied segment.
 */
const MAX_SEGMENT_FOLD_EXPANSION = 8;

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/**
 * Returns the end index of a `grep` file name separator (`:LINE:` or `-LINE-`)
 * that starts at `start`, mirroring `/(?::\d+:|-\d+-)/g` so that candidate file
 * names can be located in a single left-to-right pass.
 */
function grepSeparatorEnd(line: string, start: number): number | undefined {
  const delimiter = line.charCodeAt(start);
  if (delimiter !== 45 /* - */ && delimiter !== 58 /* : */) {
    return undefined;
  }
  let index = start + 1;
  while (index < line.length && isAsciiDigit(line.charCodeAt(index))) {
    index++;
  }
  if (index === start + 1 || line.charCodeAt(index) !== delimiter) {
    return undefined;
  }
  return index + 1;
}

interface DeniedPathMatcherFrame {
  /** Folded match counts per denied root from before this segment was pushed. */
  readonly matchedBefore: ReadonlyArray<number>;
}

/**
 * Compiles `deniedRoots` into a predicate that reports whether a line of
 * `grep` output names a file inside one of them. A line can carry the file name
 * in any prefix that ends in front of a `:LINE:`/`-LINE-` separator, because
 * the file name itself may contain such a separator (for example `a:12:b.txt`),
 * and every such prefix is checked with the same Unicode-folded segment
 * comparison as `isInsidePosixPathFolded`.
 *
 * The predicate visits each character once and only folds path segments that
 * can still match a denied root, so its cost stays linear in the length of the
 * grep output instead of normalizing one growing prefix per separator.
 */
export function createDeniedPathLineMatcher({
  sandboxWorkDir,
  deniedRoots,
}: {
  sandboxWorkDir: string;
  deniedRoots: ReadonlyArray<string>;
}): (line: string) => boolean {
  const sandboxSegments = posixSegments(sandboxWorkDir).map(
    normalizeDeniedSegment,
  );
  const rootSegments = deniedRoots.map(root =>
    posixSegments(root).map(normalizeDeniedSegment),
  );
  const maxRootDepth = rootSegments.reduce(
    (max, root) => Math.max(max, root.length),
    0,
  );
  const longestRootSegment = rootSegments.reduce(
    (max, root) =>
      root.reduce(
        (segmentMax, segment) => Math.max(segmentMax, segment.length),
        max,
      ),
    0,
  );
  // Segments longer than this cannot fold to a denied segment.
  const maxComparableSegmentLength =
    MAX_SEGMENT_FOLD_EXPANSION * longestRootSegment;

  // Relative lines start inside `sandboxWorkDir`, so the folded match state of
  // those leading segments is the same for every line.
  const initialFrames: DeniedPathMatcherFrame[] = [];
  const initialMatched = rootSegments.map(() => 0);
  for (let index = 0; index < sandboxSegments.length; index++) {
    if (index < maxRootDepth) {
      initialFrames.push({ matchedBefore: [...initialMatched] });
    }
    for (let rootIndex = 0; rootIndex < rootSegments.length; rootIndex++) {
      const root = rootSegments[rootIndex];
      if (
        initialMatched[rootIndex] === index &&
        root[index] === sandboxSegments[index]
      ) {
        initialMatched[rootIndex] = index + 1;
      }
    }
  }

  const hasFullyMatchedRoot = (matched: ReadonlyArray<number>): boolean =>
    rootSegments.some((root, rootIndex) => matched[rootIndex] >= root.length);

  return (line: string): boolean => {
    const isAbsolute = line.charCodeAt(0) === 47 /* / */;
    let depth = isAbsolute ? 0 : sandboxSegments.length;
    // `frames` holds one frame per segment while `depth < maxRootDepth`; deeper
    // segments are only counted so that `..` can pop them.
    const frames: DeniedPathMatcherFrame[] = isAbsolute
      ? []
      : [...initialFrames];
    const matched = isAbsolute
      ? rootSegments.map(() => 0)
      : [...initialMatched];

    const pushSegment = (segment: string): void => {
      if (segment === '' || segment === '.') return;
      if (segment === '..') {
        if (depth === 0) return;
        depth--;
        if (frames.length > depth) {
          const frame = frames.pop();
          if (frame) {
            for (let rootIndex = 0; rootIndex < matched.length; rootIndex++) {
              matched[rootIndex] = frame.matchedBefore[rootIndex];
            }
          }
        }
        return;
      }
      const index = depth;
      if (frames.length < maxRootDepth) {
        frames.push({ matchedBefore: [...matched] });
      }
      depth++;
      // Folding is only needed for roots that still match up to this segment.
      let folded: string | undefined;
      for (let rootIndex = 0; rootIndex < rootSegments.length; rootIndex++) {
        const root = rootSegments[rootIndex];
        if (matched[rootIndex] !== index || root.length <= index) continue;
        folded ??= normalizeDeniedSegment(segment);
        if (root[index] === folded) {
          matched[rootIndex] = index + 1;
        }
      }
    };

    const isDeniedAtBoundary = (
      boundary: number,
      segmentStart: number,
      segmentHasNonAscii: boolean,
    ): boolean => {
      const candidateLength = boundary - segmentStart;
      // A `..` candidate drops the segment that is being built, so it is
      // compared against the match state from before that segment was pushed
      // instead of against the finished segments.
      if (
        candidateLength === 2 &&
        line.charCodeAt(segmentStart) === 46 /* . */ &&
        line.charCodeAt(segmentStart + 1) === 46 /* . */
      ) {
        // Segments deeper than `maxRootDepth` are not framed, but they cannot
        // have changed `matched`, so the current state applies to them.
        const frame =
          depth > 0 && depth - 1 < frames.length
            ? frames[depth - 1]
            : undefined;
        return hasFullyMatchedRoot(frame ? frame.matchedBefore : matched);
      }
      if (hasFullyMatchedRoot(matched)) return true;
      if (candidateLength === 0) return false;
      if (candidateLength === 1 && line.charCodeAt(segmentStart) === 46) {
        return false;
      }
      // A segment that folds to a denied segment is at most
      // `MAX_SEGMENT_FOLD_EXPANSION` times as long, so longer candidates cannot
      // be denied and are not compared.
      if (segmentHasNonAscii && candidateLength > maxComparableSegmentLength) {
        return false;
      }
      let candidate: string | undefined;
      let folded: string | undefined;
      for (let rootIndex = 0; rootIndex < rootSegments.length; rootIndex++) {
        const root = rootSegments[rootIndex];
        if (matched[rootIndex] !== depth || root.length !== depth + 1) continue;
        const deniedSegment = root[depth];
        // ASCII text keeps its length under NFKC and case folding, so a length
        // mismatch rules the denied segment out without folding anything.
        if (!segmentHasNonAscii && candidateLength !== deniedSegment.length) {
          continue;
        }
        candidate ??= line.slice(segmentStart, boundary);
        folded ??= normalizeDeniedSegment(candidate);
        if (deniedSegment === folded) return true;
      }
      return false;
    };

    let segmentStart = 0;
    let index = 0;
    let segmentHasNonAscii = false;
    while (index < line.length) {
      const separatorEnd = grepSeparatorEnd(line, index);
      if (separatorEnd !== undefined) {
        // An empty prefix before the first separator is not a candidate.
        if (
          index > 0 &&
          isDeniedAtBoundary(index, segmentStart, segmentHasNonAscii)
        )
          return true;
        index = separatorEnd;
        continue;
      }
      const code = line.charCodeAt(index);
      if (code === 47 /* / */) {
        pushSegment(line.slice(segmentStart, index));
        segmentStart = index + 1;
        segmentHasNonAscii = false;
      } else if (code > 127) {
        segmentHasNonAscii = true;
      }
      index++;
    }
    return false;
  };
}

export function relativePosixPathsUnderFolded(
  parentDir: string,
  candidates: ReadonlyArray<string>,
): string[] {
  const parentSegmentCount = posixSegments(parentDir).length;
  return candidates
    .filter(candidate => isInsidePosixPathFolded(parentDir, candidate))
    .map(candidate =>
      posixSegments(candidate).slice(parentSegmentCount).join('/'),
    );
}

/**
 * Checks whether a candidate path whose deepest existing prefix has
 * `existingDepth` segments falls inside any denied root under Unicode NFKC and
 * case folding, when the corresponding prefix at the denied root's depth does
 * not exist on disk yet. Existing prefixes are compared by kernel filesystem
 * identity (`[ -ef ]`) in the sandbox instead.
 */
export function isDeniedMissingPath({
  deniedRoots,
  candidate,
  existingDepth,
}: {
  deniedRoots: ReadonlyArray<string>;
  candidate: string;
  existingDepth: number;
}): boolean {
  return deniedRoots.some(
    root =>
      existingDepth < posixSegments(root).length &&
      isInsidePosixPathFolded(root, candidate),
  );
}

export function createPiPathMapper(
  options: CreatePiPathMapperOptions,
): PiPathMapper {
  const normalizedSandbox = path.posix.normalize(options.sandboxWorkDir);
  const normalizeRoots = ({
    roots,
    kind,
  }: {
    roots: ReadonlyArray<string> | undefined;
    kind: string;
  }): string[] =>
    (roots ?? []).map(root => {
      if (!path.posix.isAbsolute(root))
        throw new Error(
          `Pi ${kind} root must be an absolute sandbox path: ${root}`,
        );
      const normalized = path.posix.normalize(root);
      return normalized.length > 1 && normalized.endsWith('/')
        ? normalized.slice(0, -1)
        : normalized;
    });
  const readableRoots = normalizeRoots({
    roots: options.readableRoots?.map(root => root.sandboxDir),
    kind: 'readable',
  });
  const writableRoots = normalizeRoots({
    roots: options.writableRoots,
    kind: 'writable',
  });
  const deniedRoots = normalizeRoots({
    roots: options.deniedRoots,
    kind: 'denied',
  });
  const expandHome = (inputPath: string): string =>
    options.homeDir != null && (inputPath === '~' || inputPath.startsWith('~/'))
      ? path.posix.join(options.homeDir, inputPath.slice(1))
      : inputPath;
  const absoluteSandboxPath = (inputPath: string): string =>
    path.posix.isAbsolute(inputPath)
      ? inputPath
      : path.posix.join(normalizedSandbox, inputPath);

  const writableAreas = [normalizedSandbox, ...writableRoots];
  const readableAreas = [...writableAreas, ...readableRoots];
  const assertAllowed = (
    sandboxPath: string,
    inputPath: string,
    allowedRoots: ReadonlyArray<string>,
    escapeMessage: string,
  ): string => {
    const normalizedPath = path.posix.normalize(sandboxPath);
    if (deniedRoots.some(root => isInsidePosixPath(root, normalizedPath))) {
      throw new Error(`Pi path is inside a denied root: ${inputPath}`);
    }
    if (!allowedRoots.some(root => isInsidePosixPath(root, normalizedPath))) {
      throw new Error(`Pi path ${escapeMessage}: ${inputPath}`);
    }
    return normalizedPath;
  };

  return {
    sandboxWorkDir: normalizedSandbox,
    readableSandboxRoots: readableRoots,
    writableSandboxRoots: writableRoots,
    deniedSandboxRoots: deniedRoots,
    toSandboxPath(inputPath: string) {
      return assertAllowed(
        absoluteSandboxPath(expandHome(inputPath)),
        inputPath,
        writableAreas,
        'escapes the workspace',
      );
    },
    toReadableSandboxPath(inputPath: string) {
      return assertAllowed(
        absoluteSandboxPath(expandHome(inputPath)),
        inputPath,
        readableAreas,
        'escapes the workspace',
      );
    },
    assertSandboxPath(inputPath: string) {
      return assertAllowed(
        inputPath,
        inputPath,
        writableAreas,
        'escapes the workspace',
      );
    },
    assertReadableSandboxPath(inputPath: string) {
      return assertAllowed(
        inputPath,
        inputPath,
        readableAreas,
        'escapes the readable roots',
      );
    },
    isWorkspacePath(inputPath: string) {
      return isInsidePosixPath(
        normalizedSandbox,
        path.posix.normalize(inputPath),
      );
    },
    relativeDeniedRootsUnder(sandboxDir: string) {
      return deniedRoots
        .filter(root => isInsidePosixPath(sandboxDir, root))
        .map(root => path.posix.relative(sandboxDir, root));
    },
    toRelativePath(inputPath: string) {
      const sandboxPath = path.posix.isAbsolute(inputPath)
        ? path.posix.normalize(inputPath)
        : path.posix.join(
            normalizedSandbox,
            inputPath.split(path.sep).join('/'),
          );
      const relative = path.posix.relative(normalizedSandbox, sandboxPath);
      return relative || '.';
    },
  };
}
