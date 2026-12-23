import type { HarnessV2Skill } from '@ai-sdk/harness';
import { shellQuote, writeSkills } from '@ai-sdk/harness/utils';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { posix } from 'node:path';
import type { CodexAppServer } from './codex-app-server';
import { toToml } from './codex-command';
import { codexSkillsListResponseSchema } from './codex-protocol';

/**
 * Files of the Codex home directory that change what Codex does: its
 * configuration, instructions, command rules, hooks and skills. The model
 * can write into the sandbox, so the adapter removes them before Codex starts
 * and before each turn.
 */
const CODEX_HOME_SETTINGS = [
  'AGENTS.md',
  'AGENTS.override.md',
  'config.toml',
  'hooks.json',
  'managed_config.toml',
  'requirements.toml',
  'rules',
  'skills',
];

/**
 * Unix read-only command basenames that Codex's `is_known_safe_command`
 * auto-approves under `approvalPolicy: 'untrusted'`. Listing them in a
 * `decision = "prompt"` exec-policy rule forces Codex to send
 * `item/commandExecution/requestApproval` so every shell call goes through
 * `gateBuiltinTool()` and `builtinToolApprovalPolicy`.
 */
const CODEX_SAFE_SHELL_COMMANDS = [
  'base64',
  'cat',
  'cd',
  'cut',
  'echo',
  'expr',
  'false',
  'find',
  'git',
  'grep',
  'head',
  'id',
  'ls',
  'nl',
  'numfmt',
  'paste',
  'pwd',
  'rev',
  'rg',
  'sed',
  'seq',
  'stat',
  'tac',
  'tail',
  'tr',
  'true',
  'uname',
  'uniq',
  'wc',
  'which',
  'whoami',
] as const;

/**
 * Exec-policy rule written to `$CODEX_HOME/rules/require-approval.rules` so
 * Codex asks the host for approval on every shell command.
 */
export const CODEX_REQUIRE_APPROVAL_RULES = `prefix_rule(\n  pattern = [${JSON.stringify(CODEX_SAFE_SHELL_COMMANDS)}],\n  decision = "prompt",\n)\n`;

/**
 * Writes `$CODEX_HOME/rules/require-approval.rules` into the sandbox.
 */
async function writeCodexApprovalRules(options: {
  sandboxSession: SandboxSession;
  codexHomePath: string;
  abortSignal: AbortSignal;
}): Promise<void> {
  await options.sandboxSession.writeTextFile({
    path: posix.join(options.codexHomePath, 'rules', 'require-approval.rules'),
    content: CODEX_REQUIRE_APPROVAL_RULES,
    abortSignal: options.abortSignal,
  });
}

/**
 * Codex home directory of a session.
 */
export type CodexHome = {
  /**
   * Path of the directory, as Codex gets it.
   */
  path: string;

  /**
   * Path of the directory without symlinks, as Codex reports skill paths.
   */
  canonicalPath: string;

  /**
   * Whether `bridge-meta.json` indicates a previous app-server process may
   * still be running (or could not be verified as exited).
   */
  previousBridgeRunning: boolean;
};

const BRIDGE_ALIVE_MARKER = 'bridge-alive';

/*
 * Checks inside the single `resetCodexHome` shell command whether a previously
 * recorded `bridge-meta.json` PID is still alive. When no metadata file exists
 * or the PID has already exited, the caller can skip `stopPreviousBridge`
 * without issuing separate `readFile` and `/proc/<pid>/cmdline` RPCs. Any
 * unreadable/malformed metadata fails safe by printing `bridge-alive`.
 */
const CHECK_PREVIOUS_BRIDGE_ALIVE = [
  'if [ -e bridge-meta.json ]; then',
  '  _meta=$(cat bridge-meta.json 2>/dev/null || true)',
  `  _pid=$(printf '%s' "$_meta" | sed -n 's/.*"pid"[[:space:]]*:[[:space:]]*\\([0-9][0-9]*\\).*/\\1/p')`,
  '  if [ -z "$_pid" ] || [ -e "/proc/$_pid" ] || kill -0 "$_pid" 2>/dev/null; then',
  `    printf '%s\\n' '${BRIDGE_ALIVE_MARKER}'`,
  '  fi',
  'fi',
].join('\n');

/**
 * Creates the Codex home directory of a session and removes the settings
 * files in it.
 */
export async function resetCodexHome(options: {
  /**
   * Sandbox of the directory.
   */
  sandboxSession: SandboxSession;

  /**
   * Path of the directory.
   */
  path: string;

  /**
   * Aborts the reset.
   */
  abortSignal: AbortSignal;
}): Promise<CodexHome> {
  const { sandboxSession, path, abortSignal } = options;
  const result = await sandboxSession.run({
    command: [
      `mkdir -p -- ${shellQuote(path)}`,
      `cd -- ${shellQuote(path)}`,
      `rm -rf -- ${CODEX_HOME_SETTINGS.map(file => shellQuote(file)).join(' ')}`,
      'mkdir -p -- rules',
      CHECK_PREVIOUS_BRIDGE_ALIVE,
      'pwd -P',
    ].join(' && '),
    maxOutputLength: 8192,
    abortSignal,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to prepare the Codex home directory (exit ${result.exitCode}): ${(result.stderr || result.stdout).slice(0, 1024)}`,
    );
  }
  await writeCodexApprovalRules({
    sandboxSession,
    codexHomePath: path,
    abortSignal,
  });
  const lines = result.stdout.replace(/\n$/, '').split('\n');
  const canonicalPath = lines.at(-1) ?? '';
  const previousBridgeRunning = lines
    .slice(0, -1)
    .includes(BRIDGE_ALIVE_MARKER);
  return { path, canonicalPath, previousBridgeRunning };
}

/**
 * Gives Codex the skills of a turn and its bundled skills. The skills are
 * written into the Codex home directory anew, where Codex reinstalls its
 * bundled skills when it lists the skills, and every other skill Codex finds,
 * such as those of the work directory or the sandbox user, is turned off in
 * its configuration, which Codex reloads into the running thread. So is a
 * bundled skill whose name one of the turn's skills uses. Codex cannot be
 * kept from looking for skills in the work directory, so the skills it finds
 * are listed again after the reload, and the turn fails if one of them is
 * still on.
 */
export async function hydrateCodexSandboxSkills(options: {
  /**
   * App-server of the drive.
   */
  server: CodexAppServer;

  /**
   * Sandbox of the Codex home directory.
   */
  sandboxSession: SandboxSession;

  /**
   * Codex home directory of the session.
   */
  codexHome: CodexHome;

  /**
   * Working directory of the thread.
   */
  workDir: string;

  /**
   * Skills of the turn.
   */
  skills: ReadonlyArray<HarnessV2Skill>;

  /**
   * Aborts the preparation.
   */
  abortSignal: AbortSignal;
}): Promise<void> {
  const { server, sandboxSession, codexHome, workDir, skills, abortSignal } =
    options;
  const removal = await sandboxSession.run({
    command: `cd -- ${shellQuote(codexHome.path)} && rm -rf -- ${CODEX_HOME_SETTINGS.map(file => shellQuote(file)).join(' ')} && mkdir -p -- rules`,
    maxOutputLength: 8192,
    abortSignal,
  });
  if (removal.exitCode !== 0) {
    throw new Error(
      `Failed to reset the Codex skills (exit ${removal.exitCode}): ${(removal.stderr || removal.stdout).slice(0, 1024)}`,
    );
  }
  await writeCodexApprovalRules({
    sandboxSession,
    codexHomePath: codexHome.path,
    abortSignal,
  });
  if (skills.length > 0) {
    await writeSkills({
      sandbox: sandboxSession,
      homePath: codexHome.path,
      skillsDir: 'skills',
      skills,
      abortSignal,
      invalidSkillNameMessage: ({ name }) =>
        `Invalid Codex skill name: ${name}`,
      invalidSkillFilePathMessage: ({ skillName, filePath }) =>
        `Invalid Codex skill file path for ${skillName}: ${filePath}`,
      trailingNewline: true,
    });
  }

  const allowed = new Set(
    skills.map(skill =>
      posix.join(codexHome.canonicalPath, 'skills', skill.name, 'SKILL.md'),
    ),
  );
  const names = new Set(skills.map(skill => skill.name));
  const bundled = `${posix.join(codexHome.canonicalPath, 'skills', '.system')}/`;
  const listSkills = async () => {
    const response = codexSkillsListResponseSchema.parse(
      await server.request({
        method: 'skills/list',
        params: { cwds: [workDir], forceReload: true },
      }),
    );
    return response.data
      .flatMap(entry => entry.skills)
      .filter(
        skill =>
          !allowed.has(skill.path) &&
          (!skill.path.startsWith(bundled) || names.has(skill.name)),
      );
  };

  const others = await listSkills();
  await sandboxSession.writeTextFile({
    path: posix.join(codexHome.path, 'config.toml'),
    content: `[skills]\nconfig = ${toToml(others.map(skill => ({ path: skill.path, enabled: false })))}\n`,
    abortSignal,
  });
  await server.request({
    method: 'config/batchWrite',
    params: { edits: [], reloadUserConfig: true },
  });

  const enabled = (await listSkills()).find(skill => skill.enabled);
  if (enabled != null) {
    throw new Error(
      `Codex did not turn off the skill at ${enabled.path}, which the session does not have.`,
    );
  }
}
