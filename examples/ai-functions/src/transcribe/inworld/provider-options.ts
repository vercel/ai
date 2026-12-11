import {
  inworld,
  type InworldTranscriptionModelOptions,
} from '@ai-sdk/inworld';
import { experimental_transcribe as transcribe } from 'ai';
import { readFile } from 'node:fs/promises';
import { run } from '../../lib/run';

run(async () => {
  const result = await transcribe({
    model: inworld.transcription('inworld/inworld-stt-1'),
    audio: await readFile('data/galileo.mp3'),
    providerOptions: {
      inworld: {
        language: 'en',
        prompts: ['Galileo', 'Jupiter'],
        includeWordTimestamps: true,
        voiceProfile: {
          enableVoiceProfile: true,
          topN: 5,
        },
      } satisfies InworldTranscriptionModelOptions,
    },
  });

  console.log('Text:', result.text);
  console.log('Duration:', result.durationInSeconds);
  console.log('Segments:', result.segments);
  console.log('Warnings:', result.warnings);
  console.log('Provider Metadata:', result.providerMetadata);
});
