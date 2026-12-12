import {
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import fs from 'node:fs';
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

function prepareJsonFixtureResponse(
  filename: 'meta-image.1' | 'meta-image-edit.1' = 'meta-image.1',
) {
  server.urls[
    filename === 'meta-image.1' ? GENERATIONS_URL : EDITS_URL
  ].response = {
    type: 'json-value',
    headers: { 'x-request-id': 'req_abc123' },
    body: JSON.parse(
      fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
    ),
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
      prepareJsonFixtureResponse();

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
      prepareJsonFixtureResponse();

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
      prepareJsonFixtureResponse();
      const testDate = new Date('2026-01-01T00:00:00Z');

      const result = await new MetaImageModel('muse-image-1.0', {
        provider: 'meta.image',
        baseURL: 'https://api.meta.ai/v1',
        headers: { authorization: 'Bearer test-api-key' },
        _internal: { currentDate: () => testDate },
      }).doGenerate(callOptions);

      expect(result.images).toEqual([
        'UklGRnKXAQBXRUJQVlA4WAoAAAAEAAAAfwcA/wQAVlA4IBpMAQBw9wWdASqABwAF',
      ]);
      expect(result.warnings).toEqual([]);
      expect(result.usage).toEqual({
        inputTokens: 4012,
        outputTokens: 638,
        totalTokens: 4650,
      });
      // the request asks for no size, and Meta reports the one it generated:
      expect(result.providerMetadata).toEqual({
        meta: {
          images: [
            {
              created: 1796852784,
              size: '1920x1280',
              background: 'opaque',
              outputFormat: 'webp',
            },
          ],
        },
      });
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
        meta: {
          images: [{ revisedPrompt: 'A red fox.', created: 1714502400 }],
        },
      });
      expect(result.usage).toBeUndefined();
    });

    it('warns about unsupported settings', async () => {
      prepareJsonFixtureResponse();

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
      prepareJsonFixtureResponse('meta-image-edit.1');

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
      prepareJsonFixtureResponse('meta-image-edit.1');

      const result = await model.doGenerate({
        ...callOptions,
        files: [{ type: 'url', url: 'https://example.com/fox.png' }],
        mask: { type: 'url', url: 'https://example.com/mask.png' },
      });

      expect(result.warnings).toEqual([
        {
          type: 'unsupported',
          feature: 'mask',
          details:
            'Meta image edits do not support masks. The mask is not sent, so the edit applies to the whole image.',
        },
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

      prepareJsonFixtureResponse();
      const result = await restored.doGenerate(callOptions);

      expect(result.images).toHaveLength(1);
      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer test-api-key',
      });
    });
  });
});
