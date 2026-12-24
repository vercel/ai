import { tool, type ToolSet } from '@ai-sdk/provider-utils';
import { describe, expect, test } from 'vitest';
import { z } from 'zod/v4';
import type { HarnessV2BuiltinToolSet } from '../../../v2/harness-v2-builtin-tool';
import {
  resolveCanonicalToolCall,
  resolveToolMetadata,
  toAiSdkBuiltinTool,
  toAiSdkBuiltinTools,
} from './builtin-tools';

describe('builtin-tools', () => {
  test('translates a HarnessV2BuiltinTool to an AI SDK FunctionTool without partial canonicalTool metadata', () => {
    const readTool = {
      type: 'harness-builtin' as const,
      description: 'Read a file',
      inputSchema: z.object({ path: z.string() }),
      outputSchema: z.string(),
      replay: 'safe' as const,
      metadata: { source: 'test-harness' },
      canonicalTool: {
        kind: 'readFile' as const,
        getFilePath: (input: { path: string }) => input.path,
      },
    };

    const translated = toAiSdkBuiltinTool({ tool: readTool });

    expect(translated).toEqual({
      type: 'function',
      description: 'Read a file',
      inputSchema: readTool.inputSchema,
      outputSchema: readTool.outputSchema,
      replay: 'safe',
      metadata: {
        source: 'test-harness',
      },
    });
  });

  test('translates a HarnessV2BuiltinToolSet omitting optional properties when absent', () => {
    const builtinTools: HarnessV2BuiltinToolSet = {
      ping: {
        type: 'harness-builtin',
        inputSchema: z.object({}),
      },
    };

    const translated = toAiSdkBuiltinTools({ builtinTools });

    expect(translated.ping).toEqual({
      type: 'function',
      inputSchema: builtinTools.ping.inputSchema,
    });
    expect('metadata' in translated.ping).toBe(false);
    expect('canonicalTool' in translated.ping).toBe(false);
  });

  test('resolves canonical tool calls with and without input and guards against extractor errors', () => {
    const readCanonical = {
      kind: 'readFile' as const,
      getFilePath: (input: { path: string }) => input.path,
    };

    expect(
      resolveCanonicalToolCall({
        canonicalTool: readCanonical,
      }),
    ).toBeUndefined();

    expect(
      resolveCanonicalToolCall({
        canonicalTool: readCanonical,
        input: { path: 'src/index.ts' },
      }),
    ).toEqual({ kind: 'readFile', filePath: 'src/index.ts' });

    expect(
      resolveCanonicalToolCall({
        canonicalTool: readCanonical,
        input: null,
      }),
    ).toBeUndefined();

    const shellCanonical = {
      kind: 'shell' as const,
      getCommand: (input: { action: string; command?: string }) =>
        input.action === 'run' ? input.command : undefined,
    };

    expect(
      resolveCanonicalToolCall({
        canonicalTool: shellCanonical,
        input: { action: 'run', command: 'ls -la' },
      }),
    ).toEqual({ kind: 'shell', command: 'ls -la' });

    expect(
      resolveCanonicalToolCall({
        canonicalTool: shellCanonical,
        input: { action: 'stop' },
      }),
    ).toBeUndefined();
  });

  test('resolves toolMetadata for built-in tools and host tools', () => {
    const builtinTools: HarnessV2BuiltinToolSet = {
      read_file: {
        type: 'harness-builtin',
        inputSchema: z.object({ path: z.string() }),
        metadata: { harness: 'fx' },
        canonicalTool: {
          kind: 'readFile',
          getFilePath: (input: { path: string }) => input.path,
        },
      },
      custom_builtin: {
        type: 'harness-builtin',
        inputSchema: z.object({}),
      },
    };
    const tools: ToolSet = {
      ...toAiSdkBuiltinTools({ builtinTools }),
      weather: tool({
        inputSchema: z.object({ city: z.string() }),
        metadata: { source: 'host' },
      }),
    };

    expect(
      resolveToolMetadata({
        toolName: 'read_file',
        tools,
        builtinTools,
      }),
    ).toEqual({
      harness: 'fx',
    });

    expect(
      resolveToolMetadata({
        toolName: 'read_file',
        tools,
        builtinTools,
        input: { path: 'README.md' },
      }),
    ).toEqual({
      harness: 'fx',
      canonicalTool: { kind: 'readFile', filePath: 'README.md' },
    });

    expect(
      resolveToolMetadata({
        toolName: 'custom_builtin',
        tools,
        builtinTools,
        input: {},
      }),
    ).toBeUndefined();

    expect(
      resolveToolMetadata({
        toolName: 'weather',
        tools,
        builtinTools,
        input: { city: 'Berlin' },
      }),
    ).toEqual({ source: 'host' });
  });
});
