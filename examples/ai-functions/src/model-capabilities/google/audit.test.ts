import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { parseJSON } from '@ai-sdk/provider-utils';
import { capabilities, fixture } from './capabilities';
import {
  loadCatalog,
  options,
  plan,
  validateMapping,
  localTimestamp,
} from './audit';
import { Context, decide, fields, type Status } from './observations';
import { clean, entry, writeReports } from './report';

function jsonResponse(
  parts: unknown[],
  extra: Record<string, unknown> = {},
): Response {
  return Response.json({
    candidates: [
      { content: { role: 'model', parts }, finishReason: 'STOP', ...extra },
    ],
  });
}

async function mocked(
  capability: string,
  name: string,
  fetcher: typeof fetch,
  expected: unknown = true,
  model = 'gemini-4-hydrogen',
) {
  const c = new Context(model, expected, fetcher);
  await capabilities[capability][name].run(c);
  return c;
}

test('offline audit checks (all network is mocked or denied)', async t => {
  const previousKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const previousFetch = globalThis.fetch;
  const previousWarnings = globalThis.AI_SDK_LOG_WARNINGS;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY =
    'offline-placeholder-never-a-real-key';
  globalThis.fetch = async () => {
    throw new Error('Unexpected network request in offline test');
  };
  globalThis.AI_SDK_LOG_WARNINGS = false;
  try {
    await t.test(
      'catalog mapping covers every cell in both directions and schedules false/unknown/conditional cells',
      async () => {
        const catalog = await loadCatalog();
        validateMapping(catalog);
        assert.equal(Object.keys(capabilities).length, 43);
        const scheduled = plan(catalog, options([]));
        assert.equal(scheduled.models.length, Object.keys(catalog).length);
        for (const [model, definition] of Object.entries(catalog)) {
          for (const field of Object.keys(fields(definition))) {
            for (const name of Object.keys(capabilities[field])) {
              assert.ok(
                scheduled.cases.some(
                  item =>
                    item.capability === field &&
                    item.case === name &&
                    item.models.includes(model),
                ),
              );
            }
          }
        }
        const broken: typeof capabilities = {
          ...capabilities,
          'extra.invalid': capabilities['capabilities.language.inputs.image'],
        };
        delete broken['capabilities.language.inputs.image'];
        assert.throws(
          () => validateMapping(catalog, broken),
          /Missing: capabilities.language.inputs.image.*Extra: extra.invalid/,
        );
        assert.equal(
          localTimestamp(new Date(2026, 0, 2, 3, 4, 5)),
          '2026-01-02T03:04:05',
        );
        assert.throws(() => options(['--unknown']), /Unknown argument/);
        assert.throws(
          () => plan(catalog, options(['--model', 'absent'])),
          /Unknown catalog model/,
        );
        const filtered = plan(
          catalog,
          options([
            '--model',
            scheduled.models[0],
            '--capability',
            'capabilities.language.inputs.image',
            '--case',
            'generate-inline-png',
          ]),
        );
        assert.deepEqual(filtered.models, [scheduled.models[0]]);
        assert.equal(filtered.cases.length, 1);
      },
    );

    await t.test(
      'fixture signatures, decoded PNG, and CSV expected content',
      async () => {
        const image = await fixture('comic-cat.png');
        assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
        const metadata = await sharp(image).metadata();
        assert.ok(metadata.width && metadata.height);
        await sharp(image).raw().toBuffer();
        const audio = await fixture('galileo.mp3');
        assert.equal(audio.subarray(0, 3).toString(), 'ID3');
        assert.ok(audio.length > 10000);
        assert.ok(
          (await fixture('sample.csv'))
            .toString()
            .includes('January,12500,8200,4300'),
        );
      },
    );

    await t.test(
      'native output uses native schema and validates behavior',
      async () => {
        const c = await mocked(
          'capabilities.language.objectGeneration',
          'generate-native-json',
          async () => jsonResponse([{ text: '{"value":7}' }]),
        );
        assert.equal(decide(c).status, 'supported');
        assert.equal(c.traces.length, 1);
        assert.ok(
          !JSON.stringify(c.traces[0].request).includes('offline-placeholder'),
        );
      },
    );

    await t.test(
      'tool schema, forced selection, validated input and local result',
      async () => {
        const c = await mocked(
          'capabilities.language.tools.usage',
          'generate-function-call',
          async () =>
            jsonResponse(
              [
                {
                  functionCall: { name: 'echo', args: { value: 7 } },
                  thoughtSignature: 'opaque-test-signature',
                },
              ],
              { finishReason: 'STOP' },
            ),
        );
        assert.equal(decide(c).status, 'supported');
        assert.match(JSON.stringify(c.traces[0].response), /"value":7/);
      },
    );

    await t.test(
      'synthetic JSON tool stays separate from native JSON',
      async () => {
        const c = new Context('gemini-4-hydrogen', true, async () =>
          jsonResponse([
            {
              functionCall: { name: 'json', args: { value: 7 } },
              thoughtSignature: 'opaque-test-signature',
            },
          ]),
        );
        let error: unknown;
        try {
          await capabilities['requestConfig.language.jsonResponseTool'][
            'generate-synthetic-json-tool'
          ].run(c);
        } catch (caught) {
          error = caught;
        }
        assert.ok(error);
        assert.equal(decide(c, error).status, 'sdk-interference');
        assert.ok(c.requestChecks.every(check => check.passed));
        assert.match(JSON.stringify(c.traces[0].response), /value/);
      },
    );

    await t.test(
      'streamed native JSON is assembled and not stored as repeated events',
      async () => {
        const chunks = [
          {
            candidates: [
              { content: { role: 'model', parts: [{ text: '{"value":' }] } },
            ],
          },
          {
            candidates: [
              {
                content: { role: 'model', parts: [{ text: '7}' }] },
                finishReason: 'STOP',
              },
            ],
          },
        ]
          .map(part => `data: ${JSON.stringify(part)}\n\n`)
          .join('');
        const c = await mocked(
          'capabilities.language.objectGeneration',
          'stream-native-json',
          async () =>
            new Response(chunks, {
              headers: { 'content-type': 'text/event-stream' },
            }),
        );
        assert.equal(decide(c).status, 'supported');
        assert.equal(
          (c.traces[0].response as { text: string }).text,
          '{"value":7}',
        );
        assert.ok(!JSON.stringify(c.traces[0].response).includes('text-delta'));
      },
    );

    await t.test(
      'sampling and service tier acceptance are not called supported',
      async () => {
        const sampling = await mocked(
          'capabilities.language.sampling.temperature',
          'generate-temperature-thinking-off',
          async () => jsonResponse([{ text: 'red' }]),
        );
        assert.equal(decide(sampling).status, 'accepted');
        const tier = await mocked(
          'providerOptions.language.serviceTier',
          'priority',
          async () => jsonResponse([{ text: 'hello' }]),
        );
        assert.equal(decide(tier).status, 'accepted');
      },
    );

    await t.test(
      'streamed function calls include input events and assembled input',
      async () => {
        const stream = `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    functionCall: { name: 'echo', args: { value: 7 } },
                    thoughtSignature: 'opaque-stream-signature',
                  },
                ],
              },
              finishReason: 'STOP',
            },
          ],
        })}\n\n`;
        const c = await mocked(
          'capabilities.language.tools.streaming',
          'stream-function-call',
          async () =>
            new Response(stream, {
              headers: { 'content-type': 'text/event-stream' },
            }),
        );
        assert.equal(decide(c).status, 'supported');
        assert.match(JSON.stringify(c.traces[0].response), /"value":7/);
      },
    );

    await t.test(
      'manual and automatic continuation retain distinct HTTP outputs',
      async () => {
        let requests = 0;
        const manual = await mocked(
          'providerOptions.language.continuationToken',
          'generate-real-continuation',
          async () =>
            ++requests === 1
              ? jsonResponse([{ text: '1,2,' }], {
                  finishReason: 'MAX_TOKENS',
                  continuationToken: 'real-mocked-token',
                })
              : jsonResponse([{ text: '3,4,' }]),
        );
        assert.equal(decide(manual).status, 'supported');
        assert.equal(manual.traces.length, 2);
        requests = 0;
        const automatic = await mocked(
          'capabilities.language.sampling.temperature',
          'generate-temperature-default-reasoning',
          async () =>
            ++requests === 1
              ? jsonResponse([{ text: 'red ' }], {
                  finishReason: 'CONTINUATION',
                  continuationToken: 'auto-mocked-token',
                })
              : jsonResponse([{ text: 'blue' }]),
        );
        assert.equal(decide(automatic).status, 'accepted');
        assert.equal(automatic.traces.length, 2);
        assert.match(JSON.stringify(automatic.traces[0].response), /red/);
        assert.ok(
          !JSON.stringify(automatic.traces[0].response).includes('blue'),
        );
        assert.match(JSON.stringify(automatic.traces[1].response), /blue/);
        assert.ok(
          !JSON.stringify(automatic.traces[1].response).includes('red'),
        );
      },
    );

    await t.test(
      'a real mocked provider rejection retains its error for review',
      async () => {
        const c = new Context('gemini-4-hydrogen', true, async () =>
          Response.json(
            {
              error: {
                code: 400,
                message: 'Invalid combination; not a support determination',
                status: 'INVALID_ARGUMENT',
              },
            },
            { status: 400 },
          ),
        );
        let error: unknown;
        try {
          await capabilities['capabilities.language.objectGeneration'][
            'generate-native-json'
          ].run(c);
        } catch (caught) {
          error = caught;
        }
        assert.equal(decide(c, error).status, 'review-required');
        assert.match(decide(c, error).reason!, /Invalid combination/);
        assert.match(JSON.stringify(c.traces[0].response), /INVALID_ARGUMENT/);
      },
    );

    await t.test(
      'inline fixture request bytes and expected cat behavior',
      async () => {
        const c = await mocked(
          'capabilities.language.inputs.image',
          'generate-inline-png',
          async () => jsonResponse([{ text: 'cat' }]),
        );
        assert.equal(decide(c).status, 'supported');
        const audio = await mocked(
          'capabilities.language.inputs.audio',
          'generate-inline-mp3',
          async () => jsonResponse([{ text: 'Galileo studied Jupiter.' }]),
        );
        assert.equal(decide(audio).status, 'supported');
      },
    );

    await t.test(
      'multi-turn real signature replay and separate request records',
      async () => {
        let requests = 0;
        const c = await mocked(
          'capabilities.language.tools.thoughtSignatures',
          'generate-replay-real-signature',
          async () =>
            ++requests === 1
              ? jsonResponse([
                  {
                    functionCall: { name: 'echo', args: { value: 7 } },
                    thoughtSignature: 'real-mocked-signature',
                  },
                ])
              : jsonResponse([{ text: '7' }]),
        );
        assert.equal(decide(c).status, 'supported');
        assert.equal(c.traces.length, 2);
        assert.match(JSON.stringify(c.traces[0].response), /toolResults/);
        assert.ok(
          JSON.stringify(c.traces[1].request).includes('real-mocked-signature'),
        );
        assert.ok(
          !JSON.stringify(clean(c.traces)).includes('real-mocked-signature'),
        );
      },
    );

    await t.test(
      'status decisions retain provider rejection versus blocking versus SDK interference',
      async () => {
        const c = new Context('gemini-4-hydrogen', true, async () =>
          jsonResponse([{ text: 'ok' }]),
        );
        assert.equal(
          decide(c, new Error('transport failed')).status,
          'inconclusive',
        );
        c.traces.push({
          request: {},
          response: null,
          status: 400,
          error: 'Invalid combination of settings',
        });
        assert.equal(decide(c).status, 'review-required');
        assert.match(decide(c).reason!, /Invalid combination/);
        c.traces[0].status = 429;
        assert.equal(decide(c).status, 'blocked');
        c.traces[0].status = 200;
        c.request('Exact setting', false);
        assert.equal(decide(c).status, 'sdk-interference');
        c.requestChecks[0].passed = true;
        c.behavior('Missing intended behavior', false);
        assert.equal(decide(c).status, 'inconclusive');
        c.behaviorChecks[0].passed = true;
        assert.equal(decide(c).status, 'supported');
        c.traces.unshift({
          request: {},
          response: null,
          status: 429,
          error: 'Earlier retry failure',
        });
        assert.equal(decide(c).status, 'supported');
      },
    );

    await t.test(
      'reports preserve every status, redact fixtures and credentials, and isolate model folders',
      async () => {
        const out = fileURLToPath(
          new URL('.model-capabilities-audit/offline-test/', import.meta.url),
        );
        await mkdir(out, { recursive: true });
        try {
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
          const c = new Context('model/A', true);
          c.traces.push(
            {
              request: {
                generationConfig: { audioTimestamp: true },
                contents: [
                  {
                    inlineData: {
                      mimeType: 'image/png',
                      data: 'A'.repeat(500),
                    },
                  },
                ],
                apiKey: 'secret',
                thoughtSignature: 'opaque',
                prompt: 'word '.repeat(100),
              },
              response: { text: 'seven', usage: 12 },
            },
            {
              request: { continuationToken: 'opaque-token' },
              response: { text: 'eight' },
            },
          );
          const results = statuses.map(status =>
            entry(
              'model/A',
              'capability',
              status,
              { status, reason: 'test reason' },
              c,
            ),
          );
          await writeReports(out, 'model/A', results);
          await writeReports(out, 'model.B', [
            entry(
              'model.B',
              'capability',
              'independent',
              { status: 'supported' },
              new Context('model.B', false),
            ),
          ]);
          const raw = await readFile(
            join(out, 'model_A', 'results.json'),
            'utf8',
          );
          const parsed = (await parseJSON({ text: raw })) as {
            model: string;
            status: Status;
            followUps: unknown[];
          }[];
          assert.deepEqual(
            parsed.map(v => v.status),
            statuses,
          );
          assert.ok(
            parsed.every(
              v => v.model === 'model/A' && v.followUps.length === 1,
            ),
          );
          assert.ok(
            !raw.includes('"secret"') &&
              !raw.includes('"opaque"') &&
              !raw.includes('A'.repeat(500)),
          );
          assert.ok(!raw.includes('"usage"'));
          assert.ok(raw.includes('"audioTimestamp": true'));
          assert.ok(raw.includes('fixture/binary omitted'));
          assert.ok(
            Array.isArray(
              (clean({ prompt: 'word '.repeat(100) }) as { prompt: unknown })
                .prompt,
            ),
          );
          const review = (await parseJSON({
            text: await readFile(join(out, 'model_A', 'review.json'), 'utf8'),
          })) as unknown[];
          assert.equal(review.length, 6);
          assert.deepEqual((await readdir(join(out, 'model.B'))).sort(), [
            'results.json',
            'review.json',
          ]);
          const other = (await parseJSON({
            text: await readFile(join(out, 'model.B', 'results.json'), 'utf8'),
          })) as { model: string }[];
          assert.deepEqual(
            other.map(v => v.model),
            ['model.B'],
          );
        } finally {
          await rm(out, { recursive: true, force: true });
        }
      },
    );
  } finally {
    if (previousKey === undefined)
      delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = previousKey;
    globalThis.fetch = previousFetch;
    globalThis.AI_SDK_LOG_WARNINGS = previousWarnings;
  }
});
