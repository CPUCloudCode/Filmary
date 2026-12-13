import { NATIVE_APP } from '@filmary/contracts';
import { LogoMark } from '../../../components/shell/brand';
import { OpenApp } from '../../../components/apps/open-app';
import { createTranslator } from '../../../i18n/core';
import { getLocale, pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('appReturn.title');

/**
 * End of a sign-in or account step that a desktop app started in the system browser. Desktop
 * browsers ask before opening another program, so the step back into the app is a button
 * (tried once automatically). The one-time code is useless without the app's own verifier.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { t } = createTranslator(await getLocale());
  const params = await searchParams;
  const query = new URLSearchParams();
  if (typeof params.code === 'string' && /^[A-Za-z0-9_-]{43}$/.test(params.code))
    query.set('code', params.code);
  if (
    typeof params.return === 'string' &&
    params.return.startsWith('/') &&
    !params.return.startsWith('//')
  )
    query.set('return', params.return);
  const valid = query.size > 0;
  const link = NATIVE_APP.scheme + ':/auth/callback?' + query.toString();
  return (
    <div className="container page narrow app-return">
      <span style={{ color: 'var(--accent)' }}>
        <LogoMark size={52} />
      </span>
      <h1>{t('appReturn.title')}</h1>
      <p>{valid ? t('appReturn.text') : t('appReturn.missing')}</p>
      {valid && <OpenApp href={link} label={t('appReturn.button')} />}
    </div>
  );
}
