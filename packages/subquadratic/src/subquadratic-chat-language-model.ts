import { OpenAICompatibleChatLanguageModel } from '@ai-sdk/openai-compatible';
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4GenerateResult,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
  SharedV4ProviderMetadata,
  SharedV4Warning,
} from '@ai-sdk/provider';
import {
  mapReasoningToProviderEffort,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import type { SubquadraticChatModelId } from './subquadratic-chat-language-model-options';
import type { SubquadraticConfig } from './subquadratic-config';
import { subquadraticRequestDefaults } from './subquadratic-model-catalog';

/**
 * SubQ chat completions over the OpenAI-compatible protocol. The model keeps
 * its serializable settings and rebuilds the OpenAI-compatible model from them,
 * so the URL and request adapters survive workflow serialization.
 */
export class SubquadraticChatLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';
  private readonly chat: OpenAICompatibleChatLanguageModel;

  static [WORKFLOW_SERIALIZE](model: SubquadraticChatLanguageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: SubquadraticChatModelId;
    config: SubquadraticConfig;
  }) {
    return new SubquadraticChatLanguageModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  constructor(
    readonly modelId: SubquadraticChatModelId,
    private readonly config: SubquadraticConfig,
  ) {
    this.chat = new OpenAICompatibleChatLanguageModel(modelId, {
      provider: config.provider,
      url: ({ path }) => `${config.baseURL}${path}`,
      headers: config.headers,
      fetch: config.fetch,
      // Or stream_options.include_usage is omitted and streams report no usage.
      includeUsage: true,
      supportsStructuredOutputs:
        subquadraticRequestDefaults.language.supportsStructuredOutputs,
      mapReasoning: ({ reasoning, warnings }) =>
        mapReasoningToProviderEffort({
          reasoning,
          effortMap: subquadraticRequestDefaults.language.reasoningEffortMap,
          warnings,
        }),
      transformRequestBody: transformSubquadraticRequestBody,
    });
  }

  get provider() {
    return this.config.provider;
  }

  get supportedUrls() {
    return this.chat.supportedUrls;
  }

  async doGenerate(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4GenerateResult> {
    const result = await this.chat.doGenerate(
      withEncryptedReasoningAsText(options),
    );
    return {
      ...result,
      content: result.content.map(part =>
        part.type === 'reasoning' && encryptedReasoning.test(part.text)
          ? {
              ...part,
              text: '',
              providerMetadata: withEncryptedContent(
                part.providerMetadata,
                part.text,
              ),
            }
          : part,
      ),
    };
  }

  async doStream(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4StreamResult> {
    const result = await this.chat.doStream(
      withEncryptedReasoningAsText(options),
    );
    return {
      ...result,
      stream: result.stream.pipeThrough(createEncryptedReasoningTransform()),
    };
  }
}

// SubQ returns reasoning only as an encrypted trace in `reasoning`. The trace
// is exposed as empty reasoning text with `encryptedContent` in provider
// metadata, and sent back as `reasoning_content`, which SubQ decrypts into the
// prompt. Reasoning that does not match is passed through as text.
const encryptedReasoning = /^rt1\.\d+\.[A-Za-z0-9+/=]+$/;
// Matches every prefix of an encrypted trace.
const encryptedReasoningPrefix =
  /^(?:r(?:t(?:1(?:\.(?:\d+(?:\.[A-Za-z0-9+/=]*)?)?)?)?)?)?$/;

function withEncryptedContent(
  providerMetadata: SharedV4ProviderMetadata | undefined,
  encryptedContent: string,
): SharedV4ProviderMetadata {
  return {
    ...providerMetadata,
    subquadratic: { ...providerMetadata?.subquadratic, encryptedContent },
  };
}

function withEncryptedReasoningAsText(
  options: LanguageModelV4CallOptions,
): LanguageModelV4CallOptions {
  return {
    ...options,
    prompt: options.prompt.map(message =>
      message.role === 'assistant'
        ? {
            ...message,
            content: message.content.map(part => {
              const encryptedContent =
                part.type === 'reasoning'
                  ? part.providerOptions?.subquadratic?.encryptedContent
                  : undefined;
              return typeof encryptedContent === 'string'
                ? { ...part, text: encryptedContent }
                : part;
            }),
          }
        : message,
    ),
  };
}

/**
 * Holds reasoning deltas while they can still be an encrypted trace, so a
 * trace split across chunks is never emitted as text. Other reasoning is
 * released as soon as it stops matching.
 */
function createEncryptedReasoningTransform() {
  const held = new Map<string, string>();
  return new TransformStream<
    LanguageModelV4StreamPart,
    LanguageModelV4StreamPart
  >({
    transform(part, controller) {
      switch (part.type) {
        case 'reasoning-start':
          held.set(part.id, '');
          controller.enqueue(part);
          return;
        case 'reasoning-delta': {
          const text = held.get(part.id);
          if (text == null) {
            controller.enqueue(part);
            return;
          }
          const next = text + part.delta;
          if (encryptedReasoningPrefix.test(next)) {
            held.set(part.id, next);
            return;
          }
          held.delete(part.id);
          controller.enqueue({ ...part, delta: next });
          return;
        }
        case 'reasoning-end': {
          const text = held.get(part.id);
          held.delete(part.id);
          if (text != null && encryptedReasoning.test(text)) {
            controller.enqueue({
              ...part,
              providerMetadata: withEncryptedContent(
                part.providerMetadata,
                text,
              ),
            });
            return;
          }
          if (text) {
            controller.enqueue({
              type: 'reasoning-delta',
              id: part.id,
              delta: text,
            });
          }
          controller.enqueue(part);
          return;
        }
        default:
          controller.enqueue(part);
      }
    },
  });
}

/**
 * Adapts the OpenAI-compatible request body to what the Chat Completions API
 * accepts. SubQ rejects any `temperature` other than 1, and forced tool choice
 * returns tool calls as text instead of `tool_calls`.
 */
function transformSubquadraticRequestBody(
  args: Record<string, any>,
  warnings?: SharedV4Warning[],
): Record<string, any> {
  const { temperature, tool_choice: toolChoice, tools, ...rest } = args;

  if (temperature != null && temperature !== 1) {
    warnings?.push({
      type: 'unsupported',
      feature: 'temperature',
      details: 'SubQ only supports a temperature of 1. temperature is omitted.',
    });
  }

  if (toolChoice === 'required') {
    warnings?.push({
      type: 'unsupported',
      feature: 'toolChoice',
      details:
        `toolChoice 'required' is not supported by this model because it does not return forced tool calls as tool calls. ` +
        `Using 'auto' instead. Instruct the model to use a tool in the prompt and verify that a tool call was made.`,
    });
  }

  const toolName: string | undefined =
    typeof toolChoice === 'object' ? toolChoice?.function?.name : undefined;
  if (toolName != null) {
    warnings?.push({
      type: 'unsupported',
      feature: 'toolChoice',
      details:
        `toolChoice 'tool' is not supported by this model because it does not return forced tool calls as tool calls. ` +
        `Only the '${toolName}' tool is sent with 'auto' tool choice. ` +
        `Instruct the model to use the tool in the prompt and verify that a tool call was made.`,
    });
  }

  return {
    ...rest,
    ...(temperature === 1 && { temperature }),
    tools:
      toolName != null
        ? tools?.filter(
            (tool: { function?: { name?: string } }) =>
              tool.function?.name === toolName,
          )
        : tools,
    tool_choice:
      toolChoice === 'required' || toolName != null ? 'auto' : toolChoice,
  };
}
