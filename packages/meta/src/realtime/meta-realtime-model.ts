import type {
  Experimental_RealtimeModelV4 as RealtimeModelV4,
  Experimental_RealtimeModelV4ClientEvent as RealtimeModelV4ClientEvent,
  Experimental_RealtimeModelV4ServerConnection as RealtimeModelV4ServerConnection,
  Experimental_RealtimeModelV4ServerEvent as RealtimeModelV4ServerEvent,
  Experimental_RealtimeModelV4SessionConfig as RealtimeModelV4SessionConfig,
  Experimental_RealtimeModelV4SessionIntent as RealtimeModelV4SessionIntent,
} from '@ai-sdk/provider';
import {
  isBrowserRuntime,
  resolve,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import {
  parseMetaRealtimeServerEvent,
  serializeMetaRealtimeClientEvent,
} from './meta-realtime-event-mapper';
import {
  buildMetaRealtimeSessionConfig,
  type MetaRealtimeModelId,
} from './meta-realtime-model-options';

export type MetaRealtimeModelConfig = {
  provider: string;
  baseURL: string;
  apiKey: Resolvable<string>;
  headers: Resolvable<Record<string, string | undefined>>;
};

/**
 * Muse Realtime Voice over a server-owned WebSocket. The API key travels in the
 * session handshake, so connect from a trusted server and relay to clients.
 */
export class MetaRealtimeModel implements RealtimeModelV4 {
  readonly specificationVersion = 'v4' as const;
  readonly capabilities = {
    conversation: 'turn-based',
    transports: ['websocket'],
    connections: ['server-websocket'],
    startup: 'session-update',
    finalization: 'transport-close',
  } as const;

  constructor(
    readonly modelId: MetaRealtimeModelId,
    private readonly config: MetaRealtimeModelConfig,
  ) {}

  get provider(): string {
    return this.config.provider;
  }

  async getServerWebSocketConfig(options?: {
    intent?: RealtimeModelV4SessionIntent;
  }): Promise<RealtimeModelV4ServerConnection> {
    this.assertConversationIntent(options);
    const url = new URL(`${this.config.baseURL}/voice/realtime`);
    url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(
      await resolve(this.config.headers),
    )) {
      if (value !== undefined) headers[key] = value;
    }
    return { url: url.toString(), headers };
  }

  parseServerEvent(raw: unknown): RealtimeModelV4ServerEvent {
    return parseMetaRealtimeServerEvent(raw);
  }

  /**
   * `session-update` becomes the session handshake, which carries the API key:
   * send it only as the first event, and only from the server.
   */
  async serializeClientEvent(
    event: RealtimeModelV4ClientEvent,
    options?: { intent?: RealtimeModelV4SessionIntent },
  ): Promise<unknown> {
    this.assertConversationIntent(options);
    if (event.type !== 'session-update') {
      return serializeMetaRealtimeClientEvent(event);
    }
    // A window alias alone does not distinguish some server runtimes from a
    // browser.
    if (isBrowserRuntime() && typeof document !== 'undefined') {
      throw new Error(
        'Meta realtime sessions must start on a server: the session handshake carries your Meta API key, which must never reach the browser. Open the connection with getServerWebSocketConfig() on your server and relay audio to the browser.',
      );
    }
    return {
      model: this.modelId,
      authorization: { access_token: await resolve(this.config.apiKey) },
      session: await buildMetaRealtimeSessionConfig(event.config),
    };
  }

  buildSessionConfig(
    config: RealtimeModelV4SessionConfig,
    options?: { intent?: RealtimeModelV4SessionIntent },
  ): Promise<Record<string, unknown>> {
    this.assertConversationIntent(options);
    return buildMetaRealtimeSessionConfig(config);
  }

  private assertConversationIntent(options?: {
    intent?: RealtimeModelV4SessionIntent;
  }): void {
    if (options?.intent != null && options.intent !== 'conversation') {
      throw new Error(
        `Meta realtime does not support the '${options.intent}' session intent.`,
      );
    }
  }
}
