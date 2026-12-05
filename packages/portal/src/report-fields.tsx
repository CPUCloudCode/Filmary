'use client';
import { Flag } from 'lucide-react';
import {
  reportDetailsMin,
  reportReasonLabels,
  reportReasonsFor,
  splitReportReason,
  type ReportReason,
  type ReportTarget,
} from '@filmary/contracts';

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
  const min = reason ? reportDetailsMin(reason) : 0;
  return (
    <>
      <div className="sp-reason-list" role="radiogroup" aria-label="Grund der Meldung">
        {reportReasonsFor[target].map((value) => (
          <label key={value} className="sp-reason">
            <input
              type="radio"
              name={'reason-' + id}
              checked={reason === value}
              onChange={() => onReason(value)}
            />
            {reportReasonLabels[value]}
          </label>
        ))}
      </div>
      {reason && (
        <label className="sp-field-wrap">
          <span className="sp-field-label">
            {min ? 'Was ist das Problem?' : 'Details (optional)'}
          </span>
          <textarea
            value={details}
            onChange={(e) => onDetails(e.target.value)}
            placeholder="Ein kurzer Hinweis hilft der Moderation."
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
  const { label, details } = splitReportReason(text);
  return (
    <div className="sp-report-reason">
      {label && (
        <span className="sp-reason-chip">
          <Flag size={12} aria-hidden="true" /> {label}
        </span>
      )}
      {details && <div className="sp-prose">{details}</div>}
    </div>
  );
}
