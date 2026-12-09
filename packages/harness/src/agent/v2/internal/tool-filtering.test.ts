import { tool } from '@ai-sdk/provider-utils';
import { NoSuchToolError } from 'ai';
import { describe, expect, test } from 'vitest';
import { z } from 'zod/v4';
import type { HarnessV2BuiltinToolSet } from '../../../v2/harness-v2-builtin-tool';
import { resolveHarnessV2ToolFiltering } from './tool-filtering';

const builtinTools: HarnessV2BuiltinToolSet = {
  readFile: {
    type: 'harness-builtin',
    description: 'Read a file.',
    inputSchema: z.object({ path: z.string() }),
    replay: 'safe',
  },
  bash: {
    type: 'harness-builtin',
    description: 'Run a shell command.',
    inputSchema: z.object({ command: z.string() }),
    replay: 'never',
  },
};

const userTools = {
  weather: tool({
    description: 'Get weather.',
    inputSchema: z.object({ city: z.string() }),
  }),
  search: tool({
    description: 'Search docs.',
    inputSchema: z.object({ query: z.string() }),
  }),
};

describe('resolveHarnessV2ToolFiltering', () => {
  test('returns all host tools and omits activeBuiltinToolNames when no filtering is configured', () => {
    const result = resolveHarnessV2ToolFiltering({
      builtinTools,
      userTools,
    });

    expect(Object.keys(result.activeUserTools)).toEqual(['weather', 'search']);
    expect(result.activeBuiltinToolNames).toBeUndefined();
  });

  test('filters host and built-in tools with activeTools', () => {
    const result = resolveHarnessV2ToolFiltering({
      builtinTools,
      userTools,
      activeTools: ['weather', 'readFile', 'weather'],
    });

    expect(Object.keys(result.activeUserTools)).toEqual(['weather']);
    expect(result.activeBuiltinToolNames).toEqual(['readFile']);
  });

  test('returns empty activeBuiltinToolNames when activeTools disables all built-ins', () => {
    const result = resolveHarnessV2ToolFiltering({
      builtinTools,
      userTools,
      activeTools: ['weather'],
    });

    expect(Object.keys(result.activeUserTools)).toEqual(['weather']);
    expect(result.activeBuiltinToolNames).toEqual([]);
  });

  test('filters host and built-in tools with inactiveTools', () => {
    const result = resolveHarnessV2ToolFiltering({
      builtinTools,
      userTools,
      inactiveTools: ['bash', 'search'],
    });

    expect(Object.keys(result.activeUserTools)).toEqual(['weather']);
    expect(result.activeBuiltinToolNames).toEqual(['readFile']);
  });

  test('omits activeBuiltinToolNames when only host tools are disabled', () => {
    const result = resolveHarnessV2ToolFiltering({
      builtinTools,
      userTools,
      inactiveTools: ['search'],
    });

    expect(Object.keys(result.activeUserTools)).toEqual(['weather']);
    expect(result.activeBuiltinToolNames).toBeUndefined();
  });

  test('throws when both activeTools and inactiveTools are provided', () => {
    expect(() =>
      resolveHarnessV2ToolFiltering({
        builtinTools,
        userTools,
        activeTools: ['weather'],
        inactiveTools: ['bash'],
      }),
    ).toThrow(
      'HarnessAgent: pass either `activeTools` or `inactiveTools`, not both.',
    );
  });

  test('throws NoSuchToolError for unknown tool names', () => {
    expect(() =>
      resolveHarnessV2ToolFiltering({
        builtinTools,
        userTools,
        activeTools: ['missing'],
      }),
    ).toThrow(NoSuchToolError);

    expect(() =>
      resolveHarnessV2ToolFiltering({
        builtinTools,
        userTools,
        inactiveTools: ['missing'],
      }),
    ).toThrow(NoSuchToolError);
  });
});
