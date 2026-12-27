import type { Experimental_SandboxSession as SandboxSession } from 'ai';

export const aiSdkSandboxWorkDir = '.';
export const aiSdkSandboxBootstrapHash = 'vercel-ai-shallow-clone-20261218';

/*
 * Default sandbox resources do not allow a full parallel build of all packages.
 * Guide the harness to use a lower Turbo concurrency limit instead of bumping
 * sandbox resources for every demo session.
 */
export const aiSdkInstructions = `
Building all packages at once (e.g. running \`pnpm build\` or \`pnpm build:packages\`)
will exceed sandbox memory. When asked to do this, use the corresponding
\`pnpm exec turbo\` call directly with a lower \`--concurrency=4\` flag.
`.trim();

/**
 * Clones the `vercel/ai` repository into the sandbox work directory and
 * installs dependencies once per bootstrap hash.
 */
export async function bootstrapAiSdkRepo({
  session,
  abortSignal,
}: {
  readonly session: SandboxSession;
  readonly workDir: string;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  const cloneResult = await session.run({
    command:
      'test -d .git || git clone --depth 1 https://github.com/vercel/ai.git .',
    abortSignal,
  });
  if (cloneResult.exitCode !== 0) {
    throw new Error(
      `Failed to clone vercel/ai (exit ${cloneResult.exitCode}): ${cloneResult.stderr}`,
    );
  }

  await installAiSdkDependencies({ session, abortSignal });
}

/**
 * Fast-forwards the `vercel/ai` checkout on session start when the worktree is
 * clean, reinstalling dependencies only if a dependency manifest changed.
 */
export async function refreshAiSdkRepo({
  session,
  abortSignal,
}: {
  readonly session: SandboxSession;
  readonly sessionWorkDir: string;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  const statusResult = await session.run({
    command: 'git status --porcelain',
    abortSignal,
  });
  if (statusResult.exitCode !== 0) {
    throw new Error(
      `Failed to check repository status (exit ${statusResult.exitCode}): ${statusResult.stderr}`,
    );
  }
  if (statusResult.stdout.trim().length > 0) return;

  const beforePull = await gitHead({ session, abortSignal });
  const pullResult = await session.run({
    command: 'git pull --ff-only',
    abortSignal,
  });
  if (pullResult.exitCode !== 0) {
    throw new Error(
      `Failed to update vercel/ai (exit ${pullResult.exitCode}): ${pullResult.stderr}`,
    );
  }
  const afterPull = await gitHead({ session, abortSignal });
  if (
    beforePull !== afterPull &&
    (await hasDependencyManifestChanges({
      session,
      before: beforePull,
      after: afterPull,
      abortSignal,
    }))
  ) {
    await installAiSdkDependencies({ session, abortSignal });
  }
}

async function hasDependencyManifestChanges({
  session,
  before,
  after,
  abortSignal,
}: {
  readonly session: SandboxSession;
  readonly before: string;
  readonly after: string;
  readonly abortSignal?: AbortSignal;
}): Promise<boolean> {
  const diffResult = await session.run({
    command: 'git diff --name-only "$BEFORE" "$AFTER"',
    env: { BEFORE: before, AFTER: after },
    abortSignal,
  });
  if (diffResult.exitCode !== 0) {
    return true;
  }
  return diffResult.stdout
    .split('\n')
    .map(line => line.trim())
    .some(
      file =>
        file === 'pnpm-lock.yaml' ||
        file === 'pnpm-workspace.yaml' ||
        file === 'package.json' ||
        file.endsWith('/package.json'),
    );
}

async function gitHead({
  session,
  abortSignal,
}: {
  readonly session: SandboxSession;
  readonly abortSignal?: AbortSignal;
}): Promise<string> {
  const result = await session.run({
    command: 'git rev-parse HEAD',
    abortSignal,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to resolve repository HEAD (exit ${result.exitCode}): ${result.stderr}`,
    );
  }
  return result.stdout.trim();
}

async function installAiSdkDependencies({
  session,
  abortSignal,
}: {
  readonly session: SandboxSession;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  const installResult = await session.run({
    command: 'pnpm install',
    abortSignal,
  });
  if (installResult.exitCode !== 0) {
    throw new Error(
      `Failed to install dependencies (exit ${installResult.exitCode}): ${installResult.stderr}`,
    );
  }
}
