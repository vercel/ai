/**
 * A word of a realtime transcript, with ElevenLabs' field names (as in the
 * batch `words` metadata).
 */
export type ElevenLabsRealtimeTranscriptionWord = {
  text?: string;
  start?: number | null;
  end?: number | null;
  type?: string;
  /** `speaker_0`, `speaker_1`, ..., or `null` when no speaker is identified. */
  speaker_id?: string | null;
  logprob?: number | null;
  characters?: Array<{
    text: string;
    start?: number | null;
    end?: number | null;
  }> | null;
};

/**
 * The `providerMetadata` of the `finish` part of an ElevenLabs realtime
 * transcription stream. Entries keep ElevenLabs' event field names. Each list
 * is present only when its option was requested, and entries for commits
 * without text are omitted.
 */
export type ElevenLabsStreamingTranscriptionProviderMetadata = {
  elevenlabs: {
    /** The ElevenLabs session id. */
    sessionId?: string;
    /** With `includeLanguageDetection`: the language of each commit. */
    committedTranscriptsWithTimestamps?: Array<{
      text: string;
      language_code: string | null;
    }>;
    /** With `diarize`: each commit's words with their final speaker ids. */
    diarizedTranscripts?: Array<{
      segment_index?: number;
      text: string;
      words: Array<ElevenLabsRealtimeTranscriptionWord>;
    }>;
    /** With `entityDetection`. */
    committedTranscriptEntities?: Array<{
      text: string;
      entities: Array<{
        text: string;
        entity_type: string;
        start_char: number;
        end_char: number;
      }>;
    }>;
    /** With `entityRedaction`. */
    redactedTranscripts?: Array<{ text: string; redacted_text: string }>;
    /** With `transcriptEdit`. */
    editedTranscripts?: Array<{ text: string; edited_text: string }>;
  };
};
