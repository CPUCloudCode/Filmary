'use client';
import { Flag } from 'lucide-react';
import {
  reportDetailsMin,
  reportReasonLabels,
  reportReasonsFor,
  splitReportReason,
  type ReportReason,
  type ReportTarget,
} from '@taleshelf/contracts';
import { useT } from './i18n';

/** Tap-to-choose reason plus optional details; required details only for "Etwas anderes". */
export function ReportReasonPicker({
  target,
  reason,
  onReason,
  details,
  onDetails,
  id,
}: {
  target: ReportTarget;
  reason: ReportReason | null;
  onReason: (reason: ReportReason) => void;
  details: string;
  onDetails: (details: string) => void;
  id: string;
}) {
  const t = useT();
  const min = reason ? reportDetailsMin(reason) : 0;
  return (
    <>
      <div className="sp-reason-list" role="radiogroup" aria-label={t('Grund der Meldung')}>
        {reportReasonsFor[target].map((value) => (
          <label key={value} className="sp-reason">
            <input
              type="radio"
              name={'reason-' + id}
              checked={reason === value}
              onChange={() => onReason(value)}
            />
            {t(reportReasonLabels[value])}
          </label>
        ))}
      </div>
      {reason && (
        <label className="sp-field-wrap">
          <span className="sp-field-label">
            {min ? t('Was ist das Problem?') : t('Details (optional)')}
          </span>
          <textarea
            value={details}
            onChange={(e) => onDetails(e.target.value)}
            placeholder={t('Ein kurzer Hinweis hilft der Moderation.')}
            minLength={min || undefined}
            required={!!min}
            maxLength={900}
            rows={2}
          />
        </label>
      )}
    </>
  );
}
export const reportReady = (reason: ReportReason | null, details: string) =>
  !!reason && details.trim().length >= reportDetailsMin(reason);

/** Shows a stored report text as reason label plus the reporter's own words. */
export function ReportReasonText({ text }: { text: string }) {
  const t = useT();
  const { label, details } = splitReportReason(text);
  return (
    <div className="sp-report-reason">
      {label && (
        <span className="sp-reason-chip">
          <Flag size={12} aria-hidden="true" /> {t(label)}
        </span>
      )}
      {details && <div className="sp-prose">{details}</div>}
    </div>
  );
}
