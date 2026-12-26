import { toolSearch } from 'ai';
import { describe, expect, test, vi } from 'vitest';
import { createAiSdkBuiltinTools, createAiSdkToolSearchTool } from './index';
import {
  executeAiSdkToolSearch,
  extractDiscoveredAiSdkToolNames,
  isAiSdkToolSearchTool,
} from './tool-search-tool';

describe('createAiSdkToolSearchTool', () => {
  test('creates a replay-safe built-in tool tagged with the AI SDK toolSearch marker', () => {
    const definition = createAiSdkToolSearchTool();
    expect(definition.type).toBe('function');
    expect(definition.replay).toBe('safe');
    expect(definition.execute).toBeUndefined();
    expect(isAiSdkToolSearchTool(definition)).toBe(true);
    expect(isAiSdkToolSearchTool(toolSearch())).toBe(true);
    expect(isAiSdkToolSearchTool({ type: 'function' })).toBe(false);
  });

  test('validates maxResults through AI SDK toolSearch()', () => {
    expect(() => createAiSdkToolSearchTool({ maxResults: 0 })).toThrow(
      'maxResults must be a positive safe integer.',
    );
  });

  test('ranks matching candidates by name and description keywords and respects maxResults', async () => {
    const definition = createAiSdkToolSearchTool({ maxResults: 2 });
    const result = await executeAiSdkToolSearch({
      definition,
      input: { query: 'weather forecast' },
      candidates: [
        { name: 'getNotes', description: 'Read notes about weather.' },
        { name: 'getWeather', description: 'Fetch the weather forecast.' },
        { name: 'forecastSales', description: 'Quarterly sales forecast.' },
      ],
    });

    expect(result).toEqual({
      raw: {
        tools: [
          { name: 'getWeather', description: 'Fetch the weather forecast.' },
          { name: 'forecastSales', description: 'Quarterly sales forecast.' },
        ],
      },
    });
  });

  test('supports a custom search callback and filters unknown or duplicate names', async () => {
    const search = vi.fn(async () => [
      'unknownTool',
      'mcp__demo__echo',
      'mcp__demo__echo',
      'lookupCustomer',
    ]);
    const definition = createAiSdkToolSearchTool({ search, maxResults: 1 });
    const result = await executeAiSdkToolSearch({
      definition,
      input: { query: 'echo' },
      candidates: [
        { name: 'mcp__demo__echo', description: 'Echo input.' },
        { name: 'lookupCustomer', description: 'Look up a customer.' },
      ],
    });

    expect(search).toHaveBeenCalledOnce();
    expect(result).toEqual({
      raw: {
        tools: [{ name: 'mcp__demo__echo', description: 'Echo input.' }],
      },
    });
  });

  test('extracts discovered tool names from recorded outputs', () => {
    expect(
      extractDiscoveredAiSdkToolNames({
        tools: [{ name: 'getWeather' }, { name: '' }, null],
      }),
    ).toEqual(['getWeather']);
    expect(extractDiscoveredAiSdkToolNames(null)).toEqual([]);
  });
});

describe('createAiSdkBuiltinTools({ toolSearch })', () => {
  test('omits toolSearch by default and includes it when opted in', () => {
    const defaults = createAiSdkBuiltinTools();
    expect('toolSearch' in defaults).toBe(false);

    const withFlag = createAiSdkBuiltinTools({ toolSearch: true });
    expect(isAiSdkToolSearchTool(withFlag.toolSearch)).toBe(true);
    expect(withFlag.toolSearch.replay).toBe('safe');

    const withOptions = createAiSdkBuiltinTools({
      toolSearch: { maxResults: 3 },
    });
    expect(isAiSdkToolSearchTool(withOptions.toolSearch)).toBe(true);
    expect(withOptions.toolSearch.description).toContain('up to 3');
  });
});
