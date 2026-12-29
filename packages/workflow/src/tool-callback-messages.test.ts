import type { LanguageModelV4Prompt } from '@ai-sdk/provider';
import { describe, expect, it, vi } from 'vitest';
import { createToolCallbackMessages } from './tool-callback-messages.js';

describe('createToolCallbackMessages', () => {
  it('allocates lazily, once per batch, excluding system and current assistant messages', () => {
    const messages: LanguageModelV4Prompt = [
      { role: 'system', content: 'instructions' },
      { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      { role: 'assistant', content: [] },
    ];
    const filter = vi.spyOn(messages, 'filter');
    const slice = vi.spyOn(messages, 'slice');
    const getMessages = createToolCallbackMessages(messages);
    expect(filter).not.toHaveBeenCalled();
    const snapshot = getMessages();
    expect(snapshot).toEqual([messages[1]]);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(messages)).toBe(false);
    expect(Object.isFrozen(messages[1])).toBe(false);
    expect(getMessages()).toBe(snapshot);
    expect(filter).toHaveBeenCalledOnce();
    expect(slice).not.toHaveBeenCalled();
  });

  it('uses a new snapshot each step even when the iterator reuses its array', () => {
    const messages: LanguageModelV4Prompt = [
      { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      { role: 'assistant', content: [] },
    ];
    const first = createToolCallbackMessages(messages)();
    messages.push({ role: 'tool', content: [] });
    const second = createToolCallbackMessages(messages)();
    expect(first).toHaveLength(1);
    expect(second).toEqual(messages);
    expect(second).not.toBe(first);
    expect(second).not.toBe(messages);
  });
});
