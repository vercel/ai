import { describe, expect, test } from 'vitest';
import { toCodexToolResponse } from './codex-host-tools';

describe('toCodexToolResponse', () => {
  test('converts Uint8Array image file payloads in modelOutput to inputImage items', () => {
    expect(
      toCodexToolResponse({
        type: 'result',
        value: {
          raw: { status: 'ready' },
          modelOutput: {
            type: 'content',
            value: [
              { type: 'text', text: 'marker-1' },
              {
                type: 'file',
                mediaType: 'image/png',
                data: {
                  type: 'data',
                  data: new Uint8Array([137, 80, 78, 71]),
                },
              },
            ],
          },
        },
      }),
    ).toEqual({
      contentItems: [
        { type: 'inputText', text: 'marker-1' },
        {
          type: 'inputImage',
          imageUrl: 'data:image/png;base64,iVBORw==',
        },
      ],
      success: true,
    });
  });
});
