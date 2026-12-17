'use client';
import type { ReactNode, SyntheticEvent } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';

/**
 * Collapsible card: a clickable header with icon, title, optional hint and a turning chevron;
 * the body slides open where the browser supports animating `details` (else it just opens).
 */
export function Disclosure({
  icon: Icon,
  title,
  hint,
  tone,
  className,
  onToggle,
  children,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  hint?: ReactNode;
  tone?: 'warning' | 'danger';
  className?: string;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <details
      className={['disclosure', tone && 'is-' + tone, className].filter(Boolean).join(' ')}
      onToggle={
        onToggle
          ? (event: SyntheticEvent<HTMLDetailsElement>) => onToggle(event.currentTarget.open)
          : undefined
      }
    >
      <summary>
        {Icon && (
          <span className="disclosure-icon" aria-hidden="true">
            <Icon size={16} />
          </span>
        )}
        <span className="disclosure-title">
          {title}
          {hint && <small>{hint}</small>}
        </span>
        <ChevronDown className="disclosure-chevron" size={18} aria-hidden="true" />
      </summary>
      <div className="disclosure-body">{children}</div>
    </details>
  );
}
