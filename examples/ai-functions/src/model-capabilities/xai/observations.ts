import {
  createXai,
  type XaiProvider,
  type XaiProviderSettings,
} from '@ai-sdk/xai';
import {
  safeParseJSON,
  type WebSocketConstructor,
} from '@ai-sdk/provider-utils';
import { readFile } from 'node:fs/promises';
import { WebSocket } from 'ws';

export type Status =
  | 'supported'
  | 'accepted'
  | 'sdk-interference'
  | 'inconclusive'
  | 'review-required'
  | 'blocked'
  | 'manual'
  | 'unsupported';

export type Trace = { request: unknown; response: unknown };
export type Observation = { status: Status; reason?: string };
export type Case = {
  expected: string;
  sources: string[];
  note?: string;
  requires?: string;
  manual?: string;
  run?: (context: Context) => Promise<Observation>;
};
export type Mapping = Record<string, Record<string, Case>>;
export type Entry = {
  capabilities: Record<string, unknown>;
  providerOptions?: Record<string, unknown>;
  requestConfig?: Record<string, unknown>;
};

export function at(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => {
    if (node == null || typeof node !== 'object') return;
    return (node as Record<string, unknown>)[key];
  }, value);
}

export function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function tokenLogprobs(body: unknown): unknown[] {
  const output = at(body, 'output');
  if (!Array.isArray(output)) return [];
  return output.flatMap(item => {
    const content = at(item, 'content');
    return Array.isArray(content)
      ? content.flatMap(part => {
          const probabilities = at(part, 'logprobs');
          return Array.isArray(probabilities) ? probabilities : [];
        })
      : [];
  });
}

export async function fixture(name: string): Promise<Buffer> {
  return readFile(new URL(`../../../data/${name}`, import.meta.url));
}

export class Context {
  readonly provider: XaiProvider;
  readonly traces: Trace[] = [];
  response: unknown = null;
  warnings: unknown[] = [];
  private streamedText = '';
  private streamedReasoning = '';
  private streamedTools = new Map<string, Record<string, unknown>>();
  private streamedResults: unknown[] = [];
  private finalTranscripts: string[] = [];
  private pendingTranscripts = new Map<string, string>();

  constructor(
    readonly model: string,
    transport: typeof fetch = globalThis.fetch,
    apiKey?: string,
    webSocket?: WebSocketConstructor,
  ) {
    const traces = this.traces;
    const Socket = webSocket ?? (WebSocket as unknown as WebSocketConstructor);
    class RecordedWebSocket extends Socket {
      constructor(
        url: string | URL,
        protocols?: string | string[],
        options?: { headers?: Record<string, string | undefined> },
      ) {
        // The SDK supplies credentials via options.headers; do not inspect them.
        traces.push({
          request: { query: Object.fromEntries(new URL(url).searchParams) },
          response: null,
        });
        super(url, protocols, options);
      }
    }
    this.provider = createXai({
      ...(apiKey == null ? {} : { apiKey }),
      webSocket:
        RecordedWebSocket as unknown as XaiProviderSettings['webSocket'],
      fetch: async (input, init) => {
        let request: unknown = null;
        if (typeof init?.body === 'string') {
          const parsed = await safeParseJSON({ text: init.body });
          request = parsed.success ? parsed.value : '[non-JSON body]';
        } else if (init?.body instanceof FormData) {
          const fields: Record<string, unknown> = {};
          for (const [key, value] of init.body.entries()) {
            const item =
              typeof value === 'string'
                ? value
                : `[file omitted: ${value.type}, ${value.size} bytes]`;
            fields[key] = key in fields ? [fields[key], item].flat() : item;
          }
          request = fields;
        }
        const trace: Trace = { request, response: null };
        this.traces.push(trace);
        const response = await transport(input, init);
        // Only errors are copied; successful output is assembled by public SDK calls.
        if (!response.ok) {
          const text = await response.clone().text();
          const parsed = await safeParseJSON({ text });
          trace.response = parsed.success ? parsed.value : text;
        }
        return response;
      },
    });
  }

  get body(): unknown {
    return this.traces.filter(trace => trace.request != null).at(-1)?.request;
  }

  sent(path: string, value: unknown): boolean {
    return this.traces.length > 0 && equal(at(this.body, path), value);
  }

  capture(result: {
    warnings?: unknown[];
    text?: string;
    reasoningText?: string;
    toolCalls?: unknown;
    toolResults?: unknown;
    output?: unknown;
    segments?: unknown;
    words?: unknown;
    language?: unknown;
    durationInSeconds?: unknown;
    providerMetadata?: unknown;
  }): void {
    this.warnings.push(...(result.warnings ?? []));
    this.response = {
      ...(result.text != null ? { text: result.text } : {}),
      ...(result.reasoningText ? { reasoning: result.reasoningText } : {}),
      ...(result.toolCalls != null ? { toolCalls: result.toolCalls } : {}),
      ...(result.toolResults != null
        ? { toolResults: result.toolResults }
        : {}),
      ...(Object.hasOwn(result, 'output') && result.output != null
        ? { output: result.output }
        : {}),
      ...(result.segments != null ? { segments: result.segments } : {}),
      ...(result.words != null ? { words: result.words } : {}),
      ...(result.language != null ? { language: result.language } : {}),
      ...(result.durationInSeconds != null
        ? { durationInSeconds: result.durationInSeconds }
        : {}),
    };
    const last = this.traces.at(-1);
    if (last) last.response = this.response;
  }

  record(value: unknown): void {
    this.response = value;
    const last = this.traces.at(-1);
    if (last) last.response = value;
  }

  /** Preserve assembled partial output even if a stream later fails. No event dump. */
  event(part: unknown): void {
    const type = at(part, 'type');
    const id = String(at(part, 'toolCallId') ?? at(part, 'id') ?? '');
    if (type === 'text-delta') {
      this.streamedText += String(at(part, 'text') ?? '');
    } else if (type === 'reasoning-delta') {
      this.streamedReasoning += String(at(part, 'text') ?? '');
    } else if (type === 'tool-input-start') {
      this.streamedTools.set(id, {
        toolCallId: id,
        toolName: at(part, 'toolName'),
        inputText: '',
      });
    } else if (type === 'tool-input-delta') {
      const tool = this.streamedTools.get(id);
      if (tool)
        tool.inputText =
          String(tool.inputText ?? '') + String(at(part, 'delta') ?? '');
    } else if (type === 'tool-call') {
      this.streamedTools.set(id, {
        toolCallId: id,
        toolName: at(part, 'toolName'),
        input: at(part, 'input'),
      });
    } else if (type === 'tool-result') {
      this.streamedResults.push({
        toolCallId: id,
        toolName: at(part, 'toolName'),
        input: at(part, 'input'),
        output: at(part, 'output'),
      });
    } else if (type === 'transcript-partial' || type === 'transcript-final') {
      const channel = String(at(part, 'channelIndex') ?? '0');
      if (type === 'transcript-final') {
        this.finalTranscripts.push(String(at(part, 'text') ?? ''));
        this.pendingTranscripts.delete(channel);
      } else
        this.pendingTranscripts.set(channel, String(at(part, 'text') ?? ''));
      this.record({
        text: [
          ...this.finalTranscripts,
          ...this.pendingTranscripts.values(),
        ].join(' '),
      });
      return;
    } else return;
    this.record({
      text: this.streamedText,
      ...(this.streamedReasoning ? { reasoning: this.streamedReasoning } : {}),
      ...(this.streamedTools.size
        ? { toolCalls: [...this.streamedTools.values()] }
        : {}),
      ...(this.streamedResults.length
        ? { toolResults: this.streamedResults }
        : {}),
    });
  }

  check(request: boolean[], behavior?: boolean[]): Observation {
    if (this.warnings.length > 0 || request.some(check => !check)) {
      return {
        status: 'sdk-interference',
        reason: `Request check failures: ${
          request
            .map((ok, i) => (ok ? '' : i + 1))
            .filter(Boolean)
            .join(', ') || 'none'
        }; warnings: ${JSON.stringify(this.warnings)}`,
      };
    }
    if (behavior == null || behavior.length === 0) {
      return {
        status: 'accepted',
        reason:
          'Wire setting was accepted; its effect is not independently observable.',
      };
    }
    return behavior.every(Boolean)
      ? { status: 'supported' }
      : {
          status: 'inconclusive',
          reason: `Behavior check failures: ${behavior
            .map((ok, i) => (ok ? '' : i + 1))
            .filter(Boolean)
            .join(', ')}`,
        };
  }
}

export function failure(error: unknown, context: Context): Observation {
  const lastError = at(error, 'lastError');
  if (lastError) return failure(lastError, context);
  const name = String(at(error, 'name') ?? '');
  const message = String(at(error, 'message') ?? error);
  const statusCode = at(error, 'statusCode');
  const cause = at(error, 'cause');
  if (
    cause &&
    statusCode == null &&
    name !== 'AI_UnsupportedFunctionalityError'
  ) {
    return failure(cause, context);
  }
  const providerError = context.traces.at(-1)?.response;
  const reason = `${name}: ${message}${providerError == null ? '' : `; provider error: ${JSON.stringify(providerError)}`}`;
  if (name === 'AI_UnsupportedFunctionalityError') {
    return { status: 'sdk-interference', reason };
  }
  if (
    typeof statusCode === 'number' &&
    ([401, 403, 404, 408, 409, 429].includes(statusCode) || statusCode >= 500)
  ) {
    return { status: 'blocked', reason };
  }
  if (typeof statusCode === 'number') {
    // Even a generic "unsupported parameter" can mean an invalid combination.
    // Preserve the provider's exact error for review instead of guessing.
    return { status: 'review-required', reason };
  }
  if (name === 'AI_LoadAPIKeyError') return { status: 'blocked', reason };
  return { status: 'inconclusive', reason };
}

/** Arrays and conditional/description objects are atomic catalog cells. */
export function cells(value: unknown, prefix = ''): Record<string, unknown> {
  if (
    value == null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    'condition' in value ||
    'description' in value
  ) {
    return { [prefix]: value };
  }
  return Object.assign(
    {},
    ...Object.entries(value).map(([key, child]) =>
      cells(child, prefix ? `${prefix}.${key}` : key),
    ),
  );
}

export function validateMapping(
  catalog: Record<string, Entry>,
  mapping: Mapping,
): void {
  const fields = new Set(
    Object.values(catalog).flatMap(e => Object.keys(cells(e))),
  );
  const missing = [...fields].filter(field => !(field in mapping));
  const extra = Object.keys(mapping).filter(field => !fields.has(field));
  if (missing.length || extra.length) {
    throw new Error(
      `Catalog mapping mismatch. Missing: ${missing.join(', ')}. Extra: ${extra.join(', ')}`,
    );
  }
}
