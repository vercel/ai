import { describe, expect, test } from 'vitest';
import { type ClaudeCodeMcpCatalog, getMcpToolSpecs } from './claude-code-mcp';

const server: ClaudeCodeMcpCatalog['servers'][number] = {
  name: 'docs',
  tools: [
    {
      name: 'search',
      description: 'Search docs.',
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string' } },
      },
    },
  ],
};

describe('getMcpToolSpecs', () => {
  test('omits deferLoading when not specified', () => {
    expect(getMcpToolSpecs({ server })).toEqual([
      {
        name: 'search',
        description: 'Search docs.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
        },
      },
    ]);
  });

  test('propagates deferLoading when set to true', () => {
    expect(getMcpToolSpecs({ server, deferLoading: true })).toEqual([
      {
        name: 'search',
        description: 'Search docs.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
        },
        deferLoading: true,
      },
    ]);
  });

  test('propagates deferLoading when set to false', () => {
    expect(getMcpToolSpecs({ server, deferLoading: false })).toEqual([
      {
        name: 'search',
        description: 'Search docs.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
        },
        deferLoading: false,
      },
    ]);
  });
});
