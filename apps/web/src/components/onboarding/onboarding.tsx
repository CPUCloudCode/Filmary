'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { onboardingSteps, type OnboardingStep } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { isStep, onboardingHref, rememberStep, safeNext } from '../../lib/onboarding';
import { LoginPrompt } from '../shared/feedback/states';
import { useSession } from '../shell/providers';
import { BringStep, DoneStep } from './finish-steps';
import { InterestsStep } from './interests-step';
import { LookStep } from './look-step';
import { NameStep } from './name-step';
import type { StepProps } from './step-parts';

/** The first steps after signing up; also reachable from the settings at any time. */
export function Onboarding() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const wanted = params.get('step');
  const step: OnboardingStep = isStep(wanted) ? wanted : 'name';
  const index = onboardingSteps.indexOf(step);
  const next = safeNext(params.get('next'));
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);
  const user = session.user;
  const signedIn = !!user;
  const open = signedIn && !user.onboarded;
  useEffect(() => {
    if (open) rememberStep(step);
  }, [open, step]);
  useEffect(() => {
    // A new step starts at its top, and screen readers begin with its title.
    if (shown.current === step) return;
    shown.current = step;
    window.scrollTo({ top: 0, behavior: 'instant' });
    heading.current?.focus({ preventScroll: true });
  }, [step]);
  if (loading)
    return (
      <div className="container page onb">
        <div className="skeleton skeleton-block" role="status" aria-label={t('common.loading')} />
      </div>
    );
  if (!user)
    return (
      <div className="container page narrow">
        <LoginPrompt
          title={t('onb.pageTitle')}
          text={t('onb.login')}
          returnTo={onboardingHref(step, next)}
        />
      </div>
    );
  const go = (target: OnboardingStep) =>
    router.push(onboardingHref(target, next), { scroll: false });
  const props: StepProps = {
    user,
    next,
    onNext: () => go(onboardingSteps[Math.min(index + 1, onboardingSteps.length - 1)]!),
    ...(index > 0 ? { onBack: () => go(onboardingSteps[index - 1]!) } : {}),
  };
  return (
    <div className="container page onb">
      <nav className="onb-steps" aria-label={t('onb.progress')}>
        <p className="onb-count">
          {t('onb.count', { step: index + 1, total: onboardingSteps.length })}
        </p>
        <ol>
          {onboardingSteps.map((item, position) => (
            <li key={item} data-state={position < index ? 'past' : undefined}>
              <button
                type="button"
                aria-current={position === index ? 'step' : undefined}
                // Someone new takes the steps in order; later on every step opens directly.
                disabled={position > index && !user.onboarded}
                onClick={() => go(item)}
              >
                {t(('onb.step.' + item) as MessageKey)}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <header className="onb-head">
        <h1 ref={heading} tabIndex={-1}>
          {step === 'name' && !user.onboarded
            ? t('onb.name.welcome')
            : t(('onb.' + step + '.title') as MessageKey)}
        </h1>
        <p>{t(('onb.' + step + '.text') as MessageKey)}</p>
      </header>
      {step === 'name' && <NameStep key={user.id} {...props} />}
      {step === 'look' && <LookStep {...props} />}
      {step === 'interests' && <InterestsStep key={user.id} {...props} />}
      {step === 'bring' && <BringStep {...props} />}
      {step === 'done' && <DoneStep {...props} />}
    </div>
  );
}
