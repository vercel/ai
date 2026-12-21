import { describe, expect, test } from 'vitest';
import { toCodexInput } from './codex-input';

describe('toCodexInput', () => {
  test('maps text, inline images, and remote image URLs to Codex user inputs', () => {
    expect(
      toCodexInput({
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Compare these images.' },
              {
                type: 'file',
                mediaType: 'image/png',
                data: {
                  type: 'url',
                  url: new URL('data:image/png;base64,iVBORw=='),
                },
              },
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
    ).toEqual([
      {
        type: 'text',
        text: 'Compare these images.',
        text_elements: [],
      },
      {
        type: 'image',
        url: 'data:image/png;base64,iVBORw==',
      },
      {
        type: 'image',
        url: 'https://example.com/photo.png',
      },
    ]);
  });
});
