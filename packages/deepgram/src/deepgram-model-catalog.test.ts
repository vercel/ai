import { describe, expect, it } from 'vitest';
import {
  deepgramProviderOptions,
  deepgramSpeechModelIds,
  deepgramTranscriptionModelIds,
  getDeepgramSpeechModelEntry,
  getDeepgramTranscriptionModelEntry,
} from './deepgram-model-catalog';

// The entries spread every option in from the provider option definitions,
// so the inferred types do not name each key.
function transcriptionOptions(modelId: string): Record<string, unknown> {
  return getDeepgramTranscriptionModelEntry(modelId).providerOptions
    .transcription;
}

describe('getDeepgramSpeechModelEntry', () => {
  it('declares every listed ID as a voice family with a default voice', () => {
    expect(
      deepgramSpeechModelIds.map(
        id => getDeepgramSpeechModelEntry(id).requestConfig.speech,
      ),
    ).toEqual([
      { voiceFamily: { name: 'aura', defaultVoice: 'asteria' }, flux: false },
      { voiceFamily: { name: 'aura-2', defaultVoice: 'thalia' }, flux: false },
      { voiceFamily: { name: 'flux', defaultVoice: 'alexis' }, flux: true },
    ]);
  });

  it.each([
    ['aura-2-thalia-en', false],
    ['flux-haley-en', true],
    ['fluxx', false],
    ['constructor', false],
  ])('declares no voice family for %s, which is not listed', (id, flux) => {
    const entry = getDeepgramSpeechModelEntry(id);
    expect(entry.requestConfig.speech).toEqual({
      voiceFamily: undefined,
      flux,
    });
    expect(entry.providerOptions.speech).toMatchObject({ tag: 'unknown' });
  });
});

describe('getDeepgramTranscriptionModelEntry', () => {
  it.each(['flux-general-en', 'flux-general-multi'])(
    'lists mipOptOut as supported on %s, which sends it on /v2/listen',
    modelId => {
      expect(transcriptionOptions(modelId).mipOptOut).toBe(true);
    },
  );

  it('lists mipOptOut as supported on nova-3', () => {
    expect(transcriptionOptions('nova-3').mipOptOut).toBe(true);
  });

  it('lists detectEntities as supported on nova-3, batch and streaming', () => {
    expect(transcriptionOptions('nova-3').detectEntities).toBe(true);
  });

  it.each(['nova-2', 'nova-3-medical', 'enhanced', 'enhanced-meeting'])(
    'lists detectEntities as supported on %s, batch and streaming',
    modelId => {
      expect(transcriptionOptions(modelId).detectEntities).toBe(true);
    },
  );

  // Deepgram does not run entity detection on streaming Base models.
  it.each([
    'base',
    'base-general',
    'base-meeting',
    'base-phonecall',
    'base-finance',
    'base-conversationalai',
    'base-voicemail',
    'base-video',
  ])('lists detectEntities as batch only on %s', modelId => {
    expect(transcriptionOptions(modelId).detectEntities).toEqual({
      condition: 'Batch transcription only.',
    });
  });

  it.each(['flux-general-en', 'flux-general-multi'])(
    'lists detectEntities as unsupported on %s',
    modelId => {
      expect(transcriptionOptions(modelId).detectEntities).toBe(false);
    },
  );

  it.each(['nova-3', 'flux-general-en', 'flux-general-multi'])(
    'lists redactUsage and keyterm as supported on %s',
    modelId => {
      expect(transcriptionOptions(modelId).redactUsage).toBe(true);
      expect(transcriptionOptions(modelId).keyterm).toBe(true);
    },
  );

  it.each(['nova-3', 'nova-3-general', 'nova-3-medical'])(
    'lists keyterm as supported on the Nova-3 model %s',
    modelId => {
      expect(transcriptionOptions(modelId).keyterm).toBe(true);
    },
  );

  // Deepgram offers keyterm prompting on Nova-3 models and Flux only.
  it.each(
    deepgramTranscriptionModelIds.filter(
      id => !id.startsWith('nova-3') && !id.startsWith('flux'),
    ),
  )('lists keyterm as unsupported on %s', modelId => {
    expect(transcriptionOptions(modelId).keyterm).toBe(false);
  });

  it('names every known transcription model as Nova-3, Flux or unsupported for keyterm', () => {
    expect(
      deepgramTranscriptionModelIds.filter(id => id.startsWith('nova-3')),
    ).toEqual(['nova-3', 'nova-3-general', 'nova-3-medical']);
    expect(
      deepgramTranscriptionModelIds.filter(id => id.startsWith('flux')),
    ).toEqual(['flux-general-en', 'flux-general-multi']);
  });

  it('leaves keyterm unknown on a model ID the catalog does not list', () => {
    expect(transcriptionOptions('nova-4-preview').keyterm).toBe('unknown');
  });

  it("describes replace as Deepgram's find and replace", () => {
    expect(deepgramProviderOptions.transcription.replace.description).toBe(
      'Find and replace terms in the transcript, as `find:replacement`.',
    );
  });
});
