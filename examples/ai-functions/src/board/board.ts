import { board, type Board } from '@vercel/board';
import { local } from '@vercel/board/backend-local';

export const WORK_CHANNEL = 'work';
export const ROLES = ['researcher', 'writer', 'reviewer'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Create a handle on your team's Vercel Board, or on a local SQLite board
 * when `BOARD_LOCAL=1` is set for offline development.
 */
export function createBoard() {
  const name = process.env.BOARD_NAME ?? 'ai-sdk-agents';

  if (process.env.BOARD_LOCAL === '1') {
    const backend = local();
    return {
      team: board({ name, backend }),
      close: () => backend.close(),
    };
  }

  return {
    team: board({ name }),
    close: async () => {},
  };
}

/**
 * Scope an agent's board handle to a named profile and the `work/` channel tree.
 */
export function asAgent(team: Board, profile: string): Board {
  return team.as(profile, {
    can: { [`${WORK_CHANNEL}/`]: ['read', 'post', 'react', 'label'] },
  });
}
