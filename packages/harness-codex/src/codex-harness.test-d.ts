import type { HarnessV2 } from '@ai-sdk/harness';
import { describe, expectTypeOf, test } from 'vitest';
import { codex, createCodex, type CodexHarnessSettings } from './index';

describe('createCodex types', () => {
  test('createCodex returns a HarnessV2 adapter', () => {
    expectTypeOf(createCodex()).toExtend<HarnessV2>();
    expectTypeOf(codex).toExtend<HarnessV2>();
  });

  test('createCodex accepts CodexHarnessSettings', () => {
    const settings: CodexHarnessSettings = {
      codexConfig: { model_reasoning_summary: 'concise' },
      webSearch: true,
      backgroundTerminals: true,
      subAgents: true,
    };
    expectTypeOf(createCodex(settings)).toExtend<HarnessV2>();

    // @ts-expect-error - webSearch must be a boolean
    createCodex({ webSearch: 'live' });
    // @ts-expect-error - backgroundTerminals must be a boolean
    createCodex({ backgroundTerminals: 'yes' });
    // @ts-expect-error - subAgents must be a boolean
    createCodex({ subAgents: 1 });
  });
});
