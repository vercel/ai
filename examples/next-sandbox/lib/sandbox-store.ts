import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { safeParseJSON } from '@ai-sdk/provider-utils';
import * as z from 'zod/v4';
import type { SandboxProviderKey } from './providers';

const commandRecordSchema = z.object({
  id: z.string(),
  command: z.string(),
  workingDirectory: z.string().optional(),
  exitCode: z.number(),
  stdout: z.string(),
  stderr: z.string(),
  durationMs: z.number(),
  ranAt: z.string(),
});

const storedSandboxSchema = z.object({
  id: z.string(),
  provider: z.enum(['just-bash', 'vercel']),
  label: z.string().optional(),
  createdAt: z.string(),
  lastStatus: z.string(),
  ports: z.array(z.number()).optional(),
  networkPolicyMode: z.string().optional(),
  providerOptions: z.record(z.string(), z.unknown()).optional(),
  commands: z.array(commandRecordSchema),
});

const storeFileSchema = z.object({
  sandboxes: z.array(storedSandboxSchema),
});

export type CommandRecord = z.infer<typeof commandRecordSchema>;
export type StoredSandbox = z.infer<typeof storedSandboxSchema>;

const STORE_PATH = join(process.cwd(), '.sandboxes', 'store.json');
const MAX_STORED_COMMANDS = 100;

let writeQueue: Promise<void> = Promise.resolve();

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(fn, fn);
  writeQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function readStoreUnsafe(): Promise<{ sandboxes: StoredSandbox[] }> {
  let raw: string;
  try {
    raw = await readFile(STORE_PATH, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { sandboxes: [] };
    }
    throw error;
  }

  const parsed = await safeParseJSON({
    text: raw,
    schema: storeFileSchema,
  });
  if (!parsed.success) {
    return { sandboxes: [] };
  }
  return parsed.value;
}

async function writeStoreUnsafe(data: {
  sandboxes: StoredSandbox[];
}): Promise<void> {
  await mkdir(dirname(STORE_PATH), { recursive: true });
  const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  await rename(tmpPath, STORE_PATH);
}

export async function listStoredSandboxes(): Promise<StoredSandbox[]> {
  const store = await readStoreUnsafe();
  return store.sandboxes;
}

export async function getStoredSandbox(
  provider: SandboxProviderKey,
  id: string,
): Promise<StoredSandbox | undefined> {
  const store = await readStoreUnsafe();
  return store.sandboxes.find(s => s.provider === provider && s.id === id);
}

export function upsertStoredSandbox(
  entry: Omit<StoredSandbox, 'commands'> & { commands?: CommandRecord[] },
): Promise<StoredSandbox> {
  return enqueue(async () => {
    const store = await readStoreUnsafe();
    const index = store.sandboxes.findIndex(
      s => s.provider === entry.provider && s.id === entry.id,
    );
    const existing = index >= 0 ? store.sandboxes[index] : undefined;
    const next: StoredSandbox = {
      ...existing,
      ...entry,
      commands: entry.commands ?? existing?.commands ?? [],
    };
    if (index >= 0) {
      store.sandboxes[index] = next;
    } else {
      store.sandboxes.unshift(next);
    }
    await writeStoreUnsafe(store);
    return next;
  });
}

export function updateStoredSandboxStatus(
  provider: SandboxProviderKey,
  id: string,
  lastStatus: string,
): Promise<void> {
  return enqueue(async () => {
    const store = await readStoreUnsafe();
    const entry = store.sandboxes.find(
      s => s.provider === provider && s.id === id,
    );
    if (entry != null && entry.lastStatus !== lastStatus) {
      entry.lastStatus = lastStatus;
      await writeStoreUnsafe(store);
    }
  });
}

export function appendStoredCommand(
  provider: SandboxProviderKey,
  id: string,
  record: CommandRecord,
): Promise<StoredSandbox> {
  return enqueue(async () => {
    const store = await readStoreUnsafe();
    let entry = store.sandboxes.find(
      s => s.provider === provider && s.id === id,
    );
    if (entry == null) {
      entry = {
        id,
        provider,
        createdAt: new Date().toISOString(),
        lastStatus: 'running',
        commands: [],
      };
      store.sandboxes.unshift(entry);
    }
    entry.commands = [...entry.commands, record].slice(-MAX_STORED_COMMANDS);
    await writeStoreUnsafe(store);
    return entry;
  });
}

export function removeStoredSandbox(
  provider: SandboxProviderKey,
  id: string,
): Promise<void> {
  return enqueue(async () => {
    const store = await readStoreUnsafe();
    const filtered = store.sandboxes.filter(
      s => !(s.provider === provider && s.id === id),
    );
    if (filtered.length !== store.sandboxes.length) {
      await writeStoreUnsafe({ sandboxes: filtered });
    }
  });
}
