import { z } from 'zod/v4';
import type { OpenAIKnownLiveModelId } from '../openai-model-catalog';

export type OpenAIRealtimeModelLiveId = OpenAIKnownLiveModelId | (string & {});

const serverEventSelectorSchema = z
  .strictObject({
    type: z.string(),
    responseEvent: z.string().optional(),
  })
  .refine(
    selector =>
      (selector.type === 'response.event') ===
      (selector.responseEvent !== undefined),
    'responseEvent is required for response.event and forbidden for other event types.',
  );

export const openaiRealtimeModelLiveOptionsSchema = z.strictObject({
  /** WebRTC only. Wait for speech before starting inference. */
  wakePolicy: z
    .strictObject({
      type: z.literal('speech'),
      vadThreshold: z.number().min(0).max(1).optional(),
    })
    .optional(),
  /** Return to standby after this many seconds without transcript activity. */
  idleTimeoutSeconds: z.number().int().min(5).max(60).optional(),
  client: z
    .strictObject({
      dataChannel: z.strictObject({
        allowedClientEvents: z
          .union([z.literal('all'), z.array(z.string())])
          .optional(),
        allowedServerEvents: z
          .union([z.literal('all'), z.array(serverEventSelectorSchema)])
          .optional(),
      }),
    })
    .optional(),
  delegation: z
    .strictObject({ type: z.literal('client') })
    .nullable()
    .optional(),
  input: z
    .array(
      z.discriminatedUnion('role', [
        z.strictObject({
          type: z.literal('message'),
          role: z.enum(['developer', 'user']),
          content: z.tuple([
            z.strictObject({ type: z.literal('input_text'), text: z.string() }),
          ]),
        }),
        z.strictObject({
          type: z.literal('message'),
          role: z.literal('assistant'),
          content: z.tuple([
            z.strictObject({
              type: z.enum(['text', 'output_text']),
              text: z.string(),
            }),
          ]),
        }),
      ]),
    )
    .max(128)
    .optional(),
  store: z.boolean().optional(),
  voice: z.strictObject({ id: z.string().min(1) }).optional(),
});

/** Experimental Live options under sessionConfig.providerOptions.openai. */
export type OpenAIRealtimeModelLiveOptions = z.infer<
  typeof openaiRealtimeModelLiveOptionsSchema
>;
