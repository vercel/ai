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

export function assertLocalOnlyRequest(request: Request): {
  status: number;
  code: string;
  message: string;
} | null {
  if (process.env.SANDBOX_PREVIEW_ALLOW_REMOTE === '1') {
    return null;
  }
  if (process.env.VERCEL != null) {
    return {
      status: 403,
      code: 'LocalOnlyExample',
      message:
        'This preview app is intended for local testing only and refuses requests when deployed to Vercel.',
    };
  }
  const host = (request.headers.get('host') ?? '').toLowerCase();
  const hostname = host.startsWith('[')
    ? host.slice(0, host.indexOf(']') + 1)
    : host.split(':')[0];
  if (
    hostname !== 'localhost' &&
    hostname !== '127.0.0.1' &&
    hostname !== '[::1]'
  ) {
    return {
      status: 403,
      code: 'LocalOnlyExample',
      message:
        'This preview app only accepts requests on localhost (set SANDBOX_PREVIEW_ALLOW_REMOTE=1 to override).',
    };
  }
  return null;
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
