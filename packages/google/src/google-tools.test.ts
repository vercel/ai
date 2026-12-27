import { safeValidateTypes } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { googleTools } from './google-tools';

describe('googleTools input schemas', () => {
  it('preserves google_search queries and extra fields', async () => {
    const tool = googleTools.googleSearch({});
    const result = await safeValidateTypes({
      value: { queries: ['zod npm latest'], extra: 'kept' },
      schema: tool.inputSchema,
    });

    expect(result).toEqual({
      success: true,
      value: { queries: ['zod npm latest'], extra: 'kept' },
      rawValue: { queries: ['zod npm latest'], extra: 'kept' },
    });
  });

  it('preserves url_context urls', async () => {
    const tool = googleTools.urlContext({});
    const result = await safeValidateTypes({
      value: { urls: ['https://example.com'] },
      schema: tool.inputSchema,
    });

    expect(result).toEqual({
      success: true,
      value: { urls: ['https://example.com'] },
      rawValue: { urls: ['https://example.com'] },
    });
  });

  it('preserves google_maps queries', async () => {
    const tool = googleTools.googleMaps({});
    const result = await safeValidateTypes({
      value: { queries: ['coffee near me'] },
      schema: tool.inputSchema,
    });

    expect(result).toEqual({
      success: true,
      value: { queries: ['coffee near me'] },
      rawValue: { queries: ['coffee near me'] },
    });
  });

  it('preserves file_search and mcp_server arguments', async () => {
    const fileSearchTool = googleTools.fileSearch({
      fileSearchStoreNames: ['fileSearchStores/store-1'],
    });
    const mcpTool = googleTools.mcpServer({
      name: 'tickets',
      url: 'https://mcp.example.com',
    });

    const fileResult = await safeValidateTypes({
      value: { query: 'quarterly report' },
      schema: fileSearchTool.inputSchema,
    });
    const mcpResult = await safeValidateTypes({
      value: { ticketId: 'T-123' },
      schema: mcpTool.inputSchema,
    });

    expect(fileResult).toEqual({
      success: true,
      value: { query: 'quarterly report' },
      rawValue: { query: 'quarterly report' },
    });
    expect(mcpResult).toEqual({
      success: true,
      value: { ticketId: 'T-123' },
      rawValue: { ticketId: 'T-123' },
    });
  });
});
