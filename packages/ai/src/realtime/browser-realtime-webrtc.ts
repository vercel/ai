import { safeParseJSON } from '@ai-sdk/provider-utils';
import type {
  RealtimeClientEvent,
  RealtimeModel,
  RealtimeServerEvent,
  RealtimeSessionConfig,
} from '../types/realtime-model';
import { RealtimeEventChannel } from './realtime-event-channel';

const MAX_SESSION_ANSWER_BYTES = 1024 * 1024;

async function readSessionAnswer(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (reader == null) throw new Error('Invalid realtime session answer');
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    if (
      Number(response.headers.get('content-length')) > MAX_SESSION_ANSWER_BYTES
    )
      throw new Error('Realtime session answer exceeds the 1 MiB limit');
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_SESSION_ANSWER_BYTES)
        throw new Error('Realtime session answer exceeds the 1 MiB limit');
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    void reader.cancel(error).catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function selectAudioTrack(stream: MediaStream): MediaStreamTrack | undefined {
  const live = stream
    .getAudioTracks()
    .filter(track => track.readyState === 'live');
  return live.find(track => track.enabled && !track.muted) ?? live[0];
}

export class BrowserRealtimeWebRTC {
  private pc?: RTCPeerConnection;
  private dc?: RTCDataChannel;
  private codec?: RealtimeEventChannel;
  private stream?: MediaStream;
  private ownsStream = false;
  private audio?: HTMLAudioElement;
  private abort?: AbortController;
  private generation = 0;
  private finishTimer?: ReturnType<typeof setTimeout>;
  private finishing?: 'close' | 'failure';
  private closingNotified = false;
  private disconnectTimer?: ReturnType<typeof setTimeout>;
  private captureGeneration = 0;
  private sender?: RTCRtpSender;
  private senderOperations = Promise.resolve();
  private rejectStartup?: (error: Error) => void;
  private trackCleanups: Array<() => void> = [];

  constructor(
    private readonly options: {
      model: RealtimeModel;
      onEvent: (event: RealtimeServerEvent) => void | Promise<void>;
      onError: (error: Error) => void;
      onFatalError?: (error: Error, drain?: Promise<void>) => void;
      disconnectTimeoutMs?: number;
      onClose: (error?: Error) => void;
      onClosing?: () => void;
      onCapturing: (value: boolean) => void;
      onPlaying: (value: boolean) => void;
    },
  ) {}

  async connect({
    api,
    dataChannelId,
    sessionConfig,
    stream,
    timeoutMs,
    capture = true,
  }: {
    api: string;
    dataChannelId?: number;
    sessionConfig?: Partial<RealtimeSessionConfig>;
    /** Caller-owned tracks are detached, never stopped, on disconnect. */
    stream?: MediaStream;
    timeoutMs: number;
    capture?: boolean;
  }): Promise<void> {
    const generation = this.generation + 1;
    this.dispose();
    const current = () => generation === this.generation;
    if (!current()) return;
    const config = this.options.model.getWebRTCConfig?.();
    if (!current()) return;
    if (config == null)
      throw new Error('This model does not support WebRTC configuration');
    if (
      dataChannelId !== undefined &&
      (!Number.isInteger(dataChannelId) ||
        dataChannelId < 0 ||
        dataChannelId > 65534)
    )
      throw new Error('dataChannelId must be an integer between 0 and 65534');
    const abort = new AbortController();
    this.abort = abort;
    const timeout = setTimeout(
      () => abort.abort(new Error('Realtime startup timed out')),
      timeoutMs,
    );
    const cancelled = new Promise<never>((_, reject) => {
      abort.signal.addEventListener(
        'abort',
        () => reject(abort.signal.reason),
        { once: true },
      );
    });
    const start = async () => {
      const captureGeneration = this.captureGeneration;
      let media = capture
        ? (stream ??
          (await navigator.mediaDevices.getUserMedia({ audio: true })))
        : undefined;
      if (!current() || abort.signal.aborted) {
        if (stream == null) media?.getTracks().forEach(track => track.stop());
        throw new Error('Realtime connection cancelled');
      }
      if (captureGeneration !== this.captureGeneration) {
        if (stream == null) media?.getTracks().forEach(track => track.stop());
        media = undefined;
      }
      this.stream = media;
      this.ownsStream = stream == null;
      const track = media == null ? undefined : selectAudioTrack(media);
      if (media != null && track == null) {
        throw new Error('Realtime requires a live audio track');
      }
      const pc = new RTCPeerConnection();
      this.pc = pc;
      const audio = document.createElement('audio');
      audio.autoplay = true;
      this.audio = audio;
      audio.onplaying = () => {
        if (current()) this.options.onPlaying(true);
      };
      const stopped = () => {
        if (current()) this.options.onPlaying(false);
      };
      audio.onpause = stopped;
      audio.onended = stopped;
      audio.onwaiting = stopped;
      pc.ontrack = event => {
        if (!current()) return;
        audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void audio.play().catch(error => {
          if (current()) this.options.onError(error);
        });
      };
      pc.onconnectionstatechange = () => {
        if (!current()) return;
        if (pc.connectionState === 'connected')
          clearTimeout(this.disconnectTimer);
        else if (pc.connectionState === 'disconnected') {
          clearTimeout(this.disconnectTimer);
          this.disconnectTimer = setTimeout(() => {
            if (current() && pc.connectionState === 'disconnected')
              this.fail(
                new Error(
                  'Realtime peer disconnected beyond recovery grace period',
                ),
              );
          }, this.options.disconnectTimeoutMs ?? 5_000);
        } else if (pc.connectionState === 'closed') {
          this.drainClose(new Error('Realtime peer connection closed'));
        } else if (pc.connectionState === 'failed') {
          this.fail(
            new Error(`Realtime peer connection ${pc.connectionState}`),
          );
        }
      };
      pc.oniceconnectionstatechange = () => {
        if (current() && pc.iceConnectionState === 'failed')
          this.fail(new Error('Realtime ICE connection failed'));
      };
      const dc =
        dataChannelId === undefined
          ? pc.createDataChannel(config.dataChannelLabel)
          : pc.createDataChannel(config.dataChannelLabel, {
              negotiated: true,
              id: dataChannelId,
            });
      this.dc = dc;
      const codec = new RealtimeEventChannel({
        model: this.options.model,
        onEvent: this.options.onEvent,
        onError: this.options.onError,
        onFatalError: error => {
          if (current()) this.fail(error);
        },
        send: data => {
          if (!current() || this.finishing || dc.readyState !== 'open')
            throw new Error('Realtime data channel is not open');
          if (dc.bufferedAmount > 1024 * 1024)
            throw new Error('Realtime data channel buffer is full');
          const encoded =
            typeof data === 'string' ? data : JSON.stringify(data);
          if (!current() || this.finishing || dc.readyState !== 'open')
            throw new Error('Realtime data channel is not open');
          dc.send(encoded);
        },
      });
      if (!current()) {
        codec.dispose();
        return;
      }
      this.codec = codec;
      dc.onmessage = event => {
        if (current()) this.codec?.receive(event.data);
      };
      dc.onclose = () => {
        if (current())
          this.drainClose(new Error('Realtime data channel closed'));
      };
      dc.onerror = () => {
        if (current()) this.fail(new Error('Realtime data channel error'));
      };
      const opened = new Promise<void>((resolve, reject) => {
        this.rejectStartup = reject;
        dc.onopen = () => {
          this.rejectStartup = undefined;
          resolve();
        };
      });
      void opened.catch(() => {});
      const gathered = new Promise<void>(resolve => {
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') resolve();
        };
      });
      this.sender =
        media != null && track != null
          ? pc.addTrack(track, media)
          : pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      this.observeCapture();
      if (!current() || abort.signal.aborted) return;
      const offer = await pc.createOffer();
      if (!current() || abort.signal.aborted) return;
      await pc.setLocalDescription(offer);
      if (pc.iceGatheringState !== 'complete')
        await Promise.race([gathered, cancelled]);
      if (!current() || abort.signal.aborted) return;
      const sdp = pc.localDescription?.sdp;
      if (sdp == null) throw new Error('Realtime offer has no SDP');
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sdp, sessionConfig, dataChannelId }),
        signal: abort.signal,
      });
      if (!response.ok)
        throw new Error(
          `Failed to create realtime session: ${response.status}`,
        );
      const parsed = await safeParseJSON({
        text: await readSessionAnswer(response),
      });
      if (!current() || abort.signal.aborted) return;
      if (
        !parsed.success ||
        typeof parsed.value !== 'object' ||
        parsed.value == null ||
        !('sdp' in parsed.value) ||
        typeof parsed.value.sdp !== 'string' ||
        parsed.value.sdp.trim().length === 0 ||
        !('sessionId' in parsed.value) ||
        typeof parsed.value.sessionId !== 'string' ||
        parsed.value.sessionId.trim().length === 0
      ) {
        throw new Error('Invalid realtime session answer');
      }
      await pc.setRemoteDescription({ type: 'answer', sdp: parsed.value.sdp });
      await Promise.race([opened, cancelled]);
    };
    try {
      await Promise.race([start(), cancelled]);
    } catch (error) {
      if (current()) this.dispose();
      throw error;
    } finally {
      clearTimeout(timeout);
      this.rejectStartup = undefined;
    }
  }

  sendEvent(
    event: RealtimeClientEvent,
    shouldSend?: () => boolean,
  ): Promise<void> {
    if (this.finishing || this.dc?.readyState !== 'open')
      throw new Error('Realtime data channel is not open');
    return this.codec?.send(event, shouldSend) ?? Promise.resolve();
  }

  async resumePlayback(): Promise<void> {
    if (this.audio == null)
      throw new Error('Realtime playback is not connected');
    await this.audio.play();
  }

  stopPlayback(): void {
    this.audio?.pause();
  }

  finish(): Promise<void> {
    return this.codec?.finish() ?? Promise.resolve();
  }

  private fail(error: Error): void {
    if (this.finishing === 'failure') return;
    this.finishing = 'failure';
    clearTimeout(this.finishTimer);
    if (this.rejectStartup != null) {
      this.rejectStartup(error);
      this.abort?.abort(error);
      return;
    }
    const generation = this.generation;
    const drain = this.finish();
    this.notifyClosing();
    if (generation !== this.generation) return;
    void this.stopCaptureForShutdown(generation);
    if (generation !== this.generation) return;
    if (this.options.onFatalError != null) {
      this.options.onFatalError(error, drain);
      return;
    }
    const complete = () => {
      if (generation !== this.generation) return;
      this.dispose();
      try {
        this.options.onClose();
      } catch (cause) {
        this.reportCallbackError(cause);
      }
    };
    this.finishTimer = setTimeout(complete, 1_000);
    void this.awaitDrain(drain, complete);
    try {
      this.options.onError(error);
    } catch {
      /* Cleanup is already scheduled. */
    }
  }

  private drainClose(error: Error): void {
    if (this.finishing) return;
    if (this.rejectStartup != null) {
      this.fail(error);
      return;
    }
    this.finishing = 'close';
    const generation = this.generation;
    const complete = () => {
      if (generation !== this.generation || this.finishing !== 'close') return;
      clearTimeout(this.finishTimer);
      try {
        this.options.onClose(error);
      } catch (cause) {
        this.reportCallbackError(cause);
      } finally {
        if (generation === this.generation) this.dispose();
      }
    };
    this.finishTimer = setTimeout(complete, 1_000);
    void this.awaitDrain(this.finish(), complete);
    this.notifyClosing();
    if (generation !== this.generation) return;
    void this.stopCaptureForShutdown(generation);
  }

  private notifyClosing(): void {
    if (this.closingNotified) return;
    this.closingNotified = true;
    try {
      this.options.onClosing?.();
    } catch (error) {
      this.reportCallbackError(error);
    }
  }

  private async stopCaptureForShutdown(generation: number): Promise<void> {
    try {
      await this.stopCapture();
    } catch (cause) {
      if (generation !== this.generation || this.finishing !== 'close') return;
      try {
        this.fail(cause instanceof Error ? cause : new Error(String(cause)));
      } catch (error) {
        this.reportCallbackError(error);
      }
    }
  }

  private async awaitDrain(
    drain: Promise<void>,
    complete: () => void,
  ): Promise<void> {
    try {
      await drain;
    } catch {
      /* Transport loss still requires finalization. */
    }
    try {
      complete();
    } catch (error) {
      this.reportCallbackError(error);
    }
  }

  private reportCallbackError(error: unknown): void {
    try {
      this.options.onError(
        error instanceof Error ? error : new Error(String(error)),
      );
    } catch {
      /* Application callbacks cannot interrupt teardown. */
    }
  }

  async stopCapture(): Promise<void> {
    const generation = ++this.captureGeneration;
    for (const cleanup of this.trackCleanups) cleanup();
    this.trackCleanups = [];
    if (this.ownsStream)
      this.stream?.getTracks().forEach(track => track.stop());
    this.stream = undefined;
    const pc = this.pc;
    const sender = this.sender;
    await this.queueSenderOperation(async () => {
      if (pc !== this.pc || sender !== this.sender) return;
      if (pc != null && sender != null) await this.detachSender(pc, sender);
      if (generation === this.captureGeneration && pc === this.pc)
        this.options.onCapturing(false);
    });
  }

  async startCapture(supplied?: MediaStream): Promise<void> {
    const generation = this.captureGeneration + 1;
    await this.stopCapture();
    if (
      generation !== this.captureGeneration ||
      this.pc == null ||
      this.finishing
    )
      return;
    const media =
      supplied ?? (await navigator.mediaDevices.getUserMedia({ audio: true }));
    if (
      generation !== this.captureGeneration ||
      this.pc == null ||
      this.finishing
    ) {
      if (supplied == null) media.getTracks().forEach(track => track.stop());
      return;
    }
    const track = selectAudioTrack(media);
    if (track == null) {
      if (supplied == null) media.getTracks().forEach(track => track.stop());
      throw new Error('Realtime requires a live audio track');
    }
    const pc = this.pc;
    const sender = this.sender;
    await this.queueSenderOperation(async () => {
      const current = () =>
        generation === this.captureGeneration &&
        pc === this.pc &&
        sender === this.sender &&
        pc.connectionState !== 'closed' &&
        !this.finishing;
      let attached = false;
      try {
        if (!current() || sender == null) return;
        await sender.replaceTrack(track);
        if (!current()) {
          if (pc === this.pc) await this.detachSender(pc, sender);
          return;
        }
        this.stream = media;
        this.ownsStream = supplied == null;
        attached = true;
        this.observeCapture();
      } finally {
        if (!attached && supplied == null)
          media.getTracks().forEach(track => track.stop());
      }
    });
  }

  private queueSenderOperation(operation: () => Promise<void>): Promise<void> {
    const pending = this.senderOperations.then(operation);
    this.senderOperations = pending.catch(() => {});
    return pending;
  }

  private async detachSender(
    pc: RTCPeerConnection,
    sender: RTCRtpSender,
  ): Promise<void> {
    if (pc.connectionState === 'closed') return;
    try {
      await sender.replaceTrack(null);
    } catch (error) {
      if (pc !== this.pc) return;
      // A rejected detach can still transmit borrowed audio. Close the peer first.
      this.closePeer(pc);
      this.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private closePeer(pc: RTCPeerConnection): void {
    pc.ontrack = null;
    pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null;
    pc.onicegatheringstatechange = null;
    if (pc.connectionState !== 'closed') pc.close();
  }

  private observeCapture(): void {
    const generation = this.captureGeneration;
    const sender = this.sender;
    const track = sender?.track;
    const update = () => {
      if (generation === this.captureGeneration && this.sender === sender)
        this.options.onCapturing(
          sender?.track != null &&
            sender.track.readyState === 'live' &&
            sender.track.enabled &&
            !sender.track.muted,
        );
    };
    if (track != null) {
      for (const event of ['ended', 'mute', 'unmute']) {
        track.addEventListener(event, update);
        this.trackCleanups.push(() => track.removeEventListener(event, update));
      }
    }
    update();
  }

  dispose(): void {
    this.generation++;
    this.captureGeneration++;
    clearTimeout(this.finishTimer);
    clearTimeout(this.disconnectTimer);
    this.finishing = undefined;
    this.closingNotified = false;
    this.senderOperations = Promise.resolve();
    this.abort?.abort(new Error('Realtime connection cancelled'));
    this.abort = undefined;
    this.codec?.dispose();
    this.codec = undefined;
    if (this.dc != null) {
      this.dc.onopen = null;
      this.dc.onclose = null;
      this.dc.onerror = null;
      this.dc.onmessage = null;
      this.dc.close();
      this.dc = undefined;
    }
    if (this.pc != null) {
      this.closePeer(this.pc);
      this.pc = undefined;
    }
    for (const cleanup of this.trackCleanups) cleanup();
    this.trackCleanups = [];
    if (this.ownsStream)
      this.stream?.getTracks().forEach(track => track.stop());
    this.stream = undefined;
    this.sender = undefined;
    if (this.audio != null) {
      this.audio.onplaying = null;
      this.audio.onpause = null;
      this.audio.onended = null;
      this.audio.onwaiting = null;
      this.audio.pause();
      this.audio.srcObject = null;
      this.audio = undefined;
    }
    this.options.onCapturing(false);
    this.options.onPlaying(false);
  }
}
