import type { ImageModelV4, SharedV4Warning } from '@ai-sdk/provider';
import {
  combineHeaders,
  convertImageModelFileToDataUri,
  createJsonResponseHandler,
  lazySchema,
  parseProviderOptions,
  postJsonToApi,
  resolve,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  zodSchema,
  type FetchFunction,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import { metaFailedResponseHandler } from './meta-error';
import {
  metaImageModelOptions,
  type MetaImageModelId,
} from './meta-image-model-options';
import { getMetaImageModelEntry } from './meta-model-catalog';

export type MetaImageModelConfig = {
  provider: string;
  baseURL: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  _internal?: {
    currentDate?: () => Date;
  };
};

export class MetaImageModel implements ImageModelV4 {
  readonly specificationVersion = 'v4';

  static [WORKFLOW_SERIALIZE](model: MetaImageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: MetaImageModelId;
    config: MetaImageModelConfig;
  }) {
    return new MetaImageModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  constructor(
    readonly modelId: MetaImageModelId,
    private readonly config: MetaImageModelConfig,
  ) {}

  get provider(): string {
    return this.config.provider;
  }

  get maxImagesPerCall(): number {
    return getMetaImageModelEntry(this.modelId).capabilities.image
      .maxImagesPerCall;
  }

  get supportsFileInputs(): boolean {
    return getMetaImageModelEntry(this.modelId).capabilities.image.fileInput;
  }

  get supportsMaskInputs(): boolean {
    return getMetaImageModelEntry(this.modelId).capabilities.image.maskInput;
  }

  async doGenerate({
    prompt,
    files,
    mask,
    n,
    size,
    aspectRatio,
    seed,
    providerOptions,
    headers,
    abortSignal,
  }: Parameters<ImageModelV4['doGenerate']>[0]): Promise<
    Awaited<ReturnType<ImageModelV4['doGenerate']>>
  > {
    const warnings: Array<SharedV4Warning> = [];

    if (aspectRatio != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'aspectRatio',
        details:
          'This model does not support aspect ratio. Use `size` instead, which sets the aspect ratio.',
      });
    }

    if (seed != null) {
      warnings.push({ type: 'unsupported', feature: 'seed' });
    }

    if (mask != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'mask',
        details:
          'Meta image edits do not support masks. The mask is not sent, so the edit applies to the whole image.',
      });
    }

    const metaOptions = await parseProviderOptions({
      provider: 'meta',
      providerOptions,
      schema: metaImageModelOptions,
    });

    const isEdit = files != null && files.length > 0;
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();

    const { value: response, responseHeaders } = await postJsonToApi({
      url: `${this.config.baseURL}${isEdit ? '/images/edits' : '/images/generations'}`,
      headers: combineHeaders(await resolve(this.config.headers), headers),
      body: {
        model: this.modelId,
        prompt,
        // Edits take a JSON body with data URLs or URLs. The OpenAI multipart
        // format is not used, because it cannot carry Meta's own options.
        ...(isEdit && {
          images: files.map(file => ({
            image_url: convertImageModelFileToDataUri(file),
          })),
        }),
        n,
        size,
        response_format: 'b64_json',
        output_format: metaOptions?.outputFormat,
        reasoning_strength: metaOptions?.reasoningStrength,
        moderation: metaOptions?.moderation,
        temperature: metaOptions?.temperature,
        user: metaOptions?.user,
        ...(metaOptions?.toolEnablement != null && {
          tool_enablement: {
            enable_image_search: metaOptions.toolEnablement.enableImageSearch,
            enable_web_search: metaOptions.toolEnablement.enableWebSearch,
            enable_shell: metaOptions.toolEnablement.enableShell,
          },
        }),
      },
      failedResponseHandler: metaFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        metaImageResponseSchema,
      ),
      abortSignal,
      fetch: this.config.fetch,
    });

    return {
      images: response.data.map(image => image.b64_json),
      warnings,
      usage:
        response.usage != null
          ? {
              inputTokens: response.usage.input_tokens ?? undefined,
              outputTokens: response.usage.output_tokens ?? undefined,
              totalTokens: response.usage.total_tokens ?? undefined,
            }
          : undefined,
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders,
      },
      providerMetadata: {
        meta: {
          images: response.data.map(image => ({
            ...(image.revised_prompt != null && {
              revisedPrompt: image.revised_prompt,
            }),
            // Meta reports the size and format that it generated, which can
            // differ from the requested ones.
            ...(response.created != null && { created: response.created }),
            ...(response.size != null && { size: response.size }),
            ...(response.background != null && {
              background: response.background,
            }),
            ...(response.output_format != null && {
              outputFormat: response.output_format,
            }),
          })),
        },
      },
    };
  }
}

const metaImageResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      created: z.number().nullish(),
      size: z.string().nullish(),
      background: z.string().nullish(),
      output_format: z.string().nullish(),
      data: z.array(
        z.object({
          b64_json: z.string(),
          revised_prompt: z.string().nullish(),
        }),
      ),
      usage: z
        .object({
          input_tokens: z.number().nullish(),
          output_tokens: z.number().nullish(),
          total_tokens: z.number().nullish(),
        })
        .nullish(),
    }),
  ),
);
