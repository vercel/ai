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
 * Instruction files of the work directory, in the order Codex picks them:
 * `AGENTS.override.md` replaces `AGENTS.md`.
 */
const WORK_DIR_INSTRUCTION_FILES = ['AGENTS.override.md', 'AGENTS.md'];

/**
 * Skill directories of the work directory: the cross-harness one, then
 * Codex's own.
 */
const WORK_DIR_SKILL_DIRECTORIES = ['.agents/skills', '.codex/skills'];

/**
 * Files of the work directory that the trust policy lets Codex use.
 */
export type CodexWorkDirResources = {
  /**
   * Instruction file, unless the work directory has none or the trust policy
   * does not allow it.
   */
  instructions?: {
    /**
     * Path of the file, relative to the work directory.
     */
    path: string;

    /**
     * Content of the file.
     */
    content: string;
  };

  /**
   * Skills, without later skills of the same name.
   */
  skills: HarnessV2Skill[];
};

/**
 * Rejects a trust policy the adapter cannot follow. Codex's settings files
 * of the work directory, `.codex/config.toml` and `.codex/rules`, can change
 * the model provider and run commands without an approval request, which the
 * adapter must keep in its own hands.
 */
export function assertSupportedTrustPolicy(
  trustPolicy: HarnessV2TrustPolicy,
): void {
  if (trustPolicy.workDirHarnessSettings) {
    throw new HarnessCapabilityUnsupportedError({
      message:
        "Harness 'codex' does not support `sandboxConfig.trustPolicy.workDirHarnessSettings`: Codex's `.codex/config.toml` and `.codex/rules` can change the model provider and run commands without an approval request.",
      harnessId: 'codex',
    });
  }
}

/**
 * Reads the instruction file and skills of the work directory that the trust
 * policy allows. Codex itself reads neither from the work directory, so these
 * are the only work directory files it sees. The reads follow symlinks only
 * within the work directory.
 */
export async function loadCodexWorkDirResources(options: {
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
}): Promise<CodexWorkDirResources> {
  const { sandboxSession, trustPolicy, abortSignal } = options;
  const resources: CodexWorkDirResources = { skills: [] };

  if (trustPolicy.workDirAgentInstructions) {
    const files = await readWorkDirInstructionsV2({
      sandboxSession,
      filePaths: WORK_DIR_INSTRUCTION_FILES,
      abortSignal,
    });
    const path = WORK_DIR_INSTRUCTION_FILES.find(
      file => (files[file]?.trim().length ?? 0) > 0,
    );
    if (path != null) resources.instructions = { path, content: files[path]! };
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
