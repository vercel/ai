import {
  createJsonResponseHandler,
  lazySchema,
  postJsonToApi,
  type Resolvable,
  resolve,
  resolveWith,
  removeUndefinedEntries,
  type FetchFunction,
  zodSchema,
} from '@ai-sdk/provider-utils';
import type {
  Experimental_RealtimeModelV4 as RealtimeModelV4,
  Experimental_RealtimeModelV4ClientEvent as RealtimeModelV4ClientEvent,
  Experimental_RealtimeModelV4ClientSecretOptions as RealtimeModelV4ClientSecretOptions,
  Experimental_RealtimeModelV4ClientSecretResult as RealtimeModelV4ClientSecretResult,
  Experimental_RealtimeModelV4ServerConnection as RealtimeModelV4ServerConnection,
  Experimental_RealtimeModelV4ServerEvent as RealtimeModelV4ServerEvent,
  Experimental_RealtimeModelV4SessionConfig as RealtimeModelV4SessionConfig,
  Experimental_RealtimeModelV4SessionIntent as RealtimeModelV4SessionIntent,
} from '@ai-sdk/provider';
import { z } from 'zod/v4';
import { openaiFailedResponseHandler } from '../openai-error';
import {
  buildOpenAISessionConfig,
  parseOpenAIRealtimeServerEvent,
  serializeOpenAIRealtimeClientEvent,
} from './openai-realtime-event-mapper';

const openaiClientSecretResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      value: z.string(),
      expires_at: z.number().nullish(),
    }),
  ),
);

export type OpenAIRealtimeModelConfig = {
  provider: string;
  baseURL: string;
  headers: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
};

export class OpenAIRealtimeModel implements RealtimeModelV4 {
  readonly specificationVersion = 'v4' as const;
  readonly capabilities = {
    conversation: 'turn-based',
    transports: ['websocket'],
    connections: ['client-secret-websocket', 'server-websocket'],
  } as const;
  readonly provider: string;
  readonly modelId: string;

  private readonly config: OpenAIRealtimeModelConfig;

  constructor(modelId: string, config: OpenAIRealtimeModelConfig) {
    this.modelId = modelId;
    this.provider = config.provider;
    this.config = config;
  }

  async doCreateClientSecret(
    options: RealtimeModelV4ClientSecretOptions,
  ): Promise<RealtimeModelV4ClientSecretResult> {
    const url = `${this.config.baseURL}/realtime/client_secrets`;

    const session =
      options.sessionConfig != null
        ? buildOpenAISessionConfig(options.sessionConfig, this.modelId)
        : { type: 'realtime', model: this.modelId };

    const { value: data } = await postJsonToApi({
      url,
      headers: await resolve(this.config.headers),
      body: {
        session,
        ...(options.expiresAfterSeconds != null
          ? {
              // `anchor` is required by the client secrets endpoint; without it
              // the request fails with "Missing required parameter:
              // 'expires_after.anchor'".
              expires_after: {
                anchor: 'created_at',
                seconds: options.expiresAfterSeconds,
              },
            }
          : {}),
      },
      failedResponseHandler: openaiFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        openaiClientSecretResponseSchema,
      ),
      fetch: this.config.fetch,
    });

    return {
      token: data.value,
      url: `wss://${new URL(this.config.baseURL).host}/v1/realtime?model=${encodeURIComponent(this.modelId)}`,
      expiresAt: data.expires_at ?? undefined,
    };
  }

  getWebSocketConfig(options: { token: string; url: string }): {
    url: string;
    protocols?: string[];
  } {
    return {
      url: options.url,
      protocols: ['realtime', `openai-insecure-api-key.${options.token}`],
    };
  }

  getServerWebSocketConfig(options?: {
    intent?: RealtimeModelV4SessionIntent;
  }):
    | RealtimeModelV4ServerConnection
    | PromiseLike<RealtimeModelV4ServerConnection> {
    return resolveWith(this.config.headers, headers => ({
      url: buildServerUrl(
        this.config.baseURL,
        this.modelId,
        options?.intent ?? 'conversation',
      ),
      headers: removeUndefinedEntries(headers),
    }));
  }

  parseServerEvent(raw: unknown): RealtimeModelV4ServerEvent {
    return parseOpenAIRealtimeServerEvent(raw);
  }

  serializeClientEvent(
    event: RealtimeModelV4ClientEvent,
    options?: { intent?: RealtimeModelV4SessionIntent },
  ): unknown {
    return serializeOpenAIRealtimeClientEvent(event, this.modelId, options);
  }

  buildSessionConfig(
    config: RealtimeModelV4SessionConfig,
    options?: { intent?: RealtimeModelV4SessionIntent },
  ): Record<string, unknown> {
    return buildOpenAISessionConfig(config, this.modelId, options);
  }
}

/**
 * Builds the upstream realtime WebSocket URL for a server-initiated connection.
 * Transcription keeps the model in `session.update`; a `?model=` here would
 * open a voice session instead.
 */
function buildServerUrl(
  baseURL: string,
  modelId: string,
  intent: RealtimeModelV4SessionIntent,
): string {
  const url = new URL(baseURL);
  const protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  const base = `${protocol}//${url.host}${url.pathname.replace(/\/$/, '')}`;

  switch (intent) {
    case 'transcription':
      return `${base}/realtime?intent=transcription`;
    case 'conversation':
      return `${base}/realtime?model=${encodeURIComponent(modelId)}`;
    default:
      throw new Error(
        `OpenAI realtime session intent '${intent}' is not supported.`,
      );
  }
}
