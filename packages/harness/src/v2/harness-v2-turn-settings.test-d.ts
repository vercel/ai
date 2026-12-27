import { expectTypeOf, test } from 'vitest';
import type {
  JSONSchema7,
  LanguageModelV4CallOptions,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider';
import type {
  HarnessV2McpServerConfig,
  HarnessV2ProviderOptions,
  HarnessV2Reasoning,
  HarnessV2ResponseFormat,
  HarnessV2ToolSpec,
  HarnessV2TurnSettings,
} from './harness-v2-turn-settings';
import type { HarnessV2Options } from './harness-v2-user-message';

test('accepts remote HTTP servers without requiring a transport discriminator', () => {
  expectTypeOf<{
    url: string;
    headers: { authorization: string };
    deferLoading?: boolean;
  }>().toExtend<HarnessV2McpServerConfig>();
  expectTypeOf<HarnessV2McpServerConfig['type']>().toEqualTypeOf<
    'http' | undefined
  >();
  expectTypeOf<HarnessV2McpServerConfig['deferLoading']>().toEqualTypeOf<
    boolean | undefined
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

test('exposes optional providerOptions on HarnessV2TurnSettings', () => {
  expectTypeOf<HarnessV2TurnSettings['providerOptions']>().toEqualTypeOf<
    HarnessV2ProviderOptions | undefined
  >();
  expectTypeOf<HarnessV2ProviderOptions>().toEqualTypeOf<SharedV4ProviderOptions>();
});

test('exposes optional deferLoading on HarnessV2ToolSpec', () => {
  expectTypeOf<HarnessV2ToolSpec['deferLoading']>().toEqualTypeOf<
    boolean | undefined
  >();
  expectTypeOf<{ name: string }>().toExtend<HarnessV2ToolSpec>();
  expectTypeOf<{
    name: string;
    deferLoading: true;
  }>().toExtend<HarnessV2ToolSpec>();
});

test('exposes optional harnessOptions on HarnessV2ToolSpec', () => {
  expectTypeOf<HarnessV2ToolSpec['harnessOptions']>().toEqualTypeOf<
    HarnessV2Options | undefined
  >();
  expectTypeOf<{
    name: string;
    harnessOptions: { claudeCode: { endTurn: true } };
  }>().toExtend<HarnessV2ToolSpec>();
});
