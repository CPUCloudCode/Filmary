'use client';
import { useId, useMemo, useState } from 'react';
import { Check, ChevronDown, Clock3 } from 'lucide-react';
import { Button, Popover, PopoverTrigger, PopoverPortal, PopoverContent } from '@taleshelf/ui';
import { useI18n } from '../../i18n';
import { intlLocales } from '../../i18n/core';
import { useActions } from '../../lib/hooks';
import { timeZoneOptions } from '../../lib/timezone';
import { useToast } from '../shared/feedback/toast';

export function TimeZoneSection({ current }: { current: string }) {
  const { t, locale, f, error } = useI18n();
  const options = useMemo(() => timeZoneOptions(intlLocales[locale], current), [locale, current]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [pendingZone, setPendingZone] = useState<string | null>(null);
  const busy = pendingZone !== null;
  const [example] = useState(() => new Date().toISOString());
  const name = useId();
  const actions = useActions();
  const toast = useToast();
  const normalized = query.trim().toLocaleLowerCase(locale).replaceAll('_', ' ');
  const matches = options.filter((option) =>
    option.label.toLocaleLowerCase(locale).includes(normalized),
  );
  async function save(timezone: string) {
    setPendingZone(timezone);
    try {
      await actions.preferences({ timezone });
      setOpen(false);
      toast(t('settings.timezoneSaved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setPendingZone(null);
    }
  }
  return (
    <section className="panel settings-section" aria-labelledby={name + '-title'}>
      <div className="settings-intro">
        <h2 id={name + '-title'}>{t('settings.timezone')}</h2>
        <p>{t('settings.timezoneText')}</p>
      </div>
      <div className="settings-fields">
        <div className="field">
          <label htmlFor={name}>{t('settings.timezone')}</label>
          <Popover
            open={open}
            onOpenChange={(value) => {
              setOpen(value);
              if (value) setQuery('');
            }}
          >
            <PopoverTrigger
              id={name}
              className="field-select"
              disabled={busy}
              aria-label={t('settings.timezone')}
            >
              <span>
                <Clock3 size={16} aria-hidden="true" />
                {options.find((option) => option.value === current)?.label}
              </span>
              <ChevronDown size={16} aria-hidden="true" />
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent
                className="multi-select-panel"
                align="start"
                sideOffset={6}
                aria-label={t('settings.timezone')}
              >
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('settings.timezoneSearch')}
                  aria-label={t('settings.timezoneSearch')}
                  autoComplete="off"
                />
                <div
                  className="multi-select-options"
                  role="radiogroup"
                  aria-label={t('settings.timezone')}
                  aria-busy={busy}
                >
                  {matches.map((option) => (
                    <label key={option.value} className="multi-select-option">
                      <input
                        type="radio"
                        name={name}
                        value={option.value}
                        checked={option.value === (pendingZone ?? current)}
                        disabled={busy}
                        onChange={() => void save(option.value)}
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                  {!matches.length && <p className="field-hint">{t('settings.timezoneEmpty')}</p>}
                </div>
              </PopoverContent>
            </PopoverPortal>
          </Popover>
          <p className="field-hint" aria-live="polite">
            {t('settings.timezonePreview', { date: f.dateTime(example) ?? '' })}
          </p>
        </div>
        <div>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void save(Intl.DateTimeFormat().resolvedOptions().timeZone)}
          >
            {busy ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Clock3 size={16} aria-hidden="true" />
            )}
            {busy ? t('settings.saving') : t('settings.timezoneDevice')}
          </Button>
        </div>
      </div>
    </section>
  );
}
