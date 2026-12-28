import type { SharedV4ProviderOptions } from '@ai-sdk/provider';
import { describe, expectTypeOf, it } from 'vitest';
import {
  generateText,
  type LanguageModel,
  type ProviderOptions,
} from './index';

describe('ProviderOptions', () => {
  it('is exported from the package root as the shared provider options type', () => {
    expectTypeOf<ProviderOptions>().toEqualTypeOf<SharedV4ProviderOptions>();
  });

  it('types options passed to a model that is only known at runtime', () => {
    async function generateWith(
      model: LanguageModel,
      prompt: string,
      providerOptions?: ProviderOptions,
    ) {
      const { text } = await generateText({ model, prompt, providerOptions });
      return text;
    }

    expectTypeOf(generateWith)
      .parameter(2)
      .toEqualTypeOf<ProviderOptions | undefined>();
    expectTypeOf(generateWith).toBeCallableWith({} as LanguageModel, 'Hello', {
      deepseek: { thinking: { type: 'disabled' } },
    });
  });
});
