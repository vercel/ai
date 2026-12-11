import { mapReasoningToHarnessEffortV2 } from '@ai-sdk/harness/utils';
import { describe, expect, test } from 'vitest';
import { OPENCODE_AUTHENTICATION } from './opencode-auth';
import {
  normalizeOpenCodeBuiltinInput,
  stripOpenCodeWorkspacePrefix,
} from './opencode-drive';
import {
  OPENCODE_BUILTIN_TOOL_NAMES,
  OPENCODE_BUILTIN_TOOLS,
} from './opencode-builtin-tools';
import { createOpenCode, openCode } from './opencode-harness';
import { buildOpenCodeEffortMap } from './opencode-host';
import {
  formatOpenCodeMcpInstructions,
  formatOpenCodeMcpToolName,
} from './opencode-mcp';
import { toOpenCodeModelId } from './opencode-model-runtime';
import {
  adaptRipgrepArgs,
  adaptWorkspaceBuiltinTool,
  buildSandboxCommandEnv,
  formatSandboxCommand,
  resolveSandboxWorkDirPath,
} from './opencode-sandbox';
import { toHarnessFinishReason, toHarnessUsage } from './opencode-usage';

describe('createOpenCode', () => {
  test('declares HarnessV2 metadata, capabilities, and built-in tools', () => {
    const harness = createOpenCode();
    expect(harness.specificationVersion).toBe('harness-v2');
    expect(harness.harnessId).toBe('opencode');
    expect(harness.bootstrap).toBeUndefined();
    expect(harness.authentication).toBe(OPENCODE_AUTHENTICATION);
    expect(harness.capabilities).toEqual({
      vision: true,
      steering: true,
      structuredOutput: false,
      manualCompaction: false,
      browserRuntime: false,
      builtinToolFiltering: true,
    });
    expect(Object.keys(harness.builtinTools)).toEqual([
      ...OPENCODE_BUILTIN_TOOL_NAMES,
    ]);
    expect(openCode.harnessId).toBe('opencode');
    expect(OPENCODE_BUILTIN_TOOLS.shell.replay).toBe('never');
    expect(OPENCODE_BUILTIN_TOOLS.read.replay).toBe('safe');
    expect(OPENCODE_BUILTIN_TOOLS.skill.canonicalTool?.kind).toBe('skill');
    expect(OPENCODE_BUILTIN_TOOLS.patch.canonicalTool?.kind).toBe('patchFiles');
    expect(
      OPENCODE_BUILTIN_TOOLS.patch.canonicalTool?.kind === 'patchFiles' &&
        OPENCODE_BUILTIN_TOOLS.patch.canonicalTool.getFilePaths({
          patchText: [
            '*** Begin Patch',
            '*** Add File: src/new.ts',
            '*** Update File: src/app.ts',
            '*** Move to: src/app-v2.ts',
            '*** Delete File: .env',
            '*** End Patch',
          ].join('\n'),
        }),
    ).toEqual(['src/new.ts', 'src/app.ts', 'src/app-v2.ts', '.env']);
    expect(
      OPENCODE_BUILTIN_TOOLS.read.canonicalTool?.kind === 'readFile' &&
        OPENCODE_BUILTIN_TOOLS.read.canonicalTool.getFilePath({
          path: 'skill://my-skill/SKILL.md',
        }),
    ).toBeUndefined();
    expect(
      OPENCODE_BUILTIN_TOOLS.shell.canonicalTool?.kind === 'shell' &&
        OPENCODE_BUILTIN_TOOLS.shell.canonicalTool.getCwd?.({
          command: 'ls',
          workdir: '/tmp',
        }),
    ).toBe('/tmp');
  });
});

describe('toOpenCodeModelId', () => {
  test('prefixes default and custom slugs with vercel/', () => {
    expect(toOpenCodeModelId({ modelId: undefined })).toBe(
      'vercel/anthropic/claude-sonnet-5.5',
    );
    expect(toOpenCodeModelId({ modelId: 'openai/gpt-5' })).toBe(
      'vercel/openai/gpt-5',
    );
    expect(
      toOpenCodeModelId({ modelId: 'vercel/anthropic/claude-sonnet-4.6' }),
    ).toBe('vercel/anthropic/claude-sonnet-4.6');
  });
});

describe('opencode-sandbox helpers', () => {
  test('resolves paths against workDir and maps virtual workspaceDir', () => {
    expect(
      resolveSandboxWorkDirPath({
        targetPath: 'src/index.ts',
        workDir: '/workspace/app',
      }),
    ).toBe('/workspace/app/src/index.ts');
    expect(
      resolveSandboxWorkDirPath({
        targetPath: '/workspace/app/README.md',
        workDir: '/workspace/app',
      }),
    ).toBe('/workspace/app/README.md');
    expect(
      resolveSandboxWorkDirPath({
        targetPath: '../sibling.txt',
        workDir: '/workspace/app',
      }),
    ).toBe('/workspace/sibling.txt');
    expect(() =>
      resolveSandboxWorkDirPath({
        targetPath: 'src/\0bad.txt',
        workDir: '/workspace/app',
      }),
    ).toThrow('NUL bytes');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '//workspace/AGENTS.md',
        workspaceDir: '/workspace',
      }),
    ).toBe('AGENTS.md');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/./workspace/src/../AGENTS.md',
        workspaceDir: '/workspace',
      }),
    ).toBe('AGENTS.md');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/workspace/../etc/passwd',
        workspaceDir: '/workspace',
      }),
    ).toBe('/workspace/../etc/passwd');
  });

  test('strips case-variant workspace prefixes including paths in patch.patchText', () => {
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/WORKSPACE/AGENTS.md',
        workspaceDir: '/workspace',
      }),
    ).toBe('AGENTS.md');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/Workspace/src/App.ts',
        workspaceDir: '/workspace',
      }),
    ).toBe('src/App.ts');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/Workspace',
        workspaceDir: '/workspace',
      }),
    ).toBe('.');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '//WORKSPACE/./src/../.env',
        workspaceDir: '/workspace',
      }),
    ).toBe('.env');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/WORKSPACE/../etc/passwd',
        workspaceDir: '/workspace',
      }),
    ).toBe('/WORKSPACE/../etc/passwd');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/workspace2/file.ts',
        workspaceDir: '/workspace',
      }),
    ).toBe('/workspace2/file.ts');
    expect(
      resolveSandboxWorkDirPath({
        targetPath: '/WORKSPACE/src/index.ts',
        workDir: '/sandbox/app',
        workspaceDir: '/workspace',
      }),
    ).toBe('/sandbox/app/src/index.ts');
    expect(
      resolveSandboxWorkDirPath({
        targetPath: '/WORKSPACE/../etc/passwd',
        workDir: '/sandbox/app',
        workspaceDir: '/workspace',
      }),
    ).toBe('/etc/passwd');

    expect(
      normalizeOpenCodeBuiltinInput({
        input: {
          path: '/WORKSPACE/.env',
          workdir: '/Workspace/sub',
        },
        workspaceDir: '/workspace',
      }),
    ).toEqual({
      path: '.env',
      workdir: 'sub',
    });

    const normalizedPatch = normalizeOpenCodeBuiltinInput({
      input: {
        patchText: [
          '*** Begin Patch',
          '*** Add File: /workspace/src/new.ts',
          '*** Update File: /WORKSPACE/.env',
          '*** Move to: /Workspace/src/App.ts',
          '*** Delete File: /workspace/../etc/passwd',
          '*** End Patch',
        ].join('\n'),
      },
      workspaceDir: '/workspace',
    }) as { patchText: string };

    expect(
      OPENCODE_BUILTIN_TOOLS.patch.canonicalTool?.kind === 'patchFiles' &&
        OPENCODE_BUILTIN_TOOLS.patch.canonicalTool.getFilePaths(
          normalizedPatch,
        ),
    ).toEqual(['src/new.ts', '.env', 'src/App.ts', '/workspace/../etc/passwd']);
  });

  test('adapts ripgrep args and formats shell commands', () => {
    expect(
      adaptRipgrepArgs({
        args: ['--no-config', '--no-messages', '--json', '--', 'foo', '.'],
      }),
    ).toEqual(['--json', '-e', 'foo', '.']);
    expect(
      formatSandboxCommand({
        command: '/bin/bash',
        args: ['-c', 'echo hello'],
      }),
    ).toBe('echo hello');
  });

  test('filters command environment to allowlist', () => {
    expect(
      buildSandboxCommandEnv({
        requested: {
          SECRET_KEY: 'do-not-leak',
          OPENCODE_SESSION_ID: 'ses_abc123',
        },
      }),
    ).toEqual({
      TERM: 'xterm-256color',
      OPENCODE_TERMINAL: '1',
      AGENT: '1',
      OPENCODE: '1',
      AI_AGENT: 'opencode',
      OPENCODE_SESSION_ID: 'ses_abc123',
    });
  });

  test('strips background parameter from shell tool definition', () => {
    const adapted = adaptWorkspaceBuiltinTool({
      name: 'shell',
      tool: {
        description:
          'Commands run on macOS using zsh. Commands still running after their timeout move to the background. Background commands return immediately, and you will be notified when they complete.',
        input: {
          type: 'object',
          properties: {
            command: { type: 'string' },
            background: { type: 'boolean' },
            timeout: { type: 'integer', description: 'old' },
          },
          required: ['command', 'background'],
        },
      },
    });
    expect(adapted.description).toContain('Commands run on Linux using bash.');
    expect(adapted.description).not.toContain('background');
    expect(
      Object.keys(adapted.input.properties as Record<string, unknown>),
    ).toEqual(['command', 'timeout']);
    expect(adapted.input.required).toEqual(['command']);
  });
});

describe('opencode-usage and mcp helpers', () => {
  test('maps usage and finish reasons', () => {
    const stepUsage = toHarnessUsage({
      tokens: {
        input: 100,
        output: 20,
        reasoning: 5,
        cache: { read: 10, write: 2 },
      },
    });
    expect(stepUsage).toEqual({
      inputTokens: {
        total: 112,
        noCache: 100,
        cacheRead: 10,
        cacheWrite: 2,
      },
      outputTokens: {
        total: 25,
        text: 20,
        reasoning: 5,
      },
    });
    expect(toHarnessFinishReason({ finish: 'tool-calls' })).toEqual({
      unified: 'tool-calls',
      raw: 'tool-calls',
    });
  });

  test('formats MCP tool names and instructions', () => {
    expect(
      formatOpenCodeMcpToolName({
        serverName: 'context7',
        toolName: 'resolve-library-id',
      }),
    ).toBe('mcp__context7__resolve-library-id');
    const longName = formatOpenCodeMcpToolName({
      serverName: 'very-long-mcp-server-name-here',
      toolName: 'extremely-long-remote-tool-name-that-exceeds-sixty-four-chars',
    });
    expect(longName.length).toBeLessThanOrEqual(64);
    expect(
      formatOpenCodeMcpInstructions({
        catalog: {
          servers: [{ name: 'ctx', instructions: 'Use wisely.', tools: [] }],
        },
      }),
    ).toContain('# MCP Server: ctx\n\nUse wisely.');
  });

  test('maps OpenCode model variants for effort and toggle models', () => {
    const claudeMap = buildOpenCodeEffortMap({
      variantIds: ['low', 'medium', 'high', 'max'],
    });
    expect(
      mapReasoningToHarnessEffortV2({
        reasoning: 'xhigh',
        effortMap: claudeMap,
      }),
    ).toBe('high');

    const toggleMap = buildOpenCodeEffortMap({
      variantIds: ['none', 'thinking'],
    });
    expect(
      mapReasoningToHarnessEffortV2({
        reasoning: 'none',
        effortMap: toggleMap,
      }),
    ).toBe('none');
    expect(
      mapReasoningToHarnessEffortV2({
        reasoning: 'high',
        effortMap: toggleMap,
      }),
    ).toBe('thinking');
  });
});
