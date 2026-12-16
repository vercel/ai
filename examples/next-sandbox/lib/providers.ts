import {
  AISDKError,
  Experimental_SandboxNotFoundError,
  Experimental_SandboxNotRunningError,
  LoadAPIKeyError,
  UnsupportedFunctionalityError,
  type Experimental_SandboxProviderV4,
} from '@ai-sdk/provider';
import { createJustBashSandbox } from '@ai-sdk/sandbox-just-bash';
import { createVercelSandbox } from '@ai-sdk/sandbox-vercel';

export type SandboxProviderKey = 'just-bash' | 'vercel';

export const SANDBOX_PROVIDER_KEYS = ['just-bash', 'vercel'] as const;

export function isSandboxProviderKey(
  value: string,
): value is SandboxProviderKey {
  return value === 'just-bash' || value === 'vercel';
}

type ProviderRegistry = {
  'just-bash': Experimental_SandboxProviderV4;
  vercel: Experimental_SandboxProviderV4;
};

const globalRegistry = globalThis as unknown as {
  __aiSdkNextSandboxProviders?: ProviderRegistry;
};

function getProviderRegistry(): ProviderRegistry {
  if (globalRegistry.__aiSdkNextSandboxProviders == null) {
    const token = process.env.VERCEL_TOKEN?.trim() || undefined;
    const teamId = process.env.VERCEL_TEAM_ID?.trim() || undefined;
    const projectId = process.env.VERCEL_PROJECT_ID?.trim() || undefined;

    globalRegistry.__aiSdkNextSandboxProviders = {
      'just-bash': createJustBashSandbox(),
      vercel: createVercelSandbox(
        token != null && teamId != null && projectId != null
          ? { token, teamId, projectId }
          : {},
      ),
    };
  }
  return globalRegistry.__aiSdkNextSandboxProviders;
}

export function getSandboxProvider(
  key: SandboxProviderKey,
): Experimental_SandboxProviderV4 {
  return getProviderRegistry()[key];
}

export function serializeSandboxError(error: unknown): {
  status: number;
  code: string;
  message: string;
} {
  if (Experimental_SandboxNotFoundError.isInstance(error)) {
    return { status: 404, code: error.name, message: error.message };
  }
  if (Experimental_SandboxNotRunningError.isInstance(error)) {
    return { status: 409, code: error.name, message: error.message };
  }
  if (UnsupportedFunctionalityError.isInstance(error)) {
    return { status: 400, code: error.name, message: error.message };
  }
  if (LoadAPIKeyError.isInstance(error)) {
    return { status: 401, code: error.name, message: error.message };
  }
  if (AISDKError.isInstance(error)) {
    return { status: 400, code: error.name, message: error.message };
  }
  if (error instanceof Error) {
    return { status: 500, code: error.name, message: error.message };
  }
  return { status: 500, code: 'UnknownError', message: String(error) };
}
