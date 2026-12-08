import type { HarnessV2CanonicalToolCall } from '../../../v2';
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
  expandPolicyGlobPattern,
  matchPosixGlob,
  normalizeToolFilePath,
} from './match-file-path-glob';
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
 * Evaluates one or more target file paths against a file category policy and
 * aggregates per-path decisions with most-restrictive-wins.
 */
async function evaluateFilePathCategory(options: {
  filePaths: readonly string[];
  categoryPolicy: NormalizedFilePathCategoryPolicy;
  getWorkDir: () => Promise<string>;
  getHomeDir: () => Promise<string | undefined>;
}): Promise<ResolvedToolApprovalStatus> {
  const { filePaths, categoryPolicy, getWorkDir, getHomeDir } = options;
  if (filePaths.length === 0 || categoryPolicy.rules.length === 0) {
    return categoryPolicy.status;
  }

  const needsHomeDir =
    categoryPolicy.rules.some(rule => rule.path.startsWith('$HOME/')) ||
    filePaths.some(filePath => filePath === '~' || filePath.startsWith('~/'));

  const [workDir, homeDir] = await Promise.all([
    getWorkDir(),
    needsHomeDir ? getHomeDir() : Promise.resolve(undefined),
  ]);

  const statuses: ResolvedToolApprovalStatus[] = [];
  for (const filePath of filePaths) {
    const normalizedPath = normalizeToolFilePath({
      filePath,
      workDir,
      homeDir,
    });
    if (normalizedPath == null) {
      statuses.push(categoryPolicy.status);
      continue;
    }

    let decision = categoryPolicy.status;
    for (const rule of categoryPolicy.rules) {
      const expandedPattern = expandPolicyGlobPattern({
        pattern: rule.path,
        workDir,
        homeDir,
      });
      if (
        expandedPattern != null &&
        matchPosixGlob({ path: normalizedPath, pattern: expandedPattern })
      ) {
        decision = rule.status;
      }
    }
    statuses.push(decision);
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
}): Promise<ResolvedToolApprovalStatus> {
  const { policy, canonicalTool, getWorkDir, getHomeDir } = options;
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
          fileReads: { status: 'approved' },
          fileEdits: {
            status: 'approved',
            rules: [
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
          fileReads: { status: 'approved' },
        },
      };
    default:
      throw new Error(
        `HarnessAgent: invalid \`permissionMode\` value '${String(options.permissionMode)}'.`,
      );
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
}): NormalizedBuiltinToolApprovalPolicy {
  const { builtinToolApprovalPolicy, permissionMode } = options;
  if (permissionMode !== undefined) {
    console.warn(
      '[@ai-sdk/harness] HarnessAgent: `permissionMode` is deprecated with HarnessV2; use `builtinToolApprovalPolicy` instead.',
    );
    if (builtinToolApprovalPolicy !== undefined) {
      return validateBuiltinToolApprovalPolicy({
        policy: builtinToolApprovalPolicy,
      });
    }
    return validateBuiltinToolApprovalPolicy({
      policy: permissionModeToBuiltinToolApprovalPolicy({ permissionMode }),
    });
  }
  return validateBuiltinToolApprovalPolicy({
    policy: builtinToolApprovalPolicy,
  });
}
