'use client';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Profile } from '@taleshelf/contracts';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../i18n';

export interface StepProps {
  user: Profile;
  /** Goes on to the following step. */
  onNext: () => void;
  onBack?: () => void;
  /** The page to open after the last step. */
  next: string;
}

/** Back on the left, going on at the right; stays in reach on long steps. */
export function StepActions({
  onBack,
  children,
}: {
  onBack: (() => void) | undefined;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="onb-actions">
      {onBack ? (
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft size={16} /> {t('common.back')}
        </Button>
      ) : (
        <span />
      )}
      <div>{children}</div>
    </div>
  );
}
export function NextLabel({ busy }: { busy?: boolean }) {
  const { t } = useI18n();
  return busy ? (
    <>{t('common.saving')}</>
  ) : (
    <>
      {t('common.next')} <ArrowRight size={16} />
    </>
  );
}
