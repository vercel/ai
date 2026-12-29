import type { HarnessV2 } from '@ai-sdk/harness';
import { FX_AUTHENTICATION } from './fx-auth';
import { FX_BUILTIN_TOOLS } from './fx-builtin-tools';
import { FxDrive } from './fx-drive';
import { createFxModelRuntime } from './fx-model-runtime';

const FX_HARNESS_ID = 'fx' as const;

/**
 * Configuration settings for `createFx()`.
 */
export type FxHarnessSettings = {
  /**
   * Service tier requested for model calls (`'default'`, `'fast'`, or
   * `'ultrafast'`). Maps to libfx's `model.fast` and `model.ultrafast`
   * options.
   */
  readonly serviceTier?: 'default' | 'fast' | 'ultrafast';

  /**
   * Execution backend used by libfx (`'auto'`, `'native'`, or `'wasm'`).
   */
  readonly backend?: 'auto' | 'native' | 'wasm';
};

/**
 * Creates the fx harness adapter, which drives durable `HarnessAgent`
 * sessions with fx's agent engine from libfx running in the host process.
 *
 * fx's conversation lives only in the session log: every turn runs on a new
 * libfx engine restored from the checkpoint recorded after the previous
 * turn, and every model call and tool call is recorded, so a session
 * continues in any process. fx's kernel tools (`read_file`, `glob_files`,
 * `grep_files`, `edit_file`, `write_file` and `shell`) operate on the
 * session's sandbox. Models are reached through AI Gateway
 * (`AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN`); a turn's `model` setting
 * selects the model, `spacexai/grok-4.7` (libfx's default) by default.
 */
export function createFx(
  settings?: FxHarnessSettings,
): HarnessV2<typeof FX_BUILTIN_TOOLS> {
  const serviceTier = settings?.serviceTier;
  const backend = settings?.backend;
  return {
    specificationVersion: 'harness-v2',
    harnessId: FX_HARNESS_ID,
    builtinTools: FX_BUILTIN_TOOLS,
    capabilities: {
      vision: true,
      steering: true,
      structuredOutput: true,
      manualCompaction: false,
      browserRuntime: true,
      builtinToolFiltering: true,
      providerOptions: true,
    },
    authentication: FX_AUTHENTICATION,
    async drive({ sessionId, context }) {
      const authentication = await context.authentication();
      const runtime = createFxModelRuntime({
        authentication,
        headers: context.headers,
      });
      const drive = new FxDrive({
        sessionId,
        context,
        runtime,
        serviceTier,
        backend,
      });
      await drive.run();
    },
  };
}

/**
 * Default instance of the fx harness adapter.
 */
export const fx = createFx();
