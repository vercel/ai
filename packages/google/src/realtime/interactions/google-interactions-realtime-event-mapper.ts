import {
  InvalidArgumentError,
  UnsupportedFunctionalityError,
  type Experimental_RealtimeModelV4ClientEvent as RealtimeModelV4ClientEvent,
  type Experimental_RealtimeModelV4FunctionCallOutput as RealtimeModelV4FunctionCallOutput,
  type Experimental_RealtimeModelV4ServerEvent as RealtimeModelV4ServerEvent,
  type Experimental_RealtimeModelV4SessionConfig as RealtimeModelV4SessionConfig,
  type Experimental_RealtimeModelV4Usage as RealtimeModelV4Usage,
} from '@ai-sdk/provider';
import { isRecord, safeParseJSON } from '@ai-sdk/provider-utils';
import type {
  GoogleInteractionsRealtimeConversation,
  GoogleInteractionsRealtimeModelOptions,
} from './google-interactions-realtime-model-options';

const thinkingLevels = new Set(['minimal', 'low', 'medium', 'high']);

function unsupported(functionality: string): UnsupportedFunctionalityError {
  return new UnsupportedFunctionalityError({
    functionality: `Gemini Live Interactions API ${functionality}`,
  });
}

function getGoogleOptions(
  config: RealtimeModelV4SessionConfig | undefined,
): GoogleInteractionsRealtimeModelOptions {
  const google = config?.providerOptions?.google;
  return isRecord(google) ? google : {};
}

function isManualVad(config: RealtimeModelV4SessionConfig): boolean {
  // The spec treats `null` and `{ type: 'disabled' }` as push-to-talk.
  return (
    config.turnDetection === null || config.turnDetection?.type === 'disabled'
  );
}

function buildFunctionTools(
  config: RealtimeModelV4SessionConfig,
): Array<Record<string, unknown>> {
  return (config.tools ?? []).map(tool => ({
    type: 'function',
    name: tool.name,
    ...(tool.description != null ? { description: tool.description } : {}),
    parameters: tool.parameters,
  }));
}

function buildTools(
  config: RealtimeModelV4SessionConfig,
): Array<Record<string, unknown>> {
  const tools = buildFunctionTools(config);
  if (getGoogleOptions(config).googleSearch === true) {
    tools.push({ type: 'google_search' });
  }
  return tools;
}

/**
 * Builds the `interaction.create` payload for a normalized session config.
 * `store: false` is always sent because live interactions require it.
 */
export function buildGoogleInteractionsRealtimeCreate(
  config: RealtimeModelV4SessionConfig,
  modelId: string,
  conversation: GoogleInteractionsRealtimeConversation,
): Record<string, unknown> {
  const google = getGoogleOptions(config);
  const generationConfig: Record<string, unknown> = {};

  if (config.voice != null || google.language != null) {
    generationConfig.speech_config = [
      {
        ...(config.voice != null ? { voice: config.voice } : {}),
        ...(google.language != null ? { language: google.language } : {}),
      },
    ];
  }

  const thinkingLevel = google.thinkingConfig?.thinkingLevel;
  if (thinkingLevel != null) {
    if (!thinkingLevels.has(thinkingLevel)) {
      throw new InvalidArgumentError({
        argument: 'providerOptions.google.thinkingConfig.thinkingLevel',
        message: `Unsupported thinking level '${thinkingLevel}'; use minimal, low, medium, or high.`,
      });
    }
    generationConfig.thinking_level = thinkingLevel;
  }

  const audioConfig: Record<string, unknown> = {};
  const turnDetection = config.turnDetection;
  if (isManualVad(config)) {
    if (conversation === 'continuous') {
      throw unsupported(
        'manual turn detection in continuous conversations; turn-taking is automatic',
      );
    }
    audioConfig.vad_mode = 'manual';
  } else if (
    turnDetection?.silenceDurationMs != null ||
    turnDetection?.prefixPaddingMs != null
  ) {
    if (conversation === 'continuous') {
      throw unsupported(
        'turn detection tuning in continuous conversations; turn-taking is automatic',
      );
    }
    if (turnDetection.silenceDurationMs != null) {
      audioConfig.silence_duration_ms = turnDetection.silenceDurationMs;
    }
    if (turnDetection.prefixPaddingMs != null) {
      audioConfig.prefix_padding_ms = turnDetection.prefixPaddingMs;
    }
  }
  const input = config.inputAudioFormat;
  if (input != null) {
    if (input.type !== 'audio/pcm') {
      throw unsupported(`input audio format ${input.type}; use audio/pcm`);
    }
    if (input.rate != null) {
      audioConfig.input_stream = `audio/pcm;rate=${input.rate}`;
    }
  }
  const output = config.outputAudioFormat;
  if (
    output != null &&
    (output.type !== 'audio/pcm' ||
      (output.rate != null && output.rate !== 24000))
  ) {
    throw unsupported(
      `output audio format ${output.type} at ${output.rate ?? 'an unspecified'} Hz; output is audio/pcm at 24000 Hz`,
    );
  }
  if (Object.keys(audioConfig).length > 0) {
    generationConfig.audio_config = audioConfig;
  }

  const tools = buildTools(config);

  return {
    event_type: 'interaction.create',
    model: modelId,
    store: false,
    ...(config.instructions != null
      ? { system_instruction: config.instructions }
      : {}),
    ...(tools.length > 0 ? { tools } : {}),
    ...(Object.keys(generationConfig).length > 0
      ? { generation_config: generationConfig }
      : {}),
  };
}

function isSameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Function names by call ID, shared by a model's parser and serializer so a
 * `function_result` can carry the name when the normalized output omits it.
 */
export type GoogleInteractionsCallNames = Map<string, string>;

/**
 * Serializes normalized client events for one live interaction. The first
 * `session-update` creates the interaction; later ones update it.
 */
export class GoogleInteractionsRealtimeSerializer {
  private config: RealtimeModelV4SessionConfig | undefined;

  constructor(
    private readonly modelId: string,
    private readonly conversation: GoogleInteractionsRealtimeConversation,
    private readonly callNames: GoogleInteractionsCallNames = new Map(),
  ) {}

  serialize(event: RealtimeModelV4ClientEvent): unknown {
    switch (event.type) {
      case 'session-update':
        return this.serializeSessionUpdate(event.config);

      case 'input-audio-append':
        return { event_type: 'input.audio.append', data: event.audio };

      case 'input-video-append':
        return {
          event_type: 'input.video.append',
          mime_type: event.mediaType,
          data: event.frame,
        };

      // With manual turn detection, clear opens a new user turn (barge-in)
      // and commit ends it. Automatic turn detection needs neither.
      case 'input-audio-clear':
        return this.isManualVad()
          ? { event_type: 'input.audio.activity_start' }
          : null;

      case 'input-audio-commit':
        return this.isManualVad()
          ? { event_type: 'input.audio.activity_end' }
          : null;

      // `interaction.cancel` ends the whole interaction, so a response-level
      // cancel has no wire equivalent.
      case 'response-create':
      case 'response-cancel':
      case 'conversation-item-truncate':
        return null;

      case 'conversation-item-create': {
        const item = event.item;
        switch (item.type) {
          case 'text-message':
            if (this.conversation === 'continuous') {
              throw unsupported(
                'text input in continuous conversations; stream audio instead',
              );
            }
            return {
              event_type: 'input',
              content: [{ type: 'text', text: item.text }],
            };
          case 'function-call-output':
            return serializeFunctionResult(
              item,
              item.name ?? this.callNames.get(item.callId),
            );
          case 'audio-message':
            throw unsupported('audio message items; stream audio instead');
        }
        break;
      }

      // Completes the interaction on the server; `interaction.completed`
      // follows. (`interaction.disconnect` would only detach this client.)
      case 'session-close':
        return { event_type: 'interaction.complete' };

      case 'session-start':
      case 'input-audio-mute':
      case 'input-audio-unmute':
      case 'context-append':
        throw unsupported(`client event: ${event.type}`);
    }

    throw unsupported(
      `client event: ${(event as { type?: unknown }).type as string}`,
    );
  }

  private isManualVad(): boolean {
    return this.config != null && isManualVad(this.config);
  }

  private serializeSessionUpdate(
    config: RealtimeModelV4SessionConfig,
  ): unknown {
    const current = this.config;
    if (current == null) {
      const create = buildGoogleInteractionsRealtimeCreate(
        config,
        this.modelId,
        this.conversation,
      );
      this.config = config;
      return create;
    }

    const continuous = this.conversation === 'continuous';
    const updatable = continuous
      ? 'only custom function tools can be updated'
      : 'only instructions and tools can be updated';

    for (const [key, value] of Object.entries(config)) {
      if (
        key === 'tools' ||
        key === 'providerOptions' ||
        value === undefined ||
        (key === 'instructions' && !continuous)
      )
        continue;
      if (
        !isSameValue(value, current[key as keyof RealtimeModelV4SessionConfig])
      ) {
        throw unsupported(`mid-session change of ${key}; ${updatable}`);
      }
    }

    const currentGoogle = getGoogleOptions(current);
    const nextGoogle = getGoogleOptions(config);
    for (const [key, value] of Object.entries(nextGoogle)) {
      if ((key === 'googleSearch' && !continuous) || value === undefined)
        continue;
      if (
        !isSameValue(
          value,
          currentGoogle[key as keyof GoogleInteractionsRealtimeModelOptions],
        )
      ) {
        throw unsupported(
          `mid-session change of providerOptions.google.${key}; ${updatable}`,
        );
      }
    }

    const googleSearchChanged =
      nextGoogle.googleSearch !== undefined &&
      nextGoogle.googleSearch !== currentGoogle.googleSearch;
    const merged: RealtimeModelV4SessionConfig = {
      ...current,
      ...(config.instructions !== undefined
        ? { instructions: config.instructions }
        : {}),
      ...(config.tools !== undefined ? { tools: config.tools } : {}),
      providerOptions: {
        ...current.providerOptions,
        google: {
          ...currentGoogle,
          ...(googleSearchChanged
            ? { googleSearch: nextGoogle.googleSearch }
            : {}),
        },
      },
    };
    this.config = merged;

    const update: Record<string, unknown> = {
      event_type: 'interaction.update',
    };
    if (continuous) {
      // Continuous conversations accept custom-function-only tool updates.
      if (config.tools !== undefined) update.tools = buildFunctionTools(merged);
    } else {
      if (config.instructions != null) {
        update.system_instruction = config.instructions;
      }
      if (config.tools !== undefined || googleSearchChanged) {
        update.tools = buildTools(merged);
      }
    }
    return Object.keys(update).length > 1 ? update : null;
  }
}

async function serializeFunctionResult(
  item: RealtimeModelV4FunctionCallOutput,
  name: string | undefined,
): Promise<unknown> {
  const parsed = await safeParseJSON({ text: item.output });
  const value = parsed.success ? parsed.value : item.output;
  // Objects pass through; strings, numbers, arrays and null are wrapped.
  const result =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value
      : { output: value };
  return {
    event_type: 'function_result',
    call_id: item.callId,
    ...(name != null ? { name } : {}),
    is_error: false,
    result,
  };
}

type InteractionsWireEvent = {
  event_type?: string;
  interaction_id?: string;
  interaction?: { id?: string; status?: string; usage?: unknown };
  data?: string;
  transcript_id?: string;
  source?: string;
  text?: string;
  transcription_type?: string;
  call_id?: string;
  name?: string;
  arguments?: unknown;
  status?: string;
  message?: string;
  code?: string | number;
  error?: { message?: string; code?: string | number; status?: string };
  usage?: unknown;
};

type TranscriptState = {
  source: 'user' | 'model';
  responseId: string;
  itemId: string;
  text: string;
};

// Statuses that do not end the current response.
const nonTerminalStatuses = new Set([
  'in_progress',
  'queued',
  'requires_continuation',
]);

/**
 * Stateful server event parser for one live interaction. Interactions events
 * carry no response or item IDs, so synthetic IDs are derived from
 * `interaction.status_update` turns and transcript IDs.
 */
export class GoogleInteractionsRealtimeParser {
  private responseCounter = 0;
  private responseOpen = false;
  private audioOpen = false;
  private responseUsage: RealtimeModelV4Usage | undefined;
  private readonly transcripts = new Map<string, TranscriptState>();

  constructor(
    private readonly conversation: GoogleInteractionsRealtimeConversation,
    private readonly callNames: GoogleInteractionsCallNames = new Map(),
  ) {}

  private get responseId(): string {
    return `google-resp-${this.responseCounter}`;
  }

  private get itemId(): string {
    return `google-item-${this.responseCounter}`;
  }

  parse(
    raw: unknown,
  ): RealtimeModelV4ServerEvent | RealtimeModelV4ServerEvent[] {
    // The server may batch several events into one `{ events: [...] }` frame.
    const events =
      isRecord(raw) && Array.isArray(raw.events)
        ? raw.events.flatMap(event => this.parseEvent(event))
        : this.parseEvent(raw);
    return events.length === 1 ? events[0] : events;
  }

  private openResponse(raw: unknown): RealtimeModelV4ServerEvent[] {
    if (this.responseOpen) return [];
    this.responseCounter++;
    this.responseOpen = true;
    this.audioOpen = false;
    this.responseUsage = undefined;
    return [{ type: 'response-created', responseId: this.responseId, raw }];
  }

  private closeResponse(
    status: string,
    raw: unknown,
  ): RealtimeModelV4ServerEvent[] {
    if (!this.responseOpen) return [];
    const events: RealtimeModelV4ServerEvent[] = [];
    if (this.audioOpen) {
      events.push({
        type: 'audio-done',
        responseId: this.responseId,
        itemId: this.itemId,
        raw,
      });
    }
    events.push({
      type: 'response-done',
      responseId: this.responseId,
      status,
      ...(this.responseUsage != null ? { usage: this.responseUsage } : {}),
      raw,
    });
    this.responseOpen = false;
    this.audioOpen = false;
    this.responseUsage = undefined;
    return events;
  }

  private parseEvent(raw: unknown): RealtimeModelV4ServerEvent[] {
    const data = (isRecord(raw) ? raw : {}) as InteractionsWireEvent;
    const eventType = data.event_type ?? 'unknown';
    const custom = (): RealtimeModelV4ServerEvent[] => [
      { type: 'custom', rawType: eventType, raw },
    ];
    const turnBased = this.conversation === 'turn-based';
    const sessionId = data.interaction_id ?? data.interaction?.id;

    switch (eventType) {
      case 'interaction.created':
      case 'interaction.connected':
        // `session-started` lets session-close finalization track the
        // interaction; `session-created` marks the session ready.
        return [
          {
            type: 'session-created',
            ...(sessionId != null ? { sessionId } : {}),
            raw,
          },
          ...(sessionId != null
            ? [{ type: 'session-started' as const, sessionId, raw }]
            : []),
        ];

      case 'interaction.status_update': {
        const status = data.status ?? 'unknown';
        const events =
          status === 'in_progress'
            ? this.openResponse(raw)
            : nonTerminalStatuses.has(status)
              ? []
              : this.closeResponse(
                  status === 'idle' ? 'completed' : status,
                  raw,
                );
        const sessionUsage = getSessionUsage(raw);
        if (sessionUsage != null) events.push(sessionUsage);
        return events.length > 0 ? events : custom();
      }

      case 'interaction.completed':
      case 'interaction.cancelled':
      case 'interaction.canceled': {
        if (data.interaction?.status === 'requires_continuation') {
          return custom();
        }
        const reason =
          eventType === 'interaction.completed' ? 'completed' : 'cancelled';
        return [
          ...this.closeResponse(reason, raw),
          {
            type: 'session-closed',
            ...(sessionId != null ? { sessionId } : {}),
            // Only duration-billed models report session time.
            usage: { seconds: getSessionSeconds(raw) ?? 0 },
            reason,
            raw,
          },
        ];
      }

      // Per-turn token deltas: summed onto the open response's response-done.
      case 'usage_update': {
        const usage = mapInteractionsUsage(
          isRecord(data.usage) ? data.usage : raw,
        );
        if (usage == null) return custom();
        if (this.responseOpen) {
          this.responseUsage = addUsage(this.responseUsage, usage);
          return custom();
        }
        return [{ type: 'custom', rawType: eventType, usage, raw }];
      }

      case 'output.audio.start': {
        const events = turnBased ? this.openResponse(raw) : [];
        return events.length > 0 ? events : custom();
      }

      case 'output.audio.append': {
        if (!data.data) return custom();
        if (!turnBased) return [{ type: 'audio-chunk', delta: data.data, raw }];
        const events = this.openResponse(raw);
        this.audioOpen = true;
        events.push({
          type: 'audio-delta',
          responseId: this.responseId,
          itemId: this.itemId,
          delta: data.data,
          raw,
        });
        return events;
      }

      case 'output.audio.stop': {
        if (!turnBased || !this.audioOpen) return custom();
        this.audioOpen = false;
        return [
          {
            type: 'audio-done',
            responseId: this.responseId,
            itemId: this.itemId,
            raw,
          },
        ];
      }

      case 'output.transcript.start': {
        if (data.transcript_id == null) return custom();
        const { events } = this.startTranscript(
          data.transcript_id,
          data.source,
          raw,
        );
        return events.length > 0 ? events : custom();
      }

      case 'output.transcript.delta': {
        if (
          data.transcript_id == null ||
          !data.text ||
          data.transcription_type?.toLowerCase() === 'interim'
        )
          return custom();
        const existing = this.transcripts.get(data.transcript_id);
        const { events, transcript } =
          existing != null
            ? { events: [], transcript: existing }
            : this.startTranscript(data.transcript_id, data.source, raw);
        transcript.text += data.text;
        if (transcript.source === 'user') {
          events.push({
            type: 'input-transcription-completed',
            itemId: transcript.itemId,
            transcript: transcript.text,
            raw,
          });
        } else {
          events.push({
            type: 'audio-transcript-delta',
            responseId: transcript.responseId,
            itemId: transcript.itemId,
            delta: data.text,
            raw,
          });
        }
        return events;
      }

      case 'output.transcript.stop': {
        const transcript =
          data.transcript_id != null
            ? this.transcripts.get(data.transcript_id)
            : undefined;
        if (transcript == null) return custom();
        this.transcripts.delete(data.transcript_id!);
        if (transcript.source === 'user') {
          return transcript.text === ''
            ? custom()
            : [
                {
                  type: 'input-transcription-completed',
                  itemId: transcript.itemId,
                  transcript: transcript.text,
                  raw,
                },
              ];
        }
        return [
          {
            type: 'audio-transcript-done',
            responseId: transcript.responseId,
            itemId: transcript.itemId,
            transcript: transcript.text,
            raw,
          },
        ];
      }

      case 'function_call': {
        if (data.call_id == null || data.name == null) return custom();
        this.callNames.set(data.call_id, data.name);
        const events = turnBased ? this.openResponse(raw) : [];
        const args =
          typeof data.arguments === 'string'
            ? data.arguments
            : JSON.stringify(data.arguments ?? {});
        events.push(
          {
            type: 'function-call-arguments-delta',
            responseId: this.responseId,
            itemId: this.itemId,
            callId: data.call_id,
            delta: args,
            raw,
          },
          {
            type: 'function-call-arguments-done',
            responseId: this.responseId,
            itemId: this.itemId,
            callId: data.call_id,
            name: data.name,
            arguments: args,
            raw,
          },
        );
        return events;
      }

      case 'output.interrupted':
        return [{ type: 'speech-started', raw }];

      case 'error': {
        const code = data.error?.code ?? data.code ?? data.error?.status;
        return [
          {
            type: 'error',
            message:
              data.error?.message ??
              data.message ??
              'Gemini Live Interactions error',
            ...(code != null ? { code: String(code) } : {}),
            raw,
          },
        ];
      }

      // Includes `interaction.requires_reconnection` (the client reconnects
      // with `interaction.connect`) and informational `step.*` events.
      default:
        return custom();
    }
  }

  private startTranscript(
    transcriptId: string,
    source: string | undefined,
    raw: unknown,
  ): { events: RealtimeModelV4ServerEvent[]; transcript: TranscriptState } {
    const isUser = source === 'user';
    const events =
      !isUser && this.conversation === 'turn-based'
        ? this.openResponse(raw)
        : [];
    const transcript: TranscriptState = isUser
      ? {
          source: 'user',
          responseId: this.responseId,
          itemId: `google-input-${transcriptId}`,
          text: '',
        }
      : {
          source: 'model',
          responseId: this.responseId,
          itemId:
            this.conversation === 'turn-based'
              ? this.itemId
              : `google-transcript-${transcriptId}`,
          text: '',
        };
    this.transcripts.set(transcriptId, transcript);
    return { events, transcript };
  }
}

/**
 * Cumulative session time of duration-billed models. Seconds with video are
 * billed at the audio and video rate instead of the audio rate, so the two
 * counters are disjoint and their sum is the connected session time.
 */
function getSessionSeconds(raw: unknown): number | undefined {
  if (!isRecord(raw)) return undefined;
  const interaction = isRecord(raw.interaction) ? raw.interaction : undefined;
  for (const source of [raw.usage, interaction?.usage, raw]) {
    if (!isRecord(source)) continue;
    const audio = source.total_audio_seconds;
    const audioVideo = source.total_audio_video_seconds;
    if (typeof audio !== 'number' && typeof audioVideo !== 'number') continue;
    return (
      (typeof audio === 'number' ? audio : 0) +
      (typeof audioVideo === 'number' ? audioVideo : 0)
    );
  }
  return undefined;
}

function getSessionUsage(raw: unknown): RealtimeModelV4ServerEvent | undefined {
  const seconds = getSessionSeconds(raw);
  return seconds == null
    ? undefined
    : { type: 'session-usage', usage: { seconds }, raw };
}

type TokensByModality = Array<{ modality?: unknown; tokens?: unknown }>;

function sumByModality(details: unknown): { text?: number; audio?: number } {
  if (!Array.isArray(details)) return {};
  const totals: { text?: number; audio?: number } = {};
  for (const detail of details as TokensByModality) {
    if (!isRecord(detail) || typeof detail.tokens !== 'number') continue;
    const modality = String(detail.modality ?? '').toUpperCase();
    if (modality === 'AUDIO')
      totals.audio = (totals.audio ?? 0) + detail.tokens;
    else if (modality === 'TEXT')
      totals.text = (totals.text ?? 0) + detail.tokens;
  }
  return totals;
}

/**
 * Maps token usage in the Interactions API shape (`total_*_tokens`,
 * `*_tokens_by_modality`).
 */
function mapInteractionsUsage(
  usage: unknown,
): RealtimeModelV4Usage | undefined {
  if (!isRecord(usage)) return undefined;
  const number = (key: string): number | undefined => {
    const value = usage[key];
    return typeof value === 'number' ? value : undefined;
  };

  const totalInput = number('total_input_tokens');
  const totalOutput = number('total_output_tokens');
  const input = sumByModality(usage.input_tokens_by_modality);
  const output = sumByModality(usage.output_tokens_by_modality);
  const cached = sumByModality(usage.cached_tokens_by_modality);

  return compactUsage({
    inputTokens:
      totalInput != null
        ? totalInput + (number('total_tool_use_tokens') ?? 0)
        : undefined,
    outputTokens:
      totalOutput != null
        ? totalOutput + (number('total_thought_tokens') ?? 0)
        : undefined,
    cachedInputTokens: number('total_cached_tokens'),
    inputTextTokens: input.text,
    inputAudioTokens: input.audio,
    outputTextTokens: output.text,
    outputAudioTokens: output.audio,
    cachedInputTextTokens: cached.text,
    cachedInputAudioTokens: cached.audio,
  });
}

function addUsage(
  a: RealtimeModelV4Usage | undefined,
  b: RealtimeModelV4Usage,
): RealtimeModelV4Usage {
  if (a == null) return b;
  const result: RealtimeModelV4Usage = { ...a };
  for (const key of Object.keys(b) as Array<keyof RealtimeModelV4Usage>) {
    result[key] = (result[key] ?? 0) + (b[key] ?? 0);
  }
  return result;
}

function compactUsage(
  usage: RealtimeModelV4Usage,
): RealtimeModelV4Usage | undefined {
  const result: RealtimeModelV4Usage = {};
  for (const [key, value] of Object.entries(usage)) {
    if (value != null) result[key as keyof RealtimeModelV4Usage] = value;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}
