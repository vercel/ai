import {
  experimental_deleteSandbox as deleteSandbox,
  experimental_getSandbox as getSandbox,
  experimental_resumeSandbox as resumeSandbox,
  experimental_stopSandbox as stopSandbox,
} from 'ai';
import { NextResponse } from 'next/server';
import * as z from 'zod/v4';
import {
  assertLocalOnlyRequest,
  getSandboxProvider,
  isSandboxProviderKey,
  serializeSandboxError,
} from '@/lib/providers';
import {
  removeStoredSandbox,
  updateStoredSandboxStatus,
} from '@/lib/sandbox-store';

export const dynamic = 'force-dynamic';

const lifecycleActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('stop') }),
  z.object({ action: z.literal('resume') }),
  z.object({ action: z.literal('delete') }),
  z.object({
    action: z.literal('setNetworkPolicy'),
    policy: z.discriminatedUnion('mode', [
      z.object({ mode: z.literal('allow-all') }),
      z.object({ mode: z.literal('deny-all') }),
      z.object({
        mode: z.literal('custom'),
        allowedHosts: z.array(z.string()).optional(),
        allowedCIDRs: z.array(z.string()).optional(),
        deniedCIDRs: z.array(z.string()).optional(),
      }),
    ]),
  }),
  z.object({
    action: z.literal('getPortEndpoint'),
    port: z.number().int().min(1).max(65535),
  }),
]);

type RouteContext = {
  params: Promise<{ provider: string; id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const blocked = assertLocalOnlyRequest(request);
  if (blocked != null) {
    return NextResponse.json(
      { code: blocked.code, message: blocked.message },
      { status: blocked.status },
    );
  }
  const { provider: providerParam, id } = await context.params;
  if (!isSandboxProviderKey(providerParam)) {
    return NextResponse.json(
      {
        code: 'InvalidProvider',
        message: `Unknown provider: ${providerParam}`,
      },
      { status: 400 },
    );
  }

  try {
    const body = lifecycleActionSchema.parse(await request.json());
    const provider = getSandboxProvider(providerParam);

    if (body.action === 'stop') {
      await stopSandbox({ provider, sandboxId: id });
      const handle = await getSandbox({ provider, sandboxId: id });
      const status = await handle.getStatus();
      await updateStoredSandboxStatus(providerParam, id, status);
      return NextResponse.json({ status });
    }

    if (body.action === 'resume') {
      await resumeSandbox({ provider, sandboxId: id });
      const handle = await getSandbox({ provider, sandboxId: id });
      const status = await handle.getStatus();
      await updateStoredSandboxStatus(providerParam, id, status);
      return NextResponse.json({ status });
    }

    if (body.action === 'delete') {
      await deleteSandbox({ provider, sandboxId: id });
      await removeStoredSandbox(providerParam, id);
      return NextResponse.json({ deleted: true });
    }

    const sandbox = await getSandbox({ provider, sandboxId: id });

    if (body.action === 'setNetworkPolicy') {
      await sandbox.setNetworkPolicy({ policy: body.policy });
      return NextResponse.json({ updated: true, mode: body.policy.mode });
    }

    const endpoint = await sandbox.getPortEndpoint({ port: body.port });
    return NextResponse.json({ endpoint });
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
