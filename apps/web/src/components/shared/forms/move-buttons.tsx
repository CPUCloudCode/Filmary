'use client';
import type { MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useI18n } from '../../../i18n';

/**
 * Arrows of a row in an ordered list. The page scrolls along with the row, so the arrow stays
 * under the pointer and several clicks in a row move the entry several places.
 */
export function MoveButtons({
  position,
  count,
  title,
  onMove,
}: {
  /** Counted from 0. */
  position: number;
  count: number;
  /** Names the row for screen readers. */
  title: string;
  onMove: (to: number) => void;
}) {
  const { t } = useI18n();
  const move = (event: MouseEvent<HTMLButtonElement>, to: number) => {
    const button = event.currentTarget;
    const before = button.getBoundingClientRect().top;
    flushSync(() => onMove(to));
    window.scrollBy({ top: button.getBoundingClientRect().top - before, behavior: 'instant' });
    // Moving the row in the document can drop the focus the keyboard needs for the next step.
    button.focus({ preventScroll: true });
  };
  return (
    <>
      <button
        type="button"
        className="icon-button small"
        disabled={position === 0}
        onClick={(event) => move(event, position - 1)}
        aria-label={t('routes.moveUp', { title })}
        title={t('routes.up')}
      >
        <ArrowUp size={16} />
      </button>
      <button
        type="button"
        className="icon-button small"
        disabled={position === count - 1}
        onClick={(event) => move(event, position + 1)}
        aria-label={t('routes.moveDown', { title })}
        title={t('routes.down')}
      >
        <ArrowDown size={16} />
      </button>
    </>
  );
}
