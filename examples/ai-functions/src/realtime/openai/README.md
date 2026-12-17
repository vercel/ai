# OpenAI Live with useRealtime

Set `OPENAI_API_KEY` on your server. From `examples/ai-functions`, start the local
WebSocket relay:

```sh
pnpm tsx src/realtime/openai/live-relay.ts
```

Start `examples/ai-e2e-next` with `pnpm dev`, then open `/realtime-live`. The page
defaults to `ws://localhost:4318/live`. For another frontend origin, set
`ALLOWED_ORIGIN` on the relay. The example listens only on loopback. Use TLS (`wss`)
and authenticated upgrades for a deployed application; the local origin check is
not user authentication.

For optional browser-direct WebRTC, select **WebRTC** on the page. Set the provider
key on the Next.js server; `/api/realtime-live` exchanges SDP and returns only the
answer and session ID. That example endpoint requires application authentication
before deployment and overrides delegation and data-channel permissions on the
server. It allows client lifecycle, captions, delegation, mute, context ACKs, and
errors. WebRTC does not require the WebSocket relay.

The example sets `api.dataChannelId` to `4` to pre-negotiate the event channel.
The server forwards this value to `doCreateWebRTCSession` for OpenAI's
`transport.dcid`. Omit `api.dataChannelId` to use standard negotiation.

The WebRTC example uses GPT Live 1.1. An `OPENAI_API_KEY` with Live access
is enough for voice and delegation. With **Wake on speech** enabled, speak
first. After five seconds without transcript activity the model can enter
standby. Keep the microphone active to wake it again. End the call to collect
the final active and paused seconds. OpenAI bills standby at a reduced rate.

To try automatic delegation in development, select a mode before connecting.
Ask “What time is it in New York? Please check the clock.”

- **Automatic via server sideband** attaches a server WebSocket to the new Live
  session before returning the SDP answer. The server receives the transcript
  and delegation events directly and returns commentary with the delegation ID.
  The browser keeps WebRTC for audio, captions and call controls. Run this on
  a local Node.js server that stays alive after responding. The example closes
  the sideband on session end, disconnect or after ten minutes. Start a new
  call if the sideband drops.
- **Automatic via browser** forwards recent captions to the server and sends
  the answer back over the data channel.
- **Manual** lets you supply results yourself.

Both automatic modes use up to 4,000 characters of recent captions.
The server supplies the current New York time to
`openai('gpt-5.4-mini')` with the same OpenAI key. If you set
`AI_GATEWAY_API_KEY`, the server uses `openai/gpt-5.4-mini` through AI Gateway
for that text request. Voice connects directly to OpenAI in both cases.

WebRTC negotiates audio formats through SDP and sends one live audio track,
preferring an enabled, unmuted track. Capture state follows that sender track;
mute or ended events do not silently select another track. Browser microphone
permission and a secure context are required. Use **Resume playback** after a
blocked autoplay attempt. Manual context controls are available on both transports
when the server sideband is off.

The hook owns paced PCM16 capture/playback and uses the OpenAI provider to serialize
and parse events. The relay supplies server credentials and forwards ordered text
frames, with bounded buffering. It has a ten-minute safety deadline; use the page's
End button to request final usage before that deadline. Relay failures and timeouts
close with code `1011`; congestion closes with `1013`. A normal upstream `1000`
close is forwarded as `1000`, and client shutdown closes the upstream. Close reasons
are sanitized; upstream error text is never forwarded as a close reason.

The WebSocket example uses a stable `openai.experimental_realtime('gpt-live-1')` model with
`providerOptions.openai.delegation: { type: 'client' }`. Voice instructions are
editable before connecting. The application handles delegation: inspect client
delegation metadata, choose a known client delegation or **Session-wide**, and
manually append context or a result. The SDK does not execute a Live agent/tool
loop. Any text conversation, agent context, execution, and result validation belong
to the application. Metadata is not a source of invented task arguments.

Context channels are `commentary`, `thinking`, and `instructions`. Use `instructions`
only for trusted application instructions. Local send completion does not prove
provider acceptance, speech, or audible delivery. Captions remain timestamped
fragments in `session.transcripts`, rather than completed `messages` turns.

**Stop local capture** releases the SDK-owned microphone; **Resume local capture**
acquires a new one without reconnecting. A caller-supplied Live stream would instead
remain caller-owned and only be detached on stop. **Mute provider input** changes
remote processing after acknowledgment and does not release the microphone; local
capture and protocol mute are independent. Playback can also be resumed independently.

For borrowed streams, `isCapturing` reflects SDK controls and selected-track events.
An owner assigning `track.enabled` or calling `track.stop()` emits no corresponding
change event (`stop()` does not emit `ended`). Call `startAudioCapture(stream)` or
`resumeAudioCapture()` after external changes to refresh or reattach capture;
replace stopped tracks with live ones. External track state is not polled.

The browser WS runtime currently supports PCM16 only. The low-level provider also
supports G.711 for applications supplying their own encoded streams. Read authoritative
voice seconds from `session.usage` and check `session.finalization`. Only a terminal
provider event parsed by the provider can confirm finalization; neither relay close
code `1000` nor a fulfilled `close()` promise confirms usage. A timeout or dropped
connection without that event leaves usage unconfirmed. The relay forwards frames
without inventing terminal events or usage. Download evidence to inspect session
state and normalized events (audio payloads are omitted from that event log).
