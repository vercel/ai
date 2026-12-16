import fs from 'node:fs';

import { InvalidArgumentError } from '@ai-sdk/provider';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { openaiModelCapabilities } from '../openai-model-catalog';
import { createOpenAI } from '../openai-provider';
import { OpenAIImageModel } from './openai-image-model';
import type {
  OpenAIImageModelEditOptions,
  OpenAIImageModelGenerationOptions,
} from './openai-image-model-options';
import { describe, it, expect, vi } from 'vitest';

vi.mock('../version', () => ({
  VERSION: '0.0.0-test',
}));

const prompt = 'A cute baby sea otter';

const provider = createOpenAI({ apiKey: 'test-api-key' });
const model = provider.image('dall-e-3');

const server = createTestServer({
  'https://api.openai.com/v1/images/generations': {},
  'https://api.openai.com/v1/images/edits': {},
});

describe('image output capabilities', () => {
  it.each(['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'])(
    'advertises SVG, GIF and complexity for %s',
    modelId => {
      expect(
        openaiModelCapabilities(modelId)?.endpoints.image?.capabilities,
      ).toMatchObject({
        outputFormats: ['png', 'jpeg', 'webp', 'gif', 'svg'],
        complexity: true,
      });
    },
  );

  it.each([
    'gpt-image-2.5-flare',
    'gpt-image-2.5-flare-2026-09-08',
    'gpt-image-1.5',
  ])('advertises raster formats without complexity for %s', modelId => {
    expect(
      openaiModelCapabilities(modelId)?.endpoints.image?.capabilities,
    ).toMatchObject({
      outputFormats: ['png', 'jpeg', 'webp'],
      complexity: false,
    });
  });
});

describe('image editing capabilities', () => {
  it.each([
    'dall-e-2',
    'gpt-image-1',
    'gpt-image-1-mini',
    'gpt-image-1.5',
    'gpt-image-2',
    'gpt-image-2.6-flare',
    'gpt-image-2.6-sunburst',
    'gpt-image-2.5-flare',
    'gpt-image-2.5-flare-2026-09-08',
    'gpt-image-2.5-sunburst',
    'gpt-image-2.5-sunburst-2026-09-08',
    'chatgpt-image-latest',
  ])('advertises file and mask support for %s', modelId => {
    const model = provider.image(modelId);

    expect(model.supportsFileInputs).toBe(true);
    expect(model.supportsMaskInputs).toBe(true);
  });

  it('advertises that dall-e-3 does not support editing inputs', () => {
    const model = provider.image('dall-e-3');

    expect(model.supportsFileInputs).toBe(false);
    expect(model.supportsMaskInputs).toBe(false);
  });

  it.each(['custom-image-model', 'gpt-image-custom', 'chatgpt-image-custom'])(
    'leaves editing support unknown for %s',
    modelId => {
      const model = provider.image(modelId);

      expect(model.supportsFileInputs).toBeUndefined();
      expect(model.supportsMaskInputs).toBeUndefined();
    },
  );
});

function prepareJsonFixtureResponse(
  filename: string,
  headers?: Record<string, string>,
) {
  server.urls['https://api.openai.com/v1/images/generations'].response = {
    type: 'json-value',
    headers,
    body: JSON.parse(
      fs.readFileSync(`src/image/__fixtures__/${filename}.json`, 'utf8'),
    ),
  };
}

function prepareEditFixtureResponse(
  filename: string,
  headers?: Record<string, string>,
) {
  server.urls['https://api.openai.com/v1/images/edits'].response = {
    type: 'json-value',
    headers,
    body: JSON.parse(
      fs.readFileSync(`src/image/__fixtures__/${filename}.json`, 'utf8'),
    ),
  };
}

describe('doGenerate', () => {
  describe.each(['gpt-image-2.5-flare', 'gpt-image-2.5-sunburst'])(
    '%s quality',
    modelId => {
      it.each(['xhigh', 'max'] as const)(
        'should pass %s quality',
        async quality => {
          prepareJsonFixtureResponse('openai-image');

          await provider.image(modelId).doGenerate({
            prompt,
            files: undefined,
            mask: undefined,
            n: 1,
            size: '1024x1024',
            aspectRatio: undefined,
            seed: undefined,
            providerOptions: {
              openai: { quality } satisfies OpenAIImageModelGenerationOptions,
            },
          });

          expect(await server.calls[0].requestBodyJson).toStrictEqual({
            model: modelId,
            prompt,
            n: 1,
            size: '1024x1024',
            quality,
          });
        },
      );
    },
  );

  it('should pass the model and the settings', async () => {
    prepareJsonFixtureResponse('openai-image');

    await model.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: { openai: { style: 'vivid' } },
    });

    expect(await server.calls[0].requestBodyJson).toStrictEqual({
      model: 'dall-e-3',
      prompt,
      n: 1,
      size: '1024x1024',
      style: 'vivid',
      response_format: 'b64_json',
    });
  });

  it('should map provider options to snake_case for /images/generations', async () => {
    prepareJsonFixtureResponse('openai-image');

    await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {
        openai: {
          quality: 'high',
          background: 'transparent',
          moderation: 'low',
          outputFormat: 'webp',
          outputCompression: 80,
          user: 'user-123',
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toStrictEqual({
      model: 'gpt-image-1',
      prompt,
      n: 1,
      size: '1024x1024',
      quality: 'high',
      background: 'transparent',
      moderation: 'low',
      output_format: 'webp',
      output_compression: 80,
      user: 'user-123',
    });
  });

  it('should pass headers', async () => {
    prepareJsonFixtureResponse('openai-image');

    const provider = createOpenAI({
      apiKey: 'test-api-key',
      organization: 'test-organization',
      project: 'test-project',
      headers: {
        'Custom-Provider-Header': 'provider-header-value',
      },
    });

    await provider.image('dall-e-3').doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: { openai: { style: 'vivid' } },
      headers: {
        'Custom-Request-Header': 'request-header-value',
      },
    });

    expect(server.calls[0].requestHeaders).toStrictEqual({
      authorization: 'Bearer test-api-key',
      'content-type': 'application/json',
      'custom-provider-header': 'provider-header-value',
      'custom-request-header': 'request-header-value',
      'openai-organization': 'test-organization',
      'openai-project': 'test-project',
    });
    expect(server.calls[0].requestUserAgent).toContain(
      `ai-sdk-openai/0.0.0-test`,
    );
  });

  it('should extract the generated images', async () => {
    prepareJsonFixtureResponse('openai-image');

    const result = await model.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: undefined,
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    expect(result.images).toMatchInlineSnapshot(`
      [
        "iVBORw0KGgoAAAANSUhEUgAABAAAAAQACAIAAADwf7zUAAA3CGNhQlgAADcIanVtYgAAAB5qdW1kYzJwYQARABCAAACqADibcQNj",
        "iVBORw0KGgoAAAANSUhEUgAABAAAAAQACAIAAADwf7zUAAEp2GNhQlgAASnYanVtYgAAAB5qdW1kYzJwYQARABCAAACqADibcQNj",
      ]
    `);
  });

  it('should return warnings for unsupported settings', async () => {
    prepareJsonFixtureResponse('openai-image');

    const result = await model.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: '1:1',
      seed: 123,
      providerOptions: {},
    });

    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "This model does not support aspect ratio. Use \`size\` instead.",
          "feature": "aspectRatio",
          "type": "unsupported",
        },
        {
          "feature": "seed",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should respect maxImagesPerCall setting', async () => {
    const defaultModel = provider.image('dall-e-2');
    expect(typeof defaultModel.maxImagesPerCall).toBe('function');
    if (typeof defaultModel.maxImagesPerCall !== 'function') {
      throw new Error('Expected maxImagesPerCall to be a function');
    }
    expect(defaultModel.maxImagesPerCall({ modelId: 'dall-e-2' })).toBe(10);

    const futureGptImageModel = provider.image('gpt-image-99');
    if (typeof futureGptImageModel.maxImagesPerCall !== 'function') {
      throw new Error('Expected maxImagesPerCall to be a function');
    }
    expect(
      futureGptImageModel.maxImagesPerCall({ modelId: 'gpt-image-99' }),
    ).toBe(10);

    const unknownModel = provider.image('unknown-model');
    if (typeof unknownModel.maxImagesPerCall !== 'function') {
      throw new Error('Expected maxImagesPerCall to be a function');
    }
    expect(unknownModel.maxImagesPerCall({ modelId: 'unknown-model' })).toBe(1);

    const gptImage26Model = provider.image('gpt-image-2.6-flare');
    if (typeof gptImage26Model.maxImagesPerCall !== 'function') {
      throw new Error('Expected maxImagesPerCall to be a function');
    }
    expect(
      gptImage26Model.maxImagesPerCall({ modelId: 'gpt-image-2.6-flare' }),
    ).toBe(10);
    expect(
      gptImage26Model.maxImagesPerCall({
        modelId: 'gpt-image-2.6-flare',
        providerOptions: { openai: { outputFormat: 'webp' } },
      }),
    ).toBe(10);
    expect(
      gptImage26Model.maxImagesPerCall({
        modelId: 'gpt-image-2.6-flare',
        providerOptions: { openai: { outputFormat: 'svg' } },
      }),
    ).toBe(1);
  });

  it('should include response data with timestamp, modelId and headers', async () => {
    prepareJsonFixtureResponse('openai-image', {
      'x-request-id': 'test-request-id',
      'x-ratelimit-remaining': '123',
    });

    const testDate = new Date('2024-03-15T12:00:00Z');

    const customModel = new OpenAIImageModel('dall-e-3', {
      provider: 'test-provider',
      url: () => 'https://api.openai.com/v1/images/generations',
      headers: () => ({}),
      _internal: {
        currentDate: () => testDate,
      },
    });

    const result = await customModel.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    expect(result.response).toMatchObject({
      timestamp: testDate,
      modelId: 'dall-e-3',
      headers: {
        'content-type': 'application/json',
        'x-request-id': 'test-request-id',
        'x-ratelimit-remaining': '123',
      },
    });
  });

  it('should use real date when no custom date provider is specified', async () => {
    prepareJsonFixtureResponse('openai-image');
    const beforeDate = new Date();

    const result = await model.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    const afterDate = new Date();

    expect(result.response.timestamp.getTime()).toBeGreaterThanOrEqual(
      beforeDate.getTime(),
    );
    expect(result.response.timestamp.getTime()).toBeLessThanOrEqual(
      afterDate.getTime(),
    );
    expect(result.response.modelId).toBe('dall-e-3');
  });

  it('should not include response_format for gpt-image-1', async () => {
    prepareJsonFixtureResponse('openai-image');

    const gptImageModel = provider.image('gpt-image-1');
    await gptImageModel.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    const requestBody =
      await server.calls[server.calls.length - 1].requestBodyJson;
    expect(requestBody).toStrictEqual({
      model: 'gpt-image-1',
      prompt,
      n: 1,
      size: '1024x1024',
    });

    expect(requestBody).not.toHaveProperty('response_format');
  });

  it('should not include response_format for gpt-image-2', async () => {
    prepareJsonFixtureResponse('openai-image');

    const gptImageModel = provider.image('gpt-image-2');
    await gptImageModel.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    const requestBody =
      await server.calls[server.calls.length - 1].requestBodyJson;
    expect(requestBody).toStrictEqual({
      model: 'gpt-image-2',
      prompt,
      n: 1,
      size: '1024x1024',
    });

    expect(requestBody).not.toHaveProperty('response_format');
  });

  it('should not include response_format for future gpt-image models', async () => {
    prepareJsonFixtureResponse('openai-image');

    const gptImageModel = provider.image('gpt-image-99');
    await gptImageModel.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    const requestBody =
      await server.calls[server.calls.length - 1].requestBodyJson;
    expect(requestBody).toStrictEqual({
      model: 'gpt-image-99',
      prompt,
      n: 1,
      size: '1024x1024',
    });

    expect(requestBody).not.toHaveProperty('response_format');
  });

  it('should not include response_format for chatgpt-image-latest', async () => {
    prepareJsonFixtureResponse('openai-image');

    const chatgptImageModel = provider.image('chatgpt-image-latest');
    await chatgptImageModel.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    const requestBody =
      await server.calls[server.calls.length - 1].requestBodyJson;
    expect(requestBody).toStrictEqual({
      model: 'chatgpt-image-latest',
      prompt,
      n: 1,
      size: '1024x1024',
    });

    expect(requestBody).not.toHaveProperty('response_format');
  });

  it('should not include response_format for date-suffixed gpt-image model IDs (Azure deployment names)', async () => {
    prepareJsonFixtureResponse('openai-image');

    const azureDeploymentModel = provider.image('gpt-image-1.5-2025-12-16');
    await azureDeploymentModel.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    const requestBody =
      await server.calls[server.calls.length - 1].requestBodyJson;
    expect(requestBody).toStrictEqual({
      model: 'gpt-image-1.5-2025-12-16',
      prompt,
      n: 1,
      size: '1024x1024',
    });

    expect(requestBody).not.toHaveProperty('response_format');
  });

  it('should handle null revised_prompt responses', async () => {
    server.urls['https://api.openai.com/v1/images/generations'].response = {
      type: 'json-value',
      body: {
        created: 1733837122,
        data: [
          {
            revised_prompt: null,
            b64_json: 'base64-image-1',
          },
        ],
      },
    };

    const result = await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    expect(result.images).toStrictEqual(['base64-image-1']);
    expect(result.warnings).toStrictEqual([]);
    expect(result.providerMetadata).toStrictEqual({
      openai: {
        images: [
          {
            created: 1733837122,
            size: undefined,
            quality: undefined,
            background: undefined,
            outputFormat: undefined,
          },
        ],
      },
    });
  });

  it('should include response_format for dall-e-3', async () => {
    prepareJsonFixtureResponse('openai-image');

    await model.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    const requestBody =
      await server.calls[server.calls.length - 1].requestBodyJson;
    expect(requestBody).toHaveProperty('response_format', 'b64_json');
  });

  it('should return image meta data', async () => {
    prepareJsonFixtureResponse('openai-image');

    const result = await model.doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: { openai: { style: 'vivid' } },
    });

    expect(result.providerMetadata).toMatchInlineSnapshot(`
      {
        "openai": {
          "images": [
            {
              "background": undefined,
              "created": 1770935200,
              "outputFormat": undefined,
              "quality": undefined,
              "revisedPrompt": "A small and adorable baby sea otter. This little creature is covered in a thick and fluffy brown fur, its tiny paws are slightly visible. The otter has bright, curious eyes and it's floating on its back on a calm sea, surrounded by floating seaweed.",
              "size": undefined,
            },
            {
              "background": undefined,
              "created": 1770935200,
              "outputFormat": undefined,
              "quality": undefined,
              "size": undefined,
            },
          ],
        },
      }
    `);
  });

  it('should map OpenAI usage to usage', async () => {
    server.urls['https://api.openai.com/v1/images/generations'].response = {
      type: 'json-value',
      body: {
        created: 1733837122,
        data: [
          {
            b64_json: 'base64-image-1',
          },
        ],
        usage: {
          input_tokens: 12,
          output_tokens: 0,
          total_tokens: 12,
          input_tokens_details: {
            image_tokens: 7,
            text_tokens: 5,
          },
        },
      },
    };

    const result = await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    expect(result.usage).toStrictEqual({
      inputTokens: 12,
      outputTokens: 0,
      totalTokens: 12,
    });

    expect(result.providerMetadata?.openai).toMatchObject({
      images: [
        {
          imageTokens: 7,
          textTokens: 5,
        },
      ],
    });
  });

  it('should distribute input token details evenly across images', async () => {
    server.urls['https://api.openai.com/v1/images/generations'].response = {
      type: 'json-value',
      body: {
        created: 1733837122,
        data: [
          { b64_json: 'base64-image-1' },
          { b64_json: 'base64-image-2' },
          { b64_json: 'base64-image-3' },
        ],
        usage: {
          input_tokens: 30,
          output_tokens: 900,
          total_tokens: 930,
          input_tokens_details: {
            image_tokens: 194,
            text_tokens: 28,
          },
        },
      },
    };

    const result = await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 3,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    expect(result.providerMetadata?.openai).toMatchObject({
      images: [
        { imageTokens: 64, textTokens: 9 },
        { imageTokens: 64, textTokens: 9 },
        { imageTokens: 66, textTokens: 10 },
      ],
    });
  });
});

describe('doGenerate - GPT Image 2.6 options', () => {
  it('should map complexity, gif and safety options for /images/generations', async () => {
    prepareJsonFixtureResponse('openai-image');

    await provider.image('gpt-image-2.6-flare').doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {
        openai: {
          complexity: 'low',
          outputFormat: 'gif',
          frameCount: 12,
          frameDurationMs: 100,
          safetyIdentifier: 'hashed-user',
        } satisfies OpenAIImageModelGenerationOptions,
      },
    });

    expect(await server.calls[0].requestBodyJson).toStrictEqual({
      model: 'gpt-image-2.6-flare',
      prompt,
      n: 1,
      size: '1024x1024',
      complexity: 'low',
      output_format: 'gif',
      frame_count: 12,
      frame_duration_ms: 100,
      safety_identifier: 'hashed-user',
    });
  });

  it('should map svg outputFormat and svg options for /images/generations and return image/svg+xml mediaTypes and svgUsage', async () => {
    const svgBase64 = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    ).toString('base64');

    server.urls['https://api.openai.com/v1/images/generations'].response = {
      type: 'json-value',
      body: {
        created: 1770935200,
        data: [{ b64_json: svgBase64 }],
        output_format: 'svg',
        svg_usage: {
          model: 'gpt-5.4',
          input_tokens: 120,
          output_tokens: 450,
          reasoning_tokens: 50,
          total_tokens: 570,
        },
      },
    };

    const result = await provider.image('gpt-image-2.6-flare').doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {
        openai: {
          outputFormat: 'svg',
          svg: {
            model: 'gpt-5.4',
            reasoning: { effort: 'low' },
          },
        } satisfies OpenAIImageModelGenerationOptions,
      },
    });

    expect(await server.calls[0].requestBodyJson).toStrictEqual({
      model: 'gpt-image-2.6-flare',
      prompt,
      n: 1,
      size: '1024x1024',
      output_format: 'svg',
      svg: {
        model: 'gpt-5.4',
        reasoning: { effort: 'low' },
      },
    });
    expect(result.images).toStrictEqual([svgBase64]);
    expect(result.mediaTypes).toStrictEqual(['image/svg+xml']);
    expect(result.providerMetadata?.openai?.images?.[0]).toMatchObject({
      outputFormat: 'svg',
      svgUsage: {
        model: 'gpt-5.4',
        inputTokens: 120,
        outputTokens: 450,
        reasoningTokens: 50,
        totalTokens: 570,
      },
    });
  });

  it('should map svg outputFormat and svg multipart fields for /images/edits', async () => {
    const svgBase64 = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
    ).toString('base64');

    server.urls['https://api.openai.com/v1/images/edits'].response = {
      type: 'json-value',
      body: {
        created: 1770935200,
        data: [{ b64_json: svgBase64 }],
        output_format: 'svg',
      },
    };

    const result = await provider.image('gpt-image-2.6-flare').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
      ],
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {
        openai: {
          outputFormat: 'svg',
          svg: {
            model: 'gpt-5.4',
            reasoning: { effort: 'medium' },
          },
        } satisfies OpenAIImageModelEditOptions,
      },
    });

    const body = await server.calls[0].requestBodyMultipart;
    expect(body).toMatchObject({
      output_format: 'svg',
      'svg[model]': 'gpt-5.4',
      'svg[reasoning][effort]': 'medium',
    });
    expect(result.images).toStrictEqual([svgBase64]);
    expect(result.mediaTypes).toStrictEqual(['image/svg+xml']);
  });

  it('should omit mediaTypes for raster formats when response omits output_format, but still return image/svg+xml for svg', async () => {
    prepareJsonFixtureResponse('openai-image');

    const rasterResult = await provider
      .image('gpt-image-2.6-flare')
      .doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: { openai: { outputFormat: 'webp' } },
      });
    expect(rasterResult.mediaTypes).toBeUndefined();

    const svgResult = await provider.image('gpt-image-2.6-flare').doGenerate({
      prompt,
      files: undefined,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: { openai: { outputFormat: 'svg' } },
    });
    expect(svgResult.mediaTypes).toStrictEqual([
      'image/svg+xml',
      'image/svg+xml',
    ]);
  });

  it('should omit mediaTypes for raster edits when response omits output_format, but still return image/svg+xml for svg edits', async () => {
    server.urls['https://api.openai.com/v1/images/edits'].response = {
      type: 'json-value',
      body: {
        created: 1770935200,
        data: [{ b64_json: 'iVBORw0KGgo=' }],
      },
    };

    const files = [
      {
        type: 'file' as const,
        mediaType: 'image/png',
        data: new Uint8Array([137, 80, 78, 71]),
      },
    ];

    const rasterResult = await provider
      .image('gpt-image-2.6-flare')
      .doGenerate({
        prompt,
        files,
        mask: undefined,
        n: 1,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: { openai: { outputFormat: 'webp' } },
      });
    expect(rasterResult.mediaTypes).toBeUndefined();

    const svgResult = await provider.image('gpt-image-2.6-flare').doGenerate({
      prompt,
      files,
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: { openai: { outputFormat: 'svg' } },
    });
    expect(svgResult.mediaTypes).toStrictEqual(['image/svg+xml']);
  });

  it('should reject svg for n > 1 on generations before sending a request', async () => {
    let error: unknown;
    try {
      await provider.image('gpt-image-2.6-flare').doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 2,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: { openai: { outputFormat: 'svg' } },
      });
    } catch (err) {
      error = err;
    }

    expect(InvalidArgumentError.isInstance(error)).toBe(true);
    expect((error as Error).message).toContain(
      'OpenAI SVG output only supports `n: 1` per request',
    );
    expect(server.calls).toHaveLength(0);
  });

  it('should reject svg for n > 1 on edits before sending a request', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    let error: unknown;
    try {
      await provider.image('gpt-image-2.6-flare').doGenerate({
        prompt,
        files: [
          {
            type: 'file',
            mediaType: 'image/png',
            data: new Uint8Array([137, 80, 78, 71]),
          },
        ],
        mask: undefined,
        n: 2,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: { openai: { outputFormat: 'svg' } },
      });
    } catch (err) {
      error = err;
    }

    expect(InvalidArgumentError.isInstance(error)).toBe(true);
    expect((error as Error).message).toContain(
      'OpenAI SVG output only supports `n: 1` per request',
    );
    expect(server.calls).toHaveLength(0);
  });

  it('should reject gif for edits', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    await expect(
      provider.image('gpt-image-2.6-flare').doGenerate({
        prompt,
        files: [
          {
            type: 'file',
            mediaType: 'image/png',
            data: new Uint8Array([137, 80, 78, 71]),
          },
        ],
        mask: undefined,
        n: 1,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: { openai: { outputFormat: 'gif' } },
      }),
    ).rejects.toThrow();
  });

  it('should send complexity, safety identifier and markup for /images/edits', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    await provider.image('gpt-image-2.6-flare').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
      ],
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {
        openai: {
          complexity: 'medium',
          safetyIdentifier: 'hashed-user',
          markup: `data:image/png;base64,${Buffer.from([137, 80, 78, 71]).toString('base64')}`,
        } satisfies OpenAIImageModelEditOptions,
      },
    });

    const body = await server.calls[0].requestBodyMultipart;
    expect(body).toMatchObject({
      complexity: 'medium',
      safety_identifier: 'hashed-user',
    });
    const markup = body?.markup as File;
    expect(markup).toBeInstanceOf(File);
    expect(markup.type).toBe('image/png');
  });

  it('should throw when markup and mask are both provided', async () => {
    const file = {
      type: 'file' as const,
      mediaType: 'image/png',
      data: new Uint8Array([137, 80, 78, 71]),
    };

    await expect(
      provider.image('gpt-image-2.6-flare').doGenerate({
        prompt,
        files: [file],
        mask: file,
        n: 1,
        size: '1024x1024',
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {
          openai: { markup: 'data:image/png;base64,iVBORw0KGgo=' },
        },
      }),
    ).rejects.toThrow('`markup` cannot be combined with `mask`.');
    expect(server.calls).toHaveLength(0);
  });
});

describe('doGenerate - image editing', () => {
  it.each(['image', 'mask', 'markup'] as const)(
    'should use the configured fetch and abort signal when downloading a URL %s',
    async downloadTarget => {
      const controller = new AbortController();
      let resolveDownloadStarted!: (
        signal: AbortSignal | null | undefined,
      ) => void;
      const downloadStarted = new Promise<AbortSignal | null | undefined>(
        resolve => {
          resolveDownloadStarted = resolve;
        },
      );
      let resolveDownload!: (response: Response) => void;
      let rejectDownload!: (reason?: unknown) => void;
      const downloadResponse = new Promise<Response>((resolve, reject) => {
        resolveDownload = resolve;
        rejectDownload = reject;
      });

      const downloadFetch = (_input: RequestInfo | URL, init?: RequestInit) => {
        const signal = init?.signal;
        resolveDownloadStarted(signal);

        if (signal?.aborted) {
          rejectDownload(signal.reason);
        } else {
          signal?.addEventListener(
            'abort',
            () => rejectDownload(signal.reason),
            { once: true },
          );
        }

        return downloadResponse;
      };
      const globalFetch = vi.fn();
      vi.stubGlobal('fetch', globalFetch);

      const editModel = createOpenAI({
        apiKey: 'test-api-key',
        fetch: async (_url, init) => {
          if (_url.toString().startsWith('https://example.com/')) {
            return downloadFetch(_url, init);
          }
          init?.signal?.throwIfAborted();
          return Response.json({ data: [{ b64_json: 'base64-image' }] });
        },
      }).image('gpt-image-1');

      const operation = editModel
        .doGenerate({
          prompt,
          files:
            downloadTarget === 'image'
              ? [{ type: 'url', url: 'https://example.com/image.png' }]
              : [
                  {
                    type: 'file',
                    mediaType: 'image/png',
                    data: new Uint8Array([137, 80, 78, 71]),
                  },
                ],
          mask:
            downloadTarget === 'mask'
              ? { type: 'url', url: 'https://example.com/mask.png' }
              : undefined,
          n: 1,
          size: undefined,
          aspectRatio: undefined,
          seed: undefined,
          providerOptions:
            downloadTarget === 'markup'
              ? { openai: { markup: 'https://example.com/markup.png' } }
              : {},
          abortSignal: controller.signal,
        })
        .then(
          () => 'fulfilled' as const,
          () => 'rejected' as const,
        );

      try {
        const downloadSignal = await downloadStarted;
        controller.abort();

        expect(downloadSignal).toBe(controller.signal);
        expect(await operation).toBe('rejected');
        expect(globalFetch).not.toHaveBeenCalled();
      } finally {
        resolveDownload(
          new Response(new Uint8Array([137, 80, 78, 71]), {
            headers: { 'content-type': 'image/png' },
          }),
        );
        await operation;
        vi.unstubAllGlobals();
      }
    },
  );

  describe.each(['gpt-image-2.5-flare', 'gpt-image-2.5-sunburst'])(
    '%s quality',
    modelId => {
      it.each(['xhigh', 'max'] as const)(
        'should pass %s quality',
        async quality => {
          prepareEditFixtureResponse('openai-image-edit');

          await provider.image(modelId).doGenerate({
            prompt,
            files: [
              {
                type: 'file',
                mediaType: 'image/png',
                data: new Uint8Array([137, 80, 78, 71]),
              },
            ],
            mask: undefined,
            n: 1,
            size: '1024x1024',
            aspectRatio: undefined,
            seed: undefined,
            providerOptions: {
              openai: { quality } satisfies OpenAIImageModelEditOptions,
            },
          });

          expect(await server.calls[0].requestBodyMultipart).toMatchObject({
            model: modelId,
            quality,
          });
        },
      );
    },
  );

  it('should call /images/edits endpoint when files are provided', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
      ],
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    expect(server.calls[0].requestUrl).toBe(
      'https://api.openai.com/v1/images/edits',
    );
  });

  it('should send image as form data with Uint8Array input', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
      ],
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    expect(await server.calls[0].requestBodyMultipart).toMatchObject({
      model: 'gpt-image-1',
      prompt,
      n: '1',
      size: '1024x1024',
    });
  });

  it('should send image as form data with base64 string input', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: 'iVBORw0KGgo=',
        },
      ],
      mask: undefined,
      n: 1,
      size: undefined,
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    const multipart = await server.calls[0].requestBodyMultipart;
    expect(multipart?.model).toBe('gpt-image-1');
    expect(multipart?.image).toBeDefined();
  });

  it('should send multiple images as form data array', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
        {
          type: 'file',
          mediaType: 'image/jpeg',
          data: new Uint8Array([255, 216, 255, 224]),
        },
      ],
      mask: undefined,
      n: 1,
      size: undefined,
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    const multipart = await server.calls[0].requestBodyMultipart;
    expect(multipart?.['image[]']).toBeDefined();
  });

  it('should pass provider options in form data', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
      ],
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {
        openai: {
          quality: 'high',
          background: 'transparent',
        },
      },
    });

    expect(await server.calls[0].requestBodyMultipart).toMatchObject({
      quality: 'high',
      background: 'transparent',
    });
  });

  it('should map provider options to snake_case for /images/edits', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
      ],
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {
        openai: {
          inputFidelity: 'high',
          moderation: 'low',
          outputFormat: 'webp',
          outputCompression: 80,
          user: 'user-123',
        },
      },
    });

    expect(await server.calls[0].requestBodyMultipart).toMatchObject({
      input_fidelity: 'high',
      moderation: 'low',
      output_format: 'webp',
      output_compression: '80',
      user: 'user-123',
    });
  });

  it('should extract the edited images from response', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    const result = await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
      ],
      mask: undefined,
      n: 1,
      size: undefined,
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    expect(result.images).toMatchInlineSnapshot(`
      [
        "iVBORw0KGgoAAAANSUhEUgAABAAAAAQACAIAAADwf7zUAAFEE2NhQlgAAUQTanVtYgAAAB5qdW1kYzJwYQARABCAAACqADibcQNj",
      ]
    `);
  });

  it('should include response metadata for edited images', async () => {
    prepareEditFixtureResponse('openai-image-edit', {
      'x-request-id': 'edit-request-id',
    });

    const testDate = new Date('2024-03-15T12:00:00Z');

    const customModel = new OpenAIImageModel('gpt-image-1', {
      provider: 'test-provider',
      url: ({ path }) => `https://api.openai.com/v1${path}`,
      headers: () => ({}),
      _internal: {
        currentDate: () => testDate,
      },
    });

    const result = await customModel.doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
      ],
      mask: undefined,
      n: 1,
      size: undefined,
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    expect(result.response.timestamp).toEqual(testDate);
    expect(result.response.modelId).toBe('gpt-image-1');
    expect(result.response.headers?.['x-request-id']).toBe('edit-request-id');
  });

  it('should return warnings for unsupported settings in edit mode', async () => {
    prepareEditFixtureResponse('openai-image-edit');

    const result = await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
      ],
      mask: undefined,
      n: 1,
      size: '1024x1024',
      aspectRatio: '16:9',
      seed: 42,
      providerOptions: {},
    });

    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "This model does not support aspect ratio. Use \`size\` instead.",
          "feature": "aspectRatio",
          "type": "unsupported",
        },
        {
          "feature": "seed",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should return usage information for edited images', async () => {
    server.urls['https://api.openai.com/v1/images/edits'].response = {
      type: 'json-value',
      body: {
        created: 1733837122,
        data: [
          {
            b64_json: 'edited-base64-image-1',
          },
        ],
        usage: {
          input_tokens: 25,
          output_tokens: 0,
          total_tokens: 25,
        },
      },
    };

    const result = await provider.image('gpt-image-1').doGenerate({
      prompt,
      files: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new Uint8Array([137, 80, 78, 71]),
        },
      ],
      mask: undefined,
      n: 1,
      size: undefined,
      aspectRatio: undefined,
      seed: undefined,
      providerOptions: {},
    });

    expect(result.usage).toStrictEqual({
      inputTokens: 25,
      outputTokens: 0,
      totalTokens: 25,
    });
  });
});
