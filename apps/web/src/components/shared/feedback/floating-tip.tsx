'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const GAP = 8;
const EDGE = 8;

/**
 * One shared tooltip for every element with a `data-tip` attribute.
 * It lives in a fixed layer on <body>, so scroll containers (heatmaps, episode grids)
 * can no longer cut it off, and it is kept inside the viewport at both edges.
 */
export function FloatingTips() {
  const [tip, setTip] = useState<{ text: string; rect: DOMRect } | null>(null);
  const node = useRef<HTMLDivElement>(null);
  const current = useRef<Element | null>(null);

  useEffect(() => {
    const show = (target: EventTarget | null) => {
      const element = target instanceof Element ? target.closest('[data-tip]') : null;
      if (element === current.current) return;
      current.current = element;
      const text = element?.getAttribute('data-tip');
      setTip(element && text ? { text, rect: element.getBoundingClientRect() } : null);
    };
    const hide = () => {
      current.current = null;
      setTip(null);
    };
    const over = (event: PointerEvent) => show(event.target);
    const out = (event: PointerEvent) => {
      if (!event.relatedTarget) hide();
    };
    const focus = (event: FocusEvent) => show(event.target);
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerout', out);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    window.addEventListener('resize', hide);
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerout', out);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      window.removeEventListener('scroll', hide, { capture: true });
      window.removeEventListener('resize', hide);
    };
  }, []);

  useLayoutEffect(() => {
    const element = node.current;
    if (!tip || !element) return;
    const { width, height } = element.getBoundingClientRect();
    const center = tip.rect.left + tip.rect.width / 2;
    const left = Math.min(Math.max(EDGE, center - width / 2), window.innerWidth - width - EDGE);
    const above = tip.rect.top - height - GAP;
    const top = above >= EDGE ? above : tip.rect.bottom + GAP;
    element.style.left = left + 'px';
    element.style.top = top + 'px';
    element.style.setProperty('--tip-arrow', center - left + 'px');
    element.dataset.side = above >= EDGE ? 'top' : 'bottom';
    element.dataset.ready = 'true';
  }, [tip]);

  if (!tip || typeof document === 'undefined') return null;
  return createPortal(
    <div ref={node} className="floating-tip" aria-hidden="true">
      {tip.text}
    </div>,
    document.body,
  );
}
