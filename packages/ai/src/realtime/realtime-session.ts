import {
  UnsupportedFunctionalityError,
  type Experimental_RealtimeModelV4Transport as RealtimeModelTransport,
} from '@ai-sdk/provider';
import type {
  RealtimeClientEvent,
  RealtimeModel,
  RealtimeServerEvent,
  RealtimeSessionConfig,
} from '../types/realtime-model';
import { BrowserRealtimeAudio } from './browser-realtime-audio';
import { BrowserRealtimeTransport } from './browser-realtime-transport';
import { BrowserRealtimeLiveWebSocket } from './browser-realtime-live-websocket';
import { BrowserRealtimeWebRTC } from './browser-realtime-webrtc';
import { RealtimeAttempt } from './realtime-attempt';
import { RealtimeCommandTracker } from './realtime-command-tracker';
import { validateRealtimeSetup } from './validate-realtime-setup';
import {
  createSessionState,
  reduceSessionState,
} from './realtime-session-state';
import {
  createInitialRealtimeState,
  RealtimeEventReducer,
  type RealtimeReducerEffect,
  type RealtimeState,
} from './realtime-event-reducer';

export type { RealtimeSessionState } from './realtime-session-state';
export type { RealtimeState, RealtimeStatus } from './realtime-event-reducer';

export type RealtimeSessionOptions = {
  model: RealtimeModel;
  /** Application endpoints for token, SDP, provider-managed, or relay connections. */
  api:
    | {
        token: string;
        session?: never;
        dataChannelId?: never;
        websocket?: never;
        protocols?: never;
        provider?: never;
      }
    | {
        session: string;
        /** Pre-negotiate the WebRTC event channel with this ID (0–65534). */
        dataChannelId?: number;
        token?: never;
        websocket?: never;
        protocols?: never;
        provider?: never;
      }
    | {
        provider: string;
        token?: never;
        session?: never;
        dataChannelId?: never;
        websocket?: never;
        protocols?: never;
      }
    | {
        websocket: string;
        protocols?: string[];
        token?: never;
        session?: never;
        dataChannelId?: never;
        provider?: never;
      };
  sessionConfig?: Partial<RealtimeSessionConfig>;
  sampleRate?: number;
  maxEvents?: number;
  /** Maximum time to establish transport and receive readiness. Default: 30s. */
  startupTimeoutMs?: number;
  /** Maximum wait for final usage after close(). Default: 15s. */
  closeTimeoutMs?: number;
  /** WebRTC peer disconnect recovery grace period. Default: 5s. */
  rtcDisconnectTimeoutMs?: number;
  /** Continuous PCM only: pause at this budget until resumePlayback(). Default: 2s. */
  maxPlaybackBufferSeconds?: number;
  onToolCall?: (args: {
    toolCall: { toolCallId: string; toolName: string; args: unknown };
  }) => Promise<unknown> | unknown | undefined;
  onEvent?: (event: RealtimeServerEvent) => void;
  onError?: (error: Error) => void;
};

export abstract class AbstractRealtimeSession {
  protected state: RealtimeState = createInitialRealtimeState();
  protected maxEvents: number;
  onToolCall: RealtimeSessionOptions['onToolCall'];
  onEvent: RealtimeSessionOptions['onEvent'];
  onError: RealtimeSessionOptions['onError'];
  private reducer: RealtimeEventReducer;
  private readonly sessionLifecycle: boolean;
  private readonly continuous: boolean;
  private attempt?: RealtimeAttempt;
  private commands?: RealtimeCommandTracker;
  private publication = 0;
  private transport?: BrowserRealtimeTransport;
  private audio?: BrowserRealtimeAudio;
  private pcm?: BrowserRealtimeLiveWebSocket;
  private rtc?: BrowserRealtimeWebRTC;
  private providerTransport?: RealtimeModelTransport;
  private suppliedStream?: MediaStream;
  private captureGeneration = 0;
  private captureRequested = false;
  private readonly toolCallsInResponse = new Set<string>();
  private readonly submittedToolOutputs = new Set<string>();
  private responseToolCallsClosed = false;

  protected abstract setState<K extends keyof RealtimeState>(
    key: K,
    value: RealtimeState[K],
  ): void;

  constructor(private readonly options: RealtimeSessionOptions) {
    const capabilities = options.model.capabilities;
    this.sessionLifecycle =
      capabilities?.startup === 'session-start' ||
      capabilities?.finalization === 'session-close';
    this.continuous = capabilities?.conversation === 'continuous';
    this.maxEvents = options.maxEvents ?? 500;
    if (!Number.isSafeInteger(this.maxEvents) || this.maxEvents < 1)
      throw new Error('maxEvents must be a positive integer');
    for (const timeout of [
      options.startupTimeoutMs ?? 30_000,
      options.closeTimeoutMs ?? 15_000,
      options.rtcDisconnectTimeoutMs ?? 5_000,
    ]) {
      if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 2_147_483_647)
        throw new Error(
          'Realtime timeouts must be positive finite timer durations',
        );
    }
    const budget = options.maxPlaybackBufferSeconds ?? 2;
    if (!Number.isFinite(budget) || budget <= 0)
      throw new Error('maxPlaybackBufferSeconds must be positive and finite');
    this.reducer = new RealtimeEventReducer(this.maxEvents);
    this.onToolCall = options.onToolCall;
    this.onEvent = options.onEvent;
    this.onError = options.onError;
  }

  private validateConnection(): void {
    const { model, api } = this.options;
    if (
      (!this.continuous || api.session != null || api.provider != null) &&
      this.options.maxPlaybackBufferSeconds != null
    )
      throw new Error(
        'maxPlaybackBufferSeconds is supported only for continuous PCM sessions',
      );
    const connection =
      api.provider != null
        ? 'provider'
        : api.session != null
          ? 'webrtc'
          : api.token != null
            ? 'client-secret-websocket'
            : 'server-websocket';
    if (
      !(
        model.capabilities?.connections ?? ['client-secret-websocket']
      ).includes(connection) ||
      (api.provider == null &&
        model.capabilities?.transports != null &&
        !model.capabilities.transports.includes(
          api.session != null ? 'webrtc' : 'websocket',
        ))
    )
      throw new Error(`Realtime model does not support ${connection}`);
    if (api.provider != null) {
      if (model.createTransport == null)
        throw new Error('Realtime model does not support a provider transport');
      return;
    }
    if (api.session != null) {
      if (model.getWebRTCConfig == null)
        throw new Error('Realtime model does not support WebRTC configuration');
      return;
    }
    // Continuous token sessions need an explicit declaration, not the legacy default.
    if (
      this.continuous &&
      api.token != null &&
      !model.capabilities?.connections?.includes('client-secret-websocket')
    )
      throw new Error(
        'Realtime model does not support client-secret-websocket',
      );
    if (api.token != null && model.getWebSocketConfig == null)
      throw new Error(
        'Realtime model does not support client-secret WebSocket configuration',
      );
  }

  connect(): Promise<void>;
  connect(options: { stream?: MediaStream; capture?: boolean }): Promise<void>;
  async connect(connectOptions?: {
    stream?: MediaStream;
    capture?: boolean;
  }): Promise<void> {
    if (this.attempt?.active)
      throw new Error('Realtime session is already active');
    const attempt = new RealtimeAttempt();
    this.attempt = attempt;
    const current = () => this.attempt === attempt && attempt.active;
    try {
      this.applyState({ ...this.state, status: 'connecting' });
      if (!current()) return;
      this.validateConnection();
      const { model, api, sessionConfig } = this.options;
      if (connectOptions?.capture === false) this.stopAudioCapture();
      if (!current()) return;
      if (
        connectOptions?.stream != null &&
        connectOptions.stream !== this.suppliedStream
      ) {
        if (
          this.captureRequested &&
          !this.sessionLifecycle &&
          !this.continuous &&
          api.session == null &&
          api.provider == null
        )
          this.startAudioCapture(connectOptions.stream);
        else this.suppliedStream = connectOptions.stream;
      }
      if (!current()) return;
      this.reducer = new RealtimeEventReducer(this.maxEvents);
      this.toolCallsInResponse.clear();
      this.submittedToolOutputs.clear();
      this.responseToolCallsClosed = false;
      if (this.sessionLifecycle)
        this.applyState({ ...this.state, session: createSessionState() });
      if (!current()) return;
      this.commands = new RealtimeCommandTracker(event => {
        const writable = () =>
          current() &&
          !attempt.transportClosing &&
          attempt.cause == null &&
          (!attempt.closing || event.type === 'session-close');
        if (!writable()) throw new Error('Realtime connection is closed');
        return this.sendTransport(event, writable);
      });
      attempt.timer('startup', this.options.startupTimeoutMs ?? 30_000, () => {
        if (current())
          this.fail(new Error('Realtime session startup timed out'));
      });
      const reportedTransportErrors = attempt.reportedTransportErrors;
      const callbacks = {
        model,
        onEvent: async (event: RealtimeServerEvent) => {
          if (!current()) return;
          try {
            await this.handleServerEvent(event, attempt);
          } catch (error) {
            if (current())
              this.fail(
                error,
                (
                  this.providerTransport ??
                  this.rtc ??
                  this.pcm ??
                  this.transport
                )?.finish(),
              );
          }
        },
        onError: (error: Error) => {
          if (current()) {
            reportedTransportErrors.add(error);
            void this.reportError(error, attempt);
          }
        },
        onFatalError: (error: Error, drain?: Promise<void>) => {
          if (current()) this.fail(error, drain);
        },
        onClosing: () => {
          if (!current()) return;
          attempt.beginClose();
          attempt.transportClosing = true;
          attempt.clearTimer('startup');
          attempt.clearTimer('close');
          this.stopAudioCapture();
          if (!current()) return;
          this.applyState({
            ...this.state,
            status: attempt.cause == null ? 'closing' : 'error',
          });
        },
        onClose: (error?: Error) => {
          if (!current()) return;
          const finalizationConfirmed =
            model.capabilities?.finalization === 'session-close' &&
            this.state.session?.finalization === 'confirmed';
          // Local media can close before remote cleanup settles. The provider's
          // close promise and its deadline own completion during shutdown.
          if (api.provider != null && attempt.closing) {
            if (
              error != null &&
              !finalizationConfirmed &&
              !reportedTransportErrors.has(error)
            ) {
              reportedTransportErrors.add(error);
              void this.reportError(error, attempt);
            }
            return;
          }
          if (error != null && !finalizationConfirmed)
            this.fail(error, undefined, !reportedTransportErrors.has(error));
          else if (!attempt.ready && !finalizationConfirmed)
            this.fail(
              new Error('Realtime connection closed before becoming ready'),
            );
          else this.disconnect();
        },
        onCapturing: (isCapturing: boolean) => {
          if (current()) this.applyState({ ...this.state, isCapturing });
        },
        onPlaying: (isPlaying: boolean) => {
          if (current()) this.applyState({ ...this.state, isPlaying });
        },
      };
      if (api.provider != null) {
        const transport = model.createTransport!(callbacks);
        if (!current()) {
          transport.dispose();
          return;
        }
        this.providerTransport = transport;
        await transport.connect({
          api: api.provider,
          sessionConfig,
          stream: connectOptions?.stream,
          capture: connectOptions?.capture,
          abortSignal: attempt.abort.signal,
        });
      } else if (api.session != null) {
        this.rtc = new BrowserRealtimeWebRTC({
          ...callbacks,
          disconnectTimeoutMs: this.options.rtcDisconnectTimeoutMs,
        });
        await this.rtc.connect({
          api: api.session,
          dataChannelId: api.dataChannelId,
          sessionConfig,
          stream: connectOptions?.stream,
          capture: connectOptions?.capture,
          timeoutMs: this.options.startupTimeoutMs ?? 30_000,
        });
      } else if (this.continuous) {
        const pcm = new BrowserRealtimeLiveWebSocket({
          ...callbacks,
          sessionConfig,
          sampleRate: this.options.sampleRate,
          maxPlaybackBufferSeconds: this.options.maxPlaybackBufferSeconds,
        });
        this.pcm = pcm;
        if (api.websocket != null) {
          pcm.connect({
            url: api.websocket,
            protocols: api.protocols,
            stream: connectOptions?.stream,
            capture: connectOptions?.capture,
          });
        } else if (api.token != null) {
          pcm.prepare({
            stream: connectOptions?.stream,
            capture: connectOptions?.capture,
          });
          const setup = await this.fetchRealtimeSetup(
            api.token,
            sessionConfig,
            attempt,
          );
          if (setup == null || !current() || this.pcm !== pcm) return;
          if (setup.tools != null && setup.tools.length > 0)
            throw new UnsupportedFunctionalityError({
              functionality:
                'Realtime setup tools for continuous sessions; client delegation is application-owned',
            });
          pcm.open({
            mode: 'client-secret',
            token: setup.token,
            url: setup.url,
          });
        }
      } else {
        this.ensureAudio();
        let config: RealtimeSessionConfig = sessionConfig ?? {};
        let token: string | undefined;
        let url = api.websocket;
        if (api.token != null) {
          const setup = await this.fetchRealtimeSetup(
            api.token,
            sessionConfig,
            attempt,
          );
          if (setup == null) return;
          token = setup.token;
          url = setup.url;
          config = {
            ...sessionConfig,
            ...(setup.tools == null ? {} : { tools: setup.tools }),
          };
        }
        if (url == null) throw new Error('Realtime WebSocket URL is missing');
        if (api.token != null && token == null)
          throw new Error('Realtime client-secret connection requires a token');
        this.ensureAudio().ensurePlaybackContext();
        if (!current()) return;
        this.transport = new BrowserRealtimeTransport({
          ...callbacks,
          onServerEvent: callbacks.onEvent,
        });
        this.transport.connect({
          ...(token != null
            ? { mode: 'client-secret' as const, token }
            : { mode: 'relay' as const, protocols: api.protocols }),
          url,
          onOpen: () => {
            const writable = () =>
              current() && !attempt.closing && attempt.cause == null;
            if (!writable()) return;
            return this.sendTransport(
              {
                type: model.capabilities?.startup ?? 'session-update',
                config,
              },
              writable,
            );
          },
        });
      }
    } catch (error) {
      if (current()) this.fail(error);
    }
  }

  /** Fetches the application's token setup; undefined when the attempt ended. */
  private async fetchRealtimeSetup(
    endpoint: string,
    sessionConfig: Partial<RealtimeSessionConfig> | undefined,
    attempt: RealtimeAttempt,
  ) {
    const current = () => this.attempt === attempt && attempt.active;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionConfig }),
      signal: attempt.abort.signal,
    });
    if (!current()) return;
    if (!response.ok)
      throw new Error(`Failed to fetch realtime setup: ${response.status}`);
    const payload: unknown = await response.json().catch(() => {
      throw new Error('Invalid realtime setup response');
    });
    if (!current() || attempt.closing) return;
    return validateRealtimeSetup(payload);
  }

  private fail(error: unknown, drain?: Promise<void>, report = true): void {
    const attempt = this.attempt;
    if (attempt == null || !attempt.active || attempt.cause != null) return;
    attempt.cause = error instanceof Error ? error : new Error(String(error));
    if (drain != null) attempt.beginClose();
    this.applyState({ ...this.state, status: 'error' });
    if (this.attempt !== attempt || !attempt.active) return;
    this.stopAudioCapture();
    if (this.attempt !== attempt || !attempt.active) return;
    if (drain == null) this.disconnect();
    else void this.drainAttempt(attempt, drain);
    if (report) void this.reportError(attempt.cause, attempt);
  }

  private async drainAttempt(
    attempt: RealtimeAttempt,
    drain?: Promise<void>,
  ): Promise<void> {
    if (this.attempt === attempt && attempt.active)
      attempt.timer('drain', 1_000, () => this.finishAttempt(attempt));
    try {
      await drain;
    } catch {
      /* Finalize unconfirmed when draining fails. */
    }
    this.finishAttempt(attempt);
  }

  private finishAttempt(attempt: RealtimeAttempt): void {
    if (this.attempt !== attempt || !attempt.active) return;
    try {
      this.disconnect();
    } catch (error) {
      void this.reportError(error, attempt);
    }
  }

  private closeFailed(attempt: RealtimeAttempt, error: unknown): void {
    if (this.attempt !== attempt || !attempt.active || attempt.transportClosing)
      return;
    attempt.clearTimer('close');
    const transport =
      this.providerTransport ?? this.rtc ?? this.pcm ?? this.transport;
    void this.drainAttempt(attempt, transport?.finish());
    if (error instanceof Error) {
      if (attempt.reportedTransportErrors.has(error)) return;
      attempt.reportedTransportErrors.add(error);
    }
    void this.reportError(error, attempt);
  }

  disconnect(): void {
    const attempt = this.attempt;
    this.captureGeneration++;
    this.captureRequested = false;
    this.suppliedStream = undefined;
    const transport = this.transport;
    const audio = this.audio;
    const pcm = this.pcm;
    const rtc = this.rtc;
    const providerTransport = this.providerTransport;
    this.transport = undefined;
    this.audio = undefined;
    this.pcm = undefined;
    this.rtc = undefined;
    this.providerTransport = undefined;
    this.commands = undefined;
    attempt?.retire();
    transport?.dispose();
    audio?.dispose();
    pcm?.dispose();
    rtc?.dispose();
    providerTransport?.dispose();
    if (this.attempt !== attempt) return;
    const session = this.state.session;
    this.applyState({
      ...this.state,
      status: attempt?.cause != null ? 'error' : 'disconnected',
      isCapturing: false,
      isPlaying: false,
      ...(session != null
        ? {
            session:
              session.finalization === 'confirmed'
                ? session
                : { ...session, finalization: 'unconfirmed' },
          }
        : {}),
    });
  }

  /** Wait for provider cleanup or supported session-close finalization. */
  close(options?: { eventId?: string }): Promise<void> {
    const attempt = this.attempt;
    if (attempt?.closePromise != null) return attempt.closePromise;
    const providerTransport = this.providerTransport;
    if (providerTransport != null && attempt?.active) {
      const promise = attempt.beginClose();
      attempt.clearTimer('startup');
      this.applyState({ ...this.state, status: 'closing' });
      if (this.attempt !== attempt || !attempt.active) return promise;
      this.stopAudioCapture();
      if (this.attempt !== attempt || !attempt.active) return promise;
      attempt.timer('close', this.options.closeTimeoutMs ?? 15_000, () => {
        if (this.attempt === attempt && attempt.active)
          this.fail(new Error('Realtime provider session cleanup timed out'));
      });
      void providerTransport.close().then(
        () => this.finishAttempt(attempt),
        error => this.closeFailed(attempt, error),
      );
      return promise;
    }
    if (
      this.state.status !== 'connected' ||
      this.options.model.capabilities?.finalization !== 'session-close' ||
      attempt == null
    ) {
      this.disconnect();
      return Promise.resolve();
    }
    if (options?.eventId != null) this.commands?.validateId(options.eventId);
    const promise = attempt.beginClose();
    this.applyState({ ...this.state, status: 'closing' });
    if (this.attempt !== attempt || !attempt.active || attempt.transportClosing)
      return promise;
    this.stopAudioCapture();
    if (this.attempt !== attempt || !attempt.active || attempt.transportClosing)
      return promise;
    attempt.timer('close', this.options.closeTimeoutMs ?? 15_000, () =>
      this.finishAttempt(attempt),
    );
    const failed = (error: unknown) => this.closeFailed(attempt, error);
    try {
      void this.commands
        ?.send({ type: 'session-close', eventId: options?.eventId })
        .catch(failed);
    } catch (error) {
      failed(error);
    }
    return promise;
  }

  private sendTransport(
    event: RealtimeClientEvent,
    guard?: () => boolean,
    automaticAudio = false,
  ): Promise<void> {
    const transport =
      this.providerTransport ?? this.rtc ?? this.pcm ?? this.transport;
    if (transport == null) throw new Error('Realtime connection is not open');
    if (transport === this.providerTransport) {
      const attempt = this.attempt;
      const sent = transport.sendEvent(event, guard);
      void sent.catch(error => {
        if (attempt?.active && this.attempt === attempt)
          void this.reportError(error, attempt);
      });
      return sent;
    }
    if (transport === this.transport)
      return this.transport.sendEvent(event, guard, automaticAudio);
    return transport.sendEvent(event, guard);
  }

  sendEvent(event: RealtimeClientEvent): Promise<void> {
    if (
      this.state.status === 'error' ||
      this.state.status === 'closing' ||
      this.attempt?.closing ||
      !this.attempt?.active
    )
      throw new Error('Realtime session is not accepting submissions');
    if (this.sessionLifecycle && this.state.status !== 'connected')
      throw new Error('Realtime session is not accepting submissions');
    if (
      (this.rtc != null && event.type === 'input-audio-append') ||
      ((this.continuous || this.rtc != null) &&
        (event.type === 'input-audio-commit' ||
          event.type === 'input-audio-clear'))
    )
      throw new UnsupportedFunctionalityError({
        functionality:
          'JSON audio commands unsupported for this session transport',
      });
    if (event.type === 'session-close')
      return this.close({ eventId: event.eventId });
    if (event.type === 'session-start' && this.sessionLifecycle)
      throw new Error('Realtime session has already started');
    if (!this.sessionLifecycle && this.state.session == null) {
      const attempt = this.attempt;
      return this.sendTransport(
        event,
        () =>
          this.attempt === attempt &&
          attempt.active &&
          !attempt.closing &&
          attempt.cause == null,
      );
    }
    return this.commands?.send(event) ?? this.sendTransport(event);
  }

  sendTextMessage(text: string): void {
    if (this.continuous)
      throw new UnsupportedFunctionalityError({
        functionality:
          'sendTextMessage for continuous sessions; client-delegation text is application-owned, use context-append for context',
      });
    this.sendEvent({
      type: 'conversation-item-create',
      item: { type: 'text-message', role: 'user', text },
    });
    this.sendEvent({ type: 'response-create' });
    this.applyState(this.reducer.addUserTextMessage(this.state, text));
  }

  sendAudio(audio: string): void {
    const attempt = this.attempt;
    void this.sendEvent({ type: 'input-audio-append', audio }).catch(error => {
      if (attempt?.active && this.attempt === attempt)
        void this.reportError(error, attempt);
    });
  }
  commitAudio(): void {
    this.sendEvent({ type: 'input-audio-commit' });
  }
  clearAudioBuffer(): void {
    this.sendEvent({ type: 'input-audio-clear' });
  }
  requestResponse(options?: { modalities?: string[] }): void {
    this.sendEvent({
      type: 'response-create',
      ...(options != null ? { options } : {}),
    });
  }
  cancelResponse(): void {
    this.sendEvent({ type: 'response-cancel' });
  }

  private sendAutomaticAudio(audio: string): void {
    if (
      this.state.status !== 'connected' ||
      !this.attempt?.active ||
      this.attempt.closing
    )
      return;
    const attempt = this.attempt;
    const failed = (error: unknown) => {
      if (attempt?.active && this.attempt === attempt && !attempt.closing)
        this.fail(error);
    };
    try {
      void this.sendTransport(
        { type: 'input-audio-append', audio },
        () => this.attempt === attempt && attempt.active && !attempt.closing,
        true,
      ).catch(failed);
    } catch (error) {
      failed(error);
    }
  }

  addToolOutput(callId: string, result: unknown): void {
    if (this.continuous)
      throw new UnsupportedFunctionalityError({
        functionality:
          'addToolOutput for continuous sessions; client delegation is application-owned',
      });
    const attempt = this.attempt;
    if (!attempt?.active || attempt.closing || attempt.cause != null)
      throw new Error('Realtime session is not accepting submissions');
    const { state, output } = this.reducer.addToolOutput(
      this.state,
      callId,
      result,
    );
    this.applyState(state);
    if (this.attempt !== attempt || !attempt?.active) return;
    this.sendEvent({
      type: 'conversation-item-create',
      item: { type: 'function-call-output', ...output },
    });
    this.submittedToolOutputs.add(callId);
    this.maybeRequestToolResponse();
  }

  private maybeRequestToolResponse(): void {
    if (
      this.providerTransport != null ||
      this.state.status !== 'connected' ||
      this.attempt?.closing ||
      !this.responseToolCallsClosed ||
      this.toolCallsInResponse.size === 0 ||
      [...this.toolCallsInResponse].some(
        id => !this.submittedToolOutputs.has(id),
      )
    )
      return;
    this.sendEvent({ type: 'response-create' });
    this.toolCallsInResponse.clear();
    this.submittedToolOutputs.clear();
    this.responseToolCallsClosed = false;
  }

  startAudioCapture(stream: MediaStream): void {
    const legacy =
      !this.sessionLifecycle &&
      !this.continuous &&
      this.options.api.session == null &&
      this.options.api.provider == null;
    if (!legacy && this.state.status !== 'connected')
      throw new Error('Realtime session is not accepting capture');
    if (
      this.attempt?.active &&
      (this.attempt.closing || this.attempt.cause != null)
    )
      throw new Error('Realtime session is not accepting capture');
    this.suppliedStream = stream;
    if (legacy) {
      this.captureGeneration++;
      this.captureRequested = true;
      this.ensureAudio().startCapture(stream);
      return;
    }
    const attempt = this.attempt;
    void this.resumeAudioCapture().catch(error => {
      if (attempt?.active) void this.reportError(error, attempt);
    });
  }

  async resumeAudioCapture(): Promise<void> {
    const accepting = () =>
      !this.attempt?.closing &&
      this.attempt?.cause == null &&
      (this.state.status === 'connected' ||
        (!this.sessionLifecycle && this.state.status === 'connecting'));
    if (!accepting())
      throw new Error('Realtime session is not accepting capture');
    this.captureRequested = true;
    if (this.providerTransport != null)
      return this.providerTransport.startCapture(this.suppliedStream);
    if (this.rtc != null) return this.rtc.startCapture(this.suppliedStream);
    if (this.pcm != null) return this.pcm.resumeCapture(this.suppliedStream);
    const audio = this.audio;
    if (audio == null)
      throw new Error('Realtime capture transport is not ready');
    const captureGeneration = ++this.captureGeneration;
    const attempt = this.attempt;
    const supplied = this.suppliedStream;
    const stream =
      supplied ?? (await navigator.mediaDevices.getUserMedia({ audio: true }));
    if (
      !attempt?.active ||
      this.attempt !== attempt ||
      this.audio !== audio ||
      !accepting() ||
      captureGeneration !== this.captureGeneration
    ) {
      if (supplied == null) stream.getTracks().forEach(track => track.stop());
      return;
    }
    audio.startCapture(stream, {
      ownsStream:
        supplied == null ||
        !this.sessionLifecycle ||
        this.options.api.token != null,
    });
  }

  stopAudioCapture(): void {
    this.captureGeneration++;
    this.captureRequested = false;
    if (
      this.audio != null &&
      (!this.sessionLifecycle || this.options.api.token != null)
    )
      this.suppliedStream = undefined;
    const pcm = this.pcm;
    const audio = this.audio;
    const rtc = this.rtc;
    const providerTransport = this.providerTransport;
    const attempt = this.attempt;
    if (providerTransport != null)
      void providerTransport.stopCapture().catch(error => {
        if (attempt?.active && this.attempt === attempt)
          void this.reportError(error, attempt);
      });
    if (rtc != null)
      void rtc.stopCapture().catch(error => {
        if (attempt?.active && this.attempt === attempt)
          void this.reportError(error, attempt);
      });
    pcm?.stopCapture();
    audio?.stopCapture();
  }
  stopPlayback(): void {
    (
      this.providerTransport ??
      this.rtc ??
      this.pcm ??
      this.audio
    )?.stopPlayback();
  }
  async resumePlayback(): Promise<void> {
    await (
      this.providerTransport ??
      this.rtc ??
      this.pcm ??
      this.audio
    )?.resumePlayback();
  }
  dispose(): void {
    this.disconnect();
  }

  private ensureAudio(): BrowserRealtimeAudio {
    if (this.audio != null) return this.audio;
    const { sessionConfig, sampleRate } = this.options;
    const audio = new BrowserRealtimeAudio({
      captureSampleRate:
        sessionConfig?.inputAudioFormat?.rate ?? sampleRate ?? 24000,
      playbackSampleRate:
        sessionConfig?.outputAudioFormat?.rate ?? sampleRate ?? 24000,
      onAudio: value => {
        if (this.audio === audio) this.sendAutomaticAudio(value);
      },
      onError: error => {
        if (this.audio !== audio) return;
        void this.reportError(error, this.attempt);
      },
      onCapturingChange: isCapturing => {
        if (this.audio === audio)
          this.applyState({ ...this.state, isCapturing });
      },
      onPlayingChange: isPlaying => {
        if (this.audio === audio) this.applyState({ ...this.state, isPlaying });
      },
    });
    this.audio = audio;
    return audio;
  }

  private applyState(nextState: RealtimeState): void {
    const publication = ++this.publication;
    const previous = this.state;
    this.state = nextState;
    const update = <K extends keyof RealtimeState>(key: K) => {
      if (publication === this.publication && previous[key] !== nextState[key])
        this.setState(key, nextState[key]);
    };
    update('status');
    update('messages');
    update('events');
    update('isCapturing');
    update('isPlaying');
    update('session');
  }

  private async executeTool(
    callId: string,
    name: string,
    args: unknown,
    attempt: RealtimeAttempt,
  ): Promise<void> {
    if (
      this.continuous ||
      this.attempt !== attempt ||
      !attempt.active ||
      attempt.closing ||
      attempt.cause != null
    )
      return;
    try {
      if (this.onToolCall == null) {
        void this.reportError(
          new Error(`No handler provided for tool "${name}"`),
          attempt,
        );
        return;
      }
      const result = await this.onToolCall({
        toolCall: { toolCallId: callId, toolName: name, args },
      });
      if (
        result !== undefined &&
        this.attempt === attempt &&
        attempt?.active &&
        this.state.status === 'connected'
      )
        this.addToolOutput(callId, result);
    } catch (error) {
      if (attempt.active) void this.reportError(error, attempt);
    }
  }

  private async handleServerEvent(
    event: RealtimeServerEvent,
    attempt: RealtimeAttempt,
  ): Promise<void> {
    const current = () => this.attempt === attempt && attempt.active;
    if (!current()) return;
    if (event.type === 'session-started' && event.delegationMode === 'provider')
      throw new UnsupportedFunctionalityError({
        functionality:
          'Provider delegation mode; this realtime runtime supports client delegation only',
      });
    if (this.continuous && event.type === 'audio-delta')
      throw new UnsupportedFunctionalityError({
        functionality:
          'Turn-based audio-delta in a continuous PCM session; use audio-chunk',
      });
    const command = this.commands?.receive(event);
    const result = await this.reducer.reduceServerEvent(this.state, event);
    if (!current()) return;
    const session =
      this.state.session ??
      (event.type === 'session-started' ? createSessionState() : undefined);
    this.applyState({
      ...result.state,
      status: this.state.status,
      ...(session == null
        ? {}
        : {
            session: reduceSessionState(
              session,
              event,
              this.maxEvents,
              command?.muted,
            ),
          }),
    });
    if (!current()) return;
    for (const effect of result.effects) {
      this.handleReducerEffect(effect, attempt);
      if (!current()) return;
    }
    if (event.type === 'audio-chunk')
      (this.pcm ?? this.audio)?.playAudio(event.delta);
    if (!current()) return;
    if (event.type === 'response-done' && this.toolCallsInResponse.size > 0) {
      this.responseToolCallsClosed = true;
      this.maybeRequestToolResponse();
    }
    if (!current()) return;
    if (event.type === 'session-closed' && session != null) {
      this.disconnect();
      this.notifyEvent(event, attempt, true);
      return;
    }
    if (
      (event.type === 'session-started' ||
        event.type === 'session-created' ||
        event.type === 'session-updated') &&
      attempt.active &&
      !attempt.closing &&
      attempt.cause == null
    ) {
      const ready =
        this.options.model.capabilities?.startup === 'session-start'
          ? event.type === 'session-started'
          : event.type !== 'session-started';
      if (ready) {
        attempt.ready = true;
        attempt.clearTimer('startup');
        this.applyState({ ...this.state, status: 'connected' });
        if (!current() || attempt.closing) return;
        this.pcm?.startCapture();
      }
    }
    if (current()) this.notifyEvent(event, attempt);
  }

  private handleReducerEffect(
    effect: RealtimeReducerEffect,
    attempt: RealtimeAttempt,
  ): void {
    switch (effect.type) {
      case 'play-audio':
        this.audio?.playAudio(effect.delta, effect.itemId);
        break;
      case 'speech-started':
        if (!this.continuous && this.state.isPlaying) {
          const position = this.audio?.getPlaybackPosition();
          this.audio?.stopPlayback();
          if (this.attempt !== attempt || !attempt.active) return;
          if (position != null && !attempt.closing && attempt.cause == null)
            this.sendEvent({
              type: 'conversation-item-truncate',
              itemId: position.itemId,
              contentIndex: 0,
              audioEndMs: position.audioEndMs,
            });
        }
        break;
      case 'tool-call':
        if (this.continuous) break;
        this.toolCallsInResponse.add(effect.callId);
        void this.executeTool(effect.callId, effect.name, effect.args, attempt);
        break;
      case 'error':
        void this.reportError(effect.error, attempt);
        break;
    }
  }

  private async reportError(
    error: unknown,
    attempt?: RealtimeAttempt,
  ): Promise<void> {
    if (this.attempt !== attempt) return;
    try {
      await this.onError?.(
        error instanceof Error ? error : new Error(String(error)),
      );
    } catch {
      /* Application callbacks cannot interrupt cleanup. */
    }
  }

  private notifyEvent(
    event: RealtimeServerEvent,
    attempt: RealtimeAttempt,
    terminal = false,
  ): void {
    if (this.attempt !== attempt || (!attempt.active && !terminal)) return;
    const report = (error: unknown) => {
      if (attempt.active || terminal) void this.reportError(error, attempt);
    };
    try {
      void Promise.resolve(this.onEvent?.(event)).catch(report);
    } catch (error) {
      report(error);
    }
  }
}
