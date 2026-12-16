import { randomUUID } from 'node:crypto';
import { experimental_getSandbox as getSandbox } from 'ai';
import { NextResponse } from 'next/server';
import * as z from 'zod/v4';
import {
  assertLocalOnlyRequest,
  getSandboxProvider,
  isSandboxProviderKey,
  serializeSandboxError,
} from '@/lib/providers';
import { appendStoredCommand } from '@/lib/sandbox-store';

export const dynamic = 'force-dynamic';

const runSchema = z.object({
  command: z.string().min(1),
  workingDirectory: z.string().trim().optional(),
  env: z.record(z.string(), z.string()).optional(),
});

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
    const body = runSchema.parse(await request.json());
    const provider = getSandboxProvider(providerParam);
    const sandbox = await getSandbox({ provider, sandboxId: id });

    const startedAt = Date.now();
    const result = await sandbox.workspace.run({
      command: body.command,
      ...(body.workingDirectory
        ? { workingDirectory: body.workingDirectory }
        : {}),
      ...(body.env != null && Object.keys(body.env).length > 0
        ? { env: body.env }
        : {}),
    });
    const durationMs = Date.now() - startedAt;

    const record = {
      id: randomUUID(),
      command: body.command,
      workingDirectory: body.workingDirectory || undefined,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs,
      ranAt: new Date().toISOString(),
    };
    await appendStoredCommand(providerParam, id, record);

    return NextResponse.json({ record });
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
