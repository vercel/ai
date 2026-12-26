import type { JSONObject } from '@ai-sdk/provider';
import { expectTypeOf, test } from 'vitest';
import type {
  HarnessV2FileData,
  HarnessV2FilePart,
  HarnessV2Options,
  HarnessV2TextPart,
  HarnessV2UserContent,
  HarnessV2UserContentPart,
  HarnessV2UserMessage,
} from './harness-v2-user-message';

test('types HarnessV2Options as Record<string, JSONObject>', () => {
  expectTypeOf<HarnessV2Options>().toEqualTypeOf<Record<string, JSONObject>>();
});

test('accepts plain string and normalized content part arrays on HarnessV2UserMessage', () => {
  expectTypeOf<{ content: string }>().toExtend<HarnessV2UserMessage>();
  expectTypeOf<{
    content: [
      { type: 'text'; text: 'Describe this image' },
      {
        type: 'file';
        data: { type: 'data'; data: 'iVBORw0KGgo=' };
        mediaType: 'image/png';
      },
      {
        type: 'file';
        data: { type: 'url'; url: 'https://example.com/cat.png' };
        mediaType: 'image/png';
        filename: 'cat.png';
      },
    ];
    harnessOptions: { claudeCode: { isSynthetic: true } };
  }>().toExtend<HarnessV2UserMessage>();

  expectTypeOf<
    HarnessV2UserMessage['content']
  >().toEqualTypeOf<HarnessV2UserContent>();
  expectTypeOf<HarnessV2UserMessage['harnessOptions']>().toEqualTypeOf<
    HarnessV2Options | undefined
  >();
  expectTypeOf<HarnessV2UserContentPart>().toEqualTypeOf<
    HarnessV2TextPart | HarnessV2FilePart
  >();
  expectTypeOf<HarnessV2FilePart['data']>().toEqualTypeOf<HarnessV2FileData>();
});

test('does not expose consumer UserModelMessage fields on HarnessV2UserMessage', () => {
  expectTypeOf<'role'>().not.toExtend<keyof HarnessV2UserMessage>();
  expectTypeOf<'providerOptions'>().not.toExtend<keyof HarnessV2UserMessage>();
  expectTypeOf<'summary'>().not.toExtend<keyof HarnessV2UserMessage>();
});
