import type { HarnessV2 } from '@ai-sdk/harness';
import { describe, expectTypeOf, test } from 'vitest';
import {
  createPi,
  pi,
  type PiCacheRetention,
  type PiHarnessSettings,
} from './index';

describe('createPi types', () => {
  test('createPi returns a HarnessV2 adapter', () => {
    expectTypeOf(createPi()).toExtend<HarnessV2>();
    expectTypeOf(pi).toExtend<HarnessV2>();
  });

  test('createPi accepts PiHarnessSettings', () => {
    const cacheRetention: PiCacheRetention = 'long';
    const settings: PiHarnessSettings = {
      cacheRetention,
    };
    expectTypeOf(createPi(settings)).toExtend<HarnessV2>();

    // @ts-expect-error - invalid cacheRetention
    createPi({ cacheRetention: 'forever' });
  });
});
