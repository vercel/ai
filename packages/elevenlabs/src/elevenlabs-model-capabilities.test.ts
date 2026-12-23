import { describe, expect, it } from 'vitest';
import { elevenLabsModelCapabilities } from './elevenlabs-model-capabilities';
import { getElevenLabsTranscriptionModelEntry } from './elevenlabs-model-catalog';

describe('elevenLabsModelCapabilities', () => {
  it('should report Scribe v3 Live as a streaming model with turn prediction', () => {
    expect(
      elevenLabsModelCapabilities('scribe_v3_live')?.endpoints.transcription
        ?.capabilities,
    ).toMatchObject({
      transcription: false,
      streaming: true,
      timestamps: true,
      languageDetection: true,
      turnPrediction: true,
    });
  });

  it('should report Scribe v3 as a batch model', () => {
    expect(
      elevenLabsModelCapabilities('scribe_v3')?.endpoints.transcription
        ?.capabilities,
    ).toMatchObject({
      transcription: true,
      streaming: false,
      turnPrediction: false,
    });
  });

  it('should report no turn prediction for Scribe v2 Realtime', () => {
    expect(
      elevenLabsModelCapabilities('scribe_v2_realtime')?.endpoints.transcription
        ?.capabilities,
    ).toMatchObject({ streaming: true, turnPrediction: false });
  });
});

describe('getElevenLabsTranscriptionModelEntry', () => {
  it('should keep unlisted model ids on the batch endpoint', () => {
    expect(
      getElevenLabsTranscriptionModelEntry('scribe_v9').capabilities
        .transcription,
    ).toMatchObject({
      transcription: true,
      streaming: false,
      turnPrediction: false,
    });
  });
});
