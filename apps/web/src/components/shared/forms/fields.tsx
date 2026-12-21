'use client';
import { useId } from 'react';
import { Globe2, Users, Lock } from 'lucide-react';
import { DatePicker, DateTimePicker } from '@taleshelf/ui';
import type { Visibility } from '@taleshelf/contracts';
import { useI18n } from '../../../i18n';
import { intlLocales } from '../../../i18n/core';

export function CalendarField(props: Omit<Parameters<typeof DatePicker>[0], 'locale' | 'labels'>) {
  const { t, locale } = useI18n();
  return (
    <DatePicker
      {...props}
      locale={intlLocales[locale]}
      labels={{
        placeholder: t('calendar.placeholder'),
        today: t('calendar.today'),
        clear: t('calendar.clear'),
        previous: t('calendar.previous'),
        next: t('calendar.next'),
        month: t('calendar.month'),
        year: t('calendar.year'),
        input: t('calendar.input'),
      }}
    />
  );
}
/** Date and time in the app design instead of the browser's own picker. */
export function DateTimeField(
  props: Omit<Parameters<typeof DateTimePicker>[0], 'locale' | 'labels'>,
) {
  const { t, locale } = useI18n();
  return (
    <DateTimePicker
      {...props}
      locale={intlLocales[locale]}
      labels={{
        placeholder: t('mycal.pickDateTime'),
        today: t('calendar.today'),
        done: t('common.done'),
        time: t('mycal.time'),
        previous: t('calendar.previous'),
        next: t('calendar.next'),
        month: t('calendar.month'),
        year: t('calendar.year'),
      }}
    />
  );
}
export function VisibilityPicker({
  value,
  onChange,
  label,
  disabled,
}: {
  value: Visibility;
  onChange: (value: Visibility) => void;
  label: string;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const name = useId();
  return (
    <div className="visibility-switch" role="radiogroup" aria-label={label}>
      {(
        [
          { value: 'PUBLIC', label: t('privacy.public'), Icon: Globe2 },
          { value: 'FOLLOWERS', label: t('privacy.friends'), Icon: Users },
          { value: 'PRIVATE', label: t('privacy.private'), Icon: Lock },
        ] as const
      ).map((option) => (
        <label
          key={option.value}
          className={
            (value === option.value ? 'is-on ' : '') +
            (option.value === 'PUBLIC'
              ? 'is-public'
              : option.value === 'FOLLOWERS'
                ? 'is-friends'
                : 'is-private')
          }
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={disabled}
            onChange={() => onChange(option.value)}
          />
          <option.Icon size={15} aria-hidden="true" />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}
