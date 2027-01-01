export type TranscriptionModelResponseMetadata = {
  /**
   * Timestamp for the start of the generated response.
   */
  timestamp: Date;

  /**
   * The ID of the response model that was used to generate the response.
   */
  modelId: string;

  /**
   * Response headers.
   */
  headers?: Record<string, string>;

  /**
   * Response body (available only for providers that use HTTP requests).
   */
  body?: unknown;
};
