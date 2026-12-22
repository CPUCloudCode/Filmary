'use client';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { OnboardingStep } from '@taleshelf/contracts';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../i18n';
import { useActions } from '../../lib/hooks';
import { onboardingHref, rememberedStep, rememberStep } from '../../lib/onboarding';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';

/** Home and settings: brings back first steps that were left halfway. Gone once done or hidden. */
export function OnboardingCard() {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const [step, setStep] = useState<OnboardingStep>();
  const [busy, setBusy] = useState(false);
  useEffect(() => setStep(rememberedStep()), []);
  if (!session.user || session.user.onboarded) return null;
  return (
    <section className="onb-card" aria-labelledby="onb-card-title">
      <div>
        <h2 id="onb-card-title">{t('onb.cardTitle')}</h2>
        <p>{t('onb.cardText')}</p>
      </div>
      <div className="onb-card-actions">
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void actions
              .finishOnboarding()
              .then(() => rememberStep(null))
              .catch((failure: unknown) => toast(error(failure), 'error'))
              .finally(() => setBusy(false));
          }}
        >
          {t('onb.cardHide')}
        </Button>
        <Button asChild size="sm">
          <Link href={onboardingHref(step)}>
            {t('onb.cardGo')} <ArrowRight size={15} />
          </Link>
        </Button>
      </div>
    </section>
  );
}
