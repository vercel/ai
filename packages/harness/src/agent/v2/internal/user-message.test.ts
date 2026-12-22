import { describe, expect, test } from 'vitest';
import { HarnessCapabilityUnsupportedError } from '../../../errors/harness-capability-unsupported-error';
import type { HarnessAgentLogEvent } from './create-log';
import {
  fromHarnessV2UserMessage,
  normalizeLegacySubmissionEvent,
  toHarnessV2UserMessage,
} from './user-message';

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const PNG_BASE64 = 'iVBORw0KGgo=';

describe('toHarnessV2UserMessage', () => {
  test('converts plain string UserModelMessage and maps providerOptions to harnessOptions', () => {
    const result = toHarnessV2UserMessage({
      message: {
        role: 'user',
        content: 'hello',
        providerOptions: {
          claudeCode: { isSynthetic: true, clientComposed: true },
        },
      },
    });

    expect(result).toEqual({
      content: 'hello',
      harnessOptions: {
        claudeCode: { isSynthetic: true, clientComposed: true },
      },
    });
    expect('role' in result).toBe(false);
    expect('providerOptions' in result).toBe(false);
  });

  test('normalizes deprecated ImagePart and FilePart variants into HarnessV2FilePart', () => {
    const result = toHarnessV2UserMessage({
      message: {
        role: 'user',
        content: [
          { type: 'text', text: 'check these' },
          { type: 'image', image: PNG_BYTES },
          { type: 'image', image: `data:image/png;base64,${PNG_BASE64}` },
          { type: 'image', image: new URL('https://example.com/a.png') },
          {
            type: 'file',
            mediaType: 'image/png',
            data: { type: 'data', data: PNG_BYTES },
            filename: 'b.png',
          },
          {
            type: 'file',
            mediaType: 'image/jpeg',
            data: { type: 'url', url: new URL('https://example.com/c.jpg') },
          },
        ],
      },
    });

    expect(result).toEqual({
      content: [
        { type: 'text', text: 'check these' },
        {
          type: 'file',
          data: { type: 'data', data: PNG_BASE64 },
          mediaType: 'image/png',
        },
        {
          type: 'file',
          data: { type: 'data', data: PNG_BASE64 },
          mediaType: 'image/png',
        },
        {
          type: 'file',
          data: { type: 'url', url: 'https://example.com/a.png' },
          mediaType: 'image',
        },
        {
          type: 'file',
          data: { type: 'data', data: PNG_BASE64 },
          mediaType: 'image/png',
          filename: 'b.png',
        },
        {
          type: 'file',
          data: { type: 'url', url: 'https://example.com/c.jpg' },
          mediaType: 'image/jpeg',
        },
      ],
    });
  });

  test('rejects provider references, inline text file data, and unsupported URL protocols', () => {
    expect(() =>
      toHarnessV2UserMessage({
        message: {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: { type: 'reference', reference: { openai: 'file_123' } },
            },
          ],
        },
      }),
    ).toThrow(HarnessCapabilityUnsupportedError);

    expect(() =>
      toHarnessV2UserMessage({
        message: {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: { type: 'text', text: 'inline' },
            },
          ],
        },
      }),
    ).toThrow(HarnessCapabilityUnsupportedError);

    expect(() =>
      toHarnessV2UserMessage({
        message: {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: new URL('file:///tmp/a.png'),
            },
          ],
        },
      }),
    ).toThrow(HarnessCapabilityUnsupportedError);
  });
});

describe('fromHarnessV2UserMessage', () => {
  test('round-trips HarnessV2UserMessage back to UserModelMessage', () => {
    const result = fromHarnessV2UserMessage({
      message: {
        content: [
          { type: 'text', text: 'look' },
          {
            type: 'file',
            data: { type: 'data', data: PNG_BASE64 },
            mediaType: 'image/png',
            filename: 'a.png',
          },
          {
            type: 'file',
            data: { type: 'url', url: 'https://example.com/b.png' },
            mediaType: 'image/png',
          },
        ],
        harnessOptions: { claudeCode: { isSynthetic: true } },
      },
    });

    expect(result).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'look' },
        {
          type: 'file',
          data: { type: 'data', data: PNG_BASE64 },
          mediaType: 'image/png',
          filename: 'a.png',
        },
        {
          type: 'file',
          data: { type: 'url', url: new URL('https://example.com/b.png') },
          mediaType: 'image/png',
        },
      ],
      providerOptions: { claudeCode: { isSynthetic: true } },
    });
  });
});

/*
 * TODO: Remove this test block alongside `normalizeLegacySubmissionEvent` once
 * pre-migration durable World logs are no longer in use.
 */
describe('normalizeLegacySubmissionEvent', () => {
  test('normalizes legacy UserModelMessage and activeTools providerOptions on prompt submissions', () => {
    const normalized = normalizeLegacySubmissionEvent({
      event: {
        type: 'submission',
        id: 'sub-1',
        data: {
          type: 'prompt',
          message: {
            role: 'user',
            content: [
              { type: 'text', text: 'hi' },
              { type: 'image', image: PNG_BYTES },
            ],
            providerOptions: { claudeCode: { isSynthetic: true } },
          },
          settings: {
            skills: [],
            activeTools: [
              {
                name: 'finish',
                providerOptions: { claudeCode: { endTurn: true } },
              },
            ],
          },
        },
      },
    });

    expect(normalized).toEqual({
      type: 'submission',
      id: 'sub-1',
      data: {
        type: 'prompt',
        message: {
          content: [
            { type: 'text', text: 'hi' },
            {
              type: 'file',
              data: { type: 'data', data: PNG_BASE64 },
              mediaType: 'image/png',
            },
          ],
          harnessOptions: { claudeCode: { isSynthetic: true } },
        },
        settings: {
          skills: [],
          activeTools: [
            {
              name: 'finish',
              harnessOptions: { claudeCode: { endTurn: true } },
            },
          ],
        },
      },
    });
  });

  test('normalizes legacy UserModelMessage on steer submissions and leaves normalized submissions unchanged', () => {
    expect(
      normalizeLegacySubmissionEvent({
        event: {
          type: 'submission',
          id: 'steer-1',
          data: {
            type: 'steer',
            message: {
              role: 'user',
              content: 'redirect',
              providerOptions: { claudeCode: { clientComposed: true } },
            },
          },
        },
      }),
    ).toEqual({
      type: 'submission',
      id: 'steer-1',
      data: {
        type: 'steer',
        message: {
          content: 'redirect',
          harnessOptions: { claudeCode: { clientComposed: true } },
        },
      },
    });

    const modernPrompt: HarnessAgentLogEvent = {
      type: 'submission',
      id: 'sub-2',
      data: {
        type: 'prompt',
        message: { content: 'already clean' },
        settings: {
          skills: [],
          activeTools: [
            {
              name: 'finish',
              harnessOptions: { claudeCode: { endTurn: true } },
            },
          ],
        },
      },
    };

    expect(normalizeLegacySubmissionEvent({ event: modernPrompt })).toBe(
      modernPrompt,
    );
  });

  test('does not throw when decoding historical submissions with unsupported image data', () => {
    const fileUrl = new URL('file:///tmp/a.png');
    const normalized = normalizeLegacySubmissionEvent({
      event: {
        type: 'submission',
        id: 'sub-legacy-bad-url',
        data: {
          type: 'prompt',
          message: {
            role: 'user',
            content: [
              { type: 'text', text: 'describe' },
              {
                type: 'file',
                mediaType: 'image/png',
                data: fileUrl,
              },
            ],
            providerOptions: { claudeCode: { isSynthetic: true } },
          },
          settings: {
            skills: [],
            activeTools: [],
          },
        },
      },
    });

    expect(normalized).toEqual({
      type: 'submission',
      id: 'sub-legacy-bad-url',
      data: {
        type: 'prompt',
        message: {
          content: [
            { type: 'text', text: 'describe' },
            {
              type: 'file',
              mediaType: 'image/png',
              data: fileUrl,
            },
          ],
          harnessOptions: { claudeCode: { isSynthetic: true } },
        },
        settings: {
          skills: [],
          activeTools: [],
        },
      },
    });

    if (normalized.type !== 'submission' || normalized.data.type !== 'prompt') {
      throw new Error('Expected prompt submission');
    }
    expect(
      fromHarnessV2UserMessage({ message: normalized.data.message }),
    ).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'describe' },
        {
          type: 'file',
          mediaType: 'image/png',
          data: fileUrl,
        },
      ],
      providerOptions: { claudeCode: { isSynthetic: true } },
    });
  });
});
