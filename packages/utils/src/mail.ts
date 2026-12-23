/**
 * The one HTML frame of every Taleshelf e-mail: banner, headline, text, one button, quiet footer.
 * Callers pass plain text only; everything is escaped here, so names and titles cannot add markup.
 * The login server sends its own mails from a FreeMarker copy of this frame
 * (apps/identity/themes/taleshelf/email/html/template.ftl); tests/unit/mail-layout.test.ts keeps
 * the two in step.
 *
 * Mail programs only know old HTML: tables, inline styles, no SVG. The style block carries what
 * inline styles cannot (dark mode, phones) and may be dropped without breaking the mail.
 */
export const MAIL_BANNER = '/icons/mail-banner.png';
export const MAIL_STYLES = `:root{color-scheme:light dark;supported-color-schemes:light dark}
a{text-decoration:none}
@media (max-width:480px){.m-page{padding:0!important}.m-card{border-radius:0!important}.m-body{padding:26px 22px 30px!important}.m-foot{padding:20px 22px 28px!important}}
@media (prefers-color-scheme:dark){.m-bg{background:#17181d!important}.m-card{background:#23242b!important}.m-title{color:#ecedf2!important}.m-text{color:#c3c5d0!important}.m-quiet{color:#9a9dab!important}.m-link{color:#b3a9ff!important}.m-code{background:#32343f!important;color:#ecedf2!important}}`;

export type MailBlock = { text: string } | { list: string[] } | { code: string };
export type MailLink = { label: string; url: string };
export interface MailLayout {
  locale: string;
  /** Public address of the web app; the banner is loaded from there. */
  origin: string;
  title: string;
  /** Preview line in the inbox; the first text otherwise. */
  preview?: string;
  body: MailBlock[];
  cta?: MailLink;
  /** Smaller lines below the button, such as how long a link is valid. */
  notes?: string[];
  /** Why this mail came, below the card. */
  footer?: string;
  footerLink?: MailLink;
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  );
const row = (style: string, className: string, content: string) =>
  `<tr><td class="${className}" style="${style}">${content}</td></tr>`;
const paragraph = 'padding-top:12px;font-size:16px;line-height:1.55;color:#3d3f4a';

function block(item: MailBlock) {
  if ('text' in item) return row(paragraph, 'm-text', escapeHtml(item.text));
  if ('list' in item)
    return row(
      paragraph,
      'm-text',
      `<ul style="margin:0;padding-left:20px">${item.list.map((line) => '<li>' + escapeHtml(line) + '</li>').join('')}</ul>`,
    );
  return `<tr><td style="padding-top:18px"><span class="m-code" style="display:inline-block;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:0.18em;background:#f1f2f6;color:#15161b;border-radius:10px;padding:12px 18px">${escapeHtml(item.code)}</span></td></tr>`;
}

export function renderMailLayout(mail: MailLayout): string {
  const first = mail.body.find((item): item is { text: string } => 'text' in item);
  const preview = mail.preview ?? first?.text ?? '';
  const origin = escapeHtml(mail.origin);
  const footer = [
    mail.footer ? escapeHtml(mail.footer) : '',
    mail.footerLink
      ? `<a class="m-link" href="${escapeHtml(mail.footerLink.url)}" style="color:#5a46e0">${escapeHtml(mail.footerLink.label)}</a>`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  return `<!doctype html>
<html lang="${escapeHtml(mail.locale)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(mail.title)}</title>
<style>${MAIL_STYLES}</style>
</head>
<body class="m-bg" style="margin:0;padding:0;background:#f4f4f7;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(preview)}</div>
<table role="presentation" class="m-bg" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<tr><td class="m-page" align="center" style="padding:32px 16px">
<table role="presentation" class="m-card" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td bgcolor="#0e0f12" style="background:#0e0f12;line-height:0"><a href="${origin}" style="color:#ecedf2;text-decoration:none"><img src="${origin}${MAIL_BANNER}" width="560" alt="Taleshelf" style="display:block;width:100%;height:auto;border:0;background:#0e0f12;color:#ecedf2;font-size:24px;line-height:72px;font-weight:800;text-indent:32px"></a></td></tr>
<tr><td class="m-body" style="padding:32px 32px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${row('font-size:22px;line-height:1.3;font-weight:700;letter-spacing:-0.01em;color:#15161b', 'm-title', escapeHtml(mail.title))}
${mail.body.map(block).join('\n')}
${
  mail.cta
    ? `<tr><td style="padding-top:24px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#5a46e0" style="background:#5a46e0;border-radius:10px;mso-padding-alt:13px 22px"><a href="${escapeHtml(mail.cta.url)}" style="display:inline-block;padding:13px 22px;font-size:16px;line-height:1.25;font-weight:700;color:#ffffff;text-decoration:none">${escapeHtml(mail.cta.label)}</a></td></tr></table></td></tr>`
    : ''
}
${(mail.notes ?? []).map((note, index) => row(`padding-top:${index ? 6 : 22}px;font-size:14px;line-height:1.5;color:#6b6e7b`, 'm-quiet', escapeHtml(note))).join('\n')}
</table></td></tr></table>
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px">
<tr><td class="m-foot m-quiet" align="center" style="padding:20px 32px 0;font-size:13px;line-height:1.55;color:#6b6e7b">${footer ? footer + '<br>' : ''}<a class="m-quiet" href="${origin}" style="color:#6b6e7b;font-weight:700">Taleshelf</a></td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}
