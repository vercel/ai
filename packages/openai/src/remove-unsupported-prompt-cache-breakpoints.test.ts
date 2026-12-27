import type { LanguageModelV4Prompt, SharedV4Warning } from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';
import { removeUnsupportedPromptCacheBreakpoints } from './remove-unsupported-prompt-cache-breakpoints';

const promptCacheBreakpoint = { mode: 'explicit' } as const;

function createPrompt(providerOptionsName = 'openai'): LanguageModelV4Prompt {
  const providerOptions = { [providerOptionsName]: { promptCacheBreakpoint } };

  return [
    { role: 'system', content: 'Instructions', providerOptions },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'Hello', providerOptions },
        {
          type: 'file',
          mediaType: 'image/png',
          data: { type: 'data', data: 'AAECAw==' },
          providerOptions: {
            [providerOptionsName]: {
              imageDetail: 'low',
              promptCacheBreakpoint,
            },
          },
        },
      ],
    },
    {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Hi', providerOptions },
        {
          type: 'tool-call',
          toolCallId: 'call_1',
          toolName: 'lookup',
          input: {},
        },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call_1',
          toolName: 'lookup',
          output: { type: 'text', value: 'result', providerOptions },
          providerOptions,
        },
        {
          type: 'tool-result',
          toolCallId: 'call_2',
          toolName: 'lookup',
          output: {
            type: 'content',
            value: [{ type: 'text', text: 'result', providerOptions }],
          },
        },
      ],
    },
  ];
}

const unsupportedWarning: SharedV4Warning = {
  type: 'unsupported',
  feature: 'promptCacheBreakpoint',
  details:
    'This model does not support prompt cache breakpoints, so they were not sent.',
};

describe('removeUnsupportedPromptCacheBreakpoints', () => {
  it.each([
    ['true', true],
    ['unknown', 'unknown'],
    ['conditional', { condition: 'Only in explicit mode.' }],
  ] as const)(
    'should return the prompt as is when support is %s',
    (_, support) => {
      const prompt = createPrompt();
      const warnings: SharedV4Warning[] = [];

      const result = removeUnsupportedPromptCacheBreakpoints({
        prompt,
        providerOptionsNames: ['openai'],
        support,
        warnings,
      });

      expect(result).toBe(prompt);
      expect(warnings).toStrictEqual([]);
    },
  );

  it('should remove every breakpoint and warn once when unsupported', () => {
    const prompt = createPrompt();
    const warnings: SharedV4Warning[] = [];

    const result = removeUnsupportedPromptCacheBreakpoints({
      prompt,
      providerOptionsNames: ['openai'],
      support: false,
      warnings,
    });

    const providerOptions = { openai: {} };
    expect(result).toStrictEqual([
      { role: 'system', content: 'Instructions', providerOptions },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Hello', providerOptions },
          {
            type: 'file',
            mediaType: 'image/png',
            data: { type: 'data', data: 'AAECAw==' },
            providerOptions: { openai: { imageDetail: 'low' } },
          },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Hi', providerOptions },
          {
            type: 'tool-call',
            toolCallId: 'call_1',
            toolName: 'lookup',
            input: {},
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call_1',
            toolName: 'lookup',
            output: { type: 'text', value: 'result', providerOptions },
            providerOptions,
          },
          {
            type: 'tool-result',
            toolCallId: 'call_2',
            toolName: 'lookup',
            output: {
              type: 'content',
              value: [{ type: 'text', text: 'result', providerOptions }],
            },
          },
        ],
      },
    ]);
    expect(warnings).toStrictEqual([unsupportedWarning]);
    // the original prompt is left untouched
    expect(prompt).toStrictEqual(createPrompt());
  });

  it('should remove breakpoints under every given key', () => {
    const warnings: SharedV4Warning[] = [];

    const result = removeUnsupportedPromptCacheBreakpoints({
      prompt: [
        {
          role: 'system',
          content: 'Instructions',
          providerOptions: {
            azure: { promptCacheBreakpoint },
            openai: { promptCacheBreakpoint },
          },
        },
      ],
      providerOptionsNames: ['azure', 'openai'],
      support: false,
      warnings,
    });

    expect(result).toStrictEqual([
      {
        role: 'system',
        content: 'Instructions',
        providerOptions: { azure: {}, openai: {} },
      },
    ]);
    expect(warnings).toStrictEqual([unsupportedWarning]);
  });

  it('should keep breakpoints under other keys', () => {
    const prompt = createPrompt('other');
    const warnings: SharedV4Warning[] = [];

    const result = removeUnsupportedPromptCacheBreakpoints({
      prompt,
      providerOptionsNames: ['openai'],
      support: false,
      warnings,
    });

    expect(result).toBe(prompt);
    expect(warnings).toStrictEqual([]);
  });

  it('should not warn when the prompt has no breakpoint', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Hello',
            providerOptions: { openai: { imageDetail: 'low' } },
          },
        ],
      },
    ];
    const warnings: SharedV4Warning[] = [];

    const result = removeUnsupportedPromptCacheBreakpoints({
      prompt,
      providerOptionsNames: ['openai'],
      support: false,
      warnings,
    });

    expect(result).toBe(prompt);
    expect(warnings).toStrictEqual([]);
  });
});
