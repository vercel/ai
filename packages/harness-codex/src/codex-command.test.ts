import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { getAppServerCommand, getCodexCommand, toToml } from './codex-command';

describe('getCodexCommand', () => {
  test('configures the model provider on the command line', () => {
    expect(
      getCodexCommand({
        executablePath: '/home/user/.ai-sdk-harness/codex',
        provider: {
          baseUrl: 'https://api.openai.com/v1',
          environment: { CODEX_API_KEY: 'placeholder' },
          gateway: false,
        },
        clientApp: 'ai-sdk-harness-codex/1.0.0',
        codexHome: '/home/user/codex-home',
        workDir: '/work',
      }),
    ).toMatchInlineSnapshot(
      `"'/home/user/.ai-sdk-harness/codex' '-c' 'model_provider="aisdk"' '-c' 'model_providers.aisdk={name="AI SDK",base_url="https://api.openai.com/v1",env_key="CODEX_API_KEY",wire_api="responses",supports_websockets=false,http_headers={User-Agent="ai-sdk-harness-codex/1.0.0",x-client-app="ai-sdk-harness-codex/1.0.0"}}' '-c' 'features.apps=false' '-c' 'features.browser_use=false' '-c' 'features.computer_use=false' '-c' 'features.goals=false' '-c' 'features.hooks=false' '-c' 'features.image_generation=false' '-c' 'features.in_app_browser=false' '-c' 'features.multi_agent=false' '-c' 'features.plugins=false' '-c' 'features.remote_plugin=false' '-c' 'features.skill_search=false' '-c' 'features.sleep_tool=false' '-c' 'features.tool_suggest=false' '-c' 'features.unified_exec=false' '-c' 'features.unified_exec_tty=false' '-c' 'features.view_image=false' '-c' 'features.default_mode_request_user_input=true' '-c' 'project_root_markers=[]' '-c' 'projects."/work".trust_level="untrusted"' '-c' 'notify=[]' '-c' 'project_doc_max_bytes=0' '-c' 'log_dir="/home/user/codex-home/log"' 'app-server' '--stdio'"`,
    );
  });

  test('keeps a hostile base URL a single quoted argument and TOML string', () => {
    const command = getCodexCommand({
      executablePath: '/codex',
      provider: {
        baseUrl: `https://example.com/v1",env_key="X'; touch /tmp/pwned; '`,
        environment: {},
        gateway: false,
      },
      clientApp: 'app',
      codexHome: '/codex-home',
      workDir: '/work',
    });

    const argumentsOfCommand = execFileSync('/bin/sh', [
      '-c',
      `printf '%s\\0' ${command}`,
    ])
      .toString()
      .split('\0')
      .slice(0, -1);

    expect(argumentsOfCommand).toMatchInlineSnapshot(`
      [
        "/codex",
        "-c",
        "model_provider="aisdk"",
        "-c",
        "model_providers.aisdk={name="AI SDK",base_url="https://example.com/v1\\",env_key=\\"X'; touch /tmp/pwned; '",env_key="CODEX_API_KEY",wire_api="responses",supports_websockets=false,http_headers={User-Agent="app",x-client-app="app"}}",
        "-c",
        "features.apps=false",
        "-c",
        "features.browser_use=false",
        "-c",
        "features.computer_use=false",
        "-c",
        "features.goals=false",
        "-c",
        "features.hooks=false",
        "-c",
        "features.image_generation=false",
        "-c",
        "features.in_app_browser=false",
        "-c",
        "features.multi_agent=false",
        "-c",
        "features.plugins=false",
        "-c",
        "features.remote_plugin=false",
        "-c",
        "features.skill_search=false",
        "-c",
        "features.sleep_tool=false",
        "-c",
        "features.tool_suggest=false",
        "-c",
        "features.unified_exec=false",
        "-c",
        "features.unified_exec_tty=false",
        "-c",
        "features.view_image=false",
        "-c",
        "features.default_mode_request_user_input=true",
        "-c",
        "project_root_markers=[]",
        "-c",
        "projects."/work".trust_level="untrusted"",
        "-c",
        "notify=[]",
        "-c",
        "project_doc_max_bytes=0",
        "-c",
        "log_dir="/codex-home/log"",
        "app-server",
        "--stdio",
      ]
    `);
    expect(command).toMatchInlineSnapshot(
      `"'/codex' '-c' 'model_provider="aisdk"' '-c' 'model_providers.aisdk={name="AI SDK",base_url="https://example.com/v1\\",env_key=\\"X'\\''; touch /tmp/pwned; '\\''",env_key="CODEX_API_KEY",wire_api="responses",supports_websockets=false,http_headers={User-Agent="app",x-client-app="app"}}' '-c' 'features.apps=false' '-c' 'features.browser_use=false' '-c' 'features.computer_use=false' '-c' 'features.goals=false' '-c' 'features.hooks=false' '-c' 'features.image_generation=false' '-c' 'features.in_app_browser=false' '-c' 'features.multi_agent=false' '-c' 'features.plugins=false' '-c' 'features.remote_plugin=false' '-c' 'features.skill_search=false' '-c' 'features.sleep_tool=false' '-c' 'features.tool_suggest=false' '-c' 'features.unified_exec=false' '-c' 'features.unified_exec_tty=false' '-c' 'features.view_image=false' '-c' 'features.default_mode_request_user_input=true' '-c' 'project_root_markers=[]' '-c' 'projects."/work".trust_level="untrusted"' '-c' 'notify=[]' '-c' 'project_doc_max_bytes=0' '-c' 'log_dir="/codex-home/log"' 'app-server' '--stdio'"`,
    );
  });

  test('omits features.unified_exec=false, features.unified_exec_tty=false, and features.multi_agent=false when opted in', () => {
    const base = {
      executablePath: '/codex',
      provider: {
        baseUrl: 'https://api.openai.com/v1',
        environment: {},
        gateway: false,
      },
      clientApp: 'app',
      codexHome: '/codex-home',
      workDir: '/work',
    };

    const withBg = getCodexCommand({ ...base, backgroundTerminals: true });
    expect(withBg).not.toContain('features.unified_exec=false');
    expect(withBg).not.toContain('features.unified_exec_tty=false');
    expect(withBg).toContain('features.multi_agent=false');

    const withSubAgents = getCodexCommand({ ...base, subAgents: true });
    expect(withSubAgents).toContain('features.unified_exec=false');
    expect(withSubAgents).toContain('features.unified_exec_tty=false');
    expect(withSubAgents).not.toContain('features.multi_agent=false');

    const withBoth = getCodexCommand({
      ...base,
      backgroundTerminals: true,
      subAgents: true,
    });
    expect(withBoth).not.toContain('features.unified_exec=false');
    expect(withBoth).not.toContain('features.unified_exec_tty=false');
    expect(withBoth).not.toContain('features.multi_agent=false');
  });
});

describe('getAppServerCommand', () => {
  test('records the process ID of the command it runs in the Codex home', () => {
    const codexHome = mkdtempSync(join(tmpdir(), "codex 'home-"));
    try {
      const pid = execFileSync('/bin/bash', [
        '-c',
        getAppServerCommand({ codexHome, command: "/bin/sh -c 'echo $$'" }),
      ])
        .toString()
        .trim();

      expect(
        JSON.parse(readFileSync(join(codexHome, 'bridge-meta.json'), 'utf8')),
      ).toEqual({ type: 'codex-app-server', pid: Number(pid) });
    } finally {
      rmSync(codexHome, { recursive: true, force: true });
    }
  });
});

describe('toToml', () => {
  test('serializes nested values with escaped strings and quoted keys', () => {
    expect(
      toToml({
        name: 'line\nbreak "quoted"',
        list: [1, true, 'x'],
        'User-Agent': 'a',
        'key with space': { nested: false },
      }),
    ).toMatchInlineSnapshot(
      `"{name="line\\nbreak \\"quoted\\"",list=[1,true,"x"],User-Agent="a","key with space"={nested=false}}"`,
    );
  });

  test('escapes control characters that TOML strings cannot hold', () => {
    expect(toToml('tab\tnul\u0000del\u007f')).toMatchInlineSnapshot(
      `""tab\\tnul\\u0000del\\u007f""`,
    );
  });
});
