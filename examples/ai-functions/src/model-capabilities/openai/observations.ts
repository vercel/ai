import {
  APICallError,
  RetryError,
  StreamProviderError,
  UnsupportedFunctionalityError,
} from 'ai';
import { safeParseJSON } from '@ai-sdk/provider-utils';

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

export function unwrapRetryError(error: unknown): unknown {
  return RetryError.isInstance(error)
    ? unwrapRetryError(error.lastError)
    : error;
}

export function classifyError(error: unknown): Outcome {
  error = unwrapRetryError(error);
  if (UnsupportedFunctionalityError.isInstance(error)) {
    return {
      decision: 'sdk-interference',
      reason:
        'The SDK refused the configuration before sending it, so the provider was not asked.',
    };
  }
  if (
    !APICallError.isInstance(error) &&
    !StreamProviderError.isInstance(error)
  ) {
    return {
      decision: 'inconclusive',
      reason:
        'SDK, transport, timeout, or case error; inspect the recorded error.',
    };
  }
  if (
    [401, 403, 404, 408, 409, 429].includes(error.statusCode ?? 0) ||
    (error.statusCode ?? 0) >= 500
  ) {
    return {
      decision: 'blocked',
      reason: `HTTP ${error.statusCode}: access, model availability, quota, or service failure does not establish unsupported.`,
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

/** JSON text output as a value, or undefined when the text is not JSON. */
export function parseJSONText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
