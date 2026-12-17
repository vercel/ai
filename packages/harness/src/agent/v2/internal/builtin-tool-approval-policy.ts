import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import type {
  HarnessV2BuiltinToolSet,
  HarnessV2CanonicalToolCall,
} from '../../../v2';
import type {
  AbsoluteFilePathGlobPattern,
  BashCommandRule,
  BashCommandToken,
  BuiltinToolApprovalPolicy,
  FilePathRule,
} from '../../harness-agent-settings';
import type { HarnessAgentPermissionMode } from '../../harness-agent-types';
import {
  evaluateBashCommandPolicy,
  type NormalizedBashCommandCategoryPolicy,
  type NormalizedBashCommandRule,
  type NormalizedBashCommandToken,
} from './match-bash-command';
import {
  MAX_FILE_PATH_RULE_PATTERN_LENGTH,
  MAX_TOOL_FILE_PATH_LENGTH,
  expandPolicyGlobPattern,
  matchPosixGlob,
  normalizeToolFilePath,
} from './match-file-path-glob';
import { resolveSandboxCanonicalPaths } from './resolve-sandbox-canonical-paths';
import {
  normalizeApprovalStatusValue,
  type ResolvedToolApprovalStatus,
} from './tool-approval';

/**
 * Normalized file path rule ready for evaluation.
 */
export type NormalizedFilePathRule = {
  /**
   * Validated absolute glob pattern (`/...`, `$WORKDIR/...`, or `$HOME/...`).
   */
  readonly path: AbsoluteFilePathGlobPattern;

  /**
   * Normalized approval status applied when `path` matches.
   */
  readonly status: ResolvedToolApprovalStatus;
};

/**
 * Normalized file read or edit category policy.
 */
export type NormalizedFilePathCategoryPolicy = {
  /**
   * Default approval status when no rule matches.
   */
  readonly status: ResolvedToolApprovalStatus;

  /**
   * Ordered rules evaluated top-to-bottom; the last matching rule wins.
   */
  readonly rules: readonly NormalizedFilePathRule[];
};

/**
 * Validated and normalized `builtinToolApprovalPolicy`.
 */
export type NormalizedBuiltinToolApprovalPolicy = {
  /**
   * Default approval status for built-in tools not matched by an override
   * category.
   */
  readonly status: ResolvedToolApprovalStatus;

  /**
   * Normalized per-category overrides.
   */
  readonly overrides: {
    /**
     * Normalized shell command category policy, if configured.
     */
    readonly bashCommands?: NormalizedBashCommandCategoryPolicy;

    /**
     * Normalized file edit category policy, if configured.
     */
    readonly fileEdits?: NormalizedFilePathCategoryPolicy;

    /**
     * Normalized file read category policy, if configured.
     */
    readonly fileReads?: NormalizedFilePathCategoryPolicy;
  };
};

const APPROVAL_STATUS_SEVERITY: Record<
  ResolvedToolApprovalStatus['type'],
  number
> = {
  'not-applicable': 0,
  approved: 1,
  'user-approval': 2,
  denied: 3,
};

/**
 * Returns the most restrictive status from a non-empty list of resolved
 * approval statuses (`denied` > `user-approval` > `approved` >
 * `not-applicable`).
 */
export function mostRestrictiveApprovalStatus(options: {
  /**
   * Candidate approval statuses to aggregate.
   */
  statuses: readonly ResolvedToolApprovalStatus[];
}): ResolvedToolApprovalStatus {
  const { statuses } = options;
  let winner = statuses[0];
  for (let i = 1; i < statuses.length; i += 1) {
    if (
      APPROVAL_STATUS_SEVERITY[statuses[i].type] >
      APPROVAL_STATUS_SEVERITY[winner.type]
    ) {
      winner = statuses[i];
    }
  }
  return winner;
}

/**
 * Asserts that `value` is a non-null plain object.
 */
function assertPlainObject(options: {
  value: unknown;
  path: string;
}): Record<string, unknown> {
  const { value, path } = options;
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`HarnessAgent: \`${path}\` must be an object.`);
  }
  return value as Record<string, unknown>;
}

/**
 * Asserts that `object` contains no keys outside `allowed`.
 */
function assertAllowedKeys(options: {
  object: Record<string, unknown>;
  allowed: ReadonlySet<string>;
  path: string;
}): void {
  const { object, allowed, path } = options;
  const unsupported = Reflect.ownKeys(object).find(
    key => typeof key !== 'string' || !allowed.has(key),
  );
  if (unsupported !== undefined) {
    throw new Error(
      `HarnessAgent: \`${path}.${String(unsupported)}\` is not supported.`,
    );
  }
}

/**
 * Validates that a file path glob pattern starts with `/`, `$WORKDIR/`, or
 * `$HOME/` and uses POSIX separators.
 */
function validateFilePathPattern(options: {
  value: unknown;
  path: string;
}): AbsoluteFilePathGlobPattern {
  const { value, path } = options;
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`HarnessAgent: \`${path}\` must be a non-empty string.`);
  }
  if (value.length > MAX_FILE_PATH_RULE_PATTERN_LENGTH) {
    throw new Error(
      `HarnessAgent: \`${path}\` exceeds the maximum length of ${MAX_FILE_PATH_RULE_PATTERN_LENGTH} characters.`,
    );
  }
  if (value.includes('\0') || value.includes('\\')) {
    throw new Error(
      `HarnessAgent: \`${path}\` must use POSIX path separators and must not contain NUL.`,
    );
  }
  const hasValidPrefix =
    value.startsWith('/') ||
    (value.startsWith('$WORKDIR/') && value.length > '$WORKDIR/'.length) ||
    (value.startsWith('$HOME/') && value.length > '$HOME/'.length);
  if (!hasValidPrefix) {
    throw new Error(
      `HarnessAgent: \`${path}\` must start with '/', '$WORKDIR/', or '$HOME/'.`,
    );
  }
  return value as AbsoluteFilePathGlobPattern;
}

/**
 * Validates and normalizes a `fileReads` or `fileEdits` category policy.
 */
function validateFilePathCategory(options: {
  value: unknown;
  path: string;
}): NormalizedFilePathCategoryPolicy {
  const { value, path } = options;
  const object = assertPlainObject({ value, path });
  assertAllowedKeys({
    object,
    allowed: new Set(['status', 'rules']),
    path,
  });

  const status = normalizeApprovalStatusValue({
    value: object.status,
    path: `${path}.status`,
  });

  const rules: NormalizedFilePathRule[] = [];
  if (object.rules !== undefined) {
    if (!Array.isArray(object.rules)) {
      throw new Error(`HarnessAgent: \`${path}.rules\` must be an array.`);
    }
    for (let i = 0; i < object.rules.length; i += 1) {
      const rulePath = `${path}.rules[${i}]`;
      const ruleObject = assertPlainObject({
        value: object.rules[i] as FilePathRule,
        path: rulePath,
      });
      assertAllowedKeys({
        object: ruleObject,
        allowed: new Set(['path', 'status']),
        path: rulePath,
      });
      rules.push({
        path: validateFilePathPattern({
          value: ruleObject.path,
          path: `${rulePath}.path`,
        }),
        status: normalizeApprovalStatusValue({
          value: ruleObject.status,
          path: `${rulePath}.status`,
        }),
      });
    }
  }

  return { status, rules };
}

/**
 * Validates and normalizes a single `BashCommandToken` into an array of
 * non-empty string alternatives.
 */
function validateBashCommandToken(options: {
  value: unknown;
  path: string;
}): NormalizedBashCommandToken {
  const { value, path } = options;
  if (typeof value === 'string') {
    if (value.length === 0) {
      throw new Error(`HarnessAgent: \`${path}\` must not be empty.`);
    }
    return [value];
  }
  if (Array.isArray(value) && value.length > 0) {
    const normalized: string[] = [];
    for (let i = 0; i < value.length; i += 1) {
      const entry = value[i];
      if (typeof entry !== 'string' || entry.length === 0) {
        throw new Error(
          `HarnessAgent: \`${path}[${i}]\` must be a non-empty string.`,
        );
      }
      normalized.push(entry);
    }
    return normalized;
  }
  throw new Error(
    `HarnessAgent: \`${path}\` must be a non-empty string or non-empty array of strings.`,
  );
}

/**
 * Validates and normalizes a non-empty `prefix` or `exact` token array.
 */
function validateBashCommandTokens(options: {
  value: unknown;
  path: string;
}): readonly NormalizedBashCommandToken[] {
  const { value, path } = options;
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(
      `HarnessAgent: \`${path}\` must be a non-empty array of command tokens.`,
    );
  }
  return value.map((token, index) =>
    validateBashCommandToken({
      value: token as BashCommandToken,
      path: `${path}[${index}]`,
    }),
  );
}

/**
 * Validates and normalizes a `bashCommands` category policy.
 */
function validateBashCommandCategory(options: {
  value: unknown;
  path: string;
}): NormalizedBashCommandCategoryPolicy {
  const { value, path } = options;
  const object = assertPlainObject({ value, path });
  assertAllowedKeys({
    object,
    allowed: new Set(['status', 'rules']),
    path,
  });

  const status = normalizeApprovalStatusValue({
    value: object.status,
    path: `${path}.status`,
  });

  const rules: NormalizedBashCommandRule[] = [];
  if (object.rules !== undefined) {
    if (!Array.isArray(object.rules)) {
      throw new Error(`HarnessAgent: \`${path}.rules\` must be an array.`);
    }
    for (let i = 0; i < object.rules.length; i += 1) {
      const rulePath = `${path}.rules[${i}]`;
      const ruleObject = assertPlainObject({
        value: object.rules[i] as BashCommandRule,
        path: rulePath,
      });
      assertAllowedKeys({
        object: ruleObject,
        allowed: new Set(['prefix', 'exact', 'status']),
        path: rulePath,
      });
      const hasPrefix = ruleObject.prefix !== undefined;
      const hasExact = ruleObject.exact !== undefined;
      if (hasPrefix === hasExact) {
        throw new Error(
          `HarnessAgent: \`${rulePath}\` must specify exactly one of \`prefix\` or \`exact\`.`,
        );
      }
      rules.push({
        matchType: hasPrefix ? 'prefix' : 'exact',
        tokens: validateBashCommandTokens({
          value: hasPrefix ? ruleObject.prefix : ruleObject.exact,
          path: `${rulePath}.${hasPrefix ? 'prefix' : 'exact'}`,
        }),
        status: normalizeApprovalStatusValue({
          value: ruleObject.status,
          path: `${rulePath}.status`,
        }),
      });
    }
  }

  return { status, rules };
}

/**
 * Validates and normalizes `builtinToolApprovalPolicy`.
 *
 * When `policy` is `undefined`, returns `{ status: { type: 'not-applicable' },
 * overrides: {} }` so unconfigured agents preserve the default behavior of
 * running built-in tools without emitting approval events.
 */
export function validateBuiltinToolApprovalPolicy(options: {
  /**
   * Raw `builtinToolApprovalPolicy` setting passed to `HarnessAgent`.
   */
  policy?: BuiltinToolApprovalPolicy;
}): NormalizedBuiltinToolApprovalPolicy {
  const { policy } = options;
  if (policy === undefined) {
    return {
      status: { type: 'not-applicable' },
      overrides: {},
    };
  }

  const object = assertPlainObject({
    value: policy,
    path: 'builtinToolApprovalPolicy',
  });
  assertAllowedKeys({
    object,
    allowed: new Set(['status', 'overrides']),
    path: 'builtinToolApprovalPolicy',
  });

  const status = normalizeApprovalStatusValue({
    value: object.status,
    path: 'builtinToolApprovalPolicy.status',
  });

  const overrides: {
    bashCommands?: NormalizedBashCommandCategoryPolicy;
    fileEdits?: NormalizedFilePathCategoryPolicy;
    fileReads?: NormalizedFilePathCategoryPolicy;
  } = {};

  if (object.overrides !== undefined) {
    const overridesObject = assertPlainObject({
      value: object.overrides,
      path: 'builtinToolApprovalPolicy.overrides',
    });
    assertAllowedKeys({
      object: overridesObject,
      allowed: new Set(['bashCommands', 'fileEdits', 'fileReads']),
      path: 'builtinToolApprovalPolicy.overrides',
    });
    if (overridesObject.bashCommands !== undefined) {
      overrides.bashCommands = validateBashCommandCategory({
        value: overridesObject.bashCommands,
        path: 'builtinToolApprovalPolicy.overrides.bashCommands',
      });
    }
    if (overridesObject.fileEdits !== undefined) {
      overrides.fileEdits = validateFilePathCategory({
        value: overridesObject.fileEdits,
        path: 'builtinToolApprovalPolicy.overrides.fileEdits',
      });
    }
    if (overridesObject.fileReads !== undefined) {
      overrides.fileReads = validateFilePathCategory({
        value: overridesObject.fileReads,
        path: 'builtinToolApprovalPolicy.overrides.fileReads',
      });
    }
  }

  return { status, overrides };
}

/**
 * Expands a raw tool file path to an uncollapsed absolute POSIX path so
 * `realpath` resolves `symlink/../target` against the symlink target rather
 * than lexically collapsing `..` first.
 */
function expandUncollapsedToolFilePath(options: {
  readonly filePath: string;
  readonly workDir: string;
  readonly homeDir?: string;
}): string | undefined {
  const { filePath, workDir, homeDir } = options;
  if (
    filePath.length === 0 ||
    filePath.length > MAX_TOOL_FILE_PATH_LENGTH ||
    filePath.includes('\0') ||
    filePath.includes('\\')
  ) {
    return undefined;
  }
  if (filePath === '~') {
    return homeDir;
  }
  if (filePath.startsWith('~/')) {
    if (homeDir == null) return undefined;
    const base = homeDir.endsWith('/') ? homeDir.slice(0, -1) : homeDir;
    return `${base}/${filePath.slice(2)}`;
  }
  if (filePath.startsWith('/')) {
    return filePath;
  }
  const base = workDir.endsWith('/') ? workDir.slice(0, -1) : workDir;
  return `${base}/${filePath}`;
}

/**
 * Evaluates one absolute file path against `categoryPolicy` using the supplied
 * `(workDir, homeDir)` roots.
 */
function evaluateSingleFilePath(options: {
  readonly filePath: string;
  readonly categoryPolicy: NormalizedFilePathCategoryPolicy;
  readonly workDir: string;
  readonly homeDir?: string;
}): ResolvedToolApprovalStatus {
  const { filePath, categoryPolicy, workDir, homeDir } = options;

  /*
   * Evaluate both an exact case-sensitive pass and a conservative folded pass.
   * In the folded pass, more-restrictive rules match case-insensitively (with
   * Unicode NFKC + case folding) so case variants cannot bypass deny or
   * user-approval rules on case-insensitive filesystems, while less-restrictive
   * rules still require an exact match so permissive rules never over-approve.
   */
  let exactDecision = categoryPolicy.status;
  let foldedDecision = categoryPolicy.status;

  for (const rule of categoryPolicy.rules) {
    const expandedPattern = expandPolicyGlobPattern({
      pattern: rule.path,
      workDir,
      homeDir,
    });
    if (expandedPattern == null) {
      if (
        APPROVAL_STATUS_SEVERITY[rule.status.type] >
        APPROVAL_STATUS_SEVERITY[foldedDecision.type]
      ) {
        foldedDecision = rule.status;
      }
      continue;
    }

    const exactMatch = matchPosixGlob({
      path: filePath,
      pattern: expandedPattern,
    });
    if (exactMatch) {
      exactDecision = rule.status;
    }

    const ruleIsMoreRestrictive =
      APPROVAL_STATUS_SEVERITY[rule.status.type] >
      APPROVAL_STATUS_SEVERITY[foldedDecision.type];

    if (ruleIsMoreRestrictive) {
      if (
        exactMatch ||
        matchPosixGlob({
          path: filePath,
          pattern: expandedPattern,
          caseInsensitive: true,
        })
      ) {
        foldedDecision = rule.status;
      }
    } else if (exactMatch) {
      foldedDecision = rule.status;
    }
  }

  return mostRestrictiveApprovalStatus({
    statuses: [exactDecision, foldedDecision],
  });
}

/**
 * Evaluates one or more target file paths against a file category policy and
 * aggregates per-path decisions with most-restrictive-wins.
 *
 * When `getSandboxSession` is provided, also canonicalizes `workDir`,
 * `homeDir`, and every target path inside the sandbox (following symlinks) and
 * takes the most restrictive outcome of the lexical and canonical evaluations.
 * Resolution failures (missing or unresolvable `$HOME` when `$HOME/` rules are
 * configured, dangling/looping symlinks, probe errors, or truncated output)
 * fail closed to the most restrictive status declared in the category.
 */
async function evaluateFilePathCategory(options: {
  filePaths: readonly string[];
  categoryPolicy: NormalizedFilePathCategoryPolicy;
  getWorkDir: () => Promise<string>;
  getHomeDir: () => Promise<string | undefined>;
  getSandboxSession?: () => Promise<SandboxSession>;
  abortSignal?: AbortSignal;
}): Promise<ResolvedToolApprovalStatus> {
  const {
    filePaths,
    categoryPolicy,
    getWorkDir,
    getHomeDir,
    getSandboxSession,
    abortSignal,
  } = options;
  if (filePaths.length === 0 || categoryPolicy.rules.length === 0) {
    return categoryPolicy.status;
  }

  const failClosedStatus = mostRestrictiveApprovalStatus({
    statuses: [
      categoryPolicy.status,
      ...categoryPolicy.rules.map(rule => rule.status),
    ],
  });

  const hasHomeRule = categoryPolicy.rules.some(rule =>
    rule.path.startsWith('$HOME/'),
  );
  const needsHomeDir =
    hasHomeRule ||
    filePaths.some(filePath => filePath === '~' || filePath.startsWith('~/'));

  const [workDir, rawHomeDir] = await Promise.all([
    getWorkDir(),
    needsHomeDir
      ? Promise.resolve()
          .then(() => getHomeDir())
          .catch(() => undefined)
      : Promise.resolve(undefined),
  ]);
  const homeDir =
    rawHomeDir != null &&
    rawHomeDir.startsWith('/') &&
    !rawHomeDir.includes('\0') &&
    !rawHomeDir.includes('\\')
      ? rawHomeDir
      : undefined;

  if (hasHomeRule && homeDir == null) {
    return failClosedStatus;
  }

  const statuses: ResolvedToolApprovalStatus[] = [];
  const rawTargets: Array<string | undefined> = [];
  for (const filePath of filePaths) {
    const normalizedPath = normalizeToolFilePath({
      filePath,
      workDir,
      homeDir,
    });
    if (normalizedPath == null) {
      statuses.push(failClosedStatus);
      rawTargets.push(undefined);
      continue;
    }

    statuses.push(
      evaluateSingleFilePath({
        filePath: normalizedPath,
        categoryPolicy,
        workDir,
        homeDir,
      }),
    );
    rawTargets.push(
      expandUncollapsedToolFilePath({ filePath, workDir, homeDir }),
    );
  }

  if (getSandboxSession != null) {
    const validRawTargets = rawTargets.filter(
      (target): target is string => target != null,
    );
    if (validRawTargets.length > 0) {
      const sandbox = await getSandboxSession();
      const canonical = await resolveSandboxCanonicalPaths({
        sandbox,
        workDir,
        homeDir,
        targetPaths: validRawTargets,
        abortSignal,
      });
      if (canonical == null) {
        statuses.push(failClosedStatus);
      } else {
        for (const rawTarget of validRawTargets) {
          const canonicalTarget = canonical.targets[rawTarget];
          if (canonicalTarget == null) {
            statuses.push(failClosedStatus);
            continue;
          }
          statuses.push(
            evaluateSingleFilePath({
              filePath: canonicalTarget,
              categoryPolicy,
              workDir: canonical.workDir,
              homeDir: canonical.homeDir,
            }),
          );
        }
      }
    }
  }

  return mostRestrictiveApprovalStatus({ statuses });
}

/**
 * Evaluates a built-in tool call against the normalized
 * `builtinToolApprovalPolicy`.
 */
export async function evaluateBuiltinToolApprovalPolicy(options: {
  /**
   * Normalized policy configured on the agent.
   */
  policy: NormalizedBuiltinToolApprovalPolicy;

  /**
   * Resolved canonical tool metadata for this call, if any.
   */
  canonicalTool?: HarnessV2CanonicalToolCall;

  /**
   * Lazily resolves the session's absolute POSIX work directory.
   */
  getWorkDir: () => Promise<string>;

  /**
   * Lazily resolves the sandbox user's `$HOME` directory, if available.
   */
  getHomeDir: () => Promise<string | undefined>;

  /**
   * Optional lazy sandbox session resolver used to canonicalize symlinked file
   * paths when `fileReads` or `fileEdits` rules are configured.
   */
  getSandboxSession?: () => Promise<SandboxSession>;

  /**
   * Optional abort signal cancelling sandbox path canonicalization.
   */
  abortSignal?: AbortSignal;
}): Promise<ResolvedToolApprovalStatus> {
  const {
    policy,
    canonicalTool,
    getWorkDir,
    getHomeDir,
    getSandboxSession,
    abortSignal,
  } = options;
  if (canonicalTool == null) {
    return policy.status;
  }

  switch (canonicalTool.kind) {
    case 'readFile': {
      const categoryPolicy = policy.overrides.fileReads;
      if (categoryPolicy == null) return policy.status;
      return evaluateFilePathCategory({
        filePaths: [canonicalTool.filePath],
        categoryPolicy,
        getWorkDir,
        getHomeDir,
        getSandboxSession,
        abortSignal,
      });
    }
    case 'writeFile':
    case 'editFile':
    case 'deleteFile': {
      const categoryPolicy = policy.overrides.fileEdits;
      if (categoryPolicy == null) return policy.status;
      return evaluateFilePathCategory({
        filePaths: [canonicalTool.filePath],
        categoryPolicy,
        getWorkDir,
        getHomeDir,
        getSandboxSession,
        abortSignal,
      });
    }
    case 'patchFiles': {
      const categoryPolicy = policy.overrides.fileEdits;
      if (categoryPolicy == null) return policy.status;
      return evaluateFilePathCategory({
        filePaths: canonicalTool.filePaths,
        categoryPolicy,
        getWorkDir,
        getHomeDir,
        getSandboxSession,
        abortSignal,
      });
    }
    case 'shell': {
      const categoryPolicy = policy.overrides.bashCommands;
      if (categoryPolicy == null) return policy.status;
      return evaluateBashCommandPolicy({
        command: canonicalTool.command,
        categoryPolicy,
        combineStatuses: mostRestrictiveApprovalStatus,
      });
    }
    case 'listDirectory':
    case 'glob':
    case 'grep':
    case 'webSearch':
    case 'webFetch':
    case 'skill':
      return policy.status;
  }
}

/**
 * Converts a legacy `HarnessAgentPermissionMode` into an equivalent
 * `BuiltinToolApprovalPolicy`.
 */
function permissionModeToBuiltinToolApprovalPolicy(options: {
  /**
   * Legacy permission mode value to convert.
   */
  permissionMode: HarnessAgentPermissionMode;
}): BuiltinToolApprovalPolicy {
  switch (options.permissionMode) {
    case 'allow-all':
      return { status: 'approved' };
    case 'allow-edits':
      return {
        status: 'user-approval',
        overrides: {
          fileReads: {
            status: 'user-approval',
            rules: [{ path: '$WORKDIR/**', status: 'approved' }],
          },
          fileEdits: {
            status: 'user-approval',
            rules: [
              { path: '$WORKDIR/**', status: 'approved' },
              { path: '/**/AGENTS.md', status: 'user-approval' },
              { path: '/**/.agents/**', status: 'user-approval' },
            ],
          },
        },
      };
    case 'allow-reads':
      return {
        status: 'user-approval',
        overrides: {
          fileReads: {
            status: 'user-approval',
            rules: [{ path: '$WORKDIR/**', status: 'approved' }],
          },
        },
      };
    default:
      throw new Error(
        `HarnessAgent: invalid \`permissionMode\` value '${String(options.permissionMode)}'.`,
      );
  }
}

/**
 * Validates that every explicitly configured category override in
 * `policy.overrides` (`fileReads`, `fileEdits`, `bashCommands`) matches at
 * least one built-in tool declared by `builtinTools` via its
 * `canonicalTool.kind`. Emits a warning when a configured category cannot be
 * enforced by the harness.
 */
/**
 * Returns whether a category override's default status or any of its rules is
 * strictly more restrictive than `defaultStatus`.
 */
function isCategoryOverrideMoreRestrictive(options: {
  category: {
    readonly status: ResolvedToolApprovalStatus;
    readonly rules: ReadonlyArray<{
      readonly status: ResolvedToolApprovalStatus;
    }>;
  };
  defaultStatus: ResolvedToolApprovalStatus;
}): boolean {
  const { category, defaultStatus } = options;
  const baseline = APPROVAL_STATUS_SEVERITY[defaultStatus.type];
  if (APPROVAL_STATUS_SEVERITY[category.status.type] > baseline) {
    return true;
  }
  return category.rules.some(
    rule => APPROVAL_STATUS_SEVERITY[rule.status.type] > baseline,
  );
}

/**
 * Finds unsupported category overrides in `policy` relative to `builtinTools`,
 * returning each unsupported message along with whether that override is more
 * restrictive than `policy.status` (meaning ignoring it would fail open).
 */
function findUnsupportedBuiltinToolApprovalOverrides(options: {
  harnessId: string;
  builtinTools: HarnessV2BuiltinToolSet;
  policy: NormalizedBuiltinToolApprovalPolicy;
}): Array<{ message: string; isMoreRestrictive: boolean }> {
  const { harnessId, builtinTools, policy } = options;
  const kinds = new Set<string>();
  for (const tool of Object.values(builtinTools)) {
    const kind = tool.canonicalTool?.kind;
    if (kind != null) {
      kinds.add(kind);
    }
  }

  const hasShell = kinds.has('shell');
  const shellHint = hasShell
    ? ' Configure `overrides.bashCommands` instead.'
    : '';
  const unsupported: Array<{ message: string; isMoreRestrictive: boolean }> =
    [];

  if (policy.overrides.fileReads != null && !kinds.has('readFile')) {
    unsupported.push({
      message: `HarnessAgent: harness '${harnessId}' has no built-in file-read tool, so \`builtinToolApprovalPolicy.overrides.fileReads\` cannot be enforced.${shellHint}`,
      isMoreRestrictive: isCategoryOverrideMoreRestrictive({
        category: policy.overrides.fileReads,
        defaultStatus: policy.status,
      }),
    });
  }

  if (
    policy.overrides.fileEdits != null &&
    !kinds.has('writeFile') &&
    !kinds.has('editFile') &&
    !kinds.has('deleteFile') &&
    !kinds.has('patchFiles')
  ) {
    unsupported.push({
      message: `HarnessAgent: harness '${harnessId}' has no built-in file-edit tool, so \`builtinToolApprovalPolicy.overrides.fileEdits\` cannot be enforced.${shellHint}`,
      isMoreRestrictive: isCategoryOverrideMoreRestrictive({
        category: policy.overrides.fileEdits,
        defaultStatus: policy.status,
      }),
    });
  }

  if (policy.overrides.bashCommands != null && !hasShell) {
    unsupported.push({
      message: `HarnessAgent: harness '${harnessId}' has no built-in shell tool, so \`builtinToolApprovalPolicy.overrides.bashCommands\` cannot be enforced.`,
      isMoreRestrictive: isCategoryOverrideMoreRestrictive({
        category: policy.overrides.bashCommands,
        defaultStatus: policy.status,
      }),
    });
  }

  return unsupported;
}

/**
 * Returns an error message when an explicit `builtinToolApprovalPolicy`
 * contains an unsupported category override that is strictly more restrictive
 * than `policy.status` (which would otherwise fail open). Returns `undefined`
 * when all restrictive overrides are supported.
 */
export function getUnsupportedRestrictiveBuiltinToolApprovalPolicyError(options: {
  /**
   * Harness identifier, included in the error message.
   */
  harnessId: string;

  /**
   * Built-in tools declared by the harness adapter.
   */
  builtinTools: HarnessV2BuiltinToolSet;

  /**
   * Normalized `builtinToolApprovalPolicy` (when explicitly provided).
   */
  policy: NormalizedBuiltinToolApprovalPolicy;
}): string | undefined {
  return findUnsupportedBuiltinToolApprovalOverrides(options).find(
    entry => entry.isMoreRestrictive,
  )?.message;
}

/**
 * Emits a warning for each category override in `policy` that has no matching
 * built-in tool on the harness.
 */
export function warnUnsupportedBuiltinToolApprovalPolicy(options: {
  /**
   * Harness identifier, included in the warning message.
   */
  harnessId: string;

  /**
   * Built-in tools declared by the harness adapter.
   */
  builtinTools: HarnessV2BuiltinToolSet;

  /**
   * Normalized `builtinToolApprovalPolicy` (when explicitly provided).
   */
  policy: NormalizedBuiltinToolApprovalPolicy;
}): void {
  for (const entry of findUnsupportedBuiltinToolApprovalOverrides(options)) {
    console.warn(`[@ai-sdk/harness] ${entry.message}`);
  }
}

/**
 * Resolves the effective `NormalizedBuiltinToolApprovalPolicy` for a
 * `HarnessV2` agent, emitting a deprecation warning when legacy
 * `permissionMode` is passed and normalizing it when
 * `builtinToolApprovalPolicy` is omitted.
 */
export function resolveBuiltinToolApprovalPolicy(options: {
  /**
   * Explicit `builtinToolApprovalPolicy` setting, if provided.
   */
  builtinToolApprovalPolicy?: BuiltinToolApprovalPolicy;

  /**
   * Deprecated legacy `permissionMode` setting, if provided.
   */
  permissionMode?: HarnessAgentPermissionMode;

  /**
   * Harness identifier, used when validating category overrides against
   * `builtinTools`.
   */
  harnessId?: string;

  /**
   * Built-in tools declared by the harness adapter. When provided alongside an
   * explicit `builtinToolApprovalPolicy`, category overrides with no matching
   * built-in tool emit a warning.
   */
  builtinTools?: HarnessV2BuiltinToolSet;
}): NormalizedBuiltinToolApprovalPolicy {
  const { builtinToolApprovalPolicy, permissionMode, harnessId, builtinTools } =
    options;
  if (permissionMode !== undefined) {
    console.warn(
      '[@ai-sdk/harness] HarnessAgent: `permissionMode` is deprecated with HarnessV2; use `builtinToolApprovalPolicy` instead.',
    );
    if (builtinToolApprovalPolicy !== undefined) {
      const policy = validateBuiltinToolApprovalPolicy({
        policy: builtinToolApprovalPolicy,
      });
      if (builtinTools != null && harnessId != null) {
        warnUnsupportedBuiltinToolApprovalPolicy({
          harnessId,
          builtinTools,
          policy,
        });
      }
      return policy;
    }
    return validateBuiltinToolApprovalPolicy({
      policy: permissionModeToBuiltinToolApprovalPolicy({ permissionMode }),
    });
  }
  const policy = validateBuiltinToolApprovalPolicy({
    policy: builtinToolApprovalPolicy,
  });
  if (
    builtinToolApprovalPolicy !== undefined &&
    builtinTools != null &&
    harnessId != null
  ) {
    warnUnsupportedBuiltinToolApprovalPolicy({
      harnessId,
      builtinTools,
      policy,
    });
  }
  return policy;
}

/**
 * Whether `status` allows a built-in tool call to run without user approval
 * or denial.
 */
function isUnconditionallyApprovedStatus(
  status: ResolvedToolApprovalStatus,
): boolean {
  return status.type === 'not-applicable' || status.type === 'approved';
}

/**
 * Returns `true` when `policy` unconditionally approves every built-in tool
 * call (no default or override status or rule can require user approval or
 * deny a call).
 */
export function allowsUngatedBuiltinTools(options: {
  /**
   * Normalized `builtinToolApprovalPolicy`.
   */
  policy: NormalizedBuiltinToolApprovalPolicy;
}): boolean {
  const { policy } = options;
  if (!isUnconditionallyApprovedStatus(policy.status)) return false;

  const overrides = [
    policy.overrides.bashCommands,
    policy.overrides.fileEdits,
    policy.overrides.fileReads,
  ];
  for (const override of overrides) {
    if (override == null) continue;
    if (!isUnconditionallyApprovedStatus(override.status)) return false;
    for (const rule of override.rules) {
      if (!isUnconditionallyApprovedStatus(rule.status)) return false;
    }
  }
  return true;
}
