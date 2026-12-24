'use client';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../../i18n';

/** Says that something is not saved yet and stays in view while scrolling. */
export function SaveBar({
  detail,
  saving,
  blocked = false,
  discardLabel,
  onDiscard,
  onSave,
}: {
  /** What changed, or why it cannot be saved right now. */
  detail: string;
  saving: boolean;
  blocked?: boolean;
  /** Defaults to "Discard". */
  discardLabel?: string;
  onDiscard: () => void;
  onSave: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="save-bar" role="region" aria-label={t('settings.unsaved')}>
      <p aria-live="polite">
        <strong>{t('settings.unsaved')}</strong>
        <span>{detail}</span>
      </p>
      <Button variant="ghost" disabled={saving} onClick={onDiscard}>
        {discardLabel ?? t('form.discard')}
      </Button>
      <Button disabled={saving || blocked} onClick={onSave}>
        {saving ? t('common.saving') : t('common.save')}
      </Button>
    </div>
  );
}
