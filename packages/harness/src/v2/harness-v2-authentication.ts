/**
 * Resolved authentication mode delivered to a `HarnessV2` adapter.
 */
export type HarnessV2AuthenticationMode = 'ai-gateway' | 'direct' | 'login';

/**
 * Normalized login credential payload managed by the host engine.
 */
export type HarnessV2LoginToken = {
  /**
   * Access token sent to the provider API.
   */
  readonly accessToken: string;

  /**
   * Optional refresh token used by the host engine to obtain a new access token
   * before expiry.
   */
  readonly refreshToken?: string;

  /**
   * Access token expiration timestamp in epoch milliseconds, if known.
   */
  readonly expiresAt?: number;

  /**
   * Adapter-specific metadata preserved across token refreshes (for example,
   * account ID, issuer URL, client ID, or team ID).
   */
  readonly metadata?: Readonly<Record<string, string>>;
};

/**
 * Read-only local host user credential store (such as `$HOME` config files or
 * a helper command), invoked only when the caller explicitly opts in via
 * `readHostUserCredentials: true`.
 */
export type HarnessV2ReadonlyHostUserStore<TValue> = {
  /**
   * Reads a credential from the local OS user's credential store.
   */
  readonly read: (options: {
    readonly env: Readonly<Record<string, string | undefined>>;
  }) => PromiseLike<TValue | undefined> | TValue | undefined;
};

/**
 * Local host user credential store for login tokens (such as `$HOME` files or
 * OS keyring), with optional persistence for refreshed OAuth tokens. Invoked
 * only when the caller explicitly opts in via `readHostUserCredentials: true`.
 */
export type HarnessV2LoginHostUserStore =
  HarnessV2ReadonlyHostUserStore<HarnessV2LoginToken> & {
    /**
     * Persists a refreshed login token back to the local OS user's credential
     * store.
     */
    readonly write?: (options: {
      readonly token: HarnessV2LoginToken;
      readonly env: Readonly<Record<string, string | undefined>>;
    }) => PromiseLike<void>;
  };

/**
 * Declarative configuration for one direct API-key provider supported by a
 * `HarnessV2` adapter.
 */
export type HarnessV2DirectProviderAuthentication = {
  /**
   * Ordered list of environment variable names that can supply the API key.
   * The first non-empty entry wins.
   */
  readonly apiKeyEnvVars: ReadonlyArray<string>;

  /**
   * Optional additional environment variable names (such as base URL or
   * organization ID) forwarded in `resolved.env` when set.
   */
  readonly extraEnvVars?: ReadonlyArray<string>;

  /**
   * Optional local host user credential store (such as a CLI config file or
   * helper command), invoked only when no key is found in `apiKeyEnvVars`
   * and the caller explicitly opts in via `readHostUserCredentials: true`.
   */
  readonly hostUserStore?: HarnessV2ReadonlyHostUserStore<string>;
};

/**
 * Declarative configuration for one login provider (OAuth or CLI session token)
 * supported by a `HarnessV2` adapter.
 */
export type HarnessV2LoginProviderAuthentication = {
  /**
   * Environment variable names (typically a single JSON blob env var) that can
   * supply this login credential.
   */
  readonly envVars: ReadonlyArray<string>;

  /**
   * Decodes the adapter's environment variables into a normalized login token.
   */
  readonly decodeEnv: (options: {
    readonly env: Readonly<Record<string, string | undefined>>;
  }) => HarnessV2LoginToken | undefined;

  /**
   * Encodes a refreshed login token back into environment variable key/value
   * pairs for external persistence callbacks.
   */
  readonly encodeEnv?: (options: {
    readonly token: HarnessV2LoginToken;
  }) => Readonly<Record<string, string>>;

  /**
   * Standard OAuth2 refresh parameters; omit for non-refreshable logins.
   */
  readonly oauth?: {
    /**
     * Token endpoint URL, or a resolver that discovers it (for example via OIDC
     * `.well-known/openid-configuration`).
     */
    readonly tokenUrl:
      | string
      | ((options: {
          readonly token: HarnessV2LoginToken;
          readonly fetch: typeof globalThis.fetch;
        }) => PromiseLike<string> | string);

    /**
     * OAuth2 client ID, or a resolver deriving it from the token or
     * environment.
     */
    readonly clientId:
      | string
      | ((options: {
          readonly token: HarnessV2LoginToken;
          readonly env: Readonly<Record<string, string | undefined>>;
        }) => string);

    /**
     * Request body encoding for the refresh POST. Defaults to `'form'`.
     */
    readonly requestFormat?: 'form' | 'json';
  };

  /**
   * Optional local host user credential store (such as `$HOME` files or OS
   * keyring), invoked only when the caller explicitly opts in.
   */
  readonly hostUserStore?: HarnessV2LoginHostUserStore;
};

/**
 * Declarative authentication configuration exposed on `HarnessV2.authentication`.
 *
 * Adapters declare only what differs for them; the host engine owns mode
 * resolution, env isolation, AI Gateway resolution, OAuth2 refresh, and
 * durable session persistence.
 */
export type HarnessV2Authentication = {
  /**
   * Direct API-key providers supported by this harness. Omit if the harness
   * only supports AI Gateway.
   */
  readonly direct?: {
    /**
     * Map of provider ID to direct API-key configuration.
     */
    readonly providers: Readonly<
      Record<string, HarnessV2DirectProviderAuthentication>
    >;

    /**
     * Optional default provider tried first when no explicit provider is given.
     */
    readonly defaultProvider?: string;
  };

  /**
   * Login (OAuth or CLI session token) providers supported by this harness.
   * Omit if the harness does not support login authentication.
   */
  readonly login?: {
    /**
     * Map of provider ID to login configuration.
     */
    readonly providers: Readonly<
      Record<string, HarnessV2LoginProviderAuthentication>
    >;

    /**
     * Optional default provider tried first when no explicit provider is given.
     */
    readonly defaultProvider?: string;
  };
};

/**
 * Resolved authentication delivered to `HarnessV2.drive()` on
 * `HarnessV2DriveContext.authentication`.
 */
export type HarnessV2ResolvedAuthentication =
  | ({
      /**
       * AI Gateway authentication mode.
       */
      readonly mode: 'ai-gateway';

      /**
       * Resolved AI Gateway base URL.
       */
      readonly baseUrl: string;
    } & (
      | {
          /**
           * Resolved AI Gateway API key (`AI_GATEWAY_API_KEY`).
           */
          readonly apiKey: string;

          /**
           * Mutually exclusive with `apiKey`.
           */
          readonly oidcToken?: never;
        }
      | {
          /**
           * Resolved Vercel OIDC token (`VERCEL_OIDC_TOKEN`).
           */
          readonly oidcToken: string;

          /**
           * Mutually exclusive with `oidcToken`.
           */
          readonly apiKey?: never;
        }
    ))
  | {
      /**
       * Direct provider API-key authentication mode.
       */
      readonly mode: 'direct';

      /**
       * Resolved provider ID.
       */
      readonly provider: string;

      /**
       * Resolved provider API key.
       */
      readonly apiKey: string;

      /**
       * Resolved provider environment variables (API key and extra vars).
       */
      readonly env: Readonly<Record<string, string>>;
    }
  | {
      /**
       * Login (OAuth or CLI session token) authentication mode.
       */
      readonly mode: 'login';

      /**
       * Resolved login provider ID.
       */
      readonly provider: string;

      /**
       * Normalized login token payload.
       */
      readonly token: HarnessV2LoginToken;

      /**
       * Triggers an engine-managed OAuth refresh (including durable session
       * store and external callback persistence) when supported.
       */
      readonly refresh?: () => Promise<HarnessV2LoginToken>;
    };
