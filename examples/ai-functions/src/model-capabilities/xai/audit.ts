import 'dotenv/config';
import { xaiModelCapabilities } from '@ai-sdk/xai';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { mapping } from './capabilities';
import {
  at,
  cells,
  Context,
  failure,
  validateMapping,
  type Entry,
  type Observation,
} from './observations';
import { timestamp, writeReports, type Result } from './report';

const root = new URL('../../../../../', import.meta.url);

export async function loadCatalog(): Promise<Record<string, Entry>> {
  // There is no ./internal export in this checkout's @ai-sdk/xai package.
  // Dynamic import avoids pulling provider source into the example's rootDir.
  const source = await import(
    new URL('packages/xai/src/xai-model-catalog.ts', root).href
  );
  const catalog = source.xaiModelCatalog as Record<string, Entry>;
  const mismatches: string[] = [];
  for (const [id, entry] of Object.entries(catalog)) {
    const metadata = xaiModelCapabilities(id);
    for (const [operation, capabilities] of Object.entries(
      entry.capabilities,
    )) {
      const endpoint = operation === 'language' ? 'responses' : operation;
      if (
        !isDeepStrictEqual(
          at(metadata, `endpoints.${endpoint}.capabilities`),
          capabilities,
        )
      ) {
        mismatches.push(`${JSON.stringify(id)}: capabilities.${operation}`);
      }
      const options = entry.providerOptions?.[operation];
      if (options && typeof options === 'object') {
        for (const [name, support] of Object.entries(options)) {
          if (
            !isDeepStrictEqual(
              at(
                metadata,
                `endpoints.${endpoint}.providerOptions.${name}.support`,
              ),
              support,
            )
          ) {
            mismatches.push(
              `${JSON.stringify(id)}: providerOptions.${operation}.${name}`,
            );
          }
        }
      }
    }
  }
  if (mismatches.length)
    throw new Error(
      `Source/built catalog disagreement: ${mismatches.join('; ')}`,
    );
  validateMapping(catalog, mapping);
  const paths = new Set(
    Object.values(mapping).flatMap(cases =>
      Object.values(cases).flatMap(c => c.sources),
    ),
  );
  const absent: string[] = [];
  for (const path of paths) {
    try {
      await access(new URL(path, root));
    } catch {
      absent.push(path);
    }
  }
  if (absent.length)
    throw new Error(`Missing research sources: ${absent.join(', ')}`);
  return catalog;
}

export type Selection = {
  models: string[];
  capabilities: string[];
  cases: string[];
};
export type Scheduled = {
  model: string;
  capability: string;
  name: string;
  evidence: unknown;
};

export function schedule(
  catalog: Record<string, Entry>,
  select: Selection,
): Scheduled[] {
  const modelIds = Object.keys(catalog);
  const badModels = select.models.filter(id => !modelIds.includes(id));
  const badFields = select.capabilities.filter(
    field =>
      !Object.keys(mapping).some(
        key => key === field || key.startsWith(`${field}.`),
      ),
  );
  const names = new Set(
    Object.values(mapping).flatMap(cases => Object.keys(cases)),
  );
  const badCases = select.cases.filter(name => !names.has(name));
  if (badModels.length || badFields.length || badCases.length) {
    throw new Error(
      `Unknown selections: models ${JSON.stringify(badModels)}, capabilities ${JSON.stringify(badFields)}, cases ${JSON.stringify(badCases)}`,
    );
  }
  const scheduled: Scheduled[] = [];
  for (const model of modelIds) {
    if (select.models.length && !select.models.includes(model)) continue;
    const fields = cells(catalog[model]);
    for (const [capability, cases] of Object.entries(mapping)) {
      // Presence, never truthiness or support value, controls operation membership.
      if (!Object.hasOwn(fields, capability)) continue;
      if (
        select.capabilities.length &&
        !select.capabilities.some(
          f => capability === f || capability.startsWith(`${f}.`),
        )
      )
        continue;
      for (const name of Object.keys(cases)) {
        if (select.cases.length && !select.cases.includes(name)) continue;
        scheduled.push({
          model,
          capability,
          name,
          evidence: fields[capability],
        });
      }
    }
  }
  if (!scheduled.length)
    throw new Error('Selection contains no applicable cases.');
  return scheduled;
}

export function plan(rows: Scheduled[]) {
  const grouped = new Map<
    string,
    {
      capability: string;
      case: string;
      expected: { behavior: string; catalog: Record<string, unknown> };
      models: string[];
    }
  >();
  for (const row of rows) {
    const key = `${row.capability}/${row.name}`;
    let item = grouped.get(key);
    if (!item) {
      item = {
        capability: row.capability,
        case: row.name,
        expected: {
          behavior: mapping[row.capability][row.name].expected,
          catalog: {},
        },
        models: [],
      };
      grouped.set(key, item);
    }
    item.models.push(row.model);
    item.expected.catalog[row.model] = row.evidence ?? null;
  }
  return {
    models: [...new Set(rows.map(row => row.model))],
    cases: [...grouped.values()],
  };
}

export async function main(args = process.argv.slice(2)): Promise<void> {
  const select: Selection = { models: [], capabilities: [], cases: [] };
  let preview: 'list' | 'dry-run' | 'show-code' | undefined;
  let output: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--run') continue;
    if (arg === '--list' || arg === '--dry-run' || arg === '--show-code') {
      // Any preview flag always wins over --run, regardless of ordering.
      preview = arg.slice(2) as typeof preview;
    } else if (['--model', '--capability', '--case', '--out'].includes(arg)) {
      const value = args[++i];
      if (value == null || value.startsWith('--'))
        throw new Error(`Missing value for ${arg}`);
      if (arg === '--model') select.models.push(value);
      if (arg === '--capability') select.capabilities.push(value);
      if (arg === '--case') select.cases.push(value);
      if (arg === '--out') output = value;
    } else {
      throw new Error(`Unknown argument ${arg}`);
    }
  }
  const catalog = await loadCatalog();
  const rows = schedule(catalog, select);
  if (preview) {
    if (preview === 'show-code') {
      for (const item of plan(rows).cases) {
        const test = mapping[item.capability][item.case];
        console.log(
          `${item.capability} | ${item.case}\n${test.manual ?? test.run?.toString()}`,
        );
      }
    } else {
      console.log(JSON.stringify(plan(rows), null, 2));
    }
    if (preview === 'dry-run' && output != null) {
      await mkdir(resolve(output), { recursive: true });
      await writeFile(
        join(resolve(output), 'plan.json'),
        JSON.stringify(plan(rows), null, 2) + '\n',
      );
    }
    return;
  }
  globalThis.AI_SDK_LOG_WARNINGS = false;
  const out =
    output == null
      ? fileURLToPath(
          new URL(`.model-capabilities-audit/${timestamp()}/`, import.meta.url),
        )
      : resolve(output);
  if (output == null) {
    await mkdir(
      fileURLToPath(new URL('.model-capabilities-audit/', import.meta.url)),
      { recursive: true },
    );
    // Never silently merge two executions started in the same local second.
    await mkdir(out);
  } else {
    await mkdir(out, { recursive: true });
  }
  // Keep model -> capability -> case iteration visible; no per-provider dispatcher.
  for (const model of [...new Set(rows.map(row => row.model))]) {
    const results: Result[] = [];
    for (const capability of Object.keys(mapping)) {
      for (const [name, test] of Object.entries(mapping[capability])) {
        if (
          !rows.some(
            row =>
              row.model === model &&
              row.capability === capability &&
              row.name === name,
          )
        )
          continue;
        const context = new Context(model);
        let observation: Observation;
        try {
          if (test.manual)
            observation = { status: 'manual', reason: test.manual };
          else if (test.run) observation = await test.run(context);
          else
            observation = {
              status: 'inconclusive',
              reason: 'Case has no executable probe.',
            };
        } catch (error) {
          observation = failure(error, context);
        }
        results.push({
          model,
          capability,
          case: name,
          ...observation,
          request: context.traces[0]?.request ?? null,
          response: context.response,
          ...(context.traces.length > 1
            ? { followUps: context.traces.slice(1) }
            : {}),
        });
        await writeReports(out, model, results);
        console.log(
          `${model} | ${capability} | ${name}: ${observation.status}`,
        );
      }
    }
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(error => {
    // Deliberately omit stack traces and potentially sensitive request objects.
    console.error(
      `Audit stopped: ${error instanceof Error ? error.message : 'unknown error'}`,
    );
    process.exitCode = 1;
  });
}
