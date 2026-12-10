import { blackForestLabs } from '@ai-sdk/black-forest-labs';
import { experimental_generateVideo as generateVideo } from 'ai';
import fs from 'node:fs';
import { presentVideos } from '../../lib/present-video';
import { run } from '../../lib/run';
import { withSpinner } from '../../lib/spinner';

// FLUX 3.1 reference-to-video: the prompt cites each reference by its order
// within its type (image 1, image 2, audio 1).
run(async () => {
  const { video, warnings } = await withSpinner(
    'Generating FLUX 3.1 video from image and audio references...',
    () =>
      generateVideo({
        model: blackForestLabs.video('flux-3.1-video'),
        prompt:
          'The comic cat from image 1 pads into the sunlit lounge from image 2 ' +
          'and curls up on the sofa. Slow push-in; use audio 1 as the voiceover.',
        inputReferences: [
          {
            data: fs.readFileSync('data/comic-cat.png'),
            mediaType: 'image/png',
          },
          {
            data: fs.readFileSync('data/sunlit_lounge.png'),
            mediaType: 'image/png',
          },
          {
            data: fs.readFileSync('data/galileo.mp3'),
            mediaType: 'audio/mpeg',
          },
        ],
        duration: 8,
        poll: { timeoutMs: 600_000 }, // 10 minutes
      }),
  );

  console.log('Warnings:', warnings);
  await presentVideos([video]);
});
