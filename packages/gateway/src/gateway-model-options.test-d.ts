import type { InferModelProviderOptions } from '@ai-sdk/provider';
import { expectTypeOf, it } from 'vitest';
import { gateway } from './index';

type KnownKeys<T> = keyof {
  [K in keyof T as string extends K ? never : K]: T[K];
};
type Options<Model, NS extends string = 'gateway'> = KnownKeys<
  NonNullable<InferModelProviderOptions<Model>[NS]>
>;

it('suggests the gateway and upstream options of the selected model', () => {
  const opus = gateway('anthropic/claude-opus-5.5');
  const sonnet = gateway.chat('anthropic/claude-sonnet-4.6');
  const batch = gateway.languageModel('anthropic/claude-opus-5.5-batch');
  expectTypeOf<'speed' | 'caching' | 'allowFallbackFromFast'>().toExtend<
    Options<typeof opus>
  >();
  expectTypeOf<'speed'>().not.toExtend<Options<typeof sonnet>>();
  expectTypeOf<'speed'>().toExtend<Options<typeof opus, 'anthropic'>>();
  expectTypeOf<'speed'>().not.toExtend<Options<typeof sonnet, 'anthropic'>>();
  expectTypeOf<'idempotencyKey'>().not.toExtend<Options<typeof opus>>();
  expectTypeOf<'idempotencyKey'>().toExtend<Options<typeof batch>>();
  expectTypeOf<
    Extract<
      Options<typeof batch>,
      'speed' | 'serviceTier' | 'sessionId' | 'zeroDataRetention'
    >
  >().toBeNever();
});

it('honors reconciled namespaces, overrides and dated model IDs', () => {
  const gpt = gateway('openai/gpt-6-astra');
  const dated = gateway('openai/gpt-6-astra-2026-10-01');
  expectTypeOf<
    KnownKeys<InferModelProviderOptions<typeof gpt>>
  >().toEqualTypeOf<'gateway' | 'openai' | 'azure'>();
  expectTypeOf(dated).toEqualTypeOf(gpt);
  expectTypeOf<'reasoningEffortUpdate'>().toExtend<
    Options<typeof gpt, 'azure'>
  >();
  expectTypeOf<'logprobs'>().not.toExtend<Options<typeof gpt, 'openai'>>();
  expectTypeOf<'logprobs'>().not.toExtend<Options<typeof gpt, 'azure'>>();
  const gemini = gateway('google/gemini-2.5-flash');
  expectTypeOf<'labels'>().toExtend<Options<typeof gemini, 'googleVertex'>>();
  expectTypeOf<Options<typeof gemini, 'vertex'>>().toEqualTypeOf<
    Options<typeof gemini, 'googleVertex'>
  >();
});

it('selects the right endpoint for non-language models and aliases', () => {
  const ada = gateway.embeddingModel('openai/text-embedding-ada-002');
  const image = gateway.imageModel('openai/gpt-image-2');
  const video = gateway.video('spacexai/grok-imagine-video');
  const decision = gateway.decision('typesafe-ai/jev');
  const extraction = gateway.extractionModel('scaledown/extract-1');
  const reranker = gateway.reranking('cohere/rerank-v4-fast');
  const speech = gateway.experimental_speech('openai/tts-1');
  const transcription = gateway.experimental_transcription('openai/whisper-1');
  const live = gateway.experimental_realtime('openai/gpt-live-1.1');
  expectTypeOf<'dimensions'>().not.toExtend<Options<typeof ada, 'openai'>>();
  expectTypeOf<'experimental_streamingImageDecoding'>().toExtend<
    Options<typeof image>
  >();
  expectTypeOf<'frameCount' | 'inputFidelity'>().toExtend<
    Options<typeof image, 'openai'>
  >();
  expectTypeOf<'gif'>().toExtend<
    NonNullable<
      InferModelProviderOptions<typeof image>['openai']
    >['outputFormat']
  >();
  expectTypeOf<'experimental_streamingImageDecoding'>().not.toExtend<
    Options<typeof video>
  >();
  expectTypeOf<'pollIntervalMs'>().toExtend<
    Options<typeof video, 'spacexai'>
  >();
  expectTypeOf<'longContext'>().toExtend<
    Options<typeof decision, 'typesafe'>
  >();
  expectTypeOf<'threshold'>().toExtend<
    Options<typeof extraction, 'scaledown'>
  >();
  expectTypeOf<'relevantSpans'>().not.toExtend<
    Options<typeof reranker, 'cohere'>
  >();
  expectTypeOf<Options<typeof speech, 'openai'>>().toEqualTypeOf<'speed'>();
  expectTypeOf<'streaming'>().not.toExtend<
    Options<typeof transcription, 'openai'>
  >();
  expectTypeOf<'order'>().not.toExtend<Options<typeof live>>();
  expectTypeOf<'voice'>().toExtend<Options<typeof live, 'openai'>>();
  const live12 = gateway.experimental_realtime('openai/gpt-live-1.2');
  expectTypeOf<'speechEagerness'>().toExtend<
    Options<typeof live12, 'openai'>
  >();
  expectTypeOf<'client'>().not.toExtend<Options<typeof live12, 'openai'>>();
  expectTypeOf<'low' | 'medium' | 'high'>().toEqualTypeOf<
    NonNullable<
      NonNullable<
        InferModelProviderOptions<typeof live12>['openai']
      >['speechEagerness']
    >
  >();
});

it("suggests 'fast' as a service tier wherever 'priority' is supported", () => {
  // Values the model doesn't support stay assignable but carry a brand that
  // ranks them lower in suggestions; keep only the plain (suggested) values.
  type Suggested<T> = T extends unknown
    ? keyof T extends keyof string
      ? T
      : never
    : never;
  type SuggestedServiceTier<Model> = Suggested<
    NonNullable<
      NonNullable<InferModelProviderOptions<Model>['gateway']>['serviceTier']
    >
  >;
  const flexAndPriority = gateway('openai/gpt-6-astra');
  const priorityOnly = gateway('openai/gpt-4.1');
  const flexOnly = gateway('openai/gpt-5-nano');
  expectTypeOf<SuggestedServiceTier<typeof flexAndPriority>>().toEqualTypeOf<
    'flex' | 'priority' | 'fast'
  >();
  expectTypeOf<SuggestedServiceTier<typeof priorityOnly>>().toEqualTypeOf<
    'priority' | 'fast'
  >();
  expectTypeOf<SuggestedServiceTier<typeof flexOnly>>().toEqualTypeOf<'flex'>();
});
