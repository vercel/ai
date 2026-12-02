/**
 * Normalized work-directory trust policy passed to `HarnessV2` adapters via
 * `HarnessV2DriveContext`.
 *
 * Every flag defaults to `false`: when a flag is `false`, the adapter must
 * ignore the corresponding files in the session's `workDir` even if present.
 */
export type HarnessV2TrustPolicy = {
  /**
   * Whether to discover and incorporate agent instruction files (such as
   * `AGENTS.md`) from the session's `workDir`.
   */
  readonly workDirAgentInstructions: boolean;

  /**
   * Whether to discover and incorporate agent skills (such as
   * `.agents/skills/`) from the session's `workDir`.
   */
  readonly workDirAgentSkills: boolean;

  /**
   * Whether to discover and apply harness-specific settings files (such as
   * `.claude/settings.json`) from the session's `workDir`.
   */
  readonly workDirHarnessSettings: boolean;
};
