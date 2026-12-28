import { describe, expect, it } from 'vitest';
import { createGoogle } from '../../google-provider';
import { GoogleRealtimeModel } from '../google-realtime-model';
import { GoogleInteractionsRealtimeModel } from './google-interactions-realtime-model';

const createModel = (
  conversation?: 'continuous' | 'turn-based',
  baseURL = 'https://generativelanguage.googleapis.com/v1beta',
) =>
  new GoogleInteractionsRealtimeModel('test-model', {
    provider: 'google.realtime',
    baseURL,
    headers: () => ({ 'x-goog-api-key': 'test-key', omitted: undefined }),
    conversation,
  });

describe('GoogleInteractionsRealtimeModel', () => {
  it.each([
    [undefined, 'turn-based'],
    ['turn-based', 'turn-based'],
    ['continuous', 'continuous'],
  ] as const)('declares capabilities for %s', (conversation, expected) => {
    expect(createModel(conversation).capabilities).toStrictEqual({
      conversation: expected,
      transports: ['websocket'],
      connections: ['server-websocket'],
      startup: 'session-update',
      finalization: 'session-close',
    });
  });

  it('connects to the live interactions endpoint with the API key header', async () => {
    expect(await createModel().getServerWebSocketConfig()).toStrictEqual({
      url: 'wss://generativelanguage.googleapis.com/v1beta/interactions/live',
      headers: { 'x-goog-api-key': 'test-key' },
    });
  });

  it('derives the endpoint from a custom base URL', async () => {
    expect(
      (
        await createModel(
          undefined,
          'http://localhost:8080/proxy/v1beta/',
        ).getServerWebSocketConfig()
      ).url,
    ).toBe('ws://localhost:8080/proxy/v1beta/interactions/live');
  });

  it('rejects unsupported intents', () => {
    const model = createModel();
    const options = { intent: 'transcription' } as const;
    expect(() => model.getServerWebSocketConfig(options)).toThrow(
      /does not support the 'transcription' session intent/,
    );
    expect(() =>
      model.serializeClientEvent({ type: 'session-close' }, options),
    ).toThrow(/does not support/);
    expect(() => model.buildSessionConfig({}, options)).toThrow(
      /does not support/,
    );
  });

  it('builds the create payload without consuming the first session-update', () => {
    const model = createModel();
    expect(model.buildSessionConfig({ instructions: 'A' })).toStrictEqual({
      event_type: 'interaction.create',
      model: 'test-model',
      store: false,
      system_instruction: 'A',
    });
    expect(
      model.serializeClientEvent({ type: 'session-update', config: {} }),
    ).toMatchObject({ event_type: 'interaction.create' });
    expect(
      model.serializeClientEvent({
        type: 'session-update',
        config: { instructions: 'B' },
      }),
    ).toMatchObject({ event_type: 'interaction.update' });
  });

  it('isolates turn state between server connections', () => {
    const model = createModel();
    const first = model.createServerEventParser();
    const second = model.createServerEventParser();
    first({ event_type: 'interaction.status_update', status: 'in_progress' });
    expect(
      second({
        event_type: 'interaction.status_update',
        status: 'in_progress',
      }),
    ).toMatchObject({ type: 'response-created', responseId: 'google-resp-1' });
    expect(
      model.parseServerEvent({
        event_type: 'interaction.status_update',
        status: 'idle',
      }),
    ).toMatchObject({ type: 'custom' });
  });

  it('uses continuous parsing when configured', () => {
    expect(
      createModel('continuous').parseServerEvent({
        event_type: 'output.audio.append',
        data: 'AA',
      }),
    ).toMatchObject({ type: 'audio-chunk', delta: 'AA' });
  });
});

describe('google.experimental_realtime', () => {
  const google = createGoogle({ apiKey: 'test-key' });

  it('defaults to the Live API model', () => {
    expect(google.experimental_realtime('test-model')).toBeInstanceOf(
      GoogleRealtimeModel,
    );
    expect(
      google.experimental_realtime('test-model', { api: 'live' }),
    ).toBeInstanceOf(GoogleRealtimeModel);
  });

  it('selects the Interactions API model explicitly', async () => {
    const model = google.experimental_realtime('test-model', {
      api: 'interactions',
    });
    expect(model).toBeInstanceOf(GoogleInteractionsRealtimeModel);
    expect(model.capabilities.conversation).toBe('turn-based');
    expect(model.provider).toBe('google.generative-ai.realtime');
    expect(await model.getServerWebSocketConfig()).toMatchObject({
      url: 'wss://generativelanguage.googleapis.com/v1beta/interactions/live',
      headers: { 'x-goog-api-key': 'test-key' },
    });
    expect(
      google.experimental_realtime('test-model', {
        api: 'interactions',
        conversation: 'continuous',
      }).capabilities.conversation,
    ).toBe('continuous');
  });

  it.each([
    [{ api: 'other' }, /api must be/],
    [{ conversation: 'continuous' }, /requires api "interactions"/],
    [{ api: 'interactions', conversation: 'other' }, /conversation must be/],
  ])('rejects invalid options %#', (options, message) => {
    expect(() =>
      google.experimental_realtime(
        'test-model',
        options as unknown as { api: 'interactions' },
      ),
    ).toThrow(message);
  });
});
