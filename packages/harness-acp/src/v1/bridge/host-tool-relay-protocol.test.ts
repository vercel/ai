import { describe, expect, it } from 'vitest';
import {
  hostToolCatalogSchema,
  hostToolRelayCatalogNextRequestSchema,
  hostToolRelayCatalogNextResponseSchema,
  hostToolRelayCatalogSeenRequestSchema,
  hostToolRelayErrorResponseSchema,
  hostToolRelayInvokeRequestSchema,
  hostToolRelayInvokeResponseSchema,
} from './host-tool-relay-protocol';

describe('host tool relay protocol schemas', () => {
  it('validates tool catalogs and rejects non-object input schemas', () => {
    expect(
      hostToolCatalogSchema.safeParse([
        {
          name: 'weather',
          description: 'Get weather',
          inputSchema: { type: 'object', properties: {} },
          deferLoading: false,
        },
      ]),
    ).toMatchObject({ success: true });

    expect(
      hostToolCatalogSchema.safeParse([{ name: 'weather', inputSchema: [] }])
        .success,
    ).toBe(false);
    expect(
      hostToolCatalogSchema.safeParse([{ name: 'weather', inputSchema: null }])
        .success,
    ).toBe(false);
    expect(hostToolCatalogSchema.safeParse('not-an-array').success).toBe(false);
  });

  it('validates catalog poll and acknowledgment requests', () => {
    expect(
      hostToolRelayCatalogNextRequestSchema.safeParse({ afterRevision: 0 })
        .success,
    ).toBe(true);
    expect(
      hostToolRelayCatalogNextRequestSchema.safeParse({ afterRevision: -1 })
        .success,
    ).toBe(false);
    expect(
      hostToolRelayCatalogNextRequestSchema.safeParse({ afterRevision: 1.5 })
        .success,
    ).toBe(false);

    expect(
      hostToolRelayCatalogSeenRequestSchema.safeParse({ revision: 1 }).success,
    ).toBe(true);
    expect(
      hostToolRelayCatalogSeenRequestSchema.safeParse({ revision: 0 }).success,
    ).toBe(false);
  });

  it('validates catalog poll responses for closed and open states', () => {
    expect(
      hostToolRelayCatalogNextResponseSchema.safeParse({ closed: true })
        .success,
    ).toBe(true);
    expect(
      hostToolRelayCatalogNextResponseSchema.safeParse({
        closed: true,
        revision: 2,
      }).success,
    ).toBe(true);
    expect(
      hostToolRelayCatalogNextResponseSchema.safeParse({
        revision: 2,
        tools: [{ name: 'weather' }],
      }).success,
    ).toBe(true);
    expect(
      hostToolRelayCatalogNextResponseSchema.safeParse({
        revision: -1,
      }).success,
    ).toBe(false);
  });

  it('validates invocation requests and rejects non-object inputs', () => {
    expect(
      hostToolRelayInvokeRequestSchema.safeParse({
        requestId: 'req-1',
        toolName: 'weather',
        input: { city: 'Lima' },
        catalogRevision: 1,
      }).success,
    ).toBe(true);

    expect(
      hostToolRelayInvokeRequestSchema.safeParse({
        requestId: 'req-1',
        toolName: 'weather',
        input: ['Lima'],
        catalogRevision: 1,
      }).success,
    ).toBe(false);
    expect(
      hostToolRelayInvokeRequestSchema.safeParse({
        requestId: 'req-1',
        toolName: 'weather',
        input: {},
        catalogRevision: 1.2,
      }).success,
    ).toBe(false);
  });

  it('validates invocation responses across tool result output variants', () => {
    const validOutputs = [
      { type: 'text', value: 'ok' },
      { type: 'json', value: { nested: [1, true, null] } },
      { type: 'error-text', value: 'boom' },
      { type: 'error-json', value: { code: 500 } },
      { type: 'execution-denied', reason: 'user rejected' },
      {
        type: 'content',
        value: [
          { type: 'text', text: 'hello' },
          {
            type: 'file',
            mediaType: 'image/png',
            data: { type: 'data', data: 'aW1hZ2U=' },
          },
        ],
      },
    ];

    for (const output of validOutputs) {
      const parsed = hostToolRelayInvokeResponseSchema.safeParse({
        output: { raw: true },
        correlationToken: 'token-1',
        toolResult: {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'inspect',
          output,
        },
      });
      expect(parsed.success).toBe(true);
    }

    const parsedUrl = hostToolRelayInvokeResponseSchema.safeParse({
      output: null,
      correlationToken: 'token-2',
      toolResult: {
        type: 'tool-result',
        toolCallId: 'call-2',
        toolName: 'inspect',
        output: {
          type: 'content',
          value: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: { type: 'url', url: 'https://example.com/a.png' },
            },
          ],
        },
      },
    });
    expect(parsedUrl.success).toBe(true);
    if (
      parsedUrl.success &&
      parsedUrl.data.toolResult?.output.type === 'content' &&
      parsedUrl.data.toolResult.output.value[0]?.type === 'file' &&
      parsedUrl.data.toolResult.output.value[0].data.type === 'url'
    ) {
      expect(parsedUrl.data.toolResult.output.value[0].data.url).toBeInstanceOf(
        URL,
      );
    }

    expect(
      hostToolRelayInvokeResponseSchema.safeParse({
        output: {},
        correlationToken: 'token',
        toolResult: {
          type: 'tool-result',
          toolCallId: 'call',
          toolName: 'inspect',
          output: { type: 'unknown-kind' },
        },
      }).success,
    ).toBe(false);
  });

  it('validates error responses', () => {
    expect(
      hostToolRelayErrorResponseSchema.safeParse({ error: 'failed' }),
    ).toEqual({ success: true, data: { error: 'failed' } });
    expect(
      hostToolRelayErrorResponseSchema.safeParse({ error: 123 }).success,
    ).toBe(false);
  });
});
