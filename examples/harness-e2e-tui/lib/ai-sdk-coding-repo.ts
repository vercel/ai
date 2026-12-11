import type { Experimental_SandboxWorkspace as SandboxWorkspace } from 'ai';

export const aiSdkCodingSandboxWorkDir = 'ai-sdk';
export const aiSdkCodingSandboxBootstrapHash = 'vercel-ai-shallow-clone-v1';

export async function bootstrapAiSdkCodingRepo({
  workspace,
  workDir,
  abortSignal,
}: {
  readonly workspace: SandboxWorkspace;
  readonly workDir: string;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  const cloneResult = await workspace.run({
    command:
      'test -d .git || git clone --depth 1 https://github.com/vercel/ai.git .',
    workingDirectory: workDir,
    abortSignal,
  });
  if (cloneResult.exitCode !== 0) {
    throw new Error(
      `Failed to clone vercel/ai (exit ${cloneResult.exitCode}): ${cloneResult.stderr}`,
    );
  }

  await installAiSdkDependencies({ workspace, workDir, abortSignal });
}

export async function refreshAiSdkCodingRepo({
  workspace,
  sessionWorkDir,
  abortSignal,
}: {
  readonly workspace: SandboxWorkspace;
  readonly sessionWorkDir: string;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  const statusResult = await workspace.run({
    command: 'git status --porcelain',
    workingDirectory: sessionWorkDir,
    abortSignal,
  });
  if (statusResult.exitCode !== 0) {
    throw new Error(
      `Failed to check repository status (exit ${statusResult.exitCode}): ${statusResult.stderr}`,
    );
  }
  if (statusResult.stdout.trim().length > 0) return;

  const beforePull = await gitHead({
    workspace,
    workDir: sessionWorkDir,
    abortSignal,
  });
  const pullResult = await workspace.run({
    command: 'git pull --ff-only',
    workingDirectory: sessionWorkDir,
    abortSignal,
  });
  if (pullResult.exitCode !== 0) {
    throw new Error(
      `Failed to update vercel/ai (exit ${pullResult.exitCode}): ${pullResult.stderr}`,
    );
  }
  const afterPull = await gitHead({
    workspace,
    workDir: sessionWorkDir,
    abortSignal,
  });
  if (beforePull !== afterPull) {
    await installAiSdkDependencies({
      workspace,
      workDir: sessionWorkDir,
      abortSignal,
    });
  }
}

async function gitHead({
  workspace,
  workDir,
  abortSignal,
}: {
  readonly workspace: SandboxWorkspace;
  readonly workDir: string;
  readonly abortSignal?: AbortSignal;
}): Promise<string> {
  const result = await workspace.run({
    command: 'git rev-parse HEAD',
    workingDirectory: workDir,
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
  workDir,
  abortSignal,
}: {
  readonly workspace: SandboxWorkspace;
  readonly workDir: string;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  const installResult = await workspace.run({
    command: 'pnpm install',
    workingDirectory: workDir,
    abortSignal,
  });
  if (installResult.exitCode !== 0) {
    throw new Error(
      `Failed to install dependencies (exit ${installResult.exitCode}): ${installResult.stderr}`,
    );
  }
}
