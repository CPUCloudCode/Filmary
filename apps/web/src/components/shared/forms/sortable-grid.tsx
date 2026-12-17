'use client';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, X } from 'lucide-react';

interface Drag {
  key: string;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  active: boolean;
}

const KEY_DELAY = 700;
const SCROLL_EDGE = 72;

/**
 * Reorderable grid: drag with the mouse anywhere on a tile, on touch via the grip,
 * or with the keyboard (focus the grip, arrow keys / Home / End). Neighbours glide
 * into place (FLIP); the new order is handed to `onCommit` after a drop or a short
 * pause after keyboard moves. With `onRemove`, every tile also gets a remove button.
 */
export function SortableGrid<T>({
  items,
  getKey,
  getLabel,
  renderItem,
  onCommit,
  handleLabel,
  movedLabel,
  hint,
  className = '',
  onRemove,
  removeLabel,
}: {
  items: T[];
  getKey: (item: T) => string;
  getLabel: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  onCommit: (items: T[]) => void;
  handleLabel: (label: string, position: number, total: number) => string;
  movedLabel: (label: string, position: number, total: number) => string;
  hint: string;
  className?: string;
  onRemove?: (item: T) => void;
  removeLabel?: (label: string) => string;
}) {
  const hintId = useId();
  const [order, setOrder] = useState(items);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [live, setLive] = useState('');
  const orderRef = useRef(order);
  orderRef.current = order;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const dragRef = useRef<Drag | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const grid = useRef<HTMLUListElement>(null);
  const nodes = useRef(new Map<string, HTMLLIElement>());
  const rects = useRef(new Map<string, DOMRect>());
  const focusKey = useRef<string | null>(null);
  const frame = useRef<number | undefined>(undefined);

  // Server data wins whenever nothing local is in flight.
  useEffect(() => {
    if (!dragRef.current?.active && timer.current === undefined) setOrder(items);
  }, [items]);

  const getKeyRef = useRef(getKey);
  getKeyRef.current = getKey;
  // Stable across renders: callers usually pass inline callbacks.
  const commit = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const keysOf = (list: T[]) => list.map(getKeyRef.current).join('|');
    if (keysOf(orderRef.current) !== keysOf(itemsRef.current)) commitRef.current(orderRef.current);
  }, []);
  // Leaving the arrange mode right after a keyboard move must not lose it.
  useEffect(
    () => () => {
      if (timer.current !== undefined) commit();
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    },
    [commit],
  );

  /** Remember positions so the next layout can animate from them (FLIP). */
  const snapshot = () => {
    rects.current = new Map(
      [...nodes.current].map(([key, node]) => [key, node.getBoundingClientRect()]),
    );
  };
  useLayoutEffect(() => {
    const previous = rects.current;
    rects.current = new Map();
    if (focusKey.current) {
      nodes.current
        .get(focusKey.current)
        ?.querySelector<HTMLButtonElement>('.sort-handle')
        ?.focus({ preventScroll: false });
      focusKey.current = null;
    }
    if (!previous.size || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [key, node] of nodes.current) {
      const before = previous.get(key);
      if (!before) continue;
      const after = node.getBoundingClientRect();
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      if (!dx && !dy) continue;
      node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: 220,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      });
    }
  }, [order, drag]);

  const move = (from: number, to: number) => {
    if (from === to) return;
    snapshot();
    const next = [...orderRef.current];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    orderRef.current = next;
    setOrder(next);
  };

  /** Target slot from layout boxes (offset*), which ignore running animations. */
  const reorderAt = (x: number, y: number) => {
    const current = dragRef.current;
    const box = grid.current?.getBoundingClientRect();
    if (!current || !box) return;
    const px = x - box.left;
    const py = y - box.top;
    for (const [key, node] of nodes.current) {
      if (key === current.key) continue;
      if (
        px >= node.offsetLeft &&
        px <= node.offsetLeft + node.offsetWidth &&
        py >= node.offsetTop &&
        py <= node.offsetTop + node.offsetHeight
      ) {
        const list = orderRef.current;
        move(
          list.findIndex((item) => getKey(item) === current.key),
          list.findIndex((item) => getKey(item) === key),
        );
        return;
      }
    }
  };

  const autoScroll = () => {
    const current = dragRef.current;
    if (!current?.active) return;
    const speed =
      current.y < SCROLL_EDGE
        ? -Math.ceil((SCROLL_EDGE - current.y) / 4)
        : current.y > window.innerHeight - SCROLL_EDGE
          ? Math.ceil((current.y - (window.innerHeight - SCROLL_EDGE)) / 4)
          : 0;
    if (speed) {
      window.scrollBy(0, speed);
      reorderAt(current.x, current.y);
    }
    frame.current = requestAnimationFrame(autoScroll);
  };

  // Pointer tracking lives on the window, not on the tile: reordering moves the tile within
  // the DOM, which drops a pointer capture on it, and the release would then never arrive
  // (the drag and its auto-scroll kept running and the page was stuck).
  const listeners = useRef<(() => void) | null>(null);
  const detach = () => {
    listeners.current?.();
    listeners.current = null;
  };
  useEffect(() => detach, []);

  const onPointerDown = (event: PointerEvent<HTMLLIElement>, key: string) => {
    if (event.button !== 0 || dragRef.current) return;
    if ((event.target as Element).closest('.sort-remove')) return;
    // Touch scrolls the page; only the grip starts a drag there.
    if (event.pointerType !== 'mouse' && !(event.target as Element).closest('.sort-handle')) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const move = (native: globalThis.PointerEvent) => onPointerMove(native);
    const end = (native: globalThis.PointerEvent) => onPointerEnd(native);
    const cancel = () => endDrag();
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    listeners.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
    dragRef.current = {
      key,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      active: false,
    };
  };
  const onPointerMove = (event: globalThis.PointerEvent) => {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    // Released outside the window without a pointerup: end the drag where it is.
    if (event.pointerType === 'mouse' && event.buttons === 0) return endDrag();
    current.x = event.clientX;
    current.y = event.clientY;
    if (!current.active) {
      if (Math.hypot(current.x - current.startX, current.y - current.startY) < 5) return;
      current.active = true;
      window.clearTimeout(timer.current);
      timer.current = undefined;
      frame.current = requestAnimationFrame(autoScroll);
    }
    setDrag({ ...current });
    reorderAt(current.x, current.y);
  };
  const onPointerEnd = (event: globalThis.PointerEvent) => {
    if (dragRef.current?.pointerId === event.pointerId) endDrag();
  };
  /** Drops the dragged tile at its current slot and stops tracking and auto-scroll. */
  const endDrag = () => {
    detach();
    const current = dragRef.current;
    if (!current) return;
    dragRef.current = null;
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
    if (!current.active) return;
    // Let the dropped tile glide from the ghost position into its slot.
    const node = nodes.current.get(current.key);
    if (node) {
      const slot = node.getBoundingClientRect();
      rects.current = new Map([
        [
          current.key,
          new DOMRect(
            current.x - current.offsetX,
            current.y - current.offsetY,
            slot.width,
            slot.height,
          ),
        ],
      ]);
    }
    setDrag(null);
    const list = orderRef.current;
    const index = list.findIndex((item) => getKey(item) === current.key);
    setLive(movedLabel(getLabel(list[index]!), index + 1, list.length));
    commit();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, key: string) => {
    const list = orderRef.current;
    const from = list.findIndex((item) => getKey(item) === key);
    const target: Record<string, number> = {
      ArrowLeft: from - 1,
      ArrowUp: from - 1,
      ArrowRight: from + 1,
      ArrowDown: from + 1,
      Home: 0,
      End: list.length - 1,
    };
    if (!(event.key in target)) return;
    event.preventDefault();
    const to = Math.max(0, Math.min(list.length - 1, target[event.key]!));
    if (to === from) return;
    focusKey.current = key;
    move(from, to);
    setLive(movedLabel(getLabel(list[from]!), to + 1, list.length));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(commit, KEY_DELAY);
  };

  const dragged = drag?.active ? order.find((item) => getKey(item) === drag.key) : undefined;
  return (
    <>
      <p id={hintId} className="sr-only">
        {hint}
      </p>
      <ul ref={grid} className={'sort-grid ' + className} data-dragging={drag?.active || undefined}>
        {order.map((item, index) => {
          const key = getKey(item);
          return (
            <li
              key={key}
              ref={(node) => {
                if (node) nodes.current.set(key, node);
                else nodes.current.delete(key);
              }}
              className={'sort-item' + (drag?.active && drag.key === key ? ' is-placeholder' : '')}
              onPointerDown={(event) => onPointerDown(event, key)}
              onDragStart={(event) => event.preventDefault()}
            >
              <span className="sort-rank" aria-hidden="true">
                {index + 1}
              </span>
              {renderItem(item)}
              <button
                type="button"
                className="sort-handle"
                aria-label={handleLabel(getLabel(item), index + 1, order.length)}
                aria-describedby={hintId}
                onKeyDown={(event) => onKeyDown(event, key)}
              >
                <GripVertical size={16} aria-hidden="true" />
              </button>
              {onRemove && (
                <button
                  type="button"
                  className="sort-remove"
                  aria-label={removeLabel?.(getLabel(item)) ?? getLabel(item)}
                  title={removeLabel?.(getLabel(item))}
                  onClick={() => onRemove(item)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="sr-only" aria-live="assertive">
        {live}
      </p>
      {drag &&
        dragged !== undefined &&
        createPortal(
          <div
            className="sort-item sort-ghost"
            style={{
              left: drag.x - drag.offsetX,
              top: drag.y - drag.offsetY,
              width: drag.width,
              height: drag.height,
            }}
            aria-hidden="true"
          >
            <span className="sort-rank">
              {order.findIndex((item) => getKey(item) === drag.key) + 1}
            </span>
            {renderItem(dragged)}
            <span className="sort-handle">
              <GripVertical size={16} />
            </span>
          </div>,
          document.body,
        )}
    </>
  );
}
