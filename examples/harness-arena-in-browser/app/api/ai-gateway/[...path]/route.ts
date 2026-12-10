import { getVercelOidcToken } from '@vercel/oidc';

const AI_GATEWAY_ORIGIN = 'https://ai-gateway.vercel.sh';
const AI_GATEWAY_URL = new URL(AI_GATEWAY_ORIGIN);

/*
 * The only AI Gateway endpoints the in-browser harnesses of this example call:
 *
 * - `POST /v4/ai/language-model`: the model turns of the `ai-sdk` harness
 *   (`createGateway` with the `/v4/ai` base URL) and of the `fx` harness
 *   (libfx posts its chat turns there).
 * - `GET /coding-agent/v1/models`: the model catalog libfx requests for the
 *   metadata of the turn's model.
 * - `POST /v1/messages`: the Anthropic Messages turns of the `pi` harness.
 *
 * Everything else, AI Gateway's account APIs such as `/v1/report` and
 * `/v1/credits` included, is answered here and never reaches AI Gateway with
 * the server credential.
 */
const AI_GATEWAY_ENDPOINTS = [
  { method: 'POST', path: ['v4', 'ai', 'language-model'] },
  { method: 'GET', path: ['coding-agent', 'v1', 'models'] },
  { method: 'POST', path: ['v1', 'messages'] },
] as const;

/*
 * Builds the upstream URL for one request, or `undefined` when the proxy does
 * not serve it.
 *
 * The allowlist match compares the request method and the decoded catch-all
 * segments exactly, so encoded slashes, `.` and `..` segments, empty segments
 * from double slashes, extra trailing segments, and any case difference do not
 * match. The upstream path is then rebuilt from the allowlist entry rather
 * than from the request, so the server credential is only ever sent to one of
 * those exact paths on the configured AI Gateway origin. Query strings pass
 * through unchanged because the `pi` harness's Messages API requests carry
 * their own.
 */
function buildAiGatewayUrl(
  method: string,
  path: readonly string[],
  search: string,
): URL | undefined {
  const endpoint = AI_GATEWAY_ENDPOINTS.find(
    candidate =>
      candidate.method === method &&
      candidate.path.length === path.length &&
      candidate.path.every((segment, index) => segment === path[index]),
  );
  if (endpoint == null) {
    return undefined;
  }

  const targetUrl = new URL(`/${endpoint.path.join('/')}`, AI_GATEWAY_URL);
  targetUrl.search = search;

  return targetUrl.origin === AI_GATEWAY_URL.origin ? targetUrl : undefined;
}

async function resolveServerCredential(): Promise<
  { token: string; authMethod: 'api-key' | 'oidc' } | undefined
> {
  if (process.env.AI_GATEWAY_API_KEY) {
    return { token: process.env.AI_GATEWAY_API_KEY, authMethod: 'api-key' };
  }
  try {
    const token = await getVercelOidcToken();
    if (token) {
      return { token, authMethod: 'oidc' };
    }
  } catch {
    if (process.env.VERCEL_OIDC_TOKEN) {
      return { token: process.env.VERCEL_OIDC_TOKEN, authMethod: 'oidc' };
    }
  }
  return undefined;
}

/*
 * Same-origin AI Gateway proxy that injects the real server-side credential
 * (`AI_GATEWAY_API_KEY` or Vercel OIDC token) before forwarding to AI Gateway,
 * so real credentials never leave the server and non-CORS-safelisted SDK
 * headers do not fail browser preflights. Only the endpoints listed in
 * `AI_GATEWAY_ENDPOINTS` are forwarded.
 */
async function proxyToAiGateway(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  const incomingUrl = new URL(request.url);
  const targetUrl = buildAiGatewayUrl(request.method, path, incomingUrl.search);
  if (targetUrl == null) {
    /*
     * Answer everything else here, before a credential is resolved or
     * attached. A generic 404 keeps the proxy from disclosing which Gateway
     * endpoints exist.
     */
    return new Response('Not found.', { status: 404 });
  }

  const credential = await resolveServerCredential();
  if (credential == null) {
    return new Response(
      'Missing AI_GATEWAY_API_KEY or Vercel OIDC token on server.',
      { status: 500 },
    );
  }

  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.delete('origin');
  headers.delete('referer');
  headers.delete('connection');
  headers.delete('content-length');
  headers.delete('x-api-key');
  headers.delete('x-ai-gateway-api-key');
  headers.set('authorization', `Bearer ${credential.token}`);
  if (headers.has('ai-gateway-auth-method')) {
    headers.set('ai-gateway-auth-method', credential.authMethod);
  }

  const upstream = await fetch(targetUrl, {
    method: request.method,
    headers,
    body:
      request.method === 'GET' || request.method === 'HEAD'
        ? undefined
        : request.body,
    // @ts-expect-error Node fetch requires duplex for streamed request bodies.
    duplex: 'half',
    // Follow redirects manually so a redirect response can never carry the
    // credential to another origin; the redirect is passed to the caller.
    redirect: 'manual',
    signal: request.signal,
  });

  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete('content-encoding');
  responseHeaders.delete('content-length');

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export const GET = proxyToAiGateway;
export const POST = proxyToAiGateway;
