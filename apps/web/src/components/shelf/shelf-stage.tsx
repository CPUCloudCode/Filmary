'use client';
import Link from 'next/link';
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Flag, Pencil, RotateCw, X } from 'lucide-react';
import {
  StageClose,
  StageContent,
  StageDescription,
  StageOverlay,
  StagePortal,
  StageRoot,
  StageTitle,
} from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import type { ShelfBoard, ShelfItem } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useScore } from '../../lib/score';
import { useSession } from '../shell/providers';
import { ReportDialog } from '../support/report-dialog';
import { ShelfObject, shelfTitle } from './shelf-parts';

/** Id of the element a title stands at, so that it can come from there and go back. */
export const placeId = (id: string) => 'shelf-' + id;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
/** Leaning on the board like in `.shelf-place .shelf-object`. */
const lean = (kind: ShelfBoard['kind']) => (kind === 'BOOK' ? -26 : 26);

/** Where the title stands on the board, seen from its place on the stage. */
function fromShelf(stage: HTMLElement, id: string, kind: ShelfBoard['kind']) {
  const place = document.getElementById(placeId(id))?.querySelector('.shelf-object');
  if (!place) return null;
  place.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  const target = place.getBoundingClientRect();
  // Layout size: transforms of a running animation must not count.
  const width = stage.offsetWidth;
  const parent = stage.offsetParent!.getBoundingClientRect();
  const x = target.left + target.width / 2 - (parent.left + stage.offsetLeft + width / 2);
  const y =
    target.top + target.height / 2 - (parent.top + stage.offsetTop + stage.offsetHeight / 2);
  const scale = (place as HTMLElement).offsetWidth / width;
  return `translate(${x}px, ${y}px) scale(${scale}) perspective(1600px) rotateY(${lean(kind)}deg)`;
}
const RESTING = 'translate(0, 0) scale(1) perspective(1600px) rotateY(0deg)';

function Back({
  item,
  isSelf,
  shown,
  onEdit,
  onReport,
}: {
  item: ShelfItem;
  isSelf: boolean;
  shown: boolean;
  onEdit: () => void;
  onReport: () => void;
}) {
  const { t } = useI18n();
  const score = useScore();
  const { session } = useSession();
  const [open, setOpen] = useState(isSelf || !item.spoiler);
  const title = shelfTitle(item.title);
  return (
    <span className="shelf-face is-back" inert={!shown}>
      <span className="shelf-blurb">
        <span className="shelf-blurb-title">{title.name}</span>
        {title.sub && <span className="shelf-blurb-sub">{title.sub}</span>}
        {item.note ? (
          <>
            <span className="shelf-blurb-kicker">{t('shelf.why')}</span>
            {open ? (
              <span className={'shelf-note' + (item.note.length > 140 ? ' is-long' : '')}>
                {item.note}
              </span>
            ) : (
              <span className="shelf-note-spoiler">
                {t('shelf.spoiler')}
                <button type="button" onClick={() => setOpen(true)}>
                  {t('forum.spoilerShow')}
                </button>
              </span>
            )}
            {item.noteHidden && <span className="shelf-note-hidden">{t('shelf.hidden')}</span>}
          </>
        ) : (
          <span className="shelf-note is-none">{t('shelf.noNote')}</span>
        )}
        <span className="shelf-blurb-foot">
          {item.rating !== null && (
            <span>{t('shelf.rating', { score: score.show(item.rating) })}</span>
          )}
          <Link href={title.href}>
            {t('shelf.toTitle')} <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
          {isSelf ? (
            <button type="button" onClick={onEdit}>
              <Pencil size={13} aria-hidden="true" />{' '}
              {t(item.note ? 'shelf.editNote' : 'shelf.writeNote')}
            </button>
          ) : (
            session.user &&
            item.note && (
              <button type="button" onClick={onReport}>
                <Flag size={13} aria-hidden="true" /> {t('shelf.report')}
              </button>
            )
          )}
        </span>
      </span>
    </span>
  );
}

/**
 * One title in hand: it flies from its place to the middle, turns over on a click and goes back
 * when it is put down. Arrow keys and swipes take the next one of the same board.
 */
export function ShelfStage({
  board,
  id,
  isSelf,
  onChange,
  onClose,
  onEdit,
}: {
  board: ShelfBoard;
  id: string;
  isSelf: boolean;
  onChange: (id: string) => void;
  onClose: () => void;
  onEdit: (id: string) => void;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const [turned, setTurned] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [reporting, setReporting] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const tilt = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; id: number } | null>(null);
  const swiped = useRef(false);
  /** Direction the shown title came from; 0 is the shelf. */
  const direction = useRef(0);
  const index = board.items.findIndex((item) => item.id === id);
  const item = board.items[index]!;
  const title = shelfTitle(item.title);

  useLayoutEffect(() => {
    const element = holder.current;
    if (!element) return;
    if (calm()) {
      element.animate({ opacity: [0, 1] }, { duration: 160 });
      return;
    }
    const from =
      direction.current === 0
        ? fromShelf(element, id, board.kind)
        : `translate(${direction.current * 120}px, 0) scale(0.9) perspective(1600px) rotateY(${direction.current * -38}deg)`;
    const run = element.animate(
      from
        ? [
            { transform: from, opacity: direction.current ? 0 : 1 },
            { transform: RESTING, opacity: 1 },
          ]
        : [{ opacity: 0 }, { opacity: 1 }],
      { duration: direction.current ? 380 : 620, easing: EASE },
    );
    return () => run.cancel();
  }, [id, board.kind]);

  const go = useCallback(
    (step: number) => {
      const next = board.items[(index + step + board.items.length) % board.items.length];
      if (!next || next.id === id) return;
      direction.current = step;
      setTurned(false);
      onChange(next.id);
    },
    [board.items, index, id, onChange],
  );
  const close = useCallback(
    async (then: () => void = onClose) => {
      const element = holder.current;
      if (leaving) return;
      setLeaving(true);
      setTurned(false);
      const to = element && !calm() ? fromShelf(element, id, board.kind) : null;
      // An animation that is cancelled still ends the visit.
      await element
        ?.animate(
          to ? [{ transform: RESTING }, { transform: to }] : [{ opacity: 1 }, { opacity: 0 }],
          {
            duration: to ? 460 : 140,
            easing: to ? 'cubic-bezier(0.5, 0, 0.2, 1)' : 'linear',
            fill: 'forwards',
          },
        )
        .finished.catch(() => undefined);
      then();
    },
    [leaving, onClose, id, board.kind],
  );
  const onKeyDown = (event: KeyboardEvent) => {
    if (reporting) return;
    if (event.key === 'ArrowRight') go(1);
    else if (event.key === 'ArrowLeft') go(-1);
    else return;
    event.preventDefault();
  };
  const lookAround = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || calm() || !tilt.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    tilt.current.style.setProperty('--look-x', (x * 16).toFixed(1) + 'deg');
    tilt.current.style.setProperty('--look-y', (y * -12).toFixed(1) + 'deg');
  };
  const lookAhead = () => {
    tilt.current?.style.removeProperty('--look-x');
    tilt.current?.style.removeProperty('--look-y');
  };
  return (
    <StageRoot open onOpenChange={(open) => !open && void close()}>
      <StagePortal>
        <StageOverlay className={'shelf-stage-shade' + (leaving ? ' is-leaving' : '')} />
        <StageContent
          className={'shelf-stage' + (leaving ? ' is-leaving' : '')}
          onKeyDown={onKeyDown}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById(placeId(id))?.focus({ preventScroll: true });
          }}
          onPointerDown={(event) => {
            swiped.current = false;
            // Taps in the report dialog arrive here as well.
            press.current =
              event.pointerType === 'mouse' || reporting
                ? null
                : { x: event.clientX, y: event.clientY, id: event.pointerId };
          }}
          onPointerUp={(event) => {
            const start = press.current;
            press.current = null;
            if (!start || start.id !== event.pointerId) return;
            const x = event.clientX - start.x;
            if (Math.abs(x) < 48 || Math.abs(x) < Math.abs(event.clientY - start.y) * 1.4) return;
            swiped.current = true;
            go(x < 0 ? 1 : -1);
          }}
          onClick={(event) => {
            // A click next to the title puts it back.
            if (event.target === event.currentTarget && !swiped.current) void close();
          }}
        >
          <StageTitle className="sr-only">{title.name}</StageTitle>
          <StageDescription className="sr-only">{t('shelf.leadHint')}</StageDescription>
          <StageClose className="shelf-stage-close" aria-label={t('shelf.back')}>
            <X size={20} />
          </StageClose>
          <div className="shelf-hand" ref={holder} key={id}>
            <div
              className="shelf-look"
              ref={tilt}
              onPointerMove={lookAround}
              onPointerLeave={lookAhead}
              onClick={(event) => {
                // Links and buttons on the back keep their own click.
                if (swiped.current || (event.target as Element).closest('a, button')) return;
                setTurned((value) => !value);
              }}
            >
              <ShelfObject kind={board.kind} title={item.title} large turned={turned}>
                <Back
                  item={item}
                  isSelf={isSelf}
                  shown={turned}
                  onEdit={() => onEdit(id)}
                  onReport={() => setReporting(true)}
                />
              </ShelfObject>
            </div>
          </div>
          <div className="shelf-stage-bar">
            <button
              type="button"
              disabled={board.items.length < 2}
              onClick={() => go(-1)}
              aria-label={t('shelf.previous')}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              className="is-turn"
              aria-pressed={turned}
              onClick={() => setTurned((value) => !value)}
            >
              <RotateCw size={16} aria-hidden="true" /> {t('shelf.turn')}
            </button>
            <button
              type="button"
              disabled={board.items.length < 2}
              onClick={() => go(1)}
              aria-label={t('shelf.next')}
            >
              <ChevronRight size={20} />
            </button>
          </div>
          <ReportDialog
            open={reporting}
            onOpenChange={setReporting}
            target="content"
            maxLength={1000}
            send={(reason) =>
              api(
                '/shelf/' + id + '/reports',
                { method: 'POST', body: JSON.stringify({ reason }) },
                session.csrfToken,
              )
            }
          />
        </StageContent>
      </StagePortal>
    </StageRoot>
  );
}
