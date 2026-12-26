const DEFAULT_MAX_PATTERN_LENGTH = 4096;
const DEFAULT_MAX_SEGMENTS = 64;
const DEFAULT_MAX_EXPANDED_PATTERNS = 16;
const DEFAULT_MAX_STEPS = 2_000_000;

/**
 * Options for compiling a bounded, non-backtracking glob matcher.
 */
export type GlobMatcherOptions = {
  /**
   * Glob pattern to compile.
   */
  readonly pattern: string;

  /**
   * Whether to expand top-level `{a,b}` brace groups. Defaults to `false`,
   * treating braces as literal characters.
   */
  readonly braceExpansion?: boolean;

  /**
   * Whether `\` escapes the following character as a literal (for example
   * `\*`, `\?`, `\[`, `\\`). Defaults to `false`.
   */
  readonly backslashEscapes?: boolean;

  /**
   * Maximum pattern length in UTF-16 code units. Defaults to 4096.
   */
  readonly maxPatternLength?: number;

  /**
   * Maximum normalized path segments per pattern. Defaults to 64.
   */
  readonly maxSegments?: number;

  /**
   * Maximum expanded patterns when `braceExpansion` is enabled. Defaults to 16.
   */
  readonly maxExpandedPatterns?: number;

  /**
   * Cumulative work-step budget shared across all `match()` calls on this
   * matcher, including non-matches. Defaults to 500_000.
   */
  readonly maxSteps?: number;
};

/**
 * Compiled, work-bounded glob matcher for relative POSIX file paths.
 */
export type GlobMatcher = {
  /**
   * Tests a relative POSIX path against the compiled pattern, charging work
   * against the matcher's cumulative step budget. Returns `false` immediately
   * once the budget is exceeded.
   */
  match(options: { readonly path: string }): boolean;

  /**
   * Returns whether the cumulative work budget has been exceeded.
   */
  isBudgetExceeded(): boolean;
};

type CompiledGlobPattern =
  | {
      readonly kind: 'basename';
      readonly segment: string;
    }
  | {
      readonly kind: 'path';
      readonly segments: readonly string[];
      readonly previous: Uint8Array;
      readonly current: Uint8Array;
    };

type StepBudget = {
  steps: number;
  readonly maxSteps: number;
  exceeded: boolean;
};

/**
 * Collapses consecutive `*` wildcards within a single path segment.
 */
function collapseSegmentStars(options: {
  readonly segment: string;
  readonly backslashEscapes: boolean;
}): string {
  const { segment, backslashEscapes } = options;
  if (!segment.includes('**')) return segment;
  let out = '';
  let previousWasStar = false;
  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i];
    if (backslashEscapes && ch === '\\' && i + 1 < segment.length) {
      out += ch + segment[i + 1];
      previousWasStar = false;
      i += 1;
      continue;
    }
    if (ch === '*') {
      if (!previousWasStar) {
        out += ch;
        previousWasStar = true;
      }
    } else {
      out += ch;
      previousWasStar = false;
    }
  }
  return out;
}

/**
 * Expands top-level `{a,b}` brace groups in a glob pattern, rejecting
 * expansions that exceed `maxExpandedPatterns`.
 */
function expandBraces(options: {
  readonly pattern: string;
  readonly maxExpandedPatterns: number;
}): string[] {
  const { pattern, maxExpandedPatterns } = options;
  let results = [''];
  let index = 0;

  while (index < pattern.length) {
    const ch = pattern[index];
    if (ch === '{') {
      const close = pattern.indexOf('}', index + 1);
      if (close !== -1) {
        const alternatives = pattern.slice(index + 1, close).split(',');
        if (results.length * alternatives.length > maxExpandedPatterns) {
          throw new Error(
            `Glob pattern brace expansion exceeds the maximum of ${maxExpandedPatterns} patterns.`,
          );
        }
        const next: string[] = [];
        for (const prefix of results) {
          for (const alt of alternatives) {
            next.push(prefix + alt);
          }
        }
        results = next;
        index = close + 1;
        continue;
      }
    }
    for (let i = 0; i < results.length; i += 1) {
      results[i] += ch;
    }
    index += 1;
  }

  return results;
}

/**
 * Compiles one brace-free glob pattern into a basename or segment-DP matcher.
 */
function compileSinglePattern(options: {
  readonly pattern: string;
  readonly maxSegments: number;
  readonly backslashEscapes: boolean;
}): CompiledGlobPattern {
  const { pattern, maxSegments, backslashEscapes } = options;
  if (!pattern.includes('/')) {
    return {
      kind: 'basename',
      segment: collapseSegmentStars({ segment: pattern, backslashEscapes }),
    };
  }

  const rawSegments = pattern
    .split('/')
    .filter((segment, index, all) => segment !== '' || index < all.length - 1);
  const segments: string[] = [];
  for (const raw of rawSegments) {
    if (raw === '**') {
      if (segments[segments.length - 1] !== '**') {
        segments.push('**');
      }
    } else {
      segments.push(collapseSegmentStars({ segment: raw, backslashEscapes }));
    }
  }
  if (segments.length > maxSegments) {
    throw new Error(
      `Glob pattern exceeds the maximum of ${maxSegments} path segments.`,
    );
  }
  return {
    kind: 'path',
    segments,
    previous: new Uint8Array(segments.length + 1),
    current: new Uint8Array(segments.length + 1),
  };
}

/**
 * Returns the UTF-16 code-unit length (1 or 2) of the Unicode code point at
 * `index` in `value`.
 */
function codePointLength(options: {
  readonly value: string;
  readonly index: number;
}): number {
  const codePoint = options.value.codePointAt(options.index);
  return codePoint !== undefined && codePoint > 0xffff ? 2 : 1;
}

/**
 * Matches one path segment against one glob segment (`*` and `?`) while
 * charging every iteration against `budget`.
 */
function matchesGlobSegmentBounded(options: {
  readonly pattern: string;
  readonly candidate: string;
  readonly budget: StepBudget;
  readonly backslashEscapes: boolean;
}): boolean {
  const { pattern, candidate, budget, backslashEscapes } = options;
  let p = 0;
  let c = 0;
  let starP = -1;
  let starC = 0;

  while (c < candidate.length) {
    budget.steps += 1;
    if (budget.steps > budget.maxSteps) {
      budget.exceeded = true;
      return false;
    }
    if (p < pattern.length) {
      if (backslashEscapes && pattern[p] === '\\' && p + 1 < pattern.length) {
        if (pattern.codePointAt(p + 1) === candidate.codePointAt(c)) {
          p += 1 + codePointLength({ value: pattern, index: p + 1 });
          c += codePointLength({ value: candidate, index: c });
          continue;
        }
      } else if (pattern[p] === '*') {
        while (p < pattern.length && pattern[p] === '*') p += 1;
        if (p === pattern.length) return true;
        starP = p;
        starC = c;
        continue;
      } else if (pattern[p] === '?') {
        p += 1;
        c += codePointLength({ value: candidate, index: c });
        continue;
      } else if (pattern.codePointAt(p) === candidate.codePointAt(c)) {
        p += codePointLength({ value: pattern, index: p });
        c += codePointLength({ value: candidate, index: c });
        continue;
      }
    }
    if (starP === -1) return false;
    starC += codePointLength({ value: candidate, index: starC });
    c = starC;
    p = starP;
  }

  while (p < pattern.length && pattern[p] === '*') p += 1;
  return p === pattern.length;
}

/**
 * Evaluates a single compiled glob pattern against a relative POSIX path while
 * charging work against `budget`.
 */
function matchCompiledPattern(options: {
  readonly compiled: CompiledGlobPattern;
  readonly path: string;
  readonly budget: StepBudget;
  readonly backslashEscapes: boolean;
}): boolean {
  const { compiled, path, budget, backslashEscapes } = options;
  if (budget.exceeded) return false;

  if (compiled.kind === 'basename') {
    const candidate = path.slice(path.lastIndexOf('/') + 1);
    return matchesGlobSegmentBounded({
      pattern: compiled.segment,
      candidate,
      budget,
      backslashEscapes,
    });
  }

  const { segments } = compiled;
  let previous = compiled.previous;
  let current = compiled.current;
  const parts = path === '' ? [] : path.split('/');

  previous.fill(0);
  previous[0] = 1;
  for (let i = 0; i < segments.length; i += 1) {
    previous[i + 1] = previous[i] === 1 && segments[i] === '**' ? 1 : 0;
  }

  for (const part of parts) {
    current.fill(0);
    let anyAlive = false;
    for (let i = 0; i < segments.length; i += 1) {
      budget.steps += 1;
      if (budget.steps > budget.maxSteps) {
        budget.exceeded = true;
        return false;
      }
      if (segments[i] === '**') {
        const alive = current[i] === 1 || previous[i + 1] === 1;
        current[i + 1] = alive ? 1 : 0;
        if (alive) anyAlive = true;
      } else if (previous[i] === 1) {
        const matched = matchesGlobSegmentBounded({
          pattern: segments[i],
          candidate: part,
          budget,
          backslashEscapes,
        });
        if (budget.exceeded) return false;
        if (matched) {
          current[i + 1] = 1;
          anyAlive = true;
        }
      }
    }
    if (!anyAlive) return false;
    const swap = previous;
    previous = current;
    current = swap;
  }

  return previous[segments.length] === 1;
}

/**
 * Compiles a non-backtracking, work-bounded glob matcher for relative POSIX
 * file paths.
 *
 * Supports `*` and `?` within a segment, `**` across any number of segments,
 * basename matching for patterns without `/`, and optional top-level `{a,b}`
 * brace expansion. Never compiles untrusted patterns into a JavaScript `RegExp`.
 */
export function createGlobMatcher(options: GlobMatcherOptions): GlobMatcher {
  const {
    pattern,
    braceExpansion = false,
    backslashEscapes = false,
    maxPatternLength = DEFAULT_MAX_PATTERN_LENGTH,
    maxSegments = DEFAULT_MAX_SEGMENTS,
    maxExpandedPatterns = DEFAULT_MAX_EXPANDED_PATTERNS,
    maxSteps = DEFAULT_MAX_STEPS,
  } = options;

  if (pattern.length > maxPatternLength) {
    throw new Error(
      `Glob pattern exceeds the maximum length of ${maxPatternLength} characters.`,
    );
  }

  const expanded = braceExpansion
    ? expandBraces({ pattern, maxExpandedPatterns })
    : [pattern];
  const compiledPatterns = expanded.map(item =>
    compileSinglePattern({ pattern: item, maxSegments, backslashEscapes }),
  );
  const budget: StepBudget = {
    steps: 0,
    maxSteps: Math.max(1, Math.floor(maxSteps)),
    exceeded: false,
  };

  return {
    match({ path }) {
      if (budget.exceeded) return false;
      for (const compiled of compiledPatterns) {
        if (
          matchCompiledPattern({ compiled, path, budget, backslashEscapes })
        ) {
          return true;
        }
        if (budget.exceeded) return false;
      }
      return false;
    },
    isBudgetExceeded() {
      return budget.exceeded;
    },
  };
}
