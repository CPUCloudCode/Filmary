import { SHARE_IMAGE, siteTexts, tmdbLanguages } from '@taleshelf/contracts';
import { requestLocale } from '../i18n.js';

type Locale = ReturnType<typeof requestLocale>;
export type AlphaError = 'wrong' | 'wait';

const texts: Record<
  Locale,
  { title: string; lead: string; label: string; submit: string } & Record<AlphaError, string>
> = {
  de: {
    title: 'Geschlossene Alpha',
    lead: 'Taleshelf ist noch nicht öffentlich. Gib das Passwort aus deiner Einladung ein. Auf diesem Gerät brauchst du es danach nicht noch einmal.',
    label: 'Alpha-Passwort',
    submit: 'Weiter',
    wrong: 'Das Passwort stimmt nicht.',
    wait: 'Zu viele Versuche. Bitte warte zehn Minuten.',
  },
  en: {
    title: 'Closed alpha',
    lead: 'Taleshelf is not public yet. Enter the password from your invitation. You will not need it again on this device.',
    label: 'Alpha password',
    submit: 'Continue',
    wrong: 'That password is not correct.',
    wait: 'Too many attempts. Please wait ten minutes.',
  },
  fr: {
    title: 'Alpha fermée',
    lead: 'Taleshelf n’est pas encore public. Saisis le mot de passe de ton invitation. Tu n’en auras plus besoin sur cet appareil.',
    label: 'Mot de passe alpha',
    submit: 'Continuer',
    wrong: 'Ce mot de passe est incorrect.',
    wait: 'Trop de tentatives. Patiente dix minutes.',
  },
  es: {
    title: 'Alfa cerrada',
    lead: 'Taleshelf aún no es público. Introduce la contraseña de tu invitación. No la necesitarás de nuevo en este dispositivo.',
    label: 'Contraseña alfa',
    submit: 'Continuar',
    wrong: 'La contraseña no es correcta.',
    wait: 'Demasiados intentos. Espera diez minutos.',
  },
  it: {
    title: 'Alpha chiusa',
    lead: 'Taleshelf non è ancora pubblico. Inserisci la password del tuo invito. Su questo dispositivo non ti servirà più.',
    label: 'Password alpha',
    submit: 'Continua',
    wrong: 'La password non è corretta.',
    wait: 'Troppi tentativi. Attendi dieci minuti.',
  },
};

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (char) => '&#' + String(char.charCodeAt(0)) + ';');

/**
 * Link preview for messengers and social networks, which end up here for every locked address.
 * It says what Taleshelf is and nothing about the page behind the link. No og:url: some services
 * would load that address instead, which leads straight back here.
 */
function sharePreview(locale: Locale, origin: string) {
  const { title, description } = siteTexts[locale];
  const image = origin + SHARE_IMAGE.path;
  const properties = {
    'og:type': 'website',
    'og:site_name': 'Taleshelf',
    'og:locale': tmdbLanguages[locale].replace('-', '_'),
    'og:title': title,
    'og:description': description,
    'og:image': image,
    'og:image:type': SHARE_IMAGE.type,
    'og:image:width': String(SHARE_IMAGE.width),
    'og:image:height': String(SHARE_IMAGE.height),
    'og:image:alt': SHARE_IMAGE.alt,
  };
  const names = {
    description,
    'twitter:card': 'summary_large_image',
    'twitter:title': title,
    'twitter:description': description,
    'twitter:image': image,
  };
  const tags = (attribute: string, values: Record<string, string>) =>
    Object.entries(values).map(
      ([key, value]) => `<meta ${attribute}="${key}" content="${escape(value)}" />`,
    );
  return [...tags('property', properties), ...tags('name', names)].join('\n    ');
}

/**
 * Self-contained page: works without the web app and without JavaScript. The only script tells a
 * native shell that something is on screen (splash screen, hidden desktop window).
 */
export function alphaPage(options: {
  locale: Locale;
  origin: string;
  next: string;
  nonce: string;
  error?: AlphaError;
}) {
  const t = texts[options.locale];
  const error = options.error ? t[options.error] : '';
  return `<!doctype html>
<html lang="${options.locale}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="robots" content="noindex, nofollow" />
    <title>${escape(t.title)} · Taleshelf</title>
    ${sharePreview(options.locale, options.origin)}
    <link rel="icon" href="/icon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <style nonce="${options.nonce}">
      @font-face { font-family: Figtree; src: url(/fonts/figtree-latin.woff2) format('woff2'); font-weight: 300 900; font-display: swap; }
      :root { color-scheme: dark light; --bg: #0e0f12; --field: #17181d; --line: #3a3d47; --text: #eceef3; --muted: #a3a7b3; --accent: #6e5bf0; --error: #ff8f8f; }
      @media (prefers-color-scheme: light) { :root { --bg: #f4f5f8; --field: #fff; --line: #b9bdc9; --text: #16171b; --muted: #5b5f6b; --accent: #5a46e0; --error: #b3261e; } }
      * { box-sizing: border-box; }
      body { margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; padding: max(24px, env(safe-area-inset-top)) 24px max(24px, env(safe-area-inset-bottom)); background: var(--bg); color: var(--text); font: 16px/1.5 Figtree, system-ui, -apple-system, 'Segoe UI', sans-serif; }
      main { width: 100%; max-width: 380px; }
      .brand { display: flex; align-items: center; gap: 12px; font-size: 1.25rem; font-weight: 700; letter-spacing: -0.02em; }
      .brand img { width: 40px; height: 40px; }
      h1 { margin: 32px 0 8px; font-size: 1.6rem; line-height: 1.2; letter-spacing: -0.02em; }
      p { margin: 0 0 24px; color: var(--muted); }
      label { display: block; margin-bottom: 6px; font-weight: 600; }
      input { width: 100%; height: 48px; padding: 0 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--field); color: inherit; font: inherit; }
      input[aria-invalid] { border-color: var(--error); }
      .error { margin: 8px 0 0; color: var(--error); font-weight: 600; }
      button { width: 100%; height: 48px; margin-top: 16px; border: 0; border-radius: 10px; background: var(--accent); color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
      input:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    </style>
  </head>
  <body>
    <main>
      <div class="brand"><img src="/icon.svg" alt="" />Taleshelf</div>
      <h1>${escape(t.title)}</h1>
      <p>${escape(t.lead)}</p>
      <form method="post" action="/alpha">
        <input type="hidden" name="next" value="${escape(options.next)}" />
        <label for="password">${escape(t.label)}</label>
        <input id="password" name="password" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" maxlength="200" required autofocus${error ? ' aria-invalid="true" aria-describedby="error"' : ''} />
        ${error ? `<p class="error" id="error" role="alert">${escape(error)}</p>` : ''}
        <button type="submit">${escape(t.submit)}</button>
      </form>
    </main>
    <script nonce="${options.nonce}">
      try { window.Capacitor?.Plugins?.SplashScreen?.hide({ fadeOutDuration: 200 }); } catch {}
      try { window.__TAURI__?.core.invoke('app_ready').catch(() => {}); } catch {}
    </script>
  </body>
</html>
`;
}
