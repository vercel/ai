import {
  lazySchema,
  zodSchema,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  getErrorMessage,
  loadOptionalSetting,
  resolve,
  postJsonToApi,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
  type Resolvable,
  type WebSocketConstructor,
} from '@ai-sdk/provider-utils';
import { z } from './zod';
import { asGatewayError, GatewayAuthenticationError } from './errors';
import {
  GATEWAY_AUTH_METHOD_HEADER,
  VERCEL_AI_GATEWAY_TEAM_HEADER,
  VERCEL_OIDC_TOKEN_HEADER,
} from './gateway-headers';
import { parseAuthMethod } from './errors/parse-auth-method';
import {
  GatewayFetchMetadata,
  type GatewayFetchMetadataResponse,
  type GatewayCreditsResponse,
} from './gateway-fetch-metadata';
import {
  GatewaySpendReport,
  type GatewaySpendReportParams,
  type GatewaySpendReportResponse,
} from './gateway-spend-report';
import {
  GatewayGenerationInfoFetcher,
  type GatewayGenerationInfoParams,
  type GatewayGenerationInfo,
} from './gateway-generation-info';
import { GatewayBatch } from './gateway-batch';
import { GatewayLanguageModel } from './gateway-language-model';
import { GatewayEmbeddingModel } from './gateway-embedding-model';
import { GatewayImageModel } from './gateway-image-model';
import { GatewayVideoModel } from './gateway-video-model';
import { GatewayDecisionModel } from './gateway-decision-model';
import { GatewayExtractionModel } from './gateway-extraction-model';
import { GatewayRerankingModel } from './gateway-reranking-model';
import { GatewaySpeechModel, toGatewaySpeechUrl } from './gateway-speech-model';
import {
  GatewayTranscriptionModel,
  toGatewayTranscriptionUrl,
} from './gateway-transcription-model';
import { GatewayRealtimeModelLive } from './gateway-realtime-model-live';
import { GatewayRealtimeModel } from './gateway-realtime-model';
import type { GatewayEmbeddingModelId } from './gateway-embedding-model-settings';
import type { GatewayDecisionModelId } from './gateway-decision-model-settings';
import type { GatewayExtractionModelId } from './gateway-extraction-model-settings';
import type { GatewayImageModelId } from './gateway-image-model-settings';
import type { GatewayRerankingModelId } from './gateway-reranking-model-settings';
import type { GatewaySpeechModelId } from './gateway-speech-model-settings';
import type { GatewayTranscriptionModelId } from './gateway-transcription-model-settings';
import {
  gatewayLiveModelIds,
  type GatewayKnownLiveModelId,
  type GatewayRealtimeModelId,
  type GatewayRealtimeOptions,
} from './gateway-realtime-model-settings';
import type { GatewayVideoModelId } from './gateway-video-model-settings';
import { gatewayTools } from './gateway-tools';
import {
  getVercelOidcToken,
  getVercelRequestId,
  getVercelRuntimeOidcToken,
} from './vercel-environment';
import type { GatewayModelId } from './gateway-language-model-settings';
import {
  InvalidArgumentError,
  LoadAPIKeyError,
  type EmbeddingModelV4,
  type Experimental_BatchV4 as BatchV4,
  type ImageModelV4,
  type RerankingModelV4,
  type SpeechModelV4,
  type TranscriptionModelV4,
  type Experimental_VideoModelV4,
  type Experimental_DecisionModelV4,
  type Experimental_ExtractionModelV4,
  type Experimental_StreamingSpeechModelV4,
  type Experimental_RealtimeFactoryV4 as RealtimeFactoryV4,
  type Experimental_RealtimeFactoryV4GetTokenOptions as RealtimeFactoryV4GetTokenOptions,
  type Experimental_RealtimeFactoryV4GetTokenResult as RealtimeFactoryV4GetTokenResult,
  type Experimental_RealtimeModelV4 as RealtimeModelV4,
  type ProviderV4,
  type LanguageModelV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import type { GatewayModelOptions } from './gateway-model-options';
import type { GatewayModelType } from './gateway-model-catalog';
import { VERSION } from './version';

type GatewayTypedModel<
  MODEL,
  TYPE extends GatewayModelType,
  MODEL_ID extends string,
> = WithProviderOptions<MODEL, GatewayModelOptions<TYPE, MODEL_ID>>;

export interface GatewayProvider extends ProviderV4 {
  <MODEL_ID extends GatewayModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<LanguageModelV4, 'language', MODEL_ID>;

  /**
   * Creates a model for text generation.
   */
  chat<MODEL_ID extends GatewayModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<LanguageModelV4, 'language', MODEL_ID>;

  /**
   * Creates a model for text generation.
   */
  languageModel<MODEL_ID extends GatewayModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<LanguageModelV4, 'language', MODEL_ID>;

  /** Returns a BatchV4 interface for processing batches with AI Gateway. */
  experimental_batch(): BatchV4<{ text: GatewayModelId }>;

  /**
   * Returns available providers and models for use with the remote provider.
   */
  getAvailableModels(): Promise<GatewayFetchMetadataResponse>;

  /**
   * Returns credit information for the authenticated user.
   */
  getCredits(): Promise<GatewayCreditsResponse>;

  /**
   * Returns a spend report with cost, token, and request count data,
   * aggregated by the specified dimension.
   */
  getSpendReport(
    params: GatewaySpendReportParams,
  ): Promise<GatewaySpendReportResponse>;

  /**
   * Returns detailed information about a specific generation by its ID,
   * including cost, token usage, latency, and provider details.
   */
  getGenerationInfo(
    params: GatewayGenerationInfoParams,
  ): Promise<GatewayGenerationInfo>;

  /**
   * Creates a model for generating text embeddings.
   */
  embedding<MODEL_ID extends GatewayEmbeddingModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<EmbeddingModelV4, 'embedding', MODEL_ID>;

  /**
   * Creates a model for generating text embeddings.
   */
  embeddingModel<MODEL_ID extends GatewayEmbeddingModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<EmbeddingModelV4, 'embedding', MODEL_ID>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel<MODEL_ID extends GatewayEmbeddingModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<EmbeddingModelV4, 'embedding', MODEL_ID>;

  /**
   * Creates a model for generating images.
   */
  image<MODEL_ID extends GatewayImageModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<ImageModelV4, 'image', MODEL_ID>;

  /**
   * Creates a model for generating images.
   */
  imageModel<MODEL_ID extends GatewayImageModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<ImageModelV4, 'image', MODEL_ID>;

  /**
   * Creates a model for generating videos.
   */
  video<MODEL_ID extends GatewayVideoModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<Experimental_VideoModelV4, 'video', MODEL_ID>;

  /**
   * Creates a model for generating videos.
   */
  videoModel<MODEL_ID extends GatewayVideoModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<Experimental_VideoModelV4, 'video', MODEL_ID>;

  /**
   * Creates a model for reranking documents.
   */
  reranking<MODEL_ID extends GatewayRerankingModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<RerankingModelV4, 'reranking', MODEL_ID>;

  /**
   * Creates a model for reranking documents.
   */
  rerankingModel<MODEL_ID extends GatewayRerankingModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<RerankingModelV4, 'reranking', MODEL_ID>;

  /**
   * Creates a model for deciding answers to questions against shared state.
   */
  decision<MODEL_ID extends GatewayDecisionModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<Experimental_DecisionModelV4, 'decision', MODEL_ID>;

  /**
   * Creates a model for deciding answers to questions against shared state.
   */
  decisionModel<MODEL_ID extends GatewayDecisionModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<Experimental_DecisionModelV4, 'decision', MODEL_ID>;
  /** @deprecated Use `decisionModel` instead. */
  evaluationModel<MODEL_ID extends GatewayDecisionModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<
    Experimental_DecisionModelV4 & {
      doEvaluate: Experimental_DecisionModelV4['doDecide'];
    },
    'decision',
    MODEL_ID
  >;
  /** @deprecated Use `decision` instead. */
  evaluation: GatewayProvider['evaluationModel'];

  /**
   * Creates a model for extracting typed field values from shared state.
   */
  extraction<MODEL_ID extends GatewayExtractionModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<Experimental_ExtractionModelV4, 'extraction', MODEL_ID>;

  /**
   * Creates a model for extracting typed field values from shared state.
   */
  extractionModel<MODEL_ID extends GatewayExtractionModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<Experimental_ExtractionModelV4, 'extraction', MODEL_ID>;

  /**
   * Creates a model for text-to-speech generation.
   */
  speech<MODEL_ID extends GatewaySpeechModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<SpeechModelV4, 'speech', MODEL_ID>;

  /**
   * Creates a model for text-to-speech generation.
   */
  speechModel<MODEL_ID extends GatewaySpeechModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<SpeechModelV4, 'speech', MODEL_ID>;

  /**
   * Creates a model for audio transcription.
   */
  transcription<MODEL_ID extends GatewayTranscriptionModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<TranscriptionModelV4, 'transcription', MODEL_ID>;

  /**
   * Creates a model for audio transcription.
   */
  transcriptionModel<MODEL_ID extends GatewayTranscriptionModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<TranscriptionModelV4, 'transcription', MODEL_ID>;

  /**
   * Creates an experimental realtime model for bidirectional audio/text
   * communication over WebSocket, normalized through the AI Gateway. Known
   * Live model IDs return a continuous Live model; `{ api }` overrides routing.
   */
  experimental_realtime: GatewayRealtimeFactory;

  /**
   * Experimental streaming-transcription entry point. Callable like
   * `transcription(modelId)`, plus `getToken` for minting a short-lived
   * client secret (`vcst_`) a browser can use to open the streaming
   * transcription WebSocket without holding the Gateway credential.
   */
  experimental_transcription: GatewayTranscriptionFactory;

  /**
   * Experimental streaming-speech entry point. Callable like
   * `speech(modelId)`, plus `getToken` for minting a short-lived client
   * secret (`vcst_`) a browser can use to open the streaming speech
   * WebSocket without holding the Gateway credential.
   */
  experimental_speech: GatewaySpeechFactory;

  /**
   * Gateway-specific tools executed server-side.
   */
  tools: typeof gatewayTools;
}

/**
 * Realtime factory: returns a turn-based realtime model or, for Live model IDs
 * or `{ api: 'live' }`, a continuous Live model. `getToken` mints a client
 * secret bound to the matching Gateway WebSocket route.
 */
export interface GatewayRealtimeFactory extends RealtimeFactoryV4 {
  <MODEL_ID extends string>(
    modelId: MODEL_ID,
    options: { api: 'live' },
  ): GatewayTypedModel<GatewayRealtimeModelLive, 'realtime', MODEL_ID>;
  <MODEL_ID extends string>(
    modelId: MODEL_ID,
    options: { api: 'realtime' },
  ): GatewayTypedModel<GatewayRealtimeModel, 'realtime', MODEL_ID>;
  <MODEL_ID extends GatewayKnownLiveModelId>(
    modelId: MODEL_ID,
    options?: { api?: undefined },
  ): GatewayTypedModel<GatewayRealtimeModelLive, 'realtime', MODEL_ID>;
  <MODEL_ID extends GatewayRealtimeModelId>(
    modelId: MODEL_ID,
    options?: GatewayRealtimeOptions,
  ): GatewayTypedModel<RealtimeModelV4, 'realtime', MODEL_ID>;

  getToken(
    options: RealtimeFactoryV4GetTokenOptions & GatewayRealtimeOptions,
  ): Promise<RealtimeFactoryV4GetTokenResult>;
}

export type GatewayTranscriptionFactoryGetTokenOptions = {
  model: GatewayTranscriptionModelId;
  /** Token lifetime in seconds. Gateway default is 60s (max 300s). */
  expiresAfterSeconds?: number;
};

export type GatewayTranscriptionFactoryGetTokenResult = {
  /** The minted `vcst_` client secret. */
  token: string;
  /** WebSocket URL of the streaming transcription surface for this model. */
  url: string;
  /** Token expiry, epoch seconds. */
  expiresAt?: number;
};

/**
 * Streaming-transcription factory: callable like `transcription(modelId)`,
 * plus a server-side `getToken` that mints a transcription-bound short-lived
 * client secret (`vcst_`). The browser connects with
 * `createGateway({ apiKey: token }).transcription(modelId)` — the token rides
 * the same auth subprotocol an API key does, without exposing the credential.
 */
export interface GatewayTranscriptionFactory {
  <MODEL_ID extends GatewayTranscriptionModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<TranscriptionModelV4, 'transcription', MODEL_ID>;

  getToken(
    options: GatewayTranscriptionFactoryGetTokenOptions,
  ): Promise<GatewayTranscriptionFactoryGetTokenResult>;
}

export type GatewaySpeechFactoryGetTokenOptions = {
  model: GatewaySpeechModelId;
  /** Token lifetime in seconds. Gateway default is 60s (max 300s). */
  expiresAfterSeconds?: number;
};

export type GatewaySpeechFactoryGetTokenResult = {
  /** The minted `vcst_` client secret. */
  token: string;
  /** WebSocket URL of the streaming speech surface for this model. */
  url: string;
  /** Token expiry, epoch seconds. */
  expiresAt?: number;
};

/**
 * Streaming-speech factory: callable like `speech(modelId)`, plus a
 * server-side `getToken` that mints a speech-bound short-lived client secret
 * (`vcst_`). The browser connects with
 * `createGateway({ apiKey: token }).speech(modelId)`; the token rides the
 * same auth subprotocol an API key does, without exposing the credential.
 */
export interface GatewaySpeechFactory {
  <MODEL_ID extends GatewaySpeechModelId>(
    modelId: MODEL_ID,
  ): GatewayTypedModel<Experimental_StreamingSpeechModelV4, 'speech', MODEL_ID>;

  getToken(
    options: GatewaySpeechFactoryGetTokenOptions,
  ): Promise<GatewaySpeechFactoryGetTokenResult>;
}

export interface GatewayProviderSettings {
  /** Settings for downloading JSON Lines batch results. */
  batchResultDownloads?: {
    /** Maximum UTF-8 bytes per row, excluding LF. Defaults to 64 MiB. */
    maxLineBytes?: number;
  };

  /**
   * The base URL prefix for API calls. Defaults to `https://ai-gateway.vercel.sh/v4/ai`.
   */
  baseURL?: string;

  /**
   * API key or Vercel access token that is being sent using the `Authorization`
   * header. It defaults to the `AI_GATEWAY_API_KEY` environment variable.
   * A callback is resolved before each request and must return a non-empty key.
   *
   * If neither `apiKey` nor `AI_GATEWAY_API_KEY` is set to a non-empty value,
   * the provider authenticates with the Vercel OIDC token instead, resolved for
   * each request. On Vercel deployments this requires no configuration. For
   * local development, run `vercel env pull` or `vercel dev` to get a token.
   * A non-empty configured API key is always used instead of OIDC, even if the
   * key is invalid. If no OIDC token is available either, requests fail with a
   * `GatewayAuthenticationError` ("No authentication provided").
   */
  apiKey?: Resolvable<string>;

  /**
   * Vercel team ID or slug to scope requests for access tokens that can access
   * multiple teams.
   */
  teamIdOrSlug?: string;

  /**
   * Custom headers to include in the requests.
   */
  headers?: Record<string, string>;

  /**
   * Custom fetch implementation. You can use it as a middleware to intercept requests,
   * or to provide a custom fetch implementation for e.g. testing.
   */
  fetch?: FetchFunction;

  /**
   * Custom WebSocket implementation used for streaming transcription and
   * streaming speech. This is useful for testing or for runtimes without a
   * global WebSocket. A header-capable implementation is not required —
   * Gateway WebSocket auth is carried in the subprotocols.
   */
  webSocket?: WebSocketConstructor;

  /**
   * How frequently to refresh the metadata cache in milliseconds.
   */
  metadataCacheRefreshMillis?: number;

  /**
   * @internal For testing purposes only
   */
  _internal?: {
    currentDate?: () => Date;
  };
}

const AI_GATEWAY_PROTOCOL_VERSION = '0.0.1';
const DEFAULT_GATEWAY_ORIGIN = 'https://ai-gateway.vercel.sh';
const DEFAULT_GATEWAY_BASE_URL = `${DEFAULT_GATEWAY_ORIGIN}/v4/ai`;

function isDefaultGatewayOrigin(baseURL: string): boolean {
  try {
    return new URL(baseURL).origin === DEFAULT_GATEWAY_ORIGIN;
  } catch {
    return false;
  }
}

/** Response shape of `POST /v1/realtime/client-secrets`. `expiresAt` is epoch seconds. */
const gatewayClientSecretResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      token: z.string(),
      expiresAt: z.nullish(z.number()),
    }),
  ),
);

/**
 * Create a remote provider instance.
 */
export function createGateway(
  options: GatewayProviderSettings = {},
): GatewayProvider {
  let pendingMetadata: Promise<GatewayFetchMetadataResponse> | null = null;
  let metadataCache: GatewayFetchMetadataResponse | null = null;
  const cacheRefreshMillis =
    options.metadataCacheRefreshMillis ?? 1000 * 60 * 5;
  let lastFetchTime = 0;

  const baseURL =
    withoutTrailingSlash(options.baseURL) ?? DEFAULT_GATEWAY_BASE_URL;
  const attachVercelOidcHeader = isDefaultGatewayOrigin(baseURL);

  const createAuthHeaders = (auth: {
    token: string;
    authMethod: 'api-key' | 'oidc';
  }) => {
    const oidcToken = attachVercelOidcHeader
      ? auth.authMethod === 'oidc'
        ? auth.token
        : getVercelRuntimeOidcToken()
      : undefined;

    return withUserAgentSuffix(
      {
        Authorization: `Bearer ${auth.token}`,
        'ai-gateway-protocol-version': AI_GATEWAY_PROTOCOL_VERSION,
        [GATEWAY_AUTH_METHOD_HEADER]: auth.authMethod,
        ...(oidcToken != null ? { [VERCEL_OIDC_TOKEN_HEADER]: oidcToken } : {}),
        ...(options.teamIdOrSlug != null
          ? { [VERCEL_AI_GATEWAY_TEAM_HEADER]: options.teamIdOrSlug }
          : {}),
        ...options.headers,
      },
      `ai-sdk-gateway/${VERSION}`,
    );
  };

  const getHeaders = async (
    onResolved?: (headers: Record<string, string | undefined>) => void,
  ) => {
    try {
      const headers = createAuthHeaders(await getGatewayAuthToken(options));
      onResolved?.(headers);
      return headers;
    } catch (error) {
      throw GatewayAuthenticationError.createContextualError({
        apiKeyProvided: false,
        oidcTokenProvided: false,
        statusCode: 401,
        cause: error,
      });
    }
  };

  const getRealtimeAuthToken = async () => {
    try {
      return await getGatewayAuthToken(options);
    } catch (error) {
      throw GatewayAuthenticationError.createContextualError({
        apiKeyProvided: false,
        oidcTokenProvided: false,
        statusCode: 401,
        cause: error,
      });
    }
  };

  // Mints a short-lived client secret (`vcst_`) via the Gateway's
  // `/v1/realtime/client-secrets` route, authenticated with the long-lived
  // Gateway credential. Server-side only (asserted) — the credential never
  // belongs in a browser; the browser receives only the minted token. The
  // mint route lives at the gateway origin's `/v1/realtime/client-secrets`,
  // not under the `baseURL` path (which targets `/v4/ai`), so the URL is
  // resolved against the origin. `routeKind` binds the token to a WebSocket
  // surface; it is omitted for realtime (the gateway default) so older
  // gateway deployments keep accepting realtime mints.
  const mintClientSecret = async (params: {
    modelId: string;
    expiresAfterSeconds?: number;
    routeKind?: 'live' | 'speech' | 'transcription';
  }): Promise<{ token: string; expiresAt?: number }> => {
    assertGatewayClientSecretServerEnvironment();
    const auth = await getRealtimeAuthToken();
    const headers = createAuthHeaders(auth);
    const url = new URL('/v1/realtime/client-secrets', baseURL).toString();
    try {
      const { value } = await postJsonToApi({
        url,
        headers,
        body: {
          model: params.modelId,
          ...(params.routeKind != null && { routeKind: params.routeKind }),
          ...(params.expiresAfterSeconds != null && {
            expiresIn: params.expiresAfterSeconds,
          }),
        },
        successfulResponseHandler: createJsonResponseHandler(
          gatewayClientSecretResponseSchema,
        ),
        failedResponseHandler: createJsonErrorResponseHandler({
          errorSchema: z.any(),
          errorToMessage: data => getErrorMessage(data) ?? 'unknown error',
        }),
        fetch: options.fetch,
      });
      return {
        token: value.token,
        ...(value.expiresAt != null && { expiresAt: value.expiresAt }),
      };
    } catch (error) {
      throw await asGatewayError(error, await parseAuthMethod(headers));
    }
  };

  const createO11yHeaders = () => {
    const deploymentId = loadOptionalSetting({
      settingValue: undefined,
      environmentVariableName: 'VERCEL_DEPLOYMENT_ID',
    });
    const environment = loadOptionalSetting({
      settingValue: undefined,
      environmentVariableName: 'VERCEL_ENV',
    });
    const region = loadOptionalSetting({
      settingValue: undefined,
      environmentVariableName: 'VERCEL_REGION',
    });
    const projectId = loadOptionalSetting({
      settingValue: undefined,
      environmentVariableName: 'VERCEL_PROJECT_ID',
    });

    return async () => {
      const requestId = await getVercelRequestId();
      return {
        ...(deploymentId && { 'ai-o11y-deployment-id': deploymentId }),
        ...(environment && { 'ai-o11y-environment': environment }),
        ...(region && { 'ai-o11y-region': region }),
        ...(requestId && { 'ai-o11y-request-id': requestId }),
        ...(projectId && { 'ai-o11y-project-id': projectId }),
      };
    };
  };

  const createLanguageModel = (modelId: GatewayModelId) => {
    return new GatewayLanguageModel(modelId, {
      provider: 'gateway',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      o11yHeaders: createO11yHeaders(),
    });
  };

  const createBatch = () =>
    new GatewayBatch({
      provider: 'gateway',
      maxLineBytes: options.batchResultDownloads?.maxLineBytes,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      o11yHeaders: createO11yHeaders(),
    });

  const getAvailableModels = async () => {
    const now = options._internal?.currentDate?.().getTime() ?? Date.now();
    if (!pendingMetadata || now - lastFetchTime > cacheRefreshMillis) {
      lastFetchTime = now;

      let resolvedHeaders: Record<string, string | undefined> | undefined;
      pendingMetadata = new GatewayFetchMetadata({
        baseURL,
        headers: () =>
          getHeaders(headers => {
            resolvedHeaders = headers;
          }),
        fetch: options.fetch,
      })
        .getAvailableModels()
        .then(metadata => {
          metadataCache = metadata;
          return metadata;
        })
        .catch(async (error: unknown) => {
          throw await asGatewayError(
            error,
            await parseAuthMethod(resolvedHeaders ?? {}),
          );
        });
    }

    return metadataCache ? Promise.resolve(metadataCache) : pendingMetadata;
  };

  const getCredits = async () => {
    let resolvedHeaders: Record<string, string | undefined> | undefined;
    return new GatewayFetchMetadata({
      baseURL,
      headers: () =>
        getHeaders(headers => {
          resolvedHeaders = headers;
        }),
      fetch: options.fetch,
    })
      .getCredits()
      .catch(async (error: unknown) => {
        throw await asGatewayError(
          error,
          await parseAuthMethod(resolvedHeaders ?? {}),
        );
      });
  };

  const getSpendReport = async (params: GatewaySpendReportParams) => {
    let resolvedHeaders: Record<string, string | undefined> | undefined;
    return new GatewaySpendReport({
      baseURL,
      headers: () =>
        getHeaders(headers => {
          resolvedHeaders = headers;
        }),
      fetch: options.fetch,
    })
      .getSpendReport(params)
      .catch(async (error: unknown) => {
        throw await asGatewayError(
          error,
          await parseAuthMethod(resolvedHeaders ?? {}),
        );
      });
  };

  const getGenerationInfo = async (params: GatewayGenerationInfoParams) => {
    let resolvedHeaders: Record<string, string | undefined> | undefined;
    return new GatewayGenerationInfoFetcher({
      baseURL,
      headers: () =>
        getHeaders(headers => {
          resolvedHeaders = headers;
        }),
      fetch: options.fetch,
    })
      .getGenerationInfo(params)
      .catch(async (error: unknown) => {
        throw await asGatewayError(
          error,
          await parseAuthMethod(resolvedHeaders ?? {}),
        );
      });
  };

  const provider = function (modelId: GatewayModelId) {
    if (new.target) {
      throw new Error(
        'The Gateway Provider model function cannot be called with the new keyword.',
      );
    }

    return createLanguageModel(modelId);
  };

  provider.specificationVersion = 'v4' as const;
  provider.getAvailableModels = getAvailableModels;
  provider.getCredits = getCredits;
  provider.getSpendReport = getSpendReport;
  provider.getGenerationInfo = getGenerationInfo;
  provider.imageModel = (modelId: GatewayImageModelId) => {
    return new GatewayImageModel(modelId, {
      provider: 'gateway',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      o11yHeaders: createO11yHeaders(),
    });
  };
  provider.languageModel = createLanguageModel;
  provider.experimental_batch = createBatch;
  const createEmbeddingModel = (modelId: GatewayEmbeddingModelId) => {
    return new GatewayEmbeddingModel(modelId, {
      provider: 'gateway',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      o11yHeaders: createO11yHeaders(),
    });
  };
  provider.embeddingModel = createEmbeddingModel;
  provider.textEmbeddingModel = createEmbeddingModel;
  provider.videoModel = (modelId: GatewayVideoModelId) => {
    return new GatewayVideoModel(modelId, {
      provider: 'gateway',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      o11yHeaders: createO11yHeaders(),
    });
  };
  const createRerankingModel = (modelId: GatewayRerankingModelId) => {
    return new GatewayRerankingModel(modelId, {
      provider: 'gateway',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      o11yHeaders: createO11yHeaders(),
    });
  };
  provider.rerankingModel = createRerankingModel;
  provider.reranking = createRerankingModel;
  const createDecisionModel = (modelId: GatewayDecisionModelId) => {
    return new GatewayDecisionModel(modelId, {
      provider: 'gateway',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      o11yHeaders: createO11yHeaders(),
    });
  };
  provider.decisionModel = createDecisionModel;
  provider.decision = createDecisionModel;
  provider.evaluationModel = createDecisionModel;
  provider.evaluation = createDecisionModel;
  const createExtractionModel = (modelId: GatewayExtractionModelId) => {
    return new GatewayExtractionModel(modelId, {
      provider: 'gateway',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      o11yHeaders: createO11yHeaders(),
    });
  };
  provider.extractionModel = createExtractionModel;
  provider.extraction = createExtractionModel;
  const createSpeechModel = (modelId: GatewaySpeechModelId) => {
    return new GatewaySpeechModel(modelId, {
      provider: 'gateway',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      o11yHeaders: createO11yHeaders(),
      webSocket: options.webSocket,
    });
  };
  provider.speechModel = createSpeechModel;
  provider.speech = createSpeechModel;
  // Callable like `speech(modelId)`; `getToken` mints a speech-bound client
  // secret (server-side only) the browser uses to connect via
  // `createGateway({ apiKey: token }).speech(modelId)`.
  provider.experimental_speech = Object.assign(
    (modelId: GatewaySpeechModelId) => createSpeechModel(modelId),
    {
      getToken: async (
        tokenOptions: GatewaySpeechFactoryGetTokenOptions,
      ): Promise<GatewaySpeechFactoryGetTokenResult> => {
        const secret = await mintClientSecret({
          modelId: tokenOptions.model,
          routeKind: 'speech',
          ...(tokenOptions.expiresAfterSeconds != null && {
            expiresAfterSeconds: tokenOptions.expiresAfterSeconds,
          }),
        });
        return {
          token: secret.token,
          url: toGatewaySpeechUrl(baseURL, tokenOptions.model),
          ...(secret.expiresAt != null && { expiresAt: secret.expiresAt }),
        };
      },
    },
  ) as GatewaySpeechFactory;
  const createTranscriptionModel = (modelId: GatewayTranscriptionModelId) => {
    return new GatewayTranscriptionModel(modelId, {
      provider: 'gateway',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      o11yHeaders: createO11yHeaders(),
      webSocket: options.webSocket,
    });
  };
  provider.transcriptionModel = createTranscriptionModel;
  provider.transcription = createTranscriptionModel;
  // Callable like `transcription(modelId)`; `getToken` mints a
  // transcription-bound client secret (server-side only) the browser uses to
  // connect via `createGateway({ apiKey: token }).transcription(modelId)`.
  provider.experimental_transcription = Object.assign(
    (modelId: GatewayTranscriptionModelId) => createTranscriptionModel(modelId),
    {
      getToken: async (
        tokenOptions: GatewayTranscriptionFactoryGetTokenOptions,
      ): Promise<GatewayTranscriptionFactoryGetTokenResult> => {
        const secret = await mintClientSecret({
          modelId: tokenOptions.model,
          routeKind: 'transcription',
          ...(tokenOptions.expiresAfterSeconds != null && {
            expiresAfterSeconds: tokenOptions.expiresAfterSeconds,
          }),
        });
        return {
          token: secret.token,
          url: toGatewayTranscriptionUrl(baseURL, tokenOptions.model),
          ...(secret.expiresAt != null && { expiresAt: secret.expiresAt }),
        };
      },
    },
  ) as GatewayTranscriptionFactory;

  // No server-environment guard here: building the realtime model is just the
  // event codec + WebSocket-config helper, which the browser legitimately
  // needs to drive the transport with a server-minted client secret. The
  // server-only boundary is enforced on minting itself (`mintClientSecret`),
  // which requires the Gateway credential.
  const createRealtimeModel = (
    modelId: GatewayRealtimeModelId,
    realtimeOptions?: GatewayRealtimeOptions,
  ) =>
    resolveGatewayRealtimeApi(modelId, realtimeOptions) === 'live'
      ? new GatewayRealtimeModelLive(modelId, {
          provider: 'gateway.live',
          baseURL,
          teamIdOrSlug: options.teamIdOrSlug,
          createClientSecret: mintClientSecret,
          getHeaders,
        })
      : new GatewayRealtimeModel(modelId, {
          provider: 'gateway.realtime',
          baseURL,
          teamIdOrSlug: options.teamIdOrSlug,
          createClientSecret: mintClientSecret,
          getHeaders,
        });
  provider.experimental_realtime = Object.assign(
    (
      modelId: GatewayRealtimeModelId,
      realtimeOptions?: GatewayRealtimeOptions,
    ) => createRealtimeModel(modelId, realtimeOptions),
    {
      getToken: async (
        tokenOptions: RealtimeFactoryV4GetTokenOptions & GatewayRealtimeOptions,
      ) => {
        const { model: modelId, api, ...secretOptions } = tokenOptions;
        const model = createRealtimeModel(modelId, { api });
        const secret = await model.doCreateClientSecret(secretOptions);
        return {
          token: secret.token,
          url: secret.url,
          ...(secret.expiresAt != null && { expiresAt: secret.expiresAt }),
        };
      },
    },
  ) as GatewayRealtimeFactory;

  provider.chat = provider.languageModel;
  provider.embedding = provider.embeddingModel;
  provider.image = provider.imageModel;
  provider.video = provider.videoModel;
  provider.tools = gatewayTools;
  return provider;
}

export const gateway = createGateway();

/**
 * Resolves the credential for a Gateway request, in this order:
 *
 * 1. The `apiKey` setting (a string, or a callback resolved per request).
 * 2. The `AI_GATEWAY_API_KEY` environment variable.
 * 3. The Vercel OIDC token from `getVercelOidcToken()`. It is available
 *    automatically on Vercel deployments, and locally after `vercel env pull`
 *    or under `vercel dev`.
 *
 * A non-empty configured API key is never replaced by OIDC, even if the key is
 * invalid. An empty string option or environment variable falls through to
 * OIDC; a callback must return a non-empty key. Callers wrap a failure here in a
 * `GatewayAuthenticationError` ("No authentication provided").
 */
export async function getGatewayAuthToken(
  options: GatewayProviderSettings,
): Promise<{ token: string; authMethod: 'api-key' | 'oidc' }> {
  const resolvedApiKey =
    typeof options.apiKey === 'string' || options.apiKey == null
      ? options.apiKey
      : await resolve(options.apiKey);
  if (
    options.apiKey != null &&
    typeof options.apiKey !== 'string' &&
    (typeof resolvedApiKey !== 'string' || !resolvedApiKey.trim())
  ) {
    throw new LoadAPIKeyError({
      message: 'AI Gateway API key must be a non-empty string.',
    });
  }

  const apiKey = loadOptionalSetting({
    settingValue: resolvedApiKey,
    environmentVariableName: 'AI_GATEWAY_API_KEY',
  });

  if (apiKey) {
    return {
      token: apiKey,
      authMethod: 'api-key',
    };
  }

  const oidcToken = await getVercelOidcToken();
  return {
    token: oidcToken,
    authMethod: 'oidc',
  };
}

function resolveGatewayRealtimeApi(
  modelId: string,
  options?: GatewayRealtimeOptions,
): 'live' | 'realtime' {
  const api = options?.api;
  if (api !== undefined) {
    if (api !== 'live' && api !== 'realtime') {
      throw new InvalidArgumentError({
        argument: 'api',
        message: 'AI Gateway realtime api must be "live" or "realtime".',
      });
    }
    return api;
  }
  return (gatewayLiveModelIds as readonly string[]).includes(modelId)
    ? 'live'
    : 'realtime';
}

function assertGatewayClientSecretServerEnvironment(): void {
  if (typeof globalThis.window !== 'undefined') {
    throw new Error(
      'AI Gateway client secrets must be minted server-side: minting needs your Gateway credential, which must never reach the browser. Call gateway.experimental_realtime.getToken(), gateway.experimental_transcription.getToken(), or gateway.experimental_speech.getToken() from your server and pass the returned token to the client.',
    );
  }
}
