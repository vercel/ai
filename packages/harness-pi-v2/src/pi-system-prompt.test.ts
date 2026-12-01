import {
  createSyntheticSourceInfo,
  VERSION as PI_CODING_AGENT_VERSION,
} from '@earendil-works/pi-coding-agent';
import { describe, expect, test } from 'vitest';
import {
  buildPiSystemPrompt,
  PI_SYSTEM_PROMPT_CODING_AGENT_VERSION,
} from './pi-system-prompt';

describe('buildPiSystemPrompt', () => {
  test('mirrors the installed @earendil-works/pi-coding-agent version', () => {
    expect(PI_SYSTEM_PROMPT_CODING_AGENT_VERSION).toBe(PI_CODING_AGENT_VERSION);
  });

  test('composes Pi base preamble, tools, and rules without addendum when instructions are unset', () => {
    const prompt = buildPiSystemPrompt({});

    expect(prompt).toContain(
      'You are a coding assistant running inside pi, a coding agent harness.',
    );
    expect(prompt).toContain('<tools>');
    expect(prompt).toContain('- read:');
    expect(prompt).toContain('- bash:');
    expect(prompt).toContain('<rules>');
    expect(prompt).toContain('- Be concise in your responses');
    expect(prompt).not.toContain('<addendum>');
  });

  test('appends turn instructions under <addendum> while preserving the base prompt', () => {
    const prompt = buildPiSystemPrompt({
      settings: {
        skills: [],
        tools: [],
        instructions: 'Always reply in pirate speak.',
      },
    });

    expect(prompt).toContain(
      'You are a coding assistant running inside pi, a coding agent harness.',
    );
    expect(prompt).toContain(
      '<addendum>\nAlways reply in pirate speak.\n</addendum>',
    );
  });

  test('appends hydrated skills under <skills> with location and relative-path guidance', () => {
    const filePath =
      '/home/user/.ai-sdk-harness/pi/session-1/skills/release-notes/SKILL.md';
    const prompt = buildPiSystemPrompt({
      skills: [
        {
          name: 'release-notes',
          description: 'Generate release notes.',
          filePath,
          baseDir:
            '/home/user/.ai-sdk-harness/pi/session-1/skills/release-notes',
          sourceInfo: createSyntheticSourceInfo(filePath, {
            source: 'harness',
            scope: 'user',
            origin: 'top-level',
          }),
          disableModelInvocation: false,
        },
      ],
    });

    expect(prompt).toContain('<skills>');
    expect(prompt).toContain('<available_skills>');
    expect(prompt).toContain(`<location>${filePath}</location>`);
    expect(prompt).toContain(
      "Resolve relative paths against the skill's directory (parent of SKILL.md).",
    );
  });
});
