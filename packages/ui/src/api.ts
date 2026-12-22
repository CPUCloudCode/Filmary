export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}
/**
 * The alpha password changed or its cookie is gone: loading the page again leads to the password
 * page. Invitations are open to guests without the password, so they stay.
 */
function leaveLockedPage() {
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/invite/'))
    window.location.reload();
}
export async function api<T>(
  path: string,
  init: RequestInit = {},
  csrfToken?: string | null,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  if (csrfToken && !headers.has('x-csrf-token')) headers.set('x-csrf-token', csrfToken);
  const response = await fetch('/api' + path, { credentials: 'same-origin', ...init, headers });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      message?: string;
      code?: string;
    } | null;
    if (payload?.code === 'ALPHA_LOCKED') leaveLockedPage();
    throw new ApiError(
      payload?.message ?? 'HTTP ' + response.status,
      response.status,
      payload?.code,
    );
  }
  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}
