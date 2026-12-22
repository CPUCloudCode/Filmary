'use client';
import { Star } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../i18n';
import { useScore } from '../../lib/score';
import { AccentField, ScoreField, ThemeField } from '../account/appearance-fields';
import { NextLabel, StepActions, type StepProps } from './step-parts';

/** Every choice applies at once; the sample shows the colour and the chosen rating scale. */
export function LookStep({ user, onNext, onBack }: StepProps) {
  const { t } = useI18n();
  const score = useScore();
  return (
    <div className="panel onb-panel">
      <div className="field">
        <h2 className="field-label" id="onb-theme">
          {t('settings.theme')}
        </h2>
        <ThemeField labelledBy="onb-theme" />
        <p className="field-hint">{t('onb.look.themeHint')}</p>
      </div>
      <div className="field">
        <h2 className="field-label" id="onb-accent">
          {t('settings.accent')}
        </h2>
        <AccentField current={user.accent} labelledBy="onb-accent" />
      </div>
      <div className="field">
        <h2 className="field-label" id="onb-score">
          {t('onb.look.score')}
        </h2>
        <ScoreField current={user.scoreFormat} labelledBy="onb-score" className="onb-scores" />
        <p className="field-hint">{t('onb.look.scoreHint')}</p>
      </div>
      <div className="onb-sample" aria-hidden="true">
        <span className="onb-sample-button">{t('onb.look.sampleButton')}</span>
        <span className="onb-sample-score">
          {score.stars ? (
            score.show(87)
          ) : (
            <>
              <Star size={15} fill="currentColor" /> {score.show(87)}
            </>
          )}
        </span>
        <span className="onb-sample-bar">
          <span />
        </span>
        <span className="chip onb-sample-chip">{t('nav.library')}</span>
      </div>
      <StepActions onBack={onBack}>
        <Button onClick={onNext}>
          <NextLabel />
        </Button>
      </StepActions>
    </div>
  );
}
