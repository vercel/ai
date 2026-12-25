import type { EmbeddingModelV4CallOptions } from '@ai-sdk/provider';
import { describe, expectTypeOf, it } from 'vitest';
import { defaultEmbeddingSettingsMiddleware } from './default-embedding-settings-middleware';

describe('defaultEmbeddingSettingsMiddleware types', () => {
  it('derives settings from EmbeddingModelV4CallOptions without per-call fields', () => {
    type Settings = Parameters<
      typeof defaultEmbeddingSettingsMiddleware
    >[0]['settings'];

    expectTypeOf<Settings>().toEqualTypeOf<
      Partial<Omit<EmbeddingModelV4CallOptions, 'values' | 'abortSignal'>>
    >();
  });

  it('accepts dimensions', () => {
    defaultEmbeddingSettingsMiddleware({ settings: { dimensions: 512 } });
  });

  it('rejects excluded per-call options', () => {
    defaultEmbeddingSettingsMiddleware({
      settings: {
        // @ts-expect-error values is per-call
        values: ['hello world'],
      },
    });

    defaultEmbeddingSettingsMiddleware({
      settings: {
        // @ts-expect-error abortSignal is per-call
        abortSignal: new AbortController().signal,
      },
    });
  });
});
