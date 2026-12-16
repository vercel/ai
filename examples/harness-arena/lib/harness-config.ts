export const MIN_COLUMNS = 1;
export const MAX_COLUMNS = 4;

export const HARNESS_OPTIONS = [
  {
    id: 'fx',
    label: 'fx',
    iconSrc: '/harness-icons/fx.svg',
    invertInDark: true,
    wide: false,
  },
  {
    id: 'pi',
    label: 'Pi',
    iconSrc: '/harness-icons/pi.svg',
    invertInDark: false,
    wide: false,
  },
  {
    id: 'ai-sdk',
    label: 'AI SDK',
    iconSrc: '/harness-icons/ai-sdk.svg',
    invertInDark: true,
    wide: true,
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    iconSrc: '/harness-icons/opencode.svg',
    invertInDark: false,
    wide: false,
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    iconSrc: '/harness-icons/claude-code.svg',
    invertInDark: false,
    wide: false,
  },
  {
    id: 'codex',
    label: 'Codex',
    iconSrc: '/harness-icons/codex.svg',
    invertInDark: true,
    wide: false,
  },
] as const;

export type HarnessOption = (typeof HARNESS_OPTIONS)[number];
export type HarnessId = HarnessOption['id'];

export const SCENARIO_OPTIONS = [
  {
    id: 'basic',
    label: 'Basic',
    description: 'Clean durable harness with built-in tools only.',
  },
  {
    id: 'weather-tool-approval',
    label: 'Weather Tool Approval',
    description: 'Includes a weather host tool requiring user approval.',
  },
  {
    id: 'stock-price-skill',
    label: 'Stock Price Skill',
    description: 'Loads a local skill with fictional stock price files.',
  },
  {
    id: 'ai-sdk-coding',
    label: 'AI SDK Coding',
    description: 'Clones vercel/ai into the sandbox with repo instructions.',
  },
  {
    id: 'recipe-structured-output',
    label: 'Recipe Structured Output',
    description: 'Streams structured recipe JSON rendered as a recipe card.',
  },
  {
    id: 'mcp-context7',
    label: 'MCP (context7)',
    description: 'Connects to the remote Context7 MCP documentation server.',
  },
] as const;

export type ScenarioOption = (typeof SCENARIO_OPTIONS)[number];
export type ScenarioId = ScenarioOption['id'];

export const DEFAULT_HARNESSES: readonly HarnessId[] = ['fx', 'pi'];
export const DEFAULT_SCENARIO: ScenarioId = 'basic';

export function isHarnessId(value: unknown): value is HarnessId {
  return HARNESS_OPTIONS.some(option => option.id === value);
}

export function isScenarioId(value: unknown): value is ScenarioId {
  return SCENARIO_OPTIONS.some(option => option.id === value);
}

export function getHarnessOption({ id }: { id: HarnessId }): HarnessOption {
  return HARNESS_OPTIONS.find(option => option.id === id) ?? HARNESS_OPTIONS[0];
}

export function getScenarioOption({ id }: { id: ScenarioId }): ScenarioOption {
  return (
    SCENARIO_OPTIONS.find(option => option.id === id) ?? SCENARIO_OPTIONS[0]
  );
}

export function getHarnessApiBase({
  harness,
  scenario,
}: {
  harness: HarnessId;
  scenario: ScenarioId;
}): string {
  return `/api/harness/${harness}/${scenario}`;
}

export function pickNextHarness({
  existingHarnesses,
}: {
  existingHarnesses: readonly HarnessId[];
}): HarnessId {
  const unused = HARNESS_OPTIONS.find(
    option => !existingHarnesses.includes(option.id),
  );
  if (unused != null) {
    return unused.id;
  }
  return HARNESS_OPTIONS[existingHarnesses.length % HARNESS_OPTIONS.length].id;
}
