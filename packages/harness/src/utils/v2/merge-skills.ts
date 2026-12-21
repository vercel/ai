/**
 * Normalizes a skill name or relative skill file path into a case-folded,
 * NFKC-normalized comparison key (stripping default-ignorable code points) so
 * collisions are detected consistently on case-insensitive and
 * Unicode-normalizing filesystems.
 */
export function normalizeSkillNameKey(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .toLowerCase()
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKC');
}

/**
 * Merges configured skills with work-directory skills so configured skills
 * take precedence on case-insensitive name collisions, preserving original
 * ordering and deduplicating within each group (first entry wins).
 */
export function mergeSkills<SKILL extends { readonly name: string }>(options: {
  /**
   * Skills explicitly configured on the harness/agent (highest precedence).
   */
  readonly configured: readonly SKILL[];

  /**
   * Skills discovered in the sandbox work directory.
   */
  readonly workDir: readonly SKILL[];
}): SKILL[] {
  const seen = new Set<string>();
  const merged: SKILL[] = [];

  for (const skill of options.configured) {
    const key = normalizeSkillNameKey(skill.name);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(skill);
  }
  for (const skill of options.workDir) {
    const key = normalizeSkillNameKey(skill.name);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(skill);
  }

  return merged;
}
