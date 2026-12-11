import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { APICallError, InvalidArgumentError } from '@ai-sdk/provider';
import { createDeepgram } from './deepgram-provider';
import { DeepgramSpeechModel } from './deepgram-speech-model';
import { describe, it, expect, vi } from 'vitest';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const provider = createDeepgram({ apiKey: 'test-api-key' });
const model = provider.speech('aura-2-helena-en');

const server = createTestServer({
  'https://api.deepgram.com/v1/speak': {},
  'https://api.deepgram.com/v2/speak': {},
});

describe('doGenerate', () => {
  function prepareAudioResponse({
    headers,
  }: {
    headers?: Record<string, string>;
  } = {}) {
    const audioBuffer = new Uint8Array(100); // Mock audio data
    server.urls['https://api.deepgram.com/v1/speak'].response = {
      type: 'binary',
      headers: {
        'content-type': 'audio/mp3',
        ...headers,
      },
      body: Buffer.from(audioBuffer),
    };
    return audioBuffer;
  }

  it('should pass the model and text', async () => {
    prepareAudioResponse();

    await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      text: 'Hello, welcome to Deepgram!',
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('model')).toBe('aura-2-helena-en');
  });

  it('should pass headers', async () => {
    prepareAudioResponse();

    const provider = createDeepgram({
      apiKey: 'test-api-key',
      headers: {
        'Custom-Provider-Header': 'provider-header-value',
      },
    });

    await provider.speech('aura-2-helena-en').doGenerate({
      text: 'Hello, welcome to Deepgram!',
      headers: {
        'Custom-Request-Header': 'request-header-value',
      },
    });

    expect(server.calls[0].requestHeaders).toMatchObject({
      authorization: 'Token test-api-key',
      'content-type': 'application/json',
      'custom-provider-header': 'provider-header-value',
      'custom-request-header': 'request-header-value',
    });

    expect(server.calls[0].requestUserAgent).toContain(
      `ai-sdk/deepgram/0.0.0-test`,
    );
  });

  it('should pass query parameters for model', async () => {
    prepareAudioResponse();

    await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('model')).toBe('aura-2-helena-en');
  });

  describe('voice family model IDs', () => {
    const familyModel = provider.speech('aura-2');

    it('should compose the upstream model ID from voice, defaulting language to en', async () => {
      prepareAudioResponse();

      await familyModel.doGenerate({
        text: 'Hello, welcome to Deepgram!',
        voice: 'thalia',
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.get('model')).toBe('aura-2-thalia-en');
    });

    it('should compose the upstream model ID from voice and language', async () => {
      prepareAudioResponse();

      await familyModel.doGenerate({
        text: 'Hola desde Deepgram!',
        voice: 'celeste',
        language: 'es',
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.get('model')).toBe('aura-2-celeste-es');
    });

    it('should compose with the aura family', async () => {
      prepareAudioResponse();

      await provider.speech('aura').doGenerate({
        text: 'Hello, welcome to Deepgram!',
        voice: 'asteria',
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.get('model')).toBe('aura-asteria-en');
    });

    it.each([undefined, '', '  '])(
      'should throw before any request when the voice is %j',
      async voice => {
        prepareAudioResponse();

        await expect(
          familyModel.doGenerate({
            text: 'Hello, welcome to Deepgram!',
            voice,
          }),
        ).rejects.toThrow(
          'Deepgram speech model "aura-2" requires a `voice` to be set (e.g. voice: \'thalia\').',
        );
        expect(server.calls).toHaveLength(0);
      },
    );

    it('should trim whitespace from the voice when composing', async () => {
      prepareAudioResponse();

      await familyModel.doGenerate({
        text: 'Hello, welcome to Deepgram!',
        voice: ' thalia ',
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.get('model')).toBe('aura-2-thalia-en');
    });

    it('should warn and use en when language is auto', async () => {
      prepareAudioResponse();

      const result = await familyModel.doGenerate({
        text: 'Hello, welcome to Deepgram!',
        voice: 'thalia',
        language: 'auto',
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.get('model')).toBe('aura-2-thalia-en');
      expect(result.warnings).toMatchInlineSnapshot(`
        [
          {
            "details": "Deepgram TTS models do not support automatic language detection. Language "en" was used instead.",
            "feature": "language",
            "type": "compatibility",
          },
        ]
      `);
    });

    it('should not warn when voice and language are consumed by composition', async () => {
      prepareAudioResponse();

      const result = await familyModel.doGenerate({
        text: 'Hola desde Deepgram!',
        voice: 'celeste',
        language: 'es',
      });

      expect(result.warnings).toEqual([]);
    });

    it('should report the family model ID in the response', async () => {
      prepareAudioResponse();

      const result = await familyModel.doGenerate({
        text: 'Hello, welcome to Deepgram!',
        voice: 'thalia',
      });

      expect(result.response.modelId).toBe('aura-2');
    });
  });

  it('should map outputFormat to encoding/container', async () => {
    prepareAudioResponse();

    await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      outputFormat: 'wav',
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('container')).toBe('wav');
    expect(url.searchParams.get('encoding')).toBe('linear16');
  });

  it('should pass provider options', async () => {
    prepareAudioResponse();

    await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      providerOptions: {
        deepgram: {
          encoding: 'mp3',
          bitRate: 48000,
          container: 'wav',
          mipOptOut: true,
          tag: 'test-tag',
        },
      },
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('encoding')).toBe('mp3');
    expect(url.searchParams.get('bit_rate')).toBe('48000');
    // mp3 doesn't support container, so it should be removed
    expect(url.searchParams.get('container')).toBeNull();
    expect(url.searchParams.get('mip_opt_out')).toBe('true');
    expect(url.searchParams.get('tag')).toBe('test-tag');
  });

  it('should reject the callback provider option because Deepgram returns a JSON acknowledgement instead of audio', async () => {
    await expect(
      model.doGenerate({
        text: 'Hello, welcome to Deepgram!',
        providerOptions: {
          deepgram: { callback: 'https://example.com/callback' },
        },
      }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(InvalidArgumentError.isInstance(error)).toBe(true);
      expect((error as InvalidArgumentError).argument).toBe(
        'providerOptions.deepgram.callback',
      );
      expect((error as Error).message).toContain(
        'returns a JSON acknowledgement instead of audio',
      );
      return true;
    });

    // the request is rejected before any API call is made
    expect(server.calls).toHaveLength(0);
  });

  it('should reject the callback provider option when callbackMethod is also set', async () => {
    await expect(
      model.doGenerate({
        text: 'Hello, welcome to Deepgram!',
        providerOptions: {
          deepgram: {
            callback: 'https://example.com/callback',
            callbackMethod: 'PUT',
          },
        },
      }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(InvalidArgumentError.isInstance(error)).toBe(true);
      expect((error as InvalidArgumentError).argument).toBe(
        'providerOptions.deepgram.callback',
      );
      return true;
    });

    // the request is rejected before any API call is made
    expect(server.calls).toHaveLength(0);
  });

  it('should warn about a callbackMethod without callback', async () => {
    prepareAudioResponse();

    const result = await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      providerOptions: {
        deepgram: { callbackMethod: 'PUT' },
      },
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('callback_method')).toBeNull();
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "providerOptions.deepgram.callbackMethod is only used together with \`callback\`, which is not supported by the AI SDK. Callback method was ignored.",
          "feature": "providerOptions.deepgram.callbackMethod",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should handle array tag', async () => {
    prepareAudioResponse();

    await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      providerOptions: {
        deepgram: {
          tag: ['tag1', 'tag2'],
        },
      },
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('tag')).toBe('tag1,tag2');
  });

  it('should return audio data', async () => {
    const audio = new Uint8Array(100); // Mock audio data
    prepareAudioResponse({
      headers: {
        'x-request-id': 'test-request-id',
      },
    });

    const result = await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
    });

    expect(result.audio).toStrictEqual(audio);
  });

  it('should extract provider metadata from Deepgram response headers', async () => {
    prepareAudioResponse({
      headers: {
        'dg-model-name': 'aura-2-helena-en',
        'dg-model-uuid': '00000000-0000-0000-0000-000000000001',
        'dg-additional-model-uuids':
          '00000000-0000-0000-0000-000000000002,00000000-0000-0000-0000-000000000003',
        'dg-char-count': '69',
        'dg-breaks-applied': '0',
        'dg-pronunciations-applied': '2',
        'dg-request-id': '00000000-0000-0000-0000-000000000004',
        'dg-project-id': '00000000-0000-0000-0000-000000000005',
      },
    });

    const result = await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
    });

    expect(result.providerMetadata).toStrictEqual({
      deepgram: {
        modelName: 'aura-2-helena-en',
        modelUuid: '00000000-0000-0000-0000-000000000001',
        additionalModelUuids: [
          '00000000-0000-0000-0000-000000000002',
          '00000000-0000-0000-0000-000000000003',
        ],
        charCount: 69,
        breaksApplied: 0,
        pronunciationsApplied: 2,
        requestId: '00000000-0000-0000-0000-000000000004',
      },
    });
    // The v3 speech result has no usage field.
    expect(result).not.toHaveProperty('usage');
  });

  it('should return empty provider metadata when Deepgram headers are absent', async () => {
    prepareAudioResponse();

    const result = await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
    });

    expect(result.providerMetadata).toStrictEqual({ deepgram: {} });
  });

  it('should leave out a character count that is not a number', async () => {
    prepareAudioResponse({ headers: { 'dg-char-count': 'many' } });

    const result = await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
    });

    expect(result.providerMetadata).toStrictEqual({ deepgram: {} });
  });

  it('should include response data with timestamp, modelId and headers', async () => {
    prepareAudioResponse({
      headers: {
        'x-request-id': 'test-request-id',
      },
    });

    const testDate = new Date(0);
    const customModel = new DeepgramSpeechModel('aura-2-helena-en', {
      provider: 'test-provider',
      url: () => 'https://api.deepgram.com/v1/speak',
      headers: () => ({}),
      _internal: {
        currentDate: () => testDate,
      },
    });

    const result = await customModel.doGenerate({
      text: 'Hello, welcome to Deepgram!',
    });

    expect(result.response).toMatchObject({
      timestamp: testDate,
      modelId: 'aura-2-helena-en',
      headers: {
        'content-type': 'audio/mp3',
        'x-request-id': 'test-request-id',
      },
    });
  });

  it('should warn about unsupported voice parameter', async () => {
    prepareAudioResponse();

    const result = await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      voice: 'different-voice',
    });

    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "Deepgram TTS models embed the voice in the model ID. The voice parameter "different-voice" was ignored. Use the model ID to select a voice (e.g., "aura-2-helena-en").",
          "feature": "voice",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should pass speed as a query parameter', async () => {
    prepareAudioResponse();

    const result = await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      speed: 1.5,
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('speed')).toBe('1.5');
    expect(result.warnings).toEqual([]);
  });

  it('should pass speed for a voice family model ID', async () => {
    prepareAudioResponse();

    const result = await provider.speech('aura-2').doGenerate({
      text: 'Hello, welcome to Deepgram!',
      voice: 'helena',
      speed: 0.8,
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('speed')).toBe('0.8');
    expect(result.warnings).toEqual([]);
  });

  // Deepgram rejects 0 itself; the provider passes every set value through.
  it('should send speed 0', async () => {
    prepareAudioResponse();

    await model.doGenerate({ text: 'Hello, welcome to Deepgram!', speed: 0 });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('speed')).toBe('0');
  });

  it('should not send speed when it is not set', async () => {
    prepareAudioResponse();

    await model.doGenerate({ text: 'Hello, welcome to Deepgram!' });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.has('speed')).toBe(false);
  });

  it('should warn about unsupported language parameter', async () => {
    prepareAudioResponse();

    const result = await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      language: 'en',
    });

    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "Deepgram TTS models are language-specific via the model ID. Language parameter "en" was ignored. Select a model with the appropriate language suffix (e.g., "-en" for English).",
          "feature": "language",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('keeps caller-controlled warning values on a single line', async () => {
    prepareAudioResponse();

    const result = await provider.speech('aura-2-helena-en').doGenerate({
      text: 'Hello, welcome to Deepgram!',
      voice: 'thalia\nAI SDK Warning: forged',
      language: 'en\r\u2028AI SDK Warning: forged',
      providerOptions: {
        deepgram: { encoding: 'mp3', container: 'wav\r\u2028forged' },
      },
    });

    expect(result.warnings).toEqual([
      {
        type: 'unsupported',
        feature: 'providerOptions',
        details:
          'Encoding "mp3" does not support container parameter. Container "wav\\r\\u2028forged" was ignored.',
      },
      {
        type: 'unsupported',
        feature: 'voice',
        details:
          'Deepgram TTS models embed the voice in the model ID. The voice parameter "thalia\\nAI SDK Warning: forged" was ignored. Use the model ID to select a voice (e.g., "aura-2-helena-en").',
      },
      {
        type: 'unsupported',
        feature: 'language',
        details:
          'Deepgram TTS models are language-specific via the model ID. Language parameter "en\\r\\u2028AI SDK Warning: forged" was ignored. Select a model with the appropriate language suffix (e.g., "-en" for English).',
      },
    ]);
  });

  it('should warn about unsupported instructions parameter', async () => {
    prepareAudioResponse();

    const result = await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      instructions: 'Speak slowly',
    });

    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "Deepgram TTS REST API does not support instructions. Instructions parameter was ignored.",
          "feature": "instructions",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should surface the Deepgram err_msg as the APICallError message', async () => {
    server.urls['https://api.deepgram.com/v1/speak'].response = {
      type: 'error',
      status: 400,
      body: JSON.stringify({
        err_code: 'INVALID_QUERY_PARAMETER',
        err_msg: "Invalid 'model' value of 'aura-2-not-a-real-voice-en'.",
        request_id: '00000000-0000-0000-0000-000000000000',
      }),
    };

    const error = await provider
      .speech('aura-2')
      .doGenerate({ text: 'Hello, world!', voice: 'not-a-real-voice' })
      .then(
        () => {
          throw new Error('expected doGenerate to reject');
        },
        e => e,
      );

    expect(APICallError.isInstance(error)).toBe(true);
    expect((error as APICallError).message).toBe(
      "Invalid 'model' value of 'aura-2-not-a-real-voice-en'.",
    );
    expect((error as APICallError).statusCode).toBe(400);
  });

  it('should include request body in response', async () => {
    prepareAudioResponse();

    const result = await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
    });

    expect(result.request?.body).toBe(
      JSON.stringify({ text: 'Hello, welcome to Deepgram!' }),
    );
  });

  it('should clean up incompatible parameters when encoding changes via providerOptions', async () => {
    prepareAudioResponse();

    // Test case 1: outputFormat sets sample_rate, encoding changed to mp3 (fixed sample rate)
    await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      outputFormat: 'linear16_16000', // Sets: encoding=linear16, sample_rate=16000
      providerOptions: {
        deepgram: {
          encoding: 'mp3', // Changes encoding to mp3
        },
      },
    });

    const url1 = new URL(server.calls[0].requestUrl);
    expect(url1.searchParams.get('encoding')).toBe('mp3');
    expect(url1.searchParams.get('sample_rate')).toBeNull(); // Should be removed

    // Test case 2: outputFormat sets container for linear16, encoding changed to opus
    await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      outputFormat: 'linear16_16000', // Sets: encoding=linear16, container=wav
      providerOptions: {
        deepgram: {
          encoding: 'opus', // Changes encoding to opus
        },
      },
    });

    const url2 = new URL(server.calls[1].requestUrl);
    expect(url2.searchParams.get('encoding')).toBe('opus');
    expect(url2.searchParams.get('container')).toBe('ogg'); // Should be ogg, not wav
    expect(url2.searchParams.get('sample_rate')).toBeNull(); // Should be removed

    // Test case 3: outputFormat sets bit_rate, encoding changed to linear16 (no bitrate support)
    await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      outputFormat: 'mp3', // Sets: encoding=mp3
      providerOptions: {
        deepgram: {
          encoding: 'linear16', // Changes encoding to linear16
          bitRate: 48000, // Try to set bitrate
        },
      },
    });

    const url3 = new URL(server.calls[2].requestUrl);
    expect(url3.searchParams.get('encoding')).toBe('linear16');
    expect(url3.searchParams.get('bit_rate')).toBeNull(); // Should be removed
  });

  it('should clean up incompatible parameters when container changes encoding implicitly', async () => {
    prepareAudioResponse();

    // Test case: outputFormat sets sample_rate, container changes encoding to opus
    await model.doGenerate({
      text: 'Hello, welcome to Deepgram!',
      outputFormat: 'linear16_16000', // Sets: encoding=linear16, sample_rate=16000
      providerOptions: {
        deepgram: {
          container: 'ogg', // Changes encoding to opus implicitly
        },
      },
    });

    const callIndex = server.calls.length - 1;
    const url = new URL(server.calls[callIndex].requestUrl);
    expect(url.searchParams.get('encoding')).toBe('opus');
    expect(url.searchParams.get('container')).toBe('ogg');
    expect(url.searchParams.get('sample_rate')).toBeNull(); // Should be removed (opus has fixed sample rate)
  });
});

describe('doGenerate with Flux TTS', () => {
  const fluxModel = provider.speech('flux');

  function prepareAudioResponse() {
    server.urls['https://api.deepgram.com/v2/speak'].response = {
      type: 'binary',
      headers: { 'content-type': 'audio/mpeg' },
      body: Buffer.from(new Uint8Array(100)),
    };
  }

  it('should compose the Flux voice model ID and call the /v2/speak endpoint', async () => {
    prepareAudioResponse();

    const result = await fluxModel.doGenerate({
      text: 'Hello there.',
      voice: 'haley',
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.pathname).toBe('/v2/speak');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      model: 'flux-haley-en',
      encoding: 'mp3',
    });
    expect(await server.calls[0].requestBodyJson).toEqual({
      text: 'Hello there.',
    });
    expect(result.warnings).toEqual([]);
    expect(result.response.modelId).toBe('flux');
  });

  it('should extract provider metadata from the /v2/speak response headers', async () => {
    server.urls['https://api.deepgram.com/v2/speak'].response = {
      type: 'binary',
      headers: {
        'content-type': 'audio/mpeg',
        'dg-char-count': '12',
        'dg-model-name': 'haley',
        'dg-request-id': 'request-id',
      },
      body: Buffer.from(new Uint8Array(100)),
    };

    const result = await fluxModel.doGenerate({
      text: 'Hello there.',
      voice: 'haley',
    });

    expect(result.providerMetadata).toEqual({
      deepgram: { modelName: 'haley', charCount: 12, requestId: 'request-id' },
    });
  });

  it('should compose the language into the Flux voice model ID', async () => {
    prepareAudioResponse();

    await fluxModel.doGenerate({
      text: 'Hola desde Deepgram!',
      voice: 'carmen',
      language: 'es',
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('model')).toBe('flux-carmen-es');
  });

  it('should route full Flux voice model IDs to the /v2/speak endpoint', async () => {
    prepareAudioResponse();

    await provider.speech('flux-kit-en').doGenerate({ text: 'Hello there.' });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.pathname).toBe('/v2/speak');
    expect(url.searchParams.get('model')).toBe('flux-kit-en');
  });

  it('should keep model IDs that only start with "flux" on the /v1/speak endpoint', async () => {
    server.urls['https://api.deepgram.com/v1/speak'].response = {
      type: 'binary',
      headers: { 'content-type': 'audio/mpeg' },
      body: Buffer.from(new Uint8Array(100)),
    };

    await provider
      .speech('fluxx-haley-en')
      .doGenerate({ text: 'Hello there.' });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.pathname).toBe('/v1/speak');
    expect(url.searchParams.get('model')).toBe('fluxx-haley-en');
  });

  it('should send expressivity 0', async () => {
    prepareAudioResponse();

    await fluxModel.doGenerate({
      text: 'Hello there.',
      voice: 'haley',
      providerOptions: { deepgram: { expressivity: 0 } },
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.searchParams.get('expressivity')).toBe('0');
  });

  it('should throw before any request when no voice is provided', async () => {
    await expect(
      fluxModel.doGenerate({ text: 'Hello there.' }),
    ).rejects.toThrow(
      'Deepgram speech model "flux" requires a `voice` to be set (e.g. voice: \'haley\').',
    );
    expect(server.calls).toHaveLength(0);
  });

  it('should pass speed, expressivity, and the Flux-only output settings', async () => {
    prepareAudioResponse();

    const mp3 = await fluxModel.doGenerate({
      text: 'Hello there.',
      voice: 'haley',
      speed: 1.25,
      providerOptions: {
        deepgram: { expressivity: -1, encoding: 'mp3', bitRate: 24000 },
      },
    });
    const wav = await fluxModel.doGenerate({
      text: 'Hello there.',
      voice: 'haley',
      outputFormat: 'linear16_44100',
    });
    const sampleRate = await fluxModel.doGenerate({
      text: 'Hello there.',
      voice: 'haley',
      providerOptions: {
        deepgram: { encoding: 'linear16', sampleRate: 44100 },
      },
    });

    expect(mp3.warnings).toEqual([]);
    expect(
      Object.fromEntries(new URL(server.calls[0].requestUrl).searchParams),
    ).toEqual({
      model: 'flux-haley-en',
      encoding: 'mp3',
      bit_rate: '24000',
      speed: '1.25',
      expressivity: '-1',
    });
    expect(wav.warnings).toEqual([]);
    expect(
      new URL(server.calls[1].requestUrl).searchParams.get('sample_rate'),
    ).toBe('44100');
    expect(sampleRate.warnings).toEqual([]);
    expect(
      new URL(server.calls[2].requestUrl).searchParams.get('sample_rate'),
    ).toBe('44100');
  });

  it.each([-3, 3, 0.5])(
    'should reject expressivity %s before any request',
    async expressivity => {
      await expect(
        fluxModel.doGenerate({
          text: 'Hello there.',
          voice: 'haley',
          providerOptions: { deepgram: { expressivity } },
        }),
      ).rejects.toThrow();
      expect(server.calls).toHaveLength(0);
    },
  );

  it('should keep the Aura output limits and ignore expressivity for Aura models', async () => {
    server.urls['https://api.deepgram.com/v1/speak'].response = {
      type: 'binary',
      headers: { 'content-type': 'audio/mpeg' },
      body: Buffer.from(new Uint8Array(100)),
    };

    const result = await provider.speech('aura-2').doGenerate({
      text: 'Hello there.',
      voice: 'helena',
      providerOptions: {
        deepgram: { expressivity: 1, encoding: 'mp3', bitRate: 24000 },
      },
    });
    const wav = await provider.speech('aura-2').doGenerate({
      text: 'Hello there.',
      voice: 'helena',
      outputFormat: 'linear16_44100',
    });

    const url = new URL(server.calls[0].requestUrl);
    expect(url.pathname).toBe('/v1/speak');
    expect(url.searchParams.has('expressivity')).toBe(false);
    expect(url.searchParams.has('bit_rate')).toBe(false);
    expect(result.warnings).toEqual([
      {
        type: 'unsupported',
        feature: 'providerOptions',
        details:
          'Encoding "mp3" only supports bit rates: 32000, 48000. Bit rate 24000 was ignored.',
      },
      {
        type: 'unsupported',
        feature: 'providerOptions.deepgram.expressivity',
        details:
          'Expressivity is only supported by Flux TTS models and was ignored for "aura-2".',
      },
    ]);
    expect(
      new URL(server.calls[1].requestUrl).searchParams.has('sample_rate'),
    ).toBe(false);
    expect(wav.warnings).toEqual([]);
  });
});
