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

    expect(() => getMcpToolSpecs(catalog)).toThrow(
      "Codex MCP tool name collision: 'mcp__a__b__c'",
    );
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
