'use client';
import { useI18n } from '../../../i18n';
export function TmdbBadge({ visible }: { visible: boolean }) {
  const { t } = useI18n();
  if (!visible) return null;
  return (
    <span className="chip tmdb-profile-badge" title={t('tmdb.badgeHint')}>
      <img src="/brand/tmdb.svg" alt="TMDB" width={69} height={9} />
      {t('tmdb.badge')}
    </span>
  );
}
