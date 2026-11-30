import type { JSONObject } from '@ai-sdk/provider';
import { expectTypeOf, test } from 'vitest';
import type {
  HarnessV2CanonicalTool,
  HarnessV2CanonicalToolCall,
  HarnessV2CanonicalToolKind,
} from './harness-v2-canonical-tool';

test('keeps canonical tool kinds in sync between definition and call types', () => {
  expectTypeOf<HarnessV2CanonicalTool['kind']>().toEqualTypeOf<
    HarnessV2CanonicalToolCall['kind']
  >();
  expectTypeOf<HarnessV2CanonicalToolKind>().toEqualTypeOf<
    HarnessV2CanonicalTool['kind']
  >();
  expectTypeOf<HarnessV2CanonicalToolKind>().toEqualTypeOf<
    HarnessV2CanonicalToolCall['kind']
  >();
});

test('keeps canonical tool calls compatible with JSONObject metadata', () => {
  expectTypeOf<HarnessV2CanonicalToolCall>().toExtend<JSONObject>();
});
