/**
 * Conversation semantics of a Gemini Live Interactions API model.
 *
 * - `turn-based`: discrete turns with text and audio input and optional
 *   manual turn detection.
 * - `continuous`: simultaneous audio in both directions with automatic turn-taking, no text input
 *   and no mid-session updates.
 */
export type GoogleInteractionsRealtimeConversation =
  | 'continuous'
  | 'turn-based';

/**
 * Provider options (`providerOptions.google`) for Gemini Live Interactions API
 * sessions.
 */
export type GoogleInteractionsRealtimeModelOptions = {
  /**
   * BCP-47 language code for speech, sent with the voice in `speech_config`.
   */
  language?: string;

  /**
   * Adds the built-in Google Search tool to the session.
   */
  googleSearch?: boolean;

  /**
   * Reasoning depth. Model support for each level varies.
   */
  thinkingConfig?: {
    thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  };
};
