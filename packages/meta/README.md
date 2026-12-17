# AI SDK - Meta Provider

The **[Meta provider](https://ai-sdk.dev/providers/ai-sdk-providers/meta)** for the [AI SDK](https://ai-sdk.dev/docs)
contains video model support for the Meta Model API videos API (`muse-video-2.0`).

## Setup

```bash
npm i ai @ai-sdk/meta
```

## Usage

```ts
import { meta } from '@ai-sdk/meta';
import { experimental_generateVideo as generateVideo } from 'ai';

const { video, providerMetadata } = await generateVideo({
  model: meta.video('muse-video-2.0'),
  prompt: 'A paper boat floats down a calm forest stream at sunrise.',
  duration: 4,
  aspectRatio: '16:9',
});
```
