import type {
  Experimental_RealtimeClientEvent as ClientEvent,
  Experimental_RealtimeServerEvent as ServerEvent,
} from 'ai';

// Each connection owns its transcript and outstanding requests. A delegation
// carries an ID and timing metadata, so use the captions for the question.
export function createDelegationHandler(
  send: (event: ClientEvent) => Promise<void>,
  onError: (message: string) => void,
  getAnswer: (
    transcript: string,
    signal: AbortSignal,
  ) => Promise<string> = requestAnswer,
) {
  const controller = new AbortController();
  const handled = new Set<string>();
  let transcript = '';
  let speaker: string | undefined;

  async function answer(delegationId: string) {
    try {
      const content = await getAnswer(transcript, controller.signal);
      if (controller.signal.aborted) return;
      await send({
        type: 'context-append',
        delegationId,
        content,
        providerOptions: { openai: { channel: 'commentary' } },
      });
    } catch (error) {
      if (!controller.signal.aborted) onError(String(error));
    }
  }

  return {
    stop: () => controller.abort(),
    receive(event: ServerEvent) {
      if (controller.signal.aborted) return;
      if (event.type === 'transcript-fragment') {
        if (speaker !== event.speaker) {
          speaker = event.speaker;
          transcript += `\n${speaker}: `;
        }
        transcript = (transcript + event.delta).slice(-4000);
      }
      if (
        event.type === 'delegation-created' &&
        event.target !== 'provider' &&
        !handled.has(event.delegationId)
      ) {
        handled.add(event.delegationId);
        void answer(event.delegationId);
      }
    },
  };
}

async function requestAnswer(transcript: string, signal: AbortSignal) {
  const response = await fetch('/api/realtime-live/delegate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transcript }),
    signal,
  });
  if (!response.ok) throw new Error(`Delegation failed (${response.status})`);
  return response.text();
}
