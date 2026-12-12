import { alibaba, type AlibabaVideoModelOptions } from '@ai-sdk/alibaba';
import { experimental_generateVideo as generateVideo } from 'ai';
import { presentVideos } from '../../lib/present-video';
import { run } from '../../lib/run';
import { withSpinner } from '../../lib/spinner';

// Video editing: the input video is a reference_video, and editing requires
// an adaptive ratio and duration -1 (the output follows the input's length).
run(async () => {
  const { video, providerMetadata } = await withSpinner(
    'Editing a video with happywan...',
    () =>
      generateVideo({
        model: alibaba.video('happywan'),
        prompt: 'Turn the whole scene into a watercolor painting.',
        resolution: '1280x720',
        duration: -1,
        inputReferences: [
          {
            data: 'https://raw.githubusercontent.com/vercel/ai/refs/heads/main/examples/ai-functions/data/prudence.mp4',
            mediaType: 'video/mp4',
          },
        ],
        providerOptions: {
          alibaba: {
            referenceTaskType: 'edit',
            ratio: 'adaptive',
            returnLastFrame: true,
            pollTimeoutMs: 1200000, // 20 minutes
          } satisfies AlibabaVideoModelOptions,
        },
      }),
  );

  console.log('Last frame:', providerMetadata.alibaba?.lastFrameUrl);
  await presentVideos([video]);
});
