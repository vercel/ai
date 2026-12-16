/**
 * Harnesses a chat can run on, in the order the app offers them.
 */
export const HARNESSES = [
  { name: 'ai-sdk', label: 'AI SDK' },
  { name: 'claude-code', label: 'Claude Code' },
  { name: 'codex', label: 'Codex' },
  { name: 'fx', label: 'fx' },
  { name: 'opencode', label: 'OpenCode' },
  { name: 'pi', label: 'Pi' },
] as const;

/**
 * Name of a harness a chat can run on.
 */
export type HarnessName = (typeof HARNESSES)[number]['name'];

export const AGENT_CONFIGURATIONS = Object.assign(
  Object.create(null) as object,
  {
    basic: { name: 'basic', label: 'Basic' },
    'builtin-tool-approval': {
      name: 'builtin-tool-approval',
      label: 'Built-in Tool Approval',
    },
    'mcp-context7': { name: 'mcp-context7', label: 'MCP (context7)' },
    'weather-tool-approval': {
      name: 'weather-tool-approval',
      label: 'Weather Tool Approval',
    },
    'stock-price-skill': {
      name: 'stock-price-skill',
      label: 'Stock Price Skill',
    },
    'ai-sdk-coding': {
      name: 'ai-sdk-coding',
      label: 'AI SDK Coding',
    },
    'recipe-structured-output': {
      name: 'recipe-structured-output',
      label: 'Recipe Structured Output',
    },
  } as const,
);

export type AgentConfigurationName = keyof typeof AGENT_CONFIGURATIONS;

export function isAgentConfigurationName(
  value: unknown,
): value is AgentConfigurationName {
  return (
    typeof value === 'string' && Object.hasOwn(AGENT_CONFIGURATIONS, value)
  );
}

const DEFAULT_HARNESS: HarnessName = 'fx';

const DEFAULT_CONFIGURATION: AgentConfigurationName = 'basic';

const HARNESS_PREFERENCE_STORAGE_KEY = 'durable-harness-preferred-harness';

const CONFIGURATION_PREFERENCE_STORAGE_KEY =
  'durable-harness-preferred-configuration';

function chatHarnessStorageKeyFor({ chatId }: { chatId: string }): string {
  return `durable-harness-chat-harness:${chatId}`;
}

/**
 * Returns whether a value is the name of a harness a chat can run on.
 */
export function isHarnessName(value: unknown): value is HarnessName {
  return HARNESSES.some(({ name }) => name === value);
}

/**
 * Returns the user-facing label of a harness.
 */
export function getHarnessLabel({ harness }: { harness: HarnessName }): string {
  return HARNESSES.find(({ name }) => name === harness)?.label ?? harness;
}

/**
 * Reads the harness that new sessions use by default from local storage, so
 * that the choice persists across browser sessions.
 */
export function readHarnessPreference(): HarnessName {
  const value = window.localStorage.getItem(HARNESS_PREFERENCE_STORAGE_KEY);
  return isHarnessName(value) ? value : DEFAULT_HARNESS;
}

/**
 * Writes the harness that new sessions use by default to local storage.
 */
export function writeHarnessPreference({
  harness,
}: {
  harness: HarnessName;
}): void {
  window.localStorage.setItem(HARNESS_PREFERENCE_STORAGE_KEY, harness);
}

/**
 * Reads the agent configuration that new sessions use by default from local
 * storage, so that the choice persists across browser sessions.
 */
export function readConfigurationPreference(): AgentConfigurationName {
  const value = window.localStorage.getItem(
    CONFIGURATION_PREFERENCE_STORAGE_KEY,
  );
  return isAgentConfigurationName(value) ? value : DEFAULT_CONFIGURATION;
}

/**
 * Writes the agent configuration that new sessions use by default to local
 * storage.
 */
export function writeConfigurationPreference({
  configuration,
}: {
  configuration: AgentConfigurationName;
}): void {
  window.localStorage.setItem(
    CONFIGURATION_PREFERENCE_STORAGE_KEY,
    configuration,
  );
}

/**
 * Reads the harness a chat runs on from session storage.
 */
export function readChatHarness({
  chatId,
}: {
  chatId: string;
}): HarnessName | undefined {
  const value = window.sessionStorage.getItem(
    chatHarnessStorageKeyFor({ chatId }),
  );
  return isHarnessName(value) ? value : undefined;
}

/**
 * Writes the harness a chat runs on to session storage.
 */
export function writeChatHarness({
  chatId,
  harness,
}: {
  chatId: string;
  harness: HarnessName;
}): void {
  window.sessionStorage.setItem(chatHarnessStorageKeyFor({ chatId }), harness);
}

/**
 * Removes the harness a chat runs on from session storage.
 */
export function clearChatHarness({ chatId }: { chatId: string }): void {
  window.sessionStorage.removeItem(chatHarnessStorageKeyFor({ chatId }));
}
