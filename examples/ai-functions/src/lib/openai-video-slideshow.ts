import type {
  OpenAIVideoReadInput,
  OpenAIVideoReadOutput,
} from '@ai-sdk/openai';
import type { UserModelMessage } from 'ai';
import sharp from 'sharp';

// Each image is one second of a silent, 1 fps video.
const slides = ['./data/comic-dog.png', './data/comic-owl.png'];
const videoId = 'slideshow';

export const slideshowMessage: UserModelMessage = {
  role: 'user',
  content: [
    {
      type: 'file',
      mediaType: 'video/mp4',
      data: { type: 'reference', reference: { openai: videoId } },
      providerOptions: { openai: { execution: 'client' } },
    },
    { type: 'text', text: 'Which two animals appear in the video, in order?' },
  ],
};

export async function readSlideshow(
  input: OpenAIVideoReadInput,
): Promise<OpenAIVideoReadOutput> {
  if (input.videoId !== videoId) {
    return { type: input.type, output: 'Unknown video ID.' };
  }

  if (input.type === 'metadata') {
    return {
      type: 'metadata',
      output: {
        durationSeconds: slides.length,
        width: 1024,
        height: 1024,
        sourceFps: 1,
        hasAudio: false,
      },
    };
  }

  if (input.modalities && !input.modalities.includes('frames')) {
    return { type: 'read', output: 'This slideshow has no audio.' };
  }

  const start = Math.max(0, input.startSeconds ?? 0);
  const end = Math.min(slides.length, input.endSeconds ?? slides.length);
  const { fps = 1, crop, size } = input.frames ?? {};
  const frames = [];

  for (let i = 0; i < Math.ceil((end - start) * fps); i++) {
    const timestampSeconds = start + i / fps;
    const frame = sharp(slides[Math.floor(timestampSeconds)]);
    if (crop) {
      frame.extract({
        left: crop.x,
        top: crop.y,
        width: crop.width,
        height: crop.height,
      });
    }
    if (size) {
      frame.resize(size.width, size.height, { fit: 'fill' });
    }
    const jpeg = await frame.jpeg().toBuffer();
    frames.push({
      timestampSeconds,
      imageUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
    });
  }

  return { type: 'read', output: { frames } };
}
