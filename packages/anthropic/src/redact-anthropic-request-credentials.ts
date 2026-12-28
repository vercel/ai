import { isRecord, withTelemetryRedaction } from '@ai-sdk/provider-utils';

const REDACTED = '[redacted]';

/**
 * Anthropic Messages and Message Batches request bodies can carry MCP server
 * credentials in `mcp_servers[].authorization_token` (or nested under
 * `requests[].params.mcp_servers[].authorization_token` for batches). The
 * credentials must reach Anthropic and stay on application-facing errors, but
 * telemetry-only copies must not expose them.
 */
export function withAnthropicRequestTelemetryRedaction<T>(value: T): T {
  if (!isRecord(value)) return value;

  const body = value as Record<string, unknown>;
  if (
    !hasMcpServerAuthorizationToken(body.mcp_servers) &&
    !hasBatchRequestMcpToken(body.requests)
  ) {
    return value;
  }

  return withTelemetryRedaction(body, redacted => ({
    ...redacted,
    ...(hasMcpServerAuthorizationToken(redacted.mcp_servers) && {
      mcp_servers: redactMcpServers(redacted.mcp_servers),
    }),
    ...(Array.isArray(redacted.requests) &&
      hasBatchRequestMcpToken(redacted.requests) && {
        requests: redacted.requests.map(redactBatchRequest),
      }),
  })) as T;
}

/** Message Batches nest per-request Messages params under `requests[].params`. */
function redactBatchRequest(request: unknown): unknown {
  if (!isRecord(request) || !isRecord(request.params)) return request;

  const params = request.params;
  if (!hasMcpServerAuthorizationToken(params.mcp_servers)) return request;

  return {
    ...request,
    params: {
      ...params,
      mcp_servers: redactMcpServers(params.mcp_servers),
    },
  };
}

function redactMcpServers(mcpServers: unknown): unknown {
  if (!Array.isArray(mcpServers)) return mcpServers;

  return mcpServers.map(server =>
    isRecord(server) && server.authorization_token != null
      ? { ...server, authorization_token: REDACTED }
      : server,
  );
}

function hasMcpServerAuthorizationToken(mcpServers: unknown): boolean {
  return (
    Array.isArray(mcpServers) &&
    mcpServers.some(
      server => isRecord(server) && server.authorization_token != null,
    )
  );
}

function hasBatchRequestMcpToken(requests: unknown): boolean {
  return (
    Array.isArray(requests) &&
    requests.some(
      request =>
        isRecord(request) &&
        isRecord(request.params) &&
        hasMcpServerAuthorizationToken(request.params.mcp_servers),
    )
  );
}
