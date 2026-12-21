const desktopShell = /\b(?:TaleShelf|Filmary)App\/\d+\.\d+\.\d+\S* \((?:windows|macos|linux);/;

/** Render and send the same policy so Next can attach the nonce to framework scripts. */
export function pageSecurity(
  incoming: Headers,
  options: { appImages?: string; web?: boolean } = {},
) {
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const scripts = [`'nonce-${nonce}'`, "'strict-dynamic'", "'self'"];
  if (process.env.NODE_ENV === 'development') scripts.push("'unsafe-eval'");
  const images = ["'self'", 'https:', 'data:'];
  // The TaleShelf desktop app (Tauri) talks to its shell over the ipc: protocol; nothing else
  // gets these sources (apps/desktop, docs/APPS.md).
  const connect = ["'self'"];
  if (options.web && desktopShell.test(incoming.get('user-agent') ?? ''))
    connect.push('ipc:', 'http://ipc.localhost');
  if (options.appImages) images.push(options.appImages);
  if (options.web) images.push('blob:');
  const policy = [
    "default-src 'self'",
    'script-src ' + scripts.join(' '),
    "style-src 'self' 'unsafe-inline'",
    'img-src ' + images.join(' '),
    ...(options.web
      ? [
          "media-src 'self' https:",
          'frame-src https://www.youtube-nocookie.com',
          "worker-src 'self'",
        ]
      : []),
    "font-src 'self'",
    'connect-src ' + connect.join(' '),
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
  const request = new Headers(incoming);
  request.set('x-taleshelf-nonce', nonce);
  request.set('content-security-policy', policy);
  return { request, policy };
}
