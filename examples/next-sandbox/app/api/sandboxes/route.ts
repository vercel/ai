import type { SharedV4ProviderOptions } from '@ai-sdk/provider';
import {
  experimental_createSandbox as createSandbox,
  experimental_getSandbox as getSandbox,
  experimental_listSandboxes as listSandboxes,
  Experimental_SandboxNotFoundError,
} from 'ai';
import { NextResponse } from 'next/server';
import * as z from 'zod/v4';
import {
  assertLocalOnlyRequest,
  getSandboxProvider,
  isSandboxProviderKey,
  serializeSandboxError,
  type SandboxProviderKey,
} from '@/lib/providers';
import {
  listStoredSandboxes,
  updateStoredSandboxStatus,
  upsertStoredSandbox,
} from '@/lib/sandbox-store';

export const dynamic = 'force-dynamic';

const createSandboxRequestSchema = z.object({
  provider: z.enum(['just-bash', 'vercel']),
  label: z.string().trim().optional(),
  timeout: z.number().int().positive().optional(),
  env: z.record(z.string(), z.string()).optional(),
  ports: z.array(z.number().int().min(1).max(65535)).optional(),
  networkPolicy: z
    .discriminatedUnion('mode', [
      z.object({ mode: z.literal('allow-all') }),
      z.object({ mode: z.literal('deny-all') }),
      z.object({
        mode: z.literal('custom'),
        allowedHosts: z.array(z.string()).optional(),
        allowedCIDRs: z.array(z.string()).optional(),
        deniedCIDRs: z.array(z.string()).optional(),
      }),
    ])
    .optional(),
  providerOptions: z
    .object({
      justBash: z
        .object({
          cwd: z.string().trim().min(1).optional(),
        })
        .optional(),
      vercel: z
        .object({
          name: z.string().trim().min(1).optional(),
          runtime: z.string().trim().min(1).optional(),
          region: z.string().trim().min(1).optional(),
          resources: z
            .object({
              vcpus: z.number().int().min(1).max(8),
            })
            .optional(),
          persistent: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
});

export async function GET(request: Request) {
  const blocked = assertLocalOnlyRequest(request);
  if (blocked != null) {
    return NextResponse.json(
      { code: blocked.code, message: blocked.message },
      { status: blocked.status },
    );
  }
  const url = new URL(request.url);
  const syncParam = url.searchParams.get('sync');
  const warnings: string[] = [];

  if (syncParam != null) {
    const targets: SandboxProviderKey[] =
      syncParam === 'all'
        ? ['just-bash', 'vercel']
        : isSandboxProviderKey(syncParam)
          ? [syncParam]
          : [];

    for (const providerKey of targets) {
      try {
        const provider = getSandboxProvider(providerKey);
        const remoteList = await listSandboxes({ provider });
        for (const item of remoteList) {
          const status = await item.getStatus().catch(() => 'running');
          await upsertStoredSandbox({
            id: item.id,
            provider: providerKey,
            createdAt: new Date().toISOString(),
            lastStatus: status,
          });
        }
      } catch (error) {
        const serialized = serializeSandboxError(error);
        warnings.push(`${providerKey}: ${serialized.message}`);
      }
    }
  }

  const stored = await listStoredSandboxes();
  const refreshed = await Promise.all(
    stored.map(async entry => {
      try {
        const provider = getSandboxProvider(entry.provider);
        const handle = await getSandbox({ provider, sandboxId: entry.id });
        const status = await handle.getStatus();
        await updateStoredSandboxStatus(entry.provider, entry.id, status);
        return { ...entry, lastStatus: status };
      } catch (error) {
        if (Experimental_SandboxNotFoundError.isInstance(error)) {
          await updateStoredSandboxStatus(
            entry.provider,
            entry.id,
            'not-found',
          );
          return { ...entry, lastStatus: 'not-found' };
        }
        const serialized = serializeSandboxError(error);
        warnings.push(
          `${entry.provider}/${entry.id}: status refresh failed (${serialized.message})`,
        );
        return entry;
      }
    }),
  );

  return NextResponse.json({ sandboxes: refreshed, warnings });
}

export async function POST(request: Request) {
  const blocked = assertLocalOnlyRequest(request);
  if (blocked != null) {
    return NextResponse.json(
      { code: blocked.code, message: blocked.message },
      { status: blocked.status },
    );
  }
  try {
    const body = createSandboxRequestSchema.parse(await request.json());
    const provider = getSandboxProvider(body.provider);

    let providerOptions: SharedV4ProviderOptions | undefined;
    if (body.provider === 'just-bash' && body.providerOptions?.justBash) {
      providerOptions = {
        justBash: {
          ...(body.providerOptions.justBash.cwd != null
            ? { cwd: body.providerOptions.justBash.cwd }
            : {}),
        },
      };
    } else if (body.provider === 'vercel' && body.providerOptions?.vercel) {
      const v = body.providerOptions.vercel;
      providerOptions = {
        vercel: {
          ...(v.name != null ? { name: v.name } : {}),
          ...(v.runtime != null ? { runtime: v.runtime } : {}),
          ...(v.region != null ? { region: v.region } : {}),
          ...(v.resources != null ? { resources: v.resources } : {}),
          ...(v.persistent != null ? { persistent: v.persistent } : {}),
        },
      };
    }

    const sandbox = await createSandbox({
      provider,
      ...(body.timeout != null ? { timeout: body.timeout } : {}),
      ...(body.env != null && Object.keys(body.env).length > 0
        ? { env: body.env }
        : {}),
      ...(body.ports != null && body.ports.length > 0
        ? { ports: body.ports }
        : {}),
      ...(body.networkPolicy != null
        ? { networkPolicy: body.networkPolicy }
        : {}),
      ...(providerOptions != null ? { providerOptions } : {}),
    });

    const status = await sandbox.getStatus().catch(() => 'running');
    const stored = await upsertStoredSandbox({
      id: sandbox.id,
      provider: body.provider,
      label: body.label || undefined,
      createdAt: new Date().toISOString(),
      lastStatus: status,
      ports: body.ports,
      networkPolicyMode: body.networkPolicy?.mode,
      providerOptions,
    });

    return NextResponse.json({ sandbox: stored }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          code: 'ValidationError',
          message: error.issues.map(i => i.message).join('; '),
        },
        { status: 400 },
      );
    }
    const serialized = serializeSandboxError(error);
    return NextResponse.json(
      { code: serialized.code, message: serialized.message },
      { status: serialized.status },
    );
  }
}
