import { NoSuchModelError } from '@ai-sdk/provider';
import { describe, expect, it, vi } from 'vitest';
import { inworldModelCapabilities } from './inworld-model-capabilities';
import { createInworld } from './inworld-provider';
import { InworldSpeechModel } from './inworld-speech-model';
import { InworldTranscriptionModel } from './inworld-transcription-model';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

describe('createInworld', () => {
  it('should create speech models', () => {
    const provider = createInworld({ apiKey: 'dGVzdC1rZXk=' });

    expect(provider.speech('inworld-tts-2')).toBeInstanceOf(InworldSpeechModel);
    expect(provider.speechModel('inworld-tts-2-flash')).toBeInstanceOf(
      InworldSpeechModel,
    );
    expect(provider('inworld-tts-2').speech).toBeInstanceOf(InworldSpeechModel);
  });

  it('should create transcription models', () => {
    const provider = createInworld({ apiKey: 'dGVzdC1rZXk=' });

    expect(provider.transcription()).toBeInstanceOf(InworldTranscriptionModel);
    expect(provider.transcriptionModel('inworld/inworld-stt-1')).toBeInstanceOf(
      InworldTranscriptionModel,
    );
  });

  it('should default the transcription model id to `inworld/inworld-stt-1`', () => {
    const provider = createInworld({ apiKey: 'dGVzdC1rZXk=' });

    expect(provider.transcription().modelId).toBe('inworld/inworld-stt-1');
  });

  it('should expose the speech model id and provider', () => {
    const provider = createInworld({ apiKey: 'dGVzdC1rZXk=' });
    const model = provider.speech('inworld-tts-2');

    expect(model.modelId).toBe('inworld-tts-2');
    expect(model.provider).toBe('inworld.speech');
    expect(model.specificationVersion).toBe('v4');
  });

  it('should expose the transcription model provider', () => {
    const provider = createInworld({ apiKey: 'dGVzdC1rZXk=' });
    const model = provider.transcription();

    expect(model.provider).toBe('inworld.transcription');
    expect(model.specificationVersion).toBe('v4');
  });

  it('should throw for unsupported model types', () => {
    const provider = createInworld({ apiKey: 'dGVzdC1rZXk=' });

    expect(() => provider.languageModel('inworld-tts-2')).toThrow(
      NoSuchModelError,
    );
    expect(() => provider.embeddingModel('inworld-tts-2')).toThrow(
      NoSuchModelError,
    );
    expect(() => provider.imageModel('inworld-tts-2')).toThrow(
      NoSuchModelError,
    );
  });

  it('should report specification version v4', () => {
    expect(createInworld({ apiKey: 'dGVzdC1rZXk=' }).specificationVersion).toBe(
      'v4',
    );
  });
});

describe('inworldModelCapabilities', () => {
  it('should expose per-model speech capabilities', () => {
    const tts2 = inworldModelCapabilities('inworld-tts-2');
    const flash = inworldModelCapabilities('inworld-tts-2-flash');

    expect(tts2?.endpoints.speech?.capabilities).toMatchObject({
      instructions: false,
      deliveryMode: true,
      temperature: false,
      steering: true,
      reasoning: true,
      customPronunciation: true,
    });
    expect(flash?.endpoints.speech?.capabilities).toMatchObject({
      instructions: false,
      deliveryMode: false,
      temperature: true,
      steering: false,
      reasoning: false,
      customPronunciation: false,
    });
  });

  it('should expose transcription capabilities', () => {
    const stt = inworldModelCapabilities('inworld/inworld-stt-1');

    expect(stt?.endpoints.transcription?.capabilities).toMatchObject({
      transcription: true,
      streaming: false,
      language: false,
    });
  });
});
