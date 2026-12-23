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
import { xaiFailedResponseHandler } from '../xai-error';
import { z } from '../zod';
import {
  buildXaiSessionConfig,
  parseXaiRealtimeServerEvent,
  serializeXaiRealtimeClientEvent,
} from './xai-realtime-event-mapper';

const xaiClientSecretResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      value: z.string(),
      expires_at: z.number().nullish(),
    }),
  ),
);

export type XaiRealtimeModelConfig = {
  provider: string;
  baseURL: string;
  headers: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
};

export class XaiRealtimeModel implements RealtimeModelV4 {
  readonly specificationVersion = 'v4' as const;
  readonly capabilities = {
    conversation: 'turn-based',
    transports: ['websocket'],
    connections: ['client-secret-websocket', 'server-websocket'],
  } as const;
  readonly provider: string;
  readonly modelId: string;

  private readonly config: XaiRealtimeModelConfig;

  constructor(modelId: string, config: XaiRealtimeModelConfig) {
    this.modelId = modelId;
    this.provider = config.provider;
    this.config = config;
  }

  async doCreateClientSecret(
    options: RealtimeModelV4ClientSecretOptions,
  ): Promise<RealtimeModelV4ClientSecretResult> {
    const url = `${this.config.baseURL}/realtime/client_secrets`;

    const body: Record<string, unknown> = {};
    if (options.expiresAfterSeconds != null) {
      body.expires_after = { seconds: options.expiresAfterSeconds };
    }

    const { value: data } = await postJsonToApi({
      url,
      headers: await resolve(this.config.headers),
      body,
      failedResponseHandler: xaiFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        xaiClientSecretResponseSchema,
      ),
      fetch: this.config.fetch,
    });

    return {
      token: data.value,
      // xAI selects the voice model from the `model` query parameter on the
      // WebSocket URL. Without it the model choice is silently ignored and the
      // server falls back to its default voice model.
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
      protocols: [`xai-client-secret.${options.token}`],
    };
  }

  getServerWebSocketConfig(options?: {
    intent?: RealtimeModelV4SessionIntent;
  }):
    | RealtimeModelV4ServerConnection
    | PromiseLike<RealtimeModelV4ServerConnection> {
    // xAI exposes only the conversational voice endpoint; fail fast instead of
    // silently downgrading unsupported intents.
    this.assertConversationIntent(options);
    const url = new URL(this.config.baseURL);
    const protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
    const base = `${protocol}//${url.host}${url.pathname.replace(/\/$/, '')}`;
    return resolveWith(this.config.headers, headers => ({
      url: `${base}/realtime?model=${encodeURIComponent(this.modelId)}`,
      headers: removeUndefinedEntries(headers),
    }));
  }

  private assertConversationIntent(options?: {
    intent?: RealtimeModelV4SessionIntent;
  }): void {
    if (options?.intent != null && options.intent !== 'conversation') {
      throw new Error(
        `xAI realtime does not support the '${options.intent}' session intent.`,
      );
    }
  }

  parseServerEvent(raw: unknown): RealtimeModelV4ServerEvent {
    return parseXaiRealtimeServerEvent(raw);
  }

  serializeClientEvent(
    event: RealtimeModelV4ClientEvent,
    options?: { intent?: RealtimeModelV4SessionIntent },
  ): unknown {
    this.assertConversationIntent(options);
    return serializeXaiRealtimeClientEvent(event);
  }

  buildSessionConfig(
    config: RealtimeModelV4SessionConfig,
    options?: { intent?: RealtimeModelV4SessionIntent },
  ): Record<string, unknown> {
    this.assertConversationIntent(options);
    return buildXaiSessionConfig(config);
  }
}
