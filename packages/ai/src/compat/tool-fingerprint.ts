import {
  detectToolDrift,
  type fingerprintTools as coreFingerprintTools,
} from '@ai-sdk/core';
import { fingerprintToolsWithSchema } from '@ai-sdk/core/internal';
import { asSchema } from '@ai-sdk/provider-utils';

export { detectToolDrift };

export const fingerprintTools: typeof coreFingerprintTools = tools =>
  fingerprintToolsWithSchema(tools, asSchema);
