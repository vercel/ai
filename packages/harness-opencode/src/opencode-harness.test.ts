import { posix } from 'node:path';
import { mapReasoningToHarnessEffortV2 } from '@ai-sdk/harness/utils';
import { describe, expect, test } from 'vitest';
import { OPENCODE_AUTHENTICATION } from './opencode-auth';
import {
  normalizeOpenCodeBuiltinInput,
  stripOpenCodeWorkspacePrefix,
  toOpenCodePatchHeaderPath,
} from './opencode-drive';
import {
  mapOpenCodePatchFilePaths,
  OPENCODE_BUILTIN_TOOL_NAMES,
  OPENCODE_BUILTIN_TOOLS,
} from './opencode-builtin-tools';
import { createOpenCode, openCode } from './opencode-harness';
import {
  buildOpenCodeEffortMap,
  mergeOpenCodeProviderSettings,
} from './opencode-host';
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
      providerOptions: true,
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

describe('opencode patch header paths', () => {
  const workspaceDir = '/workspace';
  const workDir = '/home/user/project';

  const mapPath = (filePath: string) =>
    stripOpenCodeWorkspacePrefix({ value: filePath, workspaceDir });

  const rewriteHeaderPath = (headerPath: string): string => {
    const prefix = '*** Update File: ';
    const mapped = mapOpenCodePatchFilePaths({
      patchText: `${prefix}${headerPath}`,
      mapPath,
    });
    return mapped.slice(prefix.length);
  };

  test('rewrites add, update, delete, and move-to header paths', () => {
    const patchText = [
      '*** Begin Patch',
      '*** Add File: /workspace/protected/added.txt',
      '+created',
      '*** Update File: /workspace/protected/updated.txt',
      '@@',
      '-before',
      '+after',
      '*** Move to: /workspace/protected/moved.txt',
      '*** Delete File: /workspace/protected/deleted.txt',
      '*** End Patch',
    ].join('\n');

    const mapped = mapOpenCodePatchFilePaths({ patchText, mapPath });

    expect(mapped.split('\n')).toEqual([
      '*** Begin Patch',
      '*** Add File: ./protected/added.txt',
      '+created',
      '*** Update File: ./protected/updated.txt',
      '@@',
      '-before',
      '+after',
      '*** Move to: ./protected/moved.txt',
      '*** Delete File: ./protected/deleted.txt',
      '*** End Patch',
    ]);
    expect(
      OPENCODE_BUILTIN_TOOLS.patch.canonicalTool?.kind === 'patchFiles' &&
        OPENCODE_BUILTIN_TOOLS.patch.canonicalTool.getFilePaths({
          patchText: mapped,
        }),
    ).toEqual([
      './protected/added.txt',
      './protected/updated.txt',
      './protected/moved.txt',
      './protected/deleted.txt',
    ]);
  });

  test('rewrites headers of CRLF patches and indented headers', () => {
    const patchText = [
      '*** Begin Patch',
      '*** Update File: /workspace/protected/windows.txt',
      '@@',
      '-before',
      '+after',
      '  *** Delete File: /workspace/protected/indented.txt',
      '*** End Patch',
    ].join('\r\n');

    const mapped = mapOpenCodePatchFilePaths({ patchText, mapPath });

    expect(mapped.split('\r\n')).toEqual([
      '*** Begin Patch',
      '*** Update File: ./protected/windows.txt',
      '@@',
      '-before',
      '+after',
      '  *** Delete File: ./protected/indented.txt',
      '*** End Patch',
    ]);
    expect(
      OPENCODE_BUILTIN_TOOLS.patch.canonicalTool?.kind === 'patchFiles' &&
        OPENCODE_BUILTIN_TOOLS.patch.canonicalTool.getFilePaths({
          patchText: mapped,
        }),
    ).toEqual(['./protected/windows.txt', './protected/indented.txt']);
    expect(
      OPENCODE_BUILTIN_TOOLS.patch.canonicalTool?.kind === 'patchFiles' &&
        OPENCODE_BUILTIN_TOOLS.patch.canonicalTool.getFilePaths({ patchText }),
    ).toEqual([
      '/workspace/protected/windows.txt',
      '/workspace/protected/indented.txt',
    ]);
  });

  test('authorizes the file the sandbox writes for mapped header paths', () => {
    const headerPaths = [
      'protected/secret.txt',
      '/workspace/protected/secret.txt',
      '//workspace/protected/secret.txt',
      '/workspace/protected/../protected/secret.txt',
      '/workspace',
      '/workspace/~/secret.txt',
      '/workspace/~',
      '/home/user/project/protected/secret.txt',
    ];

    expect(
      headerPaths.map(headerPath => ({
        headerPath,
        authorizationPath: posix.resolve(
          workDir,
          rewriteHeaderPath(headerPath),
        ),
        executionPath: resolveSandboxWorkDirPath({
          targetPath: headerPath,
          workDir,
          workspaceDir,
        }),
      })),
    ).toEqual([
      {
        headerPath: 'protected/secret.txt',
        authorizationPath: '/home/user/project/protected/secret.txt',
        executionPath: '/home/user/project/protected/secret.txt',
      },
      {
        headerPath: '/workspace/protected/secret.txt',
        authorizationPath: '/home/user/project/protected/secret.txt',
        executionPath: '/home/user/project/protected/secret.txt',
      },
      {
        headerPath: '//workspace/protected/secret.txt',
        authorizationPath: '/home/user/project/protected/secret.txt',
        executionPath: '/home/user/project/protected/secret.txt',
      },
      {
        headerPath: '/workspace/protected/../protected/secret.txt',
        authorizationPath: '/home/user/project/protected/secret.txt',
        executionPath: '/home/user/project/protected/secret.txt',
      },
      {
        headerPath: '/workspace',
        authorizationPath: '/home/user/project',
        executionPath: '/home/user/project',
      },
      {
        headerPath: '/workspace/~/secret.txt',
        authorizationPath: '/home/user/project/~/secret.txt',
        executionPath: '/home/user/project/~/secret.txt',
      },
      {
        headerPath: '/workspace/~',
        authorizationPath: '/home/user/project/~',
        executionPath: '/home/user/project/~',
      },
      {
        headerPath: '/home/user/project/protected/secret.txt',
        authorizationPath: '/home/user/project/protected/secret.txt',
        executionPath: '/home/user/project/protected/secret.txt',
      },
    ]);
  });

  test('round-trips every mapped header path to the file OpenCode addresses', () => {
    const names: ReadonlyArray<{ name: string; lineEnding?: string }> = [
      { name: 'settings.json' },
      { name: ' /settings.json' },
      { name: '\t/settings.json' },
      { name: '\u00a0/settings.json' },
      { name: ' ' },
      { name: '~/settings.json' },
      { name: '-/settings.json' },
      { name: '#/settings.json' },
      { name: 'dir: /settings.json' },
      { name: '*** Add File: settings.json' },
      { name: 'trailing /settings.json ' },
      { name: 'settings.json\u000b' },
      { name: '\u2028/settings.json' },
      { name: 'dir/' },
      { name: ' /' },
      { name: ' /.' },
      { name: 'protected/ /' },
      { name: 'notes.md /' },
      { name: 'notes.md\t/.' },
      { name: '\u00a0/' },
      { name: '\u2028/' },
      { name: 'settings.json', lineEnding: '\r\n' },
    ];
    const prefix = '*** Update File: ';

    const results = names.map(({ name, lineEnding = '\n' }) => {
      const header = `${prefix}${workspaceDir}/${name}`;
      // OpenCode's own parser trims the header line, then the path, and
      // resolves the result against its virtual workspace directory.
      const executionPath = resolveSandboxWorkDirPath({
        targetPath: header.trim().slice(prefix.length).trim(),
        workDir,
        workspaceDir,
      });
      const mapped = mapOpenCodePatchFilePaths({
        patchText: `${header}${lineEnding}`,
        mapPath: value => toOpenCodePatchHeaderPath({ value, workspaceDir }),
      });
      const mappedPath = mapped
        .slice(0, mapped.length - lineEnding.length)
        .slice(prefix.length);
      const reread =
        OPENCODE_BUILTIN_TOOLS.patch.canonicalTool?.kind === 'patchFiles'
          ? OPENCODE_BUILTIN_TOOLS.patch.canonicalTool.getFilePaths({
              patchText: mapped,
            })?.[0]
          : undefined;
      return {
        name,
        mappedPath,
        reread,
        // `normalizeToolFilePath` only expands `~` and `~/`, so an anchored
        // relative path resolves against the work directory.
        authorizationPath:
          reread == null ? undefined : posix.resolve(workDir, reread),
        executionPath,
      };
    });

    for (const result of results) {
      // `.` is the workspace root itself; everything else stays anchored, so
      // the reader can never hand the engine an absolute or home-relative path.
      expect(result.reread === '.' || result.reread?.startsWith('./')).toBe(
        true,
      );
      // The reader must reproduce the mapped path exactly, so no character
      // class can change meaning on the way back through the patch text.
      expect(result.reread).toBe(result.mappedPath);
      expect(result.authorizationPath).toBe(result.executionPath);
    }
  });

  test('anchors a literal tilde directory to the work directory', () => {
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/workspace/~',
        workspaceDir,
      }),
    ).toBe('./~');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/workspace/~/secret.txt',
        workspaceDir,
      }),
    ).toBe('./~/secret.txt');

    expect(
      stripOpenCodeWorkspacePrefix({
        value: '~/secret.txt',
        workspaceDir,
        homeDir: '/home/user',
      }),
    ).toBe('/home/user/secret.txt');
  });

  test('keeps header paths outside the work directory aligned between authorization and execution', () => {
    const headerPaths = [
      '/workspace2/protected/secret.txt',
      '/workspace/../etc/passwd',
      '../secret.txt',
    ];

    expect(
      headerPaths.map(headerPath => {
        const rewritten = rewriteHeaderPath(headerPath);
        return {
          headerPath,
          authorizationPath: posix.resolve(workDir, rewritten),
          executionPath: resolveSandboxWorkDirPath({
            targetPath: rewritten,
            workDir,
            workspaceDir,
          }),
        };
      }),
    ).toEqual([
      {
        headerPath: '/workspace2/protected/secret.txt',
        authorizationPath: '/workspace2/protected/secret.txt',
        executionPath: '/workspace2/protected/secret.txt',
      },
      {
        headerPath: '/workspace/../etc/passwd',
        authorizationPath: '/etc/passwd',
        executionPath: '/etc/passwd',
      },
      {
        headerPath: '../secret.txt',
        authorizationPath: '/secret.txt',
        executionPath: '/secret.txt',
      },
    ]);
  });

  test('keeps mapped header paths on the same file when workDir is the virtual directory', () => {
    const headerPaths = [
      '/home/user/project/protected/secret.txt',
      '/home/user/project/~/secret.txt',
      '/home/user/project/~',
      'protected/secret.txt',
    ];

    expect(
      headerPaths.map(headerPath => ({
        headerPath,
        authorizationPath: posix.resolve(
          workDir,
          rewriteHeaderPath(headerPath),
        ),
        executionPath: resolveSandboxWorkDirPath({
          targetPath: headerPath,
          workDir,
          workspaceDir: workDir,
        }),
      })),
    ).toEqual([
      {
        headerPath: '/home/user/project/protected/secret.txt',
        authorizationPath: '/home/user/project/protected/secret.txt',
        executionPath: '/home/user/project/protected/secret.txt',
      },
      {
        headerPath: '/home/user/project/~/secret.txt',
        authorizationPath: '/home/user/project/~/secret.txt',
        executionPath: '/home/user/project/~/secret.txt',
      },
      {
        headerPath: '/home/user/project/~',
        authorizationPath: '/home/user/project/~',
        executionPath: '/home/user/project/~',
      },
      {
        headerPath: 'protected/secret.txt',
        authorizationPath: '/home/user/project/protected/secret.txt',
        executionPath: '/home/user/project/protected/secret.txt',
      },
    ]);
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
    ).toBe('./AGENTS.md');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/./workspace/src/../AGENTS.md',
        workspaceDir: '/workspace',
      }),
    ).toBe('./AGENTS.md');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/workspace/ /settings.json',
        workspaceDir: '/workspace',
      }),
    ).toBe('./ /settings.json');
    // The strip step only anchors; the patch rewrite adds the trailing
    // separator these whitespace-terminated segments need when read back.
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/workspace/ /',
        workspaceDir: '/workspace',
      }),
    ).toBe('./ ');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/workspace/notes.md /',
        workspaceDir: '/workspace',
      }),
    ).toBe('./notes.md ');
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
    ).toBe('./AGENTS.md');
    expect(
      stripOpenCodeWorkspacePrefix({
        value: '/Workspace/src/App.ts',
        workspaceDir: '/workspace',
      }),
    ).toBe('./src/App.ts');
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
    ).toBe('./.env');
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
        targetPath: '/WORKSPACE/private.txt',
        workDir: '/workspace',
        workspaceDir: '/workspace',
      }),
    ).toBe('/workspace/private.txt');
    expect(
      resolveSandboxWorkDirPath({
        targetPath: '/WORKSPACE',
        workDir: '/workspace',
        workspaceDir: '/workspace',
      }),
    ).toBe('/workspace');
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
      path: './.env',
      workdir: './sub',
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
    ).toEqual([
      './src/new.ts',
      './.env',
      './src/App.ts',
      '/workspace/../etc/passwd',
    ]);
  });

  test('normalizes relative traversals and tilde paths against workspaceDir and sandbox homeDir', () => {
    expect(
      stripOpenCodeWorkspacePrefix({
        value: 'README.md',
        workspaceDir: '/workspace',
      }),
    ).toBe('README.md');

    expect(
      stripOpenCodeWorkspacePrefix({
        value: '../workspace/.env',
        workspaceDir: '/workspace',
      }),
    ).toBe('./.env');

    expect(
      stripOpenCodeWorkspacePrefix({
        value: '../etc/passwd',
        workspaceDir: '/workspace',
      }),
    ).toBe('/etc/passwd');

    expect(
      stripOpenCodeWorkspacePrefix({
        value: '~/outside-secret.txt',
        workspaceDir: '/workspace',
        homeDir: '/home/sbx',
      }),
    ).toBe('/home/sbx/outside-secret.txt');

    expect(
      stripOpenCodeWorkspacePrefix({
        value: '~/../etc/config.conf',
        workspaceDir: '/workspace',
        homeDir: '/root',
      }),
    ).toBe('/etc/config.conf');

    expect(() =>
      stripOpenCodeWorkspacePrefix({
        value: '~/nonexistent',
        workspaceDir: '/workspace',
      }),
    ).toThrow('sandbox home directory');

    expect(
      stripOpenCodeWorkspacePrefix({
        value: 'skill://demo/SKILL.md',
        workspaceDir: '/workspace',
      }),
    ).toBe('skill://demo/SKILL.md');

    expect(
      normalizeOpenCodeBuiltinInput({
        input: {
          path: '../workspace/.env',
          workdir: '../tools',
        },
        workspaceDir: '/workspace',
      }),
    ).toEqual({
      path: './.env',
      workdir: '../tools',
    });

    const resolvedPatch = normalizeOpenCodeBuiltinInput({
      input: {
        patchText: [
          '*** Begin Patch',
          '*** Update File: ../workspace/.env',
          '*** Update File: ../etc/hosts',
          '*** Add File: ~/notes.txt',
          '*** End Patch',
        ].join('\n'),
      },
      workspaceDir: '/workspace',
      homeDir: '/home/sbx',
    }) as { patchText: string };

    expect(
      OPENCODE_BUILTIN_TOOLS.patch.canonicalTool?.kind === 'patchFiles' &&
        OPENCODE_BUILTIN_TOOLS.patch.canonicalTool.getFilePaths(resolvedPatch),
    ).toEqual(['./.env', '/etc/hosts', '/home/sbx/notes.txt']);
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

  test('maps providerOptions for AI Gateway (vercel) into gateway and upstream settings', () => {
    expect(
      mergeOpenCodeProviderSettings({
        providerId: 'vercel',
        callerSettings: {
          gateway: { only: ['anthropic'] },
          upstream: { anthropic: { cacheControl: { type: 'ephemeral' } } },
        },
        providerOptions: {
          gateway: { order: ['anthropic', 'bedrock'] },
          anthropic: { sendReasoning: false },
          openai: { reasoningSummary: 'auto' },
        },
      }),
    ).toEqual({
      gateway: {
        only: ['anthropic'],
        order: ['anthropic', 'bedrock'],
      },
      upstream: {
        anthropic: {
          cacheControl: { type: 'ephemeral' },
          sendReasoning: false,
        },
        openai: {
          reasoningSummary: 'auto',
        },
      },
    });
  });

  test('unwraps only the matching provider namespace for direct providers and ignores non-matching namespaces', () => {
    expect(
      mergeOpenCodeProviderSettings({
        providerId: 'anthropic',
        callerSettings: { speed: 'fast' },
        providerOptions: {
          anthropic: { serviceTier: 'auto' },
          openai: { reasoningSummary: 'auto' },
          gateway: { order: ['anthropic'] },
        },
      }),
    ).toEqual({
      speed: 'fast',
      serviceTier: 'auto',
    });

    expect(
      mergeOpenCodeProviderSettings({
        providerId: 'openai',
        callerSettings: { store: false },
        providerOptions: {
          anthropic: { serviceTier: 'auto' },
        },
      }),
    ).toEqual({
      store: false,
    });
  });
});
