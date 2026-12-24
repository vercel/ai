import type { GatewayModelIds } from './gateway-model-catalog';

export type GatewayRealtimeModelId =
  | GatewayModelIds['realtime']
  | (string & {});

/**
 * Realtime model IDs that use the continuous Live API by default. Other IDs use
 * the realtime API unless `{ api: 'live' }` is passed.
 *
 * Not typed against the generated catalog IDs, so a retired model does not
 * break type-checking. A unit test keeps this list in sync with the catalog's
 * Live rows.
 */
export const gatewayLiveModelIds = [
  'openai/gpt-live-1',
  'openai/gpt-live-1.1',
  'openai/gpt-live-1.2',
] as const;

export type GatewayKnownLiveModelId = (typeof gatewayLiveModelIds)[number];

export type GatewayRealtimeOptions = {
  /** Selects the Gateway API for the model ID, including for new Live models. */
  api?: 'live' | 'realtime';
};
