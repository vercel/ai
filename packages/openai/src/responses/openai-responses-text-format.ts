import type { JSONValue, SharedV4Warning } from '@ai-sdk/provider';
import { normalizeOpenAIJsonSchema } from '../normalize-openai-json-schema';

export type OpenAIResponsesTextFormat =
  | { type: 'text' }
  | {
      type: 'json_schema';
      name: string;
      schema: Record<string, JSONValue>;
      description?: string;
      strict?: boolean;
    };

export function normalizeOpenAIResponsesTextFormat(
  format: OpenAIResponsesTextFormat,
  warnings: SharedV4Warning[],
): OpenAIResponsesTextFormat {
  if (format.type === 'text') {
    return format;
  }

  const normalized = normalizeOpenAIJsonSchema(format.schema);
  warnings.push(...normalized.warnings);
  return {
    ...format,
    schema: normalized.schema as typeof format.schema,
  };
}
