import type { HarnessV1BridgeToolWire } from '@ai-sdk/harness';
import type { BridgeTurn } from '@ai-sdk/harness/bridge';
import { z } from 'zod/v4';

type ToolResultPart = NonNullable<
  Awaited<ReturnType<BridgeTurn['requestToolResult']>>['toolResult']
>;
type ToolResultOutput = ToolResultPart['output'];
type JSONValue = Extract<ToolResultOutput, { type: 'json' }>['value'];
type ProviderReference = Extract<
  Extract<ToolResultOutput, { type: 'content' }>['value'][number],
  { type: 'file-reference' }
>['providerReference'];

const jsonValueSchema: z.ZodType<JSONValue> = z.json();
const jsonObjectSchema = z.record(z.string(), jsonValueSchema);
const providerOptionsSchema = z.record(z.string(), jsonObjectSchema);
const providerReferenceSchema: z.ZodType<ProviderReference> = z
  .record(z.string(), z.string())
  .refine(
    (value): value is ProviderReference => !('type' in value),
    'Provider reference must not define a `type` property.',
  );

const fileDataSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('data'),
    data: z.string(),
  }),
  z.object({
    type: z.literal('url'),
    url: z.union([
      z.instanceof(URL),
      z.url().transform(value => new URL(value)),
    ]),
    originalUrl: z.string().optional(),
  }),
  z.object({
    type: z.literal('reference'),
    reference: providerReferenceSchema,
  }),
  z.object({
    type: z.literal('text'),
    text: z.string(),
  }),
]);

const toolResultContentPartSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('text'),
    text: z.string(),
    providerOptions: providerOptionsSchema.optional(),
  }),
  z.object({
    type: z.literal('file'),
    data: fileDataSchema,
    mediaType: z.string(),
    filename: z.string().optional(),
    providerOptions: providerOptionsSchema.optional(),
  }),
  z.object({
    type: z.literal('file-data'),
    data: z.string(),
    mediaType: z.string(),
    filename: z.string().optional(),
    providerOptions: providerOptionsSchema.optional(),
  }),
  z.object({
    type: z.literal('file-url'),
    url: z.string(),
    mediaType: z.string().optional(),
    providerOptions: providerOptionsSchema.optional(),
  }),
  z.object({
    type: z.literal('file-id'),
    fileId: z.union([z.string(), z.record(z.string(), z.string())]),
    providerOptions: providerOptionsSchema.optional(),
  }),
  z.object({
    type: z.literal('file-reference'),
    providerReference: providerReferenceSchema,
    providerOptions: providerOptionsSchema.optional(),
  }),
  z.object({
    type: z.literal('image-data'),
    data: z.string(),
    mediaType: z.string(),
    providerOptions: providerOptionsSchema.optional(),
  }),
  z.object({
    type: z.literal('image-url'),
    url: z.string(),
    providerOptions: providerOptionsSchema.optional(),
  }),
  z.object({
    type: z.literal('image-file-id'),
    fileId: z.union([z.string(), z.record(z.string(), z.string())]),
    providerOptions: providerOptionsSchema.optional(),
  }),
  z.object({
    type: z.literal('image-file-reference'),
    providerReference: providerReferenceSchema,
    providerOptions: providerOptionsSchema.optional(),
  }),
  z.object({
    type: z.literal('custom'),
    providerOptions: providerOptionsSchema.optional(),
  }),
]);

export const hostToolRelayToolResultOutputSchema: z.ZodType<ToolResultOutput> =
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('text'),
      value: z.string(),
      providerOptions: providerOptionsSchema.optional(),
    }),
    z.object({
      type: z.literal('json'),
      value: jsonValueSchema,
      providerOptions: providerOptionsSchema.optional(),
    }),
    z.object({
      type: z.literal('execution-denied'),
      reason: z.string().optional(),
      providerOptions: providerOptionsSchema.optional(),
    }),
    z.object({
      type: z.literal('error-text'),
      value: z.string(),
      providerOptions: providerOptionsSchema.optional(),
    }),
    z.object({
      type: z.literal('error-json'),
      value: jsonValueSchema,
      providerOptions: providerOptionsSchema.optional(),
    }),
    z.object({
      type: z.literal('content'),
      value: z.array(toolResultContentPartSchema),
    }),
  ]);

export const hostToolRelayToolResultSchema: z.ZodType<ToolResultPart> =
  z.object({
    type: z.literal('tool-result'),
    toolCallId: z.string(),
    toolName: z.string(),
    output: hostToolRelayToolResultOutputSchema,
    providerOptions: providerOptionsSchema.optional(),
  });

export const hostToolRelayToolSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
  deferLoading: z.boolean().optional(),
}) satisfies z.ZodType<HarnessV1BridgeToolWire>;

export const hostToolCatalogSchema = z.array(hostToolRelayToolSchema);

export const hostToolRelayCatalogNextRequestSchema = z.object({
  afterRevision: z.int().nonnegative(),
});

export const hostToolRelayCatalogSeenRequestSchema = z.object({
  revision: z.int().min(1),
});

export const hostToolRelayInvokeRequestSchema = z.object({
  requestId: z.string(),
  toolName: z.string(),
  input: z.record(z.string(), z.unknown()),
  catalogRevision: z.int(),
});

export const hostToolRelayErrorResponseSchema = z.object({
  error: z.string(),
});

export const hostToolRelayCatalogNextResponseSchema = z.union([
  z.object({
    closed: z.literal(true),
    revision: z.int().nonnegative().optional(),
  }),
  z.object({
    closed: z.literal(false).optional(),
    revision: z.int().nonnegative(),
    tools: z.unknown().optional(),
  }),
]);

export const hostToolRelayInvokeResponseSchema = z.object({
  output: z.unknown(),
  isError: z.boolean().optional(),
  toolResult: hostToolRelayToolResultSchema.optional(),
  correlationToken: z.string(),
});

export const acpHostToolCallResolutionResultSchema = z.object({
  hostToolCall: z
    .object({
      toolName: z.string(),
      input: z.record(z.string(), z.unknown()),
    })
    .nullable(),
});
