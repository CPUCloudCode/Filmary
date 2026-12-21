import { NextResponse, type NextRequest } from 'next/server';
import { pageSecurity } from '@taleshelf/ui/csp';

export function proxy(request: NextRequest) {
  const security = pageSecurity(request.headers, { web: true });
  const response = NextResponse.next({ request: { headers: security.request } });
  response.headers.set('content-security-policy', security.policy);
  return response;
}

export const config = {
  matcher: [
    '/((?!api/|_next/|fonts/|icons/|brand/|favicon.ico|icon.svg|manifest.webmanifest|sw.js|offline.html).*)',
  ],
};
