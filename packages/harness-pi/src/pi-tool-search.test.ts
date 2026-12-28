import { describe, expect, test } from 'vitest';
import {
  extractLoadedPiToolNames,
  formatPiToolSearchResult,
  searchPiDeferredTools,
  type PiDeferredToolEntry,
} from './pi-tool-search';

describe('searchPiDeferredTools', () => {
  const entries: PiDeferredToolEntry[] = [
    {
      name: 'mcp__demo__echo',
      serverName: 'demo',
      description: 'Echo the provided text back.',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string', description: 'Text to echo' } },
      },
    },
    {
      name: 'lookupCustomer',
      description: 'Fetch a customer record by email address.',
      inputSchema: {
        type: 'object',
        $defs: {
          CustomerFilter: {
            type: 'object',
            properties: {
              billingCode: {
                type: 'string',
                description: 'Internal billing identifier',
              },
              self: { $ref: '#/$defs/CustomerFilter' },
            },
          },
        },
        properties: {
          filter: { $ref: '#/$defs/CustomerFilter' },
        },
      },
    },
    {
      name: 'mcp__github__create_issue',
      serverName: 'github',
      description: 'Create a GitHub issue in a repository.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          body: { type: 'string' },
        },
      },
    },
  ];

  test('ranks exact tool name matches first', () => {
    const result = searchPiDeferredTools({
      entries,
      query: 'mcp__demo__echo',
    });
    expect(result[0]?.name).toBe('mcp__demo__echo');
  });

  test('matches schema properties behind local $ref without looping on cycles', () => {
    const result = searchPiDeferredTools({
      entries,
      query: 'billingCode',
    });
    expect(result.map(entry => entry.name)).toEqual(['lookupCustomer']);
  });

  test('matches by server name and description keywords', () => {
    const result = searchPiDeferredTools({
      entries,
      query: 'github issue',
    });
    expect(result.map(entry => entry.name)).toEqual([
      'mcp__github__create_issue',
    ]);
  });

  test('handles Unicode and non-ASCII queries', () => {
    const unicodeEntries: PiDeferredToolEntry[] = [
      {
        name: 'search_docs',
        description: '搜索记录 in café archives',
      },
    ];
    expect(
      searchPiDeferredTools({ entries: unicodeEntries, query: '搜索记录' }).map(
        entry => entry.name,
      ),
    ).toEqual(['search_docs']);
    expect(
      searchPiDeferredTools({
        entries: unicodeEntries,
        query: 'cafe\u0301',
      }).map(entry => entry.name),
    ).toEqual(['search_docs']);
  });

  test('respects limit and returns empty array for empty or unmatched queries', () => {
    expect(searchPiDeferredTools({ entries, query: '   ' })).toEqual([]);
    expect(
      searchPiDeferredTools({ entries, query: 'nonexistent_xyz' }),
    ).toEqual([]);
    expect(
      searchPiDeferredTools({ entries, query: 'mcp', limit: 1 }),
    ).toHaveLength(1);
  });
});

describe('formatPiToolSearchResult', () => {
  test('formats empty and non-empty results', () => {
    expect(formatPiToolSearchResult({ loaded: [] })).toBe(
      'No matching deferred tools found.',
    );
    expect(
      formatPiToolSearchResult({
        loaded: [{ name: 'mcp__demo__echo', description: 'Echo text.' }],
      }),
    ).toBe(
      'Loaded 1 deferred tool (now available to call):\n- mcp__demo__echo: Echo text.',
    );
  });
});

describe('extractLoadedPiToolNames', () => {
  test('extracts valid tool names from recorded tool_search outputs', () => {
    expect(
      extractLoadedPiToolNames({
        loaded: [
          { name: 'mcp__demo__echo', description: 'Echo' },
          { name: '' },
          null,
        ],
      }),
    ).toEqual(['mcp__demo__echo']);
    expect(extractLoadedPiToolNames(null)).toEqual([]);
  });
});
