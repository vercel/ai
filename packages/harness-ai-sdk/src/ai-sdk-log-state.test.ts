import { describe, expect, test } from 'vitest';
import { mergeUserMessages } from './ai-sdk-log-state';

describe('mergeUserMessages', () => {
  test('preserves inline images and remote image URLs as serializable file parts', () => {
    expect(
      mergeUserMessages({
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Inspect these.' },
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
                mediaType: 'image/jpeg',
                data: {
                  type: 'url',
                  url: new URL('https://example.com/photo.jpg'),
                },
              },
              {
                type: 'file',
                mediaType: 'image',
                data: new URL('https://example.com/auto.png'),
              },
            ],
          },
        ],
      }),
    ).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'Inspect these.' },
        { type: 'file', data: 'iVBORw==', mediaType: 'image/png' },
        {
          type: 'file',
          data: 'https://example.com/photo.jpg',
          mediaType: 'image/jpeg',
        },
        {
          type: 'file',
          data: 'https://example.com/auto.png',
          mediaType: 'image',
        },
      ],
    });
  });
});
