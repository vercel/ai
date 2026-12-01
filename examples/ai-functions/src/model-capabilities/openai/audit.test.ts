import { openaiModelCatalog } from '@ai-sdk/openai/internal';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { recordedContext, runAudit, validateMapping } from './audit';
import { capabilityChecks, type CapabilityCase } from './capabilities';
import { at, decide } from './observations';
import { formatResult, prettyJSON, reportRecorder } from './report';
import { createRateLimiter } from './rate-limit';

// Offline checks only: every provider response below is a mocked fetch.
const repositoryRoot = fileURLToPath(
  new URL('../../../../../', import.meta.url),
);
const mapping: Record<
  string,
  Record<string, CapabilityCase>
> = capabilityChecks;

function responsesBody(text: string) {
  return {
    id: 'resp_audit',
    object: 'response',
    created_at: 1741257730,
    status: 'completed',
    error: null,
    incomplete_details: null,
    model: 'gpt-4o',
    output: [
      {
        id: 'msg_audit',
        type: 'message',
        status: 'completed',
        role: 'assistant',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
    usage: {
      input_tokens: 1,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: 1,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: 2,
    },
  };
}

function mockFetch(
  respond: (path: string, request: Request) => Response,
): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    return respond(new URL(request.url).pathname, request);
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

async function runCase(
  modelId: string,
  capability: string,
  caseName: string,
  fetchImplementation: typeof fetch,
) {
  const capture = reportRecorder();
  const warnings: unknown[] = [];
  const context = recordedContext(modelId, capture.record, warnings, {
    fetch: fetchImplementation,
    rateLimit: createRateLimiter({ requestIntervalMs: 0, log: () => {} }),
  });
  const result = await mapping[capability][caseName].run(
    context,
    capture.record,
  );
  warnings.push(...(result.warnings ?? []));
  return {
    result,
    outcome: decide(result, warnings),
    report: formatResult({
      model: modelId,
      capability,
      caseName,
      outcome: decide(result, warnings),
      exchanges: capture.exchanges,
      checks: result,
      warnings,
    }),
  };
}

describe('mapping', () => {
  it('maps every catalog field and nothing else', () => {
    expect(() => validateMapping(openaiModelCatalog)).not.toThrow();
  });

  it('reports every missing and extra mapping at once', () => {
    const { 'capabilities.speech.instructions': _, ...partial } = mapping;
    expect(() =>
      validateMapping(
        {
          model: { capabilities: { speech: { instructions: true, extra: 1 } } },
        },
        partial,
      ),
    ).toThrow(
      /Unmapped catalog field: capabilities.speech.instructions[\s\S]*Unmapped catalog field: capabilities.speech.extra/,
    );
  });

  it('cites sources that exist', () => {
    const missing = Object.values(mapping)
      .flatMap(cases => Object.values(cases))
      .flatMap(definition => definition.sources)
      .filter(source => !existsSync(join(repositoryRoot, source)));
    expect(missing).toEqual([]);
  });
});

describe('request encoding and classification', () => {
  it('recovers from more 429s than the SDK retry limit and records every attempt', async () => {
    let attempts = 0;
    const { outcome, report } = await runCase(
      'gpt-4o',
      'capabilities.language.inputs.image',
      'responses-generate',
      mockFetch(() => {
        if (++attempts <= 3)
          return json(
            {
              error: {
                message: 'Please try again in 0ms.',
                type: 'tokens',
                code: 'rate_limit_exceeded',
              },
            },
            429,
          );
        return json(responsesBody('Cat.'));
      }),
    );
    expect(attempts).toBe(4);
    expect(outcome.decision).toBe('supported');
    expect(report.followUps).toHaveLength(3);
    expect(at(report.response, 'error.status')).toBe(429);
    expect(at(report.followUps?.[2].response, 'text')).toBe('Cat.');
  });

  it('recovers a streamed case after an HTTP 429', async () => {
    let attempts = 0;
    const events = [
      {
        type: 'response.created',
        response: {
          id: 'r1',
          created_at: 1,
          model: 'gpt-4o',
          status: 'in_progress',
        },
      },
      {
        type: 'response.output_item.added',
        output_index: 0,
        item: {
          type: 'message',
          id: 'msg1',
          role: 'assistant',
          status: 'in_progress',
          content: [],
        },
      },
      {
        type: 'response.output_text.delta',
        item_id: 'msg1',
        output_index: 0,
        content_index: 0,
        delta: 'Cat.',
      },
      { type: 'response.completed', response: { incomplete_details: null } },
    ];
    const { outcome } = await runCase(
      'gpt-4o',
      'capabilities.language.inputs.image',
      'responses-stream',
      mockFetch(() =>
        ++attempts === 1
          ? json(
              {
                error: {
                  message: 'Please try again in 0ms.',
                  code: 'rate_limit_exceeded',
                },
              },
              429,
            )
          : new Response(
              events
                .map(event => `data: ${JSON.stringify(event)}\n\n`)
                .join(''),
              { headers: { 'content-type': 'text/event-stream' } },
            ),
      ),
    );
    expect(attempts).toBe(2);
    expect(outcome.decision).toBe('supported');
  });

  it('does not count rate-limit retries as extra image-generation calls', async () => {
    let attempts = 0;
    const { outcome } = await runCase(
      'gpt-image-1',
      'capabilities.image.maxImagesPerCall',
      '2-images',
      mockFetch(() =>
        ++attempts === 1
          ? json(
              {
                error: {
                  message: 'Please try again in 0ms.',
                  code: 'rate_limit_exceeded',
                },
              },
              429,
            )
          : json({
              created: 1,
              data: [{ b64_json: 'YQ==' }, { b64_json: 'Yg==' }],
            }),
      ),
    );
    expect(attempts).toBe(2);
    expect(outcome.decision).toBe('supported');
  });

  it('verifies an image request and answer', async () => {
    const { outcome, report } = await runCase(
      'gpt-4o',
      'capabilities.language.inputs.image',
      'responses-generate',
      mockFetch(() => json(responsesBody('Cat.'))),
    );
    expect(outcome.decision).toBe('supported');
    expect(at(report.request, 'model')).toBe('gpt-4o');
    expect(
      prettyJSON(report.request).includes('image/png data URL omitted'),
    ).toBe(true);
  });

  it('requires native json_schema encoding for structured output', async () => {
    const { result, outcome } = await runCase(
      'gpt-4o',
      'capabilities.language.objectGeneration',
      'chat-generate',
      mockFetch(() =>
        json({
          id: 'chatcmpl-audit',
          object: 'chat.completion',
          created: 1,
          model: 'gpt-4o',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: '{"answer":42}' },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      ),
    );
    expect(result.requestChecks['Native JSON schema format']).toBe(true);
    expect(outcome.decision).toBe('supported');
  });

  it('reports SDK interference when the SDK drops a requested setting', async () => {
    const { outcome, report } = await runCase(
      'gpt-4o',
      'capabilities.language.reasoning.efforts',
      'low',
      mockFetch(() => json(responsesBody('27720'))),
    );
    expect(outcome.decision).toBe('sdk-interference');
    expect(report.reason).toContain('reasoningEffort is not supported');
  });

  it('does not count answer citations as web search action sources', async () => {
    const searchResponse = (sources?: unknown[]) => ({
      ...responsesBody(''),
      output: [
        {
          id: 'ws_audit',
          type: 'web_search_call',
          status: 'completed',
          action: {
            type: 'search',
            query: 'OpenAI API docs',
            ...(sources ? { sources } : {}),
          },
        },
        {
          id: 'msg_audit',
          type: 'message',
          status: 'completed',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: 'See the docs.',
              annotations: [
                {
                  type: 'url_citation',
                  url: 'https://platform.openai.com/docs',
                  title: 'OpenAI docs',
                  start_index: 0,
                  end_index: 3,
                },
              ],
            },
          ],
        },
      ],
    });
    const citationsOnly = await runCase(
      'gpt-4o',
      'providerOptions.language.includeWebSearchSources',
      'enabled',
      mockFetch(() => json(searchResponse())),
    );
    expect(citationsOnly.result.behaviorChecks['Action sources returned']).toBe(
      false,
    );
    expect(citationsOnly.outcome.decision).toBe('inconclusive');

    const withActionSources = await runCase(
      'gpt-4o',
      'providerOptions.language.includeWebSearchSources',
      'enabled',
      mockFetch(() =>
        json(
          searchResponse([
            { type: 'url', url: 'https://platform.openai.com/docs' },
          ]),
        ),
      ),
    );
    expect(withActionSources.outcome.decision).toBe('supported');

    const disabled = await runCase(
      'gpt-4o',
      'providerOptions.language.includeWebSearchSources',
      'disabled',
      mockFetch(() => json(searchResponse())),
    );
    expect(disabled.outcome.decision).toBe('supported');
  });

  it('classifies an acceptance-only setting as accepted', async () => {
    const { outcome } = await runCase(
      'gpt-4o',
      'providerOptions.language.metadata',
      'audit-tag',
      mockFetch(() => json(responsesBody('OK'))),
    );
    expect(outcome.decision).toBe('accepted');
  });

  it('records multipart transcription fields', async () => {
    const { result, report } = await runCase(
      'whisper-1',
      'requestConfig.transcription.responseFormat',
      'verbose_json',
      mockFetch(() =>
        json({
          text: 'Galileo was an American robotic space program.',
          language: 'english',
          duration: 3,
          segments: [],
        }),
      ),
    );
    expect(result.requestChecks['verbose_json requested']).toBe(true);
    expect(at(report.request, 'file')).toMatch(
      /^\[file omitted: audio\/mpeg, \d+ bytes\]$/,
    );
  });
});

describe('runner output', () => {
  it('writes separate model folders and preserves statuses', async () => {
    const out = await mkdtemp(join(tmpdir(), 'openai-audit-'));
    const lines: string[] = [];
    await runAudit({
      catalog: openaiModelCatalog as never,
      modelIds: ['gpt-4o', 'text-embedding-3-small', 'gpt-realtime'],
      selected: [
        'capabilities.language.inputs.image',
        'capabilities.embedding.customDimensions',
        'capabilities.realtime.transports',
      ].map(
        path =>
          [path, mapping[path]] as [string, Record<string, CapabilityCase>],
      ),
      caseNames: [
        'responses-generate',
        'chat-generate',
        'dimensions-256',
        'manual',
      ],
      out,
      secrets: ['sk-secret'],
      log: line => lines.push(line),
      requestIntervalMs: 0,
      transport: {
        fetch: mockFetch((path, request) => {
          if (path.endsWith('/embeddings'))
            return json({
              object: 'list',
              data: [{ object: 'embedding', index: 0, embedding: [0.1, 0.2] }],
              model: 'text-embedding-3-small',
              usage: { prompt_tokens: 1, total_tokens: 1 },
            });
          if (path.endsWith('/chat/completions'))
            return json(
              {
                error: {
                  message: 'Invalid image (sk-secret).',
                  type: 'invalid_request_error',
                },
              },
              400,
            );
          expect(request.method).toBe('POST');
          return json(responsesBody('Cat.'));
        }),
      },
    });

    expect((await readdir(out)).sort()).toEqual([
      'gpt-4o',
      'gpt-realtime',
      'text-embedding-3-small',
    ]);
    const read = async (model: string, file: string) =>
      JSON.parse(await readFile(join(out, model, file), 'utf8'));

    const gpt = await read('gpt-4o', 'results.json');
    expect(
      gpt.map((r: { case: string; status: string }) => [r.case, r.status]),
    ).toEqual([
      ['responses-generate', 'supported'],
      ['chat-generate', 'review-required'],
    ]);
    const gptReview = await read('gpt-4o', 'review.json');
    expect(gptReview).toEqual([
      {
        model: 'gpt-4o',
        capability: 'capabilities.language.inputs.image',
        case: 'chat-generate',
        status: 'review-required',
        reason: 'HTTP 400: Invalid image ([REDACTED]).',
      },
    ]);

    const embedding = await read('text-embedding-3-small', 'results.json');
    expect(embedding).toHaveLength(1);
    expect(embedding[0].status).toBe('inconclusive');
    expect(embedding[0].reason).toBe('Not verified: Vector has 256 values.');

    const realtime = await read('gpt-realtime', 'review.json');
    expect(realtime.map((r: { status: string }) => r.status)).toEqual([
      'manual',
    ]);

    expect(lines).toContain(
      'gpt-4o | capabilities.language.inputs.image | responses-generate: supported',
    );
    expect(lines).toContain(
      'gpt-realtime | capabilities.realtime.transports | manual: manual',
    );
  });
});
