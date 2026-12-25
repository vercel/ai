import { loadOptionalSetting, resolve } from '@ai-sdk/provider-utils';
import {
  createGoogleVertex as createGoogleVertexOriginal,
  type GoogleVertexProvider,
  type GoogleVertexProviderSettings as GoogleVertexProviderSettingsOriginal,
} from '../google-vertex-provider-base';
import {
  generateAuthToken as defaultGenerateAuthToken,
  type GoogleCredentials,
} from './google-vertex-auth-edge';
export type { GoogleVertexProvider };

export interface GoogleVertexProviderSettings extends GoogleVertexProviderSettingsOriginal {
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

export function createGoogleVertex(
  options: GoogleVertexProviderSettings = {},
): GoogleVertexProvider {
  const apiKey =
    typeof options.apiKey === 'string' || options.apiKey == null
      ? loadOptionalSetting({
          settingValue: options.apiKey,
          environmentVariableName: 'GOOGLE_VERTEX_API_KEY',
        })
      : options.apiKey;

  if (apiKey) {
    return createGoogleVertexOriginal(options);
  }

  const generateAuthToken =
    options.generateAuthToken ??
    (() => defaultGenerateAuthToken(options.googleCredentials));

  return createGoogleVertexOriginal({
    ...options,
    headers: async () => ({
      Authorization: `Bearer ${await generateAuthToken()}`,
      ...(await resolve(options.headers)),
    }),
  });
}

/**
 * Default Google Vertex AI provider instance.
 */
export const googleVertex = createGoogleVertex();
