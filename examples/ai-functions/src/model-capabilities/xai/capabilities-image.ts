import { generateImage } from 'ai';
import sharp from 'sharp';
import { at, fixture, type Mapping } from './observations';

/** Decode bytes, never trust the SDK's inferred media type as proof of encoding. */
async function dimensions(data: Uint8Array) {
  const m = await sharp(data).metadata();
  return { format: m.format, width: m.width, height: m.height };
}

export const imageMapping: Mapping = {
  'capabilities.image.sizes': {
    'image-explicit-size': {
      expected:
        'size reaches provider without omission; SDK warning or omission prevents verification.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          size: '1024x1024',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('size', '1024x1024')],
          [m.width === 1024, m.height === 1024],
        );
      },
    },
  },
  'capabilities.image.fileInput': {
    'image-edit-cat': {
      expected:
        'Cat PNG reaches image edit input unchanged; generated image decoded. Semantic edit needs human review.',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'examples/ai-functions/src/generate-image/xai/edit.ts',
        'examples/ai-functions/data/comic-cat.png',
      ],
      async run(c) {
        const png = await fixture('comic-cat.png');
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: { images: [png], text: 'Give this cat a red hat.' },
        });
        c.capture(r);
        c.record(await dimensions(r.image.uint8Array));
        return c.check([
          c.sent(
            'image.url',
            `data:image/png;base64,${png.toString('base64')}`,
          ),
          c.sent('image.type', 'image_url'),
        ]);
      },
    },
  },
  'capabilities.image.maskInput': {
    'image-edit-mask': {
      expected:
        'Mask must reach provider unchanged; currently SDK warns and drops it.',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'examples/ai-functions/data/comic-cat.png',
        'examples/ai-functions/data/comic-cat-mask-1.png',
      ],
      async run(c) {
        const mask = await fixture('comic-cat-mask-1.png');
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: {
            images: [await fixture('comic-cat.png')],
            mask,
            text: 'Fill the masked area with red.',
          },
        });
        c.capture(r);
        c.record(await dimensions(r.image.uint8Array));
        return c.check([
          JSON.stringify(c.body).includes(mask.toString('base64')),
        ]);
      },
    },
  },
  'capabilities.image.maxImagesPerCall': {
    'image-three-single-request': {
      expected:
        'One request with n=3 returns three independently decoded images (SDK splitting is interference).',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'examples/ai-functions/src/generate-image/xai/many.ts',
      ],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square on white.',
          n: 3,
        });
        c.capture(r);
        const images = await Promise.all(
          r.images.map(i => dimensions(i.uint8Array)),
        );
        c.record({ images });
        return c.check(
          [
            c.traces
              .filter(t => t.request != null)
              .every(t => at(t.request, 'n') === 3),
            c.sent('n', 3),
          ],
          [
            images.length === 3,
            images.every(i => (i.width ?? 0) > 0 && (i.height ?? 0) > 0),
          ],
        );
      },
    },
  },
  'capabilities.image.resolutions': {
    'image-resolution-1k': {
      expected:
        'resolution 1k reaches wire and longest decoded edge is approximately 1024.',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'examples/ai-functions/src/generate-image/xai/resolution.ts',
      ],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '1:1',
          providerOptions: { xai: { resolution: '1k' } },
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('resolution', '1k'), c.sent('aspect_ratio', '1:1')],
          [Math.abs(Math.max(m.width ?? 0, m.height ?? 0) - 1024) <= 64],
        );
      },
    },
    'image-resolution-1-5k': {
      expected:
        'resolution 1.5k reaches wire and longest decoded edge is approximately 1408 (documented square resolution).',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'examples/ai-functions/src/generate-image/xai/resolution-1-5k.ts',
      ],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '1:1',
          providerOptions: { xai: { resolution: '1.5k' } },
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('resolution', '1.5k'), c.sent('aspect_ratio', '1:1')],
          [Math.abs(Math.max(m.width ?? 0, m.height ?? 0) - 1408) <= 64],
        );
      },
    },
    'image-resolution-2k': {
      expected:
        'resolution 2k reaches wire and longest decoded edge is approximately 2048.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '1:1',
          providerOptions: { xai: { resolution: '2k' } },
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('resolution', '2k'), c.sent('aspect_ratio', '1:1')],
          [Math.abs(Math.max(m.width ?? 0, m.height ?? 0) - 2048) <= 64],
        );
      },
    },
  },
  'capabilities.image.aspectRatios': {
    'image-ratio-1-1': {
      expected: 'aspect_ratio 1:1 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '1:1',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '1:1')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) - 1) < 0.03],
        );
      },
    },
    'image-ratio-16-9': {
      expected: 'aspect_ratio 16:9 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '16:9',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '16:9')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (16 / 9) - 1) < 0.03],
        );
      },
    },
    'image-ratio-9-16': {
      expected: 'aspect_ratio 9:16 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '9:16',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '9:16')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (9 / 16) - 1) < 0.03],
        );
      },
    },
    'image-ratio-4-3': {
      expected: 'aspect_ratio 4:3 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '4:3',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '4:3')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (4 / 3) - 1) < 0.03],
        );
      },
    },
    'image-ratio-3-4': {
      expected: 'aspect_ratio 3:4 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '3:4',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '3:4')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (3 / 4) - 1) < 0.03],
        );
      },
    },
    'image-ratio-3-2': {
      expected: 'aspect_ratio 3:2 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '3:2',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '3:2')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (3 / 2) - 1) < 0.03],
        );
      },
    },
    'image-ratio-2-3': {
      expected: 'aspect_ratio 2:3 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '2:3',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '2:3')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (2 / 3) - 1) < 0.03],
        );
      },
    },
    'image-ratio-2-1': {
      expected: 'aspect_ratio 2:1 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '2:1',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '2:1')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / 2 - 1) < 0.03],
        );
      },
    },
    'image-ratio-1-2': {
      expected: 'aspect_ratio 1:2 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '1:2',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '1:2')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / 0.5 - 1) < 0.03],
        );
      },
    },
    'image-ratio-19-5-9': {
      expected: 'aspect_ratio 19.5:9 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '19.5:9',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '19.5:9')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (19.5 / 9) - 1) < 0.03],
        );
      },
    },
    'image-ratio-9-19-5': {
      expected: 'aspect_ratio 9:19.5 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '9:19.5',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '9:19.5')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (9 / 19.5) - 1) < 0.03],
        );
      },
    },
    'image-ratio-20-9': {
      expected: 'aspect_ratio 20:9 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '20:9',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '20:9')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (20 / 9) - 1) < 0.03],
        );
      },
    },
    'image-ratio-9-20': {
      expected: 'aspect_ratio 9:20 and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '9:20',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '9:20')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (9 / 20) - 1) < 0.03],
        );
      },
    },
    'image-ratio-21-9': {
      expected:
        'aspect_ratio 21:9 independently probed on every image model; decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '21:9',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '21:9')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (21 / 9) - 1) < 0.03],
        );
      },
    },
    'image-ratio-5-2': {
      expected:
        'aspect_ratio 5:2 independently probed on every image model; decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '5:2',
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '5:2')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (5 / 2) - 1) < 0.03],
        );
      },
    },
    'image-ratio-auto': {
      expected:
        'Provider aspect_ratio auto accepted; automatic composition effect requires human review.',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'packages/xai/src/xai-model-catalog.ts',
      ],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { aspect_ratio: 'auto' } },
        });
        c.capture(r);
        c.record(await dimensions(r.image.uint8Array));
        return c.check([c.sent('aspect_ratio', 'auto')]);
      },
    },
  },
  'providerOptions.image.aspect_ratio': {
    'image-provider-aspect-ratio': {
      expected:
        'Provider aspect_ratio 16:9 preserved and decoded dimensions within 3%.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { aspect_ratio: '16:9' } },
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('aspect_ratio', '16:9')],
          [Math.abs((m.width ?? 0) / (m.height ?? 1) / (16 / 9) - 1) < 0.03],
        );
      },
    },
  },
  'providerOptions.image.output_format': {
    'image-output-png': {
      expected: 'output_format png preserved; image actually decodes as PNG.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { output_format: 'png' } },
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check([c.sent('output_format', 'png')], [m.format === 'png']);
      },
    },
    'image-output-jpeg': {
      expected: 'output_format jpeg preserved; image actually decodes as JPEG.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { output_format: 'jpeg' } },
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('output_format', 'jpeg')],
          [m.format === 'jpeg'],
        );
      },
    },
  },
  'providerOptions.image.sync_mode': {
    'image-sync-mode': {
      expected:
        'sync_mode true preserved; synchronous behavior requires review.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { sync_mode: true } },
        });
        c.capture(r);
        c.record(await dimensions(r.image.uint8Array));
        return c.check([c.sent('sync_mode', true)]);
      },
    },
  },
  'providerOptions.image.resolution': {
    'image-provider-resolution': {
      expected:
        'resolution 1k preserved and longest decoded edge approximately 1024.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          aspectRatio: '1:1',
          providerOptions: { xai: { resolution: '1k' } },
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('resolution', '1k'), c.sent('aspect_ratio', '1:1')],
          [Math.abs(Math.max(m.width ?? 0, m.height ?? 0) - 1024) <= 64],
        );
      },
    },
  },
  'providerOptions.image.quality': {
    'image-quality-low': {
      expected:
        'quality low preserved; quality level and billing require review.',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'content/providers/01-ai-sdk-providers/01-xai.mdx',
      ],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { quality: 'low' } },
        });
        c.capture(r);
        c.record(await dimensions(r.image.uint8Array));
        return c.check([c.sent('quality', 'low')]);
      },
    },
    'image-quality-medium': {
      expected:
        'quality medium preserved independently; visual quality requires review.',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'content/providers/01-ai-sdk-providers/01-xai.mdx',
      ],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { quality: 'medium' } },
        });
        c.capture(r);
        c.record(await dimensions(r.image.uint8Array));
        return c.check([c.sent('quality', 'medium')]);
      },
    },
    'image-quality-high': {
      expected:
        'quality high preserved and accepted; visual quality is not inferred.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { quality: 'high' } },
        });
        c.capture(r);
        c.record(await dimensions(r.image.uint8Array));
        return c.check([c.sent('quality', 'high')]);
      },
    },
    'image-quality-auto': {
      expected: 'quality auto preserved independently.',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'examples/ai-functions/src/generate-image/xai/quality-auto.ts',
      ],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { quality: 'auto' } },
        });
        c.capture(r);
        c.record(await dimensions(r.image.uint8Array));
        return c.check([c.sent('quality', 'auto')]);
      },
    },
  },
  'providerOptions.image.user': {
    'image-user': {
      expected: 'user preserved; backend attribution unobservable.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { user: 'capability-audit' } },
        });
        c.capture(r);
        c.record(await dimensions(r.image.uint8Array));
        return c.check([c.sent('user', 'capability-audit')]);
      },
    },
  },
  'providerOptions.image.responseFormat': {
    'image-base64-response': {
      expected: 'response_format b64_json preserved; valid decoded output.',
      sources: ['packages/xai/src/xai-image-model.ts'],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { responseFormat: 'b64_json' } },
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('response_format', 'b64_json')],
          [(m.width ?? 0) > 0, c.traces.length === 1],
        );
      },
    },
    'image-url-response': {
      expected:
        'response_format url preserved; public SDK downloads valid image from provider URL.',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'examples/ai-functions/src/generate-image/xai/response-format-url.ts',
      ],
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: { xai: { responseFormat: 'url' } },
        });
        c.capture(r);
        const m = await dimensions(r.image.uint8Array);
        c.record(m);
        return c.check(
          [c.sent('response_format', 'url')],
          [
            (m.width ?? 0) > 0,
            c.traces.some(t => t.request == null),
            typeof at(r.providerMetadata, 'xai.images.0.url') === 'string',
          ],
        );
      },
    },
  },
  'providerOptions.image.storageOptions': {
    'image-file-storage': {
      expected:
        'Storage request encoded unchanged; provider returns Files API filename and file ID.',
      sources: [
        'packages/xai/src/xai-image-model.ts',
        'examples/ai-functions/src/generate-image/xai/storage-options.ts',
      ],
      note: 'Creates a provider file with one-hour expiration.',
      async run(c) {
        const r = await generateImage({
          model: c.provider.image(c.model),
          prompt: 'A blue square.',
          providerOptions: {
            xai: {
              storageOptions: {
                filename: 'capability-audit.png',
                expiresAfter: 3600,
                publicUrl: false,
              },
            },
          },
        });
        c.capture(r);
        const file = at(r.providerMetadata, 'xai.images.0.fileOutput');
        c.record({ image: await dimensions(r.image.uint8Array), file });
        return c.check(
          [
            c.sent('storage_options', {
              filename: 'capability-audit.png',
              expires_after: 3600,
              public_url: false,
            }),
          ],
          [
            typeof at(file, 'fileId') === 'string',
            at(file, 'filename') === 'capability-audit.png',
          ],
        );
      },
    },
  },
};
