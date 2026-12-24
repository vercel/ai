import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import * as z4 from 'zod/v4';
import {
  gatewayModelDefinitions,
  type GatewayModelRowSpec,
  type GatewayModelType,
} from '../src/gateway-model-catalog';

const API_URL = 'https://ai-gateway.vercel.sh/v1/models';
const REQUEST_TIMEOUT_MS = 30_000;
const OUTPUT_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'gateway-model-catalog.ts',
);

const modelSchema = z4.object({
  id: z4.string(),
  type: z4.string(),
  tags: z4.array(z4.string()).nullish(),
});

const modelsResponseSchema = z4.object({
  data: z4.array(modelSchema),
});

const endpointsResponseSchema = z4.object({
  data: z4.object({
    endpoints: z4.array(z4.object({ provider_name: z4.string() })),
  }),
});

type Model = z4.infer<typeof modelSchema>;
type ModelsResponse = z4.infer<typeof modelsResponseSchema>;

async function fetchModels(): Promise<ModelsResponse> {
  console.log('Fetching models from', API_URL);

  const response = await fetch(API_URL, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to fetch models: HTTP ${response.status} from ${API_URL}`,
    );
  }

  const data = await response.json();

  return modelsResponseSchema.parse(data);
}

/**
 * Builds the catalog row for a model the catalog does not list yet, from the
 * providers its public endpoints list. Returns `undefined` when the model has
 * no listed endpoints (for example `-batch` aliases), because its serving
 * providers are then unknown and a row without providers is invalid.
 */
async function fetchNewModelRow(
  model: Model,
  type: GatewayModelType,
): Promise<GatewayModelRowSpec | undefined> {
  const url = `${API_URL}/${model.id}/endpoints`;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status === 404) {
    return undefined;
  }
  if (!response.ok) {
    throw new Error(
      `Failed to fetch endpoints: HTTP ${response.status} from ${url}`,
    );
  }

  const { data } = endpointsResponseSchema.parse(await response.json());
  const providers = new Set(data.endpoints.map(e => e.provider_name));
  if (providers.size === 0) {
    return undefined;
  }

  // Endpoints name Claude on Vertex `vertexAnthropic`; catalog rows key it as
  // the `vertex` provider with the `vertexAnthropic` flag.
  const vertexAnthropic = providers.delete('vertexAnthropic');
  if (vertexAnthropic) {
    providers.add('vertex');
  }

  return {
    providers: [...providers].sort(),
    ...(type === 'language'
      ? { reasoning: model.tags?.includes('reasoning') === true }
      : {}),
    // Bedrock serves Anthropic models through its Claude integration.
    ...(model.id.startsWith('anthropic/') && providers.has('bedrock')
      ? { bedrockAnthropic: true }
      : {}),
    ...(vertexAnthropic ? { vertexAnthropic: true } : {}),
  };
}

const BEGIN_DEFINITIONS_MARKER = '// BEGIN GENERATED GATEWAY MODEL DEFINITIONS';
const END_DEFINITIONS_MARKER = '// END GENERATED GATEWAY MODEL DEFINITIONS';

function generateModelDefinitionsBlock(
  definitionsByType: Record<
    string,
    Readonly<Record<string, GatewayModelRowSpec>>
  >,
): string {
  const lines = [
    'export const gatewayModelDefinitions = {',
    ...Object.entries(definitionsByType).flatMap(([type, models]) => [
      `  ${type}: {`,
      ...Object.keys(models)
        .sort()
        .map(id => `    ${JSON.stringify(id)}: ${JSON.stringify(models[id])},`),
      '  },',
    ]),
    '} as const satisfies Record<GatewayModelType, Readonly<Record<string, GatewayModelRowSpec>>>;',
  ];

  return lines.join('\n');
}

function generateCatalogFile(
  definitionsByType: Record<
    string,
    Readonly<Record<string, GatewayModelRowSpec>>
  >,
  existingContent?: string,
): string {
  const definitionsBlock = generateModelDefinitionsBlock(definitionsByType);

  if (existingContent) {
    const startIdx = existingContent.indexOf(BEGIN_DEFINITIONS_MARKER);
    const endIdx = existingContent.indexOf(END_DEFINITIONS_MARKER);
    if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
      return (
        existingContent.slice(0, startIdx + BEGIN_DEFINITIONS_MARKER.length) +
        '\n' +
        definitionsBlock +
        '\n' +
        existingContent.slice(endIdx)
      );
    }
  }

  return [
    BEGIN_DEFINITIONS_MARKER,
    definitionsBlock,
    END_DEFINITIONS_MARKER,
    '',
    '/** Known model IDs, derived from the catalog declarations. */',
    'export type GatewayModelIds = {',
    '  [Type in keyof typeof gatewayModelDefinitions]: keyof (typeof gatewayModelDefinitions)[Type];',
    '};',
    '',
  ].join('\n');
}

async function main() {
  const response = await fetchModels();
  const modelsByType: Record<string, Model[]> = {};

  for (const model of response.data) {
    // Gateway's catalog migrates evaluation models to decision one at a time.
    // so treat evaluation as decision for now.
    const type = model.type === 'evaluation' ? 'decision' : model.type;
    if (!Object.hasOwn(gatewayModelDefinitions, type)) {
      throw new Error(`Unsupported model type '${type}'.`);
    }
    if (!modelsByType[type]) {
      modelsByType[type] = [];
    }
    modelsByType[type].push(model);
  }

  if (Object.keys(modelsByType).length > 0) {
    const existingDefs = gatewayModelDefinitions as Readonly<
      Record<GatewayModelType, Readonly<Record<string, GatewayModelRowSpec>>>
    >;
    const mergedByType: Record<
      string,
      Readonly<Record<string, GatewayModelRowSpec>>
    > = { ...existingDefs };

    const skippedIds: string[] = [];
    for (const [type, models] of Object.entries(modelsByType)) {
      const prevForType = existingDefs[type as GatewayModelType] ?? {};
      const nextForType: Record<string, GatewayModelRowSpec> = {};
      for (const model of models) {
        if (Object.hasOwn(prevForType, model.id)) {
          nextForType[model.id] = prevForType[model.id];
          continue;
        }
        const row = await fetchNewModelRow(model, type as GatewayModelType);
        if (row) {
          nextForType[model.id] = row;
        } else {
          skippedIds.push(model.id);
        }
      }
      mergedByType[type] = nextForType;
    }

    if (skippedIds.length > 0) {
      // Emitted as a GitHub Actions annotation so the run summary lists the
      // models that still need a hand-written catalog row.
      console.log(
        `::warning::Skipped models without listed endpoints; add their catalog rows by hand: ${skippedIds.join(', ')}`,
      );
    }

    let existingContent: string | undefined;
    try {
      existingContent = fs.readFileSync(OUTPUT_PATH, 'utf-8');
    } catch {
      existingContent = undefined;
    }

    // Preserve definitions for modalities omitted from the upstream response.
    const content = generateCatalogFile(mergedByType, existingContent);
    fs.writeFileSync(OUTPUT_PATH, content, 'utf-8');
    execFileSync('oxfmt', [OUTPUT_PATH], { stdio: 'inherit' });
  }

  console.log('Model settings updated successfully');
}

main();
