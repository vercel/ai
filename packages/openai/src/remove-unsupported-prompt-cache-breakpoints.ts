import type {
  LanguageModelV4Message,
  LanguageModelV4Prompt,
  LanguageModelV4ToolResultPart,
  ModelCapability,
  SharedV4ProviderOptions,
  SharedV4Warning,
} from '@ai-sdk/provider';

/**
 * Returns the prompt without prompt cache breakpoints when the model does not
 * support them, and adds a warning when it removed one. A model without
 * support rejects a request that contains a breakpoint.
 *
 * The prompt is returned as is when support is `true`, conditional, or
 * `'unknown'`.
 */
export function removeUnsupportedPromptCacheBreakpoints({
  prompt,
  providerOptionsNames,
  support,
  warnings,
}: {
  prompt: LanguageModelV4Prompt;
  /** `providerOptions` keys that the model reads breakpoints from. */
  providerOptionsNames: readonly string[];
  support: ModelCapability;
  warnings: Array<SharedV4Warning>;
}): LanguageModelV4Prompt {
  if (support !== false) {
    return prompt;
  }

  let removed = false;

  function withoutBreakpoint<
    VALUE extends { providerOptions?: SharedV4ProviderOptions },
  >(value: VALUE): VALUE {
    const { providerOptions } = value;
    const optionsWithoutBreakpoint: SharedV4ProviderOptions = {};

    for (const name of providerOptionsNames) {
      const options = providerOptions?.[name];

      if (options?.promptCacheBreakpoint == null) {
        continue;
      }

      const { promptCacheBreakpoint: _promptCacheBreakpoint, ...rest } =
        options;
      optionsWithoutBreakpoint[name] = rest;
    }

    if (Object.keys(optionsWithoutBreakpoint).length === 0) {
      return value;
    }

    removed = true;

    return {
      ...value,
      providerOptions: { ...providerOptions, ...optionsWithoutBreakpoint },
    };
  }

  function withoutToolResultBreakpoints(
    part: LanguageModelV4ToolResultPart,
  ): LanguageModelV4ToolResultPart {
    const { output } = part;

    return {
      ...withoutBreakpoint(part),
      output:
        output.type === 'content'
          ? { ...output, value: output.value.map(withoutBreakpoint) }
          : withoutBreakpoint(output),
    };
  }

  const promptWithoutBreakpoints = prompt.map(
    (message): LanguageModelV4Message => {
      switch (message.role) {
        case 'system':
          return withoutBreakpoint(message);
        case 'user':
          return {
            ...withoutBreakpoint(message),
            content: message.content.map(withoutBreakpoint),
          };
        case 'assistant':
          return {
            ...withoutBreakpoint(message),
            content: message.content.map(part =>
              part.type === 'tool-result'
                ? withoutToolResultBreakpoints(part)
                : withoutBreakpoint(part),
            ),
          };
        case 'tool':
          return {
            ...withoutBreakpoint(message),
            content: message.content.map(part =>
              part.type === 'tool-result'
                ? withoutToolResultBreakpoints(part)
                : withoutBreakpoint(part),
            ),
          };
      }
    },
  );

  if (!removed) {
    return prompt;
  }

  warnings.push({
    type: 'unsupported',
    feature: 'promptCacheBreakpoint',
    details:
      'This model does not support prompt cache breakpoints, so they were not sent.',
  });

  return promptWithoutBreakpoints;
}
