import { APICallError, UnsupportedFunctionalityError } from 'ai';
import {
  safeParseJSON,
  type WebSocketConstructor,
  type WebSocketLike,
} from '@ai-sdk/provider-utils';
import { WebSocket } from 'ws';

export type Decision =
  | 'supported'
  | 'accepted'
  | 'inconclusive'
  | 'blocked'
  | 'sdk-interference'
  | 'manual'
  | 'review-required';
export type Outcome = { decision: Decision; reason: string };

// These helpers only read values and record evidence. SDK requests are written
// out directly under their catalog fields in capabilities/*.ts.
export function at(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((current, key) => {
    if (current == null || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[key];
  }, value);
}

export function items(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Catalog field paths. Arrays, `{ condition }` cells, and `{ description }`
 * cells (for example image sizes) are single catalog values, not sections.
 */
export function leaves(value: unknown, prefix = ''): string[] {
  if (
    value == null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    'condition' in value ||
    'description' in value
  ) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, item]) =>
    leaves(item, prefix ? `${prefix}.${key}` : key),
  );
}

/**
 * `providerError` is the provider error the recorder captured for this case
 * (an HTTP error body or a WebSocket error event), if any. It classifies
 * failures that the SDK surfaces as plain errors, such as WebSocket sessions
 * and the realtime client-secret request.
 */
export function classifyError(
  error: unknown,
  providerError?: { status?: unknown },
): Outcome {
  if (UnsupportedFunctionalityError.isInstance(error)) {
    return {
      decision: 'sdk-interference',
      reason:
        'The SDK refused the configuration before sending it, so the provider was not asked.',
    };
  }
  const status = APICallError.isInstance(error)
    ? (error.statusCode ?? 0)
    : typeof providerError?.status === 'number'
      ? providerError.status
      : undefined;
  if (status === undefined && providerError == null) {
    return {
      decision: 'inconclusive',
      reason:
        'SDK, transport, timeout, or case error; inspect the recorded error.',
    };
  }
  if (
    status !== undefined &&
    ([401, 403, 404, 408, 409, 429].includes(status) || status >= 500)
  ) {
    return {
      decision: 'blocked',
      reason: `HTTP ${status}: access, model availability, quota, or service failure does not establish unsupported.`,
    };
  }
  return {
    decision: 'review-required',
    reason:
      'Provider rejected this request. Inspect its error to distinguish unsupported features, prerequisites, and invalid combinations.',
  };
}

export function decide(
  result: {
    requestChecks: Record<string, boolean>;
    behaviorChecks: Record<string, boolean>;
  },
  warnings: unknown[],
): Outcome {
  if (
    warnings.length > 0 ||
    Object.values(result.requestChecks).some(passed => !passed)
  ) {
    return {
      decision: 'sdk-interference',
      reason:
        'SDK warnings or a changed/omitted setting prevent verification of the requested configuration.',
    };
  }
  if (Object.values(result.behaviorChecks).some(passed => !passed)) {
    return {
      decision: 'inconclusive',
      reason:
        'Expected behavior was not observed. This does not establish unsupported.',
    };
  }
  if (Object.keys(result.behaviorChecks).length === 0) {
    return {
      decision: 'accepted',
      reason:
        'The setting reached the API and was accepted; its effect still needs review.',
    };
  }
  return {
    decision: 'supported',
    reason: 'The explicit request and behavior checks passed.',
  };
}

export async function parseBody(body: string): Promise<unknown> {
  const parsed = await safeParseJSON({ text: body });
  return parsed.success ? parsed.value : body;
}

/** Multipart fields as plain values; uploaded files become a short label. */
async function readFormData(request: Request): Promise<unknown> {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of (await request.clone().formData()).entries()) {
    const item =
      typeof value === 'string'
        ? value
        : `[file omitted: ${value.type || 'unknown type'}, ${value.size} bytes]`;
    const name = key.endsWith('[]') ? key.slice(0, -2) : key;
    if (key.endsWith('[]') || name in fields)
      fields[name] = [...items(fields[name] ?? []), item];
    else fields[name] = item;
  }
  return fields;
}

/** Capture request bodies and provider errors, without HTTP/event metadata. */
export function recordingFetch(
  record: (event: unknown) => Promise<void>,
  fetchImplementation: typeof fetch = globalThis.fetch,
): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const contentType = request.headers.get('content-type') ?? '';
    await record({
      type: 'http-request',
      path: new URL(request.url).pathname,
      body: contentType.startsWith('multipart/form-data')
        ? await readFormData(request)
        : await parseBody(await request.clone().text()),
    });
    const response = await fetchImplementation(request);
    if (!response.ok) {
      await record({
        type: 'http-error-response',
        status: response.status,
        body: await parseBody(await response.clone().text()),
      });
    }
    return response;
  };
}

/** Readable frame content; audio and other base64 payloads become labels. */
function readFrame(data: unknown): unknown {
  const text =
    typeof data === 'string'
      ? data
      : ArrayBuffer.isView(data) || data instanceof ArrayBuffer
        ? Buffer.from(data as ArrayBuffer).toString('utf8')
        : String(data);
  try {
    return JSON.parse(text, (key, value) =>
      typeof value === 'string' &&
      value.length > 200 &&
      /^(audio|delta|data)$/.test(key)
        ? `[base64 audio omitted: ${value.length} characters]`
        : value,
    );
  } catch {
    return `[binary frame omitted: ${text.length} bytes]`;
  }
}

/**
 * WebSocket constructor for `createOpenAI({ webSocket })` and for realtime
 * cases. It uses `ws` (which accepts handshake headers) and records the URL and
 * JSON frames. Subprotocols carry credentials and are never recorded.
 */
export function recordingWebSocket(
  record: (event: unknown) => Promise<void>,
  implementation: typeof WebSocket = WebSocket,
): WebSocketConstructor {
  return class RecordingWebSocket implements WebSocketLike {
    private readonly socket: WebSocket;
    onopen: WebSocketLike['onopen'] = null;
    onmessage: WebSocketLike['onmessage'] = null;
    onerror: WebSocketLike['onerror'] = null;
    onclose: WebSocketLike['onclose'] = null;

    constructor(
      url: string | URL,
      protocols?: string | string[],
      options?: { headers?: Record<string, string | undefined> },
    ) {
      const address = new URL(String(url));
      void record({
        type: 'websocket-open',
        url: `${address.origin}${address.pathname}${address.search}`,
      });
      const headers = Object.fromEntries(
        Object.entries(options?.headers ?? {}).filter(
          (entry): entry is [string, string] => entry[1] != null,
        ),
      );
      this.socket = new implementation(url, protocols, {
        headers,
        handshakeTimeout: 30000,
      });
      this.socket.onopen = event => this.onopen?.(event);
      this.socket.onerror = event => {
        void record({ type: 'websocket-error', message: event.message });
        this.onerror?.(event);
      };
      this.socket.onclose = event => {
        void record({
          type: 'websocket-close',
          code: event.code,
          reason: event.reason,
        });
        this.onclose?.(event);
      };
      this.socket.onmessage = event => {
        void record({
          type: 'websocket-receive',
          frame: readFrame(event.data),
        });
        this.onmessage?.({ data: event.data });
      };
    }

    get readyState() {
      return this.socket.readyState;
    }
    get bufferedAmount() {
      return this.socket.bufferedAmount;
    }
    get binaryType() {
      return this.socket.binaryType;
    }
    set binaryType(value: string) {
      this.socket.binaryType = value as WebSocket['binaryType'];
    }
    send(data: string | Uint8Array | ArrayBuffer) {
      void record({ type: 'websocket-send', frame: readFrame(data) });
      this.socket.send(data);
    }
    close(code?: number, reason?: string) {
      this.socket.close(code, reason);
    }
  };
}

/**
 * A recorded WebSocket for realtime cases: `send` writes one JSON frame and
 * `next` waits for the next server frame. Event handling stays in each case.
 */
export async function openRealtimeSocket({
  webSocket,
  url,
  protocols,
  headers,
  timeoutMs = 60000,
}: {
  webSocket: WebSocketConstructor;
  url: string;
  protocols?: string[];
  headers?: Record<string, string | undefined>;
  timeoutMs?: number;
}) {
  const socket = new webSocket(url, protocols, { headers });
  const frames: unknown[] = [];
  const waiting: Array<{
    resolve: (frame: unknown) => void;
    reject: (error: Error) => void;
  }> = [];
  let failure: Error | undefined;
  const fail = (error: Error) => {
    failure ??= error;
    for (const waiter of waiting.splice(0)) waiter.reject(error);
  };
  socket.onmessage = event => {
    const frame = JSON.parse(String(event.data));
    const waiter = waiting.shift();
    if (waiter) waiter.resolve(frame);
    else frames.push(frame);
  };
  socket.onclose = event =>
    fail(new Error(`WebSocket closed (${at(event, 'code')}).`));
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve();
    socket.onerror = event =>
      reject(
        new Error(`WebSocket error: ${at(event, 'message') ?? 'unknown'}`),
      );
  });
  socket.onerror = event =>
    fail(new Error(`WebSocket error: ${at(event, 'message') ?? 'unknown'}`));
  return {
    send(frame: unknown) {
      socket.send(JSON.stringify(frame));
    },
    async next(): Promise<unknown> {
      const frame = frames.shift();
      if (frame !== undefined) return frame;
      if (failure) throw failure;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Timed out waiting for a server event.')),
          timeoutMs,
        );
        waiting.push({
          resolve: value => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: error => {
            clearTimeout(timer);
            reject(error);
          },
        });
      });
    },
    close() {
      socket.onclose = null;
      socket.close(1000);
    },
  };
}

/** JSON text output as a value, or undefined when the text is not JSON. */
export function parseJSONText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
