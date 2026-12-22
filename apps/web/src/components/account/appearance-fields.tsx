'use client';
import { Check, Globe2, Lock, Monitor, Moon, Sun, Users } from 'lucide-react';
import { useId, useState } from 'react';
import {
  scoreToScale,
  type Profile,
  type ScoreFormat,
  type UserAccent,
} from '@taleshelf/contracts';
import { useTheme, type ThemePreference } from '@taleshelf/ui/theme';
import { useI18n, type MessageKey } from '../../i18n';
import { accents } from '../../lib/accent';
import { useActions } from '../../lib/hooks';
import { scoreFormats } from '../../lib/score';
import { useToast } from '../shared/feedback/toast';
import { ColorPicker, CustomColorSwatch } from '../shared/forms/color-picker';

/** Fields shared by the settings and the first steps after signing up. */
export const visibilityOptions: {
  value: Profile['visibility'];
  key: MessageKey;
  hint: MessageKey;
  icon: typeof Lock;
}[] = [
  { value: 'PRIVATE', key: 'settings.visPrivate', hint: 'settings.visPrivateHint', icon: Lock },
  {
    value: 'FOLLOWERS',
    key: 'settings.visFollowers',
    hint: 'settings.visFollowersHint',
    icon: Users,
  },
  { value: 'PUBLIC', key: 'settings.visPublic', hint: 'settings.visPublicHint', icon: Globe2 },
];
export function ThemeField({ labelledBy }: { labelledBy: string }) {
  const { t } = useI18n();
  const { preference, set } = useTheme();
  const options: { value: ThemePreference; key: MessageKey; icon: typeof Sun }[] = [
    { value: 'system', key: 'settings.themeSystem', icon: Monitor },
    { value: 'light', key: 'settings.themeLight', icon: Sun },
    { value: 'dark', key: 'settings.themeDark', icon: Moon },
  ];
  return (
    <div className="theme-options" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={preference === option.value}
          className="theme-option"
          onClick={() => set(option.value)}
        >
          <option.icon size={18} />
          {t(option.key)}
        </button>
      ))}
    </div>
  );
}
export function AccentField({ current, labelledBy }: { current: UserAccent; labelledBy: string }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const pickerId = useId();
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const custom = current.startsWith('#') ? current : null;
  const save = (accent: UserAccent) => {
    setBusy(true);
    return actions
      .preferences({ accent })
      .then(() => {
        toast(t('settings.accentSaved'));
        return true;
      })
      .catch((failure: unknown) => {
        toast(error(failure), 'error');
        return false;
      })
      .finally(() => setBusy(false));
  };
  return (
    <div className="accent-field">
      <div className="accent-options">
        <div className="accent-options" role="radiogroup" aria-labelledby={labelledBy}>
          {accents.map((accent) => (
            <button
              key={accent}
              type="button"
              role="radio"
              aria-checked={current === accent}
              aria-label={t(('accent.' + accent) as MessageKey)}
              title={t(('accent.' + accent) as MessageKey)}
              className="accent-swatch"
              data-accent={accent}
              disabled={busy}
              onClick={() => {
                setPicking(false);
                void save(accent);
              }}
            >
              {current === accent && <Check size={16} strokeWidth={3} />}
            </button>
          ))}
        </div>
        <CustomColorSwatch
          className="accent-swatch"
          value={custom}
          open={picking}
          controls={pickerId}
          disabled={busy}
          onToggle={() => setPicking((open) => !open)}
        />
      </div>
      {picking && (
        <ColorPicker
          id={pickerId}
          value={custom}
          fallback="var(--accent-strong)"
          preview="accent"
          busy={busy}
          onCancel={() => setPicking(false)}
          onApply={(accent) => {
            if (accent === current) return setPicking(false);
            void save(accent).then((saved) => saved && setPicking(false));
          }}
        />
      )}
    </div>
  );
}
export function ScoreField({
  current,
  labelledBy,
  className = '',
}: {
  current: ScoreFormat;
  labelledBy: string;
  className?: string;
}) {
  const { t, locale, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const example = (format: ScoreFormat) => {
    const value = scoreToScale(87, format);
    const text = value.toLocaleString(locale, {
      minimumFractionDigits: format === 'POINT_10_DECIMAL' || format === 'POINT_5_DECIMAL' ? 1 : 0,
    });
    return (
      text + (format.startsWith('POINT_5') ? ' ★' : ' / ' + (format === 'POINT_100' ? 100 : 10))
    );
  };
  return (
    <div
      className={('choice-cards ' + className).trim()}
      role="radiogroup"
      aria-labelledby={labelledBy}
    >
      {scoreFormats.map((format) => (
        <button
          key={format}
          type="button"
          role="radio"
          aria-checked={current === format}
          className={'choice-card' + (current === format ? ' is-on' : '')}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            actions
              .preferences({ scoreFormat: format })
              .then(() => toast(t('settings.scoringSaved')))
              .catch((failure: unknown) => toast(error(failure), 'error'))
              .finally(() => setBusy(false));
          }}
        >
          <span className="score-example">{example(format)}</span>
          <span>
            <strong>{t(('score.' + format) as MessageKey)}</strong>
            <span>{t(('score.' + format + '.hint') as MessageKey)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
