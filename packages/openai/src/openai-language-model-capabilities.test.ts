import { describe, it, expect } from 'vitest';
import { getOpenAILanguageModelCapabilities } from './openai-language-model-capabilities';

describe('getOpenAILanguageModelCapabilities', () => {
  describe('isReasoningModel', () => {
    it.each([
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
      ['gpt-6-astra', true],
      ['gpt-5.99', true],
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
      ['gpt-5.1-chat-latest', true],
      ['gpt-5.1-codex-mini', true],
      ['gpt-5.1-codex', true],
      ['gpt-5.2', true],
      ['gpt-5.2-pro', true],
      ['gpt-5.2-chat-latest', true],
      ['gpt-5.3-chat-latest', true],
      ['gpt-5.4', true],
      ['gpt-5.4-mini', true],
      ['gpt-5.4-nano', true],
      ['gpt-5.4-pro', true],
      ['gpt-5.4-2026-03-05', true],
      ['gpt-5.4-mini-2026-03-17', true],
      ['gpt-5.4-nano-2026-03-17', true],
      ['gpt-5.5', true],
      ['gpt-5.5-2026-04-23', true],
      ['gpt-5.6', true],
      ['gpt-5.6-luna', true],
      ['gpt-5.6-sol', true],
      ['gpt-5.6-terra', true],
      ['gpt-6-astra', false],
      ['gpt-6.2-astra', false],
      ['gpt-6.2-sol', false],
      ['gpt-6.3-astra', false],
      ['gpt-5.99', true],
      ['gpt-5.100', true],
      ['gpt-99', false],
      ['gpt-5', false],
      ['gpt-5.0', false],
      ['gpt-5-mini', false],
      ['gpt-5-nano', false],
      ['gpt-5-pro', false],
      ['gpt-5-chat-latest', false],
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
        supportsAudioUnderstanding: false,
        supportsVideoUnderstanding: false,
        supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
        supportsNonReasoningParameters: false,
        supportsPromptCacheBreakpoints: true,
      });
    });

    it.each(['gpt-6.2-astra', 'gpt-6.2-sol'])(
      'supports the documented %s capabilities',
      modelId => {
        expect(getOpenAILanguageModelCapabilities(modelId)).toEqual({
          isReasoningModel: true,
          systemMessageMode: 'developer',
          supportsFlexProcessing: true,
          supportsPriorityProcessing: true,
          supportsConfigurationUpdate: true,
          supportsAsyncToolCalling: true,
          supportsAudioUnderstanding: false,
          supportsVideoUnderstanding: false,
          supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
          supportsNonReasoningParameters: false,
          supportsPromptCacheBreakpoints: true,
        });
      },
    );

    it('supports the documented gpt-6.3-astra capabilities', () => {
      expect(getOpenAILanguageModelCapabilities('gpt-6.3-astra')).toEqual({
        isReasoningModel: true,
        systemMessageMode: 'developer',
        supportsFlexProcessing: true,
        supportsPriorityProcessing: true,
        supportsConfigurationUpdate: true,
        supportsAsyncToolCalling: true,
        supportsAudioUnderstanding: true,
        supportsVideoUnderstanding: true,
        supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
        supportsNonReasoningParameters: false,
        supportsPromptCacheBreakpoints: true,
      });
    });

    it('supports the documented GPT-6.1 Terra capabilities', () => {
      expect(getOpenAILanguageModelCapabilities('gpt-6.1-terra')).toEqual({
        isReasoningModel: true,
        systemMessageMode: 'developer',
        supportsFlexProcessing: true,
        supportsPriorityProcessing: true,
        supportsConfigurationUpdate: true,
        supportsAsyncToolCalling: true,
        supportsAudioUnderstanding: false,
        supportsVideoUnderstanding: false,
        supportedReasoningEfforts: [
          'none',
          'low',
          'medium',
          'high',
          'xhigh',
          'max',
        ],
        supportsNonReasoningParameters: false,
        supportsPromptCacheBreakpoints: true,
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
      ['gpt-5.6', false],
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
      ['gpt-5.6', undefined],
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
      ['gpt-5.4-nano', false],
      ['gpt-5.99', true],
      ['gpt-6-astra', true],
      ['gpt-99', true],
      ['gpt-99-nano', false],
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

  describe('supportsAudioUnderstanding', () => {
    it('gates Responses API audio understanding to the exact gpt-6.3-astra model ID', () => {
      expect(
        getOpenAILanguageModelCapabilities('gpt-6.3-astra')
          .supportsAudioUnderstanding,
      ).toBe(true);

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
        expect(
          getOpenAILanguageModelCapabilities(modelId)
            .supportsAudioUnderstanding,
        ).toBe(false);
      }
    });
  });

  describe('supportsVideoUnderstanding', () => {
    it('gates video understanding to the exact gpt-6.3-astra model ID', () => {
      expect(
        getOpenAILanguageModelCapabilities('gpt-6.3-astra')
          .supportsVideoUnderstanding,
      ).toBe(true);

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
        expect(
          getOpenAILanguageModelCapabilities(modelId)
            .supportsVideoUnderstanding,
        ).toBe(false);
      }
    });
  });

  // Expected values are those of the OpenAI model catalog on the main branch.
  describe('supportsPromptCacheBreakpoints', () => {
    it.each([
      ['gpt-6.3-astra', true],
      ['gpt-6.2-astra', true],
      ['gpt-6.2-sol', true],
      ['gpt-6-astra', true],
      ['gpt-6.1-sol', true],
      ['gpt-6.1-terra', true],
      ['gpt-6-luna', true],
      ['gpt-6-sol', true],
      ['gpt-5.6', true],
      ['gpt-5.6-luna', true],
      ['gpt-5.6-sol', true],
      ['gpt-5.6-terra', true],
      ['gpt-5.5', false],
      ['gpt-5.4-pro', false],
      ['gpt-5.4', false],
      ['gpt-5.4-mini', false],
      ['gpt-5.4-nano', false],
      ['gpt-5.3-chat-latest', false],
      ['gpt-5.2-pro', false],
      ['gpt-5.2-chat-latest', false],
      ['gpt-5.2', false],
      ['gpt-5.1-codex-mini', false],
      ['gpt-5.1-codex', false],
      ['gpt-5.1-chat-latest', false],
      ['gpt-5.1', false],
      ['gpt-5-pro', false],
      ['gpt-5', false],
      ['gpt-5-mini', false],
      ['gpt-5-nano', false],
      ['gpt-5-codex', false],
      ['gpt-5-chat-latest', false],
      ['gpt-4.1', false],
      ['gpt-4.1-mini', false],
      ['gpt-4.1-nano', false],
      ['gpt-4o', false],
      ['gpt-4o-mini', false],
      ['gpt-3.5-turbo', false],
      ['gpt-3.5-turbo-0125', false],
      ['gpt-3.5-turbo-1106', false],
      ['gpt-3.5-turbo-16k', false],
      ['gpt-4.1-2025-04-14', false],
      ['gpt-4.1-mini-2025-04-14', false],
      ['gpt-4.1-nano-2025-04-14', false],
      ['gpt-4o-2024-05-13', false],
      ['gpt-4o-2024-08-06', false],
      ['gpt-4o-2024-11-20', false],
      ['gpt-4o-audio-preview', false],
      ['gpt-4o-audio-preview-2024-12-17', false],
      ['gpt-4o-audio-preview-2025-06-03', false],
      ['gpt-4o-mini-2024-07-18', false],
      ['gpt-4o-mini-audio-preview', false],
      ['gpt-4o-mini-audio-preview-2024-12-17', false],
      ['gpt-4o-mini-search-preview', false],
      ['gpt-4o-mini-search-preview-2025-03-11', false],
      ['gpt-4o-search-preview', false],
      ['gpt-4o-search-preview-2025-03-11', false],
      ['gpt-5-2025-08-07', false],
      ['gpt-5-mini-2025-08-07', false],
      ['gpt-5-nano-2025-08-07', false],
      ['gpt-5.1-2025-11-13', false],
      ['gpt-5.2-2025-12-11', false],
      ['gpt-5.2-pro-2025-12-11', false],
      ['gpt-5.4-2026-03-05', false],
      ['gpt-5.4-mini-2026-03-17', false],
      ['gpt-5.4-nano-2026-03-17', false],
      ['gpt-5.4-pro-2026-03-05', false],
      ['gpt-5.5-2026-04-23', false],
      ['o1', false],
      ['o1-2024-12-17', false],
      ['o3', false],
      ['o3-2025-04-16', false],
      ['o3-mini', false],
      ['o3-mini-2025-01-31', false],
      ['o4-mini', false],
      ['o4-mini-2025-04-16', false],
      ['gpt-5-pro-2025-10-06', false],
      ['gpt-5.1-codex-max', false],
      ['gpt-5.2-codex', false],
      ['gpt-5.3-codex', false],
      ['gpt-3.5-turbo-instruct', false],
      ['gpt-3.5-turbo-instruct-0914', false],
    ] as const)('documented model %s: %s', (modelId, expected) => {
      expect(
        getOpenAILanguageModelCapabilities(modelId)
          .supportsPromptCacheBreakpoints,
      ).toBe(expected);
    });

    it.each([
      ['gpt-99', true],
      ['gpt-7-mini', true],
      ['o5', true],
      ['gpt-5.6-2027-01-01', true],
      ['gpt-6-sol-2026-09-01', true],
      ['gpt-5.6-chat-latest', true],
      ['gpt-4o-2099-01-01', false],
      ['gpt-5.4-pro-2026-01-01', false],
      ['gpt-5.2-chat-latest-2026-01-01', false],
      ['gpt-5-chat', 'unknown'],
      ['gpt-6-chat-latest', 'unknown'],
      ['gpt-4', 'unknown'],
      ['gpt-4-turbo', 'unknown'],
      ['gpt-4.5-preview', 'unknown'],
      ['chatgpt-4o-latest', 'unknown'],
      ['gpt-oss-120b', 'unknown'],
      ['custom-model', 'unknown'],
      ['my-deployment', 'unknown'],
      ['ft:gpt-4o-mini-2024-07-18:my-org::abc123', 'unknown'],
      ['claude-3', 'unknown'],
    ] as const)('undocumented model %s: %s', (modelId, expected) => {
      expect(
        getOpenAILanguageModelCapabilities(modelId)
          .supportsPromptCacheBreakpoints,
      ).toBe(expected);
    });
  });
});
