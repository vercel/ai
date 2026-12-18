import type { HarnessV2 } from '@ai-sdk/harness';
import { describe, expectTypeOf, test } from 'vitest';
import {
  createOpenCode,
  openCode,
  type OpenCodeHarnessSettings,
} from './index';

describe('createOpenCode types', () => {
  test('createOpenCode returns a HarnessV2 adapter', () => {
    expectTypeOf(createOpenCode()).toExtend<HarnessV2>();
    expectTypeOf(openCode).toExtend<HarnessV2>();
  });

  test('createOpenCode accepts OpenCodeHarnessSettings', () => {
    const settings: OpenCodeHarnessSettings = {
      openCodeConfig: { logLevel: 'WARN' },
      provider: 'anthropic',
    };
    expectTypeOf(createOpenCode(settings)).toExtend<HarnessV2>();

    // @ts-expect-error - provider must be a string
    createOpenCode({ provider: 123 });
  });
});
