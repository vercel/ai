import { generateImage } from 'ai';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import type { CapabilityCase } from '../capabilities';
import { at } from '../observations';

// Image catalog fields. Each case calls `generateImage` with
// `openai.image(modelId)`; `requests` holds the JSON or multipart fields sent.
export const imageCapabilityChecks = {
  'capabilities.image.sizes': {
    '256x256': {
      expected:
        'size 256x256 reaches the API and the decoded image is 256 by 256 pixels.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/basic.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
          size: '256x256',
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            decodedSize: `${metadata.width}x${metadata.height}`,
          },
        });

        return {
          requestChecks: {
            'Size forwarded': at(requests[0], 'size') === '256x256',
          },
          behaviorChecks: {
            'Decoded size matches':
              metadata.width === 256 && metadata.height === 256,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    '512x512': {
      expected:
        'size 512x512 reaches the API and the decoded image is 512 by 512 pixels.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/basic.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
          size: '512x512',
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            decodedSize: `${metadata.width}x${metadata.height}`,
          },
        });

        return {
          requestChecks: {
            'Size forwarded': at(requests[0], 'size') === '512x512',
          },
          behaviorChecks: {
            'Decoded size matches':
              metadata.width === 512 && metadata.height === 512,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    '1024x1024': {
      expected:
        'size 1024x1024 reaches the API and the decoded image is 1024 by 1024 pixels.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/basic.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
          size: '1024x1024',
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            decodedSize: `${metadata.width}x${metadata.height}`,
          },
        });

        return {
          requestChecks: {
            'Size forwarded': at(requests[0], 'size') === '1024x1024',
          },
          behaviorChecks: {
            'Decoded size matches':
              metadata.width === 1024 && metadata.height === 1024,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    '1536x1024': {
      expected:
        'size 1536x1024 reaches the API and the decoded image is 1536 by 1024 pixels.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/basic.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
          size: '1536x1024',
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            decodedSize: `${metadata.width}x${metadata.height}`,
          },
        });

        return {
          requestChecks: {
            'Size forwarded': at(requests[0], 'size') === '1536x1024',
          },
          behaviorChecks: {
            'Decoded size matches':
              metadata.width === 1536 && metadata.height === 1024,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    '1024x1536': {
      expected:
        'size 1024x1536 reaches the API and the decoded image is 1024 by 1536 pixels.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/basic.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
          size: '1024x1536',
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            decodedSize: `${metadata.width}x${metadata.height}`,
          },
        });

        return {
          requestChecks: {
            'Size forwarded': at(requests[0], 'size') === '1024x1536',
          },
          behaviorChecks: {
            'Decoded size matches':
              metadata.width === 1024 && metadata.height === 1536,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    '1792x1024': {
      expected:
        'size 1792x1024 reaches the API and the decoded image is 1792 by 1024 pixels.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/basic.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
          size: '1792x1024',
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            decodedSize: `${metadata.width}x${metadata.height}`,
          },
        });

        return {
          requestChecks: {
            'Size forwarded': at(requests[0], 'size') === '1792x1024',
          },
          behaviorChecks: {
            'Decoded size matches':
              metadata.width === 1792 && metadata.height === 1024,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    '1024x1792': {
      expected:
        'size 1024x1792 reaches the API and the decoded image is 1024 by 1792 pixels.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/basic.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
          size: '1024x1792',
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            decodedSize: `${metadata.width}x${metadata.height}`,
          },
        });

        return {
          requestChecks: {
            'Size forwarded': at(requests[0], 'size') === '1024x1792',
          },
          behaviorChecks: {
            'Decoded size matches':
              metadata.width === 1024 && metadata.height === 1792,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    'custom-1280x720': {
      expected:
        'size 1280x720 reaches the API and the decoded image is 1280 by 720 pixels.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/gpt-image-2.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      note: 'A non-standard size exercises the custom-dimensions description cell.',
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
          size: '1280x720',
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            decodedSize: `${metadata.width}x${metadata.height}`,
          },
        });

        return {
          requestChecks: {
            'Size forwarded': at(requests[0], 'size') === '1280x720',
          },
          behaviorChecks: {
            'Decoded size matches':
              metadata.width === 1280 && metadata.height === 720,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'capabilities.image.fileInput': {
    'edit-one-image': {
      expected:
        'The cat fixture reaches the edits endpoint as an image file and one edited image returns.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/edit.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'examples/ai-functions/data/comic-cat.png',
      ],
      note: 'Whether the edit matches the prompt needs visual review; only a decodable result is checked.',
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: {
            text: 'Add a small red party hat to the cat.',
            images: [
              await readFile(
                new URL('../../../../data/comic-cat.png', import.meta.url),
              ),
            ],
          },
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            decodedSize: `${metadata.width}x${metadata.height}`,
          },
        });

        return {
          requestChecks: {
            'Image file sent': String(at(requests[0], 'image')).startsWith(
              '[file omitted: image/png',
            ),
          },
          behaviorChecks: {
            'Edited image decoded': (metadata.width ?? 0) > 0,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'capabilities.image.maskInput': {
    'edit-with-mask': {
      expected:
        'The lounge fixture and its mask reach the edits endpoint and one 1024 by 1024 image returns.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/edit-inpainting.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'examples/ai-functions/data/sunlit_lounge.png',
        'examples/ai-functions/data/sunlit_lounge_mask.png',
      ],
      note: 'Whether only the masked region changed needs visual review.',
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: {
            text: 'A sunlit indoor lounge area with a pool containing a flamingo',
            images: [
              await readFile(
                new URL('../../../../data/sunlit_lounge.png', import.meta.url),
              ),
            ],
            mask: await readFile(
              new URL(
                '../../../../data/sunlit_lounge_mask.png',
                import.meta.url,
              ),
            ),
          },
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            decodedSize: `${metadata.width}x${metadata.height}`,
          },
        });

        return {
          requestChecks: {
            'Image file sent': String(at(requests[0], 'image')).startsWith(
              '[file omitted: image/png',
            ),
            'Mask file sent': String(at(requests[0], 'mask')).startsWith(
              '[file omitted:',
            ),
          },
          behaviorChecks: {
            'Edited image matches input size':
              metadata.width === 1024 && metadata.height === 1024,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'capabilities.image.maxImagesPerCall': {
    '2-images': {
      expected: 'One request asks for 2 images and 2 decodable images return.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/many.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'packages/ai/src/generate-image/generate-image.ts',
      ],
      note: 'maxImagesPerCall is set so the SDK does not split the request using the catalog limit.',
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
          n: 2,
          maxImagesPerCall: 2,
        });
        await record({
          type: 'model-output',
          output: { images: result.images.length },
        });

        return {
          requestChecks: {
            'Single request for 2 images':
              requests.length === 1 && at(requests[0], 'n') === 2,
          },
          behaviorChecks: {
            '2 images returned': result.images.length === 2,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    '10-images': {
      expected:
        'One request asks for 10 images and 10 decodable images return.',
      sources: [
        'examples/ai-functions/src/generate-image/openai/many.ts',
        'packages/openai/src/image/openai-image-model.ts',
        'packages/ai/src/generate-image/generate-image.ts',
      ],
      note: 'maxImagesPerCall is set so the SDK does not split the request using the catalog limit.',
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
          n: 10,
          maxImagesPerCall: 10,
        });
        await record({
          type: 'model-output',
          output: { images: result.images.length },
        });

        return {
          requestChecks: {
            'Single request for 10 images':
              requests.length === 1 && at(requests[0], 'n') === 10,
          },
          behaviorChecks: {
            '10 images returned': result.images.length === 10,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'requestConfig.image.responseFormat': {
    'sdk-selected-format': {
      expected:
        'With the response_format the SDK chooses, the API returns base64 image data that decodes.',
      sources: [
        'packages/openai/src/image/openai-image-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      note: 'The SDK picks response_format from the catalog and has no public option to choose another; results.json records what was sent.',
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateImage({
          model: openai.image(modelId),
          prompt: 'A flat illustration of a red apple on a white background.',
        });
        const metadata = await sharp(result.image.uint8Array).metadata();
        await record({
          type: 'model-output',
          output: {
            images: result.images.length,
            sentResponseFormat: at(requests[0], 'response_format') ?? null,
          },
        });

        return {
          requestChecks: {},
          behaviorChecks: {
            'Image data decoded': (metadata.width ?? 0) > 0,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
} satisfies Record<string, Record<string, CapabilityCase>>;
