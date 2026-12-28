import type {
  Experimental_RealtimeModelV4 as RealtimeModelV4,
  Experimental_RealtimeModelV4ClientEvent as RealtimeModelV4ClientEvent,
  Experimental_RealtimeModelV4ServerConnection as RealtimeModelV4ServerConnection,
  Experimental_RealtimeModelV4ServerEvent as RealtimeModelV4ServerEvent,
  Experimental_RealtimeModelV4SessionConfig as RealtimeModelV4SessionConfig,
  Experimental_RealtimeModelV4SessionIntent as RealtimeModelV4SessionIntent,
} from '@ai-sdk/provider';
import { removeUndefinedEntries, resolveWith } from '@ai-sdk/provider-utils';
import type { GoogleRealtimeModelConfig } from '../google-realtime-model';
import {
  GoogleInteractionsRealtimeParser,
  GoogleInteractionsRealtimeSerializer,
  buildGoogleInteractionsRealtimeCreate,
  type GoogleInteractionsCallNames,
} from './google-interactions-realtime-event-mapper';
import type { GoogleInteractionsRealtimeConversation } from './google-interactions-realtime-model-options';

export type GoogleInteractionsRealtimeModelConfig =
  GoogleRealtimeModelConfig & {
    conversation?: GoogleInteractionsRealtimeConversation;
  };

function getInteractionsWebSocketURL(baseURL: string): string {
  const url = new URL(baseURL);
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  url.pathname = `${url.pathname.replace(/\/$/, '')}/interactions/live`;
  return url.toString();
}

/**
 * Realtime model for the Gemini Live Interactions API
 * (`/interactions/live`). Server-side WebSocket connections only.
 *
 * Holds per-connection serializer state (the first `session-update` creates
 * the interaction, and `session-close` completes it), so use one instance per
 * connection.
 */
export class GoogleInteractionsRealtimeModel implements RealtimeModelV4 {
  readonly specificationVersion = 'v4' as const;
  readonly capabilities: {
    readonly conversation: GoogleInteractionsRealtimeConversation;
    readonly transports: readonly ['websocket'];
    readonly connections: readonly ['server-websocket'];
    readonly startup: 'session-update';
    readonly finalization: 'session-close';
  };
  readonly provider: string;
  readonly modelId: string;

  private readonly config: GoogleInteractionsRealtimeModelConfig;
  private readonly conversation: GoogleInteractionsRealtimeConversation;
  private readonly serializer: GoogleInteractionsRealtimeSerializer;
  private readonly parser: GoogleInteractionsRealtimeParser;
  private readonly callNames: GoogleInteractionsCallNames = new Map();

  constructor(modelId: string, config: GoogleInteractionsRealtimeModelConfig) {
    this.modelId = modelId;
    this.provider = config.provider;
    this.config = config;
    this.conversation = config.conversation ?? 'turn-based';
    this.capabilities = {
      conversation: this.conversation,
      transports: ['websocket'],
      connections: ['server-websocket'],
      startup: 'session-update',
      finalization: 'session-close',
    };
    this.serializer = new GoogleInteractionsRealtimeSerializer(
      modelId,
      this.conversation,
      this.callNames,
    );
    this.parser = new GoogleInteractionsRealtimeParser(
      this.conversation,
      this.callNames,
    );
  }

  getServerWebSocketConfig(options?: {
    intent?: RealtimeModelV4SessionIntent;
  }):
    | RealtimeModelV4ServerConnection
    | PromiseLike<RealtimeModelV4ServerConnection> {
    this.assertConversationIntent(options);
    return resolveWith(this.config.headers, headers => ({
      url: getInteractionsWebSocketURL(this.config.baseURL),
      headers: removeUndefinedEntries(headers),
    }));
  }

  private assertConversationIntent(options?: {
    intent?: RealtimeModelV4SessionIntent;
  }): void {
    if (options?.intent != null && options.intent !== 'conversation') {
      throw new Error(
        `Gemini Live Interactions API does not support the '${options.intent}' session intent.`,
      );
    }
  }

  parseServerEvent(
    raw: unknown,
  ): RealtimeModelV4ServerEvent | RealtimeModelV4ServerEvent[] {
    return this.parser.parse(raw);
  }

  createServerEventParser(): ReturnType<
    NonNullable<RealtimeModelV4['createServerEventParser']>
  > {
    const parser = new GoogleInteractionsRealtimeParser(
      this.conversation,
      this.callNames,
    );
    return raw => parser.parse(raw);
  }

  serializeClientEvent(
    event: RealtimeModelV4ClientEvent,
    options?: { intent?: RealtimeModelV4SessionIntent },
  ): ReturnType<RealtimeModelV4['serializeClientEvent']> {
    this.assertConversationIntent(options);
    return this.serializer.serialize(event);
  }

  buildSessionConfig(
    config: RealtimeModelV4SessionConfig,
    options?: { intent?: RealtimeModelV4SessionIntent },
  ): Record<string, unknown> {
    this.assertConversationIntent(options);
    return buildGoogleInteractionsRealtimeCreate(
      config,
      this.modelId,
      this.conversation,
    );
  }
}
