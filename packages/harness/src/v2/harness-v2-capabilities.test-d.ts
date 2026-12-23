import { describe, expectTypeOf, test } from 'vitest';
import type { HarnessV2 } from './harness-v2';
import type { HarnessV2Capabilities } from './harness-v2-capabilities';

describe('HarnessV2Capabilities', () => {
  test('is a fully typed readonly capabilities object on HarnessV2', () => {
    expectTypeOf<
      HarnessV2['capabilities']
    >().toEqualTypeOf<HarnessV2Capabilities>();
    expectTypeOf<keyof HarnessV2Capabilities>().toEqualTypeOf<
      | 'vision'
      | 'steering'
      | 'structuredOutput'
      | 'manualCompaction'
      | 'browserRuntime'
      | 'builtinToolFiltering'
      | 'providerOptions'
    >();
    expectTypeOf<HarnessV2Capabilities['vision']>().toEqualTypeOf<boolean>();
    expectTypeOf<HarnessV2Capabilities['steering']>().toEqualTypeOf<boolean>();
    expectTypeOf<
      HarnessV2Capabilities['structuredOutput']
    >().toEqualTypeOf<boolean>();
    expectTypeOf<
      HarnessV2Capabilities['manualCompaction']
    >().toEqualTypeOf<boolean>();
    expectTypeOf<
      HarnessV2Capabilities['browserRuntime']
    >().toEqualTypeOf<boolean>();
    expectTypeOf<
      HarnessV2Capabilities['builtinToolFiltering']
    >().toEqualTypeOf<boolean>();
    expectTypeOf<
      HarnessV2Capabilities['providerOptions']
    >().toEqualTypeOf<boolean>();
  });

  test('rejects unknown capability keys', () => {
    const capabilities: HarnessV2Capabilities = {
      vision: true,
      steering: true,
      structuredOutput: false,
      manualCompaction: false,
      browserRuntime: false,
      builtinToolFiltering: false,
      providerOptions: false,
      // @ts-expect-error unknown capability key is rejected
      unknownCapability: true,
    };
    void capabilities;
  });
});
