import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import * as z4 from 'zod/v4';
import { generateProviderOptionKeys } from './generate-provider-option-keys';
import {
  gatewayModelDefinitions,
  type GatewayModelRowSpec,
  type GatewayModelType,
} from '../src/gateway-model-catalog';

const API_URL = 'https://ai-gateway.vercel.sh/v1/models';
const OUTPUT_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'gateway-model-catalog.ts',
);

const KEYS_PATH = path.join(
  path.dirname(OUTPUT_PATH),
  'gateway-provider-option-keys.ts',
);

const modelSchema = z4.object({
  id: z4.string(),
  type: z4.string(),
});

const modelsResponseSchema = z4.object({
  data: z4.array(modelSchema),
});

type ModelsResponse = z4.infer<typeof modelsResponseSchema>;

async function fetchModels(): Promise<ModelsResponse> {
  console.log('Fetching models from', API_URL);

  const response = await fetch(API_URL);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch models: HTTP ${response.status} from ${API_URL}`,
    );
  }

  const data = await response.json();

  return modelsResponseSchema.parse(data);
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
  if (process.argv.includes('--offline')) {
    fs.writeFileSync(
      KEYS_PATH,
      generateProviderOptionKeys(gatewayModelDefinitions),
      'utf-8',
    );
    execFileSync('oxfmt', [KEYS_PATH], { stdio: 'inherit' });
    return;
  }

  const response = await fetchModels();
  const modelsByType: Record<string, string[]> = {};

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
    modelsByType[type].push(model.id);
  }

  if (Object.keys(modelsByType).length > 0) {
    const existingDefs = gatewayModelDefinitions as Readonly<
      Record<GatewayModelType, Readonly<Record<string, GatewayModelRowSpec>>>
    >;
    const mergedByType: Record<
      GatewayModelType,
      Readonly<Record<string, GatewayModelRowSpec>>
    > = { ...existingDefs };

    for (const [type, ids] of Object.entries(modelsByType)) {
      const prevForType = existingDefs[type as GatewayModelType] ?? {};
      const nextForType: Record<string, GatewayModelRowSpec> = {};
      for (const id of ids) {
        nextForType[id] = Object.hasOwn(prevForType, id)
          ? prevForType[id]
          : { providers: [] };
      }
      mergedByType[type as GatewayModelType] = nextForType;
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
    fs.writeFileSync(
      KEYS_PATH,
      generateProviderOptionKeys(mergedByType),
      'utf-8',
    );
    execFileSync('oxfmt', [OUTPUT_PATH, KEYS_PATH], { stdio: 'inherit' });
  }

  console.log('Model settings updated successfully');
}

main();
