import type { HarnessV2Skill } from '@ai-sdk/harness';
import {
  harnessSessionDataDirectoryPathV2,
  writeSkills,
} from '@ai-sdk/harness/utils';
import {
  createSyntheticSourceInfo,
  type Skill,
} from '@earendil-works/pi-coding-agent';
import { posix } from 'node:path';
import type { PiToolSandbox } from './pi-builtin-tools';

/**
 * Hydrates turn skills into the session's sandbox directory
 * (`<home>/.ai-sdk-harness/agent-runs/<encodedSessionId>/skills/`) and
 * returns Pi `Skill` descriptors pointing at each materialized `SKILL.md`.
 *
 * Returns an empty array without touching `getToolSandbox` when no skills are
 * configured.
 */
export async function hydratePiSandboxSkills(options: {
  /**
   * Session identifier used to scope the hydrated skills directory.
   */
  sessionId: string;

  /**
   * Skills declared for the current turn.
   */
  skills: ReadonlyArray<HarnessV2Skill>;

  /**
   * Lazy resolver for the sandbox session and resolved home directory.
   */
  getToolSandbox: () => Promise<PiToolSandbox>;

  /**
   * Abort signal for sandbox writes.
   */
  abortSignal: AbortSignal;
}): Promise<Skill[]> {
  const { sessionId, skills, getToolSandbox, abortSignal } = options;
  if (skills.length === 0) return [];
  const { session, home } = await getToolSandbox();
  const skillsRoot = harnessSessionDataDirectoryPathV2({
    homeDir: home,
    sessionId,
    relativePath: 'skills',
  });
  await writeSkills({
    sandbox: session.workspace,
    homePath: home,
    skillsDir: posix.relative(home, skillsRoot),
    skills,
    abortSignal,
  });
  return skills.map(skill => {
    const baseDir = posix.join(skillsRoot, skill.name);
    const filePath = posix.join(baseDir, 'SKILL.md');
    return {
      name: skill.name,
      description: skill.description,
      filePath,
      baseDir,
      sourceInfo: createSyntheticSourceInfo(filePath, {
        source: 'harness',
        scope: 'user',
        origin: 'top-level',
      }),
      disableModelInvocation: false,
    };
  });
}
