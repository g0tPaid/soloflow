import { NextRequest, NextResponse } from 'next/server';
import { getServerApiBaseUrl } from '@/lib/server-api-url';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function getApiOrigin(): string | null {
  const base = getServerApiBaseUrl();
  if (base.endsWith('/api/v1')) {
    return base.slice(0, -'/api/v1'.length);
  }
  return base.replace(/\/$/, '') || null;
}

async function proxyRequest(request: NextRequest, path: string[]) {
  const origin = getApiOrigin();
  if (!origin) {
    return NextResponse.json(
      { message: 'API_URL is not configured on the web service.' },
      { status: 503 },
    );
  }

  const target = `${origin}/api/v1/${path.join('/')}${request.nextUrl.search}`;
  const headers = new Headers();
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  const authorization = request.headers.get('authorization');
  if (authorization) headers.set('authorization', authorization);
  const organizationId = request.headers.get('x-organization-id');
  if (organizationId) headers.set('x-organization-id', organizationId);

  const businessProfileOAuth = path.length === 2 && path[0] === 'google-business-profile'
    && ((path[1] === 'connect' && request.method === 'POST') || (path[1] === 'callback' && request.method === 'GET'));
  if (businessProfileOAuth && path[1] === 'callback') {
    const proof = request.cookies.get('soloflow_business_profile_oauth')?.value;
    if (proof && /^[A-Za-z0-9_-]{43}$/.test(proof)) headers.set('cookie', 'soloflow_business_profile_oauth=' + proof);
  }

  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers,
    cache: 'no-store',
    ...(businessProfileOAuth ? { redirect: 'manual' as const } : {}),
  };

  if (request.method !== 'GET' && request.method !== 'HEAD' && request.body) {
    init.body = request.body;
    init.duplex = 'half';
  }

  try {
    const upstream = await fetch(target, init);
    const responseHeaders = new Headers();
    for (const name of ['content-type', 'content-length', 'content-disposition', 'cache-control', 'x-content-type-options']) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    if (businessProfileOAuth) {
      for (const cookie of upstream.headers.getSetCookie()) {
        if (cookie.startsWith('soloflow_business_profile_oauth=')) responseHeaders.append('set-cookie', cookie);
      }
      const location = upstream.headers.get('location');
      if (location === '/business-profile?google=connected' || location === '/business-profile?google=connection_failed') {
        responseHeaders.set('location', location);
      }
      responseHeaders.set('referrer-policy', 'no-referrer');
    }
    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json(
      { message: 'Cannot reach SoloFlow API. Check that the api service is online on Railway.' },
      { status: 502 },
    );
  }
}

type RouteContext = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxyRequest(request, path);
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxyRequest(request, path);
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxyRequest(request, path);
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxyRequest(request, path);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxyRequest(request, path);
}
