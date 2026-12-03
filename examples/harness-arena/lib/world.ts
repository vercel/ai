import type { World } from '@workflow/world';
import { createWorld as createLocalWorld } from '@workflow/world-local';
import { createWorld as createVercelWorld } from '@workflow/world-vercel';

export type WorldName = 'local' | 'vercel';

export function getWorldName(): WorldName {
  const name =
    process.env.HARNESS_WORLD || (process.env.VERCEL ? 'vercel' : 'local');
  if (name !== 'local' && name !== 'vercel') {
    throw new Error(`HARNESS_WORLD must be local or vercel (got ${name}).`);
  }
  return name;
}

const worldGlobal = globalThis as { __harnessArenaWorld?: World };

/*
 * Cache the World instance on `globalThis` so every compiled Next.js route
 * handler module graph in the same process shares one World.
 */
export function getWorld(): World {
  worldGlobal.__harnessArenaWorld ??=
    getWorldName() === 'vercel'
      ? createVercelWorld()
      : createLocalWorld({
          dataDir: process.env.WORKFLOW_LOCAL_DATA_DIR ?? '.workflow-data',
        });
  return worldGlobal.__harnessArenaWorld;
}
