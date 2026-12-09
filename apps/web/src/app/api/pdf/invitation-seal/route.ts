import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { canManageProjects } from '@/lib/project-access';
import { getServerApiBaseUrl } from '@/lib/server-api-url';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.accessToken) return new NextResponse(null, { status: 401, headers });

  const organizationId = request.headers.get('x-organization-id');
  const configuredOrganization = process.env.INVITATION_LETTER_SEAL_ORGANIZATION_ID;
  if (!organizationId || !configuredOrganization || organizationId !== configuredOrganization) {
    return new NextResponse(null, { status: 204, headers });
  }

  try {
    const response = await fetch(`${getServerApiBaseUrl()}/organizations`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      cache: 'no-store',
    });
    if (!response.ok) return new NextResponse(null, { status: 502, headers });
    const organizations: Array<{ id: string; role?: string }> = await response.json();
    const organization = organizations.find(({ id }) => id === organizationId);
    if (!canManageProjects(organization?.role)) return new NextResponse(null, { status: 403, headers });

    const asset = process.env.INVITATION_LETTER_SEAL_PNG_BASE64;
    if (!asset) return new NextResponse(null, { status: 503, headers });
    return new NextResponse(new Uint8Array(Buffer.from(asset, 'base64')), {
      headers: { ...headers, 'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch {
    return new NextResponse(null, { status: 502, headers });
  }
}
