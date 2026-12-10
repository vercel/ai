import path from 'node:path';
import type { HarnessV2DriveContext, HarnessV2Skill } from '@ai-sdk/harness';
import {
  harnessSessionDataDirectoryPathV2,
  resolveSandboxHomeDir,
  writeSkills,
} from '@ai-sdk/harness/utils';

const SKILLS_INTRO_WITH_ABSOLUTE_PATHS =
  'A skill is a set of local instructions to follow that is stored in a `SKILL.md` file. Below is the list of skills that can be used. Each entry includes a name, description, and file path so you can open the source for full instructions when using a specific skill.';

const SKILLS_HOW_TO_USE_WITH_ABSOLUTE_PATHS = `- Discovery: The list above is the skills available in this session (name + description + file path). Skill bodies live on disk at the listed paths.
- Trigger rules: If the user names a skill (with \`$SkillName\` or plain text) OR the task clearly matches a skill's description shown above, you must use that skill for that turn. Multiple mentions mean use them all. Do not carry skills across turns unless re-mentioned.
- Missing/blocked: If a named skill isn't in the list or the path can't be read, say so briefly and continue with the best fallback.
- How to use a skill (progressive disclosure):
  1) After deciding to use a skill, call the \`loadSkill\` tool with the skill's name (or open its \`SKILL.md\`). Read only enough to follow the workflow.
  2) When \`SKILL.md\` references relative paths (e.g., \`scripts/foo.py\`), resolve them relative to the skill directory listed above first, and only consider other paths if needed.
  3) If \`SKILL.md\` points to extra folders such as \`references/\`, load only the specific files needed for the request; don't bulk-load everything.
  4) If \`scripts/\` exist, prefer running or patching them instead of retyping large code blocks.
  5) If \`assets/\` or templates exist, reuse them instead of recreating from scratch.
- Coordination and sequencing:
  - If multiple skills apply, choose the minimal set that covers the request and state the order you'll use them.
  - Announce which skill(s) you're using and why (one short line). If you skip an obvious skill, say why.
- Context hygiene:
  - Keep context small: summarize long sections instead of pasting them; only load extra files when needed.
  - Avoid deep reference-chasing: prefer opening only files directly linked from \`SKILL.md\` unless you're blocked.
  - When variants exist (frameworks, providers, domains), pick only the relevant reference file(s) and note that choice.
- Safety and fallback: If a skill can't be applied cleanly (missing files, unclear instructions), state the issue, pick the next-best approach, and continue.`;

/**
 * Resolved skill entry pairing a `HarnessV2Skill` with its hydrated `SKILL.md`
 * path inside the sandbox.
 */
export type ResolvedAiSdkSkill = {
  /**
   * Original skill definition from `HarnessV2TurnSettings.skills`.
   */
  readonly skill: HarnessV2Skill;

  /**
   * Absolute POSIX path to the hydrated `SKILL.md` file in the sandbox.
   */
  readonly filePath: string;
};

/**
 * Hydrates turn skills into the session's sandbox data directory when skills
 * are present, returning each skill paired with its `SKILL.md` path.
 *
 * Skips acquiring a sandbox session when `skills` is empty.
 */
export async function hydrateAiSdkSandboxSkills(options: {
  /**
   * Current session identifier.
   */
  sessionId: string;

  /**
   * Skills declared for the current turn.
   */
  skills: ReadonlyArray<HarnessV2Skill>;

  /**
   * Drive context used to acquire the sandbox session.
   */
  context: HarnessV2DriveContext;

  /**
   * Abort signal for sandbox operations.
   */
  abortSignal?: AbortSignal;
}): Promise<ReadonlyArray<ResolvedAiSdkSkill>> {
  const { sessionId, skills, context, abortSignal } = options;
  if (skills.length === 0) {
    return [];
  }

  const { session: sandbox } = await context.sandbox();
  const homePath = await resolveSandboxHomeDir({ sandbox, abortSignal });
  const sessionDataDir = harnessSessionDataDirectoryPathV2({
    homeDir: homePath,
    sessionId,
  });
  const skillsRootDir = path.posix.join(sessionDataDir, 'skills');
  const skillsDir = path.posix.relative(homePath, skillsRootDir);

  await writeSkills({
    sandbox,
    homePath,
    skillsDir,
    skills,
    abortSignal,
  });

  return skills.map(skill => ({
    skill,
    filePath: path.posix
      .join(skillsRootDir, skill.name, 'SKILL.md')
      .replace(/\\/g, '/'),
  }));
}

/**
 * Formats available skills into the `<skills_instructions>` block mirroring
 * Codex CLI's absolute-path skill prompt format.
 *
 * Returns `undefined` when `skills` is empty.
 */
export function formatAiSdkSkillsInstructions(options: {
  /**
   * Resolved skills with their hydrated `SKILL.md` paths.
   */
  skills: ReadonlyArray<ResolvedAiSdkSkill>;
}): string | undefined {
  const { skills } = options;
  if (skills.length === 0) {
    return undefined;
  }

  const skillLines = skills.map(({ skill, filePath }) => {
    const normalizedPath = filePath.replace(/\\/g, '/');
    const description = skill.description.trim();
    return description.length > 0
      ? `- ${skill.name}: ${description} (file: ${normalizedPath})`
      : `- ${skill.name}: (file: ${normalizedPath})`;
  });

  const body = [
    '## Skills',
    SKILLS_INTRO_WITH_ABSOLUTE_PATHS,
    '### Available skills',
    ...skillLines,
    '### How to use skills',
    SKILLS_HOW_TO_USE_WITH_ABSOLUTE_PATHS,
  ].join('\n');

  return `<skills_instructions>\n${body}\n</skills_instructions>`;
}

/**
 * Escapes double quotes and angle brackets in XML attribute values.
 */
function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Formats work directory instruction files (such as `AGENTS.md`) loaded under
 * `trustPolicy.workDirAgentInstructions` into a system prompt section.
 *
 * Returns `undefined` when no non-empty instruction files were found.
 */
export function formatWorkDirInstructions(options: {
  /**
   * Map of relative file path to file content from `readWorkDirInstructionsV2`.
   */
  files: Readonly<Record<string, string>>;
}): string | undefined {
  const entries = Object.entries(options.files)
    .map(([filePath, content]) => ({
      filePath: filePath.replace(/\\/g, '/'),
      content: content.trim(),
    }))
    .filter(entry => entry.content.length > 0);

  if (entries.length === 0) {
    return undefined;
  }

  const blocks = entries.map(
    entry =>
      `<project-rules from="${escapeXmlAttr(entry.filePath)}">\n${entry.content}\n</project-rules>`,
  );

  return [
    '<project-instructions-guidance>',
    'Direct user instructions take precedence over project instructions. When project instructions conflict, follow the narrowest applicable project scope.',
    '</project-instructions-guidance>',
    ...blocks,
  ].join('\n\n');
}

/**
 * Merges configured turn skills with work directory skills discovered under
 * `trustPolicy.workDirAgentSkills`. Configured skills take precedence on name
 * collision.
 */
export function mergeResolvedAiSdkSkills(options: {
  /**
   * Explicitly configured skills hydrated from `HarnessV2TurnSettings.skills`.
   */
  configured: ReadonlyArray<ResolvedAiSdkSkill>;

  /**
   * Skills discovered from the sandbox work directory.
   */
  workDir: ReadonlyArray<ResolvedAiSdkSkill>;
}): ReadonlyArray<ResolvedAiSdkSkill> {
  if (options.workDir.length === 0) {
    return options.configured;
  }
  if (options.configured.length === 0) {
    return options.workDir;
  }

  const configuredNames = new Set(
    options.configured.map(entry => entry.skill.name),
  );
  return [
    ...options.configured,
    ...options.workDir.filter(entry => !configuredNames.has(entry.skill.name)),
  ];
}

/**
 * Formats a loaded skill body for model consumption, mirroring Codex CLI's
 * `<skill>` wrapper so the model sees the skill name, path, and full content.
 */
export function formatLoadedAiSdkSkill(options: {
  /**
   * Resolved skill to format.
   */
  resolved: ResolvedAiSdkSkill;
}): string {
  const { resolved } = options;
  return [
    '<skill>',
    `<name>${resolved.skill.name}</name>`,
    `<path>${resolved.filePath}</path>`,
    resolved.skill.content,
    '</skill>',
  ].join('\n');
}
