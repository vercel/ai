import { getVercelOidcToken } from '@vercel/oidc';

const AI_GATEWAY_ORIGIN = 'https://ai-gateway.vercel.sh';
const AI_GATEWAY_URL = new URL(AI_GATEWAY_ORIGIN);

/*
 * Builds the upstream URL from the decoded catch-all segments. Segments are
 * re-encoded, so a decoded segment can never introduce a path separator, dot
 * segment, or authority into the upstream URL, and the result is rejected
 * unless it still points at AI Gateway. The server credential is only ever
 * sent to the configured AI Gateway origin.
 */
function buildAiGatewayUrl(path: string[], search: string): URL | undefined {
  if (path.length === 0) {
    return undefined;
  }
  if (
    path.some(segment => segment === '' || segment === '.' || segment === '..')
  ) {
    return undefined;
  }

  const encodedPath = path
    .map(segment => encodeURIComponent(segment))
    .join('/');
  const targetUrl = new URL(`/${encodedPath}`, AI_GATEWAY_URL);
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
 * headers do not fail browser preflights.
 */
async function proxyToAiGateway(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const credential = await resolveServerCredential();
  if (credential == null) {
    return new Response(
      'Missing AI_GATEWAY_API_KEY or Vercel OIDC token on server.',
      { status: 500 },
    );
  }

  const { path } = await context.params;
  const incomingUrl = new URL(request.url);
  const targetUrl = buildAiGatewayUrl(path, incomingUrl.search);
  if (targetUrl == null) {
    return new Response('Invalid AI Gateway path.', { status: 400 });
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
export const PUT = proxyToAiGateway;
export const PATCH = proxyToAiGateway;
export const DELETE = proxyToAiGateway;
