import { cohere, type CohereTranscriptionModelOptions } from '@ai-sdk/cohere';
import { experimental_transcribe as transcribe } from 'ai';
import { readFile } from 'fs/promises';
import { run } from '../../lib/run';

run(async () => {
  const result = await transcribe({
    model: cohere.transcription('cohere-transcribe-2.0-nano'),
    audio: await readFile('data/galileo.mp3'),
    providerOptions: {
      cohere: {
        // remove filler words and repetitions from the transcript:
        transcriptMode: 'clean',
        // skip automatic language detection:
        language: 'en',
      } satisfies CohereTranscriptionModelOptions,
    },
  });

  console.log('Text:', result.text);
  console.log('Duration:', result.durationInSeconds);
  console.log('Language:', result.language);
  console.log('Warnings:', result.warnings);
});
