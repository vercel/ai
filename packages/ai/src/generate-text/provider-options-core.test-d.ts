import type {
  EmbeddingModelV4,
  ExtensibleProviderOptions,
  ImageModelV4,
  InferModelProviderOptions,
  LanguageModelV4,
  NarrowByOptionConditions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
  SpeechModelV4,
  TranscriptionModelV4,
  WithProviderOptions,
} from '@ai-sdk/provider';
import type { ProviderOptions } from '@ai-sdk/provider-utils';
import { describe, expectTypeOf, it } from 'vitest';
import { ToolLoopAgent } from '../agent';
import { embed, embedMany } from '../embed';
import { generateImage } from '../generate-image';
import { generateSpeech } from '../generate-speech';
import {
  experimental_streamTextLowMemory,
  generateText,
  streamText,
} from '../generate-text';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import { transcribe } from '../transcribe';
import type { LanguageModel } from '../types';

type KnownKeys<T> = keyof {
  [K in keyof T as string extends K ? never : K]: T[K];
};

type SampleOptions = {
  reasoningEffort?: 'low' | 'medium' | 'high';
  serviceTier?: 'auto' | 'flex' | 'priority';
  include?: Array<'logprobs' | 'encrypted_reasoning'>;
  range?: [number, number];
  taggedRange?: ['min' | 'max', number];
  store?: boolean;
  cache?: {
    mode?: 'explicit' | 'implicit';
    prewarm?: boolean;
  };
};

const sampleCatalog = {
  'model-pro': {
    reasoningEfforts: ['medium', 'high'],
    store: true,
    providerOptions: {
      serviceTier: { condition: 'Only auto and priority.' },
    },
  },
  'model-lite': {
    reasoningEfforts: undefined,
    store: true,
  },
} as const;

type SampleCatalog = typeof sampleCatalog;

type SampleNarrowed<MODEL_ID extends string> =
  ResolveCatalogModelRow<SampleCatalog, MODEL_ID> extends infer Row
    ? [Row] extends [never]
      ? ExtensibleProviderOptions<SampleOptions>
      : NarrowProviderOptions<
          SampleOptions,
          Row,
          Row extends { readonly reasoningEfforts: undefined }
            ? 'reasoningEffort'
            : never,
          NarrowByOptionConditions<
            Row,
            {
              serviceTier: {
                'Only auto and priority.': 'auto' | 'priority';
              };
            }
          > & {
            reasoningEffort: Row extends {
              readonly reasoningEfforts: readonly (infer E extends string)[];
            }
              ? E
              : string;
          }
        >
    : never;

declare function createSampleModel<MODEL_ID extends string>(
  id: MODEL_ID,
): WithProviderOptions<LanguageModelV4, { sample?: SampleNarrowed<MODEL_ID> }>;

declare const sampleEmbedding: WithProviderOptions<
  EmbeddingModelV4,
  { sample?: ExtensibleProviderOptions<{ dimensions?: number }> }
>;
declare const sampleImage: WithProviderOptions<
  ImageModelV4,
  { sample?: ExtensibleProviderOptions<{ quality?: 'low' | 'high' }> }
>;
declare const sampleSpeech: WithProviderOptions<
  SpeechModelV4,
  { sample?: ExtensibleProviderOptions<{ speed?: number }> }
>;
declare const sampleTranscription: WithProviderOptions<
  TranscriptionModelV4,
  { sample?: ExtensibleProviderOptions<{ temperature?: number }> }
>;

describe('core model-aware providerOptions', () => {
  const prompt = 'Hello';
  const pro = createSampleModel('model-pro');
  const lite = createSampleModel('model-lite');

  it('derives catalog-narrowed keys and resolves dated snapshots', () => {
    type ProKeys = KnownKeys<
      NonNullable<InferModelProviderOptions<typeof pro>['sample']>
    >;
    type LiteKeys = KnownKeys<
      NonNullable<InferModelProviderOptions<typeof lite>['sample']>
    >;

    expectTypeOf<'reasoningEffort'>().toExtend<ProKeys>();
    expectTypeOf<'reasoningEffort'>().not.toExtend<LiteKeys>();
    expectTypeOf<'store'>().toExtend<LiteKeys>();

    const dated = createSampleModel('model-pro-2026-10-01');
    generateText({
      model: dated,
      prompt,
      providerOptions: {
        sample: {
          reasoningEffort: 'high',
          // @ts-expect-error invalid serviceTier value errors on this property
          serviceTier: 'invalid',
          store: false,
        },
      },
    });
  });

  it('accepts widened variables, readonly arrays, unions, and checks known types', () => {
    const widened = {
      sample: {
        serviceTier: 'priority',
        cache: { mode: 'explicit', prewarm: true },
        include: ['encrypted_reasoning'],
      },
    };
    generateText({ model: pro, prompt, providerOptions: widened });
    streamText({ model: pro, prompt, providerOptions: widened });
    experimental_streamTextLowMemory({
      model: pro,
      prompt,
      providerOptions: widened,
    });

    const constBag = {
      sample: { include: ['encrypted_reasoning'] },
    } as const;
    generateText({ model: pro, prompt, providerOptions: constBag });

    const unionBag = (true as boolean)
      ? { sample: { serviceTier: 'auto' } }
      : { sample: { reasoningEffort: 'high' } };
    generateText({ model: pro, prompt, providerOptions: unionBag });

    const badType = { sample: { store: 'yes' } };
    // @ts-expect-error store expects boolean
    generateText({ model: pro, prompt, providerOptions: badType });

    const badLiteral = { sample: { serviceTier: 'invalid' as const } };
    // @ts-expect-error invalid enum literal is rejected
    streamText({ model: pro, prompt, providerOptions: badLiteral });

    const providerOptions: ProviderOptions = { sample: { store: false } };
    generateText({ model: pro, prompt, providerOptions });

    const plainModel: LanguageModel = new MockLanguageModelV4();
    generateText({
      model: plainModel,
      prompt,
      providerOptions: { custom: { foo: 'bar' } },
    });

    const base: LanguageModelV4 = pro;
    expectTypeOf(base).toEqualTypeOf<LanguageModelV4>();
  });

  it('preserves tuple arity, element order, and per-slot typing', () => {
    generateText({
      model: pro,
      prompt,
      providerOptions: {
        sample: {
          range: [0, 1],
          taggedRange: ['min', 5],
        },
      },
    });

    // Widened string in a string-enum tuple slot is accepted when tuple shape matches
    const widenedTuple: { sample: { taggedRange: [string, number] } } = {
      sample: { taggedRange: ['min', 5] },
    };
    generateText({ model: pro, prompt, providerOptions: widenedTuple });

    // Missing elements are rejected
    generateText({
      model: pro,
      prompt,
      providerOptions: {
        sample: {
          // @ts-expect-error range requires two numbers
          range: [0],
        },
      },
    });

    // Extra elements are rejected
    generateText({
      model: pro,
      prompt,
      providerOptions: {
        sample: {
          // @ts-expect-error range does not accept a third element
          range: [0, 1, 2],
        },
      },
    });

    // Incorrectly ordered tuple elements are rejected
    generateText({
      model: pro,
      prompt,
      providerOptions: {
        sample: {
          // @ts-expect-error taggedRange expects ['min' | 'max', number]
          taggedRange: [5, 'min'],
        },
      },
    });

    // Invalid enum literal in a tuple slot is rejected
    generateText({
      model: pro,
      prompt,
      providerOptions: {
        sample: {
          // @ts-expect-error invalid enum literal in tuple slot 0
          taggedRange: ['avg', 5],
        },
      },
    });
  });

  it('checks ToolLoopAgent options against its model without changing the agent type', () => {
    const agent = new ToolLoopAgent({
      model: pro,
      providerOptions: { sample: { reasoningEffort: 'high', store: false } },
    });
    expectTypeOf(agent).toEqualTypeOf<ToolLoopAgent>();
    expectTypeOf(agent.settings.providerOptions).toEqualTypeOf<
      ProviderOptions | undefined
    >();

    new ToolLoopAgent({
      model: pro,
      // @ts-expect-error store expects boolean
      providerOptions: { sample: { store: 'yes' } },
    });
    new ToolLoopAgent({
      model: lite,
      providerOptions: {
        // @ts-expect-error invalid serviceTier value
        sample: { serviceTier: 'invalid' },
      },
    });

    const widened = { sample: { serviceTier: 'priority' }, custom: { a: 1 } };
    new ToolLoopAgent({ model: pro, providerOptions: widened });
    const providerOptions: ProviderOptions = { sample: { store: false } };
    new ToolLoopAgent({ model: pro, providerOptions });
    new ToolLoopAgent({
      model: new MockLanguageModelV4(),
      providerOptions: { custom: { foo: 'bar' } },
    });

    // Explicit type arguments turn inference off, as before.
    new ToolLoopAgent<{ topic: string }>({
      model: pro,
      providerOptions: { sample: { store: 'custom' } },
    });
  });

  it('wires ModelProviderOptionsInput across non-language model functions', () => {
    embed({
      model: sampleEmbedding,
      value: 'hello',
      providerOptions: { sample: { dimensions: 256 } },
    });
    embedMany({
      model: sampleEmbedding,
      values: ['a', 'b'],
      providerOptions: {
        sample: {
          // @ts-expect-error dimensions expects number
          dimensions: '256',
        },
      },
    });
    generateImage({
      model: sampleImage,
      prompt: 'a cat',
      providerOptions: {
        sample: {
          // @ts-expect-error invalid quality enum value
          quality: 'ultra',
        },
      },
    });
    generateSpeech({
      model: sampleSpeech,
      text: 'hi',
      providerOptions: {
        sample: {
          // @ts-expect-error speed expects number
          speed: 'fast',
        },
      },
    });
    transcribe({
      model: sampleTranscription,
      audio: new Uint8Array(),
      providerOptions: {
        sample: {
          // @ts-expect-error temperature expects number
          temperature: 'warm',
        },
      },
    });
  });
});
