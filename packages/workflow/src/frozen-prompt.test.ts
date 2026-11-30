import type { LanguageModelV4Prompt } from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';
import {
  createPromptFreezer,
  isFrozenPrompt,
  runWithStoredPrompt,
  unfrozenCopy,
} from './frozen-prompt.js';
import type { ModelCallResult } from './model-call.js';

function conversation(): LanguageModelV4Prompt {
  return [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: [{ type: 'text', text: 'What is the weather?' }] },
  ];
}

const toolCallMessage: LanguageModelV4Prompt[number] = {
  role: 'assistant',
  content: [
    { type: 'tool-call', toolCallId: 'call-1', toolName: 'weather', input: {} },
  ],
};

function isDeeplyFrozen(value: unknown): boolean {
  return (
    value === null ||
    typeof value !== 'object' ||
    ArrayBuffer.isView(value) ||
    (Object.isFrozen(value) && Object.values(value).every(isDeeplyFrozen))
  );
}

function modelCallResult(
  toolCalls: Array<{ providerExecuted?: boolean }>,
): ModelCallResult {
  return {
    toolCalls: toolCalls.map((toolCall, index) => ({
      type: 'tool-call' as const,
      toolCallId: `call-${index}`,
      toolName: 'weather',
      input: {},
      ...toolCall,
    })),
    finish: undefined,
    raw: { content: [], reasoning: [] },
    providerExecutedToolResults: new Map(),
  };
}

describe('createPromptFreezer', () => {
  it('makes a deeply frozen copy and leaves the prompt as it is', () => {
    const prompt = conversation();
    const frozen = createPromptFreezer().freeze(prompt);

    expect(frozen).toEqual(prompt);
    expect(frozen).not.toBe(prompt);
    expect(isDeeplyFrozen(frozen)).toBe(true);
    expect(isDeeplyFrozen(prompt)).toBe(false);
    expect(Object.isFrozen(prompt[1])).toBe(false);
  });

  it('keeps the frozen messages of a prompt that grew', () => {
    const freezer = createPromptFreezer();
    const prompt = conversation();
    const before = freezer.freeze(prompt);

    prompt.push(toolCallMessage);
    const after = freezer.freeze(prompt);

    expect(after).toEqual(prompt);
    before.forEach((message, index) => expect(after[index]).toBe(message));
  });

  it('returns the same value for a prompt that did not change', () => {
    const freezer = createPromptFreezer();
    const prompt = conversation();

    expect(freezer.freeze(prompt)).toBe(freezer.freeze(prompt));
  });

  it('copies a message again after it was changed in place', () => {
    const freezer = createPromptFreezer();
    const prompt = conversation();
    const before = freezer.freeze(prompt);

    (prompt[1].content as Array<{ text: string }>)[0].text = 'Never mind.';
    const after = freezer.freeze(prompt);

    expect(after).toEqual(prompt);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(before[1].content).toEqual([
      { type: 'text', text: 'What is the weather?' },
    ]);
  });

  it('follows a prompt whose messages were replaced', () => {
    const freezer = createPromptFreezer();
    const prompt = conversation();
    const before = freezer.freeze([...prompt, toolCallMessage]);

    // As when `prepareStep` returns a compacted conversation.
    const compacted: LanguageModelV4Prompt = [
      prompt[0],
      { role: 'user', content: [{ type: 'text', text: 'Summary so far.' }] },
    ];
    const after = freezer.freeze(compacted);

    expect(after).toEqual(compacted);
    expect(after[0]).toBe(before[0]);
  });

  it('continues from the prompt that a model step returned', () => {
    const freezer = createPromptFreezer();
    const prompt = conversation();
    freezer.freeze(prompt);
    // The runtime rebuilds the returned prompt as new objects.
    const returned = structuredClone(prompt);
    for (const message of returned) Object.freeze(message);
    Object.freeze(returned);

    freezer.continueFrom(returned);
    prompt.push(toolCallMessage);
    const next = freezer.freeze(prompt);

    returned.forEach((message, index) => expect(next[index]).toBe(message));
  });

  it('copies byte arrays, so a later change to one is noticed', () => {
    const freezer = createPromptFreezer();
    const data = new Uint8Array([1, 2, 3]);
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          {
            type: 'file',
            mediaType: 'image/png',
            data: { type: 'data', data },
          },
        ],
      },
    ];
    const before = freezer.freeze(prompt);

    data[0] = 9;
    const after = freezer.freeze(prompt);

    expect(after).toEqual(prompt);
    expect(after).not.toBe(before);
    expect(before).toEqual([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            mediaType: 'image/png',
            data: { type: 'data', data: new Uint8Array([1, 2, 3]) },
          },
        ],
      },
    ]);
  });

  it('passes on a prompt that holds something other than plain data', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          {
            type: 'file',
            mediaType: 'image/png',
            data: {
              type: 'url',
              url: new URL('https://example.com/image.png'),
            },
          },
        ],
      },
    ];

    expect(createPromptFreezer().freeze(prompt)).toBe(prompt);
  });

  it('passes on the prompt once disabled', () => {
    const freezer = createPromptFreezer();
    const prompt = conversation();

    freezer.disable();

    expect(freezer.freeze(prompt)).toBe(prompt);
  });
});

describe('runWithStoredPrompt', () => {
  it('runs with an unfrozen copy of a frozen prompt', async () => {
    const frozen = createPromptFreezer().freeze(conversation());
    let received: LanguageModelV4Prompt | undefined;

    await runWithStoredPrompt(frozen, async prompt => {
      received = prompt;
      return modelCallResult([]);
    });

    expect(received).toEqual(frozen);
    expect(Object.isFrozen(received)).toBe(false);
    expect(Object.isFrozen(received?.[1])).toBe(false);
    expect(Object.isFrozen(received?.[1].content)).toBe(false);
  });

  it('returns the frozen prompt when the workflow runs tools next', async () => {
    const frozen = createPromptFreezer().freeze(conversation());

    const result = await runWithStoredPrompt(frozen, async () =>
      modelCallResult([{}]),
    );

    expect(result).toMatchObject({ prompt: frozen });
    expect((result as { prompt: unknown }).prompt).toBe(frozen);
  });

  it.each([
    { name: 'no tool calls', toolCalls: [] },
    {
      name: 'tool calls that the provider ran',
      toolCalls: [{ providerExecuted: true }],
    },
  ])('does not return the prompt after $name', async ({ toolCalls }) => {
    const frozen = createPromptFreezer().freeze(conversation());

    const result = await runWithStoredPrompt(frozen, async () =>
      modelCallResult(toolCalls),
    );

    expect(result).not.toHaveProperty('prompt');
  });

  it('runs with a prompt that is not frozen as it is', async () => {
    const prompt = conversation();
    let received: LanguageModelV4Prompt | undefined;

    const result = await runWithStoredPrompt(prompt, async stepPrompt => {
      received = stepPrompt;
      return modelCallResult([{}]);
    });

    expect(received).toBe(prompt);
    expect(result).not.toHaveProperty('prompt');
  });
});

describe('unfrozenCopy', () => {
  it('shares byte arrays with the frozen value', () => {
    const bytesOf = (prompt: LanguageModelV4Prompt) =>
      (prompt[0].content[0] as { data: { data: unknown } }).data.data;
    const frozen = createPromptFreezer().freeze([
      {
        role: 'user',
        content: [
          {
            type: 'file',
            mediaType: 'image/png',
            data: { type: 'data', data: new Uint8Array([1, 2, 3]) },
          },
        ],
      },
    ]);

    const copy = unfrozenCopy(frozen);

    expect(isFrozenPrompt(copy)).toBe(false);
    expect(copy).toEqual(frozen);
    expect(bytesOf(copy)).toBe(bytesOf(frozen));
  });
});
