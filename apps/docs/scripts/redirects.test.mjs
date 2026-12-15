import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
// Initialize the Next.js runtime globals before loading its testing utilities.
import 'next/dist/server/node-environment-baseline.js';
import {
  getRedirectUrl,
  unstable_getResponseFromNextConfig,
} from 'next/experimental/testing/server.js';

const source = await readFile(
  new URL('../lib/redirects.ts', import.meta.url),
  'utf8',
);
const { archivedRedirects } = await import(
  `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString('base64')}`
);

const origin = 'https://v4.ai-sdk.dev';
const responseFor = path =>
  unstable_getResponseFromNextConfig({
    url: `${origin}${path}`,
    nextConfig: { redirects: () => archivedRedirects },
  });

// Statuses and destinations recorded from the previous v4 site.
test('redirects keep the status and destination of the previous v4 site', async () => {
  for (const [path, status, destination] of [
    ['/docs', 308, '/docs/introduction'],
    ['/providers', 308, '/providers/ai-sdk-providers'],
    ['/docs/guides', 308, '/cookbook/guides'],
    ['/docs/guides/rag-chatbot', 308, '/cookbook/guides/rag-chatbot'],
    ['/examples', 307, '/cookbook'],
    ['/cookbook/next', 307, '/cookbook/next/generate-text'],
    ['/cookbook/api-servers', 307, '/cookbook/api-servers/node-http-server'],
    ['/api/chat', 308, '/docs/reference/ai-sdk-ui/use-chat#usechat'],
    [
      '/docs/ai-sdk-ui/smooth-stream-japanese',
      308,
      '/docs/reference/ai-sdk-core/smooth-stream',
    ],
  ]) {
    const response = await responseFor(path);
    assert.equal(response.status, status, path);
    assert.equal(getRedirectUrl(response), `${origin}${destination}`, path);
  }
});

test('redirects to other sites keep their destination', async () => {
  for (const [path, status, destination] of [
    ['/model-library', 308, 'https://vercel.com/docs/ai-gateway'],
    ['/playground', 308, 'https://ai-sdk.dev/playground'],
    ['/playground/s/abc', 308, 'https://ai-sdk.dev/playground/s/abc'],
  ]) {
    const response = await responseFor(path);
    assert.equal(response.status, status, path);
    assert.equal(getRedirectUrl(response), destination, path);
  }
});

test('the first matching redirect wins', async () => {
  // `/s/:path*` precedes the literal `/s/ai-sdk-core/settings`.
  const response = await responseFor('/s/ai-sdk-core/settings');
  assert.equal(response.status, 307);
  assert.equal(
    getRedirectUrl(response),
    `${origin}/playground/s/ai-sdk-core/settings`,
  );
});

test('every destination is absolute or root-relative', () => {
  for (const { source, destination } of archivedRedirects) {
    assert.match(destination, /^(\/|https:\/\/)/, source);
  }
});

test('pages without a redirect are not redirected', async () => {
  for (const path of ['/docs/introduction', '/cookbook', '/llms.txt']) {
    const response = await responseFor(path);
    assert.equal(response.status, 200, path);
    assert.equal(getRedirectUrl(response), null, path);
  }
});
