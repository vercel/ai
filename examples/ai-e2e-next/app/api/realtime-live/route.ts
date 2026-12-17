import {
  openai,
  type Experimental_OpenAIRealtimeModelLiveOptions as OpenAIRealtimeModelLiveOptions,
} from '@ai-sdk/openai';
import { z } from 'zod/v4';
import { attachSideband } from './sideband';

const offerSchema = z.object({
  sdp: z.string().max(65536).regex(/\S/),
  dataChannelId: z.int().min(0).max(65534).optional(),
  sessionConfig: z
    .strictObject({
      instructions: z.string().optional(),
      voice: z.string().optional(),
      providerOptions: z
        .object({
          openai: z.record(z.string(), z.unknown()).optional(),
        })
        .optional(),
    })
    .optional(),
});

// This local example needs application authentication before deployment.
// The server, never browser input, selects data-channel permissions.
export async function POST(request: Request) {
  const sideband =
    new URL(request.url).searchParams.get('delegation') === 'server';
  if (sideband && process.env.NODE_ENV === 'production') {
    return new Response(null, { status: 503 });
  }
  const offer = offerSchema.safeParse(await request.json().catch(() => null));
  if (!offer.success) {
    return Response.json({ error: 'Invalid WebRTC offer' }, { status: 400 });
  }
  const { sdp, dataChannelId, sessionConfig } = offer.data;
  const model = openai.experimental_realtime('gpt-live-1.1');
  const result = await model.doCreateWebRTCSession({
    sdp,
    dataChannelId,
    sessionConfig: {
      ...sessionConfig,
      providerOptions: {
        openai: {
          ...sessionConfig?.providerOptions?.openai,
          delegation: { type: 'client' },
          client: {
            dataChannel: {
              allowedClientEvents: [
                'session.close',
                'session.input_audio.mute',
                'session.input_audio.unmute',
                ...(sideband
                  ? []
                  : [
                      'session.instructions.append',
                      'session.thinking.append',
                      'session.commentary.append',
                    ]),
              ],
              allowedServerEvents: [
                { type: 'session.started' },
                { type: 'session.paused' },
                { type: 'session.resumed' },
                { type: 'session.closed' },
                { type: 'session.usage.updated' },
                ...(sideband ? [] : [{ type: 'session.delegation.created' }]),
                { type: 'session.input_transcript.delta' },
                { type: 'session.output_transcript.delta' },
                { type: 'session.input_audio.muted' },
                { type: 'session.input_audio.unmuted' },
                { type: 'session.instructions.appended' },
                { type: 'session.thinking.appended' },
                { type: 'session.commentary.appended' },
                { type: 'error' },
              ],
            },
          },
        } satisfies OpenAIRealtimeModelLiveOptions,
      },
    },
    abortSignal: request.signal,
  });
  if (sideband) {
    try {
      await attachSideband(model, result.sessionId, request.signal);
    } catch {
      return Response.json(
        { error: 'Live sideband unavailable' },
        { status: 502 },
      );
    }
  }
  return Response.json(result);
}
