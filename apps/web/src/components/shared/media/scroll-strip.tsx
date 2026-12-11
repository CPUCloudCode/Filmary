'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../../../i18n';

/**
 * A horizontal row (covers, cards, days) without the browser's scrollbar: arrow buttons appear
 * where there is more to see, a mouse can drag the row (a drag never opens what is under the
 * pointer), touch and trackpads scroll natively, and soft edges hint at hidden items. The arrows'
 * height is set per row with the CSS variable `--strip-button-top`.
 */
export function ScrollStrip({
  className,
  label,
  ordered = false,
  children,
}: {
  className: string;
  /** Accessible name of the list. */
  label?: string;
  /** Render an ordered list, e.g. for consecutive days. */
  ordered?: boolean;
  children: ReactNode;
}) {
  // `ol` and `ul` share every attribute used here, so one element type covers both.
  const List = (ordered ? 'ol' : 'ul') as 'ul';
  const { t } = useI18n();
  const ref = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  const drag = useRef<{ x: number; left: number; moved: boolean; id: number } | null>(null);
  const update = useCallback(() => {
    const list = ref.current;
    if (!list) return;
    setEdges({
      start: list.scrollLeft <= 2,
      end: list.scrollLeft + list.clientWidth >= list.scrollWidth - 2,
    });
  }, []);
  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    update();
    const observer = new ResizeObserver(update);
    observer.observe(list);
    list.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener('scroll', update);
    };
  }, [update, children]);
  const page = (direction: 1 | -1) => {
    const list = ref.current;
    if (!list) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.scrollBy({
      left: direction * list.clientWidth * 0.8,
      behavior: reduce ? 'auto' : 'smooth',
    });
  };
  return (
    <div
      className={
        'scroll-strip' + (edges.start ? '' : ' has-before') + (edges.end ? '' : ' has-after')
      }
    >
      <List
        ref={ref}
        className={className + ' scroll-strip-list'}
        aria-label={label}
        onPointerDown={(event) => {
          if (event.pointerType !== 'mouse' || event.button !== 0) return;
          drag.current = {
            x: event.clientX,
            left: ref.current!.scrollLeft,
            moved: false,
            id: event.pointerId,
          };
        }}
        onPointerMove={(event) => {
          const state = drag.current;
          if (!state || state.id !== event.pointerId) return;
          const distance = event.clientX - state.x;
          if (!state.moved && Math.abs(distance) < 6) return;
          if (!state.moved) {
            state.moved = true;
            ref.current!.setPointerCapture(event.pointerId);
            ref.current!.classList.add('is-dragging');
          }
          ref.current!.scrollLeft = state.left - distance;
        }}
        onPointerUp={(event) => {
          const state = drag.current;
          if (!state) return;
          if (state.moved) ref.current!.releasePointerCapture(event.pointerId);
          ref.current!.classList.remove('is-dragging');
          // A drag ends here; the click that follows must not open the book under the pointer.
          if (state.moved) {
            const list = ref.current!;
            const swallow = (click: MouseEvent) => click.preventDefault();
            list.addEventListener('click', swallow, { capture: true, once: true });
            // Without a following click (released elsewhere) the guard must not linger.
            setTimeout(() => list.removeEventListener('click', swallow, { capture: true }), 0);
          }
          drag.current = null;
        }}
        onPointerCancel={() => {
          ref.current?.classList.remove('is-dragging');
          drag.current = null;
        }}
        onDragStart={(event) => event.preventDefault()}
      >
        {children}
      </List>
      {!edges.start && (
        <button
          type="button"
          className="scroll-strip-button is-before"
          aria-label={t('common.scrollBack')}
          onClick={() => page(-1)}
        >
          <ChevronLeft size={18} />
        </button>
      )}
      {!edges.end && (
        <button
          type="button"
          className="scroll-strip-button is-after"
          aria-label={t('common.scrollForward')}
          onClick={() => page(1)}
        >
          <ChevronRight size={18} />
        </button>
      )}
    </div>
  );
}
