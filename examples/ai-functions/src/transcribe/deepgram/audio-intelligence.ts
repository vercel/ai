import {
  deepgram,
  type DeepgramTranscriptionModelOptions,
  type DeepgramTranscriptionProviderMetadata,
} from '@ai-sdk/deepgram';
import { transcribe } from 'ai';
import { readFile } from 'fs/promises';
import { run } from '../../lib/run';

run(async () => {
  const result = await transcribe({
    model: deepgram.transcription('nova-3'),
    audio: await readFile('data/galileo.mp3'),
    providerOptions: {
      deepgram: {
        summarize: 'v2',
        topics: true,
        intents: true,
        sentiment: true,
        detectEntities: true,
        diarize: true,
      } satisfies DeepgramTranscriptionModelOptions,
    },
  });

  const metadata = (
    result.providerMetadata as DeepgramTranscriptionProviderMetadata | undefined
  )?.deepgram;

  console.log('Text:', result.text);
  console.log('Summary:', metadata?.summary?.short);
  console.log('Topics:', JSON.stringify(metadata?.topics, null, 2));
  console.log('Intents:', JSON.stringify(metadata?.intents, null, 2));
  console.log('Sentiment:', metadata?.sentiments?.average);
  console.log('Entities:', metadata?.entities);
  console.log('Speaker labels:', metadata?.speakerLabels?.slice(0, 5));
  console.log('Usage:', metadata?.usage);
});
