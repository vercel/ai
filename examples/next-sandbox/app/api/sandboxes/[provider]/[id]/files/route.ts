import { experimental_getSandbox as getSandbox } from 'ai';
import { NextResponse } from 'next/server';
import * as z from 'zod/v4';
import {
  assertLocalOnlyRequest,
  getSandboxProvider,
  isSandboxProviderKey,
  serializeSandboxError,
} from '@/lib/providers';

export const dynamic = 'force-dynamic';

const fileActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('read'),
    path: z.string().min(1),
    startLine: z.number().int().min(1).optional(),
    endLine: z.number().int().min(1).optional(),
  }),
  z.object({
    action: z.literal('write'),
    path: z.string().min(1),
    content: z.string(),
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
    const body = fileActionSchema.parse(await request.json());
    const provider = getSandboxProvider(providerParam);
    const sandbox = await getSandbox({ provider, sandboxId: id });

    if (body.action === 'read') {
      const content = await sandbox.workspace.readTextFile({
        path: body.path,
        ...(body.startLine != null ? { startLine: body.startLine } : {}),
        ...(body.endLine != null ? { endLine: body.endLine } : {}),
      });
      return NextResponse.json({
        path: body.path,
        exists: content !== null,
        content,
      });
    }

    await sandbox.workspace.writeFiles({
      files: [{ path: body.path, content: body.content }],
    });
    return NextResponse.json({ path: body.path, written: true });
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
