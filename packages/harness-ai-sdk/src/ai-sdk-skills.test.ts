import { describe, expect, it } from 'vitest';
import {
  formatAiSdkSkillsInstructions,
  formatLoadedAiSdkSkill,
} from './ai-sdk-skills';

describe('ai-sdk-skills', () => {
  it('returns undefined when no skills are provided', () => {
    expect(formatAiSdkSkillsInstructions({ skills: [] })).toBeUndefined();
  });

  it('formats skills using the Codex CLI <skills_instructions> structure', () => {
    const formatted = formatAiSdkSkillsInstructions({
      skills: [
        {
          skill: {
            name: 'stock-price-lookup',
            description: 'Look up stock prices from local reference files.',
            content: '# Stock Price Lookup',
          },
          filePath:
            '/home/user/.ai-sdk-harness/agent-runs/s1/skills/stock-price-lookup/SKILL.md',
        },
      ],
    });

    expect(formatted).toContain('<skills_instructions>\n## Skills\n');
    expect(formatted).toContain('### Available skills\n');
    expect(formatted).toContain(
      '- stock-price-lookup: Look up stock prices from local reference files. (file: /home/user/.ai-sdk-harness/agent-runs/s1/skills/stock-price-lookup/SKILL.md)',
    );
    expect(formatted).toContain('### How to use skills\n');
    expect(formatted).toContain('call the `loadSkill` tool');
    expect(formatted?.endsWith('\n</skills_instructions>')).toBe(true);
  });

  it('formats loaded skill body using the Codex CLI <skill> wrapper', () => {
    const formatted = formatLoadedAiSdkSkill({
      resolved: {
        skill: {
          name: 'demo',
          description: 'Demo skill',
          content: '# Demo\nFollow these steps.',
        },
        filePath: '/skills/demo/SKILL.md',
      },
    });

    expect(formatted).toBe(
      '<skill>\n<name>demo</name>\n<path>/skills/demo/SKILL.md</path>\n# Demo\nFollow these steps.\n</skill>',
    );
  });
});
