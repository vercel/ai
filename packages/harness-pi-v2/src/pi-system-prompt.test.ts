import { VERSION as PI_CODING_AGENT_VERSION } from '@earendil-works/pi-coding-agent';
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
});
