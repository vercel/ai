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
};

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
