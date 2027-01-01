/**
 * Read-only guard for the battle.training MCP example.
 *
 * The hosted battle.training MCP server exposes both public read tools
 * (rules, ladders, live matches) and account/write tools (creating bots,
 * uploading controllers). This example only ever hands the model tools
 * from the allowlist below, so running it creates no account and writes
 * nothing, even though the server offers write tools.
 */

// Public read tools, verified against the live server's tool listing.
// Anything not in this list is dropped, even if the server offers it.
export const READ_ONLY_TOOLS = [
  'get_started',
  'get_rules',
  'list_ladders',
  'get_ladder',
  'get_live',
] as const;

export type ReadOnlyToolName = (typeof READ_ONLY_TOOLS)[number];

export function isReadOnlyTool(name: string): name is ReadOnlyToolName {
  return (READ_ONLY_TOOLS as readonly string[]).includes(name);
}

/**
 * Return a copy of `tools` containing only allowlisted read-only tools.
 *
 * The allowlist is the guard: a discovered tool that is not in
 * READ_ONLY_TOOLS (for example a write tool such as `create_account` or
 * `upload_version`) is never passed to the model, and an allowlisted tool
 * the server no longer offers is simply absent instead of guessed.
 */
export function selectReadOnlyTools<T>(
  tools: Record<string, T>,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(tools).filter(([name]) => isReadOnlyTool(name)),
  );
}
