import { cohere } from '@ai-sdk/cohere';
import { transcribe } from 'ai';
import { readFile } from 'fs/promises';
import { run } from '../../lib/run';

run(async () => {
  const result = await transcribe({
    model: cohere.transcription('cohere-transcribe-2.0'),
    audio: await readFile('data/galileo.mp3'),
    timestampGranularities: ['word'],
  });

  console.log('Text:', result.text);
  console.log('Duration:', result.durationInSeconds);
  console.log('Words:', result.words);
  console.log('Warnings:', result.warnings);
});
