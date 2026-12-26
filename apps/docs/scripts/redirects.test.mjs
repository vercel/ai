import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import 'next/dist/server/node-environment-baseline.js';
import {
  getRedirectUrl,
  unstable_getResponseFromNextConfig,
} from 'next/experimental/testing/server.js';

const source = await readFile(
  new URL('../lib/legacy-redirects.ts', import.meta.url),
  'utf8',
);
const { legacyRedirects } = await import(
  `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString('base64')}`
);
const redirects = new Map(legacyRedirects.map(redirect => [redirect.source, redirect]));

test('legacy redirects preserve representative production destinations', () => {
  for (const [source, destination, permanent] of [
    ['/docs', '/docs/introduction', true],
    ['/docs/guides/rag-chatbot', '/cookbook/guides/rag-chatbot', true],
    ['/docs/ai-core/generate-text', '/docs/ai-sdk-core/generate-text', true],
    ['/docs/api-reference/use-chat', '/docs/reference/ai-sdk-ui/use-chat', true],
    ['/docs/fundamentals/prompts', '/docs/foundations/prompts', true],
    ['/providers/legacy-providers/fireworks', '/providers/ai-sdk-providers/fireworks', true],
    [
      '/docs/providers/ai-sdk-providers/google-geneative-ai',
      '/providers/ai-sdk-providers/google',
      true,
    ],
    ['/api/object', '/docs/reference/ai-sdk-ui/use-object', true],
    ['/getting-started/nextjs-app-router', '/docs/getting-started/nextjs-app-router', true],
    ['/repo', 'https://github.com/vercel/ai', false],
    ['/stream-data', '/docs/reference/ai-sdk-ui/stream-data', true],
  ]) {
    assert.deepEqual(redirects.get(source), { source, destination, permanent });
  }
});

test('evaluation URLs permanently redirect to decision pages and preserve query parameters', async () => {
  for (const [source, destination] of [
    ['/docs/ai-sdk-core/evaluation', '/docs/ai-sdk-core/decisions'],
    ['/docs/reference/ai-sdk-core/evaluate', '/docs/reference/ai-sdk-core/decide'],
    [
      '/docs/reference/ai-sdk-errors/ai-evaluation-unsupported-question-type-error',
      '/docs/reference/ai-sdk-errors/ai-decision-unsupported-question-type-error',
    ],
  ]) {
    const response = await unstable_getResponseFromNextConfig({
      url: `https://ai-sdk.dev${source}?ref=bookmark`,
      nextConfig: { redirects: () => legacyRedirects },
    });
    assert.equal(response.status, 308);
    assert.equal(getRedirectUrl(response), `https://ai-sdk.dev${destination}?ref=bookmark`);
  }
});

test('the stream translate reference URL permanently redirects to the stream speech translation page and preserves query parameters', async () => {
  const response = await unstable_getResponseFromNextConfig({
    url: 'https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-translate?ref=bookmark',
    nextConfig: { redirects: () => legacyRedirects },
  });
  assert.equal(response.status, 308);
  assert.equal(
    getRedirectUrl(response),
    'https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-speech-translation?ref=bookmark',
  );
});

test('the stream transcribe reference URL permanently redirects to the stream transcription page and preserves query parameters', async () => {
  const response = await unstable_getResponseFromNextConfig({
    url: 'https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-transcribe?ref=bookmark',
    nextConfig: { redirects: () => legacyRedirects },
  });
  assert.equal(response.status, 308);
  assert.equal(
    getRedirectUrl(response),
    'https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-transcription?ref=bookmark',
  );
});

test('the Azure Durable Task agents URL permanently redirects to the adapters page and preserves query parameters', async () => {
  for (const [source, destination] of [
    ['/docs/agents/azure-durable-task', '/providers/adapters/azure-durable-task'],
    ['/docs/agents/azure-durable-task.md', '/providers/adapters/azure-durable-task.md'],
  ]) {
    const response = await unstable_getResponseFromNextConfig({
      url: `https://ai-sdk.dev${source}?ref=bookmark`,
      nextConfig: { redirects: () => legacyRedirects },
    });
    assert.equal(response.status, 308);
    assert.equal(getRedirectUrl(response), `https://ai-sdk.dev${destination}?ref=bookmark`);
  }
});

test('legacy redirects are unique and cannot capture live or migrated routes', () => {
  assert.equal(legacyRedirects.length, 290);
  assert.equal(redirects.size, legacyRedirects.length);

  for (const source of [
    '/api/chat',
    '/api/search',
    '/playground',
    '/play',
    '/prompt',
    '/s/:path*',
    '/user',
  ]) {
    assert.equal(redirects.has(source), false);
  }
});
