import { resolve } from '@ai-sdk/provider-utils';
import type { GoogleAuthOptions } from 'google-auth-library';
import { createAuthTokenGenerator } from '../google-vertex-auth-google-auth-library';
import {
  createGoogleVertexOpenAI as createGoogleVertexOpenAIOriginal,
  type GoogleVertexOpenAIProvider,
  type GoogleVertexOpenAIProviderSettings as GoogleVertexOpenAIProviderSettingsOriginal,
} from './google-vertex-openai-provider';
export type { GoogleVertexOpenAIProvider };

export interface GoogleVertexOpenAIProviderSettings extends GoogleVertexOpenAIProviderSettingsOriginal {
  /**
   * Optional. The Authentication options provided by google-auth-library.
   * Complete list of authentication options is documented in the
   * GoogleAuthOptions interface:
   * https://github.com/googleapis/google-auth-library-nodejs/blob/main/src/auth/googleauth.ts.
   */
  googleAuthOptions?: GoogleAuthOptions;
  /**
   * Optional. Override the Bearer token generator. Defaults to OAuth exchange
   * via `google-auth-library` with `googleAuthOptions`.
   */
  generateAuthToken?: () => Promise<string | null>;
}

/**
 * Create a Google Vertex AI OpenAI provider instance for Node.js.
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
    createAuthTokenGenerator(options.googleAuthOptions);

  return createGoogleVertexOpenAIOriginal({
    ...options,
    headers: async () => ({
      Authorization: `Bearer ${await generateAuthToken()}`,
      ...(await resolve(options.headers)),
    }),
  });
}

/**
 * Default Google Vertex AI OpenAI provider instance for Node.js.
 */
export const googleVertexOpenAI = createGoogleVertexOpenAI();
