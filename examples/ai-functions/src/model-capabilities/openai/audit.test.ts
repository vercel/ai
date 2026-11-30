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

/** A `ws` stand-in that answers client frames like the OpenAI server would. */
function mockServer(reply: (frame: { type?: string }) => unknown[]) {
  return class MockSocket {
    readyState = 0;
    bufferedAmount = 0;
    binaryType = 'nodebuffer';
    onopen: ((event: unknown) => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    onclose: ((event: unknown) => void) | null = null;
    constructor() {
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.({});
        this.emit(reply({ type: 'open' }));
      }, 0);
    }
    emit(frames: unknown[]) {
      for (const frame of frames)
        setTimeout(() => this.onmessage?.({ data: JSON.stringify(frame) }), 0);
    }
    send(data: string) {
      this.emit(reply(JSON.parse(data)));
    }
    close() {
      this.readyState = 3;
    }
  };
}

async function runRealtimeCase(
  modelId: string,
  capability: string,
  caseName: string,
  webSocket: unknown,
) {
  const capture = reportRecorder();
  const warnings: unknown[] = [];
  const context = recordedContext(modelId, capture.record, warnings, {
    webSocket: webSocket as never,
  });
  const result = await mapping[capability][caseName].run(
    context,
    capture.record,
  );
  return {
    outcome: decide(result, warnings),
    exchanges: capture.exchanges,
  };
}

describe('realtime sessions', () => {
  it('completes a Realtime API text turn over a recorded socket', async () => {
    const { outcome, exchanges } = await runRealtimeCase(
      'gpt-realtime',
      'capabilities.realtime.connections',
      'server-websocket-realtime-api',
      mockServer(frame =>
        frame.type === 'open'
          ? [{ type: 'session.created', session: { id: 'sess_1' } }]
          : frame.type === 'session.update'
            ? [{ type: 'session.updated', session: {} }]
            : frame.type === 'response.create'
              ? [
                  {
                    type: 'response.output_text.delta',
                    response_id: 'resp_1',
                    item_id: 'item_1',
                    delta: 'OK',
                  },
                  { type: 'response.done', response: { id: 'resp_1' } },
                ]
              : [],
      ),
    );
    expect(outcome.decision).toBe('supported');
    expect(at(exchanges[0], 'request.websocket')).toBe(
      'wss://api.openai.com/v1/realtime?model=gpt-realtime',
    );
    expect(at(exchanges[0], 'request.clientEvents.0.type')).toBe(
      'session.update',
    );
  });

  it('starts and closes a Live API session', async () => {
    const { outcome } = await runRealtimeCase(
      'gpt-live-1',
      'requestConfig.realtime.finalization',
      'session-close',
      mockServer(frame =>
        frame.type === 'session.start'
          ? [{ type: 'session.started', session: { id: 'sess_1' } }]
          : frame.type === 'session.close'
            ? [
                {
                  type: 'session.closed',
                  session: { id: 'sess_1' },
                  usage: { seconds: 1 },
                  reason: 'client_requested',
                },
              ]
            : [],
      ),
    );
    expect(outcome.decision).toBe('supported');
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
        'capabilities.transcription.streaming',
        'capabilities.realtime.transports',
      ].map(
        path =>
          [path, mapping[path]] as [string, Record<string, CapabilityCase>],
      ),
      caseNames: [
        'responses-generate',
        'chat-generate',
        'dimensions-256',
        'webrtc',
      ],
      out,
      secrets: ['sk-secret'],
      log: line => lines.push(line),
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
      'gpt-realtime | capabilities.realtime.transports | webrtc: manual',
    );
  });
});
