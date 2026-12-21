import { HarnessCapabilityUnsupportedError } from '@ai-sdk/harness';
import { describe, expect, test } from 'vitest';
import { toCodexInput } from './codex-input';

describe('toCodexInput', () => {
  test('maps text and inline images to Codex user inputs', () => {
    expect(
      toCodexInput({
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Describe this image.' },
              {
                type: 'file',
                mediaType: 'image/png',
                data: {
                  type: 'url',
                  url: new URL('data:image/png;base64,iVBORw=='),
                },
              },
            ],
          },
        ],
      }),
    ).toEqual([
      {
        type: 'text',
        text: 'Describe this image.',
        text_elements: [],
      },
      {
        type: 'image',
        url: 'data:image/png;base64,iVBORw==',
      },
    ]);
  });

  test('rejects remote image URLs with HarnessCapabilityUnsupportedError', () => {
    expect(() =>
      toCodexInput({
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'image/png',
                data: {
                  type: 'url',
                  url: new URL('https://example.com/photo.png'),
                },
              },
            ],
          },
        ],
      }),
    ).toThrow(HarnessCapabilityUnsupportedError);
  });
});
