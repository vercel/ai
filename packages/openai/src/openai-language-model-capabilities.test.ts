import { describe, it, expect } from 'vitest';
import {
  getOpenAILanguageModelCapabilities,
  getOpenAILanguageModelEntry,
  openaiModelCapabilities,
  openaiModelCatalog,
} from './openai-model-catalog';

describe('getOpenAILanguageModelCapabilities', () => {
  describe('isReasoningModel', () => {
    it.each([
      ['global.openai.gpt-5.6-sol', true],
      ['us.openai.gpt-6.1-sol', true],
      ['openai.gpt-5.6-sol', true],
      ['global.openai.gpt-4o', false],
      ['eu.openai.gpt-5-chat-latest', false],
      ['custom.openai.gpt-5.6-sol', false],
      ['gpt-4.1', false],
      ['gpt-4.1-2025-04-14', false],
      ['gpt-4.1-mini', false],
      ['gpt-4.1-mini-2025-04-14', false],
      ['gpt-4.1-nano', false],
      ['gpt-4.1-nano-2025-04-14', false],
      ['gpt-4o', false],
      ['gpt-4o-2024-05-13', false],
      ['gpt-4o-2024-08-06', false],
      ['gpt-4o-2024-11-20', false],
      ['gpt-4o-audio-preview', false],
      ['gpt-4o-audio-preview-2024-12-17', false],
      ['gpt-4o-search-preview', false],
      ['gpt-4o-search-preview-2025-03-11', false],
      ['gpt-4o-mini-search-preview', false],
      ['gpt-4o-mini-search-preview-2025-03-11', false],
      ['gpt-4o-mini', false],
      ['gpt-4o-mini-2024-07-18', false],
      ['gpt-3.5-turbo-0125', false],
      ['gpt-3.5-turbo', false],
      ['gpt-3.5-turbo-1106', false],
      ['gpt-5-chat-latest', false],
      ['gpt-5.99-chat-latest', true],
      ['o1', true],
      ['o1-2024-12-17', true],
      ['o3-mini', true],
      ['o3-mini-2025-01-31', true],
      ['o3', true],
      ['o3-2025-04-16', true],
      ['o4', true],
      ['o4-mini', true],
      ['o4-mini-2025-04-16', true],
      ['o99', true],
      ['o99-2099-01-01', true],
      ['gpt-5', true],
      ['gpt-5-2025-08-07', true],
      ['gpt-5-codex', true],
      ['gpt-5-mini', true],
      ['gpt-5-mini-2025-08-07', true],
      ['gpt-5-nano', true],
      ['gpt-5-nano-2025-08-07', true],
      ['gpt-5-pro', true],
      ['gpt-5-pro-2025-10-06', true],
      ['gpt-5.4-mini', true],
      ['gpt-5.4-mini-2026-03-17', true],
      ['gpt-5.4-nano', true],
      ['gpt-5.4-nano-2026-03-17', true],
      ['gpt-5.5', true],
      ['gpt-5.5-2026-04-23', true],
      ['gpt-5.6', true],
      ['gpt-5.6-luna', true],
      ['gpt-5.6-sol', true],
      ['gpt-5.6-terra', true],
      ['gpt-5.99', true],
      ['gpt-6-astra', true],
      ['gpt-99', true],
      ['gpt-99-mini', true],
      ['new-unknown-model', false],
      ['ft:gpt-4o-2024-08-06:org:custom:abc123', false],
      ['ft:gpt-99:org:custom:abc123', false],
      ['acme-gpt-99-proxy', false],
      ['custom-model', false],
    ])('%s reasoning model: %s', (modelId, expectedCapabilities) => {
      expect(
        getOpenAILanguageModelCapabilities(modelId).isReasoningModel,
      ).toEqual(expectedCapabilities);
    });
  });

  describe('supportsNonReasoningParameters', () => {
    it.each([
      ['gpt-5.1', true],
      ['gpt-5.1-codex-mini', true],
      ['gpt-5.1-codex', true],
      ['gpt-5.2', true],
      ['gpt-5.4', true],
      ['gpt-5.4-mini', true],
      ['gpt-5.4-nano', true],
      ['gpt-5.4-2026-03-05', true],
      ['gpt-5.4-mini-2026-03-17', true],
      ['gpt-5.4-nano-2026-03-17', true],
      ['gpt-5.5', true],
      ['gpt-5.5-2026-04-23', true],
      ['gpt-5.6', true],
      ['gpt-5.6-luna', true],
      ['gpt-5.6-sol', true],
      ['gpt-5.6-terra', true],
      ['gpt-6-sol', true],
      ['gpt-6-luna', true],
      ['gpt-6.1-terra', true],
      ['gpt-6-astra', false],
      ['gpt-6.1-sol', false],
      ['gpt-6.3-astra', false],
      ['gpt-6.2-astra', false],
      ['gpt-6.2-sol', false],
      // Unlisted reasoning models use the generic reasoning row.
      ['gpt-99', false],
      ['gpt-5.99', false],
      ['gpt-5.100', false],
      ['gpt-5', false],
      ['gpt-5.0', false],
      ['gpt-5-mini', false],
      ['gpt-5-nano', false],
      ['gpt-5-pro', false],
      ['gpt-5-chat-latest', false],
      // These models do not accept reasoning effort none.
      ['gpt-5.1-chat-latest', false],
      ['gpt-5.2-chat-latest', false],
      ['gpt-5.3-chat-latest', false],
      ['gpt-5.2-pro', false],
      ['gpt-5.4-pro', false],
      ['ft:gpt-99:org:custom:abc123', false],
      ['acme-gpt-99-proxy', false],
    ])(
      '%s supports non-reasoning parameters: %s',
      (modelId, expectedCapabilities) => {
        expect(
          getOpenAILanguageModelCapabilities(modelId)
            .supportsNonReasoningParameters,
        ).toEqual(expectedCapabilities);
      },
    );
  });

  describe('GPT-6 and later reasoning capabilities', () => {
    it('supports the documented GPT-6.1 Sol capabilities', () => {
      expect(getOpenAILanguageModelCapabilities('gpt-6.1-sol')).toEqual({
        isReasoningModel: true,
        systemMessageMode: 'developer',
        supportsFlexProcessing: true,
        supportsPriorityProcessing: true,
        supportsConfigurationUpdate: true,
        supportsAsyncToolCalling: true,
        supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
        supportsNonReasoningParameters: false,
        supportsChatFunctionToolsWithReasoning: false,
      });
    });

    it.each(['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.3-astra'])(
      'supports the documented %s capabilities',
      modelId => {
        expect(getOpenAILanguageModelCapabilities(modelId)).toEqual({
          isReasoningModel: true,
          systemMessageMode: 'developer',
          supportsFlexProcessing: false,
          supportsPriorityProcessing: true,
          supportsConfigurationUpdate: true,
          supportsAsyncToolCalling: true,
          supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
          supportsNonReasoningParameters: false,
          supportsChatFunctionToolsWithReasoning: false,
        });
      },
    );

    it('supports the documented GPT-6.1 Terra capabilities', () => {
      expect(getOpenAILanguageModelCapabilities('gpt-6.1-terra')).toEqual({
        isReasoningModel: true,
        systemMessageMode: 'developer',
        supportsFlexProcessing: true,
        supportsPriorityProcessing: true,
        supportsConfigurationUpdate: true,
        supportsAsyncToolCalling: true,
        supportedReasoningEfforts: [
          'none',
          'low',
          'medium',
          'high',
          'xhigh',
          'max',
        ],
        supportsNonReasoningParameters: true,
        supportsChatFunctionToolsWithReasoning: false,
      });
    });

    it.each([
      ['gpt-5.6', false],
      ['gpt-6-astra', true],
      ['gpt-6.1', true],
      ['gpt-7', true],
      ['gpt-99', true],
      ['custom-model', false],
    ])(
      '%s supports async tool calling: %s',
      (modelId, expectedCapabilities) => {
        expect(
          getOpenAILanguageModelCapabilities(modelId).supportsAsyncToolCalling,
        ).toEqual(expectedCapabilities);
      },
    );

    it.each([
      ['gpt-5.5', false],
      ['gpt-5.6', true],
      ['gpt-5.6-luna', true],
      ['gpt-5.6-sol', true],
      ['gpt-5.6-terra', true],
      ['gpt-6-astra', true],
      ['gpt-6.1', true],
      ['gpt-99', true],
    ])(
      '%s supports configuration updates: %s',
      (modelId, expectedCapabilities) => {
        expect(
          getOpenAILanguageModelCapabilities(modelId)
            .supportsConfigurationUpdate,
        ).toEqual(expectedCapabilities);
      },
    );

    it.each([
      ['gpt-6-astra', ['low', 'medium', 'high', 'xhigh', 'max']],
      ['gpt-99', ['low', 'medium', 'high', 'xhigh', 'max']],
    ])(
      '%s supports the expected reasoning efforts',
      (modelId, expectedCapabilities) => {
        expect(
          getOpenAILanguageModelCapabilities(modelId).supportedReasoningEfforts,
        ).toEqual(expectedCapabilities);
      },
    );
  });

  describe('GPT-5 reasoning efforts', () => {
    it.each([
      ['gpt-5', ['minimal', 'low', 'medium', 'high']],
      ['gpt-5-nano-2025-08-07', ['minimal', 'low', 'medium', 'high']],
      ['gpt-5.1', ['none', 'low', 'medium', 'high']],
      ['gpt-5.2', ['none', 'low', 'medium', 'high', 'xhigh']],
      ['gpt-5.4-mini', ['none', 'low', 'medium', 'high', 'xhigh']],
      ['gpt-5.5', ['none', 'low', 'medium', 'high', 'xhigh']],
      ['gpt-5.6', ['none', 'low', 'medium', 'high', 'xhigh', 'max']],
      ['gpt-5.6-luna', ['none', 'low', 'medium', 'high', 'xhigh', 'max']],
      ['gpt-5-pro', ['high']],
      ['gpt-5-codex', ['low', 'medium', 'high']],
      ['gpt-5.1-codex-max', ['none', 'low', 'medium', 'high', 'xhigh']],
      ['gpt-5.2-pro', ['medium', 'high', 'xhigh']],
      ['gpt-5.3-codex', ['none', 'low', 'medium', 'high', 'xhigh']],
      ['gpt-5.2-chat-latest', ['medium']],
      ['o3', ['low', 'medium', 'high']],
      // Non-reasoning models declare no efforts.
      ['gpt-5-chat-latest', undefined],
      ['gpt-4o', undefined],
    ])('%s supports the expected reasoning efforts', (modelId, expected) => {
      expect(
        getOpenAILanguageModelCapabilities(modelId).supportedReasoningEfforts,
      ).toEqual(expected);
    });
  });

  describe('supportsChatFunctionToolsWithReasoning', () => {
    it.each([
      ['gpt-5.2', true],
      ['gpt-5.4', false],
      ['gpt-5.4-mini', false],
      ['gpt-5.4-nano', false],
      ['gpt-5.5', false],
      ['gpt-5.6', false],
      ['gpt-5.6-luna', false],
      ['gpt-6-sol', false],
      ['gpt-6-luna', false],
      ['gpt-6-astra', false],
      ['gpt-6.1-sol', false],
      ['gpt-6.1-terra', false],
      ['gpt-6.3-astra', false],
      ['gpt-6.2-astra', false],
      ['gpt-6.2-sol', false],
    ])('%s: %s', (modelId, expected) => {
      expect(
        getOpenAILanguageModelCapabilities(modelId)
          .supportsChatFunctionToolsWithReasoning,
      ).toBe(expected);
    });
  });

  describe('supportsFlexProcessing', () => {
    it.each([
      ['o1', false],
      ['o3', true],
      ['o4', true],
      ['o99', true],
      ['gpt-4.1', false],
      ['gpt-5', true],
      ['gpt-5.99', true],
      ['gpt-6-astra', true],
      ['gpt-6.1-sol', true],
      ['gpt-6.3-astra', false],
      ['gpt-6.2-astra', false],
      ['gpt-6.2-sol', false],
      ['gpt-99', true],
      ['gpt-99-chat-latest', false],
      ['ft:gpt-99:org:custom:abc123', false],
      ['acme-gpt-99-proxy', false],
    ])('%s supports flex processing: %s', (modelId, expectedCapabilities) => {
      expect(
        getOpenAILanguageModelCapabilities(modelId).supportsFlexProcessing,
      ).toEqual(expectedCapabilities);
    });
  });

  describe('supportsPriorityProcessing', () => {
    it.each([
      ['o1', false],
      ['o3', true],
      ['o4', true],
      ['o99', true],
      ['gpt-4.1', true],
      ['gpt-5', true],
      ['gpt-5-nano', true],
      ['gpt-5.4-nano', true],
      ['gpt-5.99', true],
      ['gpt-6-astra', true],
      ['gpt-99', true],
      ['gpt-99-nano', true],
      ['gpt-99-chat-latest', false],
      ['ft:gpt-99:org:custom:abc123', false],
      ['acme-gpt-99-proxy', false],
    ])(
      '%s supports priority processing: %s',
      (modelId, expectedCapabilities) => {
        expect(
          getOpenAILanguageModelCapabilities(modelId)
            .supportsPriorityProcessing,
        ).toEqual(expectedCapabilities);
      },
    );
  });

  describe('discontinued models', () => {
    it.each([
      'gpt-4.1-nano',
      'gpt-image-1-mini',
      'gpt-image-1.5',
      'gpt-5.3-chat-latest',
      'gpt-5.2-chat-latest',
      'gpt-5.1-codex-mini',
      'gpt-5.1-codex',
      'gpt-5.1-chat-latest',
      'gpt-5-codex',
      'gpt-5-chat-latest',
      'gpt-image-1',
      'dall-e-3',
      'dall-e-2',
    ])('%s stays listed with its discontinued flag', modelId => {
      expect(openaiModelCatalog[modelId].discontinued).toBe(true);
    });
  });

  describe('video understanding capability', () => {
    it('gates video understanding to the exact gpt-6.3-astra model ID', () => {
      const astra = getOpenAILanguageModelEntry('gpt-6.3-astra');
      expect(
        astra.capabilities.language.endpoints.responses.videoUnderstanding,
      ).toBe(true);
      expect(astra.capabilities.language.tools.videoRead).toBe(true);
      expect(astra.capabilities.language.inputs.video).toEqual({
        condition: 'Responses API only.',
      });

      const astraCapabilities = openaiModelCapabilities('gpt-6.3-astra');
      expect(
        astraCapabilities?.endpoints.responses?.capabilities.inputs.video,
      ).toBe(true);
      expect(
        astraCapabilities?.endpoints.responses?.capabilities.tools.videoRead,
      ).toBe(true);
      expect(astraCapabilities?.endpoints.chat?.capabilities.inputs.video).toBe(
        false,
      );

      for (const modelId of [
        'gpt-6.3-astra-2026-12-01',
        'gpt-6.2-astra',
        'gpt-6.2-sol',
        'gpt-6-astra',
        'gpt-5.6',
        'gpt-4o',
        'gpt-99',
        'custom-model',
      ]) {
        const entry = getOpenAILanguageModelEntry(modelId);
        expect(
          entry.capabilities.language.endpoints.responses.videoUnderstanding,
        ).toBe(false);
        expect(entry.capabilities.language.tools.videoRead).toBe(false);
      }
    });
  });

  describe('audio understanding capability', () => {
    it('gates Responses API audio understanding to the exact gpt-6.3-astra model ID', () => {
      const astra = getOpenAILanguageModelEntry('gpt-6.3-astra');
      expect(
        astra.capabilities.language.endpoints.responses.audioUnderstanding,
      ).toBe(true);
      expect(astra.capabilities.language.inputs.audio).toEqual({
        condition: 'Responses API only.',
      });

      const astraCapabilities = openaiModelCapabilities('gpt-6.3-astra');
      expect(
        astraCapabilities?.endpoints.responses?.capabilities.inputs.audio,
      ).toBe(true);
      expect(astraCapabilities?.endpoints.chat?.capabilities.inputs.audio).toBe(
        false,
      );

      for (const modelId of [
        'gpt-6.3-astra-2026-12-01',
        'gpt-6.2-astra',
        'gpt-6.2-sol',
        'gpt-6-astra',
        'gpt-5.6',
        'gpt-4o',
        'gpt-99',
        'custom-model',
      ]) {
        const entry = getOpenAILanguageModelEntry(modelId);
        expect(
          entry.capabilities.language.endpoints.responses.audioUnderstanding,
        ).toBe(false);
      }
    });
  });

  describe('prompt cache breakpoint capability', () => {
    it.each([
      ['gpt-6.3-astra', true],
      ['gpt-6-sol', true],
      ['gpt-6-sol-2026-09-01', true],
      ['gpt-5.6', true],
      ['gpt-5.6-luna', true],
      ['gpt-5.5', false],
      ['gpt-5.5-2026-04-23', false],
      ['gpt-5', false],
      ['gpt-4.1-mini', false],
      ['gpt-4o', false],
      ['o4-mini', false],
      // unlisted model IDs
      ['gpt-99', true],
      ['custom-model', 'unknown'],
      ['ft:gpt-4o-mini-2024-07-18:my-org::abc123', 'unknown'],
    ])('%s: %s', (modelId, expected) => {
      expect(
        getOpenAILanguageModelEntry(modelId).capabilities.language.promptCache
          .breakpoints,
      ).toBe(expected);
    });

    it('exposes breakpoint support in the public capabilities', () => {
      expect(
        openaiModelCapabilities('gpt-5.6')?.endpoints.responses?.capabilities
          .promptCache.breakpoints,
      ).toBe(true);
      expect(
        openaiModelCapabilities('gpt-5.5')?.endpoints.chat?.capabilities
          .promptCache.breakpoints,
      ).toBe(false);
    });
  });
});
