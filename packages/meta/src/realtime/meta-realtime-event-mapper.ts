import {
  UnsupportedFunctionalityError,
  type Experimental_RealtimeModelV4ClientEvent as RealtimeModelV4ClientEvent,
  type Experimental_RealtimeModelV4ServerEvent as RealtimeModelV4ServerEvent,
} from '@ai-sdk/provider';

type MetaRealtimeMessage = {
  session?: { id?: string };
  response?: { id?: string; status?: string };
  response_id?: string;
  item?: { id?: string };
  item_id?: string;
  previous_item_id?: string;
  delta?: string;
  transcript?: string;
  delegation_id?: string;
  error?: { message?: string; type?: string; code?: string; event_id?: string };
};

// Every event, in both directions, wraps its fields in `message`.
type MetaRealtimeWireEvent = {
  type?: string;
  event_id?: string;
  message?: MetaRealtimeMessage;
};

export function parseMetaRealtimeServerEvent(
  raw: unknown,
): RealtimeModelV4ServerEvent {
  const event = (raw ?? {}) as MetaRealtimeWireEvent;
  const type = event.type;
  const message = event.message ?? {};
  const responseId = message.response_id ?? '';
  const itemId = message.item_id ?? message.item?.id ?? '';

  switch (type) {
    case 'session.created':
      return { type: 'session-created', sessionId: message.session?.id, raw };

    case 'input_audio_buffer.speech_started':
      return { type: 'speech-started', itemId: message.item_id, raw };

    case 'input_audio_buffer.speech_stopped':
      return { type: 'speech-stopped', itemId: message.item_id, raw };

    case 'input_audio_buffer.committed':
      return {
        type: 'audio-committed',
        itemId: message.item_id,
        previousItemId: message.previous_item_id,
        raw,
      };

    case 'conversation.item.added':
      return {
        type: 'conversation-item-added',
        itemId,
        item: message.item,
        raw,
      };

    case 'conversation.item.input_audio_transcription.completed':
      return {
        type: 'input-transcription-completed',
        itemId,
        transcript: message.transcript ?? '',
        raw,
      };

    case 'response.created':
      return {
        type: 'response-created',
        responseId: message.response?.id ?? responseId,
        raw,
      };

    // `response.done` reports only a total token count for the voice model,
    // with no input or output split, so no normalized usage is attached.
    case 'response.done':
      return {
        type: 'response-done',
        responseId: message.response?.id ?? responseId,
        status: message.response?.status ?? 'completed',
        raw,
      };

    case 'response.output_item.added':
      return { type: 'output-item-added', responseId, itemId, raw };

    case 'response.output_item.done':
      return { type: 'output-item-done', responseId, itemId, raw };

    case 'response.content_part.added':
      return { type: 'content-part-added', responseId, itemId, raw };

    case 'response.content_part.done':
      return { type: 'content-part-done', responseId, itemId, raw };

    case 'response.output_audio.delta':
      return {
        type: 'audio-delta',
        responseId,
        itemId,
        delta: message.delta ?? '',
        raw,
      };

    case 'response.output_audio.done':
      return { type: 'audio-done', responseId, itemId, raw };

    case 'response.output_audio_transcript.delta':
      return {
        type: 'audio-transcript-delta',
        responseId,
        itemId,
        delta: message.delta ?? '',
        raw,
      };

    case 'response.output_audio_transcript.done':
      return {
        type: 'audio-transcript-done',
        responseId,
        itemId,
        transcript: message.transcript,
        raw,
      };

    case 'conversation.delegation.created':
      return message.delegation_id != null
        ? {
            type: 'delegation-created',
            delegationId: message.delegation_id,
            raw,
          }
        : { type: 'custom', rawType: type, raw };

    case 'error':
      return {
        type: 'error',
        message: message.error?.message ?? 'Unknown Meta realtime error',
        code: message.error?.code ?? message.error?.type,
        clientEventId: message.error?.event_id || undefined,
        raw,
      };

    default:
      return { type: 'custom', rawType: type ?? 'unknown', raw };
  }
}

/**
 * Serializes a normalized client event into Meta's envelope. `session-update`
 * is handled by the model, because it becomes the session handshake.
 */
export function serializeMetaRealtimeClientEvent(
  event: Exclude<RealtimeModelV4ClientEvent, { type: 'session-update' }>,
): unknown {
  const eventId =
    'eventId' in event && event.eventId !== undefined
      ? { event_id: event.eventId }
      : {};
  const envelope = (type: string, fields: Record<string, unknown> = {}) => ({
    ...eventId,
    type,
    message: { type, ...fields },
  });

  switch (event.type) {
    case 'input-audio-append':
      return envelope('input_audio_buffer.append', { audio: event.audio });

    case 'input-audio-commit':
      return envelope('input_audio_buffer.commit');

    case 'response-create':
      if (event.options != null && Object.keys(event.options).length > 0) {
        throw new UnsupportedFunctionalityError({
          functionality:
            'Meta realtime response options; settings are fixed in the session handshake',
        });
      }
      return envelope('response.create');

    case 'response-cancel':
      return envelope('response.cancel');

    case 'context-append':
      return envelope('conversation.item.create', {
        item:
          event.delegationId != null
            ? {
                type: 'commentary',
                role: 'delegation_output',
                delegation_id: event.delegationId,
                content: [{ type: 'input_text', text: event.content }],
              }
            : {
                type: 'instruction',
                role: 'developer',
                content: [{ type: 'input_text', text: event.content }],
              },
      });

    case 'session-start':
      throw new UnsupportedFunctionalityError({
        functionality:
          'Meta realtime session-start; send session-update as the first event',
      });

    case 'input-audio-clear':
    case 'conversation-item-truncate':
      throw new UnsupportedFunctionalityError({
        functionality: `Meta realtime ${event.type}; the server trims interrupted replies itself`,
      });

    case 'conversation-item-create':
      throw new UnsupportedFunctionalityError({
        functionality:
          'Meta realtime conversation-item-create; use context-append to add instructions or delegation results',
      });

    default:
      throw new UnsupportedFunctionalityError({
        functionality: `Meta realtime client event: ${event.type}`,
      });
  }
}
