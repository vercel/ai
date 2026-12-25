import {
  asSchema,
  delay,
  dynamicTool,
  retryWithExponentialBackoff,
  safeParseJSON,
  safeValidateTypes,
  tool,
  type FlexibleSchema,
  type Tool,
  type ToolExecutionOptions,
} from '@ai-sdk/provider-utils';
import type { z } from 'zod/v4';
import { createMCPEvents } from './mcp-events';
import {
  createManagedMCPEvents,
  validateMCPEventOperations,
  type ManagedMCPEvents,
  type MCPEventAdapter,
} from './mcp-events-adapter';
import {
  MCP_EVENTS_EXTENSION_NAME,
  type MCPEvents,
  type MCPEventsConfig,
} from './mcp-event-types';
import { MCP_SKILLS_EXTENSION_NAME } from './mcp-skills';
import { MCPClientError } from '../error/mcp-client-error';
import type {
  JSONRPCError,
  JSONRPCMessage,
  JSONRPCNotification,
  JSONRPCRequest,
  JSONRPCResponse,
} from './json-rpc-message';
import {
  createMcpTransport,
  isCustomMcpTransport,
  type MCPTransport,
  type MCPTransportConfig,
  type MCPTransportSendOptions,
} from './mcp-transport';
import { createMCPToolDefinition } from './create-mcp-tools';
import {
  createMCPToolHeaders,
  getMCPToolHeaderBindings,
  type MCPToolHeaderBinding,
} from './mcp-http-headers';
import {
  CallToolResultSchema,
  CancelledNotificationParamsSchema,
  CompleteResultSchema,
  DiscoverResultSchema,
  ElicitationRequestSchema,
  ElicitResultSchema,
  GetSkillResultSchema,
  InitializeResultSchema,
  InputRequiredElicitationSchema,
  InputRequiredResultSchema,
  LATEST_LEGACY_PROTOCOL_VERSION,
  LATEST_PROTOCOL_VERSION,
  ListResourceTemplatesResultSchema,
  ListResourcesResultSchema,
  ListPromptsResultSchema,
  ListSkillsResultSchema,
  ListToolsResultSchema,
  ProgressNotificationParamsSchema,
  PromptListChangedNotificationSchema,
  ReadResourceResultSchema,
  ResourceListChangedNotificationSchema,
  ResourceUpdatedNotificationSchema,
  ResultSchema,
  GetPromptResultSchema,
  SUPPORTED_PROTOCOL_VERSIONS,
  SubscriptionFilterSchema,
  SubscriptionsAcknowledgedNotificationParamsSchema,
  SubscriptionsListenResultSchema,
  ToolListChangedNotificationSchema,
  type CallToolResult,
  type ClientCapabilities,
  type CompleteRequestParams,
  type CompleteResult,
  type Configuration,
  type Configuration as ClientConfiguration,
  type ElicitationRequest,
  type ElicitResult,
  type GetSkillResult,
  type ListResourceTemplatesResult,
  type ListResourcesResult,
  type ListPromptsResult,
  type ListSkillsResult,
  type ListToolsResult,
  type MCPSubscription,
  type MCPSubscriptionCloseResult,
  type MCPSubscriptionNotification,
  type McpToolAnnotations,
  type McpToolSet,
  type Notification,
  type PaginatedRequest,
  type ProgressNotificationParams,
  type ProgressToken,
  type ReadResourceResult,
  type GetPromptResult,
  type Request,
  type RequestOptions,
  type ServerCapabilities,
  type SubscriptionFilter,
  type ToolSchemas,
  type ToolMeta,
  type InitializeResult,
  type DiscoverResult,
} from './types';
const CLIENT_VERSION = '1.0.0';
const DEFAULT_MAX_TOOL_CALL_RETRIES = 0;
const DEFAULT_PROTOCOL_DISCOVERY_TIMEOUT = 1000;
const MAX_INPUT_REQUIRED_ROUNDS = 10;
// Upper bound for the tool-list pages that tools() fetches automatically.
// The server controls the continuation cursors, so an unbounded loop would let
// it stream pages (and retained tool definitions) forever.
const MAX_AUTOMATIC_TOOL_PAGES = 100;
// Upper bound and expiry for cancelled-request tombstones so repeated
// cancellations on a long-lived client cannot grow memory without bound.
const MAX_CANCELLED_REQUEST_IDS = 1024;
const CANCELLED_REQUEST_TTL_MS = 60_000;
const INPUT_REQUIRED_RETRY_DELAY = 250;
const MODERN_PROTOCOL_ERROR_CODES = [-32020, -32021, -32022];

const DEFAULT_RETRY_ERROR_CODES = [
  'ConnectionRefused',
  'ConnectionClosed',
  'FailedToOpenSocket',
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
];

// The connection was never opened, so the server cannot have received the
// request. Other network errors can happen after the tool has already run.
const REQUEST_NOT_SENT_ERROR_CODES = [
  'ConnectionRefused',
  'FailedToOpenSocket',
  'ECONNREFUSED',
];

function getErrorStatusCode(error: unknown): number | undefined {
  if (
    error != null &&
    typeof error === 'object' &&
    'statusCode' in error &&
    typeof error.statusCode === 'number'
  ) {
    return error.statusCode;
  }
}

function getStringErrorCode(error: unknown): string | undefined {
  if (
    error != null &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    return error.code;
  }
}

function isRetryableMCPToolCallError(error: unknown): boolean {
  const statusCode = getErrorStatusCode(error);
  if (statusCode != null) {
    return (
      statusCode === 408 ||
      statusCode === 409 ||
      statusCode === 429 ||
      statusCode >= 500
    );
  }

  if (MCPClientError.isInstance(error) && error.code != null) {
    return false;
  }

  const errorCode = getStringErrorCode(error);
  return errorCode != null && DEFAULT_RETRY_ERROR_CODES.includes(errorCode);
}

function isRequestNotSentError(error: unknown): boolean {
  const errorCode = getStringErrorCode(error);
  return (
    getErrorStatusCode(error) == null &&
    errorCode != null &&
    REQUEST_NOT_SENT_ERROR_CODES.includes(errorCode)
  );
}

function isRepeatableTool(
  annotations: McpToolAnnotations | undefined,
): boolean {
  return (
    annotations?.readOnlyHint === true || annotations?.idempotentHint === true
  );
}

function prepareMaxRetries(maxRetries: number | undefined): number {
  if (maxRetries == null) {
    return DEFAULT_MAX_TOOL_CALL_RETRIES;
  }

  if (!Number.isInteger(maxRetries)) {
    throw new MCPClientError({
      message: 'maxRetries must be an integer',
    });
  }

  if (maxRetries < 0) {
    throw new MCPClientError({
      message: 'maxRetries must be >= 0',
    });
  }

  return maxRetries;
}

function getEffectiveTimeout({
  timeout,
  maxTotalTimeout,
}: RequestOptions): number | undefined {
  if (timeout == null) {
    return maxTotalTimeout;
  }

  if (maxTotalTimeout == null) {
    return timeout;
  }

  return Math.min(timeout, maxTotalTimeout);
}

function parseNumericId(id: string | number | undefined): number | undefined {
  if (typeof id === 'number') {
    return Number.isInteger(id) ? id : undefined;
  }

  if (typeof id === 'string' && id.trim().length > 0) {
    const parsed = Number(id);
    return Number.isInteger(parsed) ? parsed : undefined;
  }

  return undefined;
}

function getCancellationReason(reason: unknown): string | undefined {
  if (typeof reason === 'string') {
    return reason.length > 0 ? reason : undefined;
  }

  if (reason instanceof Error) {
    return reason.message.length > 0 ? reason.message : undefined;
  }

  if (
    reason != null &&
    typeof reason === 'object' &&
    'message' in reason &&
    typeof reason.message === 'string' &&
    reason.message.length > 0
  ) {
    return reason.message;
  }

  return undefined;
}

function waitForAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (signal == null) {
    return promise;
  }

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(signal.reason);
    };

    if (signal.aborted) {
      onAbort();
      return;
    }

    signal.addEventListener('abort', onAbort, { once: true });
    promise
      .then(value => {
        cleanup();
        resolve(value);
      })
      .catch(error => {
        cleanup();
        reject(error);
      });
  });
}

export interface MCPClientConfig {
  /** Experimental events: choose a private durable store or a managed adapter. */
  experimental_events?: MCPEventsConfig;
  /** Transport configuration for connecting to the MCP server */
  transport: MCPTransportConfig | MCPTransport;
  /**
   * Whether transports that support stateless protocol discovery should probe
   * with `server/discover` before falling back to legacy initialization.
   *
   * Disable this for legacy servers that require `initialize` to be the first
   * request.
   *
   * @default true
   */
  protocolVersionDiscovery?: boolean;
  /**
   * Options that bound or cancel transport startup and the initialize request.
   */
  initializationOptions?: RequestOptions;
  /** Optional callback for uncaught errors */
  onUncaughtError?: (error: unknown) => void;
  /**
   * Maximum number of retries for transient MCP tool call failures.
   *
   * Set to 0 to disable retries. Retries only apply to tools/call requests.
   * JSON-RPC application errors, such as invalid params, are not retried.
   *
   * A failed call may already have run on the server. Transient HTTP and
   * network failures are therefore retried only for tools from `tools()` or
   * `toolsFromDefinitions()` that are annotated with `readOnlyHint: true` or
   * `idempotentHint: true`. All other calls, including direct `callTool()`
   * calls, are retried only when the connection could not be opened.
   *
   * @default 0
   */
  maxRetries?: number;
  /**
   * Initialize result from a previous MCP session. When provided, the client
   * starts the transport and reuses this metadata without sending a new
   * initialize request.
   */
  initialInitializeResult?: InitializeResult;
  /** Optional client name, defaults to 'ai-sdk-mcp-client' */
  clientName?: string;
  /**
   * Optional client name, defaults to 'ai-sdk-mcp-client'
   *
   * @deprecated Use `clientName` instead.
   */
  name?: string;
  /** Optional client version, defaults to '1.0.0' */
  version?: string;
  /**
   * Optional client capabilities to advertise during initialization
   *
   * NOTE: It is up to the client application to handle the requests properly. This parameter just helps surface the request from the server
   */
  capabilities?: ClientCapabilities;
}

export type ManagedMCPClient = Omit<MCPClient, 'experimental_events'> & {
  readonly experimental_events: ManagedMCPEvents;
};

export function createMCPClient(
  config: MCPClientConfig & {
    experimental_events: {
      adapter: MCPEventAdapter;
    };
  },
): Promise<ManagedMCPClient>;
export function createMCPClient(
  config: MCPClientConfig & {
    experimental_events?: { adapter?: never };
  },
): Promise<MCPClient>;
export function createMCPClient(
  config: MCPClientConfig,
): Promise<MCPClient | ManagedMCPClient>;
export async function createMCPClient(config: MCPClientConfig): Promise<
  Omit<MCPClient, 'experimental_events'> & {
    readonly experimental_events: MCPEvents | ManagedMCPEvents;
  }
> {
  const client = new DefaultMCPClient(config);
  await client.init();
  return client;
}

export interface MCPClient {
  /** Experimental event discovery and webhook subscription lifecycle. */
  readonly experimental_events: MCPEvents;
  /**
   * Information about the connected MCP server, as reported during initialization.
   * @see https://modelcontextprotocol.io/specification/2025-11-25/schema#implementation
   */
  readonly serverInfo: Configuration;

  /**
   * The full initialize result used by this client, either from the server
   * during initialization or from `initialInitializeResult`.
   */
  readonly initializeResult: InitializeResult;

  /**
   * Optional instructions provided by the server during the initialize handshake.
   *
   * These describe how to use the server and its features, and can be used by clients
   * to improve LLM interactions (e.g. by including them in the system prompt).
   *
   * @see https://modelcontextprotocol.io/specification/2025-11-25/schema#initializeresult
   */
  readonly instructions?: string;

  tools<TOOL_SCHEMAS extends ToolSchemas = 'automatic'>(options?: {
    schemas?: TOOL_SCHEMAS;
  }): Promise<McpToolSet<TOOL_SCHEMAS>>;

  /**
   * Lists available tools from the MCP server.
   */
  listTools(options?: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  }): Promise<ListToolsResult>;

  /**
   * Calls a tool on the MCP server.
   */
  callTool(args: {
    name: string;
    arguments?: Record<string, unknown>;
    options?: RequestOptions;
  }): Promise<CallToolResult>;

  /**
   * Creates AI SDK tools from tool definitions.
   */
  toolsFromDefinitions<TOOL_SCHEMAS extends ToolSchemas = 'automatic'>(
    definitions: ListToolsResult,
    options?: { schemas?: TOOL_SCHEMAS },
  ): McpToolSet<TOOL_SCHEMAS>;

  listResources(options?: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  }): Promise<ListResourcesResult>;

  readResource(args: {
    uri: string;
    options?: RequestOptions;
  }): Promise<ReadResourceResult>;

  listResourceTemplates(options?: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  }): Promise<ListResourceTemplatesResult>;

  listPrompts(options?: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  }): Promise<ListPromptsResult>;

  getPrompt(args: {
    name: string;
    arguments?: Record<string, unknown>;
    options?: RequestOptions;
  }): Promise<GetPromptResult>;

  listSkills(options?: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  }): Promise<ListSkillsResult>;

  getSkill(args: {
    uri: string;
    options?: RequestOptions;
  }): Promise<GetSkillResult>;

  /** @deprecated Use `listPrompts` instead. */
  experimental_listPrompts(options?: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  }): Promise<ListPromptsResult>;

  /** @deprecated Use `getPrompt` instead. */
  experimental_getPrompt(args: {
    name: string;
    arguments?: Record<string, unknown>;
    options?: RequestOptions;
  }): Promise<GetPromptResult>;

  complete(
    args: CompleteRequestParams & {
      options?: RequestOptions;
    },
  ): Promise<CompleteResult>;

  onElicitationRequest(
    schema: typeof ElicitationRequestSchema,
    handler: (
      request: ElicitationRequest,
    ) => Promise<ElicitResult> | ElicitResult,
  ): void;

  /**
   * Registers a handler for incoming JSON-RPC notifications from the MCP server.
   * Returns an unsubscribe function.
   */
  onNotification(
    handler: (notification: JSONRPCNotification) => void | Promise<void>,
  ): () => void;

  /**
   * Opens a `subscriptions/listen` subscription (MCP `2026-07-28`) and resolves
   * once the server sends `notifications/subscriptions/acknowledged`.
   */
  subscribe(args: {
    notifications: SubscriptionFilter;
    onNotification: (
      notification: MCPSubscriptionNotification,
    ) => void | Promise<void>;
    options?: RequestOptions;
  }): Promise<MCPSubscription>;

  close: () => Promise<void>;
}

/**
 * A lightweight MCP Client implementation
 *
 * The primary purpose of this client is tool conversion between MCP<>AI SDK
 * but can later be extended to support other MCP features
 *
 * Tool parameters are automatically inferred from the server's JSON schema
 * if not explicitly provided in the tools configuration
 *
 * This client is meant to be used to communicate with a single server. To communicate and fetch tools across multiple servers, it's recommended to create a new client instance per server.
 *
 * Not supported:
 * - Automatic session persistence for Streamable HTTP transport
 * - Resumable SSE streams
 */
class DefaultMCPClient implements Omit<MCPClient, 'experimental_events'> {
  readonly experimental_events: MCPEvents | ManagedMCPEvents;
  private transport: MCPTransport;
  private protocolVersionDiscovery: boolean;
  private onUncaughtError?: (error: unknown) => void;
  private maxRetries: number;
  private clientInfo: ClientConfiguration;
  private clientCapabilities: ClientCapabilities;
  private initialInitializeResult?: InitializeResult;
  private initializationOptions?: RequestOptions;
  private requestMessageId = 0;
  private responseHandlers: Map<
    number,
    (response: JSONRPCResponse | Error) => void
  > = new Map();
  private progressHandlers = new Map<
    ProgressToken,
    {
      onProgress: (progress: ProgressNotificationParams) => void;
      resetTimeout?: () => void;
    }
  >();
  private cancelledRequestIds = new Map<number, number>();
  private subscriptions = new Map<
    number,
    {
      acknowledged: boolean;
      onNotification: (
        notification: MCPSubscriptionNotification,
      ) => void | Promise<void>;
      onAcknowledged: (notifications: SubscriptionFilter) => void;
      onCancelled: (reason?: string) => void;
      onError: (error: unknown) => void;
    }
  >();
  private notificationHandlers = new Set<
    (notification: JSONRPCNotification) => void | Promise<void>
  >();
  private serverCapabilities: ServerCapabilities = {};
  private _serverInfo: Configuration = { name: '', version: '' };
  private _initializeResult: InitializeResult = {
    protocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
    capabilities: {},
    serverInfo: this._serverInfo,
  };
  private _serverInstructions?: string;
  private protocolEra: 'legacy' | 'modern' = 'legacy';
  private protocolVersion = LATEST_LEGACY_PROTOCOL_VERSION;
  private toolHeaderBindings = new Map<string, MCPToolHeaderBinding[]>();
  private isClosed = true;
  private readonly closeController = new AbortController();
  private elicitationRequestHandler?: (
    request: ElicitationRequest,
  ) => Promise<ElicitResult> | ElicitResult;

  constructor({
    experimental_events: events,
    transport: transportConfig,
    name,
    clientName = name ?? 'ai-sdk-mcp-client',
    version = CLIENT_VERSION,
    onUncaughtError,
    maxRetries,
    capabilities,
    initialInitializeResult,
    initializationOptions,
    protocolVersionDiscovery = true,
  }: MCPClientConfig) {
    if (
      events?.adapter !== undefined &&
      (events.store !== undefined || events.validateArguments !== undefined)
    ) {
      throw new MCPClientError({
        message:
          'Configure experimental_events with either an adapter or a store, not both. Managed adapters own argument validation.',
      });
    }
    if (
      events?.adapter !== undefined &&
      typeof events.adapter?.createAdapter !== 'function'
    ) {
      throw new MCPClientError({
        message:
          'experimental_events.adapter must implement createAdapter. Wrap bound operations with { createAdapter: () => operations }.',
      });
    }
    const operations = events?.adapter?.createAdapter({
      transport: isCustomMcpTransport(transportConfig)
        ? { type: 'custom' }
        : { type: transportConfig.type, url: transportConfig.url },
    });
    if (events?.adapter !== undefined) {
      validateMCPEventOperations(operations);
    }

    this.onUncaughtError = onUncaughtError;
    this.maxRetries = prepareMaxRetries(maxRetries);
    this.clientCapabilities = capabilities ?? {};
    this.initialInitializeResult = initialInitializeResult;
    this.initializationOptions = initializationOptions;
    this.protocolVersionDiscovery = protocolVersionDiscovery;

    if (isCustomMcpTransport(transportConfig)) {
      this.transport = transportConfig;
    } else {
      this.transport = createMcpTransport(transportConfig);
    }

    this.transport.onclose = () => this.onClose();
    this.transport.onerror = (error: Error) => this.onError(error);
    this.transport.onmessage = message => {
      if ('method' in message) {
        if ('id' in message) {
          this.onRequestMessage(message);
        } else {
          this.onNotificationMessage(message);
        }
        return;
      }

      this.onResponse(message);
    };

    this.clientInfo = {
      name: clientName,
      version,
    };
    const directEvents = createMCPEvents({
      request: args => this.request(args),
      store: events?.store,
      validateArguments: events?.validateArguments,
    });
    this.experimental_events = operations
      ? createManagedMCPEvents(operations, directEvents.list)
      : directEvents;
  }

  get serverInfo(): Configuration {
    return this._serverInfo;
  }

  get initializeResult(): InitializeResult {
    return this._initializeResult;
  }

  get instructions(): string | undefined {
    return this._serverInstructions;
  }

  async init(): Promise<this> {
    const externalSignal = this.initializationOptions?.signal;
    const timeout = this.initializationOptions
      ? getEffectiveTimeout(this.initializationOptions)
      : undefined;
    const timeoutController =
      timeout == null ? undefined : new AbortController();
    const signal =
      externalSignal == null
        ? timeoutController?.signal
        : timeoutController == null
          ? externalSignal
          : AbortSignal.any([externalSignal, timeoutController.signal]);
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let timeoutError: MCPClientError | undefined;

    if (timeout != null) {
      timeoutId = setTimeout(() => {
        timeoutError = new MCPClientError({
          message: `MCP client initialization timed out after ${timeout}ms`,
        });
        timeoutController?.abort(timeoutError);
      }, timeout);
    }

    try {
      this.isClosed = false;
      signal?.throwIfAborted();
      await waitForAbort(this.transport.start(), signal);

      if (this.initialInitializeResult) {
        const result = InitializeResultSchema.parse(
          this.initialInitializeResult,
        );
        this.applyInitializeResult(result);
        return this;
      }

      if (
        this.protocolVersionDiscovery &&
        this.transport.supportsProtocolVersionDiscovery
      ) {
        const discovered = await this.tryProtocolDiscovery(signal);
        if (discovered) {
          return this;
        }
      }

      this.protocolEra = 'legacy';
      this.protocolVersion = LATEST_LEGACY_PROTOCOL_VERSION;
      this.setTransportProtocolVersion(this.protocolVersion);

      const result = await this.request({
        request: {
          method: 'initialize',
          params: {
            protocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
            capabilities: this.clientCapabilities,
            clientInfo: this.clientInfo,
          },
        },
        resultSchema: InitializeResultSchema,
        options: { signal },
      });

      if (result === undefined) {
        throw new MCPClientError({
          message: 'Server sent invalid initialize result',
        });
      }

      this.applyInitializeResult(result);

      // Complete initialization handshake:
      await this.notification(
        {
          method: 'notifications/initialized',
        },
        { signal },
      );

      return this;
    } catch (error) {
      try {
        await waitForAbort(this.transport.close({ signal }), signal);
      } catch {}
      this.onClose();

      if (timeoutError != null) {
        throw timeoutError;
      }

      if (externalSignal?.aborted) {
        throw new MCPClientError({
          message: 'MCP client initialization was aborted',
          cause: externalSignal.reason,
        });
      }

      throw error;
    } finally {
      if (timeoutId != null) {
        clearTimeout(timeoutId);
      }
    }
  }

  private async tryProtocolDiscovery(
    signal: AbortSignal | undefined,
  ): Promise<boolean> {
    this.protocolEra = 'modern';
    this.protocolVersion = LATEST_PROTOCOL_VERSION;
    this.setTransportProtocolVersion(this.protocolVersion);

    try {
      const result = await this.request({
        request: { method: 'server/discover' },
        resultSchema: DiscoverResultSchema,
        options: {
          signal,
          timeout: this.transport.waitsForProtocolVersionDiscovery
            ? undefined
            : DEFAULT_PROTOCOL_DISCOVERY_TIMEOUT,
        },
      });

      this.applyDiscoverResult(result);
      return true;
    } catch (error) {
      if (
        MCPClientError.isInstance(error) &&
        error.code != null &&
        MODERN_PROTOCOL_ERROR_CODES.includes(error.code)
      ) {
        if (
          error.code === -32022 &&
          error.data != null &&
          typeof error.data === 'object' &&
          'supported' in error.data &&
          Array.isArray(error.data.supported) &&
          error.data.supported.every(version => typeof version === 'string')
        ) {
          const supportedVersions = error.data.supported;
          if (
            !supportedVersions.includes(this.protocolVersion) &&
            supportedVersions.some(
              version =>
                version <= LATEST_LEGACY_PROTOCOL_VERSION &&
                SUPPORTED_PROTOCOL_VERSIONS.includes(version),
            )
          ) {
            throw new MCPClientError({
              message:
                `MCP server rejected protocol version ${this.protocolVersion} during discovery. ` +
                `Server-supported versions: ${supportedVersions.join(', ')}. ` +
                'The client does not automatically switch to legacy initialization after this error. ' +
                'If this is a known legacy server, set protocolVersionDiscovery: false to use initialize.',
              code: error.code,
              data: error.data,
              statusCode: error.statusCode,
              url: error.url,
              responseBody: error.responseBody,
              cause: error,
            });
          }
        }

        throw error;
      }

      if (
        this.transport.waitsForProtocolVersionDiscovery &&
        !MCPClientError.isInstance(error)
      ) {
        throw error;
      }

      return false;
    }
  }

  private applyDiscoverResult(result: DiscoverResult): void {
    if (!result.supportedVersions.includes(this.protocolVersion)) {
      throw new MCPClientError({
        message: `Server does not support the requested protocol version: ${this.protocolVersion}`,
      });
    }

    const serverInfo = result._meta?.['io.modelcontextprotocol/serverInfo'];
    if (
      serverInfo != null &&
      typeof serverInfo === 'object' &&
      'name' in serverInfo &&
      typeof serverInfo.name === 'string' &&
      'version' in serverInfo &&
      typeof serverInfo.version === 'string'
    ) {
      this._serverInfo = serverInfo as Configuration;
    }

    this.serverCapabilities = result.capabilities;
    this._serverInstructions = result.instructions;
    this._initializeResult = {
      protocolVersion: this.protocolVersion,
      capabilities: result.capabilities,
      serverInfo: this._serverInfo,
      instructions: result.instructions,
    };
  }

  private setTransportProtocolVersion(version: string): void {
    if (this.transport.setProtocolVersion) {
      this.transport.setProtocolVersion(version);
    } else {
      this.transport.protocolVersion = version;
    }
  }

  private applyInitializeResult(result: InitializeResult): void {
    if (!SUPPORTED_PROTOCOL_VERSIONS.includes(result.protocolVersion)) {
      throw new MCPClientError({
        message: `Server's protocol version is not supported: ${result.protocolVersion}`,
      });
    }

    this.serverCapabilities = result.capabilities;
    this.protocolEra = 'legacy';
    this.protocolVersion = result.protocolVersion;
    this._serverInfo = result.serverInfo;
    this._initializeResult = result;
    this.setTransportProtocolVersion(result.protocolVersion);
    this._serverInstructions = result.instructions;
  }

  async close(): Promise<void> {
    if (this.isClosed) return;
    await this.transport?.close();
    this.onClose();
  }

  private send(
    message: JSONRPCMessage,
    options?: MCPTransportSendOptions,
  ): Promise<void> {
    return options == null
      ? this.transport.send(message)
      : this.transport.send(message, options);
  }

  private assertCapability(method: string): void {
    switch (method) {
      case 'initialize':
      case 'server/discover':
        break;
      case 'completion/complete':
        if (!this.serverCapabilities.completions) {
          throw new MCPClientError({
            message: `Server does not support completions`,
          });
        }
        break;
      case 'events/list':
      case 'events/subscribe':
      case 'events/unsubscribe':
        if (
          !this.serverCapabilities.events &&
          this.serverCapabilities.extensions?.[MCP_EVENTS_EXTENSION_NAME] ==
            null
        ) {
          throw new MCPClientError({
            message: 'Server does not support events',
          });
        }
        break;
      case 'tools/list':
      case 'tools/call':
        if (!this.serverCapabilities.tools) {
          throw new MCPClientError({
            message: `Server does not support tools`,
          });
        }
        break;
      case 'resources/list':
      case 'resources/read':
      case 'resources/templates/list':
        if (!this.serverCapabilities.resources) {
          throw new MCPClientError({
            message: `Server does not support resources`,
          });
        }
        break;
      case 'prompts/list':
      case 'prompts/get':
        if (!this.serverCapabilities.prompts) {
          throw new MCPClientError({
            message: `Server does not support prompts`,
          });
        }
        break;
      case 'subscriptions/listen':
        if (this.protocolEra !== 'modern') {
          throw new MCPClientError({
            message:
              'subscriptions/listen requires MCP protocol version 2026-07-28',
          });
        }
        break;
      case 'skills/list':
      case 'skills/get':
        if (
          this.serverCapabilities.extensions?.[MCP_SKILLS_EXTENSION_NAME] ==
          null
        ) {
          throw new MCPClientError({
            message: 'Server does not support skills',
          });
        }
        break;
      default:
        throw new MCPClientError({
          message: `Unsupported method: ${method}`,
        });
    }
  }

  private async request<T extends z.ZodType<object>>({
    request,
    resultSchema,
    options,
  }: {
    request: Request;
    resultSchema: T;
    options?: RequestOptions;
  }): Promise<z.infer<T>> {
    if (
      this.isClosed ||
      this.protocolEra !== 'modern' ||
      !['tools/call', 'prompts/get', 'resources/read'].includes(request.method)
    ) {
      return this.requestOnce({ request, resultSchema, options });
    }

    options?.signal?.throwIfAborted();
    const maxTotalTimeout = options?.maxTotalTimeout;
    const maxTotalTimeoutController =
      maxTotalTimeout == null ? undefined : new AbortController();
    const maxTotalTimeoutError =
      maxTotalTimeout == null
        ? undefined
        : new MCPClientError({
            message: `Request timed out after ${maxTotalTimeout}ms`,
          });

    if (maxTotalTimeout != null && maxTotalTimeout <= 0) {
      throw maxTotalTimeoutError;
    }

    const maxTotalTimeoutId =
      maxTotalTimeout == null
        ? undefined
        : setTimeout(
            () => maxTotalTimeoutController?.abort(maxTotalTimeoutError),
            maxTotalTimeout,
          );

    const requestSignal = AbortSignal.any([
      this.closeController.signal,
      ...(maxTotalTimeoutController == null
        ? []
        : [maxTotalTimeoutController.signal]),
      ...(options?.signal == null ? [] : [options.signal]),
    ]);

    let nextRequest = request;

    try {
      for (let round = 0; ; round++) {
        requestSignal.throwIfAborted();

        const roundStartedAt = Date.now();
        const result = await this.requestOnce({
          request: nextRequest,
          resultSchema: ResultSchema,
          options: {
            signal: requestSignal,
            timeout: options?.timeout,
            onProgress: options?.onProgress,
            resetTimeoutOnProgress: options?.resetTimeoutOnProgress,
          },
          allowInputRequired: true,
        });

        if (result.resultType !== 'input_required') {
          return resultSchema.parse(result);
        }

        const { inputRequests, requestState } =
          InputRequiredResultSchema.parse(result);
        if (round === MAX_INPUT_REQUIRED_ROUNDS) {
          throw new MCPClientError({
            message: `Request still requires input after ${MAX_INPUT_REQUIRED_ROUNDS} rounds`,
          });
        }

        const inputTimeout =
          options?.timeout == null
            ? undefined
            : options.resetTimeoutOnProgress
              ? options.timeout
              : Math.max(0, options.timeout - (Date.now() - roundStartedAt));
        const inputTimeoutController =
          inputTimeout == null ? undefined : new AbortController();
        const inputTimeoutError =
          inputTimeout == null
            ? undefined
            : new MCPClientError({
                message: `Request timed out after ${options?.timeout}ms`,
              });
        const roundSignal =
          inputTimeoutController == null
            ? requestSignal
            : AbortSignal.any([requestSignal, inputTimeoutController.signal]);
        const inputTimeoutId =
          inputTimeout == null
            ? undefined
            : setTimeout(
                () => inputTimeoutController?.abort(inputTimeoutError),
                inputTimeout,
              );

        try {
          roundSignal.throwIfAborted();
          if (inputTimeout != null && inputTimeout <= 0) {
            throw inputTimeoutError;
          }

          const responses: Record<string, ElicitResult> = Object.create(null);
          for (const [key, inputRequest] of Object.entries(
            inputRequests ?? {},
          )) {
            roundSignal.throwIfAborted();
            if (
              inputRequest.method !== 'elicitation/create' ||
              (inputRequest.params?.mode != null &&
                inputRequest.params.mode !== 'form')
            ) {
              throw new MCPClientError({
                message: `Unsupported input request: ${inputRequest.method}. Only form elicitation is supported.`,
              });
            }
            if (!this.elicitationRequestHandler) {
              throw new MCPClientError({
                message:
                  'Server requested input, but no handler is registered. Use onElicitationRequest to handle elicitation.',
              });
            }

            const parsedRequest =
              InputRequiredElicitationSchema.parse(inputRequest);
            const answer = await waitForAbort(
              Promise.resolve(this.elicitationRequestHandler(parsedRequest)),
              roundSignal,
            );
            responses[key] = ElicitResultSchema.parse(answer);
          }

          const hasResponses = Object.keys(responses).length > 0;
          if (!hasResponses) {
            await delay(INPUT_REQUIRED_RETRY_DELAY, {
              abortSignal: roundSignal,
            });
          }
          roundSignal.throwIfAborted();

          // Rebuild from the original request so state and answers never leak
          // from an earlier round into a later one.
          nextRequest = {
            ...request,
            params: {
              ...request.params,
              ...(hasResponses ? { inputResponses: responses } : {}),
              ...(requestState !== undefined ? { requestState } : {}),
            },
          };
        } catch (error) {
          if (roundSignal.aborted) {
            throw options?.signal?.aborted
              ? new MCPClientError({
                  message: 'Request was aborted',
                  cause: options.signal.reason,
                })
              : roundSignal.reason;
          }
          throw error;
        } finally {
          if (inputTimeoutId != null) {
            clearTimeout(inputTimeoutId);
          }
        }
      }
    } catch (error) {
      if (requestSignal.aborted) {
        throw options?.signal?.aborted
          ? new MCPClientError({
              message: 'Request was aborted',
              cause: options.signal.reason,
            })
          : requestSignal.reason;
      }
      throw MCPClientError.isInstance(error)
        ? error
        : new MCPClientError({
            message: 'Failed to process server response',
            cause: error,
          });
    } finally {
      if (maxTotalTimeoutId != null) {
        clearTimeout(maxTotalTimeoutId);
      }
    }
  }

  private async requestOnce<T extends z.ZodType<object>>({
    request,
    resultSchema,
    options,
    allowInputRequired = false,
  }: {
    request: Request;
    resultSchema: T;
    options?: RequestOptions;
    allowInputRequired?: boolean;
  }): Promise<z.infer<T>> {
    return new Promise((resolve, reject) => {
      if (this.isClosed) {
        return reject(
          new MCPClientError({
            message: 'Attempted to send a request from a closed client',
          }),
        );
      }

      this.assertCapability(request.method);

      const signal = options?.signal;
      signal?.throwIfAborted();
      const resetTimeoutOnProgress = Boolean(options?.resetTimeoutOnProgress);
      const hasResettableTimeout =
        resetTimeoutOnProgress && options?.timeout != null;
      const resettableTimeout = hasResettableTimeout
        ? options.timeout
        : undefined;
      const maxTotalTimeout = hasResettableTimeout
        ? options?.maxTotalTimeout
        : undefined;
      const effectiveTimeout = hasResettableTimeout
        ? undefined
        : options == null
          ? undefined
          : getEffectiveTimeout(options);

      if (maxTotalTimeout != null && maxTotalTimeout <= 0) {
        return reject(
          new MCPClientError({
            message: `Request timed out after ${maxTotalTimeout}ms`,
          }),
        );
      }

      if (resettableTimeout != null && resettableTimeout <= 0) {
        return reject(
          new MCPClientError({
            message: `Request timed out after ${resettableTimeout}ms`,
          }),
        );
      }

      if (effectiveTimeout != null && effectiveTimeout <= 0) {
        return reject(
          new MCPClientError({
            message: `Request timed out after ${effectiveTimeout}ms`,
          }),
        );
      }

      const hasAnyTimeout =
        effectiveTimeout != null ||
        resettableTimeout != null ||
        maxTotalTimeout != null;
      const timeoutController = hasAnyTimeout
        ? new AbortController()
        : undefined;
      const transportSignal =
        signal == null
          ? timeoutController?.signal
          : timeoutController == null
            ? signal
            : AbortSignal.any([signal, timeoutController.signal]);
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      let maxTotalTimeoutId: ReturnType<typeof setTimeout> | undefined;
      let settled = false;

      const messageId = this.requestMessageId++;
      const progressToken = options?.onProgress != null ? messageId : undefined;
      const preparedRequest =
        this.protocolEra === 'modern'
          ? {
              ...request,
              params: {
                ...request.params,
                _meta: {
                  ...request.params?._meta,
                  ...(progressToken !== undefined ? { progressToken } : {}),
                  'io.modelcontextprotocol/protocolVersion':
                    this.protocolVersion,
                  'io.modelcontextprotocol/clientCapabilities':
                    this.clientCapabilities,
                  'io.modelcontextprotocol/clientInfo': this.clientInfo,
                },
              },
            }
          : progressToken !== undefined
            ? {
                ...request,
                params: {
                  ...request.params,
                  _meta: {
                    ...request.params?._meta,
                    progressToken,
                  },
                },
              }
            : request;
      const jsonrpcRequest: JSONRPCRequest = {
        ...preparedRequest,
        jsonrpc: '2.0',
        id: messageId,
      };
      const headers = this.getToolRequestHeaders(preparedRequest);

      const rejectWithAbortError = () => {
        reject(
          new MCPClientError({
            message: 'Request was aborted',
            cause: signal?.reason,
          }),
        );
      };

      const cleanup = () => {
        settled = true;
        this.responseHandlers.delete(messageId);
        if (progressToken !== undefined) {
          this.progressHandlers.delete(progressToken);
        }
        signal?.removeEventListener('abort', onAbort);
        if (timeoutId != null) {
          clearTimeout(timeoutId);
          timeoutId = undefined;
        }
        if (maxTotalTimeoutId != null) {
          clearTimeout(maxTotalTimeoutId);
          maxTotalTimeoutId = undefined;
        }
      };

      const rejectAndCleanup = (error: unknown) => {
        cleanup();
        reject(error);
      };

      const onAbort = () => {
        if (settled) {
          return;
        }
        this.recordCancelledRequestId(messageId);
        cleanup();
        this.sendCancellationNotification(
          messageId,
          getCancellationReason(signal?.reason),
        );
        rejectWithAbortError();
      };

      const onTimeout = (timedOutAfterMs: number) => {
        if (settled) {
          return;
        }
        const error = new MCPClientError({
          message: `Request timed out after ${timedOutAfterMs}ms`,
        });
        this.recordCancelledRequestId(messageId);
        cleanup();
        timeoutController?.abort(error);
        this.sendCancellationNotification(messageId, error.message);
        reject(error);
      };

      const scheduleResettableTimeout = () => {
        if (settled || resettableTimeout == null) {
          return;
        }
        if (timeoutId != null) {
          clearTimeout(timeoutId);
        }
        timeoutId = setTimeout(
          () => onTimeout(resettableTimeout),
          resettableTimeout,
        );
      };

      this.responseHandlers.set(messageId, response => {
        if (signal?.aborted) {
          cleanup();
          return rejectWithAbortError();
        }

        if (response instanceof Error) {
          return rejectAndCleanup(response);
        }

        try {
          if (
            this.protocolEra === 'modern' &&
            response.result.resultType == null
          ) {
            throw new MCPClientError({
              message: 'Modern MCP result is missing resultType',
            });
          }
          if (
            response.result.resultType === 'input_required' &&
            !allowInputRequired
          ) {
            throw new MCPClientError({
              message: `Input-required results are not supported for ${request.method} on protocol ${this.protocolVersion}`,
            });
          }

          const result = resultSchema.parse(response.result);
          cleanup();
          resolve(result);
        } catch (error) {
          const parseError = MCPClientError.isInstance(error)
            ? error
            : new MCPClientError({
                message: 'Failed to parse server response',
                cause: error,
              });
          rejectAndCleanup(parseError);
        }
      });

      if (progressToken !== undefined && options?.onProgress != null) {
        this.progressHandlers.set(progressToken, {
          onProgress: options.onProgress,
          ...(hasResettableTimeout
            ? { resetTimeout: scheduleResettableTimeout }
            : {}),
        });
      }

      signal?.addEventListener('abort', onAbort, { once: true });

      if (hasResettableTimeout) {
        scheduleResettableTimeout();
        if (maxTotalTimeout != null) {
          maxTotalTimeoutId = setTimeout(
            () => onTimeout(maxTotalTimeout),
            maxTotalTimeout,
          );
        }
      } else if (effectiveTimeout != null) {
        timeoutId = setTimeout(
          () => onTimeout(effectiveTimeout),
          effectiveTimeout,
        );
      }

      const sendOptions: MCPTransportSendOptions = {
        ...(transportSignal == null ? {} : { signal: transportSignal }),
        ...(headers == null ? {} : { headers }),
      };
      const sendPromise =
        Object.keys(sendOptions).length === 0
          ? this.send(jsonrpcRequest)
          : this.send(jsonrpcRequest, sendOptions);

      sendPromise.catch(error => {
        rejectAndCleanup(error);
      });
    });
  }

  async listTools({
    params,
    options,
  }: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  } = {}): Promise<ListToolsResult> {
    const result = await this.request({
      request: { method: 'tools/list', params },
      resultSchema: ListToolsResultSchema,
      options,
    });
    return this.prepareToolDefinitions(result, params?.cursor == null);
  }

  private prepareToolDefinitions(
    definitions: ListToolsResult,
    resetHeaderBindings = false,
  ): ListToolsResult {
    if (
      this.protocolEra !== 'modern' ||
      !this.transport.supportsMcpToolParameterHeaders
    ) {
      return definitions;
    }

    if (resetHeaderBindings) {
      this.toolHeaderBindings.clear();
    }
    const tools = definitions.tools.filter(toolDefinition => {
      const result = getMCPToolHeaderBindings(toolDefinition.inputSchema);
      if (!result.success) {
        this.onError(
          new MCPClientError({
            message: `Ignoring MCP tool "${toolDefinition.name}": ${result.error}`,
          }),
        );
        return false;
      }

      this.toolHeaderBindings.set(toolDefinition.name, result.bindings);
      return true;
    });

    return { ...definitions, tools };
  }

  private getToolRequestHeaders(
    request: Request,
  ): Record<string, string> | undefined {
    if (
      this.protocolEra !== 'modern' ||
      request.method !== 'tools/call' ||
      typeof request.params?.name !== 'string'
    ) {
      return undefined;
    }

    const bindings = this.toolHeaderBindings.get(request.params.name);
    if (bindings == null || bindings.length === 0) {
      return undefined;
    }

    const args = request.params.arguments;
    if (args == null || typeof args !== 'object' || Array.isArray(args)) {
      return undefined;
    }

    try {
      return createMCPToolHeaders({
        bindings,
        args: args as Record<string, unknown>,
      });
    } catch (error) {
      throw new MCPClientError({
        message: `Failed to create MCP headers for tool "${request.params.name}"`,
        cause: error,
      });
    }
  }

  private async callToolWithRetry({
    options,
    repeatable,
    execute,
  }: {
    options?: RequestOptions;
    repeatable: boolean;
    execute: () => Promise<CallToolResult>;
  }): Promise<CallToolResult> {
    if (this.maxRetries === 0) {
      return execute();
    }

    return retryWithExponentialBackoff({
      maxRetries: this.maxRetries,
      abortSignal: options?.signal,
      shouldRetry: error =>
        isRetryableMCPToolCallError(error) &&
        (repeatable || isRequestNotSentError(error)),
      createRetryError: ({ message, errors }) =>
        new MCPClientError({
          message,
          cause: errors[errors.length - 1],
        }),
    })(execute);
  }

  async callTool({
    name,
    arguments: args,
    options,
  }: {
    name: string;
    arguments?: Record<string, unknown>;
    options?: RequestOptions;
  }): Promise<CallToolResult> {
    // Without a tool definition, assume that repeating the call is not safe.
    return this.callToolInternal({
      name,
      args,
      options,
      repeatable: false,
    });
  }

  private async callToolInternal({
    name,
    args = {},
    options,
    repeatable,
  }: {
    name: string;
    args?: Record<string, unknown>;
    options?: RequestOptions;
    repeatable: boolean;
  }): Promise<CallToolResult> {
    return this.callToolWithRetry({
      options,
      repeatable,
      execute: () =>
        this.request({
          request: {
            method: 'tools/call',
            params: { name, arguments: args },
          },
          resultSchema: CallToolResultSchema,
          options,
        }),
    });
  }

  private async listResourcesInternal({
    params,
    options,
  }: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  } = {}): Promise<ListResourcesResult> {
    return this.request({
      request: { method: 'resources/list', params },
      resultSchema: ListResourcesResultSchema,
      options,
    });
  }

  private async readResourceInternal({
    uri,
    options,
  }: {
    uri: string;
    options?: RequestOptions;
  }): Promise<ReadResourceResult> {
    return this.request({
      request: { method: 'resources/read', params: { uri } },
      resultSchema: ReadResourceResultSchema,
      options,
    });
  }

  private async listResourceTemplatesInternal({
    params,
    options,
  }: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  } = {}): Promise<ListResourceTemplatesResult> {
    return this.request({
      request: { method: 'resources/templates/list', params },
      resultSchema: ListResourceTemplatesResultSchema,
      options,
    });
  }

  private async listPromptsInternal({
    params,
    options,
  }: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  } = {}): Promise<ListPromptsResult> {
    return this.request({
      request: { method: 'prompts/list', params },
      resultSchema: ListPromptsResultSchema,
      options,
    });
  }

  private async getPromptInternal({
    name,
    args,
    options,
  }: {
    name: string;
    args?: Record<string, unknown>;
    options?: RequestOptions;
  }): Promise<GetPromptResult> {
    return this.request({
      request: { method: 'prompts/get', params: { name, arguments: args } },
      resultSchema: GetPromptResultSchema,
      options,
    });
  }

  private async listSkillsInternal({
    params,
    options,
  }: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  } = {}): Promise<ListSkillsResult> {
    return this.request({
      request: { method: 'skills/list', params },
      resultSchema: ListSkillsResultSchema,
      options,
    });
  }

  private async getSkillInternal({
    uri,
    options,
  }: {
    uri: string;
    options?: RequestOptions;
  }): Promise<GetSkillResult> {
    return this.request({
      request: { method: 'skills/get', params: { uri } },
      resultSchema: GetSkillResultSchema,
      options,
    });
  }

  private async completeInternal({
    options,
    ...params
  }: CompleteRequestParams & {
    options?: RequestOptions;
  }): Promise<CompleteResult> {
    return this.request({
      request: { method: 'completion/complete', params },
      resultSchema: CompleteResultSchema,
      options,
    });
  }

  private async notification(
    notification: Notification,
    options?: { signal?: AbortSignal },
  ): Promise<void> {
    const jsonrpcNotification: JSONRPCNotification = {
      ...notification,
      jsonrpc: '2.0',
    };
    await waitForAbort(
      this.send(
        jsonrpcNotification,
        options?.signal == null ? undefined : { signal: options.signal },
      ),
      options?.signal,
    );
  }

  private pruneCancelledRequestIds(now: number): void {
    const cutoff = now - CANCELLED_REQUEST_TTL_MS;
    for (const [id, cancelledAt] of this.cancelledRequestIds) {
      if (cancelledAt > cutoff) {
        break;
      }
      this.cancelledRequestIds.delete(id);
    }
  }

  private recordCancelledRequestId(requestId: number): void {
    if (this.transport.dropsAbortedResponses) {
      return;
    }

    const now = Date.now();
    this.pruneCancelledRequestIds(now);
    while (this.cancelledRequestIds.size >= MAX_CANCELLED_REQUEST_IDS) {
      const oldestId = this.cancelledRequestIds.keys().next().value;
      if (oldestId === undefined) {
        break;
      }
      this.cancelledRequestIds.delete(oldestId);
    }
    this.cancelledRequestIds.set(requestId, now);
  }

  private consumeCancelledRequestId(requestId: number): boolean {
    this.pruneCancelledRequestIds(Date.now());
    return this.cancelledRequestIds.delete(requestId);
  }

  private sendCancellationNotification(
    requestId: number,
    reason?: string,
  ): void {
    if (!this.transport.sendsCancellationNotification || this.isClosed) {
      return;
    }

    void this.notification({
      method: 'notifications/cancelled',
      params: {
        requestId,
        ...(reason !== undefined ? { reason } : {}),
      },
    }).catch(() => {});
  }

  /**
   * Returns a set of AI SDK tools from the MCP server.
   * This fetches tool definitions and wraps them with execute functions.
   * @returns A record of tool names to their implementations
   */
  async tools<TOOL_SCHEMAS extends ToolSchemas = 'automatic'>({
    schemas = 'automatic',
  }: {
    schemas?: TOOL_SCHEMAS;
  } = {}): Promise<McpToolSet<TOOL_SCHEMAS>> {
    let definitions = await this.listTools();
    const tools = [...definitions.tools];
    const requestedCursors = new Set<string>();
    let pageCount = 1;

    while (definitions.nextCursor != null) {
      const cursor = definitions.nextCursor;

      // A server that hands back a cursor it already received never makes
      // progress, so reject it instead of requesting the same page again.
      if (requestedCursors.has(cursor)) {
        throw new MCPClientError({
          message: 'Repeated MCP tools pagination cursor',
        });
      }

      if (pageCount >= MAX_AUTOMATIC_TOOL_PAGES) {
        throw new MCPClientError({
          message:
            `MCP tools pagination exceeded ${MAX_AUTOMATIC_TOOL_PAGES} pages. ` +
            'Paginate manually with listTools({ params: { cursor } }) and toolsFromDefinitions().',
        });
      }

      requestedCursors.add(cursor);
      pageCount++;

      definitions = await this.listTools({
        params: { cursor },
      });
      tools.push(...definitions.tools);
    }

    return this.toolsFromDefinitions({ ...definitions, tools }, {
      schemas,
    } as { schemas?: TOOL_SCHEMAS });
  }

  /**
   * Creates AI SDK tools from tool definitions without fetching from the server.
   */
  toolsFromDefinitions<TOOL_SCHEMAS extends ToolSchemas = 'automatic'>(
    definitions: ListToolsResult,
    { schemas = 'automatic' }: { schemas?: TOOL_SCHEMAS } = {},
  ): McpToolSet<TOOL_SCHEMAS> {
    definitions = this.prepareToolDefinitions(definitions);
    const tools: Record<string, Tool & { _meta?: ToolMeta }> =
      Object.create(null);

    for (const definition of definitions.tools) {
      const { name } = definition;
      if (
        schemas !== 'automatic' &&
        !Object.prototype.hasOwnProperty.call(schemas, name)
      ) {
        continue;
      }

      const self = this;
      const outputSchema =
        schemas !== 'automatic' ? schemas[name]?.outputSchema : undefined;
      const toolDefinition = createMCPToolDefinition(
        definition,
        this.clientInfo.name,
      );

      const repeatable = isRepeatableTool(definition.annotations);

      const execute = async (
        args: any,
        options?: ToolExecutionOptions<{}>,
      ): Promise<unknown> => {
        options?.abortSignal?.throwIfAborted();
        const result = await self.callToolInternal({
          name,
          args,
          options: { signal: options?.abortSignal },
          repeatable,
        });

        if (result.isError) {
          return result;
        }

        if (outputSchema != null) {
          return self.extractStructuredContent(result, outputSchema, name);
        }

        return result;
      };

      const toolWithExecute =
        schemas === 'automatic'
          ? dynamicTool({
              ...toolDefinition,
              execute,
            })
          : tool({
              ...toolDefinition,
              inputSchema: schemas[name].inputSchema,
              ...(outputSchema != null ? { outputSchema } : {}),
              execute,
            });

      tools[name] = toolWithExecute;
    }

    return tools as McpToolSet<TOOL_SCHEMAS>;
  }

  /**
   * Extracts and validates structuredContent from a tool result.
   */
  private async extractStructuredContent(
    result: CallToolResult,
    outputSchema: FlexibleSchema<unknown>,
    toolName: string,
  ): Promise<unknown> {
    if ('structuredContent' in result && result.structuredContent != null) {
      const validationResult = await safeValidateTypes({
        value: result.structuredContent,
        schema: asSchema(outputSchema),
      });

      if (!validationResult.success) {
        throw new MCPClientError({
          message: `Tool "${toolName}" returned structuredContent that does not match the expected outputSchema`,
          cause: validationResult.error,
        });
      }

      return validationResult.value;
    }

    // Fallback
    if ('content' in result && Array.isArray(result.content)) {
      const textContent = result.content.find(
        (content: { type: string; [key: string]: unknown }) =>
          content.type === 'text',
      );
      if (textContent && 'text' in textContent) {
        const parseResult = await safeParseJSON({
          text: textContent.text,
          schema: outputSchema,
        });

        if (!parseResult.success) {
          throw new MCPClientError({
            message: `Tool "${toolName}" returned content that does not match the expected outputSchema`,
            cause: parseResult.error,
          });
        }

        return parseResult.value;
      }
    }

    throw new MCPClientError({
      message: `Tool "${toolName}" did not return structuredContent or parseable text content`,
    });
  }

  listResources({
    params,
    options,
  }: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  } = {}): Promise<ListResourcesResult> {
    return this.listResourcesInternal({ params, options });
  }

  readResource({
    uri,
    options,
  }: {
    uri: string;
    options?: RequestOptions;
  }): Promise<ReadResourceResult> {
    return this.readResourceInternal({ uri, options });
  }

  listResourceTemplates({
    params,
    options,
  }: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  } = {}): Promise<ListResourceTemplatesResult> {
    return this.listResourceTemplatesInternal({ params, options });
  }

  listPrompts({
    params,
    options,
  }: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  } = {}): Promise<ListPromptsResult> {
    return this.listPromptsInternal({ params, options });
  }

  getPrompt({
    name,
    arguments: args,
    options,
  }: {
    name: string;
    arguments?: Record<string, unknown>;
    options?: RequestOptions;
  }): Promise<GetPromptResult> {
    return this.getPromptInternal({ name, args, options });
  }

  listSkills({
    params,
    options,
  }: {
    params?: PaginatedRequest['params'];
    options?: RequestOptions;
  } = {}): Promise<ListSkillsResult> {
    return this.listSkillsInternal({ params, options });
  }

  getSkill({
    uri,
    options,
  }: {
    uri: string;
    options?: RequestOptions;
  }): Promise<GetSkillResult> {
    return this.getSkillInternal({ uri, options });
  }

  /** @deprecated Use `listPrompts` instead. */
  experimental_listPrompts(
    options?: Parameters<MCPClient['listPrompts']>[0],
  ): Promise<ListPromptsResult> {
    return this.listPrompts(options);
  }

  /** @deprecated Use `getPrompt` instead. */
  experimental_getPrompt(
    args: Parameters<MCPClient['getPrompt']>[0],
  ): Promise<GetPromptResult> {
    return this.getPrompt(args);
  }

  complete(
    args: CompleteRequestParams & {
      options?: RequestOptions;
    },
  ): Promise<CompleteResult> {
    return this.completeInternal(args);
  }

  onElicitationRequest(
    schema: typeof ElicitationRequestSchema,
    handler: (
      request: ElicitationRequest,
    ) => Promise<ElicitResult> | ElicitResult,
  ): void {
    if (schema !== ElicitationRequestSchema) {
      throw new MCPClientError({
        message:
          'Unsupported request schema. Only ElicitationRequestSchema is supported.',
      });
    }

    this.elicitationRequestHandler = handler;
  }

  onNotification(
    handler: (notification: JSONRPCNotification) => void | Promise<void>,
  ): () => void {
    this.notificationHandlers.add(handler);
    return () => {
      this.notificationHandlers.delete(handler);
    };
  }

  subscribe({
    notifications,
    onNotification,
    options,
  }: {
    notifications: SubscriptionFilter;
    onNotification: (
      notification: MCPSubscriptionNotification,
    ) => void | Promise<void>;
    options?: RequestOptions;
  }): Promise<MCPSubscription> {
    return new Promise((resolve, reject) => {
      if (this.isClosed) {
        return reject(
          new MCPClientError({
            message: 'Attempted to send a request from a closed client',
          }),
        );
      }

      this.assertCapability('subscriptions/listen');

      const externalSignal = options?.signal;
      if (externalSignal?.aborted) {
        return reject(
          new MCPClientError({
            message: 'Request was aborted',
            cause: externalSignal.reason,
          }),
        );
      }

      const ackTimeout =
        options == null ? undefined : getEffectiveTimeout(options);
      if (ackTimeout != null && ackTimeout <= 0) {
        return reject(
          new MCPClientError({
            message: `Request timed out after ${ackTimeout}ms`,
          }),
        );
      }

      const parsedNotifications = SubscriptionFilterSchema.parse(notifications);
      const subscriptionId = this.requestMessageId++;
      const subscriptionController = new AbortController();
      let ackTimeoutId: ReturnType<typeof setTimeout> | undefined;
      let terminated = false;
      let closePromise: Promise<void> | undefined;

      let resolveClosed!: (result: MCPSubscriptionCloseResult) => void;
      const closed = new Promise<MCPSubscriptionCloseResult>(res => {
        resolveClosed = res;
      });

      const clearAckTimer = () => {
        if (ackTimeoutId != null) {
          clearTimeout(ackTimeoutId);
          ackTimeoutId = undefined;
        }
      };

      const cleanup = () => {
        clearAckTimer();
        this.subscriptions.delete(subscriptionId);
        this.responseHandlers.delete(subscriptionId);
        this.closeController.signal.removeEventListener('abort', onClientClose);
        externalSignal?.removeEventListener('abort', onExternalAbort);
      };

      const terminateWithError = (error: unknown) => {
        if (terminated) {
          return;
        }
        terminated = true;
        const wasAcknowledged = subscriptionEntry.acknowledged;
        cleanup();
        if (!subscriptionController.signal.aborted) {
          subscriptionController.abort(error);
        }
        resolveClosed({ graceful: false, error });
        if (!wasAcknowledged) {
          reject(error);
        }
      };

      const terminateCancelled = (reason?: string) => {
        if (terminated) {
          return;
        }
        terminated = true;
        const wasAcknowledged = subscriptionEntry.acknowledged;
        this.recordCancelledRequestId(subscriptionId);
        cleanup();
        const cancelError = new MCPClientError({
          message:
            reason != null && reason.length > 0
              ? `Subscription was cancelled by server: ${reason}`
              : 'Subscription was cancelled by server',
        });
        if (!subscriptionController.signal.aborted) {
          subscriptionController.abort(cancelError);
        }
        resolveClosed({
          graceful: false,
          ...(reason !== undefined ? { reason } : {}),
        });
        if (!wasAcknowledged) {
          reject(cancelError);
        }
      };

      const closeSubscription = (
        reason = 'Subscription closed by client',
      ): Promise<void> => {
        if (closePromise != null) {
          return closePromise;
        }
        if (terminated) {
          if (!subscriptionController.signal.aborted) {
            subscriptionController.abort(new Error(reason));
          }
          return Promise.resolve();
        }
        terminated = true;
        this.recordCancelledRequestId(subscriptionId);
        cleanup();
        if (!subscriptionController.signal.aborted) {
          subscriptionController.abort(new Error(reason));
        }
        resolveClosed({ graceful: false, reason });
        closePromise =
          this.transport.sendsCancellationNotification && !this.isClosed
            ? this.notification({
                method: 'notifications/cancelled',
                params: {
                  requestId: subscriptionId,
                  reason,
                },
              }).catch(() => {})
            : Promise.resolve();
        return closePromise;
      };

      const onClientClose = () => {
        terminateWithError(
          this.closeController.signal.reason ??
            new MCPClientError({ message: 'Connection closed' }),
        );
      };

      const onExternalAbort = () => {
        if (terminated) {
          return;
        }
        if (!subscriptionEntry.acknowledged) {
          terminated = true;
          const abortError = new MCPClientError({
            message: 'Request was aborted',
            cause: externalSignal?.reason,
          });
          this.recordCancelledRequestId(subscriptionId);
          cleanup();
          if (!subscriptionController.signal.aborted) {
            subscriptionController.abort(abortError);
          }
          this.sendCancellationNotification(
            subscriptionId,
            getCancellationReason(externalSignal?.reason),
          );
          resolveClosed({ graceful: false, error: abortError });
          reject(abortError);
          return;
        }

        void closeSubscription(
          getCancellationReason(externalSignal?.reason) ??
            'Subscription closed by client',
        );
      };

      const subscriptionEntry = {
        acknowledged: false,
        onNotification,
        onAcknowledged: (acknowledgedNotifications: SubscriptionFilter) => {
          if (terminated || subscriptionEntry.acknowledged) {
            return;
          }
          subscriptionEntry.acknowledged = true;
          clearAckTimer();
          resolve({
            id: subscriptionId,
            notifications: acknowledgedNotifications,
            closed,
            close: () => closeSubscription(),
          });
        },
        onCancelled: (reason?: string) => {
          terminateCancelled(reason);
        },
        onError: (error: unknown) => {
          terminateWithError(error);
        },
      };

      this.subscriptions.set(subscriptionId, subscriptionEntry);

      this.responseHandlers.set(subscriptionId, response => {
        if (terminated) {
          return;
        }

        if (response instanceof Error) {
          terminateWithError(response);
          return;
        }

        if (!subscriptionEntry.acknowledged) {
          terminateWithError(
            new MCPClientError({
              message:
                'Server closed subscription before sending acknowledgment',
            }),
          );
          return;
        }

        const parsedResult = SubscriptionsListenResultSchema.safeParse(
          response.result,
        );
        if (!parsedResult.success) {
          terminateWithError(
            new MCPClientError({
              message: 'Failed to parse server response',
              cause: parsedResult.error,
            }),
          );
          return;
        }

        terminated = true;
        cleanup();
        if (!subscriptionController.signal.aborted) {
          subscriptionController.abort();
        }
        resolveClosed({ graceful: true });
      });

      this.closeController.signal.addEventListener('abort', onClientClose, {
        once: true,
      });
      externalSignal?.addEventListener('abort', onExternalAbort, {
        once: true,
      });

      if (ackTimeout != null) {
        ackTimeoutId = setTimeout(() => {
          if (terminated || subscriptionEntry.acknowledged) {
            return;
          }
          terminated = true;
          const timeoutError = new MCPClientError({
            message: `Request timed out after ${ackTimeout}ms`,
          });
          this.recordCancelledRequestId(subscriptionId);
          cleanup();
          if (!subscriptionController.signal.aborted) {
            subscriptionController.abort(timeoutError);
          }
          this.sendCancellationNotification(
            subscriptionId,
            timeoutError.message,
          );
          resolveClosed({ graceful: false, error: timeoutError });
          reject(timeoutError);
        }, ackTimeout);
      }

      const jsonrpcRequest: JSONRPCRequest = {
        jsonrpc: '2.0',
        id: subscriptionId,
        method: 'subscriptions/listen',
        params: {
          notifications: parsedNotifications,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': this.protocolVersion,
            'io.modelcontextprotocol/clientCapabilities':
              this.clientCapabilities,
            'io.modelcontextprotocol/clientInfo': this.clientInfo,
          },
        },
      };

      this.send(jsonrpcRequest, {
        signal: subscriptionController.signal,
      }).catch(error => {
        terminateWithError(error);
      });
    });
  }

  private handleSubscriptionChangeNotification(
    notification: MCPSubscriptionNotification,
  ): void {
    const subscriptionId = parseNumericId(
      notification.params?._meta?.['io.modelcontextprotocol/subscriptionId'],
    );
    if (subscriptionId === undefined) {
      return;
    }

    const subscription = this.subscriptions.get(subscriptionId);
    if (subscription == null) {
      return;
    }

    if (!subscription.acknowledged) {
      this.onError(
        new MCPClientError({
          message: `Received ${notification.method} before acknowledgment for subscription ${subscriptionId}`,
        }),
      );
      return;
    }

    try {
      void Promise.resolve(subscription.onNotification(notification)).catch(
        error => {
          this.onError(error);
        },
      );
    } catch (error) {
      this.onError(error);
    }
  }

  private onNotificationMessage(notification: JSONRPCNotification): void {
    switch (notification.method) {
      case 'notifications/progress': {
        const parsed = ProgressNotificationParamsSchema.safeParse(
          notification.params,
        );
        if (parsed.success) {
          const entry = this.progressHandlers.get(parsed.data.progressToken);
          if (entry != null) {
            entry.resetTimeout?.();
            try {
              void Promise.resolve(entry.onProgress(parsed.data)).catch(
                error => {
                  this.onError(error);
                },
              );
            } catch (error) {
              this.onError(error);
            }
          }
        }
        break;
      }

      case 'notifications/cancelled': {
        const parsed = CancelledNotificationParamsSchema.safeParse(
          notification.params,
        );
        if (parsed.success) {
          const requestId = parseNumericId(parsed.data.requestId);
          if (requestId !== undefined) {
            this.subscriptions.get(requestId)?.onCancelled(parsed.data.reason);
          }
        }
        break;
      }

      case 'notifications/subscriptions/acknowledged': {
        const parsed =
          SubscriptionsAcknowledgedNotificationParamsSchema.safeParse(
            notification.params,
          );
        if (parsed.success) {
          const subscriptionId = parseNumericId(
            parsed.data._meta?.['io.modelcontextprotocol/subscriptionId'],
          );
          if (subscriptionId !== undefined) {
            const subscription = this.subscriptions.get(subscriptionId);
            if (subscription != null) {
              if (subscription.acknowledged) {
                this.onError(
                  new MCPClientError({
                    message: `Received duplicate acknowledgment for subscription ${subscriptionId}`,
                  }),
                );
              } else {
                subscription.onAcknowledged(parsed.data.notifications);
              }
            }
          }
        }
        break;
      }

      case 'notifications/tools/list_changed': {
        const parsed = ToolListChangedNotificationSchema.safeParse({
          method: notification.method,
          params: notification.params,
        });
        if (parsed.success) {
          this.handleSubscriptionChangeNotification(parsed.data);
        }
        break;
      }

      case 'notifications/prompts/list_changed': {
        const parsed = PromptListChangedNotificationSchema.safeParse({
          method: notification.method,
          params: notification.params,
        });
        if (parsed.success) {
          this.handleSubscriptionChangeNotification(parsed.data);
        }
        break;
      }

      case 'notifications/resources/list_changed': {
        const parsed = ResourceListChangedNotificationSchema.safeParse({
          method: notification.method,
          params: notification.params,
        });
        if (parsed.success) {
          this.handleSubscriptionChangeNotification(parsed.data);
        }
        break;
      }

      case 'notifications/resources/updated': {
        const parsed = ResourceUpdatedNotificationSchema.safeParse({
          method: notification.method,
          params: notification.params,
        });
        if (parsed.success) {
          this.handleSubscriptionChangeNotification(parsed.data);
        }
        break;
      }
    }

    this.dispatchNotification(notification);
  }

  private dispatchNotification(notification: JSONRPCNotification): void {
    for (const handler of [...this.notificationHandlers]) {
      try {
        void Promise.resolve(handler(notification)).catch(error => {
          this.onError(error);
        });
      } catch (error) {
        this.onError(error);
      }
    }
  }

  private async onRequestMessage(request: JSONRPCRequest): Promise<void> {
    try {
      if (request.method === 'ping') {
        await this.transport.send({
          jsonrpc: '2.0',
          id: request.id,
          result: {},
        });
        return;
      }

      if (request.method !== 'elicitation/create') {
        await this.transport.send({
          jsonrpc: '2.0',
          id: request.id,
          error: {
            code: -32601,
            message: `Unsupported request method: ${request.method}`,
          },
        });
        return;
      }

      if (!this.elicitationRequestHandler) {
        await this.transport.send({
          jsonrpc: '2.0',
          id: request.id,
          error: {
            code: -32601,
            message: 'No elicitation handler registered on client',
          },
        });
        return;
      }

      const parsedRequest = ElicitationRequestSchema.safeParse({
        method: request.method,
        params: request.params,
      });

      if (!parsedRequest.success) {
        await this.transport.send({
          jsonrpc: '2.0',
          id: request.id,
          error: {
            code: -32602,
            message: `Invalid elicitation request: ${parsedRequest.error.message}`,
            data: parsedRequest.error.issues,
          },
        });
        return;
      }

      try {
        const result = await this.elicitationRequestHandler(parsedRequest.data);
        const validatedResult = ElicitResultSchema.parse(result);

        await this.transport.send({
          jsonrpc: '2.0',
          id: request.id,
          result: validatedResult,
        });
      } catch (error) {
        await this.transport.send({
          jsonrpc: '2.0',
          id: request.id,
          error: {
            code: -32603,
            message:
              error instanceof Error
                ? error.message
                : 'Failed to handle elicitation request',
          },
        });
        this.onError(error);
      }
    } catch (error) {
      this.onError(error);
    }
  }

  private onClose(): void {
    if (this.isClosed) return;

    this.isClosed = true;
    const error = new MCPClientError({
      message: 'Connection closed',
    });

    this.closeController.abort(error);

    for (const handler of this.responseHandlers.values()) {
      handler(error);
    }

    this.responseHandlers.clear();
    this.progressHandlers.clear();
    this.cancelledRequestIds.clear();

    for (const subscription of [...this.subscriptions.values()]) {
      subscription.onError(error);
    }
    this.subscriptions.clear();
  }

  private onError(error: unknown): void {
    if (this.onUncaughtError) {
      this.onUncaughtError(error);
    }
  }

  private onResponse(response: JSONRPCResponse | JSONRPCError): void {
    if (response.id == null) {
      this.onError(
        new MCPClientError({
          message: `Protocol error: Received a response without a message ID: ${JSON.stringify(
            response,
          )}`,
        }),
      );
      return;
    }

    const messageId = Number(response.id);
    const handler = this.responseHandlers.get(messageId);

    if (handler === undefined) {
      if (this.consumeCancelledRequestId(messageId)) {
        return;
      }

      throw new MCPClientError({
        message: `Protocol error: Received a response for an unknown message ID: ${JSON.stringify(
          response,
        )}`,
      });
    }

    this.responseHandlers.delete(messageId);

    handler(
      'result' in response
        ? response
        : new MCPClientError({
            message: response.error.message,
            code: response.error.code,
            data: response.error.data,
            cause: response.error,
          }),
    );
  }
}
