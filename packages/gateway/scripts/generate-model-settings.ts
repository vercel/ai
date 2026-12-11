import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import * as z4 from 'zod/v4';
import { gatewayModelIds } from '../src/gateway-model-catalog';

const API_URL = 'https://ai-gateway.vercel.sh/v1/models';
const OUTPUT_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'gateway-model-catalog.ts',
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

const BEGIN_IDS_MARKER = '// BEGIN GENERATED GATEWAY MODEL IDS';
const END_IDS_MARKER = '// END GENERATED GATEWAY MODEL IDS';

function generateModelIdsBlock(
  modelsByType: Record<string, readonly string[]>,
): string {
  const lines = [
    'export const gatewayModelIds = {',
    ...Object.entries(modelsByType).flatMap(([type, modelIds]) => [
      `  ${type}: [`,
      ...[...modelIds].sort().map(id => `    ${JSON.stringify(id)},`),
      '  ],',
    ]),
    '} as const;',
  ];

  return lines.join('\n');
}

function generateCatalogFile(
  modelsByType: Record<string, readonly string[]>,
  existingContent?: string,
): string {
  const idsBlock = generateModelIdsBlock(modelsByType);

  if (existingContent) {
    const startIdx = existingContent.indexOf(BEGIN_IDS_MARKER);
    const endIdx = existingContent.indexOf(END_IDS_MARKER);
    if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
      return (
        existingContent.slice(0, startIdx + BEGIN_IDS_MARKER.length) +
        '\n' +
        idsBlock +
        '\n' +
        existingContent.slice(endIdx)
      );
    }
  }

  return [
    BEGIN_IDS_MARKER,
    idsBlock,
    END_IDS_MARKER,
    '',
    '/** Known model IDs, derived from the catalog declarations. */',
    'export type GatewayModelIds = {',
    '  [Type in keyof typeof gatewayModelIds]: (typeof gatewayModelIds)[Type][number];',
    '};',
    '',
  ].join('\n');
}

async function main() {
  const response = await fetchModels();
  const modelsByType: Record<string, string[]> = {};

  for (const model of response.data) {
    // Gateway's catalog migrates evaluation models to decision one at a time.
    // so treat evaluation as decision for now.
    const type = model.type === 'evaluation' ? 'decision' : model.type;
    if (!Object.hasOwn(gatewayModelIds, type)) {
      throw new Error(`Unsupported model type '${type}'.`);
    }
    if (!modelsByType[type]) {
      modelsByType[type] = [];
    }
    modelsByType[type].push(model.id);
  }

  if (Object.keys(modelsByType).length > 0) {
    let existingContent: string | undefined;
    try {
      existingContent = fs.readFileSync(OUTPUT_PATH, 'utf-8');
    } catch {
      existingContent = undefined;
    }
    // Preserve suggestions for modalities omitted from the upstream response.
    const content = generateCatalogFile(
      {
        ...gatewayModelIds,
        ...modelsByType,
      },
      existingContent,
    );
    fs.writeFileSync(OUTPUT_PATH, content, 'utf-8');
    execFileSync('oxfmt', [OUTPUT_PATH], { stdio: 'inherit' });
  }

  console.log('Model settings updated successfully');
}

main();
