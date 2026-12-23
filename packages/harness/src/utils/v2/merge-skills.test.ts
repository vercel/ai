import { describe, expect, test } from 'vitest';
import { mergeSkills, normalizeSkillNameKey } from './merge-skills';

describe('normalizeSkillNameKey', () => {
  test('folds ASCII case and Unicode NFKC/NFD equivalents', () => {
    expect(normalizeSkillNameKey('Deploy')).toBe(
      normalizeSkillNameKey('deploy'),
    );
    expect(normalizeSkillNameKey('caf\u00e9')).toBe(
      normalizeSkillNameKey('cafe\u0301'),
    );
    expect(normalizeSkillNameKey('SKILL\u017f')).toBe(
      normalizeSkillNameKey('skills'),
    );
    expect(normalizeSkillNameKey('de\u200cploy')).toBe(
      normalizeSkillNameKey('deploy'),
    );
    expect(normalizeSkillNameKey('\ufeffdeploy')).toBe(
      normalizeSkillNameKey('deploy'),
    );
  });
});

describe('mergeSkills', () => {
  test('prefers configured skills over case-variant and Unicode-variant workDir skills', () => {
    const configured = [
      { name: 'deploy', source: 'configured' },
      { name: 'caf\u00e9', source: 'configured' },
    ];
    const workDir = [
      { name: 'Deploy', source: 'workDir' },
      { name: 'DEPLOY', source: 'workDir' },
      { name: 'de\u200cploy', source: 'workDir' },
      { name: 'cafe\u0301', source: 'workDir' },
      { name: 'lint', source: 'workDir' },
      { name: 'LINT', source: 'workDir' },
    ];

    expect(mergeSkills({ configured, workDir })).toEqual([
      { name: 'deploy', source: 'configured' },
      { name: 'caf\u00e9', source: 'configured' },
      { name: 'lint', source: 'workDir' },
    ]);
  });

  test('deduplicates colliding configured skills keeping the first entry', () => {
    const configured = [
      { name: 'alpha', id: 1 },
      { name: 'ALPHA', id: 2 },
      { name: 'beta', id: 3 },
    ];

    expect(mergeSkills({ configured, workDir: [] })).toEqual([
      { name: 'alpha', id: 1 },
      { name: 'beta', id: 3 },
    ]);
  });
});
