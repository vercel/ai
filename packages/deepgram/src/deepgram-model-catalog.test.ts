import { describe, expect, it } from 'vitest';
import {
  deepgramProviderOptions,
  getDeepgramTranscriptionModelEntry,
} from './deepgram-model-catalog';

// The entries spread every option in from the provider option definitions,
// so the inferred types do not name each key.
function transcriptionOptions(modelId: string): Record<string, unknown> {
  return getDeepgramTranscriptionModelEntry(modelId).providerOptions
    .transcription;
}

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

  it("describes replace as Deepgram's find and replace", () => {
    expect(deepgramProviderOptions.transcription.replace.description).toBe(
      'Find and replace terms in the transcript, as `find:replacement`.',
    );
  });
});
