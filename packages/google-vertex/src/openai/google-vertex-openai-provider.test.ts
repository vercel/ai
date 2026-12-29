import { NoSuchModelError } from '@ai-sdk/provider';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createGoogleVertexOpenAI,
  googleVertexOpenAITools,
} from './google-vertex-openai-provider';

const server = createTestServer({
  'https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/publishers/openai/v1/responses':
    {},
  'https://aiplatform.us.rep.googleapis.com/v1/projects/test-project/locations/us/publishers/openai/v1/responses':
    {},
  'https://aiplatform.eu.rep.googleapis.com/v1/projects/test-project/locations/eu/publishers/openai/v1/responses':
    {},
  'https://us-central1-aiplatform.googleapis.com/v1/projects/test-project/locations/us-central1/publishers/openai/v1/responses':
    {},
  'https://custom-proxy.example.com/v1/responses': {},
});

function prepareJsonResponse({
  content = 'Hello from Vertex OpenAI!',
  model = 'gpt-6-luna',
}: {
  content?: string;
  model?: string;
} = {}) {
  return {
    type: 'json-value' as const,
    body: {
      id: 'resp_123',
      object: 'response',
      created_at: 1700000000,
      status: 'completed',
      model,
      output: [
        {
          type: 'message',
          id: 'msg_123',
          status: 'completed',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: content,
              annotations: [],
            },
          ],
        },
      ],
      usage: {
        input_tokens: 10,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens: 5,
        output_tokens_details: { reasoning_tokens: 0 },
        total_tokens: 15,
      },
    },
  };
}

describe('google-vertex-openai-provider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should not throw at provider creation time when project is missing', () => {
    vi.stubEnv('GOOGLE_VERTEX_PROJECT', undefined);
    expect(() => createGoogleVertexOpenAI()).not.toThrow();
  });

  it('should throw when project is missing at model creation time', () => {
    vi.stubEnv('GOOGLE_VERTEX_PROJECT', undefined);
    const provider = createGoogleVertexOpenAI();

    expect(() => provider('gpt-6-luna')).toThrow();
  });

  it('should throw an error when called with new keyword', () => {
    const provider = createGoogleVertexOpenAI({ project: 'test-project' });

    expect(() => new (provider as any)('gpt-6-luna')).toThrow(
      'The Google Vertex OpenAI model function cannot be called with the new keyword.',
    );
  });

  it('should expose specificationVersion v4, languageModel, and responses methods', () => {
    const provider = createGoogleVertexOpenAI({ project: 'test-project' });

    expect(provider.specificationVersion).toBe('v4');
    expect(provider('gpt-6-luna').provider).toBe(
      'googleVertex.openai.responses',
    );
    expect(provider.languageModel('gpt-6-luna').provider).toBe(
      'googleVertex.openai.responses',
    );
    expect(provider.responses('gpt-6-luna').provider).toBe(
      'googleVertex.openai.responses',
    );
  });

  it('should throw NoSuchModelError for unsupported model types', () => {
    const provider = createGoogleVertexOpenAI({ project: 'test-project' });

    expect(() => provider.embeddingModel('text-embedding-3-small')).toThrow(
      NoSuchModelError,
    );
    expect(() => provider.textEmbeddingModel('text-embedding-3-small')).toThrow(
      NoSuchModelError,
    );
    expect(() => provider.imageModel('gpt-image-1')).toThrow(NoSuchModelError);
  });

  it('should expose only client-side OpenAI tools supported on Vertex', () => {
    const provider = createGoogleVertexOpenAI({ project: 'test-project' });

    expect(provider.tools).toBe(googleVertexOpenAITools);
    expect(provider.tools).toHaveProperty('applyPatch');
    expect(provider.tools).toHaveProperty('customTool');
    expect(provider.tools).toHaveProperty('shell');
    expect(provider.tools).toHaveProperty('toolSearch');
    expect(provider.tools).not.toHaveProperty('webSearch');
    expect(provider.tools).not.toHaveProperty('webSearchPreview');
    expect(provider.tools).not.toHaveProperty('fileSearch');
    expect(provider.tools).not.toHaveProperty('codeInterpreter');
    expect(provider.tools).not.toHaveProperty('imageGeneration');
    expect(provider.tools).not.toHaveProperty('mcp');
    expect(provider.tools).not.toHaveProperty('videoRead');
  });

  it('should send Responses API request to global endpoint by default', async () => {
    vi.stubEnv('GOOGLE_VERTEX_LOCATION', undefined);
    server.urls[
      'https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/publishers/openai/v1/responses'
    ].response = prepareJsonResponse();

    const provider = createGoogleVertexOpenAI({
      project: 'test-project',
      headers: {
        Authorization: 'Bearer test-token',
        'X-Custom-Header': 'custom-value',
      },
    });

    const result = await provider('gpt-6-luna').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      providerOptions: {
        openai: {
          store: false,
          reasoningEffort: 'medium',
        },
      },
    });

    expect(result.content).toEqual([
      {
        type: 'text',
        text: 'Hello from Vertex OpenAI!',
        providerMetadata: {
          openai: { itemId: 'msg_123' },
        },
      },
    ]);
    expect(await server.calls[0].requestBodyJson).toMatchObject({
      model: 'gpt-6-luna',
      store: false,
      reasoning: { effort: 'medium', summary: 'detailed' },
    });
    expect(server.calls[0].requestHeaders).toMatchObject({
      authorization: 'Bearer test-token',
      'x-custom-header': 'custom-value',
    });
    expect(server.calls[0].requestUserAgent).toContain('ai-sdk-google-vertex/');
  });

  it('should construct default base URL when baseURL is an empty string', async () => {
    vi.stubEnv('GOOGLE_VERTEX_LOCATION', undefined);
    server.urls[
      'https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/publishers/openai/v1/responses'
    ].response = prepareJsonResponse();

    const provider = createGoogleVertexOpenAI({
      project: 'test-project',
      baseURL: '',
    });

    await provider('gpt-6-luna').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
    });

    expect(server.calls).toHaveLength(1);
    expect(server.calls[0].requestUrl).toBe(
      'https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/publishers/openai/v1/responses',
    );
  });

  it('should use multi-region URL for us location', async () => {
    server.urls[
      'https://aiplatform.us.rep.googleapis.com/v1/projects/test-project/locations/us/publishers/openai/v1/responses'
    ].response = prepareJsonResponse();

    const provider = createGoogleVertexOpenAI({
      project: 'test-project',
      location: 'us',
    });

    await provider('gpt-6-luna').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
    });

    expect(server.calls[0].requestUrl).toBe(
      'https://aiplatform.us.rep.googleapis.com/v1/projects/test-project/locations/us/publishers/openai/v1/responses',
    );
  });

  it('should use multi-region URL for eu location', async () => {
    server.urls[
      'https://aiplatform.eu.rep.googleapis.com/v1/projects/test-project/locations/eu/publishers/openai/v1/responses'
    ].response = prepareJsonResponse();

    const provider = createGoogleVertexOpenAI({
      project: 'test-project',
      location: 'eu',
    });

    await provider('gpt-6-luna').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
    });

    expect(server.calls[0].requestUrl).toBe(
      'https://aiplatform.eu.rep.googleapis.com/v1/projects/test-project/locations/eu/publishers/openai/v1/responses',
    );
  });

  it('should use region-prefixed URL for regional locations', async () => {
    server.urls[
      'https://us-central1-aiplatform.googleapis.com/v1/projects/test-project/locations/us-central1/publishers/openai/v1/responses'
    ].response = prepareJsonResponse();

    const provider = createGoogleVertexOpenAI({
      project: 'test-project',
      location: 'us-central1',
    });

    await provider('gpt-6-luna').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
    });

    expect(server.calls[0].requestUrl).toBe(
      'https://us-central1-aiplatform.googleapis.com/v1/projects/test-project/locations/us-central1/publishers/openai/v1/responses',
    );
  });

  it('should use custom baseURL and strip trailing slash', async () => {
    vi.stubEnv('GOOGLE_VERTEX_PROJECT', undefined);
    server.urls['https://custom-proxy.example.com/v1/responses'].response =
      prepareJsonResponse();

    const provider = createGoogleVertexOpenAI({
      baseURL: 'https://custom-proxy.example.com/v1/',
    });

    await provider('gpt-6-luna').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
    });

    expect(server.calls[0].requestUrl).toBe(
      'https://custom-proxy.example.com/v1/responses',
    );
  });
});
