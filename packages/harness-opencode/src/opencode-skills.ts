import type { HarnessV2DriveContext, HarnessV2Skill } from '@ai-sdk/harness';
import {
  harnessSessionDataDirectoryPathV2,
  resolveSandboxHomeDir,
  writeSkills,
} from '@ai-sdk/harness/utils';
import { posix } from 'node:path';

/**
 * Hydrated skill entry pairing a `HarnessV2Skill` with its materialized
 * `SKILL.md` path inside the sandbox.
 */
export type HydratedOpenCodeSkill = {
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
 * Hydrates configured turn skills into the session's sandbox data directory
 * (`<home>/.ai-sdk-harness/agent-runs/<encodedSessionId>/skills/`).
 *
 * Returns an empty array without acquiring a sandbox session when `skills` is
 * empty.
 */
export async function hydrateOpenCodeSandboxSkills(options: {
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
  abortSignal: AbortSignal;
}): Promise<ReadonlyArray<HydratedOpenCodeSkill>> {
  const { sessionId, skills, context, abortSignal } = options;
  if (skills.length === 0) {
    return [];
  }

  const { session } = await context.sandbox();
  const homeDir = await resolveSandboxHomeDir({
    sandbox: session.workspace,
    abortSignal,
  });
  const skillsRoot = harnessSessionDataDirectoryPathV2({
    homeDir,
    sessionId,
    relativePath: 'skills',
  });
  const skillsDir = posix.relative(homeDir, skillsRoot);
  await writeSkills({
    sandbox: session.workspace,
    homePath: homeDir,
    skillsDir,
    skills,
    abortSignal,
  });

  return skills.map(skill => ({
    skill,
    filePath: posix.join(skillsRoot, skill.name, 'SKILL.md'),
  }));
}
