import type {
  LanguageModelV4FinishReason,
  LanguageModelV4StreamPart,
  LanguageModelV4ToolCall,
  LanguageModelV4Usage,
  SharedV4ProviderMetadata,
} from '@ai-sdk/provider';
import { expectTypeOf, test } from 'vitest';
import type {
  HarnessV2FinishReason,
  HarnessV2Metadata,
  HarnessV2ToolCall,
  HarnessV2ToolInputDelta,
  HarnessV2ToolInputEnd,
  HarnessV2ToolInputStart,
  HarnessV2Usage,
} from './harness-v2-stream-part';

test('redeclares language model types without changing their shape', () => {
  expectTypeOf<HarnessV2Usage>().toEqualTypeOf<LanguageModelV4Usage>();
  expectTypeOf<HarnessV2Metadata>().toEqualTypeOf<SharedV4ProviderMetadata>();
});

test('replaces `providerMetadata` with `harnessMetadata` on tool input delta and end', () => {
  expectTypeOf<
    Omit<HarnessV2ToolInputDelta, 'harnessMetadata'>
  >().toEqualTypeOf<
    Omit<
      Extract<LanguageModelV4StreamPart, { type: 'tool-input-delta' }>,
      'providerMetadata'
    >
  >();
  expectTypeOf<HarnessV2ToolInputDelta['harnessMetadata']>().toEqualTypeOf<
    HarnessV2Metadata | undefined
  >();
  expectTypeOf<Omit<HarnessV2ToolInputEnd, 'harnessMetadata'>>().toEqualTypeOf<
    Omit<
      Extract<LanguageModelV4StreamPart, { type: 'tool-input-end' }>,
      'providerMetadata'
    >
  >();
  expectTypeOf<HarnessV2ToolInputEnd['harnessMetadata']>().toEqualTypeOf<
    HarnessV2Metadata | undefined
  >();
});

test('replaces `providerExecuted` and `providerMetadata` with `harnessExecuted` and `harnessMetadata` on tool input start and tool call', () => {
  expectTypeOf<
    Omit<HarnessV2ToolInputStart, 'harnessExecuted' | 'harnessMetadata'>
  >().toEqualTypeOf<
    Omit<
      Extract<LanguageModelV4StreamPart, { type: 'tool-input-start' }>,
      'providerExecuted' | 'providerMetadata'
    >
  >();
  expectTypeOf<HarnessV2ToolInputStart['harnessExecuted']>().toEqualTypeOf<
    boolean | undefined
  >();
  expectTypeOf<HarnessV2ToolInputStart['harnessMetadata']>().toEqualTypeOf<
    HarnessV2Metadata | undefined
  >();
  expectTypeOf<
    Omit<HarnessV2ToolCall, 'harnessExecuted' | 'harnessMetadata'>
  >().toEqualTypeOf<
    Omit<LanguageModelV4ToolCall, 'providerExecuted' | 'providerMetadata'>
  >();
  expectTypeOf<HarnessV2ToolCall['harnessExecuted']>().toEqualTypeOf<
    boolean | undefined
  >();
  expectTypeOf<HarnessV2ToolCall['harnessMetadata']>().toEqualTypeOf<
    HarnessV2Metadata | undefined
  >();
});

test('extends the language model finish reason with `cancelled`', () => {
  expectTypeOf<HarnessV2FinishReason>().toEqualTypeOf<{
    unified: LanguageModelV4FinishReason['unified'] | 'cancelled';
    raw: LanguageModelV4FinishReason['raw'];
  }>();
});
