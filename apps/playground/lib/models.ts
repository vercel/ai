import { parseModelPath } from './model-path';

const MODELS_URL = 'https://ai-gateway.vercel.sh/v1/models';

/** More columns get too narrow to read, even with horizontal scrolling. */
export const MAX_COLUMNS = 8;

/**
 * Whether the team that pays can use a model, from `model_eligibility` in
 * `GET /v1/models?include_availability=true`. A team on the free tier gets
 * `{ status: 'ineligible', reason: 'plan_restricted' }` for paid models.
 */
export interface ModelEligibility {
  status: 'eligible' | 'ineligible';
  reason?: string;
}

/** Price in US dollars per token, as a range when the price has tiers. */
export interface Price {
  min: number;
  max: number;
}

export interface ModelOption {
  id: string;
  name: string;
  provider: string;
  description?: string;
  contextWindow?: number;

  /**
   * Output tokens to request, from `max_tokens` in the catalog. Missing when
   * the catalog's limit is not below the context window, which some models
   * report, because requesting that many leaves no room for the prompt.
   */
  maxOutputTokens?: number;

  inputPrice?: Price;
  outputPrice?: Price;

  /** Whether the model accepts images in prompts. */
  acceptsImages: boolean;

  /** Missing when the catalog was read without the user's token. */
  eligibility?: ModelEligibility;
}

interface CatalogModel {
  id: string;
  name?: string;
  type: string;
  owned_by?: string;
  description?: string;
  context_window?: number;
  max_tokens?: number;
  pricing?: Record<string, unknown>;
  modalities?: { input?: string[] };
  model_eligibility?: ModelEligibility;
}

// Used when the user's team can use them, which needs AI Gateway credits.
const DEFAULT_MODEL_IDS = [
  'openai/gpt-6-luna',
  'anthropic/claude-haiku-5.5',
] as const;

// Used for teams on the free tier, which cannot use the defaults above.
const FREE_TIER_MODEL_IDS = [
  'openai/gpt-5-mini',
  'google/gemini-2.5-flash',
] as const;

function toPrice(
  pricing: Record<string, unknown> | undefined,
  key: 'input' | 'output',
): Price | undefined {
  const base = Number(pricing?.[key]);
  if (!Number.isFinite(base)) return undefined;

  const tiers = pricing?.[`${key}_tiers`];
  const costs = Array.isArray(tiers)
    ? tiers.map(tier => Number(tier?.cost)).filter(Number.isFinite)
    : [];

  return costs.length > 0
    ? { min: Math.min(base, ...costs), max: Math.max(base, ...costs) }
    : { min: base, max: base };
}

function toModelOption(model: CatalogModel): ModelOption {
  return {
    id: model.id,
    name: model.name ?? model.id,
    provider: model.owned_by ?? model.id.split('/')[0],
    description: model.description,
    contextWindow: model.context_window,
    maxOutputTokens:
      model.max_tokens != null &&
      model.context_window != null &&
      model.max_tokens < model.context_window
        ? model.max_tokens
        : undefined,
    inputPrice: toPrice(model.pricing, 'input'),
    outputPrice: toPrice(model.pricing, 'output'),
    acceptsImages: model.modalities?.input?.includes('image') ?? false,
    eligibility: model.model_eligibility,
  };
}

async function fetchCatalog(accessToken?: string): Promise<CatalogModel[]> {
  // With the user's token, AI Gateway adds `model_eligibility` for the
  // user's team. That response is per user, so it must not be cached. The
  // public catalog is the same for everyone and can be cached.
  const response = accessToken
    ? await fetch(`${MODELS_URL}?include_availability=true`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      })
    : await fetch(MODELS_URL, { next: { revalidate: 60 * 60 } });

  if (!response.ok) {
    throw new Error(`GET /v1/models failed with ${response.status}`);
  }

  const { data }: { data: CatalogModel[] } = await response.json();
  return data;
}

/**
 * Lists the language models that AI Gateway offers. With the user's access
 * token, each model says whether the user's team can use it. Without the
 * token, or if that request fails, the list has no eligibility.
 */
export async function getLanguageModels(
  accessToken?: string,
): Promise<ModelOption[]> {
  let catalog: CatalogModel[];

  try {
    catalog = await fetchCatalog(accessToken);
  } catch (error) {
    if (!accessToken) {
      return DEFAULT_MODEL_IDS.map(id => ({
        id,
        name: id,
        provider: id.split('/')[0],
        // The defaults accept images.
        acceptsImages: true,
      }));
    }

    console.error('Could not read model eligibility:', error);
    return getLanguageModels();
  }

  return (
    catalog
      // Batch variants are not meant for interactive requests.
      .filter(
        model => model.type === 'language' && !model.id.endsWith('-batch'),
      )
      .map(toModelOption)
  );
}

export function isIneligible(model: ModelOption | undefined): boolean {
  return model?.eligibility?.status === 'ineligible';
}

/**
 * Lists the models to suggest, best first. The defaults need AI Gateway
 * credits, so for a team that cannot use them, models that it can use come
 * first.
 */
function getSuggestedModelIds(models: ModelOption[]): string[] {
  const usable = models.filter(model => !isIneligible(model));
  const pick = (ids: readonly string[]) =>
    ids.filter(id => usable.some(model => model.id === id));

  return [
    ...new Set([
      ...pick(DEFAULT_MODEL_IDS),
      ...pick(FREE_TIER_MODEL_IDS),
      ...usable.map(model => model.id),
      ...DEFAULT_MODEL_IDS,
    ]),
  ];
}

/** Returns the models that the two columns start with. */
export function getDefaultModelIds(models: ModelOption[]): [string, string] {
  const [left, right = left] = getSuggestedModelIds(models);
  return [left, right];
}

/**
 * Returns the model for a column that the user adds: the best suggestion
 * that no column uses yet.
 */
export function getNewColumnModelId(
  models: ModelOption[],
  usedIds: string[],
): string {
  const suggested = getSuggestedModelIds(models);
  return suggested.find(id => !usedIds.includes(id)) ?? suggested[0];
}

/**
 * Returns the models in the URL path that AI Gateway offers, or `undefined`
 * when the path names none of them.
 */
export function getModelIdsFromPath(
  models: ModelOption[],
  modelPath: string | undefined,
): string[] | undefined {
  if (!modelPath) return undefined;

  const ids = parseModelPath(modelPath)
    .filter(id => models.some(model => model.id === id))
    .slice(0, MAX_COLUMNS);

  return ids.length > 0 ? ids : undefined;
}
