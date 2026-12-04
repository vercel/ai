import { generateSpeech, transcribe, streamTranscription } from 'ai';
import { at, fixture, type Mapping } from './observations';
import { opusPackets, packetStream, stereo } from './audio-fixtures';

export const transcriptionMapping: Mapping = {
  'capabilities.transcription.transcription': {
    'transcribe-mp3': {
      expected:
        'Valid MP3 sent as multipart file; nonempty transcript returned.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/src/transcribe/xai/basic.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const audio = await fixture('galileo.mp3');
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio,
        });
        c.capture(r);
        return c.check(
          [c.sent('file', `[file omitted: audio/mpeg, ${audio.length} bytes]`)],
          [r.text.trim().length > 0],
        );
      },
    },
  },
  'capabilities.transcription.streaming': {
    'stream-transcription-opus': {
      expected:
        'Raw Opus encoding and 48000Hz reach WebSocket query; transcript-final events and assembled text.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'packages/ai/src/transcribe/stream-transcribe.ts',
        'examples/ai-functions/src/stream-transcription/xai/opus.ts',
        'examples/ai-functions/data/galileo-opus.ogg',
      ],
      async run(c) {
        const r = streamTranscription({
          model: c.provider.transcription(c.model),
          audio: packetStream(await opusPackets()),
          inputAudioFormat: { type: 'audio/opus', rate: 48000 },
          abortSignal: AbortSignal.timeout(120000),
        });
        let finals = 0;
        for await (const part of r.fullStream) {
          c.event(part);
          if (part.type === 'transcript-final') finals++;
          if (part.type === 'error') throw part.error;
        }
        c.capture({ text: await r.text, warnings: await r.warnings });
        return c.check(
          [
            c.sent('query.encoding', 'opus'),
            c.sent('query.sample_rate', '48000'),
          ],
          [finals > 0, (await r.text).trim().length > 0],
        );
      },
    },
  },
  'capabilities.transcription.duration': {
    'transcribe-duration': {
      expected: 'MP3 multipart request returns positive finite duration.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const audio = await fixture('galileo.mp3');
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio,
        });
        c.capture(r);
        return c.check(
          [c.sent('file', `[file omitted: audio/mpeg, ${audio.length} bytes]`)],
          [
            typeof r.durationInSeconds === 'number' &&
              Number.isFinite(r.durationInSeconds) &&
              r.durationInSeconds > 0,
          ],
        );
      },
    },
  },
  'capabilities.transcription.segments': {
    'transcribe-segment-granularity': {
      expected:
        'Explicit segment request; adapter warning distinguishes word timings from true caption segments.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const audio = await fixture('galileo.mp3');
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio,
          timestampGranularities: ['segment'],
        });
        c.capture(r);
        return c.check(
          [c.sent('file', `[file omitted: audio/mpeg, ${audio.length} bytes]`)],
          [
            r.segments.length > 0,
            r.segments.every(s => s.endSecond >= s.startSecond),
          ],
        );
      },
    },
  },
  'capabilities.transcription.language': {
    'transcribe-detected-language': {
      expected:
        'MP3 request returns a nonempty detected language code, not a requested echo.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const audio = await fixture('galileo.mp3');
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio,
        });
        c.capture(r);
        return c.check(
          [
            c.sent('file', `[file omitted: audio/mpeg, ${audio.length} bytes]`),
            c.sent('language', undefined),
          ],
          [typeof r.language === 'string' && r.language.length > 0],
        );
      },
    },
  },
  'capabilities.transcription.wordTimestamps': {
    'transcribe-word-timings': {
      expected:
        'Explicit word granularity yields nonempty words with finite, nonnegative ordered times.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const audio = await fixture('galileo.mp3');
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio,
          timestampGranularities: ['word'],
        });
        c.capture(r);
        return c.check(
          [c.sent('file', `[file omitted: audio/mpeg, ${audio.length} bytes]`)],
          [
            (r.words?.length ?? 0) > 0,
            r.words?.every(
              w =>
                w.text.length > 0 &&
                Number.isFinite(w.startSecond) &&
                Number.isFinite(w.endSecond) &&
                w.startSecond >= 0 &&
                w.endSecond >= w.startSecond,
            ) === true,
          ],
        );
      },
    },
  },
  'capabilities.transcription.diarization': {
    'transcribe-speaker-labels': {
      expected:
        'diarize true preserved; actual speaker labels returned. One-speaker fixture cannot prove speaker separation.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: await fixture('galileo.mp3'),
          providerOptions: { xai: { diarize: true } },
        });
        c.capture(r);
        c.record({ text: r.text, words: at(r.providerMetadata, 'xai.words') });
        // Separation accuracy is not observable on this fixture.
        return c.check([c.sent('diarize', 'true')]);
      },
    },
  },
  'capabilities.transcription.multichannel': {
    'transcribe-two-channel-pcm': {
      expected:
        'Two interleaved PCM channels with multichannel true are accepted; channel separation requires review.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'packages/xai/src/xai-speech-model.ts',
      ],
      async run(c) {
        const speech = await generateSpeech({
          model: c.provider.speech(),
          text: 'The audit number is seven.',
          outputFormat: 'pcm',
          providerOptions: { xai: { sampleRate: 24000 } },
        });
        c.capture(speech);
        c.record({
          audio: `[PCM omitted: ${speech.audio.uint8Array.length} bytes]`,
        });
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: stereo(speech.audio.uint8Array),
          providerOptions: {
            xai: {
              audioFormat: 'pcm',
              sampleRate: 24000,
              channels: 2,
              multichannel: true,
            },
          },
        });
        c.capture(r);
        return c.check([
          c.sent('audio_format', 'pcm'),
          c.sent('sample_rate', '24000'),
          c.sent('channels', '2'),
          c.sent('multichannel', 'true'),
        ]);
      },
    },
  },
  'providerOptions.transcription.audioFormat': {
    'transcribe-raw-pcm': {
      expected:
        'Raw PCM from xAI speech is sent as PCM and transcribed as the known phrase.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'packages/xai/src/xai-speech-model.ts',
        'packages/xai/src/xai-transcription-model-options.ts',
      ],
      async run(c) {
        const speech = await generateSpeech({
          model: c.provider.speech(),
          text: 'The audit number is seven.',
          outputFormat: 'pcm',
          providerOptions: { xai: { sampleRate: 24000 } },
        });
        c.capture(speech);
        c.record({
          audio: `[PCM omitted: ${speech.audio.uint8Array.length} bytes]`,
        });
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: speech.audio.uint8Array,
          providerOptions: { xai: { audioFormat: 'pcm', sampleRate: 24000 } },
        });
        c.capture(r);
        return c.check(
          [c.sent('audio_format', 'pcm'), c.sent('sample_rate', '24000')],
          [/\b(seven|7)\b/i.test(r.text), /\baudit\b/i.test(r.text)],
        );
      },
    },
    'stream-explicit-opus-format': {
      expected:
        'Streaming-only audioFormat opus encoded as query encoding, with final transcript.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo-opus.ogg',
        'examples/ai-functions/src/stream-transcription/xai/opus.ts',
      ],
      async run(c) {
        const r = streamTranscription({
          model: c.provider.transcription(c.model),
          audio: packetStream(await opusPackets()),
          inputAudioFormat: { type: 'audio/opus', rate: 48000 },
          providerOptions: { xai: { audioFormat: 'opus' } },
          abortSignal: AbortSignal.timeout(120000),
        });
        let finals = 0;
        for await (const part of r.fullStream) {
          c.event(part);
          if (part.type === 'transcript-final') finals++;
          if (part.type === 'error') throw part.error;
        }
        c.capture({ text: await r.text, warnings: await r.warnings });
        return c.check(
          [
            c.sent('query.encoding', 'opus'),
            c.sent('query.sample_rate', '48000'),
          ],
          [finals > 0, (await r.text).trim().length > 0],
        );
      },
    },
  },
  'providerOptions.transcription.sampleRate': {
    'transcribe-raw-sample-rate': {
      expected:
        'Generated raw PCM 24000Hz sent with explicit matching sample_rate; known phrase transcribed.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'packages/xai/src/xai-speech-model.ts',
      ],
      async run(c) {
        const speech = await generateSpeech({
          model: c.provider.speech(),
          text: 'The audit number is seven.',
          outputFormat: 'pcm',
          providerOptions: { xai: { sampleRate: 24000 } },
        });
        c.capture(speech);
        c.record({
          audio: `[PCM omitted: ${speech.audio.uint8Array.length} bytes]`,
        });
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: speech.audio.uint8Array,
          providerOptions: { xai: { audioFormat: 'pcm', sampleRate: 24000 } },
        });
        c.capture(r);
        return c.check(
          [c.sent('sample_rate', '24000'), c.sent('audio_format', 'pcm')],
          [/\b(seven|7)\b/i.test(r.text), /\baudit\b/i.test(r.text)],
        );
      },
    },
  },
  'providerOptions.transcription.language': {
    'transcribe-language-option': {
      expected:
        'language en transmitted unchanged; normalization effect not inferred from language echo.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: await fixture('galileo.mp3'),
          providerOptions: { xai: { language: 'en' } },
        });
        c.capture(r);
        return c.check([c.sent('language', 'en')]);
      },
    },
  },
  'providerOptions.transcription.format': {
    'transcribe-inverse-text-normalization': {
      expected:
        'format true with required language preserved; exact normalization requires comparison review.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
        'examples/ai-functions/src/transcribe/xai/string.ts',
      ],
      async run(c) {
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: await fixture('galileo.mp3'),
          providerOptions: { xai: { format: true, language: 'en' } },
        });
        c.capture(r);
        return c.check([c.sent('format', 'true'), c.sent('language', 'en')]);
      },
    },
  },
  'providerOptions.transcription.multichannel': {
    'transcribe-multichannel-option': {
      expected:
        'multichannel with required channels and raw stereo PCM preserved; effect requires channel review.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'packages/xai/src/xai-speech-model.ts',
      ],
      async run(c) {
        const speech = await generateSpeech({
          model: c.provider.speech(),
          text: 'The audit number is seven.',
          outputFormat: 'pcm',
          providerOptions: { xai: { sampleRate: 24000 } },
        });
        c.capture(speech);
        c.record({
          audio: `[PCM omitted: ${speech.audio.uint8Array.length} bytes]`,
        });
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: stereo(speech.audio.uint8Array),
          providerOptions: {
            xai: {
              audioFormat: 'pcm',
              sampleRate: 24000,
              channels: 2,
              multichannel: true,
            },
          },
        });
        c.capture(r);
        return c.check([
          c.sent('multichannel', 'true'),
          c.sent('channels', '2'),
          c.sent('audio_format', 'pcm'),
          c.sent('sample_rate', '24000'),
        ]);
      },
    },
  },
  'providerOptions.transcription.channels': {
    'transcribe-channel-count': {
      expected:
        'channels 2 with multichannel and raw stereo PCM preserved; channel mapping requires review.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'packages/xai/src/xai-speech-model.ts',
      ],
      async run(c) {
        const speech = await generateSpeech({
          model: c.provider.speech(),
          text: 'The audit number is seven.',
          outputFormat: 'pcm',
          providerOptions: { xai: { sampleRate: 24000 } },
        });
        c.capture(speech);
        c.record({
          audio: `[PCM omitted: ${speech.audio.uint8Array.length} bytes]`,
        });
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: stereo(speech.audio.uint8Array),
          providerOptions: {
            xai: {
              audioFormat: 'pcm',
              sampleRate: 24000,
              channels: 2,
              multichannel: true,
            },
          },
        });
        c.capture(r);
        return c.check([
          c.sent('channels', '2'),
          c.sent('multichannel', 'true'),
          c.sent('audio_format', 'pcm'),
          c.sent('sample_rate', '24000'),
        ]);
      },
    },
  },
  'providerOptions.transcription.diarize': {
    'transcribe-diarize-option': {
      expected:
        'diarize true preserved; record speaker labels but single-speaker recording cannot prove diarization accuracy.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: await fixture('galileo.mp3'),
          providerOptions: { xai: { diarize: true } },
        });
        c.capture(r);
        c.record({ text: r.text, words: at(r.providerMetadata, 'xai.words') });
        return c.check([c.sent('diarize', 'true')]);
      },
    },
  },
  'providerOptions.transcription.keyterm': {
    'transcribe-keyterm-bias': {
      expected:
        'Repeated keyterm multipart fields preserved; seeing a biased term alone does not prove bias.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
        'examples/ai-functions/src/transcribe/xai/string.ts',
      ],
      async run(c) {
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: await fixture('galileo.mp3'),
          providerOptions: { xai: { keyterm: ['Galileo', 'Jupiter'] } },
        });
        c.capture(r);
        return c.check([c.sent('keyterm', ['Galileo', 'Jupiter'])]);
      },
    },
  },
  'providerOptions.transcription.fillerWords': {
    'transcribe-filler-words': {
      expected:
        'filler_words true preserved; fixture is not guaranteed to contain fillers.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: await fixture('galileo.mp3'),
          providerOptions: { xai: { fillerWords: true } },
        });
        c.capture(r);
        return c.check([c.sent('filler_words', 'true')]);
      },
    },
  },
  'providerOptions.transcription.vadThreshold': {
    'transcribe-vad-threshold': {
      expected:
        'vad_threshold 0.3 preserved; threshold sensitivity needs controlled silence fixture.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: await fixture('galileo.mp3'),
          providerOptions: { xai: { vadThreshold: 0.3 } },
        });
        c.capture(r);
        return c.check([c.sent('vad_threshold', '0.3')]);
      },
    },
  },
  'providerOptions.transcription.streaming': {
    'stream-interim-and-turn-settings': {
      expected:
        'All four streaming fields preserved in WebSocket query. Detection thresholds need review, not inferred from a final event.',
      sources: [
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo-opus.ogg',
        'examples/ai-functions/src/stream-transcription/xai/opus.ts',
      ],
      async run(c) {
        const r = streamTranscription({
          model: c.provider.transcription(c.model),
          audio: packetStream(await opusPackets()),
          inputAudioFormat: { type: 'audio/opus', rate: 48000 },
          providerOptions: {
            xai: {
              streaming: {
                interimResults: true,
                endpointing: 500,
                smartTurn: 0.5,
                smartTurnTimeout: 1000,
              },
            },
          },
          abortSignal: AbortSignal.timeout(120000),
        });
        let partials = 0;
        let finals = 0;
        for await (const part of r.fullStream) {
          c.event(part);
          if (part.type === 'transcript-partial') partials++;
          if (part.type === 'transcript-final') finals++;
          if (part.type === 'error') throw part.error;
        }
        c.capture({ text: await r.text, warnings: await r.warnings });
        c.record({ text: await r.text, partials, finals });
        return c.check([
          c.sent('query.interim_results', 'true'),
          c.sent('query.endpointing', '500'),
          c.sent('query.smart_turn', '0.5'),
          c.sent('query.smart_turn_timeout', '1000'),
        ]);
      },
    },
  },
  'requestConfig.transcription.model': {
    'transcribe-model-selection': {
      expected:
        'Named model transmitted unchanged; empty default ID omits model. Successful transcript is not proof of default model identity.',
      sources: [
        'packages/xai/src/xai-model-catalog.ts',
        'packages/xai/src/xai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const r = await transcribe({
          model: c.provider.transcription(c.model),
          audio: await fixture('galileo.mp3'),
        });
        c.capture(r);
        return c.check([c.sent('model', c.model || undefined)]);
      },
    },
  },
};
