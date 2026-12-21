import type { ToolSet } from '@ai-sdk/provider-utils';
import { NoSuchToolError } from 'ai';
import type { HarnessV2BuiltinToolSet } from '../../../v2/harness-v2-builtin-tool';

/**
 * Resolved tool filtering for a `HarnessV2` turn.
 */
export type ResolvedHarnessV2ToolFiltering<TUserTools extends ToolSet> = {
  /**
   * Filtered host tools available to the harness for the turn.
   */
  readonly activeUserTools: TUserTools;

  /**
   * Effective active built-in tool names when at least one built-in tool is
   * disabled for the turn. Omitted when all built-in tools are active.
   */
  readonly activeBuiltinToolNames?: ReadonlyArray<string>;
};

/**
 * Validates `activeTools` and `inactiveTools` against the agent's combined
 * built-in and host tools, returning the effective active host tools and, when
 * any built-in tool is disabled, the effective active built-in tool names.
 */
export function resolveHarnessV2ToolFiltering<
  TUserTools extends ToolSet,
>(options: {
  /**
   * Built-in tools declared by the harness adapter.
   */
  builtinTools: HarnessV2BuiltinToolSet;

  /**
   * Host tools configured on the agent.
   */
  userTools: TUserTools;

  /**
   * Optional allowlist of tool names (host and/or built-in).
   * Mutually exclusive with `inactiveTools`.
   */
  activeTools?: ReadonlyArray<string>;

  /**
   * Optional denylist of tool names (host and/or built-in).
   * Mutually exclusive with `activeTools`.
   */
  inactiveTools?: ReadonlyArray<string>;
}): ResolvedHarnessV2ToolFiltering<TUserTools> {
  if (
    options.activeTools !== undefined &&
    options.inactiveTools !== undefined
  ) {
    throw new Error(
      'HarnessAgent: pass either `activeTools` or `inactiveTools`, not both.',
    );
  }

  const builtinToolNames = Object.keys(options.builtinTools);
  const userToolNames = Object.keys(options.userTools);
  const availableToolNames = [...builtinToolNames, ...userToolNames];
  const availableToolSet = new Set(availableToolNames);

  const activeTools = dedupeToolNames({ toolNames: options.activeTools });
  const inactiveTools = dedupeToolNames({ toolNames: options.inactiveTools });
  const requestedToolNames = activeTools ?? inactiveTools;

  if (requestedToolNames != null) {
    for (const toolName of requestedToolNames) {
      if (!availableToolSet.has(toolName)) {
        throw new NoSuchToolError({
          toolName,
          availableTools: availableToolNames,
        });
      }
    }
  }

  const activeSet = activeTools != null ? new Set(activeTools) : undefined;
  const inactiveSet =
    inactiveTools != null ? new Set(inactiveTools) : undefined;

  const activeUserToolNames =
    activeSet != null
      ? userToolNames.filter(name => activeSet.has(name))
      : inactiveSet != null
        ? userToolNames.filter(name => !inactiveSet.has(name))
        : userToolNames;

  const activeBuiltinToolNames =
    activeSet != null
      ? builtinToolNames.filter(name => activeSet.has(name))
      : inactiveSet != null
        ? builtinToolNames.filter(name => !inactiveSet.has(name))
        : builtinToolNames;

  const hasDisabledBuiltins =
    activeBuiltinToolNames.length < builtinToolNames.length;

  const activeUserTools = filterToolSet({
    tools: options.userTools,
    toolNames: activeUserToolNames,
  });
  if (hasDisabledBuiltins) {
    return { activeUserTools, activeBuiltinToolNames };
  }
  return { activeUserTools };
}

/**
 * Deduplicates a list of tool names while preserving order.
 */
function dedupeToolNames(options: {
  toolNames?: ReadonlyArray<string>;
}): ReadonlyArray<string> | undefined {
  return options.toolNames == null
    ? undefined
    : Array.from(new Set(options.toolNames));
}

/**
 * Returns a copy of `tools` containing only the given `toolNames`.
 */
function filterToolSet<TUserTools extends ToolSet>(options: {
  tools: TUserTools;
  toolNames: ReadonlyArray<string>;
}): TUserTools {
  const allowed = new Set(options.toolNames);
  const filtered: Record<string, ToolSet[string]> = Object.create(null);
  for (const [name, tool] of Object.entries(options.tools)) {
    if (allowed.has(name)) {
      filtered[name] = tool;
    }
  }
  return filtered as TUserTools;
}
