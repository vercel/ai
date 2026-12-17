import { parseToolCall as coreParseToolCall } from '@ai-sdk/core/internal';
import { asSchema } from '@ai-sdk/provider-utils';

export const parseToolCall: typeof coreParseToolCall = options =>
  coreParseToolCall({ ...options, asSchema: options.asSchema ?? asSchema });
