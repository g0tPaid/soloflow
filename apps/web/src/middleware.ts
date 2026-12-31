import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { LOCAL_MODE } from '@/lib/local-mode';

const publicPrefixes = [
  '/login',
  '/register',
  '/invite',
  '/forgot-password',
  '/reset-password',
  '/privacy',
  '/api/auth',
  // Recipients can download only a signed, invoice-scoped PDF without signing in.
  // The token-issuing route /api/pdf/public-invoice-token remains protected.
  '/api/pdf/public-invoice/',
];

function isPublicPath(pathname: string) {
  return publicPrefixes.some((prefix) => pathname.startsWith(prefix));
}

export default auth((req) => {
  if (LOCAL_MODE) {
    return NextResponse.next();
  }

  const { pathname } = req.nextUrl;
  const isAuthenticated = !!req.auth;

  if (!isAuthenticated && !isPublicPath(pathname)) {
    const loginUrl = new URL('/login', req.nextUrl.origin);
    if (pathname !== '/') {
      loginUrl.searchParams.set('callbackUrl', pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  if (isAuthenticated && (pathname === '/login' || pathname === '/register')) {
    const dest = req.auth?.user?.isSuperAdmin ? '/admin' : '/dashboard';
    return NextResponse.redirect(new URL(dest, req.nextUrl.origin));
  }

  // Super admins use the platform console — skip company onboarding
  if (
    isAuthenticated &&
    req.auth?.user?.isSuperAdmin &&
    (pathname === '/dashboard' || pathname.startsWith('/onboarding'))
  ) {
    return NextResponse.redirect(new URL('/admin', req.nextUrl.origin));
  }

  if (pathname.startsWith('/admin') && isAuthenticated && !req.auth?.user?.isSuperAdmin) {
    return NextResponse.redirect(new URL('/dashboard', req.nextUrl.origin));
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|uploads|api/v1|api/pdf/file|manifest.webmanifest|simple.webmanifest|sw.js|sw-core.js|offline.html|icons/).*)',
  ],
};
