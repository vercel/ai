import { describe, expect, it } from 'vitest';
import { mapDeepSeekFinishReason } from './map-deepseek-finish-reason';

describe('mapDeepSeekFinishReason', () => {
  it.each([
    ['stop', 'stop'],
    ['length', 'length'],
    ['content_filter', 'content-filter'],
    ['tool_calls', 'tool-calls'],
    ['insufficient_system_resource', 'error'],
    ['aborted', 'error'],
    ['unknown_reason', 'other'],
  ])('maps %s to %s', (raw, expected) => {
    expect(mapDeepSeekFinishReason(raw)).toBe(expected);
  });
});
