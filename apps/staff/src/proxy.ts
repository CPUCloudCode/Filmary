import { NextResponse, type NextRequest } from 'next/server';
import { pageSecurity } from '@taleshelf/ui/csp';

const appImages = new URL(process.env.APP_ORIGIN ?? 'http://localhost:4180').origin;

export function proxy(request: NextRequest) {
  const security = pageSecurity(request.headers, { appImages });
  const response = NextResponse.next({ request: { headers: security.request } });
  response.headers.set('content-security-policy', security.policy);
  return response;
}

export const config = {
  matcher: ['/', '/((?!api/|_next/|fonts/|favicon.ico|icon.svg|apple-icon.png).*)'],
};
