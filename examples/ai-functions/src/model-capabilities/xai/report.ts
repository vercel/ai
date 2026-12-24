import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Status } from './observations';

export type Result = {
  model: string;
  capability: string;
  case: string;
  status: Status;
  reason?: string;
  request: unknown;
  response: unknown;
  followUps?: { request: unknown; response: unknown }[];
};

export function folder(model: string): string {
  return model.replace(/[^A-Za-z0-9._-]/g, '_') || '_default';
}

export function timestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function clean(value: unknown, key = ''): unknown {
  if (/authorization|api.?key|secret|password|access.?token/i.test(key)) {
    return '[credential redacted]';
  }
  if (/signature|encrypted_content|reasoningEncryptedContent/i.test(key)) {
    return '[opaque signature omitted]';
  }
  if (value instanceof Uint8Array)
    return `[binary omitted: ${value.length} bytes]`;
  if (typeof value === 'string') {
    let text = value
      .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [redacted]')
      .replace(/\bxai-[A-Za-z0-9_-]{12,}/g, '[credential redacted]')
      .replace(
        /data:([^;,]+);base64,[A-Za-z0-9+/=]+/g,
        (_, type: string) => `[fixture omitted: ${type}, base64]`,
      )
      .replace(
        /https?:\/\/[^\s"']+\?[^\s"']+/g,
        '[URL with opaque query omitted]',
      );
    const credential = process.env.XAI_API_KEY;
    if (credential) text = text.split(credential).join('[credential redacted]');
    if (text.length > 12000) {
      text = `${text.slice(0, 12000)}\n[large text abbreviated; ${text.length} characters total]`;
    }
    // Arrays of lines render as short, readable JSON lines.
    const lines =
      text.length > 120 ? text.match(/.{1,110}(?:\s|$)|\S{1,110}/g) : null;
    return lines ? (key === 'reason' ? lines.join('\n') : lines) : text;
  }
  if (Array.isArray(value)) return value.map(item => clean(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([name]) =>
            !/^(headers|usage|requestId|timestamp|traceId|stack|responseId|itemId|providerMetadata|experimental_providerMetadata)$/.test(
              name,
            ),
        )
        .map(([name, item]) => [name, clean(item, name)]),
    );
  }
  return value;
}

export async function writeReports(
  out: string,
  model: string,
  entries: Result[],
) {
  const directory = join(out, folder(model));
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, 'results.json'),
    JSON.stringify(clean(entries), null, 2) + '\n',
  );
  const review = entries
    .filter(
      entry => entry.status !== 'supported' && entry.status !== 'unsupported',
    )
    .map(({ model, capability, case: name, status, reason }) => ({
      model,
      capability,
      case: name,
      status,
      reason: reason ?? 'Review needed.',
    }));
  await writeFile(
    join(directory, 'review.json'),
    JSON.stringify(clean(review), null, 2) + '\n',
  );
}
