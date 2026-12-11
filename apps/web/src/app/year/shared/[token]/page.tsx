import { SharedYearPage } from '../../../../components/profile/year-review/year-share';
import { createTranslator } from '../../../../i18n/core';
import { getLocale } from '../../../../i18n/server';

type Props = { params: Promise<{ token: string }> };
/** Unlisted on purpose: share links are private links, not search results. */
export async function generateMetadata() {
  return {
    title: createTranslator(await getLocale()).t('share.sharedMeta'),
    robots: { index: false, follow: false },
    referrer: 'no-referrer' as const,
  };
}
export default async function Page({ params }: Props) {
  return <SharedYearPage token={(await params).token} />;
}
