import { at, items, parseBody } from './observations';

type Exchange = {
  request: unknown;
  response: Record<string, unknown>;
};

/** Repeated frames of one type (audio appends, deltas) become one count. */
function appendCollapsed(list: unknown[], entry: Record<string, unknown>) {
  const last = list[list.length - 1] as Record<string, unknown> | undefined;
  const repeatable = /append|delta/.test(String(entry.type));
  if (repeatable && last && last.type === entry.type) {
    last.count = Number(last.count ?? 1) + 1;
    return list;
  }
  return [...list, repeatable ? { type: entry.type, count: 1 } : entry];
}

/** Assemble model output; transport events and SDK metadata stay out of reports. */
export function reportRecorder() {
  const exchanges: Exchange[] = [];
  let current: Exchange | undefined;
  let toolCalls = new Map<string, Record<string, unknown>>();

  async function addPart(part: unknown) {
    if (!current) return;
    const response = current.response;
    const type = at(part, 'type');
    if (type === 'text' || type === 'text-delta') {
      response.text =
        String(response.text ?? '') +
        String(at(part, 'text') ?? at(part, 'delta') ?? '');
    } else if (type === 'reasoning' || type === 'reasoning-delta') {
      response.reasoning =
        String(response.reasoning ?? '') +
        String(at(part, 'text') ?? at(part, 'delta') ?? '');
    } else if (type === 'tool-input-start') {
      const call = { name: at(part, 'toolName'), input: '' };
      toolCalls.set(String(at(part, 'id')), call);
      response.toolCalls = [...items(response.toolCalls), call];
    } else if (type === 'tool-input-delta') {
      const call = toolCalls.get(String(at(part, 'id')));
      if (call)
        call.input = String(call.input) + String(at(part, 'delta') ?? '');
    } else if (type === 'tool-call') {
      const input = at(part, 'input');
      const call = {
        name: at(part, 'toolName'),
        input: typeof input === 'string' ? await parseBody(input) : input,
      };
      const draft = toolCalls.get(String(at(part, 'toolCallId')));
      if (draft) Object.assign(draft, call);
      else response.toolCalls = [...items(response.toolCalls), call];
    } else if (type === 'tool-result') {
      response.toolResults = [
        ...items(response.toolResults),
        {
          name: at(part, 'toolName'),
          result: at(part, 'result') ?? at(part, 'output'),
        },
      ];
    } else if (type === 'source' && at(part, 'url')) {
      response.sources = [
        ...items(response.sources),
        { title: at(part, 'title'), url: at(part, 'url') },
      ];
    } else if (type === 'file' || type === 'reasoning-file') {
      response.files = [
        ...items(response.files),
        { mediaType: at(part, 'mediaType'), data: '[binary output omitted]' },
      ];
    } else if (type === 'custom') {
      response.customItems = [
        ...items(response.customItems),
        { kind: at(part, 'kind'), content: '[opaque provider item omitted]' },
      ];
    } else if (type === 'error') {
      response.error = errorResponse(at(part, 'error'));
    }
  }

  const record = async (event: unknown) => {
    const type = at(event, 'type');
    if (type === 'http-request') {
      current = { request: at(event, 'body'), response: {} };
      exchanges.push(current);
      toolCalls = new Map();
    } else if (type === 'provider-result') {
      for (const part of items(at(event, 'result.content')))
        await addPart(part);
    } else if (type === 'provider-stream-event') {
      await addPart(at(event, 'event'));
    } else if (type === 'http-error-response' && current) {
      current.response.error = {
        status: at(event, 'status'),
        message:
          at(event, 'body.error.message') ??
          at(event, 'body.message') ??
          at(event, 'body'),
      };
    } else if (type === 'websocket-open') {
      current = {
        request: { websocket: at(event, 'url'), clientEvents: [] },
        response: { serverEvents: [] },
      };
      exchanges.push(current);
    } else if (type === 'websocket-send' && current) {
      const frame = at(event, 'frame');
      const request = current.request as Record<string, unknown>;
      request.clientEvents = appendCollapsed(
        items(request.clientEvents),
        typeof frame === 'object' && frame != null
          ? (frame as Record<string, unknown>)
          : { type: String(frame) },
      );
    } else if (type === 'websocket-receive' && current) {
      const frame = at(event, 'frame');
      current.response.serverEvents = appendCollapsed(
        items(current.response.serverEvents),
        { type: at(frame, 'type') ?? '[non-JSON frame]' },
      );
      if (at(frame, 'type') === 'error')
        current.response.error = {
          message: at(frame, 'error.message') ?? at(frame, 'message'),
        };
    } else if (type === 'websocket-close' && current) {
      current.response.closed = {
        code: at(event, 'code'),
        ...(at(event, 'reason') ? { reason: at(event, 'reason') } : {}),
      };
    } else if (type === 'model-output') {
      // Cases record outputs that are not language-model content parts
      // (embeddings, images, transcripts, audio) as a short summary.
      if (!current) {
        current = { request: null, response: {} };
        exchanges.push(current);
      }
      Object.assign(current.response, at(event, 'output'));
    }
  };
  return { exchanges, record };
}

function errorResponse(error: unknown) {
  return {
    ...(typeof at(error, 'statusCode') === 'number'
      ? { status: at(error, 'statusCode') }
      : {}),
    message: at(error, 'message') ?? String(error),
  };
}

export function formatResult({
  model,
  capability,
  caseName,
  outcome,
  exchanges,
  checks,
  warnings = [],
  error,
}: {
  model: string;
  capability: string;
  caseName: string;
  outcome: { decision: string; reason: string };
  exchanges: Exchange[];
  checks?: {
    requestChecks: Record<string, boolean>;
    behaviorChecks: Record<string, boolean>;
  };
  warnings?: unknown[];
  error?: unknown;
}) {
  const calls = exchanges.length
    ? exchanges
    : [{ request: null, response: {} }];
  const failure = error != null ? errorResponse(error) : undefined;
  if (failure) {
    // The HTTP body can have a useful provider message even when the SDK's
    // error message is empty (for example, an unrecognized error schema).
    const providerMessage = at(
      calls[calls.length - 1],
      'response.error.message',
    );
    if (providerMessage) failure.message = providerMessage;
    calls[calls.length - 1].response.error = failure;
  }
  const failedChecks = [
    ...Object.entries(checks?.requestChecks ?? {}),
    ...Object.entries(checks?.behaviorChecks ?? {}),
  ]
    .filter(([, passed]) => !passed)
    .map(([name]) => name);
  const warning = warnings
    .map(value =>
      typeof value === 'string'
        ? value
        : (at(value, 'details') ??
          at(value, 'message') ??
          (at(value, 'feature') ? `unsupported: ${at(value, 'feature')}` : '')),
    )
    .filter(Boolean)
    .join('; ');
  const detail = failure
    ? `${failure.status ? `HTTP ${failure.status}: ` : ''}${failure.message}`
    : warning ||
      (failedChecks.length
        ? `Not verified: ${failedChecks.join('; ')}.`
        : outcome.reason);
  // Keep the review list brief; the response retains the provider's full error.
  const summary = String(detail).split(/\s+Did you mean\b/)[0];
  const reason = summary.length > 240 ? summary.slice(0, 240) + '…' : summary;
  return {
    model,
    capability,
    case: caseName,
    status: outcome.decision,
    ...(outcome.decision !== 'supported' && outcome.decision !== 'unsupported'
      ? { reason }
      : {}),
    request: calls[0].request,
    response: Object.keys(calls[0].response).length ? calls[0].response : null,
    ...(calls.length > 1 ? { followUps: calls.slice(1) } : {}),
  };
}

/** Display long text on short lines, and clearly label shortened fixture data. */
export function prettyJSON(value: unknown, secrets: string[] = []): string {
  function readable(input: unknown, key = '', inRequest = false): unknown {
    if (
      /^(authorization|authorizationToken|authorization_token|x-api-key|apiKey|api_key|cookie|set-cookie|token|client_secret)$/i.test(
        key,
      )
    )
      return '[REDACTED]';
    if (/^(signature|encrypted_content|encryptedContent)$/i.test(key))
      return '[opaque signature omitted]';
    if (input === undefined) return undefined;
    if (typeof input === 'string') {
      let text = secrets.reduce(
        (value, secret) =>
          secret ? value.split(secret).join('[REDACTED]') : value,
        input,
      );
      if (/^data:[^;,]+;base64,/.test(text) && text.length > 100)
        return `[${text.slice(5, text.indexOf(';'))} data URL omitted: ${text.length} characters]`;
      if (/^(data|b64_json|audio)$/.test(key) && text.length > 100)
        return `[binary/base64 data omitted: ${text.length} characters]`;
      if (inRequest && text.length > 2000) {
        text =
          text.slice(0, 1200) +
          `\n[${text.length - 1600} characters omitted from request fixture]\n` +
          text.slice(-400);
      }
      if (text.length <= 100 && !text.includes('\n')) return text;
      return text
        .split('\n')
        .flatMap(line => line.match(/.{1,100}(?:[\s,;]|$)|.{1,100}/gu) ?? ['']);
    }
    if (Array.isArray(input))
      return input.map(item => readable(item, key, inRequest));
    if (input != null && typeof input === 'object') {
      return Object.fromEntries(
        Object.entries(input).map(([name, item]) => [
          name,
          readable(item, name, inRequest || name === 'request'),
        ]),
      );
    }
    return input;
  }
  return JSON.stringify(readable(value), null, 2) + '\n';
}
