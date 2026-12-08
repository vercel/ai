import { cohere } from '@ai-sdk/cohere';
import { experimental_transcribe as transcribe } from 'ai';
import { readFile } from 'fs/promises';
import { run } from '../../lib/run';

run(async () => {
  const result = await transcribe({
    model: cohere.transcription('cohere-transcribe-2.0'),
    audio: await readFile('data/galileo.mp3'),
  });

  console.log('Text:', result.text);
  console.log('Duration:', result.durationInSeconds);
  console.log('Language:', result.language);
  console.log('Warnings:', result.warnings);
  console.log('Responses:', result.responses);
});
