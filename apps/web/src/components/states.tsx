'use client';
import type { ReactNode } from 'react';
import { CircleAlert, Film, KeyRound, LogIn } from 'lucide-react';
import { Button } from '@filmary/ui';
import { loginHref } from '../lib/hooks';
import { useI18n } from '../i18n';

export function EmptyState({
  icon: Icon = Film,
  title,
  children,
  action,
  compact = false,
}: {
  icon?: typeof Film;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={'empty' + (compact ? ' empty-compact' : '')}>
      <span className="empty-icon" aria-hidden="true">
        <Icon size={22} strokeWidth={1.7} />
      </span>
      <h2 className="empty-title">{title}</h2>
      {children && <div className="empty-text">{children}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}
/** Error block; accepts the raw error so the message can be localized. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t, error: describe } = useI18n();
  return (
    <EmptyState
      icon={CircleAlert}
      title={t('state.errorTitle')}
      action={
        onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        )
      }
    >
      <p role="alert">{describe(error)}</p>
    </EmptyState>
  );
}
export function NotConfigured() {
  const { t } = useI18n();
  return (
    <EmptyState icon={KeyRound} title={t('state.notConfiguredTitle')}>
      <p>{t('state.notConfiguredText')}</p>
    </EmptyState>
  );
}
/** Sign-in gate: a compact card instead of a full-width empty box; optional feature hints. */
export function LoginPrompt({
  title,
  text,
  returnTo,
  features,
}: {
  title: string;
  text: string;
  returnTo: string;
  features?: { icon: typeof Film; label: string }[];
}) {
  const { t } = useI18n();
  return (
    <section className="login-gate" aria-labelledby="login-gate-title">
      <span className="login-gate-icon" aria-hidden="true">
        <LogIn size={20} strokeWidth={1.8} />
      </span>
      <h2 id="login-gate-title">{title}</h2>
      <p>{text}</p>
      <div className="login-gate-actions">
        <Button asChild>
          <a href={loginHref(returnTo)}>{t('nav.login')}</a>
        </Button>
        <Button asChild variant="secondary">
          <a href={loginHref(returnTo, true)}>{t('state.createAccount')}</a>
        </Button>
      </div>
      {features && features.length > 0 && (
        <ul className="login-gate-features">
          {features.map((feature) => (
            <li key={feature.label}>
              <feature.icon size={15} aria-hidden="true" />
              {feature.label}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </div>
  );
}
