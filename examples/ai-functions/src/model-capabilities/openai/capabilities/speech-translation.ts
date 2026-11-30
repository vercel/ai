import { experimental_streamTranslate as streamTranslate } from 'ai';
import { readFile } from 'node:fs/promises';
import type { CapabilityCase } from '../capabilities';
import { at } from '../observations';

// Speech translation catalog fields. Each case calls
// `experimental_streamTranslate` with `openai.translation(modelId)`; the
// realtime WebSocket client frames are in `sentFrames`.
export const speechTranslationCapabilityChecks = {
  'capabilities.speechTranslation.translatedAudio': {
    'english-to-spanish': {
      expected:
        'Translated Spanish audio chunks stream back for the English fixture.',
      sources: [
        'examples/ai-functions/src/stream-translate/openai/basic.ts',
        'packages/openai/src/speech-translation/openai-speech-translation-model.ts',
      ],
      requires: ['AUDIT_PCM_FILE'],
      note: 'Needs raw 24 kHz 16-bit mono PCM of data/galileo.mp3 (see README).',
      run: async ({ openai, modelId, sentFrames }, record) => {
        const pcm = await readFile(process.env.AUDIT_PCM_FILE!);
        const audio = new ReadableStream<Uint8Array>({
          start(controller) {
            for (let i = 0; i < pcm.length; i += 16384)
              controller.enqueue(pcm.subarray(i, i + 16384));
            controller.close();
          },
        });
        const result = streamTranslate({
          model: openai.translation(modelId),
          audio,
          inputAudioFormat: { type: 'audio/pcm', rate: 24000 },
          targetLanguage: 'es',
        });
        const events = [];
        for await (const part of result.fullStream) {
          events.push(part.type === 'audio' ? { type: 'audio' } : part);
          if (part.type === 'error') throw part.error;
        }
        const sourceText = await result.sourceText;
        const translationText = await result.translationText;
        await record({
          type: 'model-output',
          output: {
            audioChunks: events.filter(e => e.type === 'audio').length,
          },
        });

        return {
          requestChecks: {
            'Target language sent':
              at(sentFrames[0], 'session.audio.output.language') === 'es',
          },
          behaviorChecks: {
            'Translated audio streamed': events.some(e => e.type === 'audio'),
          },
          observation: { events, sourceText, translationText },
          warnings: await result.warnings,
        };
      },
    },
  },
  'capabilities.speechTranslation.translatedText': {
    'english-to-spanish': {
      expected:
        'Translated Spanish text deltas stream back and the translation mentions Galileo.',
      sources: [
        'examples/ai-functions/src/stream-translate/openai/basic.ts',
        'packages/openai/src/speech-translation/openai-speech-translation-model.ts',
      ],
      requires: ['AUDIT_PCM_FILE'],
      note: 'Needs raw 24 kHz 16-bit mono PCM of data/galileo.mp3 (see README).',
      run: async ({ openai, modelId, sentFrames }, record) => {
        const pcm = await readFile(process.env.AUDIT_PCM_FILE!);
        const audio = new ReadableStream<Uint8Array>({
          start(controller) {
            for (let i = 0; i < pcm.length; i += 16384)
              controller.enqueue(pcm.subarray(i, i + 16384));
            controller.close();
          },
        });
        const result = streamTranslate({
          model: openai.translation(modelId),
          audio,
          inputAudioFormat: { type: 'audio/pcm', rate: 24000 },
          targetLanguage: 'es',
        });
        const events = [];
        for await (const part of result.fullStream) {
          events.push(part.type === 'audio' ? { type: 'audio' } : part);
          if (part.type === 'error') throw part.error;
        }
        const sourceText = await result.sourceText;
        const translationText = await result.translationText;
        await record({ type: 'model-output', output: { translationText } });

        return {
          requestChecks: {
            'Target language sent':
              at(sentFrames[0], 'session.audio.output.language') === 'es',
          },
          behaviorChecks: {
            'Translated text streamed': events.some(
              e => e.type === 'output-text-delta',
            ),
            'Translation mentions Galileo': /galileo/i.test(translationText),
          },
          observation: { events, sourceText, translationText },
          warnings: await result.warnings,
        };
      },
    },
  },
  'capabilities.speechTranslation.sourceTranscript': {
    'english-to-spanish': {
      expected:
        'The English source transcript streams back and mentions Galileo.',
      sources: [
        'examples/ai-functions/src/stream-translate/openai/basic.ts',
        'packages/openai/src/speech-translation/openai-speech-translation-model.ts',
      ],
      requires: ['AUDIT_PCM_FILE'],
      note: 'Needs raw 24 kHz 16-bit mono PCM of data/galileo.mp3 (see README).',
      run: async ({ openai, modelId, sentFrames }, record) => {
        const pcm = await readFile(process.env.AUDIT_PCM_FILE!);
        const audio = new ReadableStream<Uint8Array>({
          start(controller) {
            for (let i = 0; i < pcm.length; i += 16384)
              controller.enqueue(pcm.subarray(i, i + 16384));
            controller.close();
          },
        });
        const result = streamTranslate({
          model: openai.translation(modelId),
          audio,
          inputAudioFormat: { type: 'audio/pcm', rate: 24000 },
          targetLanguage: 'es',
        });
        const events = [];
        for await (const part of result.fullStream) {
          events.push(part.type === 'audio' ? { type: 'audio' } : part);
          if (part.type === 'error') throw part.error;
        }
        const sourceText = await result.sourceText;
        const translationText = await result.translationText;
        await record({ type: 'model-output', output: { sourceText } });

        return {
          requestChecks: {
            'Target language sent':
              at(sentFrames[0], 'session.audio.output.language') === 'es',
          },
          behaviorChecks: {
            'Source transcript streamed': events.some(
              e => e.type === 'source-transcript-delta',
            ),
            'Source mentions Galileo': /galileo/i.test(sourceText),
          },
          observation: { events, sourceText, translationText },
          warnings: await result.warnings,
        };
      },
    },
  },
} satisfies Record<string, Record<string, CapabilityCase>>;
