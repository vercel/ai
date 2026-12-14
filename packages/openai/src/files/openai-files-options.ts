export type OpenAIFilesOptions = {
  /** Required by the OpenAI API. The SDK defaults to "assistants". */
  purpose?: string;
  expiresAfter?: number;
};
