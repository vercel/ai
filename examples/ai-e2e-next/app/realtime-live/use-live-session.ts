import {
  experimental_useRealtime as useRealtime,
  type Experimental_UseRealtimeOptions,
} from '@ai-sdk/react';
import { useEffect, useRef, useState } from 'react';
import { createDelegationHandler } from './delegation';

export function useLiveSession(options: Experimental_UseRealtimeOptions) {
  const [inference, setInference] = useState<
    'waiting for speech' | 'active' | 'standby'
  >('waiting for speech');
  const handler = useRef<ReturnType<typeof createDelegationHandler>>();
  const rt = useRealtime({
    ...options,
    onEvent(event) {
      if (event.type === 'session-started') {
        setInference('waiting for speech');
      } else if (event.type === 'custom') {
        if (event.rawType === 'session.paused') setInference('standby');
        if (event.rawType === 'session.resumed') setInference('active');
      } else if (event.type === 'transcript-fragment') {
        // The first transcript can arrive without a first-wake notification.
        setInference(current =>
          current === 'waiting for speech' ? 'active' : current,
        );
      }
      handler.current?.receive(event);
      return options.onEvent?.(event);
    },
  });

  // The app owns any outstanding delegation request, even if the peer drops
  // or the page unmounts without receiving session.closed.
  useEffect(() => {
    if (rt.status !== 'connecting' && rt.status !== 'connected') {
      handler.current?.stop();
      handler.current = undefined;
    }
  }, [rt.status]);
  useEffect(() => () => handler.current?.stop(), []);

  function connectWithDelegation() {
    handler.current?.stop();
    handler.current = createDelegationHandler(rt.sendEvent, message =>
      options.onError?.(new Error(message)),
    );
    return rt.connect();
  }

  return { ...rt, inference, connectWithDelegation };
}
