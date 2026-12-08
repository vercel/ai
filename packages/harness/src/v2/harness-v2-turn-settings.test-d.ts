import { expectTypeOf, test } from 'vitest';
import type { JSONSchema7, LanguageModelV4CallOptions } from '@ai-sdk/provider';
import type {
  HarnessV2McpServerConfig,
  HarnessV2Reasoning,
  HarnessV2ResponseFormat,
  HarnessV2TurnSettings,
} from './harness-v2-turn-settings';

test('accepts remote HTTP servers without requiring a transport discriminator', () => {
  expectTypeOf<{
    url: string;
    headers: { authorization: string };
  }>().toExtend<HarnessV2McpServerConfig>();
  expectTypeOf<HarnessV2McpServerConfig['type']>().toEqualTypeOf<
    'http' | undefined
  >();
  expectTypeOf<HarnessV2TurnSettings['mcpServers']>().toEqualTypeOf<
    Readonly<Record<string, HarnessV2McpServerConfig>> | undefined
  >();
});

test('exposes optional responseFormat on HarnessV2TurnSettings', () => {
  expectTypeOf<HarnessV2TurnSettings['responseFormat']>().toEqualTypeOf<
    HarnessV2ResponseFormat | undefined
  >();
  expectTypeOf<{ type: 'text' }>().toExtend<HarnessV2ResponseFormat>();
  expectTypeOf<{
    type: 'json';
    schema?: JSONSchema7;
    name?: string;
    description?: string;
  }>().toExtend<HarnessV2ResponseFormat>();
});

test('exposes optional reasoning on HarnessV2TurnSettings', () => {
  expectTypeOf<HarnessV2TurnSettings['reasoning']>().toEqualTypeOf<
    HarnessV2Reasoning | undefined
  >();
  expectTypeOf<HarnessV2Reasoning>().toEqualTypeOf<
    NonNullable<LanguageModelV4CallOptions['reasoning']>
  >();
});
