'use client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Check,
  Copy,
  Loader2,
  Lock,
  Mail,
  Plus,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@taleshelf/ui';
import {
  VERIFICATION_EMAIL_CATEGORIES,
  VERIFICATION_EMAIL_SENDS_MAX,
  VERIFICATION_LINKS_MAX,
  VERIFICATION_REASON_MIN,
  VERIFICATION_RULE,
  emailLinkIndex,
  verificationCategories,
  verificationLink,
  type MyVerification,
  type VerificationCategory,
  type VerificationEmailState,
  type VerificationMethod,
  type VerificationQueue,
  type VerificationQueueItem,
  type VerificationRequestItem,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { loginHref } from '../../lib/hooks';
import { useSession } from '../shell/providers';
import { useConfirm } from '../shared/feedback/confirm';
import { useToast } from '../shared/feedback/toast';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { Avatar } from '../shared/media/media';
import { VerifiedMark } from './verified-badge';

function useWrite() {
  const { session } = useSession();
  return <T,>(path: string, method: string, body?: unknown) =>
    api<T>(
      path,
      { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
      session.csrfToken,
    );
}

function LinkLabel({ url }: { url: string }) {
  const { t } = useI18n();
  const link = verificationLink(url);
  return (
    <>
      {link.platform === 'WEBSITE'
        ? link.host
        : t(('verify.platform.' + link.platform) as MessageKey)}
    </>
  );
}

function CopyCode({ code }: { code: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <span className="verify-code">
      <code>{code}</code>
      <button
        type="button"
        className="icon-button small"
        aria-label={t('verify.copyCode')}
        data-tip={copied ? t('verify.copied') : t('verify.copyCode')}
        onClick={() => {
          void navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
          });
        }}
      >
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </span>
  );
}

/** Current time, ticking every second while `active` (for countdowns). */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}
const countdown = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return minutes + ':' + String(seconds % 60).padStart(2, '0');
};
const canUseEmail = (category: VerificationCategory) =>
  VERIFICATION_EMAIL_CATEGORIES.includes(category);

/** Choice between the two proofs; the mail proof only for organisations and film & TV. */
function MethodPicker({
  value,
  onChange,
  name,
}: {
  value: VerificationMethod;
  onChange: (method: VerificationMethod) => void;
  name: string;
}) {
  const { t } = useI18n();
  const options: [VerificationMethod, MessageKey, MessageKey][] = [
    ['CHANNEL', 'verify.methodChannel', 'verify.methodChannelHint'],
    ['EMAIL', 'verify.methodEmail', 'verify.methodEmailHint'],
  ];
  return (
    <div className="verify-methods">
      {options.map(([id, label, hint]) => (
        <label key={id} className="verify-category">
          <input type="radio" name={name} checked={value === id} onChange={() => onChange(id)} />
          <span>
            <strong>{t(label)}</strong>
            <small>{t(hint)}</small>
          </span>
        </label>
      ))}
    </div>
  );
}

/** Live check whether an address belongs to one of the given websites. */
function EmailMatch({ email, links }: { email: string; links: string[] }) {
  const { t } = useI18n();
  const filled = links.map((url) => url.trim()).filter(Boolean);
  const index = email.includes('@')
    ? emailLinkIndex(
        email.trim(),
        filled.map((url) => ({ url })),
      )
    : -1;
  if (index >= 0)
    return (
      <span className="field-hint verify-match is-ok">
        <Check size={14} aria-hidden="true" />
        {t('verify.emailMatch', { host: verificationLink(filled[index]!).host })}
      </span>
    );
  return <span className="field-hint verify-match">{t('verify.emailNoMatch')}</span>;
}

/* ───────────────────────────── Explanation ───────────────────────────── */

function Explainer() {
  const { t } = useI18n();
  const steps: [MessageKey, MessageKey][] = [
    ['verify.step1Title', 'verify.step1Text'],
    ['verify.step2Title', 'verify.step2Text'],
    ['verify.step3Title', 'verify.step3Text'],
  ];
  return (
    <div className="verify-explainer">
      <section aria-labelledby="verify-means">
        <h2 id="verify-means">{t('verify.meansTitle')}</h2>
        <ul className="verify-means">
          <li className="is-yes">
            <Check size={15} aria-hidden="true" />
            {t('verify.means1')}
          </li>
          <li className="is-yes">
            <Check size={15} aria-hidden="true" />
            {t('verify.means2')}
          </li>
          <li className="is-no">
            <X size={15} aria-hidden="true" />
            {t('verify.meansNot1')}
          </li>
          <li className="is-no">
            <X size={15} aria-hidden="true" />
            {t('verify.meansNot2')}
          </li>
        </ul>
      </section>
      <section aria-labelledby="verify-who">
        <h2 id="verify-who">{t('verify.whoTitle')}</h2>
        <dl className="verify-who">
          {verificationCategories.map((category) => (
            <div key={category}>
              <dt>{t(('verify.cat.' + category) as MessageKey)}</dt>
              <dd>{t(('verify.catHint.' + category) as MessageKey)}</dd>
            </div>
          ))}
        </dl>
        <p className="field-hint">{t('verify.whoNote')}</p>
      </section>
      <section aria-labelledby="verify-steps">
        <h2 id="verify-steps">{t('verify.stepsTitle')}</h2>
        <ol className="verify-steps">
          {steps.map(([title, text], index) => (
            <li key={title}>
              <span className="verify-step-num" aria-hidden="true">
                {index + 1}
              </span>
              <div>
                <strong>{t(title)}</strong>
                <p>
                  {t(text, {
                    admins: VERIFICATION_RULE.admins,
                    moderators: VERIFICATION_RULE.moderators,
                  })}
                </p>
                {title === 'verify.step2Title' && <p>{t('verify.step2Email')}</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/* ──────────────────────────────── Status ─────────────────────────────── */

/** Writes to the own request and stores the answer; returns false on failure (toast shown). */
function useMyWrite() {
  const write = useWrite();
  const client = useQueryClient();
  const toast = useToast();
  const { error } = useI18n();
  const [busy, setBusy] = useState(false);
  const run = async (path: string, method: string, body?: unknown, done?: string) => {
    setBusy(true);
    try {
      const data = await write<MyVerification>(path, method, body);
      client.setQueryData(['my-verification'], data);
      if (done) toast(done);
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      // Waiting times and counters may have moved on the server.
      void client.invalidateQueries({ queryKey: ['my-verification'] });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

/** Mail proof: enter the code, ask for the next one, or see that sending is locked. */
function EmailProof({ state }: { state: VerificationEmailState }) {
  const { t, tp, f } = useI18n();
  const { run, busy } = useMyWrite();
  const [code, setCode] = useState('');
  const now = useNow(!state.verifiedAt);
  if (state.verifiedAt)
    return (
      <p className="verify-ok">
        <Check size={15} aria-hidden="true" />
        {t('verify.emailConfirmed', { address: state.address })}
      </p>
    );
  const valid = !!state.codeExpiresAt && Date.parse(state.codeExpiresAt) > now;
  const wait = state.nextSendAt ? Date.parse(state.nextSendAt) - now : 0;
  const clock = f.pattern({ hour: '2-digit', minute: '2-digit' });
  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code) || busy) return;
    if (
      await run('/me/verification/email/confirm', 'POST', { code }, t('verify.emailConfirmedToast'))
    )
      setCode('');
  };
  return (
    <div className="verify-email">
      <p>{valid ? t('verify.emailSentTo', { address: state.address }) : t('verify.emailNoCode')}</p>
      {valid && (
        <>
          <form className="verify-code-entry" onSubmit={(event) => void confirm(event)}>
            <label className="field">
              <span className="field-label">{t('verify.emailCodeLabel')}</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                value={code}
                placeholder="000000"
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </label>
            <Button type="submit" size="sm" disabled={busy || code.length !== 6}>
              {t('verify.emailConfirm')}
            </Button>
          </form>
          <p className="field-hint">
            {t('verify.emailValid', { time: clock.format(new Date(state.codeExpiresAt!)) })} ·{' '}
            {tp('verify.emailAttempts', state.attemptsLeft)}
          </p>
        </>
      )}
      {state.locked ? (
        <div className="verify-locked" role="status">
          <Lock size={15} aria-hidden="true" />
          <div>
            <strong>{t('verify.emailLocked', { max: VERIFICATION_EMAIL_SENDS_MAX })}</strong>
            <p>{t('verify.emailLockedText')}</p>
          </div>
        </div>
      ) : (
        <div className="verify-resend">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || wait > 0}
            onClick={() =>
              void run(
                '/me/verification/email/send',
                'POST',
                undefined,
                t('verify.emailResentToast'),
              )
            }
          >
            <Mail size={15} />
            {wait > 0
              ? t('verify.emailResendIn', { time: countdown(wait) })
              : t('verify.emailResend')}
          </Button>
          <span className="field-hint">
            {t('verify.emailSends', { sends: state.sends, max: VERIFICATION_EMAIL_SENDS_MAX })}
          </span>
        </div>
      )}
    </div>
  );
}

/** Moves the open request to the channel code (pick the channel) or to an address. */
function SwitchProof({
  item,
  to,
  onDone,
}: {
  item: VerificationRequestItem;
  to: VerificationMethod;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const { run, busy } = useMyWrite();
  const [proofIndex, setProofIndex] = useState(0);
  const [email, setEmail] = useState(item.email?.address ?? '');
  const links = item.links.map((link) => link.url);
  const ready =
    to === 'CHANNEL'
      ? proofIndex < links.length
      : emailLinkIndex(email.trim(), item.links) >= 0 && email.trim() !== item.email?.address;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    const ok = await run(
      '/me/verification/method',
      'PUT',
      to === 'CHANNEL'
        ? { method: 'CHANNEL', proofIndex }
        : { method: 'EMAIL', email: email.trim() },
      t('verify.switchedToast'),
    );
    if (ok) onDone();
  };
  return (
    <form className="verify-switch" onSubmit={(event) => void submit(event)}>
      {to === 'CHANNEL' ? (
        <>
          <p>{t('verify.switchChannelText')}</p>
          <CopyCode code={item.code} />
          <div className="verify-switch-links" role="radiogroup">
            {item.links.map((link, index) => (
              <label key={link.url} className="check-row">
                <input
                  type="radio"
                  name={'verify-switch-' + item.id}
                  checked={proofIndex === index}
                  onChange={() => setProofIndex(index)}
                />
                <span className="check-text">
                  <LinkLabel url={link.url} />
                </span>
              </label>
            ))}
          </div>
        </>
      ) : (
        <label className="field">
          <span className="field-label">{t('verify.fieldEmail')}</span>
          <input
            type="email"
            inputMode="email"
            maxLength={254}
            value={email}
            placeholder="presse@…"
            onChange={(event) => setEmail(event.target.value)}
          />
          {email.trim() ? (
            <EmailMatch email={email} links={links} />
          ) : (
            <span className="field-hint">{t('verify.switchEmailText')}</span>
          )}
        </label>
      )}
      <p className="field-hint">{t('verify.switchNote')}</p>
      <div className="button-row end">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!ready || busy}>
          {to === 'CHANNEL' ? t('verify.switchConfirm') : t('verify.changeEmailSend')}
        </Button>
      </div>
    </form>
  );
}

/** The open request step by step, so the requester always sees where it stands. */
function Process({ item, data }: { item: VerificationRequestItem; data: MyVerification }) {
  const { t, f } = useI18n();
  const [switching, setSwitching] = useState<'CHANNEL' | 'EMAIL' | null>(null);
  const email = item.method === 'EMAIL' ? item.email : null;
  const waitingForMail = !!email && !email.verifiedAt;
  const emailPossible = canUseEmail(item.category) && data.emailAvailable;
  return (
    <ol className="verify-process" aria-label={t('verify.process')}>
      <li className="is-done">
        <span className="verify-dot" aria-hidden="true">
          <Check size={13} />
        </span>
        <div>
          <strong>{t('verify.stepSubmitted')}</strong>
          <p>{f.date(item.createdAt)}</p>
        </div>
      </li>
      <li className={waitingForMail ? 'is-current' : 'is-done'}>
        <span className="verify-dot" aria-hidden="true">
          {waitingForMail ? <Mail size={13} /> : <Check size={13} />}
        </span>
        <div>
          <strong>
            {t('verify.stepProof')} ·{' '}
            {t(item.method === 'EMAIL' ? 'verify.methodEmail' : 'verify.methodChannel')}
          </strong>
          {switching ? (
            <SwitchProof item={item} to={switching} onDone={() => setSwitching(null)} />
          ) : email ? (
            <>
              <EmailProof state={email} />
              {!email.verifiedAt && (
                <p className="verify-actions">
                  {data.emailAvailable && (
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => setSwitching('EMAIL')}
                    >
                      {t('verify.changeEmail')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setSwitching('CHANNEL')}
                  >
                    {t('verify.switchToChannel')}
                  </button>
                </p>
              )}
            </>
          ) : (
            <>
              <p>{t('verify.channelProofText')}</p>
              <div className="verify-proof-row">
                <CopyCode code={item.code} />
                <a href={item.proofUrl} target="_blank" rel="noopener noreferrer nofollow">
                  <LinkLabel url={item.proofUrl} /> <ArrowUpRight size={13} aria-hidden="true" />
                </a>
              </div>
              {emailPossible && (
                <p className="verify-actions">
                  <button type="button" className="text-link" onClick={() => setSwitching('EMAIL')}>
                    {t('verify.switchToEmail')}
                  </button>
                </p>
              )}
            </>
          )}
        </div>
      </li>
      <li className={waitingForMail ? '' : 'is-current'}>
        <span className="verify-dot" aria-hidden="true">
          <Shield size={13} />
        </span>
        <div>
          <strong>{t('verify.stepReview')}</strong>
          <p>
            {waitingForMail
              ? t('verify.reviewWaiting')
              : t('verify.reviewProgress', {
                  approvals: data.approvals,
                  moderators: VERIFICATION_RULE.moderators,
                })}
          </p>
        </div>
      </li>
      <li>
        <span className="verify-dot" aria-hidden="true" />
        <div>
          <strong>{t('verify.stepDecision')}</strong>
          <p>{t('verify.stepDecisionText')}</p>
        </div>
      </li>
    </ol>
  );
}

function StatusCard({ data }: { data: MyVerification }) {
  const item = data.current!;
  const { t, f } = useI18n();
  const client = useQueryClient();
  const confirm = useConfirm();
  const { run, busy } = useMyWrite();
  const approved = item.status === 'APPROVED';
  const withdraw = async () => {
    const ok = await confirm({
      message: t(approved ? 'verify.giveBackConfirm' : 'verify.withdrawConfirm'),
      action: t(approved ? 'verify.giveBack' : 'verify.withdraw'),
    });
    if (!ok) return;
    if (
      await run(
        '/me/verification',
        'DELETE',
        undefined,
        t(approved ? 'verify.givenBack' : 'verify.withdrawn'),
      )
    )
      await client.invalidateQueries({ queryKey: ['profile'] });
  };
  return (
    <section className={'panel verify-status' + (approved ? ' is-approved' : '')}>
      <div className="verify-status-head">
        {approved ? <VerifiedMark size={28} /> : <Loader2 size={22} aria-hidden="true" />}
        <div>
          <h2>{t(approved ? 'verify.statusApproved' : 'verify.statusPending')}</h2>
          <p>
            {approved
              ? t('verify.statusApprovedText', {
                  name: item.publicName,
                  date: f.date(item.decidedAt ?? item.createdAt) ?? '',
                })
              : t('verify.statusPendingText', { date: f.date(item.createdAt) ?? '' })}
          </p>
        </div>
      </div>
      {!approved && <Process item={item} data={data} />}
      <dl className="verify-summary">
        <div>
          <dt>{t('verify.fieldCategory')}</dt>
          <dd>{t(('verify.cat.' + item.category) as MessageKey)}</dd>
        </div>
        <div>
          <dt>{t('verify.fieldName')}</dt>
          <dd>{item.publicName}</dd>
        </div>
        <div>
          <dt>{t('verify.fieldLinks')}</dt>
          <dd className="verify-link-list">
            {item.links.map((link) => (
              <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer nofollow">
                <LinkLabel url={link.url} />
              </a>
            ))}
          </dd>
        </div>
      </dl>
      {approved && item.method === 'CHANNEL' && (
        <p className="field-hint">{t('verify.removeCodeHint')}</p>
      )}
      <div className="button-row end">
        <Button variant="danger" size="sm" disabled={busy} onClick={() => void withdraw()}>
          {t(approved ? 'verify.giveBack' : 'verify.withdraw')}
        </Button>
      </div>
    </section>
  );
}

function History({ items }: { items: VerificationRequestItem[] }) {
  const { t, f } = useI18n();
  if (!items.length) return null;
  return (
    <section className="verify-history" aria-labelledby="verify-history">
      <h2 id="verify-history">{t('verify.history')}</h2>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <span className={'verify-state is-' + item.status.toLowerCase()}>
              {t(('verify.status.' + item.status) as MessageKey)}
            </span>
            <span className="muted">{f.date(item.decidedAt ?? item.createdAt)}</span>
            {item.decisionReason && <p>{item.decisionReason}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ───────────────────────────────── Form ──────────────────────────────── */

function RequestForm({ data }: { data: MyVerification }) {
  const { t, f, error } = useI18n();
  const write = useWrite();
  const client = useQueryClient();
  const toast = useToast();
  const [category, setCategory] = useState<VerificationCategory>('CREATOR');
  const [publicName, setPublicName] = useState('');
  const [links, setLinks] = useState<string[]>(['']);
  const [proofIndex, setProofIndex] = useState(0);
  const [reason, setReason] = useState('');
  const [showLinks, setShowLinks] = useState(true);
  const [placed, setPlaced] = useState(false);
  const [method, setMethod] = useState<VerificationMethod>('CHANNEL');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (data.blocked)
    return (
      <section className="panel verify-blocked">
        <Lock size={18} aria-hidden="true" />
        <div>
          <strong>{t(('verify.blocked.' + data.blocked) as MessageKey)}</strong>
          <p>
            {t(('verify.blockedText.' + data.blocked) as MessageKey, {
              date: data.until ? (f.date(data.until) ?? '') : '',
            })}
          </p>
          {data.blocked === 'PRIVATE_PROFILE' && (
            <Link href="/settings?section=privacy" className="section-link">
              {t('rankings.privacyLink')}
            </Link>
          )}
        </div>
      </section>
    );

  const filled = links.map((link) => link.trim()).filter(Boolean);
  const reasonLength = reason.trim().length;
  const emailOffered = canUseEmail(category);
  const usedMethod: VerificationMethod = emailOffered && data.emailAvailable ? method : 'CHANNEL';
  const proofReady =
    usedMethod === 'EMAIL'
      ? emailLinkIndex(
          email.trim(),
          filled.map((url) => ({ url })),
        ) >= 0
      : !!links[proofIndex]?.trim() && placed;
  // Named next to the button, in the order of the form: a grey button alone explains nothing.
  const missing = [
    publicName.trim().length < 2 && t('verify.fieldName'),
    !filled.length && t('verify.fieldLinks'),
    !proofReady && (usedMethod === 'EMAIL' ? t('verify.fieldEmail') : t('verify.missingCode')),
    reasonLength < VERIFICATION_REASON_MIN &&
      t('verify.missingReason', { count: VERIFICATION_REASON_MIN - reasonLength }),
  ].filter((item) => item !== false);
  const ready = !missing.length;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    // Empty rows are dropped; the proof link keeps its position among the filled ones.
    const proofUrl = links[proofIndex]?.trim() ?? '';
    try {
      const result = await write<MyVerification>('/me/verification', 'POST', {
        category,
        publicName: publicName.trim(),
        reason: reason.trim(),
        links: filled.map((url) => ({ url })),
        proofIndex: Math.max(0, filled.indexOf(proofUrl)),
        showLinks,
        method: usedMethod,
        ...(usedMethod === 'EMAIL' ? { email: email.trim() } : {}),
      });
      client.setQueryData(['my-verification'], result);
      toast(t('verify.sent'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (failure) {
      setProblem(error(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel verify-form" onSubmit={(event) => void submit(event)}>
      <h2>{t('verify.formTitle')}</h2>

      <fieldset className="verify-fieldset">
        <legend className="field-label">{t('verify.fieldCategory')}</legend>
        <div className="verify-categories">
          {verificationCategories.map((item) => (
            <label key={item} className="verify-category">
              <input
                type="radio"
                name="verify-category"
                checked={category === item}
                onChange={() => setCategory(item)}
              />
              <span>
                <strong>{t(('verify.cat.' + item) as MessageKey)}</strong>
                <small>{t(('verify.catHint.' + item) as MessageKey)}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span className="field-label">{t('verify.fieldName')}</span>
        <input
          type="text"
          maxLength={60}
          value={publicName}
          placeholder={t('verify.namePlaceholder')}
          onChange={(event) => setPublicName(event.target.value)}
        />
        <span className="field-hint">{t('verify.nameHint')}</span>
      </label>

      <fieldset className="verify-fieldset">
        <legend className="field-label">{t('verify.fieldLinks')}</legend>
        <p className="field-hint">{t('verify.linksHint')}</p>
        <ul className="verify-links">
          {links.map((link, index) => (
            <li key={index}>
              <input
                type="url"
                inputMode="url"
                maxLength={300}
                value={link}
                placeholder="https://www.youtube.com/@…"
                aria-label={t('verify.linkLabel', { n: index + 1 })}
                onChange={(event) =>
                  setLinks(links.map((value, i) => (i === index ? event.target.value : value)))
                }
              />
              {usedMethod === 'CHANNEL' && (
                <label className={'verify-proof-pick' + (proofIndex === index ? ' is-active' : '')}>
                  <input
                    type="radio"
                    name="verify-proof"
                    checked={proofIndex === index}
                    onChange={() => setProofIndex(index)}
                  />
                  {t('verify.proofHere')}
                </label>
              )}
              {links.length > 1 && (
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={t('verify.removeLink')}
                  onClick={() => {
                    setLinks(links.filter((_, i) => i !== index));
                    setProofIndex(
                      proofIndex === index ? 0 : proofIndex > index ? proofIndex - 1 : proofIndex,
                    );
                  }}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
        {links.length < VERIFICATION_LINKS_MAX && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="verify-add-link"
            onClick={() => setLinks([...links, ''])}
          >
            <Plus size={15} /> {t('verify.addLink')}
          </Button>
        )}
      </fieldset>

      {emailOffered && (
        <fieldset className="verify-fieldset">
          <legend className="field-label">{t('verify.methodTitle')}</legend>
          {data.emailAvailable ? (
            <MethodPicker value={method} onChange={setMethod} name="verify-method" />
          ) : (
            <p className="field-hint">{t('verify.emailUnavailable')}</p>
          )}
        </fieldset>
      )}

      {usedMethod === 'EMAIL' ? (
        <div className="verify-proof">
          <label className="field">
            <span className="field-label">{t('verify.fieldEmail')}</span>
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              placeholder="presse@…"
              onChange={(event) => setEmail(event.target.value)}
            />
            <EmailMatch email={email} links={links} />
          </label>
          <p className="field-hint">{t('verify.emailFormHint')}</p>
        </div>
      ) : (
        <div className="verify-proof">
          <strong>{t('verify.codeTitle')}</strong>
          <p>{t('verify.codeText')}</p>
          <CopyCode code={data.code} />
          <label className="check-row has-hint">
            <input
              type="checkbox"
              checked={placed}
              onChange={(event) => setPlaced(event.target.checked)}
            />
            <span className="check-text">
              {t('verify.codePlaced')}
              <small>{t('verify.codePlacedHint')}</small>
            </span>
          </label>
        </div>
      )}

      <label className="field">
        <span className="field-label">{t('verify.fieldReason')}</span>
        <textarea
          rows={5}
          maxLength={2000}
          value={reason}
          placeholder={t('verify.reasonPlaceholder')}
          onChange={(event) => setReason(event.target.value)}
        />
        <span className="field-hint verify-count">
          {reasonLength < VERIFICATION_REASON_MIN
            ? t('verify.reasonMin', { count: VERIFICATION_REASON_MIN - reasonLength })
            : f.number(reasonLength) + ' / 2000'}
        </span>
      </label>

      <label className="check-row has-hint">
        <input
          type="checkbox"
          checked={showLinks}
          onChange={(event) => setShowLinks(event.target.checked)}
        />
        <span className="check-text">
          {t('verify.showLinks')}
          <small>{t('verify.showLinksHint')}</small>
        </span>
      </label>

      {problem && <p className="form-error">{problem}</p>}
      <div className="button-row end">
        <p className="field-hint verify-missing" aria-live="polite">
          {missing.length > 0 && t('verify.missing', { items: missing.join(', ') })}
        </p>
        <Button type="submit" disabled={!ready || busy}>
          {busy ? <Loader2 size={15} className="spin" /> : <VerifiedMark size={15} />}
          {t('verify.submit')}
        </Button>
      </div>
    </form>
  );
}

export function VerificationView() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const query = useQuery({
    queryKey: ['my-verification'],
    enabled: !loading && !!session.user,
    queryFn: () => api<MyVerification>('/me/verification'),
  });
  const data = query.data;
  return (
    <div className="container page verify-page">
      <header className="verify-head">
        <VerifiedMark size={40} />
        <div>
          <h1>{t('verify.title')}</h1>
          <p className="stats-page-lead">{t('verify.lead')}</p>
        </div>
      </header>
      <div className="verify-layout">
        <Explainer />
        <div className="verify-side">
          {!loading && !session.user ? (
            <section className="panel verify-blocked">
              <Lock size={18} aria-hidden="true" />
              <div>
                <strong>{t('verify.loginTitle')}</strong>
                <p>{t('verify.loginText')}</p>
                <Button asChild size="sm">
                  <a href={loginHref('/verification')}>{t('verify.login')}</a>
                </Button>
              </div>
            </section>
          ) : query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : !data ? (
            <div className="skeleton skeleton-block" />
          ) : (
            <>
              {data.current ? <StatusCard data={data} /> : <RequestForm data={data} />}
              <History items={data.history} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── Moderation ────────────────────────────── */

function QueueCard({
  item,
  onChange,
}: {
  item: VerificationQueueItem;
  onChange: (data: VerificationQueue) => void;
}) {
  const { t, tp, f, error } = useI18n();
  const { session } = useSession();
  const write = useWrite();
  const toast = useToast();
  const [comment, setComment] = useState('');
  const [codeConfirmed, setCodeConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const admin = session.roles.includes('admin');
  const send = async (path: string, method: string, body: unknown, done: string) => {
    setBusy(true);
    try {
      onChange(await write<VerificationQueue>(path, method, body));
      toast(done);
      setComment('');
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  const pending = item.status === 'PENDING';
  const email = item.method === 'EMAIL' ? item.email : null;
  const proofHost = verificationLink(item.proofUrl).host;
  // The mail proof only counts once the code came back; rejecting is always possible.
  const awaitingMail = !!email && !email.verifiedAt;
  return (
    <article className="panel verify-card">
      <header className="verify-card-head">
        <Link href={'/u/' + item.user.username} className="verify-card-user">
          <Avatar name={item.user.displayName} src={item.user.avatarUrl} />
          <span>
            <strong>{item.user.displayName}</strong>
            <span>@{item.user.username}</span>
          </span>
        </Link>
        <span className="verify-card-tags">
          <span className={'verify-method is-' + item.method.toLowerCase()}>
            {item.method === 'EMAIL' ? <Mail size={13} aria-hidden="true" /> : null}
            {t(item.method === 'EMAIL' ? 'verify.mod.methodEmail' : 'verify.mod.methodChannel')}
          </span>
          <span className={'verify-state is-' + item.status.toLowerCase()}>
            {t(('verify.status.' + item.status) as MessageKey)}
          </span>
        </span>
      </header>

      <dl className="verify-summary">
        <div>
          <dt>{t('verify.fieldName')}</dt>
          <dd>{item.publicName}</dd>
        </div>
        <div>
          <dt>{t('verify.fieldCategory')}</dt>
          <dd>{t(('verify.cat.' + item.category) as MessageKey)}</dd>
        </div>
        <div>
          <dt>{t('verify.mod.account')}</dt>
          <dd>
            {t('verify.mod.since', { date: f.date(item.account.memberSince) ?? '' })} ·{' '}
            {f.number(item.account.followers)} {tp('social.followersCount', item.account.followers)}{' '}
            · {tp('verify.mod.entries', item.account.entries)}
            {item.account.visibility !== 'PUBLIC' && <> · {t('verify.mod.notPublic')}</>}
            {item.account.previousRequests > 0 && (
              <> · {tp('verify.mod.previous', item.account.previousRequests)}</>
            )}
          </dd>
        </div>
      </dl>

      <div className="verify-reason">
        <span className="field-label">{t('verify.fieldReason')}</span>
        <p>{item.reason}</p>
      </div>

      {email ? (
        <div className="verify-proof">
          <strong>{t('verify.mod.emailTitle')}</strong>
          <p>{t('verify.mod.emailText', { host: proofHost })}</p>
          <div className="verify-proof-row">
            <code className="verify-address">{email.address}</code>
            <a
              href={item.proofUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="verify-proof-link"
            >
              <LinkLabel url={item.proofUrl} /> <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          </div>
          {email.verifiedAt ? (
            <p className="verify-ok">
              <Check size={15} aria-hidden="true" />
              {t('verify.mod.emailVerified', { date: f.dateTime(email.verifiedAt) ?? '' })}
            </p>
          ) : (
            <div className={'verify-mail-state' + (email.locked ? ' is-locked' : '')}>
              <span>
                <strong>
                  {email.locked ? t('verify.mod.emailLocked') : t('verify.mod.emailWaiting')}
                </strong>
                {' · '}
                {t('verify.mod.emailSends', {
                  sends: email.sends,
                  max: VERIFICATION_EMAIL_SENDS_MAX,
                })}
                {email.lastSentAt && (
                  <>, {t('verify.mod.emailLast', { date: f.dateTime(email.lastSentAt) ?? '' })}</>
                )}
                {email.unlocks > 0 && <> · {t('verify.mod.unlocks', { count: email.unlocks })}</>}
              </span>
              {email.locked && pending && item.canVote && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void send(
                      '/moderation/verification/' + item.id + '/unlock-email',
                      'POST',
                      undefined,
                      t('verify.mod.unlockedToast'),
                    )
                  }
                >
                  {t('verify.mod.unlock')}
                </Button>
              )}
            </div>
          )}
          {item.links.length > 1 && (
            <p className="verify-link-list">
              {t('verify.mod.otherLinks')}{' '}
              {item.links
                .filter((link) => link.url !== item.proofUrl)
                .map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                  >
                    <LinkLabel url={link.url} />
                  </a>
                ))}
            </p>
          )}
        </div>
      ) : (
        <div className="verify-proof">
          <strong>{t('verify.mod.checkTitle')}</strong>
          <p>{t('verify.mod.checkText')}</p>
          <div className="verify-proof-row">
            <CopyCode code={item.code} />
            <a
              href={item.proofUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="verify-proof-link"
            >
              <LinkLabel url={item.proofUrl} /> <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          </div>
          {item.links.length > 1 && (
            <p className="verify-link-list">
              {t('verify.mod.otherLinks')}{' '}
              {item.links
                .filter((link) => link.url !== item.proofUrl)
                .map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                  >
                    <LinkLabel url={link.url} />
                  </a>
                ))}
            </p>
          )}
        </div>
      )}

      {item.votes.length > 0 && (
        <ul className="verify-votes">
          {item.votes.map((vote) => (
            <li key={vote.reviewer.username}>
              <span className={'verify-vote is-' + vote.verdict.toLowerCase()}>
                {vote.verdict === 'APPROVE' ? <Check size={13} /> : <X size={13} />}
              </span>
              <span>
                <strong>{vote.reviewer.displayName}</strong>{' '}
                <span className="muted">
                  ({t(vote.role === 'ADMIN' ? 'verify.mod.admin' : 'verify.mod.moderator')})
                </span>
                {vote.comment && <q>{vote.comment}</q>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {pending && (
        <p className="field-hint">
          {t('verify.mod.tally', {
            approvals: item.tally.approvals,
            rejections: item.tally.rejections,
          })}
        </p>
      )}

      {pending && !item.canVote && <p className="field-hint">{t('verify.mod.ownRequest')}</p>}

      {pending && item.canVote && awaitingMail && (
        <p className="field-hint">{t('verify.mod.awaitEmail')}</p>
      )}

      {pending && item.canVote && (
        <div className="verify-decide">
          <label className="check-row has-hint">
            <input
              type="checkbox"
              checked={codeConfirmed}
              onChange={(event) => setCodeConfirmed(event.target.checked)}
            />
            <span className="check-text">
              {email
                ? t('verify.mod.siteConfirmed', { host: proofHost })
                : t('verify.mod.codeConfirmed')}
              <small>
                {email ? t('verify.mod.siteConfirmedHint') : t('verify.mod.codeConfirmedHint')}
              </small>
            </span>
          </label>
          <label className="field">
            <span className="field-label">{t('verify.mod.comment')}</span>
            <textarea
              rows={2}
              maxLength={500}
              value={comment}
              placeholder={t('verify.mod.commentHint')}
              onChange={(event) => setComment(event.target.value)}
            />
          </label>
          <div className="button-row end">
            {item.myVote && (
              <span className="field-hint">
                {t(item.myVote === 'APPROVE' ? 'verify.mod.youApproved' : 'verify.mod.youRejected')}
              </span>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={busy || comment.trim().length < 5}
              onClick={() =>
                void send(
                  '/moderation/verification/' + item.id + '/vote',
                  'PUT',
                  { verdict: 'REJECT', comment },
                  t('verify.mod.rejectedToast'),
                )
              }
            >
              <X size={15} /> {t('verify.mod.reject')}
            </Button>
            <Button
              size="sm"
              disabled={busy || !codeConfirmed || awaitingMail}
              onClick={() =>
                void send(
                  '/moderation/verification/' + item.id + '/vote',
                  'PUT',
                  { verdict: 'APPROVE', comment, codeConfirmed },
                  t('verify.mod.approvedToast'),
                )
              }
            >
              <Check size={15} /> {t('verify.mod.approve')}
            </Button>
          </div>
        </div>
      )}

      {!pending && (
        <p className="field-hint">
          {item.decidedBy
            ? t('verify.mod.decidedBy', {
                name: item.decidedBy.displayName,
                date: f.date(item.decidedAt) ?? '',
              })
            : f.date(item.decidedAt)}
          {item.decisionReason && <> · {item.decisionReason}</>}
        </p>
      )}

      {item.status === 'APPROVED' && admin && (
        <div className="verify-decide">
          <label className="field">
            <span className="field-label">{t('verify.mod.revokeReason')}</span>
            <input
              type="text"
              maxLength={500}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
            />
          </label>
          <div className="button-row end">
            <Button
              variant="danger"
              size="sm"
              disabled={busy || comment.trim().length < 5}
              onClick={() =>
                void send(
                  '/moderation/verification/' + item.id + '/revoke',
                  'POST',
                  { reason: comment },
                  t('verify.mod.revokedToast'),
                )
              }
            >
              {t('verify.mod.revoke')}
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}

export function VerificationModeration() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const client = useQueryClient();
  const allowed = session.roles.some((role) => role === 'admin' || role === 'moderator');
  const [tab, setTab] = useState<'PENDING' | 'DECIDED'>('PENDING');
  const query = useQuery({
    queryKey: ['verification-queue', tab, session.user?.id],
    enabled: !loading && allowed,
    queryFn: () => api<VerificationQueue>('/moderation/verification?status=' + tab),
  });
  const update = (data: VerificationQueue) => {
    client.setQueryData(['verification-queue', tab, session.user?.id], data);
    void client.invalidateQueries({ queryKey: ['verification-queue'] });
  };
  return (
    <div className="container page narrow review-page verify-moderation">
      <h1 className="mod-title">
        <span className="mod-title-icon" aria-hidden="true">
          <Shield size={20} />
        </span>
        {t('verify.mod.title')}
      </h1>
      <p>
        <Link href="/moderation" className="text-link">
          ← {t('review.moderation')}
        </Link>
      </p>
      {!loading && !allowed ? (
        <p>{t('error.403')}</p>
      ) : (
        <>
          <p className="field-hint">
            {t('verify.mod.rule', {
              admins: VERIFICATION_RULE.admins,
              moderators: VERIFICATION_RULE.moderators,
            })}
          </p>
          <div className="segmented small book-mod-tabs" role="group">
            <button
              type="button"
              aria-pressed={tab === 'PENDING'}
              onClick={() => setTab('PENDING')}
            >
              {t('verify.mod.open')}
              {query.data ? ' (' + query.data.pending + ')' : ''}
            </button>
            <button
              type="button"
              aria-pressed={tab === 'DECIDED'}
              onClick={() => setTab('DECIDED')}
            >
              {t('verify.mod.decided')}
            </button>
          </div>
          {query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : !query.data ? (
            <div className="skeleton skeleton-block" />
          ) : query.data.items.length ? (
            <div className="verify-queue">
              {query.data.items.map((item) => (
                <QueueCard key={item.id} item={item} onChange={update} />
              ))}
            </div>
          ) : (
            <EmptyState
              title={t(tab === 'PENDING' ? 'verify.mod.empty' : 'verify.mod.emptyDecided')}
            />
          )}
        </>
      )}
    </div>
  );
}
