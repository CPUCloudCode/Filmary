'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import {
  composeReportReason,
  reportDetailsMin,
  reportReasonsFor,
  type ReportReason,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useToast } from '../shared/feedback/toast';

/**
 * One report dialog for posts, comments, reviews and profiles: a reason to tap, optional
 * details and a clear note on confidentiality and where the outcome appears.
 */
export function ReportDialog({
  open,
  onOpenChange,
  target,
  maxLength,
  send,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: 'content' | 'profile';
  /** Length limit of the receiving endpoint. */
  maxLength: number;
  send: (reason: string) => Promise<unknown>;
}) {
  const { t, error } = useI18n();
  const toast = useToast();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) return;
    setReason(null);
    setDetails('');
  }, [open]);
  const min = reason ? reportDetailsMin(reason) : 0;
  const ready = !!reason && details.trim().length >= min;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t(target === 'profile' ? 'report.titleProfile' : 'report.titleContent')}
      description={t('report.intro')}
      dismissible={!busy}
      closeLabel={t('common.close')}
    >
      <form
        className="report-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!reason || !ready) return;
          setBusy(true);
          void send(composeReportReason(reason, details, maxLength))
            .then(() => {
              toast(t('report.sent'));
              onOpenChange(false);
            })
            .catch((failure: unknown) => toast(error(failure), 'error'))
            .finally(() => setBusy(false));
        }}
      >
        <fieldset className="report-choices" disabled={busy}>
          <legend className="sr-only">{t('report.intro')}</legend>
          {reportReasonsFor[target].map((value) => (
            <label key={value} className="report-choice">
              <input
                type="radio"
                name="report-reason"
                value={value}
                checked={reason === value}
                onChange={() => setReason(value)}
              />
              <span>{t(('report.reason.' + value) as 'report.reason.SPAM')}</span>
            </label>
          ))}
        </fieldset>
        {reason && (
          <div className="field">
            <label htmlFor="report-details">
              {t(min ? 'report.detailsRequired' : 'report.details')}
            </label>
            <textarea
              id="report-details"
              value={details}
              rows={3}
              minLength={min || undefined}
              required={!!min}
              // Leave room for the reason label that prefixes the stored text.
              maxLength={Math.max(100, maxLength - 60)}
              placeholder={t('report.detailsPlaceholder')}
              onChange={(event) => setDetails(event.target.value)}
              disabled={busy}
            />
          </div>
        )}
        <p className="report-privacy">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>
            {t('report.privacy')}{' '}
            <Link href="/guidelines" target="_blank">
              {t('report.guidelines')}
            </Link>
          </span>
        </p>
        <div className="button-row end">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="danger" disabled={busy || !ready}>
            {t('report.send')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
