import { expect, it } from 'vitest';
import {
  gatewayModelDefinitions,
  type GatewayModelRowSpec,
} from './gateway-model-catalog';
import { gatewayLiveModelIds } from './gateway-realtime-model-settings';

it('lists exactly the Live realtime models in the catalog', () => {
  const rows: Readonly<Record<string, GatewayModelRowSpec>> =
    gatewayModelDefinitions.realtime;
  const liveRows = Object.keys(rows).filter(id => rows[id].openaiLive === true);
  // Listed IDs that are no longer in the catalog are skipped.
  const listedRows = gatewayLiveModelIds.filter(id => Object.hasOwn(rows, id));

  expect([...listedRows].sort()).toEqual(liveRows.sort());
});
