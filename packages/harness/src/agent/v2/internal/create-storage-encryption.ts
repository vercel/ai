import {
  decrypt,
  encrypt,
  importKey,
  type CryptoKey,
} from '@workflow/core/encryption';
import type { World } from '@workflow/world';
import { isInMemoryWorld } from '../in-memory-world';
import { HarnessStorageEncryptionError } from './errors';

const warnedUnencryptedWorlds = new WeakSet<World>();

/**
 * Protects serialized payload bytes independently of their JSON envelopes.
 * Only the engine holds this capability; adapters work with decoded values.
 */
export type HarnessAgentStorageEncryption = {
  encrypt(options: { data: Uint8Array }): Promise<Uint8Array>;
  decrypt(options: { data: Uint8Array }): Promise<Uint8Array>;
};

/**
 * Resolves the World's run key once for all storage boundaries of a session
 * handle. The deployment must be the run's original deployment, including
 * when a later deployment resumes it. Keys stay process-local; the World
 * owns retrieval and derivation, and an absent key disables encryption.
 */
export async function createStorageEncryption(options: {
  world: World;
  runId: string;
  deploymentId: string;
  warnIfUnencrypted?: boolean;
}): Promise<HarnessAgentStorageEncryption> {
  const { world, runId, deploymentId, warnIfUnencrypted = true } = options;
  let key: CryptoKey | undefined;
  try {
    const raw = await world.getEncryptionKeyForRun?.(runId, { deploymentId });
    if (raw != null) key = await importKey(raw);
  } catch (cause) {
    throw new HarnessStorageEncryptionError({
      operation: 'resolve-key',
      cause,
    });
  }

  if (key == null && warnIfUnencrypted && !warnedUnencryptedWorlds.has(world)) {
    warnedUnencryptedWorlds.add(world);
    if (isInMemoryWorld(world)) {
      console.warn(
        '[@ai-sdk/harness] World storage is unencrypted because WORKFLOW_ENCRYPTION_SECRET is not set. Set WORKFLOW_ENCRYPTION_SECRET to a 32-byte base64 secret to encrypt session data and exported checkpoints.',
      );
    } else {
      console.warn(
        '[@ai-sdk/harness] World storage is unencrypted because the configured World did not return an encryption key. Configure encryption on your World to protect persisted session data and credentials at rest.',
      );
    }
  }

  return {
    async encrypt({ data }) {
      if (key == null) return data;
      try {
        return await encrypt(key, data);
      } catch (cause) {
        throw new HarnessStorageEncryptionError({
          operation: 'encrypt',
          cause,
        });
      }
    },
    async decrypt({ data }) {
      if (key == null) return data;
      try {
        return await decrypt(key, data);
      } catch (cause) {
        throw new HarnessStorageEncryptionError({
          operation: 'decrypt',
          cause,
        });
      }
    },
  };
}
