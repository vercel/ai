export type OpenAIDecisionModelOptions = {
  /** An opaque end-user identifier for safety monitoring, up to 128 characters. */
  safetyIdentifier?: string;
  promptCacheKey?: string;
};
