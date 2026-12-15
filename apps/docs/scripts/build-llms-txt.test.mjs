import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { buildLlmsTxt } from './build-llms-txt.mjs';

const writeFixture = files => {
  const dir = mkdtempSync(join(tmpdir(), 'llms-txt-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
};

test('buildLlmsTxt concatenates the raw pages in path order', t => {
  const dir = writeFixture({
    'providers/01-ai-sdk-providers/03-openai.mdx': 'openai',
    'docs/03-ai-sdk-core/05-generating-text.mdx': 'generating text',
    'cookbook/00-guides/01-rag-chatbot.mdx': 'rag',
    // The order is by code unit, so uppercase sorts before lowercase.
    'docs/03-ai-sdk-core/Z.mdx': 'uppercase',
    'docs/03-ai-sdk-core/a.mdx': 'lowercase',
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  assert.equal(
    buildLlmsTxt(dir),
    'rag\ngenerating text\nuppercase\nlowercase\nopenai\n',
  );
});

test('buildLlmsTxt leaves out the pages the previous v4 site left out', t => {
  const dir = writeFixture({
    'cookbook/01-next/10-generate-text.mdx': 'excluded section',
    'docs/03-ai-sdk-core/index.mdx': 'excluded index',
    'docs/03-ai-sdk-core/01-overview.mdx': 'kept',
    'docs/07-reference/01-ai-sdk-core/01-generate-text.mdx': 'excluded reference',
    'docs/.hidden.mdx': 'hidden file',
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  assert.equal(buildLlmsTxt(dir), 'kept\n');
});
