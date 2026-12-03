import {
  DEFAULT_HARNESSES,
  DEFAULT_SCENARIO,
  isHarnessId,
  isScenarioId,
  MAX_COLUMNS,
  MIN_COLUMNS,
  type HarnessId,
  type ScenarioId,
} from '@/lib/harness-config';

export type ArenaColumn = {
  readonly id: string;
  readonly chatId: string;
  readonly harness: HarnessId;
};

export type StoredArenaState = {
  readonly scenario: ScenarioId;
  readonly hasStarted: boolean;
  readonly columns: ArenaColumn[];
  readonly selectedColumnIds: string[];
};

const STORAGE_KEY = 'harness-arena:state';

export function createInitialArenaState(): StoredArenaState {
  const columns: ArenaColumn[] = DEFAULT_HARNESSES.map(harness => ({
    id: crypto.randomUUID(),
    chatId: crypto.randomUUID(),
    harness,
  }));
  return {
    scenario: DEFAULT_SCENARIO,
    hasStarted: false,
    columns,
    selectedColumnIds: columns.map(column => column.id),
  };
}

function isArenaColumn(value: unknown): value is ArenaColumn {
  if (typeof value !== 'object' || value == null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.chatId === 'string' &&
    isHarnessId(record.harness)
  );
}

export function readStoredArenaState(): StoredArenaState | undefined {
  if (typeof window === 'undefined') return undefined;
  const text = window.sessionStorage.getItem(STORAGE_KEY);
  if (text == null) return undefined;
  try {
    const value = JSON.parse(text) as Partial<StoredArenaState>;
    if (
      !isScenarioId(value.scenario) ||
      typeof value.hasStarted !== 'boolean' ||
      !Array.isArray(value.columns) ||
      value.columns.length < MIN_COLUMNS ||
      value.columns.length > MAX_COLUMNS ||
      !value.columns.every(isArenaColumn)
    ) {
      return undefined;
    }
    const columnIds = new Set(value.columns.map(column => column.id));
    const selectedColumnIds = Array.isArray(value.selectedColumnIds)
      ? value.selectedColumnIds.filter(
          (id): id is string => typeof id === 'string' && columnIds.has(id),
        )
      : value.columns.map(column => column.id);
    return {
      scenario: value.scenario,
      hasStarted: value.hasStarted,
      columns: value.columns,
      selectedColumnIds,
    };
  } catch {
    return undefined;
  }
}

export function writeStoredArenaState({
  state,
}: {
  state: StoredArenaState;
}): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
