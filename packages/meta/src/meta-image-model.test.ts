import {
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it, vi } from 'vitest';
import { MetaImageModel } from './meta-image-model';
import { createMeta } from './meta-provider';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const GENERATIONS_URL = 'https://api.meta.ai/v1/images/generations';
const EDITS_URL = 'https://api.meta.ai/v1/images/edits';

const server = createTestServer({
  [GENERATIONS_URL]: {},
  [EDITS_URL]: {},
});

const prompt = 'A watercolor painting of a red fox';

const provider = createMeta({ apiKey: 'test-api-key' });
const model = provider.image('muse-image-1.0');

const callOptions = {
  prompt,
  files: undefined,
  mask: undefined,
  n: 1,
  size: undefined,
  aspectRatio: undefined,
  seed: undefined,
  providerOptions: {},
} as const;

// Shaped after the `ImagesResponse` schema in the Meta Model API reference.
function prepareJsonResponse(
  url: typeof GENERATIONS_URL | typeof EDITS_URL = GENERATIONS_URL,
) {
  server.urls[url].response = {
    type: 'json-value',
    headers: { 'x-request-id': 'req_abc123' },
    body: {
      created: 1714502400,
      data: [{ b64_json: 'base64-image-1' }, { b64_json: 'base64-image-2' }],
      output_format: 'webp',
      usage: {
        input_tokens: 12,
        input_tokens_details: { image_tokens: 0, text_tokens: 12 },
        output_tokens: 4096,
        total_tokens: 4108,
      },
    },
  };
}

describe('MetaImageModel', () => {
  it('exposes the model information', () => {
    expect(model.provider).toBe('meta.image');
    expect(model.modelId).toBe('muse-image-1.0');
    expect(model.specificationVersion).toBe('v4');
    expect(model.maxImagesPerCall).toBe(10);
    expect(model.supportsFileInputs).toBe(true);
    expect(model.supportsMaskInputs).toBe(false);
  });

  describe('image generation', () => {
    it('sends the request to the generations endpoint', async () => {
      prepareJsonResponse();

      await model.doGenerate({
        ...callOptions,
        n: 2,
        size: '1792x1024',
        headers: { 'x-custom-header': 'custom' },
      });

      expect(server.calls[0].requestUrl).toBe(GENERATIONS_URL);
      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer test-api-key',
        'content-type': 'application/json',
        'x-custom-header': 'custom',
      });
      expect(server.calls[0].requestUserAgent).toContain(
        'ai-sdk-meta/0.0.0-test',
      );
      expect(await server.calls[0].requestBodyJson).toEqual({
        model: 'muse-image-1.0',
        prompt,
        n: 2,
        size: '1792x1024',
        response_format: 'b64_json',
      });
    });

    it('sends the Meta options', async () => {
      prepareJsonResponse();

      await model.doGenerate({
        ...callOptions,
        providerOptions: {
          meta: {
            outputFormat: 'png',
            reasoningStrength: 'low',
            moderation: 'low',
            temperature: 0.4,
            user: 'user-1',
            toolEnablement: { enableImageSearch: false, enableShell: true },
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toEqual({
        model: 'muse-image-1.0',
        prompt,
        n: 1,
        response_format: 'b64_json',
        output_format: 'png',
        reasoning_strength: 'low',
        moderation: 'low',
        temperature: 0.4,
        user: 'user-1',
        tool_enablement: { enable_image_search: false, enable_shell: true },
      });
    });

    it('returns the images, usage, and response information', async () => {
      prepareJsonResponse();
      const testDate = new Date('2026-01-01T00:00:00Z');

      const result = await new MetaImageModel('muse-image-1.0', {
        provider: 'meta.image',
        baseURL: 'https://api.meta.ai/v1',
        headers: { authorization: 'Bearer test-api-key' },
        _internal: { currentDate: () => testDate },
      }).doGenerate(callOptions);

      expect(result.images).toEqual(['base64-image-1', 'base64-image-2']);
      expect(result.warnings).toEqual([]);
      expect(result.usage).toEqual({
        inputTokens: 12,
        outputTokens: 4096,
        totalTokens: 4108,
      });
      expect(result.providerMetadata).toEqual({ meta: { images: [{}, {}] } });
      expect(result.response).toMatchObject({
        timestamp: testDate,
        modelId: 'muse-image-1.0',
        headers: { 'x-request-id': 'req_abc123' },
      });
    });

    it('returns the revised prompts', async () => {
      server.urls[GENERATIONS_URL].response = {
        type: 'json-value',
        body: {
          created: 1714502400,
          data: [{ b64_json: 'base64-image-1', revised_prompt: 'A red fox.' }],
        },
      };

      const result = await model.doGenerate(callOptions);

      expect(result.providerMetadata).toEqual({
        meta: { images: [{ revisedPrompt: 'A red fox.' }] },
      });
      expect(result.usage).toBeUndefined();
    });

    it('warns about unsupported settings', async () => {
      prepareJsonResponse();

      const result = await model.doGenerate({
        ...callOptions,
        aspectRatio: '16:9',
        seed: 123,
      });

      expect(result.warnings).toEqual([
        {
          type: 'unsupported',
          feature: 'aspectRatio',
          details:
            'This model does not support aspect ratio. Use `size` instead, which sets the aspect ratio.',
        },
        { type: 'unsupported', feature: 'seed' },
      ]);
      expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
        'aspect_ratio',
      );
    });

    it('throws the error message from the API', async () => {
      server.urls[GENERATIONS_URL].response = {
        type: 'error',
        status: 400,
        body: JSON.stringify({
          error: {
            message: 'moderation is not supported for this model',
            type: 'invalid_request_error',
            param: 'moderation',
            code: 'unsupported_parameter',
          },
        }),
      };

      await expect(model.doGenerate(callOptions)).rejects.toMatchObject({
        message: 'moderation is not supported for this model',
        statusCode: 400,
      });
    });
  });

  describe('image editing', () => {
    it('sends the input images in a JSON body', async () => {
      prepareJsonResponse(EDITS_URL);

      await model.doGenerate({
        ...callOptions,
        prompt: 'Add a red wool hat',
        files: [
          {
            type: 'file',
            data: new Uint8Array([137, 80, 78, 71]),
            mediaType: 'image/png',
          },
          { type: 'file', data: 'UklGRg==', mediaType: 'image/webp' },
          { type: 'url', url: 'https://example.com/mug.webp' },
        ],
        providerOptions: { meta: { reasoningStrength: 'low' } },
      });

      expect(server.calls[0].requestUrl).toBe(EDITS_URL);
      expect(server.calls[0].requestHeaders).toMatchObject({
        'content-type': 'application/json',
      });
      expect(await server.calls[0].requestBodyJson).toEqual({
        model: 'muse-image-1.0',
        prompt: 'Add a red wool hat',
        images: [
          { image_url: 'data:image/png;base64,iVBORw==' },
          { image_url: 'data:image/webp;base64,UklGRg==' },
          { image_url: 'https://example.com/mug.webp' },
        ],
        n: 1,
        response_format: 'b64_json',
        reasoning_strength: 'low',
      });
    });

    it('warns that masks are not supported', async () => {
      prepareJsonResponse(EDITS_URL);

      const result = await model.doGenerate({
        ...callOptions,
        files: [{ type: 'url', url: 'https://example.com/fox.png' }],
        mask: { type: 'url', url: 'https://example.com/mask.png' },
      });

      expect(result.warnings).toEqual([
        { type: 'unsupported', feature: 'mask' },
      ]);
      expect(await server.calls[0].requestBodyJson).not.toHaveProperty('mask');
    });
  });

  describe('workflow serialization', () => {
    it('restores a model that sends the same request', async () => {
      const serialized = MetaImageModel[WORKFLOW_SERIALIZE](
        model as MetaImageModel,
      );

      expect(serialized).toEqual({
        modelId: 'muse-image-1.0',
        config: {
          provider: 'meta.image',
          baseURL: 'https://api.meta.ai/v1',
          headers: {
            authorization: 'Bearer test-api-key',
            'user-agent': 'ai-sdk-meta/0.0.0-test',
          },
        },
      });

      const restored = MetaImageModel[WORKFLOW_DESERIALIZE](
        JSON.parse(JSON.stringify(serialized)),
      );

      prepareJsonResponse();
      const result = await restored.doGenerate(callOptions);

      expect(result.images).toHaveLength(2);
      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer test-api-key',
      });
    });
  });
});
