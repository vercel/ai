import type { HarnessV2 } from '@ai-sdk/harness';
import { describe, expectTypeOf, test } from 'vitest';
import { createFx, fx, type FxHarnessSettings } from './index';

describe('createFx types', () => {
  test('createFx returns a HarnessV2 adapter', () => {
    expectTypeOf(createFx()).toExtend<HarnessV2>();
    expectTypeOf(fx).toExtend<HarnessV2>();
  });

  test('createFx accepts FxHarnessSettings', () => {
    const settings: FxHarnessSettings = {
      serviceTier: 'fast',
      backend: 'auto',
    };
    expectTypeOf(createFx(settings)).toExtend<HarnessV2>();

    // @ts-expect-error - invalid serviceTier
    createFx({ serviceTier: 'turbo' });
    // @ts-expect-error - invalid backend
    createFx({ backend: 'js' });
  });
});
