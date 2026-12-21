'use client';
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing } from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import type { NotificationPreferences } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useActions } from '../../lib/hooks';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';

/** Formats a local hour (0–23) in the interface language, e.g. "08:00" or "8:00 AM". */
export function useHourLabel() {
  const { f } = useI18n();
  const format = useMemo(
    () => f.pattern({ hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }),
    [f],
  );
  return (hour: number) => format.format(new Date(Date.UTC(2020, 0, 1, hour)));
}

/** Notification preferences, shared with the settings page (same cache key). */
function usePreferences() {
  const { session } = useSession();
  const key = ['notification-settings', session.user?.id ?? null];
  const query = useQuery({
    queryKey: key,
    enabled: !!session.user,
    queryFn: () => api<NotificationPreferences>('/me/notifications/settings'),
  });
  return { key, query };
}

/**
 * The daily reminder: switch plus local hour. Switching uses the regular notification
 * settings (in-app channel of DAILY_EPISODES); the hour is stored separately.
 */
export function DigestControls({
  idPrefix,
  compact = false,
  hourOnly = false,
}: {
  idPrefix: string;
  compact?: boolean;
  /** Settings page: the switch lives in the notification matrix, only the hour is shown. */
  hourOnly?: boolean;
}) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const client = useQueryClient();
  const hourLabel = useHourLabel();
  const { key, query } = usePreferences();
  const [busy, setBusy] = useState(false);
  const data = query.data;
  if (!data) return hourOnly ? null : <div className="skeleton skeleton-line" />;
  const channels = data.settings.DAILY_EPISODES;
  // The hour matters as soon as the reminder comes in the app or by e-mail.
  const on = channels.app || channels.email;
  const app = channels.app;
  const mailUsable = data.mailAvailable && !!data.email;
  if (hourOnly && !on) return null;
  const persist = async (work: () => Promise<NotificationPreferences>, message: string) => {
    setBusy(true);
    try {
      client.setQueryData(key, await work());
      toast(message);
    } catch (failure) {
      client.setQueryData(key, data);
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={'digest-controls' + (compact ? ' is-compact' : '')}>
      {!hourOnly && (
        <label className="switch-row">
          <span>
            <strong>{t('digest.switch')}</strong>
            {!compact && <span className="muted small">{t('digest.switchHint')}</span>}
          </span>
          <input
            role="switch"
            type="checkbox"
            checked={app}
            disabled={busy}
            onChange={(event) => {
              const next = {
                ...data.settings,
                DAILY_EPISODES: { ...channels, app: event.target.checked },
              };
              client.setQueryData(key, { ...data, settings: next });
              void persist(
                () => actions.notificationSettings(next),
                event.target.checked
                  ? t('digest.enabled', { time: hourLabel(data.digestHour) })
                  : t('digest.disabled'),
              );
            }}
          />
          <span className="switch-track" aria-hidden="true" />
        </label>
      )}
      {!hourOnly && (
        <label className="switch-row">
          <span>
            <strong>{t('digest.email')}</strong>
            <span className="muted small">
              {!data.mailAvailable
                ? t('notif.mailOff')
                : !data.email
                  ? t('notif.emailMissing')
                  : t('digest.emailHint', { email: data.email })}
            </span>
          </span>
          <input
            role="switch"
            type="checkbox"
            checked={channels.email && mailUsable}
            disabled={busy || !mailUsable}
            onChange={(event) => {
              const next = {
                ...data.settings,
                DAILY_EPISODES: { ...channels, email: event.target.checked },
              };
              client.setQueryData(key, { ...data, settings: next });
              void persist(
                () => actions.notificationSettings(next),
                event.target.checked ? t('digest.emailOn') : t('digest.emailOffToast'),
              );
            }}
          />
          <span className="switch-track" aria-hidden="true" />
        </label>
      )}
      {on && (
        <div className="digest-hour">
          <label htmlFor={idPrefix + '-digest-hour'} className="field-label">
            {t('digest.hour')}
          </label>
          <Select
            id={idPrefix + '-digest-hour'}
            value={String(data.digestHour)}
            disabled={busy}
            onValueChange={(value) =>
              void persist(
                () =>
                  api<NotificationPreferences>(
                    '/me/notifications/settings/digest',
                    { method: 'PUT', body: JSON.stringify({ hour: Number(value) }) },
                    session.csrfToken,
                  ),
                t('digest.hourSaved', { time: hourLabel(Number(value)) }),
              )
            }
          >
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour}>
                {hourLabel(hour)}
              </option>
            ))}
          </Select>
        </div>
      )}
    </div>
  );
}

/** Calendar header action: opens the daily reminder in a small dialog. */
export function DigestButton() {
  const { t } = useI18n();
  const { session } = useSession();
  const hourLabel = useHourLabel();
  const { query } = usePreferences();
  const [open, setOpen] = useState(false);
  if (!session.user) return null;
  const on = query.data?.settings.DAILY_EPISODES.app ?? false;
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        aria-pressed={on}
        className={on ? 'digest-button is-on' : 'digest-button'}
        onClick={() => setOpen(true)}
      >
        <BellRing size={15} />{' '}
        {on && query.data
          ? t('digest.buttonOn', { time: hourLabel(query.data.digestHour) })
          : t('digest.button')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('digest.title')}
        description={t('digest.intro')}
        size="sm"
        closeLabel={t('common.close')}
      >
        <div className="dialog-form">
          <DigestControls idPrefix="calendar" compact />
          <ul className="digest-rules caption">
            <li>{t('digest.ruleSeries')}</li>
            <li>{t('digest.ruleSkip')}</li>
            <li>{t('digest.ruleQuiet')}</li>
          </ul>
        </div>
      </Dialog>
    </>
  );
}
