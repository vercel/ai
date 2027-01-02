export type OpenAILanguageModelCapabilities = {
  isReasoningModel: boolean;
  systemMessageMode: 'remove' | 'system' | 'developer';
  supportsFlexProcessing: boolean;
  supportsPriorityProcessing: boolean;
  supportsConfigurationUpdate: boolean;
  supportsAsyncToolCalling: boolean;
  supportsAudioUnderstanding: boolean;
  supportsVideoUnderstanding: boolean;
  supportedReasoningEfforts: readonly string[] | undefined;

  /**
   * Allow temperature, topP, logProbs when reasoningEffort is none.
   */
  supportsNonReasoningParameters: boolean;

  /**
   * Whether the model accepts prompt cache breakpoints on messages and content
   * parts. `false` means the model rejects them. `'unknown'` is used for IDs
   * that are not recognized OpenAI models, such as custom deployments.
   */
  supportsPromptCacheBreakpoints: boolean | 'unknown';
};

/**
 * OpenAI models that reject prompt cache breakpoints. Dated snapshots of these
 * models reject them too.
 */
const modelIdsWithoutPromptCacheBreakpoints = new Set([
  'gpt-3.5-turbo',
  'gpt-3.5-turbo-0125',
  'gpt-3.5-turbo-1106',
  'gpt-3.5-turbo-16k',
  'gpt-3.5-turbo-instruct',
  'gpt-3.5-turbo-instruct-0914',
  'gpt-4.1',
  'gpt-4.1-mini',
  'gpt-4.1-nano',
  'gpt-4o',
  'gpt-4o-audio-preview',
  'gpt-4o-mini',
  'gpt-4o-mini-audio-preview',
  'gpt-4o-mini-search-preview',
  'gpt-4o-search-preview',
  'gpt-5',
  'gpt-5-chat-latest',
  'gpt-5-codex',
  'gpt-5-mini',
  'gpt-5-nano',
  'gpt-5-pro',
  'gpt-5.1',
  'gpt-5.1-chat-latest',
  'gpt-5.1-codex',
  'gpt-5.1-codex-max',
  'gpt-5.1-codex-mini',
  'gpt-5.2',
  'gpt-5.2-chat-latest',
  'gpt-5.2-codex',
  'gpt-5.2-pro',
  'gpt-5.3-chat-latest',
  'gpt-5.3-codex',
  'gpt-5.4',
  'gpt-5.4-mini',
  'gpt-5.4-nano',
  'gpt-5.4-pro',
  'gpt-5.5',
  'o1',
  'o3',
  'o3-mini',
  'o4-mini',
]);

export function getOpenAILanguageModelCapabilities(
  modelId: string,
): OpenAILanguageModelCapabilities {
  const oSeriesVersion = getOSeriesVersion(modelId);
  const gptVersion = getGptVersion(modelId);
  const isGptChatModel =
    gptVersion?.minor == null &&
    (gptVersion?.variant?.startsWith('chat') ?? false);
  const isGptNanoModel = gptVersion?.variant?.startsWith('nano') ?? false;
  const isGpt6OrLaterModel = gptVersion != null && gptVersion.major >= 6;

  const isGpt6OrLaterModelWithNoneEffort =
    modelId === 'gpt-6-sol' ||
    modelId === 'gpt-6-luna' ||
    modelId === 'gpt-6.1-terra';

  const supportsFlexProcessing =
    (oSeriesVersion != null && oSeriesVersion >= 3) ||
    (gptVersion != null && gptVersion.major >= 5 && !isGptChatModel);

  const supportsPriorityProcessing =
    modelId.startsWith('gpt-4') ||
    (gptVersion != null &&
      gptVersion.major >= 5 &&
      !isGptNanoModel &&
      !isGptChatModel) ||
    (oSeriesVersion != null && oSeriesVersion >= 3);

  // Only recognizable OpenAI model families should use the developer role.
  // Fine-tuned, third-party, and custom model IDs keep conservative defaults.
  const isReasoningModel =
    oSeriesVersion != null ||
    (gptVersion != null && gptVersion.major >= 5 && !isGptChatModel);

  // https://platform.openai.com/docs/guides/latest-model#gpt-5-1-parameter-compatibility
  // GPT-5.1 and later model families support temperature, topP, logProbs when reasoningEffort is none.
  const supportsNonReasoningParameters =
    !isGpt6OrLaterModel &&
    gptVersion != null &&
    (gptVersion.major > 5 ||
      (gptVersion.major === 5 && (gptVersion.minor ?? 0) >= 1));

  const systemMessageMode = isReasoningModel ? 'developer' : 'system';

  // OpenAI reasoning models that are not listed as rejecting breakpoints are
  // GPT-5.6 and later models, or newer models that are not listed yet.
  const supportsPromptCacheBreakpoints =
    modelIdsWithoutPromptCacheBreakpoints.has(modelId) ||
    modelIdsWithoutPromptCacheBreakpoints.has(
      modelId.replace(/-\d{4}-\d{2}-\d{2}$/, ''),
    )
      ? false
      : isReasoningModel
        ? true
        : 'unknown';

  return {
    supportsFlexProcessing,
    supportsPriorityProcessing,
    supportsConfigurationUpdate: isGpt6OrLaterModel,
    supportsAsyncToolCalling: isGpt6OrLaterModel,
    supportsAudioUnderstanding: modelId === 'gpt-6.3-astra',
    supportsVideoUnderstanding: modelId === 'gpt-6.3-astra',
    supportedReasoningEfforts: isGpt6OrLaterModelWithNoneEffort
      ? ['none', 'low', 'medium', 'high', 'xhigh', 'max']
      : isGpt6OrLaterModel
        ? ['low', 'medium', 'high', 'xhigh', 'max']
        : undefined,
    isReasoningModel,
    systemMessageMode,
    supportsNonReasoningParameters,
    supportsPromptCacheBreakpoints,
  };
}

function getOSeriesVersion(modelId: string): number | undefined {
  const match = /^o(\d+)(?:-|$)/.exec(modelId);
  return match == null ? undefined : Number(match[1]);
}

function getGptVersion(modelId: string):
  | {
      major: number;
      minor: number | undefined;
      variant: string | undefined;
    }
  | undefined {
  const match = /^gpt-(\d+)(?:\.(\d+))?(?:-(.+))?$/.exec(modelId);

  if (match == null) {
    return undefined;
  }

  return {
    major: Number(match[1]),
    minor: match[2] == null ? undefined : Number(match[2]),
    variant: match[3],
  };
}
