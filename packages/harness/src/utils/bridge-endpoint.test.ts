import { UnsupportedFunctionalityError } from '@ai-sdk/provider';
import { describe, expect, it, vi } from 'vitest';
import { HarnessCapabilityUnsupportedError } from '../errors/harness-capability-unsupported-error';
import { createMockSandbox } from '../test/mock-sandbox';
import {
  DEFAULT_BRIDGE_PORT,
  resolveBridgeEndpoint,
  resolveBridgePort,
  warnMintBridgeTokenIgnored,
} from './bridge-endpoint';

function createTestSandbox({
  url = 'https://sandbox.example/{port}',
  headers,
}: {
  url?: string;
  headers?: Record<string, string>;
} = {}) {
  const getPortEndpoint = vi.fn(async ({ port }: { port: number }) => ({
    url: url.replace('{port}', String(port)),
    ...(headers ? { headers } : {}),
  }));
  const sandbox = createMockSandbox({
    id: 'sandbox-1',
    overrides: { getPortEndpoint },
  });
  return { sandbox, getPortEndpoint };
}

describe('resolveBridgePort', () => {
  it('prefers the port setting', () => {
    expect(
      resolveBridgePort({
        portOverride: 5000,
      }),
    ).toBe(5000);
  });

  it('falls back to the default bridge port', () => {
    expect(
      resolveBridgePort({
        portOverride: undefined,
      }),
    ).toBe(DEFAULT_BRIDGE_PORT);
    expect(DEFAULT_BRIDGE_PORT).toBe(4319);
  });
});

describe('resolveBridgeEndpoint', () => {
  it('resolves the sandbox endpoint and converts https to wss while preserving headers', async () => {
    const { sandbox, getPortEndpoint } = createTestSandbox({
      url: 'https://sandbox.example/{port}',
      headers: { 'x-access-token': 'traffic-token' },
    });
    const abortController = new AbortController();

    await expect(
      resolveBridgeEndpoint({
        sandbox,
        port: 4321,
        portEndpointOverride: undefined,
        abortSignal: abortController.signal,
      }),
    ).resolves.toEqual({
      url: 'wss://sandbox.example/4321',
      headers: { 'x-access-token': 'traffic-token' },
    });
    expect(getPortEndpoint).toHaveBeenCalledWith({
      port: 4321,
      abortSignal: abortController.signal,
    });
  });

  it('converts http to ws and leaves ws/wss unchanged', async () => {
    const httpSandbox = createTestSandbox({
      url: 'http://sandbox.example/{port}',
      headers: undefined,
    });
    await expect(
      resolveBridgeEndpoint({
        sandbox: httpSandbox.sandbox,
        port: 4321,
        portEndpointOverride: undefined,
      }),
    ).resolves.toEqual({
      url: 'ws://sandbox.example/4321',
    });

    const wssSandbox = createTestSandbox({
      url: 'wss://sandbox.example/{port}',
      headers: undefined,
    });
    await expect(
      resolveBridgeEndpoint({
        sandbox: wssSandbox.sandbox,
        port: 4321,
        portEndpointOverride: undefined,
      }),
    ).resolves.toEqual({
      url: 'wss://sandbox.example/4321',
    });
  });

  it('prefers the portEndpoint setting as-is', async () => {
    const { sandbox, getPortEndpoint } = createTestSandbox();

    await expect(
      resolveBridgeEndpoint({
        sandbox,
        port: 4321,
        portEndpointOverride: { url: 'wss://custom.example/bridge?a=b' },
      }),
    ).resolves.toEqual({
      url: 'wss://custom.example/bridge?a=b',
    });
    expect(getPortEndpoint).not.toHaveBeenCalled();
  });

  it('wraps UnsupportedFunctionalityError into HarnessCapabilityUnsupportedError', async () => {
    const unsupportedError = new UnsupportedFunctionalityError({
      functionality: 'sandbox.getPortEndpoint',
    });
    const sandbox = createMockSandbox({
      overrides: {
        getPortEndpoint: vi.fn(async () => {
          throw unsupportedError;
        }),
      },
    });

    const error = await resolveBridgeEndpoint({
      sandbox,
      port: 4321,
      portEndpointOverride: undefined,
    }).catch(err => err);

    expect(error).toBeInstanceOf(HarnessCapabilityUnsupportedError);
    expect((error as HarnessCapabilityUnsupportedError).cause).toBe(
      unsupportedError,
    );
    expect((error as Error).message).toBe(unsupportedError.message);
  });

  it('uses a fallback message when UnsupportedFunctionalityError has an empty message', async () => {
    const unsupportedError = new UnsupportedFunctionalityError({
      functionality: 'sandbox.getPortEndpoint',
      message: '',
    });
    const sandbox = createMockSandbox({
      overrides: {
        getPortEndpoint: vi.fn(async () => {
          throw unsupportedError;
        }),
      },
    });

    await expect(
      resolveBridgeEndpoint({
        sandbox,
        port: 4321,
        portEndpointOverride: undefined,
      }),
    ).rejects.toThrow(
      'The sandbox does not support exposing port 4321. Configure the harness `portEndpoint` setting or use a port-capable sandbox.',
    );
  });

  it('rethrows non-UnsupportedFunctionalityError failures', async () => {
    const boom = new Error('network failure');
    const sandbox = createMockSandbox({
      overrides: {
        getPortEndpoint: vi.fn(async () => {
          throw boom;
        }),
      },
    });

    await expect(
      resolveBridgeEndpoint({
        sandbox,
        port: 4321,
        portEndpointOverride: undefined,
      }),
    ).rejects.toBe(boom);
  });
});

describe('warnMintBridgeTokenIgnored', () => {
  it('warns when a mintBridgeToken callback is passed', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      warnMintBridgeTokenIgnored({
        harnessId: 'codex',
        mintBridgeToken: () => 'token',
      });

      expect(warn).toHaveBeenCalledExactlyOnceWith(
        'The codex harness ignores the deprecated `mintBridgeToken` setting. Sandbox bridge authentication now uses an adapter-generated key pair.',
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('does not warn without a mintBridgeToken callback', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      warnMintBridgeTokenIgnored({
        harnessId: 'codex',
        mintBridgeToken: undefined,
      });

      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
