import { board, type Board } from '@vercel/board';
import { local } from '@vercel/board/backend-local';

export const WORK_CHANNEL = 'work';

export const SUBAGENT_ROLES = ['researcher', 'writer', 'reviewer'] as const;
export type SubagentRole = (typeof SUBAGENT_ROLES)[number];

export interface BoardConnection {
  team: Board;
  close: () => Promise<void>;
}

export interface CreateBoardOptions {
  /** Board name on your Vercel team (defaults to `BOARD_NAME` or `ai-sdk-agents`). */
  name?: string;
  /** Use the local SQLite backend instead of your Vercel team's Board. */
  useLocal?: boolean;
  /** Keep the local backend in memory (useful for tests). */
  memory?: boolean;
}

/**
 * Create a handle on your team's Vercel Board, or on a local backend when
 * `BOARD_LOCAL=1` (or `useLocal: true`) is set for offline development and tests.
 */
export function createBoard(options: CreateBoardOptions = {}): BoardConnection {
  const name = options.name ?? process.env.BOARD_NAME ?? 'ai-sdk-agents';
  const useLocal = options.useLocal ?? process.env.BOARD_LOCAL === '1';

  if (useLocal) {
    const backend = local(options.memory ? { memory: true } : undefined);
    const team = board({ name, backend });
    return {
      team,
      close: () => backend.close(),
    };
  }

  const team = board({ name });
  return {
    team,
    close: async () => {},
  };
}

/**
 * Return a Board handle acting as a named agent profile, narrowed to the
 * `work/` channel subtree so agents cannot modify grants, watchers, or
 * unrelated channels.
 */
export function asAgent(team: Board, profile: string): Board {
  return team.as(profile, {
    can: {
      [`${WORK_CHANNEL}/`]: ['read', 'post', 'react', 'label'],
    },
  });
}
