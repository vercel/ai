import { inworld, type InworldSpeechModelOptions } from '@ai-sdk/inworld';
import { experimental_generateSpeech as generateSpeech } from 'ai';
import { run } from '../../lib/run';
import { saveAudioFile } from '../../lib/save-audio';

run(async () => {
  const result = await generateSpeech({
    model: inworld.speech('inworld-tts-2'),
    text: '[say excitedly] Inworld TTS-2 supports delivery modes, word timestamps, and lip-sync visemes.',
    voice: 'Ashley',
    language: 'en-US',
    outputFormat: 'opus',
    speed: 1.05,
    providerOptions: {
      inworld: {
        deliveryMode: 'CREATIVE',
        timestampType: 'WORD',
        applyTextNormalization: 'ON',
        lipsyncConfig: { visemeSet: 'OPENXR' },
      } satisfies InworldSpeechModelOptions,
    },
  });

  console.log('Audio:', result.audio);
  console.log('Warnings:', result.warnings);
  console.log('Provider Metadata:', result.providerMetadata);

  await saveAudioFile(result.audio);
});
