import { describe, expect, test } from 'vitest';
import {
  getMcpToolSpecs,
  parseMcpToolName,
  type CodexMcpCatalog,
} from './codex-mcp';

describe('codex-mcp', () => {
  test('rejects colliding flattened mcp__<server>__<tool> names in getMcpToolSpecs', () => {
    const catalog: CodexMcpCatalog = {
      servers: [
        {
          name: 'a',
          tools: [
            {
              name: 'b__c',
              inputSchema: { type: 'object' },
            },
          ],
        },
        {
          name: 'a__b',
          tools: [
            {
              name: 'c',
              inputSchema: { type: 'object' },
            },
          ],
        },
      ],
    };

    expect(() => getMcpToolSpecs({ catalog })).toThrow(
      "Codex MCP tool name collision: 'mcp__a__b__c'",
    );
  });

  test('propagates deferLoading: true from mcpServers config and omits it when false or undefined', () => {
    const catalog: CodexMcpCatalog = {
      servers: [
        {
          name: 'deferred',
          tools: [
            {
              name: 'search',
              description: 'Search docs',
              inputSchema: { type: 'object' },
            },
          ],
        },
        {
          name: 'eagerFalse',
          tools: [
            {
              name: 'lookup',
              description: 'Lookup item',
              inputSchema: { type: 'object' },
            },
          ],
        },
        {
          name: 'eagerUnset',
          tools: [
            {
              name: 'ping',
              inputSchema: { type: 'object' },
            },
          ],
        },
      ],
    };

    const specs = getMcpToolSpecs({
      catalog,
      mcpServers: {
        deferred: { url: 'https://deferred.example/mcp', deferLoading: true },
        eagerFalse: {
          url: 'https://eager-false.example/mcp',
          deferLoading: false,
        },
        eagerUnset: { url: 'https://eager-unset.example/mcp' },
      },
    });

    expect(specs).toEqual([
      {
        name: 'mcp__deferred__search',
        description: 'Search docs',
        inputSchema: { type: 'object' },
        deferLoading: true,
      },
      {
        name: 'mcp__eagerFalse__lookup',
        description: 'Lookup item',
        inputSchema: { type: 'object' },
      },
      {
        name: 'mcp__eagerUnset__ping',
        description: undefined,
        inputSchema: { type: 'object' },
      },
    ]);
    expect('deferLoading' in specs[1]).toBe(false);
    expect('deferLoading' in specs[2]).toBe(false);
  });

  test('returns undefined from parseMcpToolName when a tool name matches multiple servers', () => {
    const catalog: CodexMcpCatalog = {
      servers: [
        {
          name: 'a',
          tools: [
            {
              name: 'b__c',
              inputSchema: { type: 'object' },
            },
          ],
        },
        {
          name: 'a__b',
          tools: [
            {
              name: 'c',
              inputSchema: { type: 'object' },
            },
          ],
        },
      ],
    };

    expect(
      parseMcpToolName({ toolName: 'mcp__a__b__c', catalog }),
    ).toBeUndefined();
  });

  test('routes unambiguous MCP tool names to their server and tool', () => {
    const catalog: CodexMcpCatalog = {
      servers: [
        {
          name: 'docs',
          tools: [
            {
              name: 'search',
              inputSchema: { type: 'object' },
            },
          ],
        },
      ],
    };

    expect(
      parseMcpToolName({ toolName: 'mcp__docs__search', catalog }),
    ).toEqual({
      server: 'docs',
      tool: 'search',
    });
  });
});
