import { isRecord, withTelemetryRedaction } from '@ai-sdk/provider-utils';

const REDACTED = '[redacted]';

/**
 * Gateway request bodies can carry request-scoped credentials in
 * `providerOptions`, including `providerOptions.gateway.byok` and
 * `providerOptions.anthropic.mcpServers[].authorizationToken`. The credentials
 * must reach the Gateway and stay on application-facing errors, but
 * telemetry-only copies must not expose them.
 */
export function withGatewayRequestTelemetryRedaction<T>(value: T): T {
  if (!isRecord(value)) return value;

  const body = value as Record<string, unknown>;
  if (
    !hasSensitiveProviderOptions(body.providerOptions) &&
    !hasRequestSensitiveProviderOptions(body.requests)
  ) {
    return value;
  }

  return withTelemetryRedaction(body, redacted => ({
    ...redacted,
    ...(hasSensitiveProviderOptions(redacted.providerOptions) && {
      providerOptions: redactProviderOptions(redacted.providerOptions),
    }),
    ...(Array.isArray(redacted.requests) && {
      requests: redacted.requests.map(redactRequestProviderOptions),
    }),
  })) as T;
}

/** Batch bodies nest the same provider options in every request's options. */
function redactRequestProviderOptions(request: unknown): unknown {
  if (!isRecord(request) || !isRecord(request.options)) return request;

  const options = request.options;
  if (!hasSensitiveProviderOptions(options.providerOptions)) return request;

  return {
    ...request,
    options: {
      ...options,
      providerOptions: redactProviderOptions(options.providerOptions),
    },
  };
}

function redactProviderOptions(value: unknown): unknown {
  if (!isRecord(value)) return value;

  const gateway = value.gateway;
  const anthropic = value.anthropic;

  return {
    ...value,
    ...(isRecord(gateway) &&
      gateway.byok !== undefined && {
        gateway: { ...gateway, byok: redactByok(gateway.byok) },
      }),
    ...(isRecord(anthropic) &&
      hasAnthropicMcpTokenInServers(anthropic.mcpServers) && {
        anthropic: {
          ...anthropic,
          mcpServers: redactAnthropicMcpServers(anthropic.mcpServers),
        },
      }),
  };
}

function redactAnthropicMcpServers(mcpServers: unknown): unknown {
  if (!Array.isArray(mcpServers)) return mcpServers;

  return mcpServers.map(server =>
    isRecord(server) && server.authorizationToken != null
      ? { ...server, authorizationToken: REDACTED }
      : server,
  );
}

/** Keep provider names and credential shapes; replace every BYOK value. */
function redactByok(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactByok);

  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, redactByok(entry)]),
    );
  }

  return REDACTED;
}

function hasByok(providerOptions: unknown): boolean {
  return (
    isRecord(providerOptions) &&
    isRecord(providerOptions.gateway) &&
    providerOptions.gateway.byok !== undefined
  );
}

function hasAnthropicMcpTokenInServers(mcpServers: unknown): boolean {
  return (
    Array.isArray(mcpServers) &&
    mcpServers.some(
      server => isRecord(server) && server.authorizationToken != null,
    )
  );
}

function hasAnthropicMcpToken(providerOptions: unknown): boolean {
  return (
    isRecord(providerOptions) &&
    isRecord(providerOptions.anthropic) &&
    hasAnthropicMcpTokenInServers(providerOptions.anthropic.mcpServers)
  );
}

function hasSensitiveProviderOptions(providerOptions: unknown): boolean {
  return hasByok(providerOptions) || hasAnthropicMcpToken(providerOptions);
}

function hasRequestSensitiveProviderOptions(requests: unknown): boolean {
  return (
    Array.isArray(requests) &&
    requests.some(request => {
      if (!isRecord(request) || !isRecord(request.options)) return false;
      return hasSensitiveProviderOptions(request.options.providerOptions);
    })
  );
}
