import { APICallError } from 'ai';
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
// out directly under their catalog fields in capabilities.ts.
export function at(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((current, key) => {
    if (current == null || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[key];
  }, value);
}

export function items(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function leaves(value: unknown, prefix = ''): string[] {
  if (
    value == null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    'condition' in value
  ) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, item]) =>
    leaves(item, prefix ? `${prefix}.${key}` : key),
  );
}

export function classifyError(error: unknown): Outcome {
  if (!APICallError.isInstance(error)) {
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

/** Capture the request body and provider errors, without HTTP/event metadata. */
export function recordingFetch(
  record: (event: unknown) => Promise<void>,
  fetchImplementation: typeof fetch = globalThis.fetch,
): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    await record({
      type: 'http-request',
      body: await parseBody(await request.clone().text()),
      headers: { 'anthropic-beta': request.headers.get('anthropic-beta') },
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
