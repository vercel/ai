import type { LanguageModelV4CallOptions } from '@ai-sdk/provider';
import { describe, expectTypeOf, it } from 'vitest';
import { defaultSettingsMiddleware } from './default-settings-middleware';

describe('defaultSettingsMiddleware types', () => {
  it('derives settings from LanguageModelV4CallOptions without per-call fields', () => {
    type Settings = Parameters<typeof defaultSettingsMiddleware>[0]['settings'];

    expectTypeOf<Settings>().toEqualTypeOf<
      Partial<
        Omit<
          LanguageModelV4CallOptions,
          'prompt' | 'abortSignal' | 'includeRawChunks'
        >
      >
    >();
  });

  it('accepts every supported reasoning value', () => {
    defaultSettingsMiddleware({ settings: { reasoning: 'provider-default' } });
    defaultSettingsMiddleware({ settings: { reasoning: 'none' } });
    defaultSettingsMiddleware({ settings: { reasoning: 'minimal' } });
    defaultSettingsMiddleware({ settings: { reasoning: 'low' } });
    defaultSettingsMiddleware({ settings: { reasoning: 'medium' } });
    defaultSettingsMiddleware({ settings: { reasoning: 'high' } });
    defaultSettingsMiddleware({ settings: { reasoning: 'xhigh' } });
    defaultSettingsMiddleware({ settings: { reasoning: 'max' } });
  });

  it('rejects invalid reasoning values and excluded per-call options', () => {
    defaultSettingsMiddleware({
      settings: {
        // @ts-expect-error invalid reasoning level
        reasoning: 'ultra',
      },
    });

    defaultSettingsMiddleware({
      settings: {
        // @ts-expect-error prompt is per-call
        prompt: [],
      },
    });

    defaultSettingsMiddleware({
      settings: {
        // @ts-expect-error abortSignal is per-call
        abortSignal: new AbortController().signal,
      },
    });

    defaultSettingsMiddleware({
      settings: {
        // @ts-expect-error includeRawChunks is always set by streamText
        includeRawChunks: true,
      },
    });
  });
});
