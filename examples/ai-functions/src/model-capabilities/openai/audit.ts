import 'dotenv/config';
import { createOpenAI } from '@ai-sdk/openai';
import { openaiModelCatalog } from '@ai-sdk/openai/internal';
import {
  APICallError,
  StreamProviderError,
  wrapLanguageModel,
  type LanguageModelMiddleware,
} from 'ai';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  capabilityChecks,
  type AuditContext,
  type CapabilityCase,
  type CheckResult,
} from './capabilities';
import {
  at,
  classifyError,
  decide,
  leaves,
  recordingFetch,
  type Outcome,
} from './observations';
import { formatResult, prettyJSON, reportRecorder } from './report';
import { createRateLimiter } from './rate-limit';
import { withCaseTimeout, type CaseBudget } from './case-timeout';

const CASE_TIMEOUT_MS = 300000;

type Catalog = Record<string, { capabilities: Record<string, unknown> }>;
type Mapping = Record<string, Record<string, CapabilityCase>>;

/** Every catalog field needs a mapping entry, and every entry a catalog field. */
export function validateMapping(
  catalog: Record<string, unknown>,
  mapping: Mapping = capabilityChecks,
) {
  const fields = new Set(
    Object.values(catalog).flatMap(entry => leaves(entry)),
  );
  const unmapped = [...fields].filter(field => !(field in mapping));
  const missing = Object.keys(mapping).filter(field => !fields.has(field));
  if (unmapped.length > 0 || missing.length > 0)
    throw new Error(
      [
        ...unmapped.map(field => `Unmapped catalog field: ${field}`),
        ...missing.map(
          field => `Mapping references a missing catalog field: ${field}`,
        ),
      ].join('\n'),
    );
}

/** `capabilities.<operation>.…` and `requestConfig.<operation>.…` run for models with that operation. */
export function operationOf(capability: string) {
  return capability.split('.')[1];
}

// Record the HTTP requests, model output, and SDK warnings of one case.
export function recordedContext(
  modelId: string,
  record: (event: unknown) => Promise<void>,
  warnings: unknown[],
  transport: {
    fetch?: typeof fetch;
    rateLimit?: ReturnType<typeof createRateLimiter>;
    budget?: CaseBudget;
  } = {},
): AuditContext {
  const deadline =
    transport.budget?.signal ?? AbortSignal.timeout(CASE_TIMEOUT_MS);
  const requests: unknown[] = [];
  const capture = async (event: unknown) => {
    if (at(event, 'type') === 'http-request') {
      const model = at(event, 'body.model');
      if (model != null && model !== modelId)
        warnings.push('The outgoing request used a different model ID.');
      requests.push(at(event, 'body'));
    }
    // Keep the case's request checks about logical calls, while the report
    // retains every rate-limited attempt as a separate exchange.
    if (
      at(event, 'type') === 'http-error-response' &&
      at(event, 'status') === 429
    )
      requests.pop();
    await record(event);
  };
  const baseFetch = transport.fetch ?? globalThis.fetch;
  const recordedFetch = recordingFetch(capture, baseFetch);
  const scheduledFetch =
    transport.rateLimit?.(recordedFetch, transport.budget?.wait) ??
    recordedFetch;
  const openai = createOpenAI({
    apiKey: process.env.OPENAI_API_KEY ?? 'offline-test-key',
    fetch: (input, init) => {
      const request = new Request(input, init);
      return scheduledFetch(
        new Request(request, {
          signal: AbortSignal.any([request.signal, deadline]),
        }),
      );
    },
  });
  const middleware: LanguageModelMiddleware = {
    specificationVersion: 'v4',
    wrapGenerate: async ({ doGenerate }) => {
      const result = await doGenerate();
      warnings.push(...(result.warnings ?? []));
      await record({
        type: 'provider-result',
        result: { content: result.content },
      });
      return result;
    },
    wrapStream: async ({ doStream }) => {
      const result = await Promise.resolve(doStream()).catch(async error => {
        if (
          !APICallError.isInstance(error) ||
          error.statusCode !== 429 ||
          !error.isRetryable
        )
          throw error;
        // Early SSE errors can throw before doStream returns. Let the audit's
        // shared cooldown own these retries rather than the SDK's short retries.
        const streamError = new StreamProviderError({
          message: error.message,
          statusCode: 429,
          isRetryable: true,
          data: error.data,
          cause: error,
        });
        await record({
          type: 'provider-stream-event',
          event: { type: 'error', error: streamError },
        });
        throw streamError;
      });
      return {
        ...result,
        stream: result.stream.pipeThrough(
          new TransformStream({
            async transform(event, controller) {
              if (event.type === 'stream-start')
                warnings.push(...(event.warnings ?? []));
              await record({ type: 'provider-stream-event', event });
              controller.enqueue(event);
            },
          }),
        ),
      };
    },
  };
  return {
    modelId,
    openai,
    responsesModel: wrapLanguageModel({
      model: openai.responses(modelId),
      middleware,
    }),
    chatModel: wrapLanguageModel({ model: openai.chat(modelId), middleware }),
    requests,
  };
}

export async function runAudit({
  catalog,
  modelIds,
  selected,
  caseNames,
  out,
  secrets = [],
  transport,
  log = console.log,
  requestIntervalMs = 1000,
}: {
  catalog: Catalog;
  modelIds: string[];
  selected: Array<[string, Record<string, CapabilityCase>]>;
  caseNames?: string[];
  out: string;
  secrets?: string[];
  transport?: { fetch?: typeof fetch };
  log?: (line: string) => void;
  requestIntervalMs?: number;
}) {
  if (!Number.isFinite(requestIntervalMs) || requestIntervalMs < 0)
    throw new Error('requestIntervalMs must be a non-negative number.');
  const rateLimit = createRateLimiter({ requestIntervalMs, log });
  // This is the entire scheduling loop: models → capabilities → named cases.
  // Each function in capabilities/*.ts owns its SDK calls.
  for (const modelId of modelIds) {
    const modelOut = resolve(out, modelId);
    await mkdir(modelOut);
    const results: ReturnType<typeof formatResult>[] = [];
    const save = async () => {
      await writeFile(
        resolve(modelOut, 'results.json'),
        prettyJSON(results, secrets),
      );
      const review = results
        .filter(
          result =>
            result.status !== 'supported' && result.status !== 'unsupported',
        )
        .map(({ model, capability, case: caseName, status, reason }) => ({
          model,
          capability,
          case: caseName,
          status,
          reason,
        }));
      await writeFile(
        resolve(modelOut, 'review.json'),
        prettyJSON(review, secrets),
      );
    };
    await save();

    const operations = Object.keys(catalog[modelId].capabilities);
    for (const [capability, cases] of selected) {
      if (!operations.includes(operationOf(capability))) continue;
      for (const [caseName, definition] of Object.entries(cases)) {
        if (caseNames && !caseNames.includes(caseName)) continue;
        const capture = reportRecorder();
        const warnings: unknown[] = [];
        let result: CheckResult | undefined;
        let error: unknown;
        let outcome: Outcome;
        const missing =
          definition.requires?.filter(name => !process.env[name]) ?? [];
        if (definition.manual) {
          outcome = { decision: 'manual', reason: definition.expected };
        } else if (missing.length > 0) {
          outcome = {
            decision: 'blocked',
            reason: `Missing prerequisites: ${missing.join(', ')}`,
          };
        } else {
          // streamText logs stream errors to the console; errors are recorded
          // in results.json instead, so the terminal keeps one line per case.
          const consoleError = console.error;
          console.error = () => {};
          try {
            result = await withCaseTimeout(async budget => {
              for (let attempt = 0; ; attempt++) {
                warnings.length = 0;
                const context = recordedContext(
                  modelId,
                  capture.record,
                  warnings,
                  {
                    ...transport,
                    rateLimit,
                    budget,
                  },
                );
                try {
                  return await definition.run(context, capture.record);
                } catch (caught) {
                  if (!rateLimit.retryStream(caught, attempt)) throw caught;
                }
              }
            });
            warnings.push(...(result.warnings ?? []));
            outcome = decide(result, warnings);
          } catch (caught) {
            error = caught;
            outcome = classifyError(caught);
          } finally {
            console.error = consoleError;
          }
        }
        // No cross-case inference: a failed API, protocol, or effort level
        // cannot overwrite evidence from a different case of this capability.
        results.push(
          formatResult({
            model: modelId,
            capability,
            caseName,
            outcome,
            exchanges: capture.exchanges,
            checks: result,
            warnings,
            error,
          }),
        );
        await save();
        log(`${modelId} | ${capability} | ${caseName}: ${outcome.decision}`);
      }
    }
  }
}

/**
 * The literal source of one case, with its file and line, for --show-code.
 * (tsx strips whitespace from Function#toString, so read the file instead.)
 */
async function caseSource(capability: string, caseName: string) {
  const directory = new URL('./capabilities/', import.meta.url);
  for (const file of await readdir(directory)) {
    const lines = (await readFile(new URL(file, directory), 'utf8')).split(
      '\n',
    );
    const field = lines.indexOf(`  '${capability}': {`);
    if (field === -1) continue;
    const start = lines.findIndex(
      (line, index) =>
        index > field &&
        (line === `    ${caseName}: {` || line === `    '${caseName}': {`),
    );
    const end = lines.indexOf('    },', start);
    if (start === -1 || end === -1) break;
    return `capabilities/${file}:${start + 1}\n${lines.slice(start, end + 1).join('\n')}`;
  }
  return undefined;
}

async function main() {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h' },
      run: { type: 'boolean' },
      list: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      'show-code': { type: 'boolean' },
      model: { type: 'string', multiple: true },
      capability: { type: 'string', multiple: true },
      case: { type: 'string', multiple: true },
      out: { type: 'string' },
      'request-interval-ms': { type: 'string', default: '1000' },
    },
  });
  if (values.help) {
    console.log(
      'OpenAI audit\nDefault: execute the selected cases.\n--list / --dry-run: list cases without requests.\n--show-code: preview each exact SDK function without requests.\n--run: optional alias for the default execution mode.\n--model ID: exact catalog model (repeatable; default all).\n--capability PATH: full catalog path, or a path after "capabilities." or "capabilities.language." (repeatable).\n--case NAME: exact named case (repeatable; default all).\n--out DIRECTORY: new run directory; model folders are created inside it.\n--request-interval-ms NUMBER: minimum time between HTTP requests (default 1000).',
    );
    return;
  }
  const preview = values.list || values['dry-run'] || values['show-code'];
  const requestIntervalMs = Number(values['request-interval-ms']);
  if (!Number.isFinite(requestIntervalMs) || requestIntervalMs < 0)
    throw new Error('--request-interval-ms must be a non-negative number.');
  if (values.run && preview)
    throw new Error('Choose --run or an offline preview.');
  const source = await import(
    new URL(
      '../../../../../packages/openai/src/openai-model-catalog.ts',
      import.meta.url,
    ).href
  );
  if (
    JSON.stringify(source.openaiModelCatalog) !==
    JSON.stringify(openaiModelCatalog)
  )
    throw new Error(
      'Build local ai and @ai-sdk/openai packages first: the built catalog differs from source.',
    );
  validateMapping(openaiModelCatalog);
  const catalog = openaiModelCatalog as Catalog;
  const modelIds = [...new Set(values.model ?? Object.keys(catalog))];
  for (const id of modelIds)
    if (!(id in catalog)) throw new Error(`Unknown catalog model: ${id}`);
  const mapping: Mapping = capabilityChecks;
  const matches = (path: string, filter: string) =>
    path.startsWith(filter) ||
    path.startsWith('capabilities.' + filter) ||
    path.startsWith('capabilities.language.' + filter);
  const selected = Object.entries(mapping).filter(
    ([path]) =>
      !values.capability ||
      values.capability.some(filter => matches(path, filter)),
  );
  for (const filter of values.capability ?? [])
    if (!selected.some(([path]) => matches(path, filter)))
      throw new Error(`Unknown capability: ${filter}`);
  const planCases = [];
  for (const [capability, cases] of selected) {
    for (const [caseName, definition] of Object.entries(cases)) {
      if (values.case && !values.case.includes(caseName)) continue;
      planCases.push({
        capability,
        caseName,
        expected: definition.expected,
        models: modelIds.filter(id =>
          Object.keys(catalog[id].capabilities).includes(
            operationOf(capability),
          ),
        ),
        code: definition.run.toString(),
      });
    }
  }
  if (planCases.length === 0)
    throw new Error('No cases match. Use --list to see the mapping.');
  for (const caseName of values.case ?? [])
    if (!planCases.some(c => c.caseName === caseName))
      throw new Error(`Unknown selected case: ${caseName}`);
  const runs = planCases.reduce((sum, c) => sum + c.models.length, 0);
  console.log(
    `${modelIds.length} models; ${selected.length} catalog fields; ${planCases.length} cases; ${runs} model/case runs.`,
  );
  if (preview) {
    console.table(
      planCases.map(({ capability, caseName, expected, models }) => ({
        capability,
        case: caseName,
        models: models.length,
        expected,
      })),
    );
    if (values['show-code'])
      for (const test of planCases)
        console.log(
          `\n${test.capability} / ${test.caseName}\n${(await caseSource(test.capability, test.caseName)) ?? test.code}\n`,
        );
    if (values.out) {
      await mkdir(resolve(values.out, '..'), { recursive: true });
      await mkdir(resolve(values.out));
      await writeFile(
        resolve(values.out, 'plan.json'),
        prettyJSON({
          models: modelIds,
          cases: planCases.map(
            ({ capability, caseName, expected, models }) => ({
              capability,
              case: caseName,
              expected,
              models,
            }),
          ),
        }),
      );
    }
    console.log(
      'Offline preview only. Omit the preview flags to run the audit.',
    );
    return;
  }
  if (!process.env.OPENAI_API_KEY)
    throw new Error('Set OPENAI_API_KEY before running the audit.');
  // SDK warnings are recorded per case in results.json; keep the terminal to
  // one progress line per case.
  globalThis.AI_SDK_LOG_WARNINGS = false;
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const timestamp =
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const out = resolve(
    values.out ??
      fileURLToPath(
        new URL(`.model-capabilities-audit/${timestamp}`, import.meta.url),
      ),
  );
  await mkdir(resolve(out, '..'), { recursive: true });
  await mkdir(out); // Each invocation gets a new directory; never overwrite a run.
  await runAudit({
    requestIntervalMs,
    catalog,
    modelIds,
    selected,
    caseNames: values.case,
    out,
    secrets: [process.env.OPENAI_API_KEY].filter(
      (value): value is string => !!value,
    ),
  });
  console.log(`Observations recorded in ${out}`);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
