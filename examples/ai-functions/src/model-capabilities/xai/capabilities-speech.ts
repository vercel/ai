import { generateSpeech } from 'ai';
import { at, type Mapping } from './observations';

function audioInfo(data: Uint8Array) {
  const header = Buffer.from(data.subarray(0, 12));
  const wav =
    header.toString('ascii', 0, 4) === 'RIFF' &&
    header.toString('ascii', 8, 12) === 'WAVE';
  const mp3 =
    header.toString('ascii', 0, 3) === 'ID3' ||
    (header[0] === 255 && (header[1] & 224) === 224);
  return {
    bytes: data.length,
    container: wav ? 'wav' : mp3 ? 'mp3' : 'raw-or-unknown',
  };
}

export const speechMapping: Mapping = {
  'capabilities.speech.instructions': {
    'speech-instructions': {
      expected:
        'Instructions reach provider unchanged. Current adapter warns and omits them.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          instructions: 'Speak slowly.',
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('instructions', 'Speak slowly.')]);
      },
    },
  },
  'capabilities.speech.language': {
    'speech-english': {
      expected:
        'language en reaches provider; spoken-language verification requires listening.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          language: 'en',
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('language', 'en')]);
      },
    },
  },
  'capabilities.speech.speed': {
    'speech-speed': {
      expected:
        'speed 0.8 reaches provider; duration alone does not establish speed control.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          speed: 0.8,
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('speed', 0.8)]);
      },
    },
  },
  'capabilities.speech.outputFormats': {
    'speech-mp3': {
      expected:
        'codec mp3 reaches provider; actual MP3 header and nonempty audio.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          outputFormat: 'mp3',
        });
        c.capture(r);
        const info = audioInfo(r.audio.uint8Array);
        c.record(info);
        return c.check(
          [c.sent('output_format.codec', 'mp3')],
          [info.container === 'mp3', info.bytes > 12],
        );
      },
    },
    'speech-wav': {
      expected:
        'codec wav reaches provider; RIFF/WAVE header and nonempty audio.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          outputFormat: 'wav',
        });
        c.capture(r);
        const info = audioInfo(r.audio.uint8Array);
        c.record(info);
        return c.check(
          [c.sent('output_format.codec', 'wav')],
          [info.container === 'wav', info.bytes > 44],
        );
      },
    },
    'speech-pcm': {
      expected:
        'codec pcm accepted; raw PCM encoding needs external audio review.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          outputFormat: 'pcm',
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('output_format.codec', 'pcm')]);
      },
    },
    'speech-mulaw': {
      expected:
        'codec mulaw accepted; raw companding encoding needs external audio review.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          outputFormat: 'mulaw',
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('output_format.codec', 'mulaw')]);
      },
    },
    'speech-alaw': {
      expected:
        'codec alaw accepted; raw companding encoding needs external audio review.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          outputFormat: 'alaw',
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('output_format.codec', 'alaw')]);
      },
    },
  },
  'providerOptions.speech.sampleRate': {
    'speech-sample-rate': {
      expected:
        'output_format.sample_rate 24000 preserved; acoustic sample rate requires decode review.',
      sources: [
        'packages/xai/src/xai-speech-model-options.ts',
        'packages/xai/src/xai-speech-model.ts',
      ],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          providerOptions: { xai: { sampleRate: 24000 } },
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('output_format.sample_rate', 24000)]);
      },
    },
  },
  'providerOptions.speech.bitRate': {
    'speech-mp3-bit-rate': {
      expected:
        'bit_rate 128000 preserved for MP3; encoded bitrate requires decoder review.',
      sources: [
        'packages/xai/src/xai-speech-model.ts',
        'packages/xai/src/xai-speech-model-options.ts',
      ],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          outputFormat: 'mp3',
          providerOptions: { xai: { bitRate: 128000 } },
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([
          c.sent('output_format.codec', 'mp3'),
          c.sent('output_format.bit_rate', 128000),
        ]);
      },
    },
    'speech-wav-bit-rate-negative': {
      expected:
        'Non-MP3 bitRate is tested separately; SDK warning/drop is interference, not provider unsupported.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          outputFormat: 'wav',
          providerOptions: { xai: { bitRate: 128000 } },
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([
          c.sent('output_format.codec', 'wav'),
          c.sent('output_format.bit_rate', 128000),
        ]);
      },
    },
  },
  'providerOptions.speech.optimizeStreamingLatency': {
    'speech-latency-optimization': {
      expected:
        'optimize_streaming_latency 1 preserved; latency effect not inferred.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          providerOptions: { xai: { optimizeStreamingLatency: 1 } },
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('optimize_streaming_latency', 1)]);
      },
    },
  },
  'providerOptions.speech.textNormalization': {
    'speech-text-normalization': {
      expected:
        'text_normalization true preserved; spoken normalization requires listening.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'The bill is $12.50.',
          providerOptions: { xai: { textNormalization: true } },
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('text_normalization', true)]);
      },
    },
  },
  'providerOptions.speech.withTimestamps': {
    'speech-character-timestamps': {
      expected:
        'with_timestamps true and nonempty aligned graphChars/graphTimes with positive duration.',
      sources: [
        'packages/xai/src/xai-speech-model.ts',
        'examples/ai-functions/src/generate-speech/xai/timestamps.ts',
      ],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
          providerOptions: { xai: { withTimestamps: true } },
        });
        c.capture(r);
        const chars = at(r.providerMetadata, 'xai.audioTimestamps.graphChars');
        const times = at(r.providerMetadata, 'xai.audioTimestamps.graphTimes');
        const duration = at(r.providerMetadata, 'xai.duration');
        c.record({
          audio: audioInfo(r.audio.uint8Array),
          chars,
          times,
          duration,
        });
        return c.check(
          [c.sent('with_timestamps', true)],
          [
            Array.isArray(chars) && chars.length > 0,
            Array.isArray(chars) &&
              chars
                .join('')
                .toLowerCase()
                .replace(/[^a-z]/g, '') === 'helloworld',
            Array.isArray(times) &&
              Array.isArray(chars) &&
              times.length === chars.length &&
              times.every(
                t =>
                  Array.isArray(t) &&
                  typeof t[0] === 'number' &&
                  typeof t[1] === 'number' &&
                  t[0] >= 0 &&
                  t[1] >= t[0],
              ),
            typeof duration === 'number' && duration > 0,
          ],
        );
      },
    },
  },
  'providerOptions.speech.replace': {
    'speech-pronunciation-replacement': {
      expected: 'replace map preserved; pronunciation requires listening.',
      sources: ['packages/xai/src/xai-speech-model.ts'],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Welcome to Acme Mobile.',
          providerOptions: {
            xai: { replace: { 'Acme Mobile': 'Acme Mobull' } },
          },
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('replace', { 'Acme Mobile': 'Acme Mobull' })]);
      },
    },
  },
  'requestConfig.speech.voice': {
    'speech-default-voice': {
      expected:
        'SDK default voice eve reaches voice_id; identity requires listening.',
      sources: [
        'packages/xai/src/xai-model-catalog.ts',
        'packages/xai/src/xai-speech-model.ts',
      ],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('voice_id', 'eve')]);
      },
    },
  },
  'requestConfig.speech.language': {
    'speech-default-language': {
      expected:
        'SDK default language auto reaches provider; auto-detection effect requires listening.',
      sources: [
        'packages/xai/src/xai-model-catalog.ts',
        'packages/xai/src/xai-speech-model.ts',
      ],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
        });
        c.capture(r);
        c.record(audioInfo(r.audio.uint8Array));
        return c.check([c.sent('language', 'auto')]);
      },
    },
  },
  'requestConfig.speech.outputFormat': {
    'speech-default-output-format': {
      expected:
        'SDK default codec mp3 reaches provider and actual audio has MP3 header.',
      sources: [
        'packages/xai/src/xai-model-catalog.ts',
        'packages/xai/src/xai-speech-model.ts',
      ],
      async run(c) {
        const r = await generateSpeech({
          model: c.provider.speech(),
          text: 'Hello world.',
        });
        c.capture(r);
        const info = audioInfo(r.audio.uint8Array);
        c.record(info);
        return c.check(
          [c.sent('output_format.codec', 'mp3')],
          [info.container === 'mp3', info.bytes > 12],
        );
      },
    },
  },
};
