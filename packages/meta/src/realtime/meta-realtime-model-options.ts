import {
  InvalidArgumentError,
  UnsupportedFunctionalityError,
  type Experimental_RealtimeModelV4SessionConfig as RealtimeModelV4SessionConfig,
} from '@ai-sdk/provider';
import {
  lazySchema,
  parseProviderOptions,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { MetaModelIds } from '../meta-model-catalog';

export type MetaRealtimeModelId = MetaModelIds['realtime'] | (string & {});

export const metaRealtimeModelOptionsSchema = lazySchema(() =>
  zodSchema(
    z.strictObject({
      /**
       * Whether the model replies as soon as a user turn ends. Set to `false`
       * to hold the reply until you send `response-create`. Defaults to `true`.
       */
      createResponse: z.boolean().optional(),

      /**
       * Who handles delegated work: your own agent (`client`), or a Muse model
       * through the Responses API (`responses`). Leave unset for a conversation
       * without delegation, where the model cannot look anything up.
       */
      delegation: z
        .discriminatedUnion('type', [
          z.strictObject({ type: z.literal('client') }),
          z.strictObject({
            type: z.literal('responses'),
            /** The Muse model that does the delegated work. */
            model: z.string().min(1).optional(),
            /** Instructions for the delegated model. */
            instructions: z.string().optional(),
            reasoningEffort: z
              .enum(['low', 'medium', 'high', 'xhigh', 'max'])
              .optional(),
            /**
             * Tools the delegated model runs itself. Use client delegation to
             * run your own tools.
             */
            tools: z
              .array(z.strictObject({ type: z.literal('web_search') }))
              .optional(),
          }),
        ])
        .optional(),

      /** What the delegated backend can do, as shown to the voice model. */
      delegationInstructions: z.string().optional(),

      /** A cap on the length of each reply, in tokens. */
      maxOutputTokens: z.number().int().positive().optional(),

      /** Earlier turns to start the conversation from. */
      preseededHistory: z
        .array(
          z.strictObject({
            role: z.enum(['user', 'assistant', 'developer']),
            text: z.string(),
          }),
        )
        .optional(),

      /**
       * Stable end-user identifier for abuse detection. Meta rejects
       * `responses` delegation without it.
       */
      safetyIdentifier: z.string().min(1).optional(),
    }),
  ),
);

export type MetaRealtimeModelOptions = InferSchema<
  typeof metaRealtimeModelOptionsSchema
>;

const supportedSessionSettings = new Set([
  'instructions',
  'voice',
  'inputAudioFormat',
  'outputAudioFormat',
  'outputModalities',
  'inputAudioTranscription',
  'outputAudioTranscription',
  'turnDetection',
  'tools',
  'providerOptions',
]);

// Muse Realtime Voice accepts 16-bit PCM at 24 kHz in both directions.
const pcmFormat = { type: 'audio/pcm', rate: 24000 } as const;

// `endpointing_delay_ms` accepts only these values.
const endpointingDelaysMs = [200, 400, 600, 800, 1000];

/**
 * Builds the `session` object of the Muse Realtime Voice handshake. Settings
 * are fixed for the life of the session.
 */
export async function buildMetaRealtimeSessionConfig(
  config: RealtimeModelV4SessionConfig,
): Promise<Record<string, unknown>> {
  for (const [key, value] of Object.entries(config)) {
    if (value !== undefined && !supportedSessionSettings.has(key)) {
      throw new UnsupportedFunctionalityError({
        functionality: `Meta realtime session setting: ${key}`,
      });
    }
  }
  // Meta always transcribes both sides, so only a custom transcription
  // setup is unsupported.
  for (const key of [
    'inputAudioTranscription',
    'outputAudioTranscription',
  ] as const) {
    const transcription = config[key];
    if (
      transcription != null &&
      (transcription.model !== undefined ||
        transcription.language !== undefined ||
        transcription.prompt !== undefined)
    ) {
      throw new UnsupportedFunctionalityError({
        functionality: `Meta realtime ${key} settings; both sides are always transcribed`,
      });
    }
  }
  if (config.tools != null && config.tools.length > 0) {
    throw new UnsupportedFunctionalityError({
      functionality:
        'Meta realtime tools; the voice model delegates work instead of calling tools, so use providerOptions.meta.delegation',
    });
  }
  if (
    config.outputModalities != null &&
    (config.outputModalities.length !== 1 ||
      config.outputModalities[0] !== 'audio')
  ) {
    throw new UnsupportedFunctionalityError({
      functionality:
        'Meta realtime output modalities other than audio; replies are audio with a transcript',
    });
  }
  for (const [argument, format] of [
    ['inputAudioFormat', config.inputAudioFormat],
    ['outputAudioFormat', config.outputAudioFormat],
  ] as const) {
    if (
      format != null &&
      (format.type !== pcmFormat.type ||
        (format.rate !== undefined && format.rate !== pcmFormat.rate))
    ) {
      throw new InvalidArgumentError({
        argument,
        message: 'Meta realtime supports only audio/pcm at 24000 Hz.',
      });
    }
  }

  const options =
    (await parseProviderOptions({
      provider: 'meta',
      providerOptions: config.providerOptions,
      schema: metaRealtimeModelOptionsSchema,
    })) ?? {};
  const delegation = options.delegation;

  const turnDetection = buildTurnDetection(
    config.turnDetection,
    options.createResponse,
  );

  return {
    ...(config.instructions !== undefined
      ? { instructions: config.instructions }
      : {}),
    audio: {
      input: {
        format: pcmFormat,
        ...(turnDetection !== undefined
          ? { turn_detection: turnDetection }
          : {}),
      },
      output: {
        format: pcmFormat,
        ...(config.voice !== undefined ? { voice: config.voice } : {}),
      },
    },
    ...(options.maxOutputTokens !== undefined
      ? { max_output_tokens: options.maxOutputTokens }
      : {}),
    ...(delegation?.type === 'client'
      ? { delegation: { type: 'CLIENT' } }
      : {}),
    ...(delegation?.type === 'responses'
      ? {
          delegation: {
            type: 'RESPONSES',
            responses: {
              ...(delegation.model !== undefined
                ? { model: delegation.model }
                : {}),
              ...(delegation.instructions !== undefined
                ? { instructions: delegation.instructions }
                : {}),
              ...(delegation.reasoningEffort !== undefined
                ? { reasoning: { effort: delegation.reasoningEffort } }
                : {}),
              ...(delegation.tools !== undefined
                ? { tools: delegation.tools }
                : {}),
            },
          },
        }
      : {}),
    ...(options.delegationInstructions !== undefined
      ? { delegation_instructions: options.delegationInstructions }
      : {}),
    ...(options.preseededHistory !== undefined
      ? { preseeded_history: options.preseededHistory }
      : {}),
    ...(options.safetyIdentifier !== undefined
      ? { safety_identifier: options.safetyIdentifier }
      : {}),
  };
}

function buildTurnDetection(
  turnDetection: RealtimeModelV4SessionConfig['turnDetection'],
  createResponse: boolean | undefined,
): Record<string, unknown> | undefined {
  if (turnDetection === undefined) {
    return createResponse === undefined
      ? undefined
      : {
          create_response: createResponse,
          vad_settings: { type: 'native_vad' },
        };
  }
  if (turnDetection === null || turnDetection.type === 'disabled') {
    return {
      create_response: createResponse ?? true,
      vad_settings: { type: 'manual_endpointing' },
    };
  }
  if (turnDetection.type !== 'server-vad') {
    throw new UnsupportedFunctionalityError({
      functionality: `Meta realtime turn detection: ${turnDetection.type}`,
    });
  }
  if (
    turnDetection.threshold !== undefined ||
    turnDetection.prefixPaddingMs !== undefined
  ) {
    throw new UnsupportedFunctionalityError({
      functionality:
        'Meta realtime turn detection threshold and prefix padding; only silenceDurationMs is supported',
    });
  }
  const delay = turnDetection.silenceDurationMs;
  if (delay !== undefined && !endpointingDelaysMs.includes(delay)) {
    throw new InvalidArgumentError({
      argument: 'turnDetection.silenceDurationMs',
      message: `Meta realtime supports a silence duration of ${endpointingDelaysMs.join(', ')} ms.`,
    });
  }
  return {
    create_response: createResponse ?? true,
    vad_settings: {
      type: 'native_vad',
      ...(delay !== undefined ? { endpointing_delay_ms: delay } : {}),
    },
  };
}
