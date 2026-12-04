import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2Skill,
  type HarnessV2TrustPolicy,
} from '@ai-sdk/harness';
import {
  readWorkDirInstructionsV2,
  readWorkDirSkillsV2,
} from '@ai-sdk/harness/utils';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';

/**
 * Instruction files of the work directory, in the order Claude Code reads
 * them: its own `CLAUDE.md` files, then the cross-harness `AGENTS.md`.
 */
const WORK_DIR_INSTRUCTION_FILES = [
  'CLAUDE.md',
  '.claude/CLAUDE.md',
  'AGENTS.md',
];

/**
 * Skill directories of the work directory: Claude Code's own, then the
 * cross-harness one.
 */
const WORK_DIR_SKILL_DIRECTORIES = ['.claude/skills', '.agents/skills'];

/**
 * Files of the work directory that the trust policy lets Claude Code use.
 */
export type ClaudeCodeWorkDirResources = {
  /**
   * Instruction files, by path relative to the work directory, without empty
   * files and files whose content an earlier file already has.
   */
  instructions: Array<{
    /**
     * Path of the file, relative to the work directory.
     */
    path: string;

    /**
     * Content of the file.
     */
    content: string;
  }>;

  /**
   * Skills, without later skills of the same name.
   */
  skills: HarnessV2Skill[];
};

/**
 * Rejects a trust policy the adapter cannot follow. Claude Code reads its
 * settings files only through its `project` and `local` settings sources,
 * which also load `CLAUDE.md`, skills, subagents and commands of the work
 * directory, so trusting the settings files alone is not possible. The
 * adapter keeps those sources off.
 */
export function assertSupportedTrustPolicy(
  trustPolicy: HarnessV2TrustPolicy,
): void {
  if (trustPolicy.workDirHarnessSettings) {
    throw new HarnessCapabilityUnsupportedError({
      message:
        "Harness 'claude-code' does not support `sandboxConfig.trustPolicy.workDirHarnessSettings`: Claude Code loads `.claude/settings.json` only together with the work directory's `CLAUDE.md`, skills, subagents and commands, which the other trust policy flags control.",
      harnessId: 'claude-code',
    });
  }
}

/**
 * Reads the instruction files and skills of the work directory that the
 * trust policy allows. Claude Code itself reads nothing from the work
 * directory, because the adapter keeps its settings sources off, so these are
 * the only work directory files it sees. The reads follow symlinks only
 * within the work directory.
 */
export async function loadClaudeCodeWorkDirResources(options: {
  /**
   * Sandbox session scoped to the work directory.
   */
  sandboxSession: SandboxSession;

  /**
   * Trust policy of the drive.
   */
  trustPolicy: HarnessV2TrustPolicy;

  /**
   * Aborts the reads.
   */
  abortSignal: AbortSignal;
}): Promise<ClaudeCodeWorkDirResources> {
  const { sandboxSession, trustPolicy, abortSignal } = options;
  const resources: ClaudeCodeWorkDirResources = {
    instructions: [],
    skills: [],
  };

  if (trustPolicy.workDirAgentInstructions) {
    const files = await readWorkDirInstructionsV2({
      sandboxSession,
      filePaths: WORK_DIR_INSTRUCTION_FILES,
      abortSignal,
    });
    const contents = new Set<string>();
    for (const path of WORK_DIR_INSTRUCTION_FILES) {
      const content = files[path];
      if (content == null || content.trim().length === 0) continue;
      if (contents.has(content)) continue;
      contents.add(content);
      resources.instructions.push({ path, content });
    }
  }

  if (trustPolicy.workDirAgentSkills) {
    const skillsByDirectory = await readWorkDirSkillsV2({
      sandboxSession,
      directoryPaths: WORK_DIR_SKILL_DIRECTORIES,
      includeReferenceFiles: true,
      abortSignal,
    });
    const names = new Set<string>();
    for (const directory of WORK_DIR_SKILL_DIRECTORIES) {
      for (const skill of skillsByDirectory[directory] ?? []) {
        if (names.has(skill.name)) continue;
        names.add(skill.name);
        resources.skills.push(skill);
      }
    }
  }

  return resources;
}
