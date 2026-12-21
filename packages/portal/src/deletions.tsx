'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ShieldCheck, Trash2, Undo2, UserPen, X } from 'lucide-react';
import type {
  DeleteMode,
  DeletionKind,
  DeletionRequest,
  DeletionResult,
} from '@taleshelf/contracts';
import { Dialog, Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import { useSupport } from './session';
import { useT } from './i18n';
import { Avatar, ConfirmButton, Field, Time, cx } from './ui';

/** Approvals that count: not the requester's own. */
function approvals(request: DeletionRequest) {
  return request.votes.filter((v) => v.approve && v.person?.id !== request.requestedBy?.id).length;
}

/** Who still has to agree, in one line. */
export function DeletionRule() {
  const t = useT();
  return (
    <p className="sp-muted sp-small">
      {t(
        'Freigeben können ein Admin, die Person, die den Eintrag angelegt hat, oder zwei andere Teammitglieder.',
      )}
    </p>
  );
}

/** Details of a request with the votes so far and the decision buttons. */
export function DeletionRequestCard({ request }: { request: DeletionRequest }) {
  const t = useT();
  const { run, busy, toast } = useSupport();
  const count = approvals(request);
  const vote = (approve: boolean) =>
    void run(
      '/staff/deletions/' + request.id + '/vote',
      { approve },
      {
        done: (data) =>
          toast(
            (data as DeletionResult).deleted
              ? t('Gelöscht')
              : approve
                ? t('Zustimmung gespeichert')
                : t('Ablehnung gespeichert'),
          ),
      },
    );
  return (
    <div className="sp-deletion">
      <div className="sp-deletion-head">
        <span className="sp-deletion-icon" aria-hidden="true">
          <Trash2 size={15} />
        </span>
        <div>
          <strong>{t('Löschantrag für „{label}“', { label: request.label })}</strong>
          <small className="sp-muted">
            {request.requestedBy
              ? t('von {name}', { name: request.requestedBy.displayName })
              : t('Gelöschtes Konto')}
            {' · '}
            <Time date={request.createdAt} relative />
            {request.createdBy && (
              <>
                {' · '}
                {t('angelegt von {name}', { name: request.createdBy.displayName })}
              </>
            )}
          </small>
        </div>
      </div>
      {request.reason && <blockquote className="sp-deletion-reason">{request.reason}</blockquote>}
      <div className="sp-deletion-votes">
        <span className="sp-deletion-progress">{t('{count} von 2 Zustimmungen', { count })}</span>
        {request.votes.map((v) => (
          <span
            key={v.person?.id ?? v.createdAt}
            className={cx('sp-deletion-vote', v.approve ? 'is-yes' : 'is-no')}
            title={
              (v.person?.displayName ?? t('Gelöschtes Konto')) +
              ' · ' +
              (v.approve ? t('stimmt zu') : t('lehnt ab'))
            }
          >
            <Avatar name={v.person?.displayName ?? '?'} src={v.person?.avatarUrl} size={20} />
            {v.approve ? <Check size={12} /> : <X size={12} />}
            {v.admin && <ShieldCheck size={12} aria-label={t('Admin')} />}
            {v.creator && <UserPen size={12} aria-label={t('Ersteller')} />}
          </span>
        ))}
      </div>
      <DeletionRule />
      {(request.canVote || request.canCancel) && (
        <div className="sp-row-actions">
          {request.canVote && (
            <>
              <button
                type="button"
                className={cx(
                  'sp-btn sp-btn-sm',
                  request.myVote === true ? 'sp-btn-secondary' : 'sp-btn-danger',
                )}
                disabled={busy || request.myVote === true}
                onClick={() => vote(true)}
              >
                <Check size={14} />{' '}
                {request.myVote === true ? t('Zugestimmt') : t('Zustimmen und löschen')}
              </button>
              <button
                type="button"
                className="sp-btn sp-btn-ghost sp-btn-sm"
                disabled={busy || request.myVote === false}
                onClick={() => vote(false)}
              >
                <X size={14} /> {request.myVote === false ? t('Abgelehnt') : t('Ablehnen')}
              </button>
            </>
          )}
          {request.canCancel && (
            <button
              type="button"
              className="sp-btn sp-btn-ghost sp-btn-sm"
              disabled={busy}
              onClick={() =>
                void run('/staff/deletions/' + request.id + '/cancel', undefined, {
                  success: t('Löschantrag zurückgezogen'),
                })
              }
            >
              <Undo2 size={14} /> {t('Antrag zurückziehen')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Delete button for editorial content. Own entries and admins delete after a confirmation,
 * otherwise the button opens a request with a reason. An open request shows its state.
 */
export function DeleteAction({
  kind,
  id,
  label,
  mode,
  pending,
  compact = false,
}: {
  kind: DeletionKind;
  id: string;
  label: string;
  mode: DeleteMode;
  pending: DeletionRequest | null;
  compact?: boolean;
}) {
  const t = useT();
  const { run, busy, toast } = useSupport();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const send = (text: string) =>
    run(
      '/staff/deletions',
      { kind, targetId: id, reason: text },
      {
        done: (data) => {
          const result = data as DeletionResult;
          toast(result.deleted ? t('Gelöscht') : t('Löschantrag gestellt'));
          setAsking(false);
          setReason('');
        },
      },
    );
  if (pending)
    return (
      <Popover>
        <PopoverTrigger
          className="sp-chip is-danger sp-deletion-chip"
          aria-label={t('Löschantrag für „{label}“', { label })}
        >
          <Trash2 size={12} /> {t('Löschantrag')} · {approvals(pending)}/2
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent className="sp-picker-panel sp-deletion-pop" align="end" sideOffset={6}>
            <DeletionRequestCard request={pending} />
          </PopoverContent>
        </PopoverPortal>
      </Popover>
    );
  const icon = <Trash2 size={14} />;
  return (
    <>
      {mode === 'direct' ? (
        <ConfirmButton
          className={compact ? 'sp-icon-btn is-small' : 'sp-btn sp-btn-ghost sp-btn-sm'}
          label={t('Löschen')}
          confirm={t('Löschen?')}
          onConfirm={() => void send('')}
        >
          {icon}
        </ConfirmButton>
      ) : (
        <button
          type="button"
          className={compact ? 'sp-icon-btn is-small' : 'sp-btn sp-btn-ghost sp-btn-sm'}
          aria-label={t('Löschung beantragen')}
          title={t('Löschung beantragen')}
          onClick={() => setAsking(true)}
        >
          {icon}
        </button>
      )}
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title={t('Löschung beantragen')}
        closeLabel={t('Schließen')}
      >
        <form
          className="sp-form"
          onSubmit={(event) => {
            event.preventDefault();
            void send(reason.trim());
          }}
        >
          <p>
            {t(
              '„{label}“ hat jemand anderes angelegt. Gelöscht wird erst, wenn der Antrag freigegeben ist.',
              { label },
            )}
          </p>
          <DeletionRule />
          <Field label={t('Begründung')} hint={t('Sehen alle, die über den Antrag entscheiden.')}>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              minLength={3}
              maxLength={500}
              required
            />
          </Field>
          <div className="sp-form-foot">
            <button type="button" className="sp-btn sp-btn-ghost" onClick={() => setAsking(false)}>
              {t('Abbrechen')}
            </button>
            <button
              type="submit"
              className="sp-btn sp-btn-danger"
              disabled={busy || reason.trim().length < 3}
            >
              {t('Antrag stellen')}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/** Open requests of the given kinds, shown above the editorial lists. */
export function DeletionRequests({ kinds }: { kinds: DeletionKind[] }) {
  const t = useT();
  const query = useQuery({
    queryKey: ['staff', 'deletions'],
    queryFn: () => api<DeletionRequest[]>('/staff/deletions'),
    refetchInterval: 60000,
  });
  const open = (query.data ?? []).filter((r) => r.status === 'PENDING' && kinds.includes(r.kind));
  if (!open.length) return null;
  return (
    <section className="sp-section is-tight" aria-labelledby="sp-deletions-title">
      <h2 id="sp-deletions-title" className="sp-group-title">
        {t('Offene Löschanträge')} <span className="sp-count">{open.length}</span>
      </h2>
      <div className="sp-deletion-list">
        {open.map((request) => (
          <DeletionRequestCard key={request.id} request={request} />
        ))}
      </div>
    </section>
  );
}
