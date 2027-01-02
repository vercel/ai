export { validateJSONRPCMessage } from './tool/json-rpc-message';
export type {
  JSONRPCError,
  JSONRPCMessage,
  JSONRPCNotification,
  JSONRPCRequest,
  JSONRPCResponse,
} from './tool/json-rpc-message';

// Stable exports
export { createMCPTools } from './tool/create-mcp-tools';
export {
  createMCPClient,
  type MCPClientConfig,
  type MCPClient,
} from './tool/mcp-client';
export {
  MCP_APP_MIME_TYPE,
  mcpAppClientCapabilities,
  readMCPAppResource,
  splitMCPAppTools,
  type MCPAppResource,
  type MCPAppResourceCSP,
  type MCPAppResourceMeta,
} from './tool/mcp-apps';
export {
  fingerprintMCPAppResource,
  detectMCPAppResourceDrift,
} from './tool/mcp-app-fingerprint';
export {
  MCP_SKILLS_EXTENSION_NAME,
  mcpSkillsClientCapabilities,
  readMCPSkillFile,
  type MCPSkillFile,
} from './tool/mcp-skills';
export {
  CancelledNotificationParamsSchema,
  CancelledNotificationSchema,
  ElicitationRequestSchema,
  ElicitResultSchema,
  ProgressNotificationParamsSchema,
  ProgressNotificationSchema,
  PromptListChangedNotificationSchema,
  ResourceListChangedNotificationSchema,
  ResourceUpdatedNotificationParamsSchema,
  ResourceUpdatedNotificationSchema,
  SubscriptionFilterSchema,
  SubscriptionsAcknowledgedNotificationParamsSchema,
  SubscriptionsAcknowledgedNotificationSchema,
  SubscriptionsListenResultSchema,
  ToolListChangedNotificationSchema,
} from './tool/types';
export type {
  CallToolResult,
  CancelledNotification,
  CancelledNotificationParams,
  CompleteRequestParams,
  CompleteResult,
  Configuration,
  ElicitationRequest,
  ElicitResult,
  GetSkillResult,
  InitializeResult,
  ListSkillsResult,
  ListToolsResult,
  MCPSubscription,
  MCPSubscriptionCloseResult,
  MCPSubscriptionNotification,
  MCPSkill,
  MCPSkillResource,
  McpProviderMetadata,
  McpToolAnnotations,
  NotificationMetaObject,
  NotificationParams,
  ProgressNotification,
  ProgressNotificationParams,
  ProgressToken,
  PromptListChangedNotification,
  ResourceListChangedNotification,
  ResourceUpdatedNotification,
  ResourceUpdatedNotificationParams,
  SubscriptionFilter,
  SubscriptionsAcknowledgedNotification,
  SubscriptionsAcknowledgedNotificationParams,
  SubscriptionsListenResult,
  ToolListChangedNotification,
  ClientCapabilities as MCPClientCapabilities,
} from './tool/types';
export { auth, UnauthorizedError } from './tool/oauth';
export {
  MCPClientOAuthError,
  AuthorizationServerMismatchError,
} from './error/oauth-error';
export { MCPClientError } from './error/mcp-client-error';
export {
  WebMCPTransport as Experimental_WebMCPTransport,
  type WebMCPModelContext as Experimental_WebMCPModelContext,
  type WebMCPTool as Experimental_WebMCPTool,
} from './tool/webmcp-transport';
export type { ManagedMCPClient as Experimental_ManagedMCPClient } from './tool/mcp-client';
export type {
  MCPEventOperations as Experimental_MCPEventOperations,
  MCPEventAdapter as Experimental_MCPEventAdapter,
  ManagedSubscribeInput as Experimental_ManagedSubscribeInput,
  ManagedSubscription as Experimental_ManagedSubscription,
  ManagedMCPEvents as Experimental_ManagedMCPEvents,
} from './tool/mcp-events-adapter';
export {
  createMCPEventWebhook as experimental_createMCPEventWebhook,
  type MCPEventWebhookOptions as Experimental_MCPEventWebhookOptions,
} from './tool/mcp-event-webhook';
export type {
  MCPEvent as Experimental_MCPEvent,
  MCPEventControl as Experimental_MCPEventControl,
  MCPEventDefinition as Experimental_MCPEventDefinition,
  MCPEventStore as Experimental_MCPEventStore,
  MCPEventSubscription as Experimental_MCPEventSubscription,
  MCPEventSubscriptionInfo as Experimental_MCPEventSubscriptionInfo,
  MCPEvents as Experimental_MCPEvents,
  MCPEventsConfig as Experimental_MCPEventsConfig,
  ListEventsResult as Experimental_ListEventsResult,
  SubscribeEventOptions as Experimental_SubscribeEventOptions,
  SubscribeEventResult as Experimental_SubscribeEventResult,
} from './tool/mcp-event-types';
export type {
  OAuthAuthorizationServerInformation,
  OAuthClientProvider,
} from './tool/oauth';
export type {
  OAuthClientInformation,
  OAuthClientMetadata,
  OAuthTokens,
} from './tool/oauth-types';
export type {
  MCPTransport,
  MCPTransportCloseOptions,
  MCPTransportSendOptions,
} from './tool/mcp-transport';

/**
 * @deprecated Use `createMCPClient` instead. Will be removed in a future version.
 */
export { createMCPClient as experimental_createMCPClient } from './tool/mcp-client';

/**
 * @deprecated Use `MCPClientConfig` instead. Will be removed in a future version.
 */
export type { MCPClientConfig as experimental_MCPClientConfig } from './tool/mcp-client';

/**
 * @deprecated Use `MCPClient` instead. Will be removed in a future version.
 */
export type { MCPClient as experimental_MCPClient } from './tool/mcp-client';

/**
 * @deprecated Use `MCPClientCapabilities` instead. Will be removed in a future version.
 */
export type { ClientCapabilities as experimental_MCPClientCapabilities } from './tool/types';
