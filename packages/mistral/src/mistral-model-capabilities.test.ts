import { describe, expect, it } from 'vitest';
import { mistralModelCapabilities } from './mistral-model-capabilities';

describe('mistralModelCapabilities audit corrections', () => {
  it.each(['labs-leanstral-1-5', 'zai-glm-5-2'])(
    'marks %s as deprecated while preserving historical metadata',
    modelId => {
      const model = mistralModelCapabilities(modelId);
      expect(model?.availability.status).toBe('deprecated');
      expect(model?.endpoints.chat).toBeDefined();
    },
  );

  it('distinguishes Chat tools from the failing Conversations tool path', () => {
    const model = mistralModelCapabilities('magistral-medium-latest');
    expect(model?.availability.status).toBe('active');
    expect(model?.endpoints.chat?.capabilities.tools).toEqual({
      usage: true,
      streaming: true,
    });
    expect(model?.endpoints).toMatchObject({
      conversation: {
        capabilities: {
          tools: { usage: false, streaming: false },
          inputs: { audio: false },
        },
      },
    });
    expect(model?.endpoints.chat?.capabilities.inputs.audio).toBe(false);
    expect(model?.endpoints.chat?.capabilities.sampling.temperature).toEqual({
      condition: expect.stringContaining('not independently verified'),
    });
  });

  it.each(['magistral-small-latest', 'mistral-small-latest'])(
    'records inconclusive visual recognition for %s',
    modelId => {
      expect(
        mistralModelCapabilities(modelId)?.endpoints.chat?.capabilities.inputs
          .image,
      ).toEqual({
        condition: expect.stringContaining(
          'visual recognition was not verified',
        ),
      });
    },
  );

  it.each(['voxtral-mini-transcribe-3-0', 'voxtral-small-transcribe-3-0'])(
    'declares segment timestamps only for %s',
    modelId => {
      const transcription =
        mistralModelCapabilities(modelId)?.endpoints.transcription;
      expect(transcription?.capabilities.timestampGranularities).toEqual([
        'segment',
      ]);
      expect(
        transcription?.providerOptions?.timestampGranularities.support,
      ).toEqual({
        condition: 'Supported granularities: segment.',
      });
    },
  );

  it('retains legacy word timestamps and records the context bias restriction', () => {
    const transcription = mistralModelCapabilities('voxtral-mini-latest')
      ?.endpoints.transcription;
    expect(transcription?.capabilities.timestampGranularities).toEqual([
      'segment',
      'word',
    ]);
    expect(transcription?.providerOptions?.contextBias.support).toEqual({
      condition: 'Context bias entries must not contain commas or whitespace.',
    });
    expect(transcription?.capabilities.languageWithTimestamps).toBe(false);
  });

  it('distinguishes legacy speech options and the current reference audio limit', () => {
    const legacy = mistralModelCapabilities('voxtral-mini-tts-2603')?.endpoints
      .speech;
    const current = mistralModelCapabilities('voxtral-mini-tts-3-0')?.endpoints
      .speech;
    expect(legacy?.providerOptions?.expressiveness.support).toBe(false);
    expect(legacy?.providerOptions?.phonemeHints.support).toBe(false);
    expect(legacy?.capabilities.referenceAudio).toBe(true);
    expect(current?.providerOptions?.expressiveness.support).toBe(true);
    expect(current?.providerOptions?.refAudio.support).toEqual({
      condition: 'Reference audio must be at most 30 seconds long.',
    });
  });

  it.each(['custom-model', 'constructor', '__proto__'])(
    'does not invent audited availability for %s',
    modelId => expect(mistralModelCapabilities(modelId)).toBeUndefined(),
  );
});
