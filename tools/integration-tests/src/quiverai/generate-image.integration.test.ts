import { InvalidArgumentError } from '@ai-sdk/provider';
import { createQuiverAI } from '@ai-sdk/quiverai';
import { generateImage, wrapImageModel } from 'ai';
import { describe, expect, it, vi } from 'vitest';

const encoder = new TextEncoder();
const editedSvg =
  '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="blue"/></svg>';

describe('QuiverAI generateImage integration', () => {
  it('rejects structurally malformed SVG input before networking', async () => {
    const fetch = vi.fn();
    const provider = createQuiverAI({
      apiKey: 'test-api-key',
      fetch,
    });

    await expect(
      generateImage({
        model: provider.image('arrow-2'),
        prompt: {
          text: 'Make the icon blue.',
          images: [encoder.encode('<svg><g></svg>')],
        },
        providerOptions: {
          quiverai: {
            operation: 'edit',
          },
        },
      }),
    ).rejects.toBeInstanceOf(InvalidArgumentError);

    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects multiple outputs in a single edit request before networking', async () => {
    const fetch = vi.fn();
    const provider = createQuiverAI({
      apiKey: 'test-api-key',
      fetch,
    });

    await expect(
      generateImage({
        model: provider.image('arrow-2'),
        prompt: {
          text: 'Make the icon blue.',
          images: [encoder.encode('<svg><rect width="10" height="10"/></svg>')],
        },
        n: 2,
        providerOptions: {
          quiverai: {
            operation: 'edit',
          },
        },
      }),
    ).rejects.toBeInstanceOf(InvalidArgumentError);

    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { modelId: 'arrow-2', useMiddleware: false },
    { modelId: 'arrow-2', useMiddleware: true },
    { modelId: 'arrow-2-telos', useMiddleware: false },
    { modelId: 'arrow-2-telos', useMiddleware: true },
    { modelId: 'arrow-2.5', useMiddleware: false },
    { modelId: 'arrow-2.5-telos', useMiddleware: false },
  ])(
    'generates multiple edits with $modelId (middleware: $useMiddleware)',
    async ({ modelId, useMiddleware }) => {
      const fetch = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              id: 'svg-edit-1',
              created: 1_713_374_520,
              data: [{ svg: editedSvg, mime_type: 'image/svg+xml' }],
              usage: { total_tokens: 25, input_tokens: 14, output_tokens: 11 },
            }),
            {
              headers: { 'Content-Type': 'application/json' },
            },
          ),
      );
      const provider = createQuiverAI({ apiKey: 'test-api-key', fetch });
      const model = provider.image(modelId);
      const providerOptions = { quiverai: { operation: 'edit' } };
      const sourceSvg = '<svg><rect width="10" height="10"/></svg>';

      const editingModel = useMiddleware
        ? wrapImageModel({
            model,
            middleware: {
              specificationVersion: 'v4',
              transformParams: async ({ params }) => ({
                ...params,
                providerOptions,
              }),
            },
          })
        : model;

      expect(await editingModel.supportsFileInputs).toBe(true);
      expect(await editingModel.supportsMaskInputs).toBe(false);

      const result = await generateImage({
        model: editingModel,
        prompt: {
          text: 'Make the icon blue.',
          images: [encoder.encode(sourceSvg)],
        },
        n: 2,
        maxImagesPerCall: 1,
        providerOptions: useMiddleware ? undefined : providerOptions,
      });

      expect(result.images).toHaveLength(2);
      expect(fetch).toHaveBeenCalledTimes(2);
      for (const image of result.images) {
        expect(image.mediaType).toBe('image/svg+xml');
        expect(new TextDecoder().decode(image.uint8Array)).toBe(editedSvg);
      }
      expect(fetch).toHaveBeenNthCalledWith(
        1,
        'https://api.quiver.ai/v1/svgs/edits',
        expect.objectContaining({
          body: JSON.stringify({
            model: modelId,
            prompt: 'Make the icon blue.',
            svg_source: { base64: btoa(sourceSvg) },
            stream: false,
          }),
        }),
      );
      expect(fetch.mock.calls[1]).toEqual(fetch.mock.calls[0]);
    },
  );
});
