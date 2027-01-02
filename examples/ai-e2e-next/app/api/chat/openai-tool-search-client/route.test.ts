import { createAgentUIStreamResponse } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('@/agent/openai/tool-search-client-agent', () => ({
  openaiToolSearchClientAgent: {},
}));
vi.mock('ai', () => ({
  createAgentUIStreamResponse: vi.fn(() => new Response('stream')),
}));

describe('OpenAI client tool search', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('VERCEL', undefined);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function request() {
    return new Request(
      'http://localhost:3000/api/chat/openai-tool-search-client',
      {
        method: 'POST',
        headers: { host: 'localhost:3000' },
        body: JSON.stringify({ messages: [] }),
      },
    );
  }

  it.each(['production', 'hosted development'])(
    'rejects %s before reading history or invoking the agent',
    async environment => {
      if (environment === 'production') {
        vi.stubEnv('NODE_ENV', 'production');
      } else {
        vi.stubEnv('VERCEL', '1');
      }
      const req = request();
      const response = await POST(req);
      expect(response.status).toBe(403);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(req.bodyUsed).toBe(false);
      expect(createAgentUIStreamResponse).not.toHaveBeenCalled();
    },
  );

  it('streams the response in local development', async () => {
    const response = await POST(request());
    expect(await response.text()).toBe('stream');
    expect(createAgentUIStreamResponse).toHaveBeenCalledWith(
      expect.objectContaining({ uiMessages: [] }),
    );
  });
});
