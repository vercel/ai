import type {
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { OpenResponsesLanguageModelOptions } from './responses/open-responses-language-model-options';
/** Options are declared by the adapter; support depends on the configured backend. */
export const openResponsesProviderOptions = {
  language: {
    reasoningEffort: {
      description:
        'Provider-native reasoning effort. The value is passed through to the endpoint and takes precedence over the top-level `reasoning` setting.',
    },
    reasoningSummary: {
      description:
        "Controls reasoning summary output from the model. Valid values: 'concise', 'detailed', 'auto'.",
    },
    instructions: {
      description:
        'Additional instructions to guide the model for this request.',
    },
    systemMessageMode: {
      description:
        "How system messages are sent: 'system', 'developer', or 'remove'. When omitted, system messages are joined into `instructions`.",
    },
    store: {
      description: 'Whether to store the response for later retrieval.',
    },
    include: {
      description:
        'Additional output to include, such as encrypted reasoning or output token logprobs.',
    },
    previousResponseId: {
      description:
        'The ID of the response to use as the prior turn for this request.',
    },
    metadata: {
      description: 'Developer-defined metadata to store with the response.',
    },
    parallelToolCalls: {
      description: 'Whether the model may call multiple tools in parallel.',
    },
    maxToolCalls: {
      description:
        'Maximum number of tool calls the model may make while generating the response.',
    },
    safetyIdentifier: {
      description: 'Stable end-user identifier for abuse detection.',
    },
    promptCacheKey: {
      description: 'Key used when reading from or writing to the prompt cache.',
    },
    truncation: {
      description:
        "How input is truncated when it exceeds the context window: 'auto' or 'disabled'.",
    },
    serviceTier: {
      description:
        "Service tier for the request: 'auto', 'default', 'flex', or 'priority'.",
    },
    background: {
      description:
        'Whether to run the request in the background and return immediately.',
    },
    topLogprobs: {
      description:
        'Number of most likely tokens to return at each position (0 to 20).',
    },
    textVerbosity: {
      description:
        "Verbosity of generated text output: 'low', 'medium', or 'high'.",
    },
    strictJsonSchema: {
      description:
        'Whether to use strict JSON schema validation for structured outputs and tools.',
    },
    streamOptions: {
      description:
        'Options that control streamed response behavior, such as `includeObfuscation`.',
    },
  } satisfies Record<
    keyof OpenResponsesLanguageModelOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

/**
 * This protocol accepts arbitrary model IDs. Undeclared backend capabilities
 * remain unknown; a protocol name does not identify a hosted model inventory.
 */
export function getOpenResponsesModelEntry(_modelId: string) {
  return {
    capabilities: {
      language: {
        inputs: { image: 'unknown', audio: 'unknown' },
        objectGeneration: 'unknown',
        tools: { usage: 'unknown', streaming: 'unknown' },
        reasoning: { support: 'unknown' },
        sampling: {
          temperature: 'unknown',
          topP: 'unknown',
          logprobs: 'unknown',
        },
      },
    },
    providerOptions: {
      language: Object.fromEntries(
        Object.keys(openResponsesProviderOptions.language).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
  } satisfies ModelEntry;
}

/** An arbitrary configured model; this adapter does not own a hosted inventory. */
export const openResponsesModelCatalog = {
  '*': getOpenResponsesModelEntry('*'),
};
