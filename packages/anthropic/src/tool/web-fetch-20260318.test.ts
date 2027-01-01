import type { SharedV4Warning } from '@ai-sdk/provider';
import { createToolNameMapping, safeParseJSON } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { convertToAnthropicPrompt } from '../convert-to-anthropic-prompt';
import { webFetch_20260318 } from './web-fetch-20260318';

describe('webFetch_20260318', () => {
  it('preserves provider-emitted fields like use_cache alongside url when parsing input', async () => {
    const tool = webFetch_20260318();
    const result = await safeParseJSON({
      text: '{"url":"https://example.com/a.csv","use_cache":false}',
      schema: tool.inputSchema,
    });

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.value).toEqual({
      url: 'https://example.com/a.csv',
      use_cache: false,
    });
  });

  it('preserves arbitrary extra provider-emitted input keys verbatim', async () => {
    const tool = webFetch_20260318();
    const result = await safeParseJSON({
      text: '{"url":"https://example.com/a.csv","use_cache":false,"max_content_tokens":2048}',
      schema: tool.inputSchema,
    });

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.value).toEqual({
      url: 'https://example.com/a.csv',
      use_cache: false,
      max_content_tokens: 2048,
    });
  });

  it('rejects missing or non-string url', async () => {
    const tool = webFetch_20260318();

    const missingUrl = await safeParseJSON({
      text: '{"use_cache":false}',
      schema: tool.inputSchema,
    });
    expect(missingUrl.success).toBe(false);

    const nonStringUrl = await safeParseJSON({
      text: '{"url":123,"use_cache":false}',
      schema: tool.inputSchema,
    });
    expect(nonStringUrl.success).toBe(false);
  });

  it('replays parsed web_fetch input fields verbatim in convertToAnthropicPrompt', async () => {
    const tool = webFetch_20260318();
    const parseResult = await safeParseJSON({
      text: '{"url":"https://example.com/a.csv","use_cache":false}',
      schema: tool.inputSchema,
    });

    expect(parseResult.success).toBe(true);
    if (!parseResult.success) return;

    const warnings: SharedV4Warning[] = [];
    const toolNameMapping = createToolNameMapping({
      tools: [
        {
          type: 'provider',
          id: 'anthropic.web_fetch_20260318',
          name: 'web_fetch',
          args: {},
        },
      ],
      providerToolNames: {
        'anthropic.web_fetch_20260318': 'web_fetch',
      },
    });

    const result = await convertToAnthropicPrompt({
      prompt: [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'srvtoolu_01TestWebFetchUseCache',
              toolName: 'web_fetch',
              input: parseResult.value,
              providerExecuted: true,
            },
            {
              type: 'tool-result',
              toolCallId: 'srvtoolu_01TestWebFetchUseCache',
              toolName: 'web_fetch',
              output: {
                type: 'json',
                value: {
                  type: 'web_fetch_result',
                  url: 'https://example.com/a.csv',
                  retrievedAt: '2026-11-30T00:00:00.000Z',
                  content: {
                    type: 'document',
                    title: 'a.csv',
                    citations: { enabled: true },
                    source: {
                      type: 'text',
                      mediaType: 'text/plain',
                      data: 'col1,col2\n1,2\n',
                    },
                  },
                },
              },
            },
          ],
        },
      ],
      sendReasoning: false,
      warnings,
      toolNameMapping,
    });

    expect(warnings).toEqual([]);
    expect(result.prompt.messages[0]).toEqual({
      role: 'assistant',
      content: [
        {
          type: 'server_tool_use',
          id: 'srvtoolu_01TestWebFetchUseCache',
          name: 'web_fetch',
          input: {
            url: 'https://example.com/a.csv',
            use_cache: false,
          },
          cache_control: undefined,
        },
        {
          type: 'web_fetch_tool_result',
          tool_use_id: 'srvtoolu_01TestWebFetchUseCache',
          cache_control: undefined,
          content: {
            type: 'web_fetch_result',
            url: 'https://example.com/a.csv',
            retrieved_at: '2026-11-30T00:00:00.000Z',
            content: {
              type: 'document',
              title: 'a.csv',
              citations: { enabled: true },
              source: {
                type: 'text',
                media_type: 'text/plain',
                data: 'col1,col2\n1,2\n',
              },
            },
          },
        },
      ],
    });
  });
});
