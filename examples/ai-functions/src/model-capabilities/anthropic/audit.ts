import 'dotenv/config';
import { createAnthropic } from '@ai-sdk/anthropic';
import { anthropicModelCatalog } from '@ai-sdk/anthropic/internal';
import { wrapLanguageModel } from 'ai';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  capabilityChecks,
  type CapabilityCase,
  type CheckResult,
} from './capabilities';
import {
  at,
  items,
  leaves,
  recordingFetch,
  classifyError,
  decide,
  type Outcome,
} from './observations';
import { formatResult, prettyJSON, reportRecorder } from './report';

export function validateMapping(catalog: Record<string, unknown>) {
  const fields = new Set(
    Object.values(catalog).flatMap(entry => leaves(entry)),
  );
  for (const field of fields) {
    if (!(field in capabilityChecks))
      throw new Error(`Unmapped catalog field: ${field}`);
  }
  for (const field of Object.keys(capabilityChecks)) {
    if (!fields.has(field))
      throw new Error(`Mapping references a missing catalog field: ${field}`);
  }
}

// record the http requests and responses
export function recordedModel(
  modelId: string,
  record: (event: unknown) => Promise<void>,
  warnings: unknown[],
  fetchImplementation?: typeof fetch,
) {
  const deadline = AbortSignal.timeout(120000);
  let requestedBetas: string[] = [];
  const provider = createAnthropic({
    apiKey: process.env.ANTHROPIC_API_KEY ?? 'offline-test-key',
    fetch: recordingFetch(async event => {
      if (at(event, 'type') === 'http-request') {
        if (at(event, 'body.model') !== modelId)
          warnings.push('The outgoing request used a different model ID.');
        const header = String(at(event, 'headers.anthropic-beta'));
        for (const beta of requestedBetas) {
          if (
            !header
              .split(',')
              .map(value => value.trim())
              .includes(beta)
          )
            warnings.push(`The explicit beta ${beta} was not forwarded.`);
        }
      }
      await record(event);
    }, fetchImplementation),
  });
  return wrapLanguageModel({
    model: provider(modelId),
    middleware: {
      specificationVersion: 'v4',
      transformParams: async ({ params }) => {
        requestedBetas = items(
          at(params, 'providerOptions.anthropic.anthropicBeta'),
        ).filter((value): value is string => typeof value === 'string');
        return {
          ...params,
          abortSignal: params.abortSignal
            ? AbortSignal.any([params.abortSignal, deadline])
            : deadline,
        };
      },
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
        const result = await doStream();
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
    },
  });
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
    },
  });
  if (values.help) {
    console.log(
      'Anthropic audit\nDefault: execute the selected cases.\n--list / --dry-run: list cases without requests.\n--show-code: preview each exact SDK function without requests.\n--run: optional alias for the default execution mode.\n--model ID: exact catalog model (repeatable; default all).\n--capability PATH: full catalog path or language capability prefix (repeatable).\n--case NAME: exact named case (repeatable; default all).\n--out DIRECTORY: new directory for plan and observations.',
    );
    return;
  }
  const preview = values.list || values['dry-run'] || values['show-code'];
  if (values.run && preview)
    throw new Error('Choose --run or an offline preview.');
  const source = await import(
    new URL(
      '../../../../../packages/anthropic/src/anthropic-model-catalog.ts',
      import.meta.url,
    ).href
  );
  if (
    JSON.stringify(source.anthropicModelCatalog) !==
    JSON.stringify(anthropicModelCatalog)
  )
    throw new Error(
      'Build local ai and @ai-sdk/anthropic packages first: the built catalog differs from source.',
    );
  validateMapping(anthropicModelCatalog);
  const modelIds = [
    ...new Set(values.model ?? Object.keys(anthropicModelCatalog)),
  ];
  for (const id of modelIds)
    if (!(id in anthropicModelCatalog))
      throw new Error(`Unknown catalog model: ${id}`);
  const mapping: Record<
    string,
    Record<string, CapabilityCase>
  > = capabilityChecks;
  const selected = Object.entries(mapping).filter(
    ([path]) =>
      !values.capability ||
      values.capability.some(
        filter =>
          path.startsWith(filter) ||
          path.startsWith('capabilities.language.' + filter),
      ),
  );
  for (const filter of values.capability ?? [])
    if (
      !selected.some(
        ([path]) =>
          path.startsWith(filter) ||
          path.startsWith('capabilities.language.' + filter),
      )
    )
      throw new Error(`Unknown capability: ${filter}`);
  const planCases = [];
  for (const [capability, cases] of selected) {
    for (const [caseName, definition] of Object.entries(cases)) {
      if (values.case && !values.case.includes(caseName)) continue;
      planCases.push({
        capability,
        caseName,
        expected: definition.expected,
        sources: definition.sources,
        requires: definition.requires,
        note: definition.note,
        manual: definition.manual,
        code: definition.run.toString(),
      });
    }
  }
  if (planCases.length === 0)
    throw new Error('No cases match. Use --list to see the mapping.');
  for (const caseName of values.case ?? [])
    if (!planCases.some(c => c.caseName === caseName))
      throw new Error(`Unknown selected case: ${caseName}`);
  console.log(
    `${modelIds.length} models; ${selected.length} catalog fields; ${planCases.length} cases per model.`,
  );
  if (preview) {
    console.table(
      planCases.map(({ capability, caseName, expected }) => ({
        capability,
        case: caseName,
        expected,
      })),
    );
    if (values['show-code'])
      for (const test of planCases)
        console.log(`\n${test.capability} / ${test.caseName}\n${test.code}\n`);
    if (values.out) {
      await mkdir(resolve(values.out, '..'), { recursive: true });
      await mkdir(resolve(values.out));
      await writeFile(
        resolve(values.out, 'plan.json'),
        prettyJSON({
          models: modelIds,
          cases: planCases.map(({ capability, caseName, expected }) => ({
            capability,
            case: caseName,
            expected,
          })),
        }),
      );
    }
    console.log(
      'Offline preview only. Omit the preview flags to run the audit.',
    );
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY)
    throw new Error('Set ANTHROPIC_API_KEY before running the audit.');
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
  const secrets = [
    process.env.ANTHROPIC_API_KEY,
    process.env.AUDIT_MCP_TOKEN,
  ].filter((value): value is string => !!value);
  // This is the entire scheduling loop. Each function below owns its SDK calls.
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

    for (const [capability, cases] of selected) {
      for (const [caseName, definition] of Object.entries(cases)) {
        if (values.case && !values.case.includes(caseName)) continue;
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
          try {
            const model = recordedModel(modelId, capture.record, warnings);
            result = await definition.run(model, capture.record);
            outcome = decide(result, warnings);
          } catch (caught) {
            error = caught;
            outcome = classifyError(caught);
          }
        }
        // No cross-case inference: a failed protocol version or thinking mode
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
        console.log(
          `${modelId} | ${capability} | ${caseName}: ${outcome.decision}`,
        );
      }
    }
  }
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
