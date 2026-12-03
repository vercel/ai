import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, mkdtemp, readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  safeParseJSON,
  type WebSocketConstructor,
} from '@ai-sdk/provider-utils';
import sharp from 'sharp';
import { mapping } from './capabilities';
import { loadCatalog, main, plan, schedule } from './audit';
import {
  at,
  cells,
  Context,
  failure,
  fixture,
  validateMapping,
  type Status,
} from './observations';
import { clean, folder, timestamp, writeReports, type Result } from './report';
import { opusPackets, stereo } from './audio-fixtures';

globalThis.AI_SDK_LOG_WARNINGS = false;
// No test can accidentally fall through to a real HTTP provider.
globalThis.fetch = async () => {
  throw new Error('Offline test network barrier');
};

async function json(text: string): Promise<unknown> {
  const parsed = await safeParseJSON({ text });
  assert.ok(parsed.success);
  return parsed.value;
}

function response(text: string, extra: Record<string, unknown> = {}) {
  return Response.json({
    id: 'resp_mock',
    object: 'response',
    model: 'grok-4.7',
    created_at: 1700000000,
    status: 'completed',
    output: [
      {
        type: 'message',
        id: 'msg_mock',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
    usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
    ...extra,
  });
}

async function temporary() {
  const base = fileURLToPath(
    new URL('.model-capabilities-audit/', import.meta.url),
  );
  await mkdir(base, { recursive: true });
  return mkdtemp(join(base, 'offline-tests-'));
}

test('source/built projection, both mapping directions, operation membership and negative cells', async () => {
  const catalog = await loadCatalog();
  validateMapping(catalog, mapping);
  const fields = new Set(
    Object.values(catalog).flatMap(e => Object.keys(cells(e))),
  );
  assert.equal(fields.size, Object.keys(mapping).length);
  const rows = schedule(catalog, { models: [], capabilities: [], cases: [] });
  for (const [model, entry] of Object.entries(catalog)) {
    for (const path of Object.keys(cells(entry))) {
      assert.equal(
        rows.filter(r => r.model === model && r.capability === path).length,
        Object.keys(mapping[path]).length,
      );
    }
  }
  assert.ok(
    rows.some(
      r =>
        r.model === 'grok-code-fast-1' &&
        r.capability === 'capabilities.language.inputs.image' &&
        r.evidence === false,
    ),
  );
  assert.ok(
    rows.some(
      r =>
        r.model === '' && r.capability === 'requestConfig.transcription.model',
    ),
  );
  assert.ok(
    rows.some(
      r => r.model === '' && r.capability === 'capabilities.speech.speed',
    ),
  );
  assert.equal(
    new Set(Object.keys(catalog).map(folder)).size,
    Object.keys(catalog).length,
  );
  assert.throws(
    () =>
      validateMapping(
        {
          test: {
            capabilities: { language: { surprise: true, another: false } },
          },
        },
        mapping,
      ),
    /surprise.*another.*Extra:/,
  );
  assert.throws(
    () =>
      schedule(catalog, {
        models: ['missing'],
        capabilities: ['missing'],
        cases: ['missing'],
      }),
    /models.*capabilities.*cases/,
  );
  console.log(
    `Coverage: ${Object.keys(catalog).length} models, ${fields.size} fields, ${plan(rows).cases.length} named cases, ${rows.length} model/case executions.`,
  );
});

test('real public generateText native schema encoding and schema-valid response', async () => {
  const c = new Context(
    'grok-4.7',
    async (_url, init) => {
      const body = await json(String(init?.body));
      assert.equal(at(body, 'text.format.type'), 'json_schema');
      assert.equal(at(body, 'text.format.strict'), true);
      assert.equal(at(body, 'text.format.schema.properties.answer.const'), 7);
      return response('{"answer":7}');
    },
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['capabilities.language.objectGeneration'][
        'responses-native-json-schema'
      ].run!(c)
    ).status,
    'supported',
  );
  assert.equal(at(c.response, 'text'), '{"answer":7}');
  assert.equal(c.traces.length, 1);
  assert.ok(!JSON.stringify(c.traces).includes('offline-test-key'));
});

test('forced function input schema and executed tool result are retained', async () => {
  const c = new Context(
    'grok-4.7',
    async (_url, init) => {
      const body = await json(String(init?.body));
      assert.equal(at(body, 'tools.0.parameters.properties.value.const'), 7);
      return response('', {
        output: [
          {
            type: 'function_call',
            id: 'fc_mock',
            call_id: 'call_mock',
            name: 'echo',
            arguments: '{"value":7}',
            status: 'completed',
          },
        ],
      });
    },
    'offline-test-key',
  );
  const o =
    await mapping['capabilities.language.tools.usage'][
      'responses-function-call'
    ].run!(c);
  assert.equal(o.status, 'supported');
  assert.equal(at(c.response, 'toolCalls.0.input.value'), 7);
  assert.equal(at(c.response, 'toolResults.0.output.echoed'), 7);
});

test('audio URL is deliberately retained by public download override; inline audio refusal remains separate', async () => {
  const c = new Context(
    'grok-4.7',
    async (_url, init) => {
      const body = await json(String(init?.body));
      assert.equal(at(body, 'input.0.content.1.type'), 'input_file');
      assert.match(
        String(at(body, 'input.0.content.1.file_url')),
        /52a423fb060fb6526ca0d53655c2508aa33f3564.*galileo\.mp3$/,
      );
      return response('A mock transcription.');
    },
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['capabilities.language.inputs.audio'][
        'responses-audio-file-url'
      ].run!(c)
    ).status,
    'accepted',
  );
  const d = new Context('grok-4.7', globalThis.fetch, 'offline-test-key');
  try {
    await mapping['capabilities.language.inputs.audio'][
      'responses-inline-audio'
    ].run!(d);
    assert.fail('inline non-image bytes should be refused by this SDK');
  } catch (error) {
    assert.equal(failure(error, d).status, 'sdk-interference');
    assert.equal(d.traces.length, 0);
  }
});

test('continuation uses actual prior ID and retains both assembled turns', async () => {
  let calls = 0;
  const c = new Context(
    'grok-4.7',
    async (_url, init) => {
      calls++;
      if (calls === 1) return response('OK', { id: 'resp_first' });
      assert.equal(
        at(await json(String(init?.body)), 'previous_response_id'),
        'resp_first',
      );
      return response('cobalt-orchid-739', { id: 'resp_second' });
    },
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['providerOptions.language.previousResponseId'][
        'responses-continue-stored-response'
      ].run!(c)
    ).status,
    'supported',
  );
  assert.equal(c.traces.length, 2);
  assert.equal(at(c.traces[0].response, 'text'), 'OK');
  assert.equal(at(c.traces[1].response, 'text'), 'cobalt-orchid-739');
});

test('portable effort downgrade and deprecated summary omission are SDK interference', async () => {
  const c = new Context(
    'grok-4.7',
    async () => response('323'),
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['capabilities.language.reasoning.portableEfforts'][
        'responses-portable-none'
      ].run!(c)
    ).status,
    'sdk-interference',
  );
  assert.equal(at(c.body, 'reasoning.effort'), 'low');
  const d = new Context(
    'grok-4.7',
    async () => response('323'),
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['providerOptions.language.reasoningSummary'][
        'responses-deprecated-summary'
      ].run!(d)
    ).status,
    'sdk-interference',
  );
  assert.equal(at(d.body, 'reasoning.summary'), undefined);
});

test('acceptance is not behavior proof; logprobs need actual raw response evidence', async () => {
  const c = new Context(
    'grok-4.7',
    async () => response('apple'),
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['capabilities.language.sampling.temperature'][
        'responses-temperature-default-reasoning'
      ].run!(c)
    ).status,
    'accepted',
  );
  assert.equal(at(c.body, 'temperature'), 0.2);
  const d = new Context(
    'grok-4.7',
    async () => response('hello'),
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['providerOptions.language.logprobs'][
        'responses-provider-logprobs'
      ].run!(d)
    ).status,
    'inconclusive',
  );
  const e = new Context(
    'grok-4.7',
    async () =>
      response('hello', {
        output: [
          {
            type: 'message',
            id: 'msg_mock',
            role: 'assistant',
            status: 'completed',
            content: [
              {
                type: 'output_text',
                text: 'hello',
                annotations: [],
                logprobs: [{ token: 'hello', logprob: -0.2 }],
              },
            ],
          },
        ],
      }),
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['providerOptions.language.logprobs'][
        'responses-provider-logprobs'
      ].run!(e)
    ).status,
    'supported',
  );
});

test('public streamText SSE assembly and native structured-output encoding', async () => {
  const c = new Context(
    'grok-4.7',
    async (_url, init) => {
      const body = await json(String(init?.body));
      assert.equal(at(body, 'stream'), true);
      assert.equal(at(body, 'text.format.type'), 'json_schema');
      const events = [
        {
          type: 'response.created',
          response: {
            id: 'resp_mock',
            object: 'response',
            output: [],
            model: 'grok-4.7',
            created_at: 1700000000,
          },
        },
        {
          type: 'response.output_item.added',
          output_index: 0,
          item: {
            type: 'message',
            id: 'msg_mock',
            role: 'assistant',
            status: 'in_progress',
            content: [],
          },
        },
        {
          type: 'response.content_part.added',
          item_id: 'msg_mock',
          output_index: 0,
          content_index: 0,
          part: { type: 'output_text', text: '', annotations: [] },
        },
        {
          type: 'response.output_text.delta',
          item_id: 'msg_mock',
          output_index: 0,
          content_index: 0,
          delta: '{"answer":7}',
        },
        {
          type: 'response.output_text.done',
          item_id: 'msg_mock',
          output_index: 0,
          content_index: 0,
          text: '{"answer":7}',
        },
        {
          type: 'response.output_item.done',
          output_index: 0,
          item: {
            type: 'message',
            id: 'msg_mock',
            role: 'assistant',
            status: 'completed',
            content: [
              { type: 'output_text', text: '{"answer":7}', annotations: [] },
            ],
          },
        },
        {
          type: 'response.completed',
          response: {
            id: 'resp_mock',
            object: 'response',
            output: [],
            model: 'grok-4.7',
            created_at: 1700000000,
            status: 'completed',
            usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
          },
        },
      ];
      return new Response(
        events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') +
          'data: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['capabilities.language.objectGeneration'][
        'responses-stream-native-json-schema'
      ].run!(c)
    ).status,
    'supported',
  );
  assert.equal(at(c.response, 'text'), '{"answer":7}');
});

test('language streaming probes abort stalled Responses streams and allow the next probe', async t => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  for (const [capability, name] of [
    [
      'capabilities.language.objectGeneration',
      'responses-stream-native-json-schema',
    ],
    ['capabilities.language.tools.streaming', 'responses-stream-function-call'],
    [
      'capabilities.language.reasoning.support',
      'responses-stream-default-reasoning',
    ],
  ]) {
    await t.test(name, { timeout: 1000 }, async t => {
      const deadline = t.mock.method(
        AbortSignal,
        'timeout',
        (milliseconds: number) => {
          assert.equal(milliseconds, 120000);
          return timeout(20);
        },
      );
      // Keep the event loop alive for the unref'ed AbortSignal timeout.
      const keepAlive = setTimeout(() => {}, 2000);
      t.after(() => clearTimeout(keepAlive));
      const c = new Context(
        'grok-4.7',
        async () =>
          new Response(new ReadableStream(), {
            headers: { 'content-type': 'text/event-stream' },
          }),
        'offline-test-key',
      );
      const observation = await mapping[capability][name].run!(c).catch(error =>
        failure(error, c),
      );
      assert.equal(deadline.mock.callCount(), 1);
      assert.equal(observation.status, 'inconclusive');
      assert.match(observation.reason ?? '', /timeout/i);

      const next = new Context(
        'grok-4.7',
        async () => response('{"answer":7}'),
        'offline-test-key',
      );
      assert.equal(
        (
          await mapping['capabilities.language.objectGeneration'][
            'responses-native-json-schema'
          ].run!(next)
        ).status,
        'supported',
      );
    });
  }
});

test('image fixture is decodable; output format request is checked against actual decoded bytes', async () => {
  const png = await fixture('comic-cat.png');
  const m = await sharp(png).metadata();
  assert.equal(m.format, 'png');
  assert.ok((m.width ?? 0) > 0 && (m.height ?? 0) > 0);
  const mask = await sharp(await fixture('comic-cat-mask-1.png')).metadata();
  assert.equal(mask.width, m.width);
  assert.equal(mask.height, m.height);
  const c = new Context(
    'grok-imagine-image-2.0',
    async (_url, init) => {
      assert.equal(at(await json(String(init?.body)), 'output_format'), 'png');
      return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    },
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['providerOptions.image.output_format']['image-output-png']
        .run!(c)
    ).status,
    'supported',
  );
  assert.equal(at(c.response, 'format'), 'png');
  const d = new Context(
    'grok-imagine-image-2.0',
    async () => Response.json({ data: [{ b64_json: png.toString('base64') }] }),
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['providerOptions.image.output_format']['image-output-jpeg']
        .run!(d)
    ).status,
    'inconclusive',
  );
});

test('multipart repeated fields, file omission, named model and timestamp results', async () => {
  const c = new Context(
    'grok-voice-transcribe-2.0',
    async (_url, init) => {
      assert.ok(init?.body instanceof FormData);
      assert.equal([...init.body.keys()].at(-1), 'file');
      assert.deepEqual(init.body.getAll('keyterm'), ['Galileo', 'Jupiter']);
      assert.equal(init.body.get('model'), 'grok-voice-transcribe-2.0');
      return Response.json({
        text: 'Galileo visited Jupiter.',
        language: 'en',
        duration: 2,
        words: [{ text: 'Galileo', start: 0, end: 1 }],
      });
    },
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['providerOptions.transcription.keyterm'][
        'transcribe-keyterm-bias'
      ].run!(c)
    ).status,
    'accepted',
  );
  assert.match(
    String(at(c.body, 'file')),
    /^\[file omitted: audio\/mpeg, \d+ bytes\]$/,
  );
  const d = new Context(
    '',
    async () =>
      Response.json({
        text: 'Hello',
        language: 'en',
        duration: 1,
        words: [{ text: 'Hello', start: 0, end: 1 }],
      }),
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['capabilities.transcription.wordTimestamps'][
        'transcribe-word-timings'
      ].run!(d)
    ).status,
    'supported',
  );
  assert.equal(at(d.body, 'model'), undefined);
});

test('speech timestamp envelope and conditional bitRate omission', async () => {
  const png = await fixture('comic-cat.png'); // Mock envelope bytes, not a claimed real speech fixture.
  const c = new Context(
    '',
    async (_url, init) => {
      assert.equal(at(await json(String(init?.body)), 'with_timestamps'), true);
      return Response.json({
        audio: png.toString('base64'),
        content_type: 'audio/mpeg',
        duration: 1,
        audio_timestamps: {
          graph_chars: Array.from('Hello world.'),
          graph_times: Array.from('Hello world.', (_, i) => [
            i / 12,
            (i + 1) / 12,
          ]),
        },
      });
    },
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['providerOptions.speech.withTimestamps'][
        'speech-character-timestamps'
      ].run!(c)
    ).status,
    'supported',
  );
  const d = new Context(
    '',
    async () => new Response(new Uint8Array([1, 2, 3])),
    'offline-test-key',
  );
  assert.equal(
    (
      await mapping['providerOptions.speech.bitRate'][
        'speech-wav-bit-rate-negative'
      ].run!(d)
    ).status,
    'sdk-interference',
  );
  assert.equal(at(d.body, 'output_format.bit_rate'), undefined);
});

test('fixture packet parser validates Ogg Opus; stereo interleaving preserves samples', async () => {
  const packets = await opusPackets();
  assert.ok(packets.length > 10);
  assert.ok(packets.every(p => p.length > 0));
  const audio = await fixture('galileo.mp3');
  assert.ok(audio.length > 1000);
  // MP3 fixture starts with ID3 metadata or a valid MPEG sync header.
  assert.ok(
    audio.toString('ascii', 0, 3) === 'ID3' ||
      (audio[0] === 255 && (audio[1] & 224) === 224),
  );
  assert.deepEqual(
    [...stereo(new Uint8Array([1, 2, 3, 4]))],
    [1, 2, 1, 2, 3, 4, 3, 4],
  );
});

test('public streamTranscription uses header-capable recorded WebSocket and assembles final text', async () => {
  class MockSocket {
    readyState = 0;
    bufferedAmount = 0;
    onopen: ((event: unknown) => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    onclose: ((event: unknown) => void) | null = null;
    constructor(
      url: string | URL,
      _protocols?: string | string[],
      options?: { headers?: Record<string, string | undefined> },
    ) {
      assert.equal(new URL(url).pathname, '/v1/stt');
      assert.equal(options?.headers?.authorization, 'Bearer offline-test-key');
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.({});
        this.message({ type: 'transcript.created' });
        this.message({
          type: 'transcript.partial',
          text: 'Hello from the mock.',
          is_final: true,
          speech_final: true,
        });
        this.message({ type: 'transcript.done', text: '', duration: 1 });
      }, 0);
    }
    message(value: unknown) {
      this.onmessage?.({ data: JSON.stringify(value) });
    }
    send(_data: string | Uint8Array | ArrayBuffer) {}
    close() {
      this.readyState = 3;
    }
  }
  const c = new Context(
    'grok-voice-transcribe-2.0',
    globalThis.fetch,
    'offline-test-key',
    MockSocket as WebSocketConstructor,
  );
  assert.equal(
    (
      await mapping['capabilities.transcription.streaming'][
        'stream-transcription-opus'
      ].run!(c)
    ).status,
    'supported',
  );
  assert.equal(at(c.response, 'text'), 'Hello from the mock.');
  assert.equal(at(c.body, 'query.encoding'), 'opus');
  assert.equal(at(c.body, 'query.model'), 'grok-voice-transcribe-2.0');
  assert.ok(!JSON.stringify(c.traces).includes('offline-test-key'));
});

test('provider failures stay review-required or blocked; SDK refusals are not unsupported', async () => {
  const c = new Context(
    'grok-4.7',
    async () =>
      Response.json(
        { error: { message: 'This combination is invalid.' } },
        { status: 400 },
      ),
    'offline-test-key',
  );
  try {
    await mapping['providerOptions.language.minP']['responses-min-p'].run!(c);
    assert.fail('must reject');
  } catch (error) {
    const result = failure(error, c);
    assert.equal(result.status, 'review-required');
    assert.match(result.reason ?? '', /This combination is invalid/);
  }
  for (const statusCode of [401, 403, 404, 408, 409, 429, 500, 503]) {
    assert.equal(
      failure(
        { name: 'AI_APICallError', statusCode, message: 'provider error' },
        c,
      ).status,
      'blocked',
    );
  }
  assert.equal(
    failure(
      {
        name: 'AI_RetryError',
        lastError: { statusCode: 429, message: 'quota' },
      },
      c,
    ).status,
    'blocked',
  );
  assert.equal(
    failure(
      {
        name: 'AI_UnsupportedFunctionalityError',
        message: 'inline audio refused',
      },
      c,
    ).status,
    'sdk-interference',
  );
  assert.equal(failure(new Error('transport broke'), c).status, 'inconclusive');
});

test('reports preserve every status, separate folders, redact secrets and omit debug metadata', async () => {
  const out = await temporary();
  const statuses: Status[] = [
    'supported',
    'accepted',
    'sdk-interference',
    'inconclusive',
    'review-required',
    'blocked',
    'manual',
    'unsupported',
  ];
  const entries: Result[] = statuses.map(status => ({
    model: 'grok-4.7',
    capability: 'test',
    case: status,
    status,
    reason: 'A long review reason '.repeat(20),
    request: {
      headers: { authorization: 'Bearer never-record' },
      image: 'data:image/png;base64,AAAA',
      apiKey: 'never-record',
      previous_response_id: 'resp_context',
    },
    response: {
      text: 'hello '.repeat(50),
      usage: { tokens: 5 },
      reasoningEncryptedContent: 'opaque',
    },
    followUps: [
      { request: { model: 'grok-4.7' }, response: { text: 'continued' } },
    ],
  }));
  await writeReports(out, 'grok-4.7', entries);
  await writeReports(out, 'other/model', [
    { ...entries[0], model: 'other/model' },
  ]);
  const text = await readFile(join(out, 'grok-4.7/results.json'), 'utf8');
  assert.ok(!/never-record|data:image|opaque"|tokens/.test(text));
  const results = await json(text);
  assert.deepEqual(
    (results as Result[]).map(r => r.status),
    statuses,
  );
  assert.equal(typeof at(results, '1.reason'), 'string');
  assert.equal(at(results, '0.request.previous_response_id'), 'resp_context');
  const reviews = await json(
    await readFile(join(out, 'grok-4.7/review.json'), 'utf8'),
  );
  assert.equal((reviews as unknown[]).length, 6);
  assert.equal(
    at(
      await json(await readFile(join(out, 'other_model/results.json'), 'utf8')),
      '0.model',
    ),
    'other/model',
  );
  assert.deepEqual((await readdir(join(out, 'grok-4.7'))).sort(), [
    'results.json',
    'review.json',
  ]);
  assert.equal(timestamp(new Date(2026, 0, 2, 3, 4, 5)), '2026-01-02T03:04:05');
  assert.equal(folder(''), '_default');
  assert.equal(clean('Bearer synthetic'), 'Bearer [redacted]');
});

test('CLI --run combined with preview remains offline and dry-run plan has per-model cases', async () => {
  const out = await temporary();
  const oldLog = console.log;
  const logs: string[] = [];
  console.log = (...args: unknown[]) => {
    logs.push(args.join(' '));
  };
  try {
    await main([
      '--run',
      '--list',
      '--model',
      'grok-4.7',
      '--case',
      'responses-effort-high',
    ]);
    await main([
      '--show-code',
      '--model',
      'grok-4.7',
      '--case',
      'responses-effort-high',
    ]);
    await main([
      '--dry-run',
      '--out',
      out,
      '--model',
      'grok-4.7',
      '--model',
      'grok-3',
      '--capability',
      'providerOptions.language.minP',
    ]);
  } finally {
    console.log = oldLog;
  }
  assert.ok(logs.some(line => line.includes('generateText')));
  const p = await json(await readFile(join(out, 'plan.json'), 'utf8'));
  assert.deepEqual(at(p, 'models'), ['grok-4.7', 'grok-3']);
  assert.deepEqual(at(p, 'cases.0.models'), ['grok-4.7', 'grok-3']);
  assert.deepEqual(await readdir(out), ['plan.json']);
});
