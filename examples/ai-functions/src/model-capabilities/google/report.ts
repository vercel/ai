import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Context, Observation, Status } from './observations';

export type Entry = {
  model: string;
  capability: string;
  case: string;
  status: Status;
  reason?: string;
  request: unknown;
  response: unknown;
  followUps?: { request: unknown; response: unknown }[];
};

/** Keep short text as text; long text becomes short, readable lines. */
export function clean(value: unknown, key = ''): unknown {
  if (/authorization|api[-_]?key|credential|password|secret/i.test(key))
    return '[redacted]';
  if (/signature|continuationToken/i.test(key)) return '[opaque value omitted]';
  if (
    /^(headers|requestId|usage|usageMetadata|timestamp|providerMetadata|providerOptions)$/i.test(
      key,
    )
  )
    return undefined;
  if (typeof value === 'function') return undefined;
  if (value instanceof Uint8Array)
    return `[binary omitted: ${value.byteLength} bytes]`;
  if (value && typeof value === 'object') {
    if ('mediaType' in value && 'uint8Array' in value) {
      const file = value as { mediaType: string; uint8Array: Uint8Array };
      return {
        mediaType: file.mediaType,
        data: `[binary omitted: ${file.uint8Array.byteLength} bytes]`,
      };
    }
    if (
      'data' in value &&
      typeof value.data === 'string' &&
      (key === 'inlineData' || ('type' in value && value.type === 'data'))
    ) {
      const mediaType = 'mimeType' in value ? value.mimeType : undefined;
      return {
        ...(mediaType ? { mimeType: mediaType } : {}),
        data: `[fixture/binary omitted: ${Buffer.from(value.data, 'base64').byteLength} bytes]`,
      };
    }
  }
  if (typeof value === 'string') {
    if (
      /^(data|image|imageData|pdfData|audioData|base64|base64Data)$/.test(
        key,
      ) &&
      value.length > 100
    ) {
      return `[large fixture/binary omitted: ${value.length} encoded characters]`;
    }
    const credential = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    const safe = credential
      ? value.replaceAll(credential, '[redacted]')
      : value;
    const redacted = safe
      .replace(/AIza[\w-]+/g, '[redacted]')
      .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
      .replace(/((?:api[_-]?key|key|token)=)[^&\s"']+/gi, '$1[redacted]');
    return redacted.length > 120
      ? redacted
          .split('\n')
          .flatMap(line => line.match(/.{1,100}(?:\s|$)|.{1,100}/g) ?? [''])
      : redacted;
  }
  if (Array.isArray(value))
    return value.map(item => clean(item)).filter(item => item !== undefined);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .map(([name, item]) => [name, clean(item, name)])
        .filter(([, item]) => item !== undefined),
    );
  }
  return value;
}

export function entry(
  model: string,
  capability: string,
  name: string,
  observation: Observation,
  context: Context,
): Entry {
  return {
    model,
    capability,
    case: name,
    ...observation,
    request: context.traces[0]?.request ?? null,
    response: context.traces[0]?.response ?? null,
    ...(context.traces.length > 1
      ? {
          followUps: context.traces
            .slice(1)
            .map(({ request, response }) => ({ request, response })),
        }
      : {}),
  };
}

export function modelFolder(model: string): string {
  return model.replace(/[^A-Za-z0-9._-]/g, '_');
}

export async function writeReports(
  out: string,
  model: string,
  entries: Entry[],
): Promise<void> {
  const directory = join(out, modelFolder(model));
  await mkdir(directory, { recursive: true });
  const review = entries
    .filter(
      item => item.status !== 'supported' && item.status !== 'unsupported',
    )
    .map(({ model, capability, case: name, status, reason }) => ({
      model,
      capability,
      case: name,
      status,
      reason: reason ?? 'Review evidence.',
    }));
  await writeFile(
    join(directory, 'results.json'),
    `${JSON.stringify(clean(entries), null, 2)}\n`,
  );
  await writeFile(
    join(directory, 'review.json'),
    `${JSON.stringify(clean(review), null, 2)}\n`,
  );
}
