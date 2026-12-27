import {
  HarnessSandboxAuthenticationError,
  type HarnessV1NetworkSandboxSession,
} from '@ai-sdk/harness';
import type { NetworkPolicy, Sandbox } from '@vercel/sandbox';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createVercelNetworkSandboxSession,
  createVercelNetworkSandboxSessionFromNativeSandbox,
  createVercelSandboxSessionFromNativeSandbox,
  resumeVercelNetworkSandboxSession,
} from './vercel-sandbox';

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
}

function getSetRequestTransformations(
  handle: HarnessV1NetworkSandboxSession,
): NonNullable<HarnessV1NetworkSandboxSession['setRequestTransformations']> {
  if (handle.setRequestTransformations == null) {
    throw new Error('Expected setRequestTransformations to be defined');
  }
  return handle.setRequestTransformations;
}

function getAddRequestTransformations(
  handle: HarnessV1NetworkSandboxSession,
): NonNullable<HarnessV1NetworkSandboxSession['addRequestTransformations']> {
  if (handle.addRequestTransformations == null) {
    throw new Error('Expected addRequestTransformations to be defined');
  }
  return handle.addRequestTransformations;
}

describe('new Vercel sandbox sessions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('adapts basic and network sessions with explicit native lifecycle', async () => {
    const { sandbox, spies } = makeMockSandbox();
    const basic = createVercelSandboxSessionFromNativeSandbox(sandbox);
    expect('stop' in basic).toBe(false);
    const adapted = createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
    await adapted.stop();
    await adapted.destroy();
    expect(spies.stop).toHaveBeenCalledTimes(2);
    expect(spies.delete).toHaveBeenCalledOnce();
  });

  it('creates a newly named sandbox without looking up that ID', async () => {
    const { sandbox } = makeMockSandbox();
    createMock.mockResolvedValue(sandbox);
    const session = await createVercelNetworkSandboxSession({
      sandboxId: 'live-session',
      image: 'vercel/sandbox/node:24',
    });
    expect(session.id).toBe('sbx_harness');
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'live-session',
        image: 'vercel/sandbox/node:24',
      }),
    );
    expect(getMock).not.toHaveBeenCalled();
    expect(getOrCreateMock).not.toHaveBeenCalled();
  });

  it('preserves native names and rejects a conflicting sandboxId', async () => {
    createMock.mockResolvedValue(makeMockSandbox().sandbox);
    await createVercelNetworkSandboxSession({
      name: 'same-name',
      sandboxId: 'same-name',
    });
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'same-name' }),
    );
    createMock.mockClear();
    await expect(
      createVercelNetworkSandboxSession({
        name: 'native-name',
        sandboxId: 'other-name',
      }),
    ).rejects.toThrow('sandboxId and name must match');
    expect(createMock).not.toHaveBeenCalled();
  });

  it('surfaces native duplicate-name failures without a preflight lookup', async () => {
    const conflict = new Error('sandbox name already exists');
    createMock.mockRejectedValueOnce(conflict);
    await expect(
      createVercelNetworkSandboxSession({ sandboxId: 'already-exists' }),
    ).rejects.toBe(conflict);
    expect(getMock).not.toHaveBeenCalled();
    expect(getOrCreateMock).not.toHaveBeenCalled();
  });

  it('reattaches to a running or stopped named sandbox without creating one', async () => {
    const { sandbox, spies } = makeMockSandbox();
    getMock.mockImplementation(async ({ resume }) => {
      if (resume !== true) {
        throw new Error(
          'No active session. Run a command or call resume first.',
        );
      }
      return sandbox;
    });
    const nativeSignal = new AbortController().signal;
    const abortSignal = new AbortController().signal;
    for (const state of ['running', 'stopped']) {
      getMock.mockImplementationOnce(async ({ resume }) => {
        expect(resume).toBe(true);
        return state === 'stopped' ? makeMockSandbox().sandbox : sandbox;
      });
      const session = await resumeVercelNetworkSandboxSession({
        sandboxId: 'sbx_harness',
        token: 'token',
        teamId: 'team',
        projectId: 'project',
        signal: nativeSignal,
        abortSignal,
      });
      expect(session.id).toBe('sbx_harness');
      expect(getMock).toHaveBeenLastCalledWith({
        name: 'sbx_harness',
        resume: true,
        token: 'token',
        teamId: 'team',
        projectId: 'project',
        signal: abortSignal,
      });
    }
    expect(createMock).not.toHaveBeenCalled();
    expect(getOrCreateMock).not.toHaveBeenCalled();
    const session = await resumeVercelNetworkSandboxSession({
      sandboxId: 'sbx_harness',
    });
    await session.destroy();
    expect(spies.stop).toHaveBeenCalledOnce();
    expect(spies.delete).toHaveBeenCalledOnce();
  });

  it('rejects missing sandboxes and respects an aborted signal', async () => {
    const notFound = new Error('sandbox not found');
    getMock.mockRejectedValueOnce(notFound);
    await expect(
      resumeVercelNetworkSandboxSession({ sandboxId: 'missing' }),
    ).rejects.toBe(notFound);
    const controller = new AbortController();
    controller.abort();
    await expect(
      resumeVercelNetworkSandboxSession({
        sandboxId: 'missing',
        abortSignal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('derives a reusable snapshot from a source snapshot without using the live name', async () => {
    const { sandbox } = makeMockSandbox();
    const prepare = vi.fn(async () => {});
    const preparedNames = new Set<string>();
    snapshotListMock.mockResolvedValue({
      async *[Symbol.asyncIterator]() {
        yield {
          id: 'derived-snapshot',
          status: 'created',
          creationMethod: 'manual',
        };
      },
    });
    getOrCreateMock.mockImplementation(
      async (opts: {
        name: string;
        onCreate: (sandbox: Sandbox) => Promise<void>;
      }) => {
        if (!preparedNames.has(opts.name)) {
          await opts.onCreate(sandbox);
          preparedNames.add(opts.name);
        }
        return sandbox;
      },
    );
    createMock.mockResolvedValue(sandbox);
    const template = { identity: 'recipe-one', prepare };
    const create = (snapshotId: string, identity = template.identity) =>
      createVercelNetworkSandboxSession({
        source: { type: 'snapshot', snapshotId },
        sandboxId: 'live-name',
        template: { identity, prepare },
      });
    await create('base');
    await create('base');
    await create('other-base');
    await create('base', 'recipe-two');
    const calls = getOrCreateMock.mock.calls.map(([opts]) => opts);
    expect(calls[0].source).toEqual({ type: 'snapshot', snapshotId: 'base' });
    expect(calls[0].name).toMatch(/^ai-sdk-harness-v3-[a-f0-9]{24}$/);
    expect(calls[0].name).toBe(calls[1].name);
    expect(calls[0].name).not.toBe(calls[2].name);
    expect(calls[0].name).not.toBe(calls[3].name);
    expect(calls[0].name).not.toBe('live-name');
    expect(createMock.mock.calls.map(([opts]) => opts)).toEqual([
      expect.objectContaining({
        name: 'live-name',
        source: { type: 'snapshot', snapshotId: 'derived-snapshot' },
      }),
      expect.objectContaining({
        name: 'live-name',
        source: { type: 'snapshot', snapshotId: 'derived-snapshot' },
      }),
      expect.objectContaining({
        name: 'live-name',
        source: { type: 'snapshot', snapshotId: 'derived-snapshot' },
      }),
      expect.objectContaining({
        name: 'live-name',
        source: { type: 'snapshot', snapshotId: 'derived-snapshot' },
      }),
    ]);
    expect(prepare).toHaveBeenCalledTimes(3);
  });

  it('names the template with templateName and the fork with its live name', async () => {
    const { sandbox } = makeMockSandbox();
    const prepare = vi.fn(async () => {});
    mockTemplateCreation(sandbox);
    getOrCreateMock.mockResolvedValue(sandbox);
    snapshotListMock.mockResolvedValue({
      async *[Symbol.asyncIterator]() {
        yield {
          id: 'derived-snapshot',
          status: 'created',
          creationMethod: 'manual',
        };
      },
    });
    createMock.mockResolvedValue(sandbox);
    const create = (liveName: { sandboxId: string } | { name: string }) =>
      createVercelNetworkSandboxSession({
        template: { identity: 'recipe-one', prepare },
        templateName: 'app-template',
        ...liveName,
      });

    await create({ sandboxId: 'live-sandbox-id' });
    await create({ name: 'live-name' });

    expect(getOrCreateMock.mock.calls.map(([options]) => options.name)).toEqual(
      ['app-template', 'app-template'],
    );
    expect(prepare).toHaveBeenCalledOnce();
    expect(snapshotListMock).toHaveBeenCalledOnce();
    expect(snapshotListMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'app-template' }),
    );
    expect(createMock.mock.calls.map(([options]) => options.name)).toEqual([
      'live-sandbox-id',
      'live-name',
    ]);
    for (const [options] of [
      ...getOrCreateMock.mock.calls,
      ...createMock.mock.calls,
    ]) {
      expect(options).not.toHaveProperty('templateName');
    }
  });

  it('keeps the derived template name when templateName is absent', async () => {
    const { sandbox } = makeMockSandbox();
    mockTemplateCreation(sandbox);
    createMock.mockResolvedValue(sandbox);

    await createVercelNetworkSandboxSession({
      template: { identity: 'recipe-one', prepare: async () => {} },
    });

    expect(getOrCreateMock.mock.calls[0][0].name).toMatch(
      /^ai-sdk-harness-v3-[0-9a-f]{24}$/,
    );
  });

  it('ignores templateName when there is no template', async () => {
    createMock.mockResolvedValue(makeMockSandbox().sandbox);

    await createVercelNetworkSandboxSession({
      sandboxId: 'live-name',
      template: undefined,
      templateName: 'app-template',
    });

    expect(getOrCreateMock).not.toHaveBeenCalled();
    expect(createMock).toHaveBeenCalledOnce();
    expect(createMock.mock.calls[0][0]).toMatchObject({ name: 'live-name' });
    expect(createMock.mock.calls[0][0]).not.toHaveProperty('templateName');
  });

  describe('VercelNetworkSandboxSession', () => {
    describe('getPortEndpoint', () => {
      it('returns the value from sandbox.domain for https', async () => {
        const { sandbox, spies } = makeMockSandbox({
          routes: [{ port: 3000 }],
        });
        spies.domain.mockReturnValueOnce('https://sub.vercel.run');

        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        const endpoint = await handle.getPortEndpoint({ port: 3000 });
        expect(spies.domain).toHaveBeenCalledWith(3000);
        expect(endpoint).toEqual({ url: 'https://sub.vercel.run/' });
      });

      it('upgrades ws to wss when domain is https', async () => {
        const { sandbox, spies } = makeMockSandbox();
        spies.domain.mockReturnValueOnce('https://sub.vercel.run');
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        const endpoint = await handle.getPortEndpoint({
          port: 4000,
          protocol: 'ws',
        });
        expect(endpoint).toEqual({ url: 'wss://sub.vercel.run/' });
      });

      it('keeps ws as ws when domain is http', async () => {
        const { sandbox, spies } = makeMockSandbox();
        spies.domain.mockReturnValueOnce('http://sub.vercel.run');
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        const endpoint = await handle.getPortEndpoint({
          port: 4000,
          protocol: 'ws',
        });
        expect(endpoint).toEqual({ url: 'ws://sub.vercel.run/' });
      });

      it('throws when the requested port is not in the sandbox routes', async () => {
        const { sandbox } = makeMockSandbox({ routes: [{ port: 4000 }] });
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await expect(handle.getPortEndpoint({ port: 9999 })).rejects.toThrow(
          /Port 9999 is not exposed/,
        );
      });
    });

    describe('setNetworkPolicy', () => {
      it('maps allow-all', async () => {
        const { sandbox, spies } = makeMockSandbox({
          networkPolicy: 'deny-all',
        });
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await handle.setNetworkPolicy!({ mode: 'allow-all' });
        expect(spies.update).toHaveBeenCalledWith({
          networkPolicy: 'allow-all',
        });
      });

      it('maps deny-all', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await handle.setNetworkPolicy!({ mode: 'deny-all' });
        expect(spies.update).toHaveBeenCalledWith({
          networkPolicy: 'deny-all',
        });
      });

      it('maps custom with allowedHosts to { allow: [...] }', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await handle.setNetworkPolicy!({
          mode: 'custom',
          allowedHosts: ['api.example.com', '*.npmjs.org'],
        });
        expect(spies.update).toHaveBeenCalledWith({
          networkPolicy: { allow: ['api.example.com', '*.npmjs.org'] },
        });
      });

      it('maps custom with allowedCIDRs to { subnets: { allow: [...] } }', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await handle.setNetworkPolicy!({
          mode: 'custom',
          allowedCIDRs: ['10.0.0.0/8'],
        });
        expect(spies.update).toHaveBeenCalledWith({
          networkPolicy: { subnets: { allow: ['10.0.0.0/8'] } },
        });
      });

      it('maps custom with allowedHosts + deniedCIDRs to combined shape', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await handle.setNetworkPolicy!({
          mode: 'custom',
          allowedHosts: ['api.example.com'],
          deniedCIDRs: ['169.254.169.254/32'],
        });
        expect(spies.update).toHaveBeenCalledWith({
          networkPolicy: {
            allow: ['api.example.com'],
            subnets: { deny: ['169.254.169.254/32'] },
          },
        });
      });

      it('maps custom with both allowedCIDRs + deniedCIDRs', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await handle.setNetworkPolicy!({
          mode: 'custom',
          allowedCIDRs: ['10.0.0.0/8'],
          deniedCIDRs: ['10.5.0.0/16'],
        });
        expect(spies.update).toHaveBeenCalledWith({
          networkPolicy: {
            subnets: { allow: ['10.0.0.0/8'], deny: ['10.5.0.0/16'] },
          },
        });
      });
    });

    describe('setRequestTransformations', () => {
      const credentialTransformation = {
        match: {
          host: 'ai-gateway.vercel.sh',
          method: ['POST'],
          path: { startsWith: '/v1/' },
        },
        transform: {
          headers: { authorization: 'Bearer host-only-credential' },
        },
      } as const;

      it('preserves allow-all when only request transformations are configured', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await getSetRequestTransformations(handle)([credentialTransformation]);
        expect(spies.update).toHaveBeenCalledWith({
          networkPolicy: {
            allow: {
              'ai-gateway.vercel.sh': [
                {
                  match: {
                    method: ['POST'],
                    path: { startsWith: '/v1/' },
                  },
                  transform: [
                    {
                      headers: {
                        authorization: 'Bearer host-only-credential',
                      },
                    },
                  ],
                },
              ],
              '*': [],
            },
          },
        });
      });

      it('groups several request transformations for the same host', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await getSetRequestTransformations(handle)([
          credentialTransformation,
          {
            match: { host: 'ai-gateway.vercel.sh', path: { exact: '/models' } },
            transform: { headers: { 'x-api-key': 'second-credential' } },
          },
        ]);
        const update = spies.update.mock.calls.at(-1)?.[0];
        expect(
          (
            update?.networkPolicy as
              | {
                  allow: Record<string, ReadonlyArray<unknown>>;
                }
              | undefined
          )?.allow['ai-gateway.vercel.sh'],
        ).toHaveLength(2);
      });

      it('keeps access policy authoritative regardless of setter order', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await getSetRequestTransformations(handle)([credentialTransformation]);
        await handle.setNetworkPolicy!({
          mode: 'custom',
          allowedHosts: ['registry.npmjs.org'],
          deniedCIDRs: ['169.254.169.254/32'],
        });
        expect(spies.update).toHaveBeenLastCalledWith({
          networkPolicy: {
            allow: ['registry.npmjs.org'],
            subnets: { deny: ['169.254.169.254/32'] },
          },
        });
      });

      it('keeps transformations pending when the initial policy does not allow their host', async () => {
        const { sandbox, spies } = makeMockSandbox({
          networkPolicy: { allow: ['registry.npmjs.org'] },
        });
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await getSetRequestTransformations(handle)([credentialTransformation]);
        expect(spies.update).not.toHaveBeenCalled();

        await handle.setNetworkPolicy!({
          mode: 'custom',
          allowedHosts: ['ai-gateway.vercel.sh'],
        });
        expect(spies.update).toHaveBeenLastCalledWith({
          networkPolicy: {
            allow: {
              'ai-gateway.vercel.sh': expect.any(Array),
            },
          },
        });
      });

      it('restores the access policy when request transformations are cleared', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await handle.setNetworkPolicy!({
          mode: 'custom',
          allowedHosts: ['registry.npmjs.org'],
        });
        const setRequestTransformations = getSetRequestTransformations(handle);
        await setRequestTransformations([credentialTransformation]);
        await setRequestTransformations([]);
        expect(spies.update).toHaveBeenLastCalledWith({
          networkPolicy: { allow: ['registry.npmjs.org'] },
        });
      });
    });

    describe('addRequestTransformations', () => {
      it('delegates additive transformations to the policy manager', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);

        await getAddRequestTransformations(handle)([
          {
            match: { host: 'api.example.com' },
            transform: { headers: { authorization: 'Bearer secret' } },
          },
        ]);

        expect(spies.update).toHaveBeenCalledWith({
          networkPolicy: {
            allow: {
              '*': [],
              'api.example.com': [
                {
                  transform: [{ headers: { authorization: 'Bearer secret' } }],
                },
              ],
            },
          },
        });
      });
    });

    describe('setPorts', () => {
      it('forwards the requested port list to sandbox.update', async () => {
        const { sandbox, spies } = makeMockSandbox();
        const handle =
          createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
        await handle.setPorts!([4000, 5000]);
        expect(spies.update).toHaveBeenCalledWith(
          { ports: [4000, 5000] },
          undefined,
        );
      });
    });

    it('destroy stops before deleting sandboxes', async () => {
      const calls: string[] = [];
      const { sandbox, spies } = makeMockSandbox({
        stop: vi.fn(async () => {
          calls.push('stop');
        }),
        delete: vi.fn(async () => {
          calls.push('delete');
        }),
      });
      createMock.mockResolvedValueOnce(sandbox);

      const handle = await createVercelNetworkSandboxSession({});
      await handle.destroy();

      expect(calls).toEqual(['stop', 'delete']);
      expect(spies.stop).toHaveBeenCalledTimes(1);
      expect(spies.delete).toHaveBeenCalledTimes(1);
    });

    it('destroy deletes sandboxes even when stop fails', async () => {
      const { sandbox, spies } = makeMockSandbox({
        stop: vi.fn(async () => {
          throw new Error('already stopped');
        }),
      });
      createMock.mockResolvedValueOnce(sandbox);

      const handle = await createVercelNetworkSandboxSession({});
      await handle.destroy();

      expect(spies.stop).toHaveBeenCalledTimes(1);
      expect(spies.delete).toHaveBeenCalledTimes(1);
    });
  });

  describe('authentication errors and defaults', () => {
    it('reports the opaque missing-auth path failure as sandbox authentication', async () => {
      vi.stubEnv('VERCEL_OIDC_TOKEN', '');
      const cause = Object.assign(
        new TypeError(
          'The "path" argument must be of type string. Received undefined',
        ),
        { code: 'ERR_INVALID_ARG_TYPE' },
      );
      createMock.mockRejectedValueOnce(cause);

      const error = await captureError(createVercelNetworkSandboxSession({}));

      expect(HarnessSandboxAuthenticationError.isInstance(error)).toBe(true);
      if (!HarnessSandboxAuthenticationError.isInstance(error)) {
        throw new Error('Expected sandbox authentication error');
      }
      expect(error.message).toMatchInlineSnapshot(
        `"Vercel Sandbox authentication failed. Set VERCEL_OIDC_TOKEN, or pass token, teamId, and projectId to createVercelNetworkSandboxSession(), then verify that they can access Vercel Sandbox."`,
      );
      expect(error.sandboxProviderId).toBe('vercel-sandbox');
      expect(error.cause).toBe(cause);
    });

    it('reports nested OIDC credential failures as sandbox authentication', async () => {
      const cause = Object.assign(new Error('Could not resolve local OIDC'), {
        name: 'LocalOidcContextError',
      });
      getMock.mockRejectedValueOnce(
        Object.assign(new Error('Sandbox lookup failed'), { cause }),
      );

      const error = await captureError(
        resumeVercelNetworkSandboxSession({
          sandboxId: 'session-123',
        }),
      );

      expect(HarnessSandboxAuthenticationError.isInstance(error)).toBe(true);
      if (!HarnessSandboxAuthenticationError.isInstance(error)) {
        throw new Error('Expected sandbox authentication error');
      }
      expect(error.cause).toMatchInlineSnapshot(
        `[Error: Sandbox lookup failed]`,
      );
    });

    it('preserves unrelated Vercel Sandbox failures', async () => {
      const cause = new Error('Sandbox service unavailable');
      createMock.mockRejectedValueOnce(cause);

      const error = await captureError(createVercelNetworkSandboxSession({}));

      expect(error).toBe(cause);
    });

    it('does not treat an opaque path error as missing auth when explicit credentials are configured', async () => {
      const cause = Object.assign(
        new TypeError(
          'The "path" argument must be of type string. Received undefined',
        ),
        { code: 'ERR_INVALID_ARG_TYPE' },
      );
      createMock.mockRejectedValueOnce(cause);

      const error = await captureError(
        createVercelNetworkSandboxSession({
          token: 'token_test',
          teamId: 'team_test',
          projectId: 'prj_test',
        }),
      );

      expect(error).toBe(cause);
    });

    it('applies a 30 minute default timeout without injecting a redundant environment', async () => {
      const { sandbox } = makeMockSandbox();
      createMock.mockResolvedValueOnce(sandbox);

      await createVercelNetworkSandboxSession({});

      expect(createMock).toHaveBeenCalledTimes(1);
      expect(createMock.mock.calls[0][0]).toEqual({
        timeout: 30 * 60 * 1_000,
      });
    });

    it('forwards explicit image or snapshot sources without injecting runtime', async () => {
      const { sandbox } = makeMockSandbox();
      createMock.mockResolvedValueOnce(sandbox);

      await createVercelNetworkSandboxSession({
        image: 'vercel/sandbox/universal',
      });

      expect(createMock.mock.calls[0][0]).toMatchObject({
        image: 'vercel/sandbox/universal',
      });
      expect(createMock.mock.calls[0][0]).not.toHaveProperty('runtime');

      createMock.mockResolvedValueOnce(sandbox);
      await createVercelNetworkSandboxSession({
        source: { type: 'snapshot', snapshotId: 'snap_123' },
      });

      expect(createMock.mock.calls[1][0]).toMatchObject({
        source: { type: 'snapshot', snapshotId: 'snap_123' },
      });
      expect(createMock.mock.calls[1][0]).not.toHaveProperty('runtime');
    });

    it('auto-maps legacy runtime to image on @vercel/sandbox v5+ and errors on unsupported values', async () => {
      const { sandbox } = makeMockSandbox();
      createMock.mockResolvedValueOnce(sandbox);

      const node24Options: Record<string, unknown> = { runtime: 'node24' };
      await createVercelNetworkSandboxSession(node24Options);

      expect(createMock.mock.calls[0][0]).toEqual({
        image: 'vercel/sandbox/node:24',
        timeout: 30 * 60 * 1_000,
      });

      const pythonOptions: Record<string, unknown> = { runtime: 'python3.13' };
      await expect(
        createVercelNetworkSandboxSession(pythonOptions),
      ).rejects.toThrow(
        'Unsupported Vercel Sandbox runtime "python3.13" for @vercel/sandbox v5+',
      );
    });

    it('respects an explicitly provided timeout', async () => {
      const { sandbox } = makeMockSandbox();
      createMock.mockResolvedValueOnce(sandbox);

      await createVercelNetworkSandboxSession({ timeout: 60_000 });

      expect(createMock.mock.calls[0][0]).toMatchObject({ timeout: 60_000 });
    });
  });
});

const { createMock, getMock, getOrCreateMock, snapshotListMock } = vi.hoisted(
  () => ({
    createMock: vi.fn(),
    getMock: vi.fn(),
    getOrCreateMock: vi.fn(),
    snapshotListMock: vi.fn(),
  }),
);

vi.mock('@vercel/sandbox', () => ({
  Sandbox: {
    create: createMock,
    get: getMock,
    getOrCreate: getOrCreateMock,
  },
  Snapshot: { list: snapshotListMock },
}));

function mockTemplateCreation(sandbox: Sandbox) {
  getOrCreateMock.mockImplementationOnce(
    async ({ onCreate }: { onCreate: (sandbox: Sandbox) => Promise<void> }) => {
      await onCreate(sandbox);
      return sandbox;
    },
  );
}

type MockSpies = {
  domain: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  runCommand: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  routes: Array<{ port: number }>;
  networkPolicy: NetworkPolicy | undefined;
};

function makeMockSandbox(overrides: Partial<MockSpies> = {}) {
  const domain = overrides.domain ?? vi.fn();
  const update = overrides.update ?? vi.fn(async () => {});
  const runCommand = overrides.runCommand ?? vi.fn();
  const stop = overrides.stop ?? vi.fn(async () => {});
  const deleteSandbox = overrides.delete ?? vi.fn(async () => {});
  const routes: Array<{ port: number }> = overrides.routes ?? [{ port: 4000 }];
  const networkPolicy = overrides.networkPolicy;
  const sandbox = {
    name: 'sbx_harness',
    snapshot: vi.fn(async () => ({ snapshotId: 'derived-snapshot' })),
    domain,
    update,
    runCommand,
    stop,
    delete: deleteSandbox,
    routes,
    networkPolicy,
    currentSession: () => ({
      sessionId: 'sess_1',
      cwd: '/vercel/sandbox',
      networkPolicy,
    }),
    listSessions: async () => ({
      async *[Symbol.asyncIterator]() {
        yield { id: 'sess_1', networkPolicy };
      },
    }),
  } as unknown as Sandbox;
  return {
    sandbox,
    spies: {
      domain,
      update,
      runCommand,
      stop,
      delete: deleteSandbox,
      routes,
      networkPolicy,
    },
  };
}
