import type {
  Experimental_BatchV4 as BatchV4,
  InferModelProviderOptions,
  LanguageModelV4,
  ModelProviderOptionsInput,
} from '@ai-sdk/provider';
import { expectTypeOf, it } from 'vitest';
import type {
  AnthropicLanguageModelOptions,
  AnthropicModelId,
} from './anthropic-language-model-options';
import type { AnthropicCitation, AnthropicTextProviderMetadata } from './index';
import { anthropic, createAnthropic } from './anthropic-provider';

it('accepts static, promised, synchronous, and asynchronous auth tokens', () => {
  expectTypeOf(createAnthropic).toBeCallableWith({ authToken: 'token' });
  expectTypeOf(createAnthropic).toBeCallableWith({
    authToken: Promise.resolve('token'),
  });
  expectTypeOf(createAnthropic).toBeCallableWith({
    authToken: () => 'token',
  });
  expectTypeOf(createAnthropic).toBeCallableWith({
    authToken: async () => 'token',
  });
});

it('types batch support on the provider', () => {
  expectTypeOf(anthropic.experimental_batch()).toEqualTypeOf<
    BatchV4<{ text: AnthropicModelId }>
  >();
  expectTypeOf(
    anthropic('claude-3-haiku-20240307'),
  ).toExtend<LanguageModelV4>();
  expectTypeOf(
    anthropic.languageModel('claude-3-haiku-20240307'),
  ).toExtend<LanguageModelV4>();
  expectTypeOf(
    anthropic.chat('claude-3-haiku-20240307'),
  ).toExtend<LanguageModelV4>();
  expectTypeOf(
    anthropic.messages('claude-3-haiku-20240307'),
  ).toExtend<LanguageModelV4>();
});

it('types on-demand compaction provider options', () => {
  expectTypeOf<AnthropicLanguageModelOptions['compaction']>().toEqualTypeOf<
    | {
        type: 'summarize';
        instructions?: string;
      }
    | undefined
  >();
});

it('exports typed text citation metadata', () => {
  expectTypeOf<
    AnthropicTextProviderMetadata['anthropic']['citations'][number]
  >().toEqualTypeOf<AnthropicCitation>();
});

it('derives model-aware provider options from the catalog', () => {
  type KnownKeys<T> = keyof {
    [K in keyof T as string extends K ? never : K]: T[K];
  };
  const opus = anthropic('claude-opus-5-5');
  const sonnet4 = anthropic('claude-sonnet-4-0');

  type OpusKeys = KnownKeys<
    NonNullable<InferModelProviderOptions<typeof opus>['anthropic']>
  >;
  type Sonnet4Keys = KnownKeys<
    NonNullable<InferModelProviderOptions<typeof sonnet4>['anthropic']>
  >;

  expectTypeOf<'effort'>().toExtend<OpusKeys>();
  expectTypeOf<'compaction'>().toExtend<OpusKeys>();
  expectTypeOf<'effort'>().not.toExtend<Sonnet4Keys>();
  expectTypeOf<'speed'>().not.toExtend<Sonnet4Keys>();
  expectTypeOf<'compaction'>().not.toExtend<Sonnet4Keys>();

  const valid: ModelProviderOptionsInput<typeof opus, never> = {
    anthropic: { effort: 'xhigh', speed: 'fast' },
  };
  expectTypeOf(valid).toExtend<Record<string, unknown>>();
});
