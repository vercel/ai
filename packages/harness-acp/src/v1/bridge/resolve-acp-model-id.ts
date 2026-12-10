import { z } from 'zod/v4';
import type { ACPModelMapping } from '../acp-v1-settings';

const acpConfigOptionSchema = z.object({
  id: z.string().optional(),
  category: z.string().optional(),
  currentValue: z.unknown().optional(),
});

const acpSessionModelStateSchema = z.object({
  configOptions: z.array(z.unknown()).optional().catch(undefined),
  models: z
    .object({
      currentModelId: z.string().min(1).optional(),
    })
    .optional()
    .catch(undefined),
});

/**
 * Reads the model an ACP agent reports as currently selected for a session.
 *
 * `sessionState` is a raw `session/new`, `session/load`, `session/resume`,
 * `session/set_config_option`, or `session/set_model` response, or a
 * `config_option_update` session update. It is parsed with a permissive schema
 * rather than the ACP SDK types because some agents (GitHub Copilot, Grok
 * Build) report the model through the non-standard `models.currentModelId`
 * field, which the ACP SDK types do not include.
 */
export function resolveACPModelId({
  sessionState,
  modelMapping,
}: {
  sessionState: unknown;
  modelMapping: ACPModelMapping | undefined;
}): string | undefined {
  const parsed = acpSessionModelStateSchema.safeParse(sessionState);
  if (!parsed.success) return undefined;

  const fromConfigOption = (): string | undefined => {
    const configOptions = (parsed.data.configOptions ?? []).flatMap(entry => {
      const option = acpConfigOptionSchema.safeParse(entry);
      return option.success ? [option.data] : [];
    });
    const option =
      (modelMapping?.type === 'session-config-option'
        ? configOptions.find(candidate => candidate.id === modelMapping.path)
        : undefined) ??
      configOptions.find(candidate => candidate.category === 'model');
    return typeof option?.currentValue === 'string' &&
      option.currentValue.length > 0
      ? option.currentValue
      : undefined;
  };

  const fromSessionModel = (): string | undefined =>
    parsed.data.models?.currentModelId;

  return modelMapping?.type === 'session-model'
    ? (fromSessionModel() ?? fromConfigOption())
    : (fromConfigOption() ?? fromSessionModel());
}
