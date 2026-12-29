import { resolve } from '@ai-sdk/provider-utils';
import {
  generateAuthToken as defaultGenerateAuthToken,
  type GoogleCredentials,
} from '../../edge/google-vertex-auth-edge';
import {
  createGoogleVertexOpenAI as createGoogleVertexOpenAIOriginal,
  type GoogleVertexOpenAIProvider,
  type GoogleVertexOpenAIProviderSettings as GoogleVertexOpenAIProviderSettingsOriginal,
} from '../google-vertex-openai-provider';
export type { GoogleVertexOpenAIProvider };

export interface GoogleVertexOpenAIProviderSettings extends GoogleVertexOpenAIProviderSettingsOriginal {
  /**
   * Optional. The Google credentials for the Google Cloud service account. If
   * not provided, the Google Vertex provider will use environment variables to
   * load the credentials.
   */
  googleCredentials?: GoogleCredentials;
  /**
   * Optional. Override the Bearer token generator. Defaults to OAuth exchange
   * with `googleCredentials`.
   */
  generateAuthToken?: () => Promise<string>;
}

/**
 * Create a Google Vertex AI OpenAI provider instance for Edge runtimes.
 * Uses the OpenAI Responses API for OpenAI partner models.
 * Automatically handles Google Cloud authentication.
 *
 * @see https://docs.cloud.google.com/gemini/platform/models/partner-models/openai/responses
 */
export function createGoogleVertexOpenAI(
  options: GoogleVertexOpenAIProviderSettings = {},
): GoogleVertexOpenAIProvider {
  const generateAuthToken =
    options.generateAuthToken ??
    (() => defaultGenerateAuthToken(options.googleCredentials));

  return createGoogleVertexOpenAIOriginal({
    ...options,
    headers: async () => ({
      Authorization: `Bearer ${await generateAuthToken()}`,
      ...(await resolve(options.headers)),
    }),
  });
}

/**
 * Default Google Vertex AI OpenAI provider instance for Edge runtimes.
 */
export const googleVertexOpenAI = createGoogleVertexOpenAI();
