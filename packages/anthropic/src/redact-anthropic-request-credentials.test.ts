import { redactTelemetryValue } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { withAnthropicRequestTelemetryRedaction } from './redact-anthropic-request-credentials';

describe('withAnthropicRequestTelemetryRedaction', () => {
  it('redacts mcp_servers authorization tokens in the telemetry view', () => {
    const body = {
      model: 'claude-sonnet-4-6',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
      mcp_servers: [
        {
          type: 'url',
          name: 'authed-mcp',
          url: 'https://mcp.example.com/sse',
          authorization_token: 'mcp-secret-token-1',
          tool_configuration: { enabled: true },
        },
        {
          type: 'url',
          name: 'public-mcp',
          url: 'https://public.example.com/sse',
          authorization_token: undefined,
        },
        {
          type: 'url',
          name: 'null-token-mcp',
          url: 'https://null.example.com/sse',
          authorization_token: null,
        },
      ],
    };

    const telemetryView = redactTelemetryValue(
      withAnthropicRequestTelemetryRedaction(body),
    );

    expect(telemetryView).toStrictEqual({
      model: 'claude-sonnet-4-6',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
      mcp_servers: [
        {
          type: 'url',
          name: 'authed-mcp',
          url: 'https://mcp.example.com/sse',
          authorization_token: '[redacted]',
          tool_configuration: { enabled: true },
        },
        {
          type: 'url',
          name: 'public-mcp',
          url: 'https://public.example.com/sse',
          authorization_token: undefined,
        },
        {
          type: 'url',
          name: 'null-token-mcp',
          url: 'https://null.example.com/sse',
          authorization_token: null,
        },
      ],
    });

    // The request sent to Anthropic keeps the real token unchanged.
    expect(body.mcp_servers[0].authorization_token).toBe('mcp-secret-token-1');
  });

  it('keeps the serialized request body unchanged', () => {
    const body = {
      model: 'claude-sonnet-4-6',
      mcp_servers: [
        {
          type: 'url',
          name: 'authed-mcp',
          url: 'https://mcp.example.com/sse',
          authorization_token: 'mcp-secret-token',
        },
      ],
    };

    expect(JSON.stringify(withAnthropicRequestTelemetryRedaction(body))).toBe(
      JSON.stringify(body),
    );
  });

  it('redacts mcp_servers authorization tokens nested in batch requests', () => {
    const body = {
      requests: [
        {
          custom_id: 'req-1',
          params: {
            model: 'claude-sonnet-4-6',
            messages: [
              { role: 'user', content: [{ type: 'text', text: 'hi' }] },
            ],
            mcp_servers: [
              {
                type: 'url',
                name: 'batch-mcp',
                url: 'https://mcp.example.com/sse',
                authorization_token: 'mcp-batch-secret',
              },
            ],
          },
        },
        {
          custom_id: 'req-2',
          params: {
            model: 'claude-sonnet-4-6',
            messages: [
              { role: 'user', content: [{ type: 'text', text: 'plain' }] },
            ],
          },
        },
      ],
    };

    const telemetryView = redactTelemetryValue(
      withAnthropicRequestTelemetryRedaction(body),
    );

    expect(telemetryView).toStrictEqual({
      requests: [
        {
          custom_id: 'req-1',
          params: {
            model: 'claude-sonnet-4-6',
            messages: [
              { role: 'user', content: [{ type: 'text', text: 'hi' }] },
            ],
            mcp_servers: [
              {
                type: 'url',
                name: 'batch-mcp',
                url: 'https://mcp.example.com/sse',
                authorization_token: '[redacted]',
              },
            ],
          },
        },
        {
          custom_id: 'req-2',
          params: {
            model: 'claude-sonnet-4-6',
            messages: [
              { role: 'user', content: [{ type: 'text', text: 'plain' }] },
            ],
          },
        },
      ],
    });
    expect(JSON.stringify(body)).toContain('mcp-batch-secret');
  });

  it('returns bodies without MCP authorization tokens unchanged', () => {
    const withoutMcp = { model: 'claude-sonnet-4-6', messages: [] };
    expect(withAnthropicRequestTelemetryRedaction(withoutMcp)).toBe(withoutMcp);

    const withoutToken = {
      model: 'claude-sonnet-4-6',
      mcp_servers: [
        {
          type: 'url',
          name: 'public-mcp',
          url: 'https://public.example.com/sse',
        },
      ],
    };
    expect(withAnthropicRequestTelemetryRedaction(withoutToken)).toBe(
      withoutToken,
    );

    const batchWithoutToken = {
      requests: [
        {
          custom_id: 'req-1',
          params: { model: 'claude-sonnet-4-6', messages: [] },
        },
      ],
    };
    expect(withAnthropicRequestTelemetryRedaction(batchWithoutToken)).toBe(
      batchWithoutToken,
    );

    expect(withAnthropicRequestTelemetryRedaction(undefined)).toBeUndefined();
  });
});
