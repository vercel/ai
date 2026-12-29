import { resolve } from '@ai-sdk/provider-utils';
import { createAuthTokenGenerator } from '../google-vertex-auth-google-auth-library';
import { createGoogleVertexOpenAI as createVertexOpenAIOriginal } from './google-vertex-openai-provider';
import {
  createGoogleVertexOpenAI as createVertexOpenAINode,
  googleVertexOpenAI,
} from './google-vertex-openai-provider-node';
import { describe, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../google-vertex-auth-google-auth-library', () => ({
  createAuthTokenGenerator: vi.fn(() =>
    vi.fn().mockResolvedValue('mock-auth-token'),
  ),
}));

vi.mock('./google-vertex-openai-provider', () => ({
  createGoogleVertexOpenAI: vi.fn().mockImplementation(options => {
    const provider: any = vi.fn();
    Object.assign(provider, options);
    return provider;
  }),
}));

describe('google-vertex-openai-provider-node', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should export default googleVertexOpenAI instance', () => {
    expect(googleVertexOpenAI).toBeDefined();
    expect(typeof googleVertexOpenAI).toBe('function');
  });

  it('default headers function should return auth token', async () => {
    createVertexOpenAINode({ project: 'test-project' });

    expect(createVertexOpenAIOriginal).toHaveBeenCalledTimes(1);
    const passedOptions = vi.mocked(createVertexOpenAIOriginal).mock
      .calls[0][0];

    expect(typeof passedOptions?.headers).toBe('function');
    expect(await resolve(passedOptions?.headers)).toStrictEqual({
      Authorization: 'Bearer mock-auth-token',
    });
  });

  it('should use custom headers in addition to auth token when provided', async () => {
    createVertexOpenAINode({
      project: 'test-project',
      headers: async () => ({
        'Custom-Header': 'custom-value',
      }),
    });

    expect(createVertexOpenAIOriginal).toHaveBeenCalledTimes(1);
    const passedOptions = vi.mocked(createVertexOpenAIOriginal).mock
      .calls[0][0];

    expect(await resolve(passedOptions?.headers)).toEqual({
      Authorization: 'Bearer mock-auth-token',
      'Custom-Header': 'custom-value',
    });
  });

  it('passes googleAuthOptions to createAuthTokenGenerator', async () => {
    createVertexOpenAINode({
      googleAuthOptions: {
        scopes: ['https://www.googleapis.com/auth/cloud-platform'],
        keyFile: 'path/to/key.json',
      },
    });

    expect(createVertexOpenAIOriginal).toHaveBeenCalledTimes(1);
    const passedOptions = vi.mocked(createVertexOpenAIOriginal).mock
      .calls[0][0];

    await resolve(passedOptions?.headers);

    expect(createAuthTokenGenerator).toHaveBeenCalledWith({
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
      keyFile: 'path/to/key.json',
    });
  });

  it('uses custom generateAuthToken when provided and skips the default', async () => {
    const customGenerate = vi.fn().mockResolvedValue('custom-token');

    createVertexOpenAINode({
      project: 'test-project',
      generateAuthToken: customGenerate,
    });

    const passedOptions = vi.mocked(createVertexOpenAIOriginal).mock
      .calls[0][0];

    expect(await resolve(passedOptions?.headers)).toEqual({
      Authorization: 'Bearer custom-token',
    });
    expect(customGenerate).toHaveBeenCalledTimes(1);
    expect(createAuthTokenGenerator).not.toHaveBeenCalled();
  });

  it('merges custom generateAuthToken with user-provided headers', async () => {
    const customGenerate = vi.fn().mockResolvedValue('custom-token');

    createVertexOpenAINode({
      project: 'test-project',
      generateAuthToken: customGenerate,
      headers: async () => ({ 'Custom-Header': 'custom-value' }),
    });

    const passedOptions = vi.mocked(createVertexOpenAIOriginal).mock
      .calls[0][0];

    expect(await resolve(passedOptions?.headers)).toEqual({
      Authorization: 'Bearer custom-token',
      'Custom-Header': 'custom-value',
    });
  });

  it('invokes custom generateAuthToken on each headers resolution', async () => {
    let callCount = 0;
    const customGenerate = vi.fn().mockImplementation(async () => {
      callCount += 1;
      return `token-${callCount}`;
    });

    createVertexOpenAINode({
      project: 'test-project',
      generateAuthToken: customGenerate,
    });

    const passedOptions = vi.mocked(createVertexOpenAIOriginal).mock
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
    const customGenerate = vi
      .fn()
      .mockRejectedValue(new Error('token mint failed'));

    createVertexOpenAINode({
      project: 'test-project',
      generateAuthToken: customGenerate,
    });

    const passedOptions = vi.mocked(createVertexOpenAIOriginal).mock
      .calls[0][0];

    await expect(resolve(passedOptions?.headers)).rejects.toThrow(
      'token mint failed',
    );
  });

  it('user-provided Authorization in headers overrides the generated token', async () => {
    const customGenerate = vi.fn().mockResolvedValue('custom-token');

    createVertexOpenAINode({
      project: 'test-project',
      generateAuthToken: customGenerate,
      headers: async () => ({ Authorization: 'Bearer user-override' }),
    });

    const passedOptions = vi.mocked(createVertexOpenAIOriginal).mock
      .calls[0][0];

    expect(await resolve(passedOptions?.headers)).toEqual({
      Authorization: 'Bearer user-override',
    });
  });

  it('creates the auth token generator once per provider instance', async () => {
    createVertexOpenAINode({ project: 'test-project' });

    expect(createAuthTokenGenerator).toHaveBeenCalledTimes(1);

    const passedOptions = vi.mocked(createVertexOpenAIOriginal).mock
      .calls[0][0];

    await resolve(passedOptions?.headers);
    await resolve(passedOptions?.headers);

    expect(createAuthTokenGenerator).toHaveBeenCalledTimes(1);
  });
});
