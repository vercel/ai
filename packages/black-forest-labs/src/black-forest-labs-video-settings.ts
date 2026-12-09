import type { BlackForestLabsModelIds } from './black-forest-labs-model-catalog';

// https://docs.bfl.ai/api-reference/utility/generate-a-video-with-flux-3-1
// https://docs.bfl.ai/api-reference/utility/generate-a-video-with-flux-3
export type BlackForestLabsVideoModelId =
  | BlackForestLabsModelIds['video']
  | (string & {});

/**
 * Aspect ratios FLUX 3 video accepts. `auto` lets the model infer the ratio
 * from the prompt and any conditioning media, and is the API default.
 */
export const blackForestLabsVideoAspectRatios = [
  '21:9',
  '2:1',
  '16:9',
  '4:3',
  '1:1',
  '3:4',
  '9:16',
  'auto',
] as const;

/**
 * Aspect ratios the latest FLUX video API (FLUX 3.1 video) accepts.
 */
export const blackForestLabsLatestVideoAspectRatios = [
  ...blackForestLabsVideoAspectRatios,
  '9:21',
] as const;

/**
 * Output resolution tiers FLUX 3 video accepts.
 */
export const blackForestLabsVideoResolutions = ['hd', 'fhd'] as const;

/**
 * Output resolution tiers the latest FLUX video API (FLUX 3.1 video) accepts.
 */
export const blackForestLabsLatestVideoResolutions = [
  ...blackForestLabsVideoResolutions,
  'qhd',
  'uhd',
] as const;
