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

  describe('provider metadata', () => {
    const words = [
      { word: 'hello', start: 0.1, end: 0.4, confidence: 0.99 },
      { word: 'from', start: 0.5, end: 0.7, confidence: 0.98 },
      { word: 'acme', start: 0.8, end: 1.1, confidence: 0.97 },
    ];

    function respondWith({
      metadata = {},
      results = {},
      channels,
    }: {
      metadata?: Record<string, unknown>;
      results?: Record<string, unknown>;
      channels?: unknown[];
    }) {
      server.urls['https://api.deepgram.com/v1/listen'].response = {
        type: 'json-value',
        body: {
          metadata: { duration: 1.2, ...metadata },
          results: {
            channels: channels ?? [
              {
                alternatives: [
                  { transcript: 'hello from acme', confidence: 0.98, words },
                ],
              },
            ],
            ...results,
          },
        },
      };
    }

    async function generate() {
      return model.doGenerate({ audio: audioData, mediaType: 'audio/wav' });
    }

    const summary = { result: 'success', short: 'A greeting from Acme.' };
    const topics = {
      segments: [
        {
          text: 'hello from acme',
          start_word: 0,
          end_word: 2,
          topics: [{ topic: 'Greeting', confidence_score: 0.81 }],
        },
      ],
    };
    const intents = {
      segments: [
        {
          text: 'hello from acme',
          start_word: 0,
          end_word: 2,
          intents: [{ intent: 'Introduce company', confidence_score: 0.72 }],
        },
      ],
    };
    const sentiments = {
      segments: [
        {
          text: 'hello from acme',
          start_word: 0,
          end_word: 2,
          sentiment: 'positive',
          sentiment_score: 0.42,
        },
      ],
      average: { sentiment: 'positive', sentiment_score: 0.42 },
    };
    const featureInfo = (inputTokens: number, outputTokens: number) => ({
      model_uuid: '00000000-0000-4000-8000-000000000000',
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    });

    it('should not return provider metadata when no feature is returned', async () => {
      respondWith({});

      const result = await generate();

      expect(result.providerMetadata).toBeUndefined();
    });

    it('should return the summary and its usage', async () => {
      respondWith({
        metadata: { summary_info: featureInfo(120, 40) },
        results: { summary },
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          summary: { short: 'A greeting from Acme.', result: 'success' },
          usage: {
            summary: {
              modelUuid: '00000000-0000-4000-8000-000000000000',
              inputTokens: 120,
              outputTokens: 40,
            },
          },
        },
      });
    });

    it('should return topics and their usage', async () => {
      respondWith({
        metadata: { topics_info: featureInfo(118, 22) },
        results: { topics },
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          topics: {
            segments: [
              {
                text: 'hello from acme',
                startWord: 0,
                endWord: 2,
                topics: [{ topic: 'Greeting', confidenceScore: 0.81 }],
              },
            ],
          },
          usage: {
            topics: {
              modelUuid: '00000000-0000-4000-8000-000000000000',
              inputTokens: 118,
              outputTokens: 22,
            },
          },
        },
      });
    });

    it('should return intents and their usage', async () => {
      respondWith({
        metadata: { intents_info: featureInfo(118, 4) },
        results: { intents },
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          intents: {
            segments: [
              {
                text: 'hello from acme',
                startWord: 0,
                endWord: 2,
                intents: [
                  { intent: 'Introduce company', confidenceScore: 0.72 },
                ],
              },
            ],
          },
          usage: {
            intents: {
              modelUuid: '00000000-0000-4000-8000-000000000000',
              inputTokens: 118,
              outputTokens: 4,
            },
          },
        },
      });
    });

    it('should return sentiments with their average and usage', async () => {
      respondWith({
        metadata: { sentiment_info: featureInfo(118, 118) },
        results: { sentiments },
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          sentiments: {
            segments: [
              {
                text: 'hello from acme',
                startWord: 0,
                endWord: 2,
                sentiment: 'positive',
                sentimentScore: 0.42,
              },
            ],
            average: { sentiment: 'positive', sentimentScore: 0.42 },
          },
          usage: {
            sentiment: {
              modelUuid: '00000000-0000-4000-8000-000000000000',
              inputTokens: 118,
              outputTokens: 118,
            },
          },
        },
      });
    });

    it('should return entities', async () => {
      respondWith({
        channels: [
          {
            alternatives: [
              {
                transcript: 'hello from acme',
                words,
                entities: [
                  {
                    label: 'ORGANIZATION',
                    value: 'acme',
                    raw_value: 'acme',
                    confidence: 0.93,
                    start_word: 2,
                    end_word: 3,
                  },
                ],
              },
            ],
          },
        ],
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          entities: [
            {
              channelIndex: 0,
              label: 'ORGANIZATION',
              value: 'acme',
              rawValue: 'acme',
              confidence: 0.93,
              startWord: 2,
              endWord: 3,
            },
          ],
        },
      });
    });

    it.each([
      ['a string', 'twenty three', { rawValue: 'twenty three' }],
      ['absent', undefined, {}],
      ['null', null, {}],
      ['a number', 23, {}],
      ['an object', { text: 'twenty three' }, {}],
    ])(
      'should keep an entity whose raw_value is %s, with rawValue only for a string',
      async (_label, rawValue, expected) => {
        respondWith({
          channels: [
            {
              alternatives: [
                {
                  transcript: 'hello from acme',
                  words,
                  entities: [
                    {
                      label: 'CARDINAL_NUM',
                      value: '23',
                      ...(rawValue !== undefined && { raw_value: rawValue }),
                      start_word: 0,
                      end_word: 1,
                    },
                  ],
                },
              ],
            },
          ],
        });

        const result = await generate();

        expect(result.providerMetadata).toStrictEqual({
          deepgram: {
            entities: [
              {
                channelIndex: 0,
                label: 'CARDINAL_NUM',
                value: '23',
                ...expected,
                startWord: 0,
                endWord: 1,
              },
            ],
          },
        });
      },
    );

    it('should return an empty entity list when Deepgram returns one', async () => {
      respondWith({
        channels: [
          {
            alternatives: [
              { transcript: 'hello from acme', words, entities: [] },
            ],
          },
        ],
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: { entities: [] },
      });
    });

    it('should return a speaker label for each diarized word', async () => {
      respondWith({
        channels: [
          {
            alternatives: [
              {
                transcript: 'hello from acme',
                words: [
                  { ...words[0], speaker: 0, speaker_confidence: 0.6 },
                  { ...words[1], speaker: 0, speaker_confidence: 0.6 },
                  { ...words[2], speaker: 1 },
                ],
              },
            ],
          },
        ],
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          speakerLabels: [
            {
              channelIndex: 0,
              text: 'hello',
              startSecond: 0.1,
              endSecond: 0.4,
              speaker: 0,
              speakerConfidence: 0.6,
            },
            {
              channelIndex: 0,
              text: 'from',
              startSecond: 0.5,
              endSecond: 0.7,
              speaker: 0,
              speakerConfidence: 0.6,
            },
            {
              channelIndex: 0,
              text: 'acme',
              startSecond: 0.8,
              endSecond: 1.1,
              speaker: 1,
            },
          ],
        },
      });
    });

    it('should label only the words that carry a speaker, keeping speaker 0', async () => {
      respondWith({
        channels: [
          {
            alternatives: [
              {
                transcript: 'hello from acme and beta',
                words: [
                  words[0],
                  { ...words[1], speaker: null },
                  { ...words[2], speaker: 'one' },
                  { word: 'and', start: 1.2, end: 1.3, speaker: 0 },
                  {
                    word: 'beta',
                    start: 1.4,
                    end: 1.8,
                    speaker: 2,
                    speaker_confidence: 0.7,
                  },
                ],
              },
            ],
          },
        ],
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          speakerLabels: [
            {
              channelIndex: 0,
              text: 'and',
              startSecond: 1.2,
              endSecond: 1.3,
              speaker: 0,
            },
            {
              channelIndex: 0,
              text: 'beta',
              startSecond: 1.4,
              endSecond: 1.8,
              speaker: 2,
              speakerConfidence: 0.7,
            },
          ],
        },
      });
    });

    it('should return utterances', async () => {
      respondWith({
        results: {
          utterances: [
            {
              id: '00000000-0000-4000-8000-000000000001',
              start: 0.1,
              end: 1.1,
              confidence: 0.97,
              channel: 0,
              transcript: 'hello from acme',
              speaker: 0,
              words,
            },
          ],
        },
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          utterances: [
            {
              channelIndex: 0,
              text: 'hello from acme',
              startSecond: 0.1,
              endSecond: 1.1,
              speaker: 0,
              confidence: 0.97,
            },
          ],
        },
      });
    });

    it('should keep the channel of utterances with multichannel audio', async () => {
      respondWith({
        results: {
          utterances: [0, 1].map(channel => ({
            start: 0.1,
            end: 1.1,
            confidence: 0.9,
            channel,
            transcript: `channel ${channel}`,
          })),
        },
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          utterances: [0, 1].map(channel => ({
            channelIndex: channel,
            text: `channel ${channel}`,
            startSecond: 0.1,
            endSecond: 1.1,
            confidence: 0.9,
          })),
        },
      });
    });

    it('should return every feature together', async () => {
      respondWith({
        metadata: {
          summary_info: featureInfo(120, 40),
          topics_info: featureInfo(118, 11),
          intents_info: featureInfo(118, 4),
          sentiment_info: featureInfo(118, 118),
        },
        results: { summary, topics, intents, sentiments },
        channels: [
          {
            alternatives: [
              {
                transcript: 'hello from acme',
                words: words.map(word => ({ ...word, speaker: 0 })),
                entities: [
                  {
                    label: 'ORGANIZATION',
                    value: 'acme',
                    confidence: 0.93,
                    start_word: 2,
                    end_word: 3,
                  },
                ],
              },
            ],
          },
        ],
      });

      const result = await generate();

      expect(result.text).toBe('hello from acme');
      expect(result.providerMetadata).toMatchSnapshot();
    });

    it('should pass token counts through exactly and drop counts that are not non-negative integers', async () => {
      respondWith({
        metadata: {
          summary_info: {
            model_uuid: '00000000-0000-4000-8000-000000000000',
            input_tokens: 0,
            output_tokens: 9007199254740991,
          },
          topics_info: { input_tokens: -1, output_tokens: 2.5 },
          intents_info: { input_tokens: '118', output_tokens: null },
          sentiment_info: { output_tokens: 7 },
        },
        results: { summary, topics, intents, sentiments },
      });

      const result = await generate();

      expect(result.providerMetadata?.deepgram?.usage).toStrictEqual({
        summary: {
          modelUuid: '00000000-0000-4000-8000-000000000000',
          inputTokens: 0,
          outputTokens: 9007199254740991,
        },
        sentiment: { outputTokens: 7 },
      });
    });

    it('should drop a malformed feature block and keep the rest', async () => {
      respondWith({
        metadata: {
          summary_info: 'unexpected',
          topics_info: featureInfo(118, 22),
        },
        results: {
          summary: { short: 42 },
          topics,
          intents: null,
          sentiments: { segments: 'unexpected' },
          utterances: [{ transcript: 'hello' }],
        },
        channels: [
          {
            alternatives: [
              {
                transcript: 'hello from acme',
                words: [{ ...words[0], speaker: 'zero' }],
                entities: [{ label: 'ORGANIZATION' }],
              },
            ],
          },
        ],
      });

      const result = await generate();

      expect(result.text).toBe('hello from acme');
      expect(result.segments).toStrictEqual([
        { text: 'hello', startSecond: 0.1, endSecond: 0.4 },
      ]);
      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          topics: {
            segments: [
              {
                text: 'hello from acme',
                startWord: 0,
                endWord: 2,
                topics: [{ topic: 'Greeting', confidenceScore: 0.81 }],
              },
            ],
          },
          usage: {
            topics: {
              modelUuid: '00000000-0000-4000-8000-000000000000',
              inputTokens: 118,
              outputTokens: 22,
            },
          },
        },
      });
    });

    it('should keep the well-formed items of each list and drop only the malformed ones', async () => {
      const entity = {
        label: 'ORGANIZATION',
        value: 'acme',
        confidence: 0.93,
        start_word: 2,
        end_word: 3,
      };
      const segment = { text: 'hello from acme', start_word: 0, end_word: 2 };
      respondWith({
        results: {
          topics: {
            segments: [
              {
                ...segment,
                topics: [
                  { topic: 'Greeting', confidence_score: 0.81 },
                  { topic: 'Acme' },
                ],
              },
              { ...segment, topics: [{ topic: 7, confidence_score: 0.5 }] },
              { text: 'no indexes', topics: [] },
            ],
          },
          intents: {
            segments: [
              { ...segment, start_word: '0', intents: [] },
              ...intents.segments,
            ],
          },
          sentiments: {
            segments: [
              { ...segment, sentiment: 'positive' },
              ...sentiments.segments,
            ],
            average: { sentiment: 'positive' },
          },
          utterances: [
            { transcript: 'hello from acme', start: 0.1, end: 1.1, speaker: 0 },
            { transcript: 'hello', start: '0.1', end: 0.4 },
            null,
          ],
        },
        channels: [
          {
            alternatives: [
              {
                transcript: 'hello from acme',
                words: [
                  { ...words[0], speaker: 0 },
                  { ...words[1], speaker: 1, speaker_confidence: 'high' },
                  { ...words[2], speaker: 1 },
                ],
                entities: [
                  { ...entity, label: 'PERSON', start_word: undefined },
                  entity,
                  { ...entity, value: null },
                  { ...entity, start_word: '2', end_word: '3' },
                ],
              },
            ],
          },
        ],
      });

      const result = await generate();

      expect(result.text).toBe('hello from acme');
      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          topics: {
            segments: [
              {
                text: 'hello from acme',
                startWord: 0,
                endWord: 2,
                topics: [{ topic: 'Greeting', confidenceScore: 0.81 }],
              },
            ],
          },
          intents: {
            segments: [
              {
                text: 'hello from acme',
                startWord: 0,
                endWord: 2,
                intents: [
                  { intent: 'Introduce company', confidenceScore: 0.72 },
                ],
              },
            ],
          },
          sentiments: {
            segments: [
              {
                text: 'hello from acme',
                startWord: 0,
                endWord: 2,
                sentiment: 'positive',
                sentimentScore: 0.42,
              },
            ],
          },
          entities: [
            {
              channelIndex: 0,
              label: 'ORGANIZATION',
              value: 'acme',
              confidence: 0.93,
              startWord: 2,
              endWord: 3,
            },
          ],
          speakerLabels: [
            {
              channelIndex: 0,
              text: 'hello',
              startSecond: 0.1,
              endSecond: 0.4,
              speaker: 0,
            },
            {
              channelIndex: 0,
              text: 'acme',
              startSecond: 0.8,
              endSecond: 1.1,
              speaker: 1,
            },
          ],
          utterances: [
            {
              channelIndex: 0,
              text: 'hello from acme',
              startSecond: 0.1,
              endSecond: 1.1,
              speaker: 0,
            },
          ],
        },
      });
    });

    it('should leave out a list whose items are all malformed', async () => {
      respondWith({
        results: {
          topics: {
            segments: [{ text: 'hello', topics: [{ topic: 'Greeting' }] }],
          },
          // Well-formed segments whose own lists hold nothing well formed.
          intents: {
            segments: [
              {
                text: 'hello',
                start_word: 0,
                end_word: 1,
                intents: [{ intent: 5 }],
              },
            ],
          },
          utterances: [{ transcript: 'hello' }, 'unexpected'],
        },
        channels: [
          {
            alternatives: [
              {
                transcript: 'hello from acme',
                words: [{ ...words[0], speaker: 'zero' }],
                entities: [{ label: 'ORGANIZATION', value: null }, 42],
              },
            ],
          },
        ],
      });

      const result = await generate();

      expect(result.text).toBe('hello from acme');
      expect(result.providerMetadata).toBeUndefined();
    });

    it('should keep empty segment lists, and segments whose own list is empty', async () => {
      const segment = { text: 'hello from acme', start_word: 0, end_word: 2 };
      respondWith({
        results: {
          topics: { segments: [{ ...segment, topics: [] }] },
          intents: { segments: [] },
          sentiments: { segments: [] },
        },
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          topics: {
            segments: [
              { text: 'hello from acme', startWord: 0, endWord: 2, topics: [] },
            ],
          },
          intents: { segments: [] },
          sentiments: { segments: [] },
        },
      });
    });

    it('should keep an empty intent list on its segment', async () => {
      respondWith({
        results: {
          intents: {
            segments: [
              { text: 'hello', start_word: 0, end_word: 1, intents: [] },
            ],
          },
          topics: { segments: [] },
        },
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          intents: {
            segments: [
              { text: 'hello', startWord: 0, endWord: 1, intents: [] },
            ],
          },
          topics: { segments: [] },
        },
      });
    });

    it('should keep a readable sentiment average when no segment is readable', async () => {
      respondWith({
        results: {
          sentiments: {
            segments: [{ text: 'hello', sentiment: 'positive' }],
            average: { sentiment: 'positive', sentiment_score: 0.42 },
          },
        },
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          sentiments: {
            segments: [],
            average: { sentiment: 'positive', sentimentScore: 0.42 },
          },
        },
      });
    });

    // Spreading a list this long into one call overflows the call stack.
    it('should return every speaker label and entity of a very long transcript', async () => {
      const count = 250_000;
      const longWords = Array.from({ length: count }, (_, index) => ({
        word: 'hi',
        start: index,
        end: index + 0.5,
        speaker: index % 2,
      }));
      const longEntities = Array.from({ length: count }, (_, index) => ({
        label: 'NAME',
        value: 'hi',
        start_word: index,
        end_word: index + 1,
      }));
      respondWith({
        channels: [
          {
            alternatives: [
              { transcript: 'hi', words: longWords, entities: longEntities },
            ],
          },
        ],
      });

      const result = await generate();

      const deepgram = result.providerMetadata?.deepgram as {
        entities: unknown[];
        speakerLabels: unknown[];
      };
      expect(deepgram.speakerLabels).toHaveLength(count);
      expect(deepgram.speakerLabels.at(-1)).toStrictEqual({
        channelIndex: 0,
        text: 'hi',
        startSecond: count - 1,
        endSecond: count - 0.5,
        speaker: 1,
      });
      expect(deepgram.entities).toHaveLength(count);
    }, 30_000);

    it('should keep a failure-shaped summary without short', async () => {
      respondWith({ results: { summary: { result: 'failure' } } });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: { summary: { result: 'failure' } },
      });
    });

    it('should keep the summary usage when the summary itself is absent', async () => {
      respondWith({ metadata: { summary_info: featureInfo(0, 0) } });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          usage: {
            summary: {
              modelUuid: '00000000-0000-4000-8000-000000000000',
              inputTokens: 0,
              outputTokens: 0,
            },
          },
        },
      });
    });

    it('should report features Deepgram did not run as warnings', async () => {
      respondWith({
        metadata: {
          warnings: [
            {
              parameter: 'topics',
              type: 'unsupported_language',
              message: 'Topics are only supported for English.',
            },
            {
              parameter: 'detect_entities',
              type: 'unsupported_language',
              message: 'Entity detection is not supported.\nfor this audio',
            },
            { type: 'deprecation', message: 'An option is deprecated.' },
            { parameter: 'summarize', type: 'other', message: 'Slow.' },
            { parameter: 'intents', type: 'unsupported_language' },
            'unexpected',
            null,
          ],
        },
        results: {
          summary: {
            result: 'failure',
            short: 'Summarization is not available for this language.',
          },
        },
      });

      const result = await generate();

      expect(result.text).toBe('hello from acme');
      expect(result.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'providerOptions.deepgram.topics',
          details: 'Topics are only supported for English.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.deepgram.detectEntities',
          details: 'Entity detection is not supported.\\nfor this audio',
        },
        { type: 'other', message: 'Deepgram: An option is deprecated.' },
        { type: 'other', message: 'Deepgram summarize: Slow.' },
        { type: 'unsupported', feature: 'providerOptions.deepgram.intents' },
      ]);
      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          summary: {
            result: 'failure',
            short: 'Summarization is not available for this language.',
          },
        },
      });
    });

    it('should keep an unsupported feature warning whose message is missing, null or not a string', async () => {
      respondWith({
        metadata: {
          warnings: [
            { parameter: 'summarize', type: 'unsupported_language' },
            {
              parameter: 'topics',
              type: 'unsupported_language',
              message: null,
            },
            {
              parameter: 'sentiment',
              type: 'unsupported_language',
              message: 7,
            },
            { type: 'deprecation', message: null },
            { parameter: 'intents', type: 'other' },
          ],
        },
      });

      const result = await generate();

      expect(result.text).toBe('hello from acme');
      expect(result.warnings).toStrictEqual([
        { type: 'unsupported', feature: 'providerOptions.deepgram.summarize' },
        { type: 'unsupported', feature: 'providerOptions.deepgram.topics' },
        { type: 'unsupported', feature: 'providerOptions.deepgram.sentiment' },
      ]);
    });

    it('should report an unsupported warning without a usable parameter as an other warning', async () => {
      respondWith({
        metadata: {
          warnings: [
            { type: 'unsupported_language', message: 'Not supported.' },
            { parameter: '', type: 'unsupported_language', message: 'Empty.' },
            {
              parameter: '  ',
              type: 'unsupported_language',
              message: 'Blank.',
            },
            { parameter: 3, type: 'unsupported_language', message: 'Number.' },
            { parameter: '', type: 'unsupported_language' },
          ],
        },
      });

      const result = await generate();

      expect(result.text).toBe('hello from acme');
      expect(result.warnings).toStrictEqual([
        { type: 'other', message: 'Deepgram: Not supported.' },
        { type: 'other', message: 'Deepgram: Empty.' },
        { type: 'other', message: 'Deepgram: Blank.' },
        { type: 'other', message: 'Deepgram: Number.' },
      ]);
    });

    it('should escape control characters in the feature name', async () => {
      respondWith({
        metadata: {
          warnings: [
            {
              parameter: 'detect_entities\nsecond_line',
              type: 'unsupported_language',
              message: 'Not supported.',
            },
          ],
        },
      });

      const result = await generate();

      expect(result.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'providerOptions.deepgram.detectEntities\\nsecondLine',
          details: 'Not supported.',
        },
      ]);
    });

    it('should not add warnings when Deepgram reports none', async () => {
      respondWith({ metadata: { warnings: 'unexpected' } });

      const result = await generate();

      expect(result.warnings).toStrictEqual([]);
    });

    it('should keep the channel of entities and speaker labels with multichannel audio', async () => {
      respondWith({
        channels: [0, 1].map(channel => ({
          alternatives: [
            {
              transcript: `channel ${channel}`,
              words: [
                {
                  word: 'channel',
                  start: 0.1,
                  end: 0.5,
                  speaker: channel,
                },
              ],
              entities: [
                {
                  label: 'CARDINAL',
                  value: String(channel),
                  confidence: 0.9,
                  start_word: 1,
                  end_word: 2,
                },
              ],
            },
          ],
        })),
      });

      const result = await generate();

      expect(result.providerMetadata).toStrictEqual({
        deepgram: {
          entities: [0, 1].map(channel => ({
            channelIndex: channel,
            label: 'CARDINAL',
            value: String(channel),
            confidence: 0.9,
            startWord: 1,
            endWord: 2,
          })),
          speakerLabels: [0, 1].map(channel => ({
            channelIndex: channel,
            text: 'channel',
            startSecond: 0.1,
            endSecond: 0.5,
            speaker: channel,
          })),
        },
      });
    });
  });
});
