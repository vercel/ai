import type { HarnessV2Skill } from '@ai-sdk/harness';
import {
  harnessSessionDataDirectoryPathV2,
  runBoundedSandboxCommand,
  shellQuote,
  writeSkills,
} from '@ai-sdk/harness/utils';
import type { Experimental_SandboxWorkspace as SandboxWorkspace } from '@ai-sdk/provider-utils';
import { posix } from 'node:path';

/**
 * Name of the plugin that carries the session's skills. Claude Code names its
 * skills `harness:<skill>`.
 */
export const SKILLS_PLUGIN_NAME = 'harness';

/**
 * Skills of a turn, as Claude Code loads them.
 */
export type ClaudeCodeSkills = {
  /**
   * Absolute path of the plugin directory in the sandbox.
   */
  pluginPath: string;
};

/**
 * Writes the skills of a turn into a Claude Code plugin in the session's
 * harness state directory. Claude Code discovers loose skill directories only
 * through its settings sources, which the adapter does not load, so that
 * nothing in the sandbox can change how the host gates tool calls; a plugin
 * passed with the query loads without them. The plugin directory is created
 * anew before each query: Claude Code also loads hooks, MCP servers, commands
 * and agents from a plugin, and the model can write into the sandbox, so
 * nothing but the skills may be in it when Claude Code starts. Returns
 * nothing without skills.
 */
export async function hydrateClaudeCodeSandboxSkills(options: {
  /**
   * Sandbox workspace the skills are written to.
   */
  workspace: SandboxWorkspace;

  /**
   * Home directory of the sandbox.
   */
  sandboxHomeDir: string;

  /**
   * ID of the session the skills belong to.
   */
  sessionId: string;

  /**
   * Skills of the turn.
   */
  skills: ReadonlyArray<HarnessV2Skill>;

  /**
   * Aborts the writes.
   */
  abortSignal: AbortSignal;
}): Promise<ClaudeCodeSkills | undefined> {
  const { workspace, sandboxHomeDir, sessionId, skills, abortSignal } = options;
  if (skills.length === 0) return undefined;

  const pluginPath = harnessSessionDataDirectoryPathV2({
    homeDir: sandboxHomeDir,
    sessionId,
    relativePath: 'claude-code-plugin',
  });
  const removal = await runBoundedSandboxCommand({
    workspace,
    command: `rm -rf -- ${shellQuote(pluginPath)}`,
    maxOutputLength: 8192,
    abortSignal,
  });
  if (removal.exitCode !== 0) {
    const detail = (removal.stderr || removal.stdout).slice(0, 1024);
    throw new Error(
      `Failed to reset the Claude Code skills plugin (exit ${removal.exitCode}): ${detail}`,
    );
  }
  await writeSkills({
    sandbox: workspace,
    homePath: sandboxHomeDir,
    skillsDir: posix.relative(sandboxHomeDir, posix.join(pluginPath, 'skills')),
    skills,
    abortSignal,
    invalidSkillNameMessage: ({ name }) =>
      `Invalid Claude Code skill name: ${name}`,
    invalidSkillFilePathMessage: ({ skillName, filePath }) =>
      `Invalid Claude Code skill file path for ${skillName}: ${filePath}`,
    trailingNewline: true,
  });
  await workspace.writeFiles({
    files: [
      {
        path: posix.join(pluginPath, '.claude-plugin', 'plugin.json'),
        content: `${JSON.stringify({ name: SKILLS_PLUGIN_NAME })}\n`,
      },
    ],
    abortSignal,
  });

  return { pluginPath };
}
