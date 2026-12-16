import {
  experimental_deleteSandbox as deleteSandbox,
  experimental_getSandbox as getSandbox,
  Experimental_SandboxNotFoundError,
} from 'ai';
import { NextResponse } from 'next/server';
import {
  assertLocalOnlyRequest,
  getSandboxProvider,
  isSandboxProviderKey,
  serializeSandboxError,
} from '@/lib/providers';
import {
  getStoredSandbox,
  removeStoredSandbox,
  updateStoredSandboxStatus,
  upsertStoredSandbox,
} from '@/lib/sandbox-store';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ provider: string; id: string }>;
};

export async function GET(request: Request, context: RouteContext) {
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

  const stored = await getStoredSandbox(providerParam, id);
  try {
    const provider = getSandboxProvider(providerParam);
    const handle = await getSandbox({ provider, sandboxId: id });
    const status = await handle.getStatus();

    const record =
      stored != null
        ? (await updateStoredSandboxStatus(providerParam, id, status),
          { ...stored, lastStatus: status })
        : await upsertStoredSandbox({
            id,
            provider: providerParam,
            createdAt: new Date().toISOString(),
            lastStatus: status,
          });

    return NextResponse.json({ sandbox: record });
  } catch (error) {
    if (Experimental_SandboxNotFoundError.isInstance(error) && stored != null) {
      await updateStoredSandboxStatus(providerParam, id, 'not-found');
      return NextResponse.json({
        sandbox: { ...stored, lastStatus: 'not-found' },
      });
    }
    const serialized = serializeSandboxError(error);
    return NextResponse.json(
      { code: serialized.code, message: serialized.message },
      { status: serialized.status },
    );
  }
}

export async function DELETE(request: Request, context: RouteContext) {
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
    const provider = getSandboxProvider(providerParam);
    await deleteSandbox({ provider, sandboxId: id });
    await removeStoredSandbox(providerParam, id);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    if (Experimental_SandboxNotFoundError.isInstance(error)) {
      await removeStoredSandbox(providerParam, id);
      return NextResponse.json({ deleted: true });
    }
    const serialized = serializeSandboxError(error);
    return NextResponse.json(
      { code: serialized.code, message: serialized.message },
      { status: serialized.status },
    );
  }
}
