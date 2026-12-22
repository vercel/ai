import { resolve } from '@ai-sdk/provider-utils';
import { createGoogleVertex as createVertexEdge } from './google-vertex-provider-edge';
import { createGoogleVertex as createGoogleVertexOriginal } from '../google-vertex-provider-base';
import * as edgeAuth from './google-vertex-auth-edge';
import { describe, beforeEach, afterEach, expect, it, vi } from 'vitest';

// Mock the imported modules
vi.mock('./google-vertex-auth-edge', () => ({
  generateAuthToken: vi.fn().mockResolvedValue('mock-auth-token'),
}));

vi.mock('../google-vertex-provider-base', () => ({
  createGoogleVertex: vi.fn().mockImplementation(options => ({
    ...options,
  })),
}));

describe('google-vertex-provider-edge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GOOGLE_VERTEX_API_KEY;
  });

  afterEach(() => {
    delete process.env.GOOGLE_VERTEX_API_KEY;
  });

  it('default headers function should return auth token', async () => {
    createVertexEdge({ project: 'test-project' });

    const mockCreateVertex = vi.mocked(createGoogleVertexOriginal);
    const passedOptions = mockCreateVertex.mock.calls[0][0];

    expect(mockCreateVertex).toHaveBeenCalledTimes(1);
    expect(typeof passedOptions?.headers).toBe('function');

    expect(await resolve(passedOptions?.headers)).toStrictEqual({
      Authorization: 'Bearer mock-auth-token',
    });
  });

  it('should use custom headers in addition to auth token when provided', async () => {
    createVertexEdge({
      project: 'test-project',
      headers: async () => ({
        'Custom-Header': 'custom-value',
      }),
    });

    const mockCreateVertex = vi.mocked(createGoogleVertexOriginal);
    const passedOptions = mockCreateVertex.mock.calls[0][0];

    expect(mockCreateVertex).toHaveBeenCalledTimes(1);
    expect(typeof passedOptions?.headers).toBe('function');
    expect(await resolve(passedOptions?.headers)).toEqual({
      Authorization: 'Bearer mock-auth-token',
      'Custom-Header': 'custom-value',
    });
  });

  it('should use edge auth token generator', async () => {
    createVertexEdge({ project: 'test-project' });

    const mockCreateVertex = vi.mocked(createGoogleVertexOriginal);
    const passedOptions = mockCreateVertex.mock.calls[0][0];

    // Verify the headers function actually calls generateAuthToken by checking its result
    expect(passedOptions?.headers).toBeDefined();
    await resolve(passedOptions?.headers);
    expect(edgeAuth.generateAuthToken).toHaveBeenCalled();
  });

  it('passes googleCredentials to generateAuthToken', async () => {
    createVertexEdge({
      project: 'test-project',
      googleCredentials: {
        clientEmail: 'test@example.com',
        privateKey: 'test-key',
      },
    });

    const mockCreateVertex = vi.mocked(createGoogleVertexOriginal);
    const passedOptions = mockCreateVertex.mock.calls[0][0];

    await resolve(passedOptions?.headers); // call the headers function

    expect(edgeAuth.generateAuthToken).toHaveBeenCalledWith({
      clientEmail: 'test@example.com',
      privateKey: 'test-key',
    });
  });

  it('should pass options through to base provider when apiKey is provided', async () => {
    createVertexEdge({
      apiKey: 'test-api-key',
    });

    const mockCreateVertex = vi.mocked(createGoogleVertexOriginal);
    const passedOptions = mockCreateVertex.mock.calls[0][0];

    expect(passedOptions?.apiKey).toBe('test-api-key');
    expect(passedOptions?.headers).toBeUndefined();
    expect(edgeAuth.generateAuthToken).not.toHaveBeenCalled();
  });

  it('uses custom generateAuthToken when provided and skips the default', async () => {
    const customGenerate = vi.fn().mockResolvedValue('custom-token');

    createVertexEdge({
      project: 'test-project',
      googleCredentials: {
        clientEmail: 'test@example.com',
        privateKey: 'test-key',
      },
      generateAuthToken: customGenerate,
      headers: async () => ({ 'Custom-Header': 'custom-value' }),
    });

    const passedOptions = vi.mocked(createGoogleVertexOriginal).mock
      .calls[0][0];

    expect(await resolve(passedOptions?.headers)).toEqual({
      Authorization: 'Bearer custom-token',
      'Custom-Header': 'custom-value',
    });
    expect(customGenerate).toHaveBeenCalledTimes(1);
    expect(edgeAuth.generateAuthToken).not.toHaveBeenCalled();
  });

  it('invokes custom generateAuthToken on each headers resolution', async () => {
    const customGenerate = vi
      .fn()
      .mockResolvedValueOnce('token-1')
      .mockResolvedValueOnce('token-2');

    createVertexEdge({
      project: 'test-project',
      generateAuthToken: customGenerate,
    });

    const passedOptions = vi.mocked(createGoogleVertexOriginal).mock
      .calls[0][0];

    expect(await resolve(passedOptions?.headers)).toEqual({
      Authorization: 'Bearer token-1',
    });
    expect(await resolve(passedOptions?.headers)).toEqual({
      Authorization: 'Bearer token-2',
    });
    expect(customGenerate).toHaveBeenCalledTimes(2);
  });

  it('propagates errors thrown from custom generateAuthToken', async () => {
    createVertexEdge({
      project: 'test-project',
      generateAuthToken: vi
        .fn()
        .mockRejectedValue(new Error('token mint failed')),
    });

    const passedOptions = vi.mocked(createGoogleVertexOriginal).mock
      .calls[0][0];

    await expect(resolve(passedOptions?.headers)).rejects.toThrow(
      'token mint failed',
    );
  });

  it.each([
    { source: 'apiKey option', apiKey: 'test-api-key', envApiKey: undefined },
    {
      source: 'GOOGLE_VERTEX_API_KEY',
      apiKey: undefined,
      envApiKey: 'env-api-key',
    },
  ])(
    'does not use custom generateAuthToken in Express Mode ($source)',
    async ({ apiKey, envApiKey }) => {
      if (envApiKey != null) {
        process.env.GOOGLE_VERTEX_API_KEY = envApiKey;
      }
      const customGenerate = vi.fn().mockResolvedValue('custom-token');

      createVertexEdge({
        apiKey,
        generateAuthToken: customGenerate,
        headers: { 'Custom-Header': 'custom-value' },
      });

      const passedOptions = vi.mocked(createGoogleVertexOriginal).mock
        .calls[0][0];

      expect(await resolve(passedOptions?.headers)).toEqual({
        'Custom-Header': 'custom-value',
      });
      expect(customGenerate).not.toHaveBeenCalled();
      expect(edgeAuth.generateAuthToken).not.toHaveBeenCalled();
    },
  );
});
