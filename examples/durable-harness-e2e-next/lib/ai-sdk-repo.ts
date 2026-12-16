import type { Experimental_SandboxWorkspace as SandboxWorkspace } from 'ai';

export const aiSdkSandboxWorkDir = '.';
export const aiSdkSandboxBootstrapHash = 'vercel-ai-shallow-clone-v1';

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
  workspace,
  abortSignal,
}: {
  readonly workspace: SandboxWorkspace;
  readonly workDir: string;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  const cloneResult = await workspace.run({
    command:
      'test -d .git || git clone --depth 1 https://github.com/vercel/ai.git .',
    abortSignal,
  });
  if (cloneResult.exitCode !== 0) {
    throw new Error(
      `Failed to clone vercel/ai (exit ${cloneResult.exitCode}): ${cloneResult.stderr}`,
    );
  }

  await installAiSdkDependencies({ workspace, abortSignal });
}

/**
 * Fast-forwards the `vercel/ai` checkout on session start when the worktree is
 * clean, reinstalling dependencies if `HEAD` moved.
 */
export async function refreshAiSdkRepo({
  workspace,
  abortSignal,
}: {
  readonly workspace: SandboxWorkspace;
  readonly sessionWorkDir: string;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  const statusResult = await workspace.run({
    command: 'git status --porcelain',
    abortSignal,
  });
  if (statusResult.exitCode !== 0) {
    throw new Error(
      `Failed to check repository status (exit ${statusResult.exitCode}): ${statusResult.stderr}`,
    );
  }
  if (statusResult.stdout.trim().length > 0) return;

  const beforePull = await gitHead({ workspace, abortSignal });
  const pullResult = await workspace.run({
    command: 'git pull --ff-only',
    abortSignal,
  });
  if (pullResult.exitCode !== 0) {
    throw new Error(
      `Failed to update vercel/ai (exit ${pullResult.exitCode}): ${pullResult.stderr}`,
    );
  }
  const afterPull = await gitHead({ workspace, abortSignal });
  if (beforePull !== afterPull) {
    await installAiSdkDependencies({ workspace, abortSignal });
  }
}

async function gitHead({
  workspace,
  abortSignal,
}: {
  readonly workspace: SandboxWorkspace;
  readonly abortSignal?: AbortSignal;
}): Promise<string> {
  const result = await workspace.run({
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
  workspace,
  abortSignal,
}: {
  readonly workspace: SandboxWorkspace;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  const installResult = await workspace.run({
    command: 'pnpm install',
    abortSignal,
  });
  if (installResult.exitCode !== 0) {
    throw new Error(
      `Failed to install dependencies (exit ${installResult.exitCode}): ${installResult.stderr}`,
    );
  }
}
