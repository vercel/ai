import {
  InvalidResponseDataError,
  UnsupportedFunctionalityError,
  type Experimental_DecisionModelV4 as DecisionModelV4,
  type Experimental_DecisionModelV4Answer as DecisionModelV4Answer,
  type Experimental_DecisionModelV4Input as DecisionModelV4Input,
  type JSONObject,
  type JSONValue,
} from '@ai-sdk/provider';
import {
  resolve,
  lazySchema,
  zodSchema,
  combineHeaders,
  convertUint8ArrayToBase64,
  detectMediaType,
  isFullMediaType,
  createJsonResponseHandler,
  postJsonToApi,
  parseProviderOptions,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import {
  prepareOpenAIConfigForWorkflowDeserialize,
  type OpenAIConfig,
} from './openai-config';
import { openaiFailedResponseHandler } from './openai-error';
import { openaiDecisionModelOptions } from './openai-decision-model-options';
import type { OpenAIModelIds } from './openai-model-catalog';

export type OpenAIDecisionModelId = OpenAIModelIds['decision'] | (string & {});

const probability = () => z.number().min(0).max(1);
const responseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      model: z.string().nullish(),
      usage: z
        .object({
          input_tokens: z.number().nullish(),
          input_tokens_details: z
            .object({
              cached_tokens: z.number().nullish(),
              cache_write_tokens: z.number().nullish(),
            })
            .nullish(),
          output_tokens: z.number().nullish(),
          output_tokens_details: z
            .object({
              reasoning_tokens: z.number().nullish(),
            })
            .nullish(),
          total_tokens: z.number().nullish(),
        })
        .nullish(),
      answers: z.array(
        z.discriminatedUnion('type', [
          z.object({ type: z.literal('refusal'), name: z.string().nullable() }),
          z.object({
            type: z.literal('predicate'),
            name: z.string(),
            probability: probability(),
          }),
          z.object({
            type: z.literal('choice'),
            name: z.string(),
            choice: z.string(),
            confidence: probability().nullish(),
            probabilities: z.array(
              z.object({ value: z.string(), probability: probability() }),
            ),
          }),
          z.object({
            type: z.literal('score'),
            name: z.string(),
            score: z.number(),
            confidence: probability().nullish(),
            probabilities: z.array(
              z.object({
                value: z.number().int().nonnegative(),
                probability: probability(),
              }),
            ),
          }),
        ]),
      ),
    }),
  ),
);

export class DecisionOpenAIModel implements DecisionModelV4 {
  readonly specificationVersion = 'v4';
  readonly supportedQuestionTypes = ['choice', 'score', 'boolean'] as const;

  constructor(
    readonly modelId: OpenAIDecisionModelId,
    private readonly config: OpenAIConfig,
  ) {}

  get provider() {
    return this.config.provider;
  }

  static [WORKFLOW_SERIALIZE](model: DecisionOpenAIModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: OpenAIDecisionModelId;
    config: Parameters<typeof prepareOpenAIConfigForWorkflowDeserialize>[0];
  }) {
    return new DecisionOpenAIModel(
      options.modelId,
      prepareOpenAIConfigForWorkflowDeserialize(options.config),
    );
  }

  /** @deprecated Use `doDecide` instead. */
  doEvaluate(options: Parameters<DecisionModelV4['doDecide']>[0]) {
    return this.doDecide(options);
  }

  async doDecide({
    state,
    questions,
    maxOutputTokens,
    reasoning,
    headers,
    abortSignal,
    providerOptions,
  }: Parameters<DecisionModelV4['doDecide']>[0]): Promise<
    Awaited<ReturnType<DecisionModelV4['doDecide']>>
  > {
    const openaiOptions = await parseProviderOptions({
      provider: 'openai',
      providerOptions,
      schema: openaiDecisionModelOptions,
    });
    const {
      value: response,
      rawValue,
      responseHeaders,
    } = await postJsonToApi({
      url: this.config.url({ path: '/decisions', modelId: this.modelId }),
      headers: combineHeaders(await resolve(this.config.headers), headers),
      body: {
        model: this.modelId,
        safety_identifier: openaiOptions?.safetyIdentifier,
        prompt_cache_key: openaiOptions?.promptCacheKey,
        input: [
          {
            role: 'user',
            content: state.map(part => {
              if (part.type === 'text')
                return { type: 'input_text', text: part.text };
              if (part.type === 'json')
                return isInputJsonData(part.value)
                  ? { type: 'input_json', data: part.value }
                  : { type: 'input_text', text: JSON.stringify(part.value) };
              if (part.data.type !== 'data') {
                throw new UnsupportedFunctionalityError({
                  functionality: `OpenAI decision file input: ${part.mediaType} (${part.data.type})`,
                });
              }
              // Direct doDecide calls can bypass Core's media type detection.
              const mediaType = isFullMediaType(part.mediaType)
                ? part.mediaType
                : detectMediaType({
                    data: part.data.data,
                    topLevelType: 'image',
                  });
              if (
                ![
                  'image/png',
                  'image/jpeg',
                  'image/webp',
                  'image/gif',
                ].includes(mediaType ?? '')
              ) {
                throw new UnsupportedFunctionalityError({
                  functionality: `OpenAI decision image media type: ${part.mediaType}`,
                });
              }
              const detail = part.providerOptions?.openai?.imageDetail;
              return {
                type: 'input_image',
                image_url: `data:${mediaType};base64,${typeof part.data.data === 'string' ? part.data.data : convertUint8ArrayToBase64(part.data.data)}`,
                ...(detail != null && { detail }),
              };
            }),
          },
        ],
        questions: Object.entries(questions).map(([name, question]) => {
          const instructions =
            question.instructions == null
              ? question.instructions
              : toText(question.instructions);
          switch (question.type) {
            case 'boolean':
              return {
                type: 'predicate',
                name,
                instructions: [
                  instructions,
                  question.criteria?.true == null
                    ? undefined
                    : `Criteria for true:\n${toText(question.criteria.true)}`,
                  question.criteria?.false == null
                    ? undefined
                    : `Criteria for false:\n${toText(question.criteria.false)}`,
                ]
                  .filter(part => part != null)
                  .join('\n\n'),
              };
            case 'choice':
              return {
                type: 'choice',
                name,
                instructions,
                choices: Object.entries(question.criteria).map(
                  ([value, description]) => ({
                    value,
                    ...(description == null
                      ? {}
                      : { description: toText(description) }),
                  }),
                ),
              };
            case 'score':
              return {
                type: 'score',
                name,
                instructions,
                levels: question.criteria.map((description, index) => ({
                  // Score criteria have no separate labels; indices identify each level.
                  label: String(index),
                  ...(description == null
                    ? {}
                    : { description: toText(description) }),
                })),
              };
          }
        }),
      },
      abortSignal,
      fetch: this.config.fetch,
      failedResponseHandler: openaiFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(responseSchema),
    });

    const answers = Object.fromEntries(
      response.answers.map((answer): [string, DecisionModelV4Answer] => {
        if (answer.type === 'refusal') {
          if (answer.name === null) {
            throw new InvalidResponseDataError({
              data: rawValue,
              message: 'OpenAI Decisions refused an unnamed question.',
            });
          }
          return [answer.name, { type: 'refusal' }];
        }
        if (answer.type === 'predicate') {
          return [
            answer.name,
            { type: 'boolean', probability: answer.probability },
          ];
        }
        const probabilities = Object.fromEntries(
          answer.probabilities.map(({ value, probability }) => [
            value,
            probability,
          ]),
        );
        if (Object.keys(probabilities).length !== answer.probabilities.length) {
          throw new InvalidResponseDataError({
            data: rawValue,
            message: 'Decisions returned duplicate probability values.',
          });
        }
        return [
          answer.name,
          answer.type === 'choice'
            ? { type: 'choice', choice: answer.choice, probabilities }
            : { type: 'score', score: answer.score, probabilities },
        ];
      }),
    );

    const names = response.answers.map(answer => answer.name);
    if (
      names.length !== Object.keys(questions).length ||
      new Set(names).size !== names.length ||
      names.some(
        name =>
          typeof name !== 'string' ||
          !Object.prototype.hasOwnProperty.call(questions, name),
      )
    ) {
      throw new InvalidResponseDataError({
        data: rawValue,
        message: 'Decisions must return exactly one answer for every question.',
      });
    }

    return {
      answers,
      usage:
        response.usage == null
          ? undefined
          : (() => {
              const inputTokens = response.usage.input_tokens ?? undefined;
              const cacheRead =
                response.usage.input_tokens_details?.cached_tokens ?? undefined;
              const cacheWrite =
                response.usage.input_tokens_details?.cache_write_tokens ??
                undefined;
              const hasInputTokenDetails =
                cacheRead != null || cacheWrite != null;
              const noCache =
                inputTokens != null && hasInputTokenDetails
                  ? Math.max(
                      0,
                      inputTokens - (cacheRead ?? 0) - (cacheWrite ?? 0),
                    )
                  : undefined;

              return {
                inputTokens,
                outputTokens: response.usage.output_tokens ?? undefined,
                ...(hasInputTokenDetails && {
                  inputTokenDetails: {
                    noCache,
                    cacheRead,
                    cacheWrite,
                  },
                }),
              };
            })(),
      // The Decisions API reports probabilities and scores to two decimal places.
      rounding: { probabilityDecimals: 2, scoreDecimals: 2 },
      warnings: [
        ...(maxOutputTokens != null
          ? [{ type: 'unsupported' as const, feature: 'maxOutputTokens' }]
          : []),
        ...(reasoning != null
          ? [{ type: 'unsupported' as const, feature: 'reasoning' }]
          : []),
        ...Object.keys(providerOptions?.openai ?? {})
          .filter(option => !SUPPORTED_PROVIDER_OPTIONS.has(option))
          .map(option => ({
            type: 'unsupported' as const,
            feature: `providerOptions.openai.${option}`,
          })),
      ],
      providerMetadata: {
        openai: {
          ...(response.usage == null ? {} : { usage: response.usage }),
          confidence: Object.fromEntries(
            response.answers.flatMap(answer =>
              (answer.type === 'choice' || answer.type === 'score') &&
              answer.confidence != null
                ? [[answer.name, answer.confidence]]
                : [],
            ),
          ),
        },
      },
      response: {
        modelId: response.model ?? this.modelId,
        headers: responseHeaders,
        body: rawValue,
      },
    };
  }
}

const SUPPORTED_PROVIDER_OPTIONS = new Set([
  'safetyIdentifier',
  'promptCacheKey',
]);

function toText(input: DecisionModelV4Input): string {
  return typeof input === 'string' ? input : JSON.stringify(input);
}

const INPUT_JSON_MAX_DEPTH = 32;
const INPUT_JSON_MAX_VALUES = 10_000;
const INPUT_JSON_MAX_BYTES = 256 * 1024;

function isInputJsonData(value: JSONValue): value is JSONObject | JSONObject[] {
  const hasInputJsonShape = Array.isArray(value)
    ? value.length > 0 && value.every(isJSONObject)
    : isJSONObject(value);
  return hasInputJsonShape && fitsInputJsonLimits(value);
}

function fitsInputJsonLimits(value: JSONValue): boolean {
  let count = 0;
  const visit = (node: JSONValue | undefined, depth: number): boolean => {
    count += 1;
    if (count > INPUT_JSON_MAX_VALUES) return false;
    if (node === null || typeof node !== 'object') return true;
    if (depth > INPUT_JSON_MAX_DEPTH) return false;
    const children: readonly (JSONValue | undefined)[] = Array.isArray(node)
      ? node
      : Object.values(node);
    return children.every(child => visit(child, depth + 1));
  };
  return (
    visit(value, 1) &&
    new TextEncoder().encode(JSON.stringify(value)).length <=
      INPUT_JSON_MAX_BYTES
  );
}

function isJSONObject(value: JSONValue): value is JSONObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
