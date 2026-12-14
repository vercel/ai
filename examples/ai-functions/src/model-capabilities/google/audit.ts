import 'dotenv/config';
import { deepStrictEqual } from 'node:assert';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getGoogleLanguageModelEntry } from '@ai-sdk/google/internal';
import { capabilities, type Case } from './capabilities';
import { Context, decide, fields, type Catalog } from './observations';
import { entry, modelFolder, writeReports, type Entry } from './report';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));

export async function loadCatalog(): Promise<Catalog> {
  // At this commit internal exports the resolver, but not googleModelCatalog.
  // Load the actual exported source catalog, never reconstruct IDs by regex.
  const sourceUrl = new URL(
    '../../../../../packages/google/src/google-model-catalog.ts',
    import.meta.url,
  ).href;
  const source = (await import(sourceUrl)) as { googleModelCatalog: Catalog };
  for (const [id, definition] of Object.entries(source.googleModelCatalog)) {
    deepStrictEqual(
      getGoogleLanguageModelEntry(id),
      definition,
      `Built/source catalog mismatch: ${id}`,
    );
  }
  return source.googleModelCatalog;
}

export function validateMapping(
  catalog: Catalog,
  mapping = capabilities,
): void {
  const declared = new Set(
    Object.values(catalog).flatMap(model => Object.keys(fields(model))),
  );
  const mapped = Object.keys(mapping);
  const missing = [...declared].filter(key => !mapped.includes(key));
  const extra = mapped.filter(key => !declared.has(key));
  if (missing.length || extra.length) {
    throw new Error(
      `Catalog mapping mismatch. Missing: ${missing.join(', ') || '(none)'}. Extra: ${extra.join(', ') || '(none)'}.`,
    );
  }
}

type Options = {
  models: string[];
  capabilities: string[];
  cases: string[];
  list: boolean;
  dryRun: boolean;
  showCode: boolean;
  out?: string;
};

export function options(args: string[]): Options {
  const result: Options = {
    models: [],
    capabilities: [],
    cases: [],
    list: false,
    dryRun: false,
    showCode: false,
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--run') continue;
    if (arg === '--list') result.list = true;
    else if (arg === '--dry-run') result.dryRun = true;
    else if (arg === '--show-code') result.showCode = true;
    else if (['--model', '--capability', '--case', '--out'].includes(arg)) {
      const value = args[++i];
      if (!value || value.startsWith('--'))
        throw new Error(`Missing value for ${arg}.`);
      if (arg === '--out') result.out = resolve(value);
      if (arg === '--model') result.models.push(value);
      if (arg === '--capability') result.capabilities.push(value);
      if (arg === '--case') result.cases.push(value);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  return result;
}

export function plan(catalog: Catalog, selected: Options) {
  for (const model of selected.models) {
    if (!(model in catalog)) throw new Error(`Unknown catalog model: ${model}`);
  }
  for (const capability of selected.capabilities) {
    if (!(capability in capabilities))
      throw new Error(`Unknown capability: ${capability}`);
  }
  for (const name of selected.cases) {
    if (!Object.values(capabilities).some(cases => name in cases))
      throw new Error(`Unknown case: ${name}`);
  }
  const models = Object.keys(catalog).filter(
    id => !selected.models.length || selected.models.includes(id),
  );
  const cases = Object.entries(capabilities).flatMap(([capability, named]) =>
    Object.entries(named).flatMap(([name, definition]) => {
      if (
        selected.capabilities.length &&
        !selected.capabilities.includes(capability)
      )
        return [];
      if (selected.cases.length && !selected.cases.includes(name)) return [];
      const eligible = models.filter(id =>
        Object.hasOwn(fields(catalog[id]), capability),
      );
      return [
        {
          capability,
          case: name,
          expected: {
            check: definition.expected,
            catalog: Object.fromEntries(
              eligible.map(id => [id, fields(catalog[id])[capability] ?? null]),
            ),
          },
          models: eligible,
        },
      ];
    }),
  );
  if (!cases.length || !models.length)
    throw new Error('Selection contains no cases/models.');
  return { models, cases };
}

export function localTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

async function runDirectory(): Promise<string> {
  const base = fileURLToPath(
    new URL('.model-capabilities-audit/', import.meta.url),
  );
  await mkdir(base, { recursive: true });
  for (;;) {
    const directory = join(base, localTimestamp());
    try {
      await mkdir(directory);
      return directory;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
}

export async function main(args = process.argv.slice(2)): Promise<void> {
  const selected = options(args);
  const catalog = await loadCatalog();
  validateMapping(catalog);
  for (const named of Object.values(capabilities)) {
    for (const definition of Object.values(named)) {
      for (const source of definition.sources) await access(join(root, source));
    }
  }
  const scheduled = plan(catalog, selected);
  if (selected.list || selected.dryRun || selected.showCode) {
    if (selected.dryRun && selected.out) {
      await mkdir(selected.out, { recursive: true });
      await writeFile(
        join(selected.out, 'plan.json'),
        `${JSON.stringify(scheduled, null, 2)}\n`,
      );
    }
    if (selected.showCode) {
      for (const item of scheduled.cases) {
        const definition = capabilities[item.capability][item.case];
        console.log(
          `${item.capability} | ${item.case}\n${definition.manual ?? definition.run.toString()}`,
        );
      }
    } else {
      console.log(JSON.stringify(scheduled, null, 2));
    }
    return;
  }

  // All warning evidence is retained in reports instead of printed. The SDK
  // logger callback also captures core warnings not surfaced by middleware.
  const previousLogger = globalThis.AI_SDK_LOG_WARNINGS;
  let active: Context | undefined;
  globalThis.AI_SDK_LOG_WARNINGS = event => {
    active?.warnings.push(JSON.stringify(event));
  };
  try {
    const out = selected.out ?? (await runDirectory());
    const folders = scheduled.models.map(modelFolder);
    if (new Set(folders).size !== folders.length)
      throw new Error('Model folder collision after sanitization.');
    for (const model of scheduled.models) {
      const results: Entry[] = [];
      for (const [capability, named] of Object.entries(capabilities)) {
        for (const [name, definition] of Object.entries(named) as [
          string,
          Case,
        ][]) {
          if (
            !scheduled.cases.some(
              item =>
                item.capability === capability &&
                item.case === name &&
                item.models.includes(model),
            )
          )
            continue;
          const context = new Context(
            model,
            fields(catalog[model])[capability],
          );
          active = context;
          let error: unknown;
          if (!definition.manual) {
            try {
              await definition.run(context);
            } catch (caught) {
              error = caught;
            }
          }
          const observation = definition.manual
            ? { status: 'manual' as const, reason: definition.manual }
            : decide(context, error);
          results.push(entry(model, capability, name, observation, context));
          await writeReports(out, model, results);
          console.log(
            `${model} | ${capability} | ${name}: ${observation.status}`,
          );
        }
      }
    }
  } finally {
    globalThis.AI_SDK_LOG_WARNINGS = previousLogger;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(error => {
    console.error(
      `Audit error: ${error instanceof Error ? error.message : 'Unknown error'}`,
    );
    process.exitCode = 1;
  });
}
