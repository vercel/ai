import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { XaiImageModel } from './xai-image-model';

const prompt = 'A cute baby sea otter';

const imageUrl = 'https://api.example.com/images/generated.png';
const secondImageUrl = 'https://api.example.com/images/generated-2.png';

function createModel({
  headers,
  currentDate,
}: {
  headers?: () => Record<string, string>;
  currentDate?: () => Date;
} = {}) {
  return new XaiImageModel('grok-imagine-image', {
    provider: 'xai.image',
    baseURL: 'https://api.example.com',
    headers: headers ?? (() => ({ 'api-key': 'test-key' })),
    _internal: {
      currentDate,
    },
  });
}

describe('XaiImageModel', () => {
  const server = createTestServer({
    'https://api.example.com/images/generations': {
      response: {
        type: 'json-value',
        body: {
          data: [{ b64_json: 'dGVzdA==' }],
        },
      },
    },
    'https://api.example.com/images/edits': {
      response: {
        type: 'json-value',
        body: {
          data: [{ b64_json: 'dGVzdA==' }],
        },
      },
    },
    [imageUrl]: {
      response: {
        type: 'binary',
        body: Buffer.from('first-image'),
      },
    },
    [secondImageUrl]: {
      response: {
        type: 'binary',
        body: Buffer.from('second-image'),
      },
    },
  });

  describe('capabilities', () => {
    it.each([
      {
        modelId: 'grok-imagine-image',
        supportsFileInputs: true,
        supportsMaskInputs: false,
      },
      {
        modelId: 'grok-imagine-image-2.0',
        supportsFileInputs: true,
        supportsMaskInputs: false,
      },
      {
        modelId: 'custom-image-model',
        supportsFileInputs: undefined,
        supportsMaskInputs: undefined,
      },
    ] as const)(
      'advertises file=$supportsFileInputs and mask=$supportsMaskInputs for $modelId',
      ({ modelId, supportsFileInputs, supportsMaskInputs }) => {
        const model = new XaiImageModel(modelId, {
          provider: 'xai.image',
          baseURL: 'https://api.example.com',
        });

        expect(model.supportsFileInputs).toBe(supportsFileInputs);
        expect(model.supportsMaskInputs).toBe(supportsMaskInputs);
      },
    );
  });

  describe('constructor', () => {
    it('should expose correct provider and model information', () => {
      const model = createModel();

      expect(model.provider).toBe('xai.image');
      expect(model.modelId).toBe('grok-imagine-image');
      expect(model.specificationVersion).toBe('v4');
      expect(model.maxImagesPerCall).toBe(3);
      expect(model.supportsFileInputs).toBe(true);
      expect(model.supportsMaskInputs).toBe(false);
    });
  });

  describe('doGenerate', () => {
    it('should send correct parameters for generation', async () => {
      const model = createModel();

      await model.doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: '16:9',
        seed: undefined,
        providerOptions: {},
      });

      expect(server.calls[0].requestMethod).toBe('POST');
      expect(server.calls[0].requestUrl).toBe(
        'https://api.example.com/images/generations',
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-image',
        prompt,
        n: 1,
        response_format: 'b64_json',
        aspect_ratio: '16:9',
      });
    });

    it('should send correct parameters for editing', async () => {
      const model = createModel();
      const imageData = new Uint8Array([137, 80, 78, 71]);

      await model.doGenerate({
        prompt: 'Turn the cat into a dog',
        files: [
          {
            type: 'file',
            data: imageData,
            mediaType: 'image/png',
          },
        ],
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
      });

      expect(server.calls[0].requestUrl).toBe(
        'https://api.example.com/images/edits',
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-image',
        prompt: 'Turn the cat into a dog',
        n: 1,
        response_format: 'b64_json',
        image: {
          url: 'data:image/png;base64,iVBORw==',
          type: 'image_url',
        },
      });
    });

    it('should send URL-based file as image_url', async () => {
      const model = createModel();

      await model.doGenerate({
        prompt: 'Edit this image',
        files: [
          {
            type: 'url',
            url: 'https://example.com/input.png',
          },
        ],
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-image',
        prompt: 'Edit this image',
        n: 1,
        response_format: 'b64_json',
        image: {
          url: 'https://example.com/input.png',
          type: 'image_url',
        },
      });
    });

    it('should send base64 file as data URI', async () => {
      const model = createModel();

      await model.doGenerate({
        prompt: 'Edit this image',
        files: [
          {
            type: 'file',
            data: 'iVBORw0KGgoAAAANSUhEUgAAAAE=',
            mediaType: 'image/png',
          },
        ],
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-image',
        prompt: 'Edit this image',
        n: 1,
        response_format: 'b64_json',
        image: {
          url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAE=',
          type: 'image_url',
        },
      });
    });

    it('should send multiple files as images array', async () => {
      const model = createModel();
      const imageData1 = new Uint8Array([137, 80, 78, 71]);
      const imageData2 = new Uint8Array([255, 216, 255, 224]);

      await model.doGenerate({
        prompt: 'Combine these images',
        files: [
          {
            type: 'file',
            data: imageData1,
            mediaType: 'image/png',
          },
          {
            type: 'file',
            data: imageData2,
            mediaType: 'image/jpeg',
          },
        ],
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
      });

      expect(server.calls[0].requestUrl).toBe(
        'https://api.example.com/images/edits',
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-image',
        prompt: 'Combine these images',
        n: 1,
        response_format: 'b64_json',
        images: [
          {
            url: 'data:image/png;base64,iVBORw==',
            type: 'image_url',
          },
          {
            url: 'data:image/jpeg;base64,/9j/4A==',
            type: 'image_url',
          },
        ],
      });
    });

    it('should send mixed file types as images array', async () => {
      const model = createModel();

      await model.doGenerate({
        prompt: 'Combine these images',
        files: [
          {
            type: 'url',
            url: 'https://example.com/input.png',
          },
          {
            type: 'file',
            data: new Uint8Array([137, 80, 78, 71]),
            mediaType: 'image/png',
          },
        ],
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-image',
        prompt: 'Combine these images',
        n: 1,
        response_format: 'b64_json',
        images: [
          {
            url: 'https://example.com/input.png',
            type: 'image_url',
          },
          {
            url: 'data:image/png;base64,iVBORw==',
            type: 'image_url',
          },
        ],
      });
    });

    it('should return base64 images from b64_json response', async () => {
      const model = createModel();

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

      expect(result.images).toHaveLength(1);
      expect(result.images[0]).toBe('dGVzdA==');
    });

    it('should throw when an image is blocked by moderation', async () => {
      // xAI documents that a moderated image sets `respect_moderation` to
      // false and replaces the image with a placeholder:
      // https://github.com/xai-org/xai-proto/blob/723dd2aa22d17be35617463837dc47cda008d90e/proto/xai/api/v1/image.proto#L148-L151
      server.urls['https://api.example.com/images/generations'].response = {
        type: 'json-value',
        body: {
          data: [
            {
              url: null,
              b64_json: null,
              respect_moderation: false,
            },
          ],
        },
      };

      const model = createModel();

      await expect(
        model.doGenerate({
          prompt,
          files: undefined,
          mask: undefined,
          n: 1,
          size: undefined,
          aspectRatio: undefined,
          seed: undefined,
          providerOptions: {},
        }),
      ).rejects.toThrow(
        'Image generation was blocked due to a content policy violation.',
      );
    });

    it('should pass headers', async () => {
      const model = createModel({
        headers: () => ({
          'Custom-Provider-Header': 'provider-header-value',
        }),
      });

      await model.doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toStrictEqual({
        'content-type': 'application/json',
        'custom-provider-header': 'provider-header-value',
        'custom-request-header': 'request-header-value',
      });
    });

    it('should pass provider options', async () => {
      const model = createModel();

      await model.doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {
          xai: {
            output_format: 'jpeg',
            sync_mode: true,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-image',
        prompt,
        n: 1,
        response_format: 'b64_json',
        output_format: 'jpeg',
        sync_mode: true,
      });
    });

    it.each(['1k', '1.5k', '2k'] as const)(
      'should pass %s resolution provider option',
      async resolution => {
        const model = createModel();

        await model.doGenerate({
          prompt,
          files: undefined,
          mask: undefined,
          n: 1,
          size: undefined,
          aspectRatio: undefined,
          seed: undefined,
          providerOptions: {
            xai: {
              resolution,
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toStrictEqual({
          model: 'grok-imagine-image',
          prompt,
          n: 1,
          response_format: 'b64_json',
          resolution,
        });
      },
    );

    it.each(['high', 'auto'] as const)(
      'should pass %s quality provider option',
      async quality => {
        const model = createModel();

        await model.doGenerate({
          prompt,
          files: undefined,
          mask: undefined,
          n: 1,
          size: undefined,
          aspectRatio: undefined,
          seed: undefined,
          providerOptions: {
            xai: {
              quality,
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toStrictEqual({
          model: 'grok-imagine-image',
          prompt,
          n: 1,
          response_format: 'b64_json',
          quality,
        });
      },
    );

    it('should pass user provider option', async () => {
      const model = createModel();

      await model.doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {
          xai: {
            user: 'example-user-123',
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-image',
        prompt,
        n: 1,
        response_format: 'b64_json',
        user: 'example-user-123',
      });
    });

    it.each(['url', 'b64_json'] as const)(
      'should pass %s responseFormat provider option',
      async responseFormat => {
        const model = createModel();

        const result = await model.doGenerate({
          prompt,
          files: undefined,
          mask: undefined,
          n: 1,
          size: undefined,
          aspectRatio: undefined,
          seed: undefined,
          providerOptions: {
            xai: {
              responseFormat,
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toStrictEqual({
          model: 'grok-imagine-image',
          prompt,
          n: 1,
          response_format: responseFormat,
        });
        expect(result.images).toStrictEqual(['dGVzdA==']);
        expect(result.providerMetadata).toStrictEqual({
          xai: { images: [{}] },
        });
      },
    );

    it('should pass responseFormat provider option for editing', async () => {
      const model = createModel();

      await model.doGenerate({
        prompt: 'Turn the cat into a dog',
        files: [
          {
            type: 'url',
            url: 'https://example.com/input.png',
          },
        ],
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {
          xai: {
            responseFormat: 'url',
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        'https://api.example.com/images/edits',
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-image',
        prompt: 'Turn the cat into a dog',
        n: 1,
        response_format: 'url',
        image: {
          url: 'https://example.com/input.png',
          type: 'image_url',
        },
      });
    });

    it('should download url responses and include each url in providerMetadata', async () => {
      server.urls['https://api.example.com/images/generations'].response = {
        type: 'json-value',
        body: {
          data: [
            { url: imageUrl, revised_prompt: 'A revised prompt' },
            { url: secondImageUrl },
          ],
          usage: { cost_in_usd_ticks: 400000000 },
        },
      };

      const model = createModel();

      const result = await model.doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 2,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {
          xai: {
            responseFormat: 'url',
          },
        },
      });

      expect(
        server.calls.map(call => `${call.requestMethod} ${call.requestUrl}`),
      ).toStrictEqual([
        'POST https://api.example.com/images/generations',
        `GET ${imageUrl}`,
        `GET ${secondImageUrl}`,
      ]);
      expect(result.images).toStrictEqual([
        new Uint8Array(Buffer.from('first-image')),
        new Uint8Array(Buffer.from('second-image')),
      ]);
      expect(result.providerMetadata).toStrictEqual({
        xai: {
          images: [
            { revisedPrompt: 'A revised prompt', url: imageUrl },
            { url: secondImageUrl },
          ],
          costInUsdTicks: 400000000,
        },
      });
    });

    it('should download url responses when responseFormat is not set', async () => {
      server.urls['https://api.example.com/images/generations'].response = {
        type: 'json-value',
        body: {
          data: [{ url: imageUrl }],
        },
      };

      const model = createModel();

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

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-image',
        prompt,
        n: 1,
        response_format: 'b64_json',
      });
      expect(result.images).toStrictEqual([
        new Uint8Array(Buffer.from('first-image')),
      ]);
      expect(result.providerMetadata).toStrictEqual({
        xai: { images: [{ url: imageUrl }] },
      });
    });

    describe('storageOptions', () => {
      const callOptions = {
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
      } as const;

      const fileOutput = {
        file_id: 'file_123',
        filename: 'otter.jpg',
        expires_at: 1_800_003_600,
        public_url: 'https://files-cdn.example.com/token/file_123.jpg',
        public_url_expires_at: 1_800_003_600,
      };

      it.each(['b64_json', 'url'] as const)(
        'should send storage_options and return fileOutput with %s',
        async responseFormat => {
          server.urls['https://api.example.com/images/generations'].response = {
            type: 'json-value',
            body: {
              data: [
                {
                  ...(responseFormat === 'url'
                    ? { url: imageUrl }
                    : { b64_json: 'dGVzdA==' }),
                  file_output: fileOutput,
                },
              ],
            },
          };

          const result = await createModel().doGenerate({
            ...callOptions,
            providerOptions: {
              xai: {
                responseFormat,
                storageOptions: {
                  filename: 'otter.jpg',
                  expiresAfter: 3600,
                  publicUrl: true,
                },
              },
            },
          });

          expect(await server.calls[0].requestBodyJson).toStrictEqual({
            model: 'grok-imagine-image',
            prompt,
            n: 1,
            response_format: responseFormat,
            storage_options: {
              filename: 'otter.jpg',
              expires_after: 3600,
              public_url: true,
            },
          });
          expect(result.images).toStrictEqual(
            responseFormat === 'url'
              ? [new Uint8Array(Buffer.from('first-image'))]
              : ['dGVzdA=='],
          );
          expect(result.providerMetadata).toStrictEqual({
            xai: {
              images: [
                {
                  ...(responseFormat === 'url' ? { url: imageUrl } : {}),
                  fileOutput: {
                    fileId: 'file_123',
                    filename: 'otter.jpg',
                    expiresAt: 1_800_003_600,
                    publicUrl:
                      'https://files-cdn.example.com/token/file_123.jpg',
                    publicUrlExpiresAt: 1_800_003_600,
                  },
                },
              ],
            },
          });
        },
      );

      it('should send storage_options for editing and return one fileOutput per image', async () => {
        server.urls['https://api.example.com/images/edits'].response = {
          type: 'json-value',
          body: {
            data: [
              {
                b64_json: 'dGVzdA==',
                file_output: { file_id: 'file_1', filename: 'dog.png' },
              },
              {
                b64_json: 'dGVzdA==',
                file_output: {
                  file_id: 'file_2',
                  filename: 'dog.png',
                  public_url_error: 'Failed to create public URL: quota',
                },
              },
            ],
          },
        };

        const result = await createModel().doGenerate({
          ...callOptions,
          prompt: 'Turn the cat into a dog',
          files: [{ type: 'url', url: 'https://example.com/input.png' }],
          n: 2,
          providerOptions: {
            xai: {
              storageOptions: {
                filename: 'dog.png',
                publicUrl: { expiresAfter: 86400 },
              },
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toStrictEqual({
          model: 'grok-imagine-image',
          prompt: 'Turn the cat into a dog',
          n: 2,
          response_format: 'b64_json',
          storage_options: {
            filename: 'dog.png',
            public_url: { expires_after: 86400 },
          },
          image: { url: 'https://example.com/input.png', type: 'image_url' },
        });
        expect(result.providerMetadata).toStrictEqual({
          xai: {
            images: [
              { fileOutput: { fileId: 'file_1', filename: 'dog.png' } },
              {
                fileOutput: {
                  fileId: 'file_2',
                  filename: 'dog.png',
                  publicUrlError: 'Failed to create public URL: quota',
                },
              },
            ],
          },
        });
      });

      it.each([
        [false, false],
        [{}, {}],
        [{ expiresAfter: 3600 }, { expires_after: 3600 }],
      ])(
        'should send publicUrl %j as public_url %j',
        async (publicUrl, public_url) => {
          await createModel().doGenerate({
            ...callOptions,
            providerOptions: {
              xai: { storageOptions: { filename: 'otter.jpg', publicUrl } },
            },
          });

          expect(await server.calls[0].requestBodyJson).toStrictEqual({
            model: 'grok-imagine-image',
            prompt,
            n: 1,
            response_format: 'b64_json',
            storage_options: { filename: 'otter.jpg', public_url },
          });
        },
      );

      it('should return storageError when xAI could not store the image', async () => {
        server.urls['https://api.example.com/images/generations'].response = {
          type: 'json-value',
          body: {
            data: [
              { b64_json: 'dGVzdA==', storage_error: 'Failed to store file' },
            ],
          },
        };

        const result = await createModel().doGenerate({
          ...callOptions,
          providerOptions: {
            xai: { storageOptions: { filename: 'otter.jpg' } },
          },
        });

        expect(result.images).toStrictEqual(['dGVzdA==']);
        expect(result.providerMetadata).toStrictEqual({
          xai: { images: [{ storageError: 'Failed to store file' }] },
        });
      });

      it.each([
        ['a missing filename', {}],
        ['an empty filename', { filename: '' }],
        [
          'expiresAfter under one hour',
          { filename: 'otter.jpg', expiresAfter: 3599 },
        ],
        [
          'expiresAfter over 30 days',
          { filename: 'otter.jpg', expiresAfter: 2_592_001 },
        ],
        [
          'publicUrl.expiresAfter under one hour',
          { filename: 'otter.jpg', publicUrl: { expiresAfter: 3599 } },
        ],
        [
          'a publicUrl that is not a boolean or object',
          { filename: 'otter.jpg', publicUrl: 'yes' },
        ],
      ])(
        'should reject storageOptions with %s before HTTP',
        async (_, storageOptions) => {
          await expect(
            createModel().doGenerate({
              ...callOptions,
              providerOptions: { xai: { storageOptions } },
            }),
          ).rejects.toThrow('invalid xai provider options');
          expect(server.calls).toHaveLength(0);
        },
      );
    });

    it('should include revised_prompt in providerMetadata', async () => {
      server.urls['https://api.example.com/images/generations'].response = {
        type: 'json-value',
        body: {
          data: [{ b64_json: 'dGVzdA==', revised_prompt: 'A revised prompt' }],
        },
      };

      const model = createModel();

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

      expect(result.providerMetadata).toStrictEqual({
        xai: {
          images: [{ revisedPrompt: 'A revised prompt' }],
        },
      });
    });

    describe('response metadata', () => {
      it('should include timestamp, headers and modelId in response', async () => {
        const testDate = new Date('2024-01-01T00:00:00Z');
        const model = createModel({
          currentDate: () => testDate,
        });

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

        expect(result.response).toStrictEqual({
          timestamp: testDate,
          modelId: 'grok-imagine-image',
          headers: expect.any(Object),
        });
      });
    });

    describe('warnings', () => {
      it('should warn when size is provided', async () => {
        const model = createModel();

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

        expect(result.warnings).toContainEqual({
          type: 'unsupported',
          feature: 'size',
          details:
            'This model does not support the `size` option. Use `aspectRatio` instead.',
        });
      });

      it('should warn when seed is provided', async () => {
        const model = createModel();

        const result = await model.doGenerate({
          prompt,
          files: undefined,
          mask: undefined,
          n: 1,
          size: undefined,
          aspectRatio: undefined,
          seed: 42,
          providerOptions: {},
        });

        expect(result.warnings).toContainEqual({
          type: 'unsupported',
          feature: 'seed',
        });
      });

      it('should warn when mask is provided', async () => {
        const model = createModel();

        const result = await model.doGenerate({
          prompt: 'Edit this',
          files: [
            {
              type: 'file',
              data: new Uint8Array([137, 80, 78, 71]),
              mediaType: 'image/png',
            },
          ],
          mask: {
            type: 'file',
            data: new Uint8Array([255, 255, 255, 0]),
            mediaType: 'image/png',
          },
          n: 1,
          size: undefined,
          aspectRatio: undefined,
          seed: undefined,
          providerOptions: {},
        });

        expect(result.warnings).toContainEqual({
          type: 'unsupported',
          feature: 'mask',
        });
      });

      it('should not warn when multiple files are provided', async () => {
        const model = createModel();
        const imageData = new Uint8Array([137, 80, 78, 71]);

        const result = await model.doGenerate({
          prompt: 'Edit images',
          files: [
            {
              type: 'file',
              data: imageData,
              mediaType: 'image/png',
            },
            {
              type: 'file',
              data: imageData,
              mediaType: 'image/png',
            },
          ],
          mask: undefined,
          n: 1,
          size: undefined,
          aspectRatio: undefined,
          seed: undefined,
          providerOptions: {},
        });

        expect(result.warnings).not.toContainEqual(
          expect.objectContaining({ type: 'other' }),
        );
      });
    });

    it('should handle API errors', async () => {
      server.urls['https://api.example.com/images/generations'].response = {
        type: 'error',
        status: 400,
        body: JSON.stringify({
          error: {
            message: 'Invalid prompt',
            type: 'invalid_request_error',
          },
        }),
      };

      const model = createModel();
      await expect(
        model.doGenerate({
          prompt,
          files: undefined,
          mask: undefined,
          n: 1,
          size: undefined,
          aspectRatio: undefined,
          seed: undefined,
          providerOptions: {},
        }),
      ).rejects.toMatchObject({
        message: 'Invalid prompt',
        statusCode: 400,
      });
    });

    it('should respect the abort signal', async () => {
      const model = createModel();
      const controller = new AbortController();

      const generatePromise = model.doGenerate({
        prompt,
        files: undefined,
        mask: undefined,
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        providerOptions: {},
        abortSignal: controller.signal,
      });

      controller.abort();

      await expect(generatePromise).rejects.toThrow(
        'This operation was aborted',
      );
    });
  });
});
