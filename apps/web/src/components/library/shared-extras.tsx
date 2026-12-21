'use client';
import { StickyNote } from 'lucide-react';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '@taleshelf/ui';
import type { SharedEntryExtras } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { ReviewCriteriaList } from './editor/rating-criteria';

/**
 * Criteria and note someone else shares on one entry, behind a small button so lists stay calm.
 * Only rendered where the API sent something (see `sharedExtras` on the server).
 */
export function SharedExtrasButton({
  extras,
  label,
  className = 'icon-button small',
}: {
  extras: SharedEntryExtras | undefined;
  label: string;
  className?: string;
}) {
  const { t } = useI18n();
  if (!extras) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={className + ' shared-extras-trigger'} aria-label={label}>
          <StickyNote size={14} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          side="bottom"
          align="end"
          sideOffset={6}
          collisionPadding={16}
          className="shared-extras"
          aria-label={label}
        >
          {extras.notes && (
            <section>
              <h4>{t('extras.note')}</h4>
              <p className="shared-extras-note">{extras.notes}</p>
            </section>
          )}
          {extras.criteria.length > 0 && (
            <section>
              <h4>{t('extras.criteriaTitle')}</h4>
              <ReviewCriteriaList items={extras.criteria} />
            </section>
          )}
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
