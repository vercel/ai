import { assemblyai } from '@ai-sdk/assemblyai';
import { transcribe } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = await transcribe({
    model: assemblyai.transcription('assemblyai-stt-3-7'),
    // AssemblyAI fetches this URL directly, avoiding a local download and upload.
    audio: new URL(
      'https://raw.githubusercontent.com/vercel/ai/main/examples/ai-functions/data/galileo.mp3',
    ),
  });

  console.log('Text:', result.text);
  console.log('Duration:', result.durationInSeconds);
  console.log('Language:', result.language);
  console.log('Segments:', result.segments);
  console.log('Warnings:', result.warnings);
  console.log('Responses:', result.responses);
});
