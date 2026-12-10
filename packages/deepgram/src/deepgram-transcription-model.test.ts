import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { DeepgramTranscriptionModel } from './deepgram-transcription-model';
import { createDeepgram } from './deepgram-provider';
import { readFile } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const audioData = await readFile(path.join(__dirname, 'transcript-test.mp3'));
const provider = createDeepgram({ apiKey: 'test-api-key' });
const model = provider.transcription('nova-3');

const server = createTestServer({
  'https://api.deepgram.com/v1/listen': {},
});

function prepareJsonFixtureResponse(
  filename: string,
  headers?: Record<string, string>,
) {
  server.urls['https://api.deepgram.com/v1/listen'].response = {
    type: 'json-value',
    headers,
    body: JSON.parse(
      fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
    ),
  };
}

describe('doGenerate', () => {
  describe('transcription', () => {
    beforeEach(() => prepareJsonFixtureResponse('deepgram-transcription'));

    it('should pass the model', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(await server.calls[0].requestBodyMultipart).toMatchObject({});
    });

    it.each([
      ['a base64 string', () => audioData.toString('base64')],
      ['a Uint8Array', () => new Uint8Array(audioData)],
    ])('should upload %s as the binary audio', async (_label, audio) => {
      let requestBody: unknown;
      const provider = createDeepgram({
        apiKey: 'test-api-key',
        fetch: async (input, init) => {
          requestBody = init?.body;
          return fetch(input, init);
        },
      });

      await provider.transcription('nova-3').doGenerate({
        audio: audio(),
        mediaType: 'audio/mpeg',
      });

      expect(requestBody).toStrictEqual(new Uint8Array(audioData));
    });

    it('should pass headers', async () => {
      const provider = createDeepgram({
        apiKey: 'test-api-key',
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await provider.transcription('nova-3').doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Token test-api-key',
        'content-type': 'audio/wav',
        'custom-provider-header': 'provider-header-value',
        'custom-request-header': 'request-header-value',
      });
      expect(server.calls[0].requestUserAgent).toContain(
        `ai-sdk/deepgram/0.0.0-test`,
      );
    });

    it('should extract the transcription text', async () => {
      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.text).toMatchInlineSnapshot(
        `"galileo was an american robotic space program that studied the planet jupiter and its moons as well as several other solar system bodies named after the italian astronomer galileo galilei the galileo spacecraft consisted of an orbiter and an atmospheric entry probe it was delivered into earth orbit on october eighteen nineteen eighty nine by space shuttle atlantis on the sts-thirty four mission and arrived at jupiter on december seven nineteen ninety five after gravity assist flybys of venus and earth and became the first spacecraft to orbit jupiter"`,
      );
    });

    it('should pass detectLanguage as detect_language query parameter', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          deepgram: {
            detectLanguage: true,
          },
        },
      });

      const requestUrl = server.calls[0].requestUrl;
      expect(requestUrl).toContain('detect_language=true');
    });

    it('should return detected language from response', async () => {
      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          deepgram: {
            detectLanguage: true,
          },
        },
      });

      expect(result.language).toBe('en');
    });

    it('should not send diarize by default', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.has('diarize')).toBe(false);
    });

    it('should not send diarize when diarize is null', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: { deepgram: { diarize: null } },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.has('diarize')).toBe(false);
    });

    it.each([true, false])(
      'should pass diarize %s when set explicitly',
      async diarize => {
        await model.doGenerate({
          audio: audioData,
          mediaType: 'audio/wav',
          providerOptions: { deepgram: { diarize } },
        });

        const url = new URL(server.calls[0].requestUrl);
        expect(url.searchParams.getAll('diarize')).toStrictEqual([
          String(diarize),
        ]);
      },
    );

    it('should pass keyterm, paragraphs, intents, sentiment, and replace as query parameters', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          deepgram: {
            keyterm: 'galileo',
            paragraphs: true,
            intents: true,
            sentiment: true,
            redact: 'numbers',
            replace: '[redacted]',
          },
        },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.get('keyterm')).toBe('galileo');
      expect(url.searchParams.get('paragraphs')).toBe('true');
      expect(url.searchParams.get('intents')).toBe('true');
      expect(url.searchParams.get('sentiment')).toBe('true');
      expect(url.searchParams.get('redact')).toBe('numbers');
      expect(url.searchParams.get('replace')).toBe('[redacted]');
    });

    it('should pass paragraphs, intents, and sentiment set to false', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          deepgram: { paragraphs: false, intents: false, sentiment: false },
        },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.get('paragraphs')).toBe('false');
      expect(url.searchParams.get('intents')).toBe('false');
      expect(url.searchParams.get('sentiment')).toBe('false');
    });

    it('should not send keyterm, paragraphs, intents, sentiment, or replace when unset or null', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          deepgram: { keyterm: null, paragraphs: null, replace: null },
        },
      });

      const url = new URL(server.calls[0].requestUrl);
      for (const key of [
        'keyterm',
        'paragraphs',
        'intents',
        'sentiment',
        'replace',
      ]) {
        expect(url.searchParams.has(key)).toBe(false);
      }
    });

    it.each([true, false])(
      'should pass mipOptOut %s as the mip_opt_out query parameter',
      async mipOptOut => {
        await model.doGenerate({
          audio: audioData,
          mediaType: 'audio/wav',
          providerOptions: { deepgram: { mipOptOut } },
        });

        const url = new URL(server.calls[0].requestUrl);
        expect(url.searchParams.get('mip_opt_out')).toBe(String(mipOptOut));
      },
    );

    it('should not send mip_opt_out when mipOptOut is unset', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.has('mip_opt_out')).toBe(false);
    });

    it('should not send mip_opt_out when mipOptOut is null', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: { deepgram: { mipOptOut: null } },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.has('mip_opt_out')).toBe(false);
    });

    it('should send each redact entry as its own query parameter', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: { deepgram: { redact: ['pci', 'ssn'] } },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.getAll('redact')).toStrictEqual(['pci', 'ssn']);
      expect(url.search).toContain('redact=pci&redact=ssn');
    });

    it('should send no redact parameter for an empty redact list', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: { deepgram: { redact: [] } },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.has('redact')).toBe(false);
    });

    it('should send a single redact string as one query parameter', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: { deepgram: { redact: 'numbers' } },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.getAll('redact')).toStrictEqual(['numbers']);
    });

    it.each([true, false])(
      'should pass redactUsage %s as the redact_usage query parameter',
      async redactUsage => {
        const { warnings } = await model.doGenerate({
          audio: audioData,
          mediaType: 'audio/wav',
          providerOptions: { deepgram: { redactUsage } },
        });

        const url = new URL(server.calls[0].requestUrl);
        expect(url.searchParams.getAll('redact_usage')).toStrictEqual([
          String(redactUsage),
        ]);
        expect(warnings).toStrictEqual([]);
      },
    );

    it.each([
      ['unset', {}],
      ['null', { redactUsage: null }],
    ])(
      'should not send redact_usage when redactUsage is %s',
      async (_, deepgram) => {
        await model.doGenerate({
          audio: audioData,
          mediaType: 'audio/wav',
          providerOptions: { deepgram },
        });

        const url = new URL(server.calls[0].requestUrl);
        expect(url.searchParams.has('redact_usage')).toBe(false);
      },
    );

    it('should send each keyterm entry as its own query parameter', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          deepgram: {
            keyterm: ['Acme', 'Jane Doe', 'one, two', 'R&D', 'C++', 'Zürich'],
          },
        },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.getAll('keyterm')).toStrictEqual([
        'Acme',
        'Jane Doe',
        'one, two',
        'R&D',
        'C++',
        'Zürich',
      ]);
      expect(url.search).toContain(
        'keyterm=Acme&keyterm=Jane+Doe&keyterm=one%2C+two&keyterm=R%26D&keyterm=C%2B%2B&keyterm=Z%C3%BCrich',
      );
    });

    it.each([
      [['Acme', ''], ['Acme']],
      [['  ', 'Acme', '\t'], ['Acme']],
      [[' Acme '], [' Acme ']],
      [[''], []],
      [[' '], []],
    ])(
      'should skip empty and whitespace-only keyterm entries in %j',
      async (keyterm, expected) => {
        await model.doGenerate({
          audio: audioData,
          mediaType: 'audio/wav',
          providerOptions: { deepgram: { keyterm } },
        });

        const url = new URL(server.calls[0].requestUrl);
        expect(url.searchParams.getAll('keyterm')).toStrictEqual(expected);
      },
    );

    it('should reject a keyterm list with a non-string entry', async () => {
      await expect(
        model.doGenerate({
          audio: audioData,
          mediaType: 'audio/wav',
          providerOptions: { deepgram: { keyterm: ['Acme', 42] } },
        }),
      ).rejects.toMatchObject({
        name: 'AI_InvalidArgumentError',
        argument: 'providerOptions',
      });
      expect(server.calls).toHaveLength(0);
    });

    it('should send a single empty keyterm string as given', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: { deepgram: { keyterm: '' } },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.getAll('keyterm')).toStrictEqual(['']);
    });

    it.each(['true', 1, 'yes'])(
      'should reject a non-boolean redactUsage %j',
      async redactUsage => {
        await expect(
          model.doGenerate({
            audio: audioData,
            mediaType: 'audio/wav',
            providerOptions: { deepgram: { redactUsage } },
          }),
        ).rejects.toMatchObject({
          name: 'AI_InvalidArgumentError',
          argument: 'providerOptions',
        });
        expect(server.calls).toHaveLength(0);
      },
    );

    it('should send a single keyterm string as one query parameter', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: { deepgram: { keyterm: 'Jane Doe' } },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.getAll('keyterm')).toStrictEqual(['Jane Doe']);
    });

    it.each([
      ['unset', {}],
      ['null', { keyterm: null }],
      ['an empty list', { keyterm: [] }],
    ])('should not send keyterm when keyterm is %s', async (_, deepgram) => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: { deepgram },
      });

      const url = new URL(server.calls[0].requestUrl);
      expect(url.searchParams.has('keyterm')).toBe(false);
    });

    it('should send keyterm, redactUsage and mipOptOut together', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          deepgram: {
            keyterm: ['Acme', 'Jane Doe'],
            mipOptOut: true,
            redactUsage: true,
          },
        },
      });

      expect(new URL(server.calls[0].requestUrl).search).toBe(
        '?model=nova-3&keyterm=Acme&keyterm=Jane+Doe&mip_opt_out=true&redact_usage=true',
      );
    });
  });

  describe('audio without samples', () => {
    beforeEach(() =>
      prepareJsonFixtureResponse('deepgram-transcription-empty-audio'),
    );

    it('should return an empty transcript with the reported duration', async () => {
      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.text).toBe('');
      expect(result.segments).toStrictEqual([]);
      expect(result.language).toBeUndefined();
      expect(result.durationInSeconds).toBe(0);
    });
  });

  describe('a channel without alternatives', () => {
    it('should return an empty transcript', async () => {
      server.urls['https://api.deepgram.com/v1/listen'].response = {
        type: 'json-value',
        body: {
          metadata: { duration: 1.0 },
          results: { channels: [{ alternatives: [] }] },
        },
      };

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.text).toBe('');
      expect(result.segments).toStrictEqual([]);
      expect(result.durationInSeconds).toBe(1);
    });
  });

  describe('response headers', () => {
    it('should include response data with timestamp, modelId and headers', async () => {
      prepareJsonFixtureResponse('deepgram-transcription', {
        'x-request-id': 'test-request-id',
        'x-ratelimit-remaining': '123',
      });

      const testDate = new Date(0);
      const customModel = new DeepgramTranscriptionModel('nova-3', {
        provider: 'test-provider',
        url: () => 'https://api.deepgram.com/v1/listen',
        headers: () => ({}),
        _internal: {
          currentDate: () => testDate,
        },
      });

      const result = await customModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.response).toMatchSnapshot();
    });
  });

  describe('response metadata', () => {
    it('should use real date when no custom date provider is specified', async () => {
      prepareJsonFixtureResponse('deepgram-transcription');

      const testDate = new Date(0);
      const customModel = new DeepgramTranscriptionModel('nova-3', {
        provider: 'test-provider',
        url: () => 'https://api.deepgram.com/v1/listen',
        headers: () => ({}),
        _internal: {
          currentDate: () => testDate,
        },
      });

      const result = await customModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.response.timestamp.getTime()).toEqual(testDate.getTime());
      expect(result.response.modelId).toBe('nova-3');
    });
  });

  describe('language detection', () => {
    it('should return detected language from inline response', async () => {
      server.urls['https://api.deepgram.com/v1/listen'].response = {
        type: 'json-value',
        body: {
          metadata: { duration: 1.0 },
          results: {
            channels: [
              {
                detected_language: 'sv',
                alternatives: [{ transcript: 'hej', words: [] }],
              },
            ],
          },
        },
      };

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          deepgram: {
            detectLanguage: true,
          },
        },
      });

      expect(result.language).toBe('sv');
    });

    it('should return undefined language when not detected', async () => {
      server.urls['https://api.deepgram.com/v1/listen'].response = {
        type: 'json-value',
        body: {
          metadata: { duration: 1.0 },
          results: {
            channels: [
              {
                alternatives: [{ transcript: 'hello', words: [] }],
              },
            ],
          },
        },
      };

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.language).toBeUndefined();
    });
  });
});
