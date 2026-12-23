import { useEffect, useState } from 'react';
import type { Selection } from './entry-views';

/**
 * Selection mode of an own library. `ordered` holds the ids in visible order, so shift-click
 * selects the range in between; a changed `filterKey` clears the selection.
 */
export function useBulkSelection(ordered: string[], filterKey: string) {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const clear = () => {
    setSelected([]);
    setAnchor(null);
  };
  const stop = () => {
    setSelecting(false);
    clear();
  };
  useEffect(clear, [filterKey]);
  // Escape leaves the selection mode, like the close button of the bulk bar.
  useEffect(() => {
    if (!selecting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('[role="dialog"]')) stop();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selecting]);
  const selectMany = (ids: string[], on: boolean) =>
    setSelected((current) =>
      on ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)),
    );
  const selection: Selection | undefined = selecting
    ? {
        has: (id) => selected.includes(id),
        toggle: (id, range) => {
          const on = !selected.includes(id);
          const from = anchor ? ordered.indexOf(anchor) : -1;
          const to = ordered.indexOf(id);
          if (range && from >= 0 && to >= 0)
            selectMany(ordered.slice(Math.min(from, to), Math.max(from, to) + 1), on);
          else selectMany([id], on);
          setAnchor(id);
        },
      }
    : undefined;
  return {
    selecting,
    selected,
    selection,
    selectMany,
    clear,
    stop,
    toggleMode: () => {
      setSelecting(!selecting);
      clear();
    },
  };
}
