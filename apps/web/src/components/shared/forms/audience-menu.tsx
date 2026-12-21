'use client';
import { ChevronDown, Globe2, Lock, Users } from 'lucide-react';
import {
  Menu,
  MenuContent,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '@taleshelf/ui';
import type { Visibility } from '@taleshelf/contracts';
import { useI18n } from '../../../i18n';

const order: Visibility[] = ['PRIVATE', 'FOLLOWERS', 'PUBLIC'];
const icons = { PRIVATE: Lock, FOLLOWERS: Users, PUBLIC: Globe2 } as const;
const tones = { PRIVATE: 'is-private', FOLLOWERS: 'is-friends', PUBLIC: 'is-public' } as const;
/** The narrower of two audiences (private before friends before public). */
export const narrower = (a: Visibility, b: Visibility) =>
  order[Math.min(order.indexOf(a), order.indexOf(b))]!;

/**
 * Compact audience choice for one part of an entry (criteria, note): the account default (null)
 * or an own choice. The tag always shows who really sees it, capped by the entry's visibility.
 */
export function AudienceMenu({
  value,
  fallback,
  cap,
  onChange,
  label,
  disabled,
}: {
  value: Visibility | null;
  /** Account default used while `value` is null. */
  fallback: Visibility;
  /** Visibility of the entry itself; the part never reaches further. */
  cap: Visibility;
  onChange: (value: Visibility | null) => void;
  label: string;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const name = (audience: Visibility) =>
    audience === 'PRIVATE'
      ? t('extras.onlyYou')
      : t(audience === 'PUBLIC' ? 'privacy.public' : 'privacy.friends');
  const chosen = value ?? fallback;
  const effective = narrower(chosen, cap);
  const Icon = icons[effective];
  return (
    <span className="audience-menu">
      <Menu>
        <MenuTrigger
          type="button"
          className={'private-tag audience-tag ' + tones[effective]}
          aria-label={label + ': ' + name(effective)}
          disabled={disabled}
        >
          <Icon size={12} aria-hidden="true" />
          {name(effective)}
          <ChevronDown size={12} aria-hidden="true" />
        </MenuTrigger>
        <MenuContent align="end">
          <MenuLabel>{label}</MenuLabel>
          <MenuRadioGroup
            value={value ?? 'DEFAULT'}
            onValueChange={(next) => onChange(next === 'DEFAULT' ? null : (next as Visibility))}
          >
            <MenuRadioItem value="DEFAULT">
              <span className="audience-option">
                {t('extras.default', { audience: name(fallback) })}
                <small>{t('extras.defaultHint')}</small>
              </span>
            </MenuRadioItem>
            {order.map((audience) => {
              const OptionIcon = icons[audience];
              return (
                <MenuRadioItem key={audience} value={audience}>
                  <OptionIcon size={14} aria-hidden="true" />
                  {name(audience)}
                </MenuRadioItem>
              );
            })}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      {effective !== chosen && (
        <small className="audience-capped">{t('extras.capped', { audience: name(cap) })}</small>
      )}
    </span>
  );
}
