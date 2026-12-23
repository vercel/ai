import {
  InvalidArgumentError,
  UnsupportedFunctionalityError,
  type Experimental_RealtimeModelV4 as RealtimeModelV4,
  type Experimental_RealtimeModelV4ClientEvent as RealtimeModelV4ClientEvent,
  type Experimental_RealtimeModelV4ClientSecretOptions as RealtimeModelV4ClientSecretOptions,
  type Experimental_RealtimeModelV4ClientSecretResult as RealtimeModelV4ClientSecretResult,
  type Experimental_RealtimeModelV4ServerConnection as RealtimeModelV4ServerConnection,
  type Experimental_RealtimeModelV4ServerEvent as RealtimeModelV4ServerEvent,
  type Experimental_RealtimeModelV4SessionConfig as RealtimeModelV4SessionConfig,
  type Experimental_RealtimeModelV4SessionIntent as RealtimeModelV4SessionIntent,
} from '@ai-sdk/provider';
import { isRecord, removeUndefinedEntries } from '@ai-sdk/provider-utils';
import { getGatewayRealtimeProtocols } from './gateway-realtime-auth';
import { z } from './zod';

export type GatewayRealtimeModelLiveConfig = {
  provider: string;
  baseURL: string;
  teamIdOrSlug?: string;
  getHeaders: () => Promise<Record<string, string | undefined>>;
  /** Mints a Live-bound client secret (`vcst_`) server-side. */
  createClientSecret: (params: {
    modelId: string;
    expiresAfterSeconds?: number;
    routeKind: 'live';
  }) => PromiseLike<{ token: string; expiresAt?: number }>;
};

const supportedSessionSettings = new Set([
  'instructions',
  'voice',
  'inputAudioFormat',
  'outputAudioFormat',
  'providerOptions',
]);

/**
 * Live model backed by the AI Gateway.
 *
 * Live is a continuous conversation API: one `session-start` opens the
 * session, PCM audio streams in both directions, and `session-close` ends it
 * with final usage. The client speaks the Gateway's normalized Live protocol
 * on `/v4/ai/live-model`, and the Gateway runs the provider mapping
 * server-side, so server events arrive already normalized.
 */
export class GatewayRealtimeModelLive implements RealtimeModelV4 {
  readonly specificationVersion = 'v4' as const;
  readonly capabilities = {
    conversation: 'continuous',
    transports: ['websocket'],
    connections: ['client-secret-websocket', 'server-websocket'],
    startup: 'session-start',
    finalization: 'session-close',
  } as const;
  readonly provider: string;
  readonly modelId: string;

  private readonly config: GatewayRealtimeModelLiveConfig;

  constructor(modelId: string, config: GatewayRealtimeModelLiveConfig) {
    this.modelId = modelId;
    this.provider = config.provider;
    this.config = config;
  }

  /**
   * Mints a short-lived client secret bound to this Live model. The browser
   * opens the Live WebSocket with it through the `ai-gateway-auth.<token>`
   * subprotocol; the session configuration is sent later in `session-start`.
   */
  async doCreateClientSecret(
    options?: RealtimeModelV4ClientSecretOptions,
  ): Promise<RealtimeModelV4ClientSecretResult> {
    const secret = await this.config.createClientSecret({
      modelId: this.modelId,
      routeKind: 'live',
      ...(options?.expiresAfterSeconds != null && {
        expiresAfterSeconds: options.expiresAfterSeconds,
      }),
    });
    return {
      token: secret.token,
      url: toGatewayLiveUrl(this.config.baseURL, this.modelId),
      ...(secret.expiresAt != null && { expiresAt: secret.expiresAt }),
    };
  }

  getWebSocketConfig(options: { token: string; url: string }): {
    url: string;
    protocols?: string[];
  } {
    return {
      url: options.url,
      protocols: getGatewayRealtimeProtocols(options.token, {
        teamIdOrSlug: this.config.teamIdOrSlug,
      }),
    };
  }

  async getServerWebSocketConfig(options?: {
    intent?: RealtimeModelV4SessionIntent;
  }): Promise<RealtimeModelV4ServerConnection> {
    this.assertConversationIntent(options);

    return {
      url: toGatewayLiveUrl(this.config.baseURL, this.modelId),
      headers: removeUndefinedEntries(await this.config.getHeaders()),
    };
  }

  parseServerEvent(frame: unknown): RealtimeModelV4ServerEvent {
    // AI Gateway already normalizes upstream events server-side, so we trust
    // its payloads instead of running full Zod validation on every audio/event
    // frame (which also keeps forward compatibility with new Gateway events).
    if (!isRecord(frame) || typeof frame.type !== 'string') {
      return {
        type: 'error',
        code: 'invalid_server_event',
        message: 'Invalid AI Gateway Live server event.',
        raw: frame,
      };
    }
    // RealtimeModelV4ServerEvent requires a `raw` field, but Gateway-originated
    // errors have no upstream provider payload so Gateway omits it; backfill it
    // with the error frame itself.
    if (frame.type === 'error' && !('raw' in frame)) {
      return { ...frame, raw: frame } as RealtimeModelV4ServerEvent;
    }
    return frame as RealtimeModelV4ServerEvent;
  }

  serializeClientEvent(
    event: RealtimeModelV4ClientEvent,
    options?: { intent?: RealtimeModelV4SessionIntent },
  ): unknown {
    this.assertConversationIntent(options);
    const eventId =
      'eventId' in event && event.eventId != null
        ? { eventId: event.eventId }
        : {};

    switch (event.type) {
      case 'session-start':
        return {
          type: 'session-start',
          modelId: this.modelId,
          config: this.buildSessionConfig(event.config),
          ...eventId,
        };
      case 'session-close':
      case 'input-audio-mute':
      case 'input-audio-unmute':
        return { type: event.type, ...eventId };
      case 'input-audio-append':
        return { type: 'input-audio-append', audio: event.audio, ...eventId };
      case 'context-append':
        validateContextOptions(event.providerOptions);
        return {
          type: 'context-append',
          content: event.content,
          delegationId: event.delegationId,
          ...(event.providerOptions != null && {
            providerOptions: event.providerOptions,
          }),
          ...eventId,
        };
      default:
        throw new UnsupportedFunctionalityError({
          functionality: `AI Gateway Live client event: ${event.type}`,
        });
    }
  }

  buildSessionConfig(
    config: RealtimeModelV4SessionConfig,
    options?: { intent?: RealtimeModelV4SessionIntent },
  ): RealtimeModelV4SessionConfig {
    this.assertConversationIntent(options);
    for (const [key, value] of Object.entries(config)) {
      if (value != null && !supportedSessionSettings.has(key)) {
        throw new UnsupportedFunctionalityError({
          functionality: `AI Gateway Live session setting: ${key}`,
        });
      }
    }

    validateSessionProviderOptions(config.providerOptions);

    const input = config.inputAudioFormat;
    const output = config.outputAudioFormat;
    for (const [argument, format] of [
      ['inputAudioFormat', input],
      ['outputAudioFormat', output],
    ] as const) {
      if (format != null && !isSupportedAudioFormat(format)) {
        throw new UnsupportedFunctionalityError({
          functionality: `AI Gateway Live ${argument} ${format.type} at ${format.rate ?? 'an unspecified'} Hz; use audio/pcm at 16000 or 24000 Hz, or audio/pcma or audio/pcmu at 8000 Hz`,
        });
      }
    }
    if (
      input != null &&
      output != null &&
      (input.type !== output.type || input.rate !== output.rate)
    ) {
      throw new InvalidArgumentError({
        argument: 'outputAudioFormat',
        message:
          'AI Gateway Live requires the same input and output audio format.',
      });
    }

    return removeUndefinedEntries(config) as RealtimeModelV4SessionConfig;
  }

  private assertConversationIntent(options?: {
    intent?: RealtimeModelV4SessionIntent;
  }): void {
    if (options?.intent != null && options.intent !== 'conversation') {
      throw new Error(
        `AI Gateway Live does not support the '${options.intent}' session intent.`,
      );
    }
  }
}

type LiveSchemas = ReturnType<typeof createLiveSchemas>;
let cachedLiveSchemas: LiveSchemas | undefined;

function getLiveSchemas(): LiveSchemas {
  return (cachedLiveSchemas ??= createLiveSchemas());
}

// Ideally `@ai-sdk/gateway` would not duplicate provider-specific option
// validation for OpenAI Live here; this lives client-side as a fail-fast guard
// for Gateway's WebSocket-only Live subset until centralized providerOptions /
// model capabilities handling replaces it.
function createLiveSchemas() {
  const closedObject = <T extends Parameters<typeof z.object>[0]>(shape: T) =>
    // Reject any defined unknown keys while still ignoring keys set to undefined.
    z.catchall(z.object(shape), z.optional(z.never()));

  const inputMessageSchema = z.discriminatedUnion('role', [
    closedObject({
      type: z.literal('message'),
      role: z.enum(['developer', 'user']),
      content: z
        .array(
          closedObject({
            type: z.literal('input_text'),
            text: z.string(),
          }),
        )
        .check(z.length(1)),
    }),
    closedObject({
      type: z.literal('message'),
      role: z.literal('assistant'),
      content: z
        .array(
          closedObject({
            type: z.enum(['text', 'output_text']),
            text: z.string(),
          }),
        )
        .check(z.length(1)),
    }),
  ]);

  return {
    openaiOptions: {
      delegation: z.nullable(closedObject({ type: z.literal('client') })),
      input: z.array(inputMessageSchema).check(z.maxLength(128)),
      speechEagerness: z.enum(['low', 'medium', 'high']),
      store: z.boolean(),
      voice: closedObject({ id: z.string().check(z.minLength(1)) }),
    },
    contextProviderOptions: closedObject({
      openai: z.optional(
        closedObject({
          channel: z.optional(
            z.enum(['commentary', 'instructions', 'thinking']),
          ),
        }),
      ),
    }),
  };
}

const openaiLiveOptionMessages: Record<
  Exclude<keyof LiveSchemas['openaiOptions'], 'delegation'>,
  string
> = {
  input:
    'input must be at most 128 messages, each { type: "message", role, content: [{ type, text }] }.',
  speechEagerness: 'speechEagerness must be "low", "medium", or "high".',
  store: 'store must be a boolean.',
  voice: 'voice must be { id: string } with a nonempty id.',
};

/** Gateway options stay service-owned; OpenAI Live options are WebSocket-only. */
function validateSessionProviderOptions(providerOptions: unknown): void {
  if (providerOptions == null) return;
  if (!isRecord(providerOptions))
    throw new InvalidArgumentError({
      argument: 'providerOptions',
      message: 'providerOptions must be an object.',
    });
  for (const [namespace, options] of Object.entries(providerOptions)) {
    if (options === undefined) continue;
    if (namespace !== 'gateway' && namespace !== 'openai')
      throw new UnsupportedFunctionalityError({
        functionality: `AI Gateway Live provider options namespace: ${namespace}`,
      });
    if (!isRecord(options))
      throw new InvalidArgumentError({
        argument: `providerOptions.${namespace}`,
        message: `providerOptions.${namespace} must be an object.`,
      });
  }
  const openai = providerOptions.openai;
  if (!isRecord(openai)) return;
  const { openaiOptions } = getLiveSchemas();
  for (const [key, value] of Object.entries(openai)) {
    if (value === undefined) continue;
    if (!Object.hasOwn(openaiOptions, key))
      throw new UnsupportedFunctionalityError({
        functionality: `AI Gateway Live OpenAI option: ${key}`,
      });
    const optionKey = key as keyof typeof openaiOptions;
    if (!openaiOptions[optionKey].safeParse(value).success) {
      if (optionKey === 'delegation')
        throw new UnsupportedFunctionalityError({
          functionality:
            'AI Gateway Live delegation other than { type: "client" } or null',
        });
      throw new InvalidArgumentError({
        argument: `providerOptions.openai.${optionKey}`,
        message: openaiLiveOptionMessages[optionKey],
      });
    }
  }
}

function validateContextOptions(providerOptions: unknown): void {
  if (providerOptions == null) return;
  if (
    !getLiveSchemas().contextProviderOptions.safeParse(providerOptions).success
  )
    throw new UnsupportedFunctionalityError({
      functionality:
        'AI Gateway Live context options other than openai.channel commentary, instructions, or thinking',
    });
}

function isSupportedAudioFormat(format: {
  type: string;
  rate?: number;
}): boolean {
  return format.type === 'audio/pcm'
    ? format.rate === 16000 || format.rate === 24000
    : (format.type === 'audio/pcma' || format.type === 'audio/pcmu') &&
        format.rate === 8000;
}

/** Live WebSocket URL; the model id rides `?ai-model-id=` like the realtime route. */
function toGatewayLiveUrl(baseURL: string, modelId: string): string {
  const url = new URL(`${baseURL.replace(/^http/, 'ws')}/live-model`);
  url.searchParams.set('ai-model-id', modelId);
  return url.toString();
}
