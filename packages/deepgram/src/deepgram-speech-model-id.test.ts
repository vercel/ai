import { InvalidArgumentError, type SharedV3Warning } from '@ai-sdk/provider';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDeepgram } from './deepgram-provider';
import { sanitizeWarningText } from './deepgram-warning-text';

type CallOptions = { voice?: string; language?: string };

const requestUrls: string[] = [];

const deepgram = createDeepgram({
  apiKey: 'test-key',
  fetch: async url => {
    requestUrls.push(String(url));
    return new Response(new Uint8Array(1), {
      headers: { 'content-type': 'audio/mp3' },
    });
  },
});

const speak = async (modelId: string, options: CallOptions) =>
  (await deepgram.speech(modelId).doGenerate({ text: 'Hello', ...options }))
    .warnings;

describe('Deepgram voice selection', () => {
  beforeEach(() => {
    requestUrls.length = 0;
  });

  const requestedModel = () => {
    expect(requestUrls).toHaveLength(1);
    return new URL(requestUrls[0]).searchParams.get('model');
  };

  it.each<[string, CallOptions, string]>([
    // Bare names.
    ['aura-2', { voice: 'thalia' }, 'aura-2-thalia-en'],
    ['aura-2', { voice: 'celeste', language: 'es' }, 'aura-2-celeste-es'],
    ['flux', { voice: 'haley' }, 'flux-haley-en'],
    ['aura', { voice: '2-thalia' }, 'aura-2-thalia-en'],
    // Full names of the same family.
    ['aura', { voice: 'aura-asteria-en' }, 'aura-asteria-en'],
    ['aura-2', { voice: 'aura-2-thalia-en' }, 'aura-2-thalia-en'],
    ['aura-2', { voice: ' aura-2-thalia-en ' }, 'aura-2-thalia-en'],
    ['aura-2', { voice: 'aura-2-celeste-es' }, 'aura-2-celeste-es'],
    [
      'aura-2',
      { voice: 'aura-2-celeste-es', language: 'es' },
      'aura-2-celeste-es',
    ],
    ['flux', { voice: 'flux-carmen-es' }, 'flux-carmen-es'],
    // Full names without the language.
    ['aura', { voice: 'aura-asteria' }, 'aura-asteria-en'],
    ['aura-2', { voice: 'aura-2-thalia' }, 'aura-2-thalia-en'],
    [
      'aura-2',
      { voice: 'aura-2-celeste', language: 'es' },
      'aura-2-celeste-es',
    ],
    ['flux', { voice: 'flux-carmen', language: 'es' }, 'flux-carmen-es'],
    // Default voices.
    ['aura', {}, 'aura-asteria-en'],
    ['aura-2', {}, 'aura-2-thalia-en'],
    ['aura-2', { voice: '  ' }, 'aura-2-thalia-en'],
    ['aura-2', { language: 'en' }, 'aura-2-thalia-en'],
    ['aura-2', { language: '' }, 'aura-2-thalia-en'],
    ['flux', {}, 'flux-alexis-en'],
    // Full model IDs.
    ['aura-2-helena-en', {}, 'aura-2-helena-en'],
    ['flux-kit-en', {}, 'flux-kit-en'],
  ])(
    'uses %s with %j as %s, without warnings',
    async (modelId, options, id) => {
      expect(await speak(modelId, options)).toEqual([]);
      expect(requestedModel()).toBe(id);
    },
  );

  it.each<[string, CallOptions, string, SharedV3Warning]>([
    [
      'aura-2',
      { voice: 'aura-2-celeste-es', language: 'en' },
      'aura-2-celeste-es',
      {
        type: 'unsupported',
        feature: 'language',
        details:
          'Deepgram voice "aura-2-celeste-es" includes its language. Language parameter "en" was ignored.',
      },
    ],
    [
      'aura-2',
      { voice: 'aura-2-celeste-es', language: 'e\nn' },
      'aura-2-celeste-es',
      {
        type: 'unsupported',
        feature: 'language',
        details: `Deepgram voice "aura-2-celeste-es" includes its language. Language parameter "${sanitizeWarningText('e\nn')}" was ignored.`,
      },
    ],
    [
      'flux',
      { voice: 'flux-carmen-es', language: 'auto' },
      'flux-carmen-es',
      {
        type: 'compatibility',
        feature: 'language',
        details:
          'Deepgram TTS models do not support automatic language detection. Language "es" was used instead.',
      },
    ],
    [
      'aura-2',
      { language: 'auto' },
      'aura-2-thalia-en',
      {
        type: 'compatibility',
        feature: 'language',
        details:
          'Deepgram TTS models do not support automatic language detection. Language "en" was used instead.',
      },
    ],
  ])(
    'uses %s with %j as %s, with a warning',
    async (modelId, options, id, warning) => {
      expect(await speak(modelId, options)).toEqual([warning]);
      expect(requestedModel()).toBe(id);
    },
  );

  it.each([
    ['aura', 'aura-2-thalia-en', 'aura-2'],
    ['aura', 'aura-2-thalia', 'aura-2'],
    ['aura-2', 'aura-asteria-en', 'aura'],
    ['aura-2', 'flux-haley-en', 'flux'],
    ['flux', 'aura-2-thalia-en', 'aura-2'],
  ])(
    'rejects %s with voice %s before any request',
    async (modelId, voice, otherFamily) => {
      const error = await speak(modelId, { voice }).catch(error => error);

      expect(InvalidArgumentError.isInstance(error)).toBe(true);
      expect(error.argument).toBe('voice');
      expect(error.message).toBe(
        `Deepgram voice "${voice}" belongs to "${otherFamily}" and cannot be used with speech model "${modelId}". Use a "${modelId}" voice, or the speech model "${otherFamily}".`,
      );
      expect(requestUrls).toHaveLength(0);
    },
  );

  it.each([
    ['aura', 'es', 'asteria'],
    ['aura-2', 'es', 'thalia'],
    ['flux', 'ja', 'alexis'],
  ])(
    'requires a voice for %s in language %s before any request',
    async (modelId, language, defaultVoice) => {
      await expect(speak(modelId, { language })).rejects.toThrow(
        `Deepgram speech model "${modelId}" requires a \`voice\` to be set for language "${language}": the default voice "${defaultVoice}" is English. Set \`voice\` to a voice that speaks this language.`,
      );
      expect(requestUrls).toHaveLength(0);
    },
  );
});
