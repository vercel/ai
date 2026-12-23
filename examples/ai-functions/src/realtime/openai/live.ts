import { openai } from '@ai-sdk/openai';
import { experimental_connectRealtime as connectRealtime } from 'ai';
import { WebSocket } from 'ws';
import { run } from '../../lib/run';

// 20 ms of silent mono PCM16 at 24 kHz; replace with microphone audio.
const silence = Buffer.alloc(960).toString('base64');

run(async () => {
  const controller = new AbortController();
  const session = await connectRealtime({
    model: openai.experimental_realtime('gpt-live-1.2'),
    webSocket: WebSocket,
    abortSignal: AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(60_000),
    ]),
    sessionConfig: {
      instructions: 'Keep replies to one short sentence.',
      inputAudioFormat: { type: 'audio/pcm', rate: 24000 },
      outputAudioFormat: { type: 'audio/pcm', rate: 24000 },
      // Reply sooner when the caller pauses: 'low', 'medium' (default) or 'high'.
      providerOptions: { openai: { speechEagerness: 'high' } },
    },
  });

  let audioTimer: ReturnType<typeof setInterval> | undefined;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;
  let outputBytes = 0;
  try {
    for await (const event of session.events) {
      switch (event.type) {
        case 'session-started':
          console.log('Session started:', event.sessionId);
          console.log(
            'Speech eagerness:',
            (event.raw as { session?: { speech_eagerness?: string } }).session
              ?.speech_eagerness,
          );
          await session.send({
            type: 'context-append',
            content: 'Greet the caller now, then listen.',
            delegationId: null,
            providerOptions: { openai: { channel: 'instructions' } },
          });

          audioTimer = setInterval(
            () =>
              void session
                .send({ type: 'input-audio-append', audio: silence })
                .catch(error => controller.abort(error)),
            20,
          );
          break;
        case 'audio-chunk':
          outputBytes += Buffer.from(event.delta, 'base64').length;
          break;
        case 'transcript-fragment':
          if (event.speaker === 'assistant') {
            process.stdout.write(event.delta);
            // Close once the spoken reply has finished.
            clearTimeout(quietTimer);
            quietTimer = setTimeout(() => {
              clearInterval(audioTimer);
              void session.close();
            }, 4_000);
          }
          break;
        case 'session-closed':
          console.log('\nOutput audio bytes:', outputBytes);
          console.log('Final usage:', event.usage);
          return;
        case 'error':
          throw new Error(event.message);
      }
    }
    throw new Error('Socket closed before final usage');
  } finally {
    clearTimeout(quietTimer);
    clearInterval(audioTimer);
  }
});
