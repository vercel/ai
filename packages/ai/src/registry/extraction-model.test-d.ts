import type { Experimental_ExtractionModelV4 as ExtractionModelV4 } from '@ai-sdk/provider';
import { expectTypeOf, it } from 'vitest';
import { createProviderRegistry } from '@ai-sdk/core';
import {
  Experimental_ExtractionMockModelV4 as ExtractionMockModelV4,
  MockProviderV4,
} from '@ai-sdk/core/test';
import { customProvider } from '../index';

it('types custom extraction aliases', () => {
  const provider = customProvider({
    extractionModels: {
      invoice: new ExtractionMockModelV4(),
      receipt: 'provider:receipt',
    },
  });
  expectTypeOf(
    provider.extractionModel('invoice'),
  ).toEqualTypeOf<ExtractionModelV4>();
  expectTypeOf(provider.extractionModel)
    .parameter(0)
    .toEqualTypeOf<'invoice' | 'receipt'>();
});

it('suggests provider extraction model ids in the registry', () => {
  const provider = Object.assign(new MockProviderV4(), {
    extractionModel: (_modelId: 'fast' | 'accurate' | (string & {})) =>
      new ExtractionMockModelV4(),
  });
  const registry = createProviderRegistry({ provider });
  expectTypeOf(
    registry.extractionModel('provider:fast'),
  ).toEqualTypeOf<ExtractionModelV4>();
  registry.extractionModel('provider:custom-model');
  // @ts-expect-error unknown provider
  registry.extractionModel('missing:fast');
});
