import { getVercelOidcToken } from '@vercel/oidc';

const AI_GATEWAY_ORIGIN = 'https://ai-gateway.vercel.sh';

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
  const targetUrl = new URL(
    `/${path.join('/')}${incomingUrl.search}`,
    AI_GATEWAY_ORIGIN,
  );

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
